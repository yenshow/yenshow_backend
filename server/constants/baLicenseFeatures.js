/** quotas 保留鍵：DI／DO 點數池（不是 feature key，不可放進 features[]） */
export const DI_POINTS_KEY = "di_points";
export const DO_POINTS_KEY = "do_points";
export const POINTS_POOL_KEYS = Object.freeze([DI_POINTS_KEY, DO_POINTS_KEY]);
export const LEGACY_POINTS_POOL_KEY = "points_pool";

/** 資訊牆席次：唯一仍以 Feature 鍵帶 maxDevices 的模組 */
export const MULTIMEDIA_KEY = "multimedia";

/**
 * 硬體台數鍵（不是 feature key，不可放進 features[]）
 * wire：quotas.{硬體鍵}.maxDevices
 */
export const HARDWARE_QUOTA_META = Object.freeze({
	access_controllers: { label: "門禁機" },
	people_counting_cameras: { label: "人流攝影機" },
	lpr_cameras: { label: "車牌攝影機" },
	surveillance_cameras: { label: "監控攝影機" },
	fire_detection_cameras: { label: "火災檢測攝影機" },
	intercom_units: { label: "對講機" },
	elevator_controllers: { label: "梯控主機" }
});

export const HARDWARE_QUOTA_KEYS = Object.freeze(Object.keys(HARDWARE_QUOTA_META));

export const HARDWARE_QUOTA_LABELS = Object.freeze(
	Object.fromEntries(Object.entries(HARDWARE_QUOTA_META).map(([key, meta]) => [key, meta.label]))
);

/** 舊 Feature 台數鍵（multimedia 除外）：寫入時拒絕 */
export const LEGACY_FEATURE_DEVICE_KEYS = Object.freeze([
	"people_counting",
	"roll_call",
	"elevator",
	"fire_warning",
	"surveillance",
	"vehicle_access",
	"intercom"
]);

/**
 * 全部授權模組（所有方案的聯集；各方案可簽發的子集見 CENTRAL_FEATURES／CONSTRUCTION_FEATURES）
 * unit：switch=功能開關；devices=資訊牆席次（wire：maxDevices）；pool=點數計入 DI／DO 點數池
 * elevator：功能開關；樓層偵測 DI 點走 DI 點數池；梯控台數走 elevator_controllers
 */
export const FEATURE_META = Object.freeze({
	people_counting: { label: "門禁管理", unit: "switch" },
	roll_call: { label: "時段簽到", unit: "switch" },
	elevator: { label: "電梯管理", unit: "switch" },
	lighting: { label: "照明系統", unit: "pool" },
	hvac: { label: "空調系統", unit: "pool" },
	air_circulation: { label: "空氣循環", unit: "pool" },
	drainage: { label: "排水系統", unit: "pool" },
	power: { label: "電力系統", unit: "pool" },
	energy: { label: "能源管理系統", unit: "pool" },
	fire: { label: "消防系統", unit: "pool" },
	fire_warning: { label: "火災預警", unit: "switch" },
	emergency_rescue: { label: "緊急求救", unit: "pool" },
	smoke_alarm: { label: "煙霧警報", unit: "pool" },
	environment: { label: "環境品質", unit: "pool" },
	surveillance: { label: "影像監控", unit: "switch" },
	vehicle_access: { label: "車輛進出", unit: "switch" },
	multimedia: { label: "多媒體資訊牆席次", unit: "devices" },
	intercom: { label: "對講系統", unit: "switch" },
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
	"roll_call",
	"fire_warning"
]);

/** YSOP 可簽全部硬體鍵；YSOS 不含對講機、梯控主機 */
export const PROFILE_HARDWARE_KEYS = Object.freeze({
	central: HARDWARE_QUOTA_KEYS,
	construction: Object.freeze([
		"access_controllers",
		"people_counting_cameras",
		"lpr_cameras",
		"surveillance_cameras",
		"fire_detection_cameras"
	])
});

/** 各方案新增主 LK 預勾的功能開關 */
export const PROFILE_BASE_FEATURES = Object.freeze({
	central: Object.freeze([
		"people_counting",
		"vehicle_access",
		"surveillance",
		"elevator",
		"intercom",
		"fire_warning",
		"multimedia"
	]),
	construction: Object.freeze(["people_counting", "roll_call", "vehicle_access", "surveillance", "fire_warning"])
});

/** 各方案新增主 LK 的基本數量（表單預填，可修改；格式同 quotas） */
export const PROFILE_BASE_QUOTAS = Object.freeze({
	central: Object.freeze({
		access_controllers: { maxDevices: 2 },
		people_counting_cameras: { maxDevices: 2 },
		lpr_cameras: { maxDevices: 2 },
		surveillance_cameras: { maxDevices: 2 },
		fire_detection_cameras: { maxDevices: 1 },
		intercom_units: { maxDevices: 1 },
		elevator_controllers: { maxDevices: 2 },
		multimedia: { maxDevices: 1 },
		[DI_POINTS_KEY]: { maxPoints: 16 },
		[DO_POINTS_KEY]: { maxPoints: 2 }
	}),
	construction: Object.freeze({
		access_controllers: { maxDevices: 2 },
		people_counting_cameras: { maxDevices: 2 },
		lpr_cameras: { maxDevices: 2 },
		surveillance_cameras: { maxDevices: 2 },
		fire_detection_cameras: { maxDevices: 2 },
		[DI_POINTS_KEY]: { maxPoints: 2 },
		[DO_POINTS_KEY]: { maxPoints: 0 }
	})
});

export const getFeatureUnit = (featureKey) => FEATURE_META[featureKey]?.unit || "switch";

export const isPointsPoolMember = (featureKey) => getFeatureUnit(featureKey) === "pool";

export const isPointsPoolKey = (key) => POINTS_POOL_KEYS.includes(key);

export const isHardwareQuotaKey = (key) => HARDWARE_QUOTA_KEYS.includes(key);

export const isLegacyFeatureDeviceKey = (key) => LEGACY_FEATURE_DEVICE_KEYS.includes(key);

export const isSeatFeature = (featureKey) => featureKey === MULTIMEDIA_KEY;

export const getAllowedHardwareKeysByProfile = (deploymentProfile) => {
	if (deploymentProfile === "construction") return [...PROFILE_HARDWARE_KEYS.construction];
	return [...PROFILE_HARDWARE_KEYS.central];
};

export const getHardwareQuotaLabel = (hardwareKey) => HARDWARE_QUOTA_LABELS[hardwareKey] || hardwareKey;

/** features[] 內是否有任何點數會計入點數池的模組（含 elevator 的 DI 點） */
export const hasPointsPoolConsumer = (features) =>
	Array.isArray(features) && features.some((feature) => feature === "elevator" || isPointsPoolMember(feature));

const isBlankPoints = (value) => value === undefined || value === null || value === "";

/** quotas 內是否有設定 di_points 或 do_points 的 maxPoints */
export const hasPointsPoolQuota = (quotas) =>
	Boolean(quotas) && typeof quotas === "object" && POINTS_POOL_KEYS.some((key) => !isBlankPoints(quotas[key]?.maxPoints));

/** quotas 內是否有設定任一硬體鍵的 maxDevices（含 0） */
export const hasHardwareQuota = (quotas) =>
	Boolean(quotas) && typeof quotas === "object" && HARDWARE_QUOTA_KEYS.some((key) => !isBlankPoints(quotas[key]?.maxDevices));

/** UI／Email／PDF 是否需要列出 DI／DO 點數池 */
export const hasPointsPoolScope = (features, quotas) => hasPointsPoolConsumer(features) || hasPointsPoolQuota(quotas);

export const getFeatureLabel = (featureKey) => FEATURE_LABELS[featureKey] || featureKey;

/** DI／DO 點數池顯示（台／點 UI、Email、PDF 共用） */
export const formatPointsPoolDisplay = (poolQuota) =>
	isBlankPoints(poolQuota?.maxPoints) ? "不限" : `${poolQuota.maxPoints} 點`;

export const formatMaxDevicesDisplay = (quota, unitLabel = "台") => {
	const maxDevices = quota?.maxDevices;
	if (maxDevices === undefined || maxDevices === null || maxDevices === "") return "不限";
	return `${maxDevices} ${unitLabel}`;
};

/** UI／Email：點數模組顯示「DI／DO 點數池」；資訊牆顯示席次；其餘開關顯示「已授權」 */
export const formatQuotaDisplay = (featureKey, quota) => {
	if (isPointsPoolMember(featureKey)) return "DI／DO 點數池";
	if (isSeatFeature(featureKey)) return formatMaxDevicesDisplay(quota, "席");
	return "已授權";
};

export const formatHardwareQuotaDisplay = (quota) => formatMaxDevicesDisplay(quota, "台");
