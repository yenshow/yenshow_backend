/**
 * 授權資料批次升級：一次處理 licenses 集合內「全部」授權（主 LK、副 LK、審核中）
 *
 * 內容（規則見 licenseQuotaMigration.js）：
 * - 舊格式配額（池成員 maxDevices、電梯 maxPoints）→ quotas.points_pool.maxPoints
 * - access_security → intercom、移除 visitor
 * - deploymentProfile center → central
 *
 * 行為：
 * - 預設 dry-run：只印出「換算前 → 換算後」與計算式，供商務確認；加 --apply 才寫入。
 * - 升級後的資料須通過目前的正式驗證；任一張驗證失敗則整批不寫入（請先修正資料）。
 * - --apply 使用 MongoDB 交易（全部成功或全部不變），需連到支援交易的 replica set 或 sharded cluster。
 * - 可重複執行：已是新格式者自動略過。
 *
 * 用法（於 server 目錄、已載入 Mongo 連線環境變數）：
 *   npm run migrate-license-quotas            # dry-run
 *   npm run migrate-license-quotas -- --apply # 寫入
 */
import mongoose from "mongoose";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { assertFeaturesForProfile, LICENSE_EXT_SORT, normalizeDeploymentProfile, validateQuotas } from "../../services/licenseShared.js";
import { migrateLicenseDoc } from "./licenseQuotaMigration.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const parseApplyFlag = (args) => {
	const unknownArgs = args.filter((arg) => arg !== "--apply");
	if (unknownArgs.length > 0) {
		throw new Error(`不支援的參數：${unknownArgs.join(" ")}（僅支援 --apply）`);
	}
	return args.includes("--apply");
};

const describeDoc = (doc) =>
	`${doc.parentLicenseKey || doc.parentLicenseId ? "副 LK" : "主 LK"} ${doc.licenseKey || "(尚未審核)"} ` +
	`[${doc.status}] 客戶：${doc.customerName} 訂單：${doc.orderNumber ?? "-"} (_id=${doc._id})`;

/** 升級後（或本來就是新格式）的資料須通過正式驗證，回傳錯誤訊息或 null */
const validateResult = (doc, patch) => {
	const features = patch?.fields.features ?? doc.features;
	const quotas = patch ? patch.fields.quotas : doc.quotas;
	const profile = patch?.fields.deploymentProfile ?? doc.deploymentProfile;
	try {
		const validFeatures = assertFeaturesForProfile(features, normalizeDeploymentProfile(profile), "features 不可為空");
		validateQuotas(quotas, validFeatures);
		return null;
	} catch (error) {
		return error.message;
	}
};

const buildPlan = async (col, session) => {
	const docs = await col.find({}, { session }).sort(LICENSE_EXT_SORT).toArray();
	return docs.map((doc) => {
		const patch = migrateLicenseDoc(doc);
		return { doc, patch, error: validateResult(doc, patch) };
	});
};

const applyPlan = (col) =>
	mongoose.connection.transaction(
		async (session) => {
			const plan = await buildPlan(col, session);
			if (plan.some(({ error }) => error)) return plan;

			const operations = plan
				.filter(({ patch }) => patch)
				.map(({ doc, patch }) => ({
					updateOne: { filter: { _id: doc._id }, update: { $set: { ...patch.fields, updatedAt: new Date() } } }
				}));
			if (operations.length === 0) return plan;

			const result = await col.bulkWrite(operations, { session });
			if (result.matchedCount !== operations.length) {
				throw new Error(`更新筆數不符：預期 ${operations.length}，實際 ${result.matchedCount}，已回復`);
			}
			return plan;
		},
		{ readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } }
	);

const printPlan = (plan) => {
	for (const { doc, patch, error } of plan) {
		if (!patch && !error) continue;
		console.log(`\n${describeDoc(doc)}`);
		if (error) console.log(`  ✗ 驗證失敗：${error}`);
		if (!patch) continue;
		console.log("  換算前：", JSON.stringify({ features: doc.features, quotas: doc.quotas }));
		console.log("  換算後：", JSON.stringify({ features: patch.fields.features, quotas: patch.fields.quotas }));
		if (patch.formula) console.log(`  計算式：${patch.formula}`);
		if (patch.fields.deploymentProfile) console.log(`  部署樣貌：${doc.deploymentProfile} → ${patch.fields.deploymentProfile}`);
		if (patch.poolMaxPoints === null && patch.formula) {
			console.log("  注意：points_pool 不簽＝點數不限，請與商務確認");
		}
	}
};

const main = async () => {
	const apply = parseApplyFlag(process.argv.slice(2));

	const uri = process.env.MONGO_URI || process.env.MONGODB_URI || process.env.DB_URL;
	if (!uri) {
		console.error("缺少 MONGO_URI／MONGODB_URI／DB_URL");
		process.exit(1);
	}

	await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
	try {
		const col = mongoose.connection.collection("licenses");
		const plan = apply ? await applyPlan(col) : await buildPlan(col);

		printPlan(plan);

		const failed = plan.filter(({ error }) => error).length;
		const updated = plan.filter(({ patch }) => patch).length;
		console.log(
			`\n共 ${plan.length} 張：需升級 ${updated} 張、已是新格式 ${plan.length - updated} 張、驗證失敗 ${failed} 張`
		);

		if (failed > 0) {
			console.error("有授權驗證失敗，整批未寫入。請修正上列資料後重跑。");
			process.exitCode = 1;
			return;
		}
		console.log(apply ? `已寫入 ${updated} 張。` : "[dry-run] 尚未寫入，確認無誤後加 --apply。");
	} finally {
		await mongoose.disconnect();
	}
};

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
