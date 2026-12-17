/**
 * 升級日人工換算：舊格式配額（池成員 maxDevices、電梯 maxPoints）→ quotas.points_pool.maxPoints
 *
 * 規則（見 docs/license-platform-quota-change-guide.md）：
 * - 只處理「指定的單一客戶主 LK」及其下所有副 LK，不提供全量批次。
 * - 預設 dry-run：只印出「換算前 → 換算後」與計算式，供商務確認；加 --apply 才寫入。
 * - --apply 使用 MongoDB 交易，需連到支援交易的 replica set 或 sharded cluster。
 * - 已是新格式（無舊欄位）者略過。
 * - 任一已選池成員舊合約為「不限」→ 不簽 points_pool（維持不限）。
 * - 電梯舊 maxPoints 未簽時不視為「不限」觸發條件（僅「若有」才加總），請商務確認。
 *
 * 用法（於 server 目錄、已載入 Mongo 連線環境變數）：
 *   node scripts/mongoDB/convert-quotas-to-points-pool.js --license-key XXXX-XXXX-XXXX-XXXX
 *   node scripts/mongoDB/convert-quotas-to-points-pool.js --id <mongoId>
 *   node scripts/mongoDB/convert-quotas-to-points-pool.js --license-key XXXX-XXXX-XXXX-XXXX --apply
 */
import mongoose from "mongoose";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import {
	buildMainLicenseChildrenFilter,
	convertLegacyQuotasToPointsPool,
	LICENSE_EXT_SORT,
	validateQuotas
} from "../../services/licenseShared.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const parseTarget = (args) => {
	const apply = args.includes("--apply");
	const targetArgs = args.filter((arg) => arg !== "--apply");
	const [selector, value] = targetArgs;
	if (
		targetArgs.length !== 2 ||
		!["--license-key", "--id"].includes(selector) ||
		!value.trim() ||
		value.startsWith("-")
	) {
		throw new Error("用法：請指定 --license-key <主LK> 或 --id <mongoId>，可加 --apply");
	}
	if (selector === "--id" && !mongoose.Types.ObjectId.isValid(value)) {
		throw new Error("--id 必須是有效的 MongoDB ObjectId");
	}
	const filter = selector === "--id" ? { _id: new mongoose.Types.ObjectId(value) } : { licenseKey: value };
	return { apply, filter };
};

const describeDoc = (doc) =>
	`${doc.parentLicenseKey || doc.parentLicenseId ? "副 LK" : "主 LK"} ${doc.licenseKey || "(尚未審核)"} ` +
	`[${doc.status}] 客戶：${doc.customerName} 訂單：${doc.orderNumber ?? "-"} (_id=${doc._id})`;

const buildPatch = (doc) => {
	try {
		const result = convertLegacyQuotasToPointsPool(doc.features, doc.quotas);
		if (!result.converted) return null;
		return { ...result, quotas: validateQuotas(result.quotas, doc.features) };
	} catch (error) {
		throw new Error(`${describeDoc(doc)}：${error.message}`, { cause: error });
	}
};

const buildPlan = async (col, filter, session) => {
	const main = await col.findOne(filter, { session });
	if (!main) throw new Error("找不到指定的授權");
	if (main.parentLicenseKey || main.parentLicenseId) {
		throw new Error("請指定「主 LK」，副 LK 會一併處理");
	}

	const children = await col.find(buildMainLicenseChildrenFilter(main), { session }).sort(LICENSE_EXT_SORT).toArray();
	return [main, ...children].map((doc) => ({ doc, patch: buildPatch(doc) }));
};

const applyPlan = (col, filter) =>
	mongoose.connection.transaction(
		async (session) => {
			const plan = await buildPlan(col, filter, session);
			for (const { doc, patch } of plan) {
				if (!patch) continue;
				const result = await col.updateOne(
					{ _id: doc._id },
					{ $set: { quotas: patch.quotas, updatedAt: new Date() } },
					{ session }
				);
				if (result.matchedCount !== 1) {
					throw new Error(`更新失敗：${describeDoc(doc)}`);
				}
			}
			return plan;
		},
		{ readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } }
	);

const main = async () => {
	const { apply, filter } = parseTarget(process.argv.slice(2));

	const uri = process.env.MONGO_URI || process.env.MONGODB_URI || process.env.DB_URL;
	if (!uri) {
		console.error("缺少 MONGO_URI／MONGODB_URI／DB_URL");
		process.exit(1);
	}

	await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
	try {
		const col = mongoose.connection.collection("licenses");
		const plan = apply ? await applyPlan(col, filter) : await buildPlan(col, filter);

		let updated = 0;
		for (const { doc, patch } of plan) {
			console.log(`\n${describeDoc(doc)}`);
			if (!patch) {
				console.log("  略過：已是新格式或無配額");
				continue;
			}
			console.log("  換算前：", JSON.stringify(doc.quotas));
			console.log("  換算後：", JSON.stringify(patch.quotas));
			console.log(`  計算式：${patch.formula || "（無池點數）"}`);
			if (patch.poolMaxPoints === null) {
				console.log("  注意：points_pool 不簽＝點數不限，請與商務確認");
			}
			updated += 1;
		}

		console.log(
			`\n完成：共 ${plan.length} 張，${apply ? "已更新" : "[dry-run] 將更新"} ${updated} 張` +
				(apply ? "" : "（加 --apply 才寫入）")
		);
	} finally {
		await mongoose.disconnect();
	}
};

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
