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

export const FEATURE_LABELS = Object.freeze(
	Object.fromEntries(Object.entries(FEATURE_META).map(([key, meta]) => [key, meta.label]))
);

export const CENTRAL_FEATURES = Object.freeze(Object.keys(FEATURE_META));

export const CONSTRUCTION_FEATURES = Object.freeze([
	"people_counting",
	"environment",
	"surveillance",
	"vehicle_access",
	"roll_call"
]);

export const getFeatureUnit = (featureKey) => FEATURE_META[featureKey]?.unit || "devices";

export const isPointsPoolMember = (featureKey) => getFeatureUnit(featureKey) === "pool";

/** features[] 內是否有任何點數會計入共用池的模組（含 elevator 的 DI 點） */
export const hasPointsPoolConsumer = (features) =>
	Array.isArray(features) && features.some((feature) => feature === "elevator" || isPointsPoolMember(feature));

export const getFeatureLabel = (featureKey) => FEATURE_LABELS[featureKey] || featureKey;

/** 共用點數池顯示（台／點 UI、Email、PDF 共用） */
export const formatPointsPoolDisplay = (poolQuota) => {
	const maxPoints = poolQuota?.maxPoints;
	if (maxPoints === undefined || maxPoints === null || maxPoints === "") return "不限";
	return `${maxPoints} 點`;
};

/** UI／Email：點數模組顯示「共用點數池」，其餘依 maxDevices 顯示台數 */
export const formatQuotaDisplay = (featureKey, quota) => {
	if (isPointsPoolMember(featureKey)) return "共用點數池";
	const maxDevices = quota?.maxDevices;
	if (maxDevices === undefined || maxDevices === null || maxDevices === "") return "不限";
	return `${maxDevices} 台`;
};
