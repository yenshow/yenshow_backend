/**
 * 授權資料升級規則（純函式，不連資料庫）。舊格式知識只存在於此，應用程式本體不再相容舊格式。
 *
 * 單張授權的轉換：
 * - features：access_security → intercom、移除已廢止的 visitor、去重
 * - quotas：access_security → intercom（兩者並存取較大 maxDevices）、移除 visitor
 * - 點數：池成員各自 maxDevices ＋ 電梯 maxPoints → quotas.points_pool.maxPoints（加總）
 *   - 已有 points_pool：以它為準，丟棄舊欄位
 *   - 任一已選池成員舊配額為「不限」→ 不簽 points_pool（維持不限）
 *   - 電梯舊 maxPoints 未簽時，不視為「不限」觸發條件（僅「若有」才加總）
 * - deploymentProfile：center → central
 */
import { POINTS_POOL_KEY, isPointsPoolMember } from "../../constants/baLicenseFeatures.js";

const LEGACY_INTERCOM_KEY = "access_security";
const RETIRED_FEATURE_KEYS = new Set(["visitor"]);

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const toCurrentKey = (key) => (key === LEGACY_INTERCOM_KEY ? "intercom" : key);

const migrateFeatureKeys = (features) => {
	const current = Array.isArray(features) ? features : [];
	const next = [];
	for (const raw of current) {
		const key = toCurrentKey(raw);
		if (RETIRED_FEATURE_KEYS.has(key) || next.includes(key)) continue;
		next.push(key);
	}
	const changed = next.length !== current.length || next.some((key, index) => key !== current[index]);
	return { features: next, changed };
};

const mergeDeviceQuota = (existing, incoming) => {
	if (!isPlainObject(existing)) return incoming;
	const bothNumbers = isPlainObject(incoming) && typeof existing.maxDevices === "number" && typeof incoming.maxDevices === "number";
	return bothNumbers ? { ...existing, maxDevices: Math.max(existing.maxDevices, incoming.maxDevices) } : existing;
};

/** 舊鍵改名、移除 visitor；回傳新 map 與是否有變動 */
const renameLegacyQuotaKeys = (quotas) => {
	const source = {};
	let changed = false;
	for (const [rawKey, value] of Object.entries(quotas)) {
		if (RETIRED_FEATURE_KEYS.has(rawKey)) {
			changed = true;
			continue;
		}
		const key = toCurrentKey(rawKey);
		if (key !== rawKey) changed = true;
		source[key] = Object.hasOwn(source, key) ? mergeDeviceQuota(source[key], value) : value;
	}
	return { source, changed };
};

/** 池成員舊 maxDevices ＋ 電梯舊 maxPoints → 池點數；有成員為不限則回傳 null */
const sumLegacyPoints = (source, features) => {
	const terms = [];
	let sum = 0;
	let hasUnlimitedMember = false;

	for (const key of features.filter(isPointsPoolMember)) {
		const legacyPoints = source[key]?.maxDevices;
		if (typeof legacyPoints === "number") sum += legacyPoints;
		else hasUnlimitedMember = true;
		terms.push(`${key}=${typeof legacyPoints === "number" ? legacyPoints : "不限"}`);
	}

	const elevatorPoints = features.includes("elevator") ? source.elevator?.maxPoints : undefined;
	if (typeof elevatorPoints === "number") {
		sum += elevatorPoints;
		terms.push(`elevator.maxPoints=${elevatorPoints}`);
	}

	if (hasUnlimitedMember) {
		return { poolMaxPoints: null, formula: `${terms.join(" + ")} → 有池成員為不限，不簽 ${POINTS_POOL_KEY}（不限）` };
	}
	if (terms.length === 0) return { poolMaxPoints: null, formula: "" };
	return { poolMaxPoints: sum, formula: `${terms.join(" + ")} = ${sum}` };
};

const migrateQuotas = (quotas, features) => {
	if (!isPlainObject(quotas)) return { quotas, changed: false, poolMaxPoints: null, formula: "" };

	const { source, changed: renamed } = renameLegacyQuotaKeys(quotas);
	let changed = renamed;

	const out = {};
	for (const [key, value] of Object.entries(source)) {
		if (key === POINTS_POOL_KEY) continue;
		if (isPointsPoolMember(key)) {
			changed = true;
			continue;
		}
		if (key === "elevator" && isPlainObject(value) && Object.hasOwn(value, "maxPoints")) {
			changed = true;
			out.elevator = { maxDevices: value.maxDevices ?? null };
			continue;
		}
		out[key] = value;
	}

	const hasExplicitPool = Object.hasOwn(source, POINTS_POOL_KEY);
	let poolMaxPoints = null;
	let formula = "";
	if (hasExplicitPool) {
		poolMaxPoints = source[POINTS_POOL_KEY]?.maxPoints ?? null;
		formula = `既有 ${POINTS_POOL_KEY}.maxPoints=${poolMaxPoints ?? "不限"}`;
		if (poolMaxPoints === null) changed = true;
		else out[POINTS_POOL_KEY] = source[POINTS_POOL_KEY];
	} else {
		({ poolMaxPoints, formula } = sumLegacyPoints(source, features));
		if (poolMaxPoints !== null) {
			changed = true;
			out[POINTS_POOL_KEY] = { maxPoints: poolMaxPoints };
		}
	}

	if (!changed) return { quotas, changed, poolMaxPoints, formula };
	return { quotas: Object.keys(out).length > 0 ? out : null, changed, poolMaxPoints, formula };
};

/**
 * @param {{ features?: string[], quotas?: object|null, deploymentProfile?: string }} doc
 * @returns {null | { fields: object, poolMaxPoints: number|null, formula: string }}
 *   null＝已是新格式，不需更新；fields 為要 $set 的欄位（deploymentProfile 僅在需要修正時出現）
 */
export const migrateLicenseDoc = (doc) => {
	const featureResult = migrateFeatureKeys(doc.features);
	const quotaResult = migrateQuotas(doc.quotas, featureResult.features);
	const profileChanged = doc.deploymentProfile === "center";

	if (!featureResult.changed && !quotaResult.changed && !profileChanged) return null;

	return {
		fields: {
			features: featureResult.features,
			quotas: quotaResult.quotas ?? null,
			...(profileChanged && { deploymentProfile: "central" })
		},
		poolMaxPoints: quotaResult.poolMaxPoints,
		formula: quotaResult.formula
	};
};
