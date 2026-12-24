/** quotas 保留鍵：DI／DO 點數池（不是 feature key） */
export const DI_POINTS_KEY = 'di_points'
export const DO_POINTS_KEY = 'do_points'
export const POINTS_POOL_KEYS = Object.freeze([DI_POINTS_KEY, DO_POINTS_KEY])

/** 資訊牆席次：唯一仍以 Feature 鍵帶 maxDevices 的模組 */
export const MULTIMEDIA_KEY = 'multimedia'

/**
 * 硬體台數鍵（不是 feature key，不可放進 features[]）
 * 對齊後端 constants/baLicenseFeatures.js
 */
export const HARDWARE_QUOTA_META = Object.freeze({
  access_controllers: { label: '門禁機' },
  people_counting_cameras: { label: '人流攝影機' },
  lpr_cameras: { label: '車牌攝影機' },
  surveillance_cameras: { label: '監控攝影機' },
  fire_detection_cameras: { label: '火災檢測攝影機' },
  intercom_units: { label: '對講機' },
  elevator_controllers: { label: '梯控主機' },
})

export const HARDWARE_QUOTA_KEYS = Object.freeze(Object.keys(HARDWARE_QUOTA_META))

export const HARDWARE_QUOTA_FIELDS = Object.freeze(
  HARDWARE_QUOTA_KEYS.map((key) => ({ key, label: HARDWARE_QUOTA_META[key].label })),
)

/**
 * 前端授權模組目錄（對齊後端 constants/baLicenseFeatures.js）
 * unit：switch=功能開關；devices=資訊牆席次（maxDevices）；pool=點數計入 DI／DO 點數池
 * elevator：功能開關，樓層偵測 DI 點走 DI 點數池；梯控台數走 elevator_controllers
 */
export const BA_FEATURES = Object.freeze([
  { value: 'people_counting', label: '門禁管理', unit: 'switch' },
  { value: 'roll_call', label: '時段簽到', unit: 'switch' },
  { value: 'elevator', label: '電梯管理', unit: 'switch' },
  { value: 'lighting', label: '照明系統', unit: 'pool' },
  { value: 'hvac', label: '空調系統', unit: 'pool' },
  { value: 'air_circulation', label: '空氣循環', unit: 'pool' },
  { value: 'drainage', label: '排水系統', unit: 'pool' },
  { value: 'power', label: '電力系統', unit: 'pool' },
  { value: 'energy', label: '能源管理系統', unit: 'pool' },
  { value: 'fire', label: '消防系統', unit: 'pool' },
  { value: 'fire_warning', label: '火災預警', unit: 'switch' },
  { value: 'emergency_rescue', label: '緊急求救', unit: 'pool' },
  { value: 'smoke_alarm', label: '煙霧警報', unit: 'pool' },
  { value: 'environment', label: '環境品質', unit: 'pool' },
  { value: 'surveillance', label: '影像監控', unit: 'switch' },
  { value: 'vehicle_access', label: '車輛進出', unit: 'switch' },
  { value: 'multimedia', label: '多媒體資訊牆席次', unit: 'devices' },
  { value: 'intercom', label: '對講系統', unit: 'switch' },
  { value: 'security', label: '保全系統', unit: 'pool' },
])

const CONSTRUCTION_KEYS = Object.freeze([
  'people_counting',
  'environment',
  'surveillance',
  'vehicle_access',
  'roll_call',
  'fire_warning',
])

const FEATURE_BY_VALUE = Object.freeze(Object.fromEntries(BA_FEATURES.map((f) => [f.value, f])))

export const getFeatureUnit = (featureKey) => FEATURE_BY_VALUE[featureKey]?.unit || 'switch'

export const isPointsPoolMember = (featureKey) => getFeatureUnit(featureKey) === 'pool'

export const isPointsPoolKey = (key) => POINTS_POOL_KEYS.includes(key)

export const isHardwareQuotaKey = (key) => HARDWARE_QUOTA_KEYS.includes(key)

export const isSeatFeature = (featureKey) => featureKey === MULTIMEDIA_KEY

export const usesPointsPool = (featureKey) =>
  featureKey === 'elevator' || isPointsPoolMember(featureKey)

/** features 內是否有任何點數會計入點數池的模組（含 elevator 的 DI 點） */
export const hasPointsPoolConsumer = (features) =>
  Array.isArray(features) && features.some(usesPointsPool)

const isBlankPoints = (value) => value === undefined || value === null || value === ''

/** quotas 內是否有設定 di_points 或 do_points 的 maxPoints */
export const hasPointsPoolQuota = (quotas) =>
  Boolean(quotas) &&
  typeof quotas === 'object' &&
  POINTS_POOL_KEYS.some((key) => !isBlankPoints(quotas[key]?.maxPoints))

/** quotas 內是否有設定任一硬體鍵的 maxDevices（含 0） */
export const hasHardwareQuota = (quotas) =>
  Boolean(quotas) &&
  typeof quotas === 'object' &&
  HARDWARE_QUOTA_KEYS.some((key) => !isBlankPoints(quotas[key]?.maxDevices))

/** 是否需要列出 DI／DO 點數池 */
export const hasPointsPoolScope = (features, quotas) =>
  hasPointsPoolConsumer(features) || hasPointsPoolQuota(quotas)

/** DI／DO 點數池欄位說明（表單、檢視共用） */
export const POINTS_POOL_FIELDS = Object.freeze([
  { key: DI_POINTS_KEY, label: 'DI 點數', hint: '數位輸入 DI、唯讀 AI、環境／能源參數、電梯樓層偵測' },
  { key: DO_POINTS_KEY, label: 'DO 點數', hint: '數位輸出 DO、可寫類比輸出 AO（空調設定溫度、風速）' },
])

export const getFeatureLabel = (featureKey) => FEATURE_BY_VALUE[featureKey]?.label || featureKey

export const getHardwareQuotaLabel = (hardwareKey) => HARDWARE_QUOTA_META[hardwareKey]?.label || hardwareKey

/** 功能開關同一列可填的硬體台數；門禁管理含門禁機與人流攝影機 */
export const FEATURE_HARDWARE_KEYS = Object.freeze({
  people_counting: Object.freeze(['access_controllers', 'people_counting_cameras']),
  vehicle_access: Object.freeze(['lpr_cameras']),
  surveillance: Object.freeze(['surveillance_cameras']),
  fire_warning: Object.freeze(['fire_detection_cameras']),
  intercom: Object.freeze(['intercom_units']),
  elevator: Object.freeze(['elevator_controllers']),
})

export const getFeatureHardwareKeys = (featureKey) => FEATURE_HARDWARE_KEYS[featureKey] || []

/** YSOP 不提供時段簽到 */
const CENTRAL_KEYS = Object.freeze(
  BA_FEATURES.map((f) => f.value).filter((key) => key !== 'roll_call'),
)

export const getAllowedFeatureKeysByProfile = (deploymentProfile) => {
  if (deploymentProfile === 'construction') return [...CONSTRUCTION_KEYS]
  return [...CENTRAL_KEYS]
}

const CONSTRUCTION_HARDWARE_KEYS = Object.freeze([
  'access_controllers',
  'people_counting_cameras',
  'lpr_cameras',
  'surveillance_cameras',
  'fire_detection_cameras',
])

export const getAllowedHardwareKeysByProfile = (deploymentProfile) => {
  if (deploymentProfile === 'construction') return [...CONSTRUCTION_HARDWARE_KEYS]
  return [...HARDWARE_QUOTA_KEYS]
}

/** 各方案新增主 LK 預勾的功能開關（對齊後端 PROFILE_BASE_FEATURES） */
const PROFILE_BASE_FEATURES = Object.freeze({
  central: Object.freeze([
    'people_counting',
    'vehicle_access',
    'surveillance',
    'elevator',
    'intercom',
    'fire_warning',
    'multimedia',
  ]),
  construction: Object.freeze([
    'people_counting',
    'roll_call',
    'vehicle_access',
    'surveillance',
    'fire_warning',
  ]),
})

/** 各方案新增主 LK 的基本數量（對齊後端 PROFILE_BASE_QUOTAS） */
const PROFILE_BASE_QUOTAS = Object.freeze({
  central: {
    access_controllers: { maxDevices: 2 },
    people_counting_cameras: { maxDevices: 2 },
    lpr_cameras: { maxDevices: 2 },
    surveillance_cameras: { maxDevices: 2 },
    fire_detection_cameras: { maxDevices: 1 },
    intercom_units: { maxDevices: 1 },
    elevator_controllers: { maxDevices: 2 },
    multimedia: { maxDevices: 1 },
    [DI_POINTS_KEY]: { maxPoints: 16 },
    [DO_POINTS_KEY]: { maxPoints: 2 },
  },
  construction: {
    access_controllers: { maxDevices: 2 },
    people_counting_cameras: { maxDevices: 2 },
    lpr_cameras: { maxDevices: 2 },
    surveillance_cameras: { maxDevices: 2 },
    fire_detection_cameras: { maxDevices: 2 },
    [DI_POINTS_KEY]: { maxPoints: 2 },
    [DO_POINTS_KEY]: { maxPoints: 0 },
  },
})

const getProfileBaseQuotas = (deploymentProfile) =>
  PROFILE_BASE_QUOTAS[deploymentProfile] || PROFILE_BASE_QUOTAS.central

const getProfileBaseFeatures = (deploymentProfile) =>
  PROFILE_BASE_FEATURES[deploymentProfile] || PROFILE_BASE_FEATURES.central

/** 新增主 LK 的預填值（回傳可直接修改的副本） */
export const getProfileDefaults = (deploymentProfile) => ({
  features: [...getProfileBaseFeatures(deploymentProfile)],
  quotas: structuredClone(getProfileBaseQuotas(deploymentProfile)),
})

/** 勾選資訊牆時的預設席次：方案基本數量，未定義則 1 席 */
export const getDefaultMaxDevices = (deploymentProfile, featureKey) =>
  getProfileBaseQuotas(deploymentProfile)[featureKey]?.maxDevices ?? 1

/** DI／DO 點數池顯示 */
export const formatPointsPoolDisplay = (poolQuota) =>
  isBlankPoints(poolQuota?.maxPoints) ? '不限' : `${poolQuota.maxPoints} 點`

export const formatMaxDevicesDisplay = (quota, unitLabel = '台') => {
  const maxDevices = quota?.maxDevices
  if (maxDevices === undefined || maxDevices === null || maxDevices === '') return '不限'
  return `${maxDevices} ${unitLabel}`
}

/** 點數模組顯示「DI／DO 點數池」；資訊牆顯示席次；其餘開關顯示「已授權」 */
export const formatQuotaDisplay = (featureKey, quota) => {
  if (isPointsPoolMember(featureKey)) return 'DI／DO 點數池'
  if (isSeatFeature(featureKey)) return formatMaxDevicesDisplay(quota, '席')
  return '已授權'
}

export const formatHardwareQuotaDisplay = (quota) => formatMaxDevicesDisplay(quota, '台')
