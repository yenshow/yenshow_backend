/**
 * 既有 Feature 台數鍵授權：盤點與依人工對照檔遷移至硬體台數鍵（規則見 licenseQuotaMigration.js）
 *
 * 用法（於 server 目錄、已載入 Mongo 連線環境變數）：
 *   npm run migrate-license-hardware-quotas                                   # 盤點，印出對照範本
 *   npm run migrate-license-hardware-quotas -- --out mapping.json             # 盤點，輸出對照範本檔
 *   npm run migrate-license-hardware-quotas -- --map mapping.json             # dry-run 預覽
 *   npm run migrate-license-hardware-quotas -- --map mapping.json --apply     # 寫入
 *
 * mapping.json：[{ "id": "<_id>", "access_controllers": 10, "people_counting_cameras": 4, ... }, ...]
 * 範本中各硬體鍵預設為 null（不限），請依合約填寫後再執行。數值不自動換算。
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { HARDWARE_QUOTA_KEYS, LEGACY_FEATURE_DEVICE_KEYS } from "../../constants/baLicenseFeatures.js";
import { LICENSE_EXT_SORT } from "../../services/licenseShared.js";
import {
	buildMigratedHardwareQuotas,
	hasLegacyFeatureDeviceQuota,
	pickLegacyFeatureDeviceQuotas
} from "./licenseQuotaMigration.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const parseArgs = (args) => {
	const options = { apply: false, out: null, map: null };
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === "--apply") options.apply = true;
		else if (arg === "--out") options.out = args[++i];
		else if (arg === "--map") options.map = args[++i];
		else throw new Error(`不支援的參數：${arg}（支援 --out <file>、--map <file>、--apply）`);
	}
	if (options.apply && !options.map) throw new Error("--apply 必須搭配 --map <file>");
	return options;
};

const describeDoc = (doc) =>
	`${doc.parentLicenseKey || doc.parentLicenseId ? "副 LK" : "主 LK"} ${doc.licenseKey || "(尚未審核)"} ` +
	`[${doc.status}] 客戶：${doc.customerName} 訂單：${doc.orderNumber ?? "-"} (_id=${doc._id})`;

const legacyQuotaFilter = {
	$or: LEGACY_FEATURE_DEVICE_KEYS.map((key) => ({ [`quotas.${key}`]: { $exists: true } }))
};

const emptyHardwareTemplate = () => Object.fromEntries(HARDWARE_QUOTA_KEYS.map((key) => [key, null]));

const runAudit = async (col, outPath) => {
	const docs = await col.find(legacyQuotaFilter).sort(LICENSE_EXT_SORT).toArray();

	for (const doc of docs) {
		console.log(`${describeDoc(doc)} 舊台數=${JSON.stringify(pickLegacyFeatureDeviceQuotas(doc.quotas))}`);
	}
	console.log(`\n共 ${docs.length} 張含舊 Feature 台數鍵`);

	const template = docs.map((doc) => ({
		id: String(doc._id),
		licenseKey: doc.licenseKey ?? null,
		customerName: doc.customerName ?? null,
		orderNumber: doc.orderNumber ?? null,
		isExtension: Boolean(doc.parentLicenseKey || doc.parentLicenseId),
		legacyFeatureDevices: pickLegacyFeatureDeviceQuotas(doc.quotas),
		...emptyHardwareTemplate()
	}));
	const json = `${JSON.stringify(template, null, 2)}\n`;
	if (!outPath) return console.log(json);
	fs.writeFileSync(path.resolve(outPath), json, "utf8");
	console.log(`對照範本已輸出：${path.resolve(outPath)}`);
};

const pickHardwareCounts = (entry) =>
	Object.fromEntries(HARDWARE_QUOTA_KEYS.filter((key) => Object.hasOwn(entry, key)).map((key) => [key, entry[key]]));

const runMigration = async (col, mapPath, apply) => {
	const entries = JSON.parse(fs.readFileSync(path.resolve(mapPath), "utf8"));
	if (!Array.isArray(entries)) throw new Error("對照檔必須為陣列");

	const operations = [];
	for (const entry of entries) {
		const doc = await col.findOne({ _id: new mongoose.Types.ObjectId(entry.id) });
		if (!doc) throw new Error(`找不到授權 _id=${entry.id}`);
		if (!hasLegacyFeatureDeviceQuota(doc.quotas) && !HARDWARE_QUOTA_KEYS.some((key) => Object.hasOwn(entry, key))) {
			throw new Error(`授權 _id=${entry.id} 沒有舊 Feature 台數鍵，且對照檔未提供硬體台數`);
		}
		const quotas = buildMigratedHardwareQuotas(doc.quotas, pickHardwareCounts(entry));
		console.log(`${describeDoc(doc)}\n  換算前：${JSON.stringify(doc.quotas)}\n  換算後：${JSON.stringify(quotas)}`);
		operations.push({ updateOne: { filter: { _id: doc._id }, update: { $set: { quotas, updatedAt: new Date() } } } });
	}

	if (!apply) return console.log(`\n[dry-run] 預計更新 ${operations.length} 張，確認無誤後加 --apply。`);
	if (operations.length > 0) await col.bulkWrite(operations);
	console.log(
		`\n已寫入 ${operations.length} 張。請通知現場於 BA「授權管理」重新啟用或重新匯入回應檔。` +
			`主 LK 重新啟用會清空副 LK，副 LK 須依序再追加。`
	);
};

const main = async () => {
	const options = parseArgs(process.argv.slice(2));
	const uri = process.env.MONGO_URI || process.env.MONGODB_URI || process.env.DB_URL;
	if (!uri) throw new Error("缺少 MONGO_URI／MONGODB_URI／DB_URL");

	await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
	try {
		const col = mongoose.connection.collection("licenses");
		if (options.map) await runMigration(col, options.map, options.apply);
		else await runAudit(col, options.out);
	} finally {
		await mongoose.disconnect();
	}
};

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
