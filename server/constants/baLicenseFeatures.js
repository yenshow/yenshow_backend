/** 舊鍵 → 正式鍵 */
export const LEGACY_FEATURE_KEY_MAP = Object.freeze({
	access_security: "intercom"
});

/** quotas 保留鍵：所有「點」共用一個點數池（不是 feature key，不可放進 features[]） */
export const POINTS_POOL_KEY = "points_pool";

/**
 * BA central 白名單 18 鍵（與 BA FEATURE_KEYS_CENTRAL 完全一致）
 * unit：devices=台數（wire：maxDevices）；pool=點數計入共用點數池（quotas.points_pool.maxPoints）
 * elevator：台數用 maxDevices；樓層偵測 DI 點走共用點數池
 */
export const FEATURE_META = Object.freeze({
	people_counting: { label: "門禁管理", unit: "devices" },
	roll_call: { label: "時段簽到", unit: "devices" },
	elevator: { label: "電梯管理", unit: "devices" },
	lighting: { label: "照明系統", unit: "pool" },
	hvac: { label: "空調系統", unit: "pool" },
	air_circulation: { label: "空氣循環", unit: "pool" },
	drainage: { label: "排水系統", unit: "pool" },
	power: { label: "電力系統", unit: "pool" },
	energy: { label: "能源管理系統", unit: "pool" },
	fire: { label: "消防系統", unit: "pool" },
	emergency_rescue: { label: "緊急求救", unit: "pool" },
	smoke_alarm: { label: "煙霧警報", unit: "pool" },
	environment: { label: "環境品質", unit: "pool" },
	surveillance: { label: "影像監控", unit: "devices" },
	vehicle_access: { label: "車輛進出", unit: "devices" },
	multimedia: { label: "多媒體資訊牆席次", unit: "devices" },
	intercom: { label: "對講系統", unit: "devices" },
	security: { label: "保全系統", unit: "pool" }
});

export const FEATURE_LABELS = Object.freeze({
	...Object.fromEntries(Object.entries(FEATURE_META).map(([k, v]) => [k, v.label])),
	access_security: "對講系統",
	visitor: "訪客系統"
});

export const CENTRAL_FEATURES = Object.freeze(Object.keys(FEATURE_META));

export const CONSTRUCTION_FEATURES = Object.freeze([
	"people_counting",
	"environment",
	"surveillance",
	"vehicle_access",
	"roll_call"
]);

/** Mongoose enum：正式鍵＋舊鍵 */
export const LICENSE_FEATURE_ENUM = Object.freeze([...CENTRAL_FEATURES, "access_security", "visitor"]);

export const normalizeFeatureKey = (featureKey) => {
	if (typeof featureKey !== "string") return featureKey;
	return Object.hasOwn(LEGACY_FEATURE_KEY_MAP, featureKey) ? LEGACY_FEATURE_KEY_MAP[featureKey] : featureKey;
};

export const getFeatureUnit = (featureKey) => {
	const key = normalizeFeatureKey(featureKey);
	return FEATURE_META[key]?.unit || "devices";
};

export const isPointsPoolMember = (featureKey) => getFeatureUnit(featureKey) === "pool";

/** features[] 內是否有任何點數會計入共用池的模組（含 elevator 的 DI 點） */
export const hasPointsPoolConsumer = (features) =>
	Array.isArray(features) &&
	features.some((f) => {
		const key = normalizeFeatureKey(f);
		return key === "elevator" || isPointsPoolMember(key);
	});

export const getFeatureLabel = (featureKey) => {
	const key = normalizeFeatureKey(featureKey);
	return FEATURE_LABELS[key] || FEATURE_LABELS[featureKey] || featureKey;
};

/** 共用點數池顯示（台／點 UI、Email、PDF 共用） */
export const formatPointsPoolDisplay = (poolQuota) => {
	const maxPoints = poolQuota?.maxPoints;
	if (maxPoints === undefined || maxPoints === null || maxPoints === "") return "不限";
	return `${maxPoints} 點`;
};

/**
 * UI／Email／PDF：依單位格式化（台／共用池）
 * 舊格式（池成員 maxDevices、電梯 maxPoints）尚未換算前仍可顯示
 */
export const formatQuotaDisplay = (featureKey, quota) => {
	const unit = getFeatureUnit(featureKey);
	const isObject = quota != null && typeof quota === "object" && !Array.isArray(quota);

	const fmt = (n, suffix) => {
		if (n === undefined || n === null || n === "") return null;
		return `${n} ${suffix}`;
	};

	if (unit === "pool") {
		const legacyPoints = isObject ? fmt(quota.maxDevices, "點") : null;
		return legacyPoints ? `${legacyPoints}（舊格式）` : "共用點數池";
	}

	if (!isObject) return "不限";
	const devices = fmt(quota.maxDevices, "台");
	const legacyPoints = featureKey === "elevator" ? fmt(quota.maxPoints, "點") : null;
	if (devices && legacyPoints) return `${devices}／${legacyPoints}（舊格式）`;
	return devices || (legacyPoints ? `${legacyPoints}（舊格式）` : "不限");
};
