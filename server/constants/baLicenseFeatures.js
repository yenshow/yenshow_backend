/** quotas 保留鍵：DI／DO 點數池（不是 feature key，不可放進 features[]） */
export const DI_POINTS_KEY = "di_points";
export const DO_POINTS_KEY = "do_points";
export const POINTS_POOL_KEYS = Object.freeze([DI_POINTS_KEY, DO_POINTS_KEY]);
export const LEGACY_POINTS_POOL_KEY = "points_pool";

/**
 * 全部授權模組（所有方案的聯集；各方案可簽發的子集見 CENTRAL_FEATURES／CONSTRUCTION_FEATURES）
 * unit：devices=台數（wire：maxDevices）；pool=點數計入 DI／DO 點數池（quotas.di_points / do_points.maxPoints）
 * elevator：台數用 maxDevices；樓層偵測 DI 點走 DI 點數池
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
	fire_warning: { label: "火災預警", unit: "devices" },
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

export const ALL_FEATURES = Object.freeze(Object.keys(FEATURE_META));

/** YSOP 可簽發模組：不提供時段簽到 */
export const CENTRAL_FEATURES = Object.freeze(ALL_FEATURES.filter((key) => key !== "roll_call"));

export const CONSTRUCTION_FEATURES = Object.freeze([
	"people_counting",
	"environment",
	"surveillance",
	"vehicle_access",
	"roll_call"
]);

/** 各方案新增主 LK 的基本數量（表單預填，可修改；格式同 quotas） */
export const PROFILE_BASE_QUOTAS = Object.freeze({
	central: Object.freeze({
		people_counting: { maxDevices: 2 },
		vehicle_access: { maxDevices: 2 },
		surveillance: { maxDevices: 2 },
		elevator: { maxDevices: 2 },
		intercom: { maxDevices: 1 },
		fire_warning: { maxDevices: 1 },
		multimedia: { maxDevices: 1 },
		[DI_POINTS_KEY]: { maxPoints: 16 },
		[DO_POINTS_KEY]: { maxPoints: 2 }
	}),
	construction: Object.freeze({
		people_counting: { maxDevices: 2 },
		roll_call: { maxDevices: 2 },
		vehicle_access: { maxDevices: 2 },
		surveillance: { maxDevices: 2 },
		[DI_POINTS_KEY]: { maxPoints: 2 },
		[DO_POINTS_KEY]: { maxPoints: 0 }
	})
});

export const getFeatureUnit = (featureKey) => FEATURE_META[featureKey]?.unit || "devices";

export const isPointsPoolMember = (featureKey) => getFeatureUnit(featureKey) === "pool";

export const isPointsPoolKey = (key) => POINTS_POOL_KEYS.includes(key);

/** features[] 內是否有任何點數會計入點數池的模組（含 elevator 的 DI 點） */
export const hasPointsPoolConsumer = (features) =>
	Array.isArray(features) && features.some((feature) => feature === "elevator" || isPointsPoolMember(feature));

const isBlankPoints = (value) => value === undefined || value === null || value === "";

/** quotas 內是否有設定 di_points 或 do_points 的 maxPoints */
export const hasPointsPoolQuota = (quotas) =>
	Boolean(quotas) && typeof quotas === "object" && POINTS_POOL_KEYS.some((key) => !isBlankPoints(quotas[key]?.maxPoints));

/** UI／Email／PDF 是否需要列出 DI／DO 點數池 */
export const hasPointsPoolScope = (features, quotas) => hasPointsPoolConsumer(features) || hasPointsPoolQuota(quotas);

export const getFeatureLabel = (featureKey) => FEATURE_LABELS[featureKey] || featureKey;

/** DI／DO 點數池顯示（台／點 UI、Email、PDF 共用） */
export const formatPointsPoolDisplay = (poolQuota) =>
	isBlankPoints(poolQuota?.maxPoints) ? "不限" : `${poolQuota.maxPoints} 點`;

/** UI／Email：點數模組顯示「DI／DO 點數池」，其餘依 maxDevices 顯示台數 */
export const formatQuotaDisplay = (featureKey, quota) => {
	if (isPointsPoolMember(featureKey)) return "DI／DO 點數池";
	const maxDevices = quota?.maxDevices;
	if (maxDevices === undefined || maxDevices === null || maxDevices === "") return "不限";
	return `${maxDevices} 台`;
};
