/** quotas 保留鍵：DI／DO 點數池（不是 feature key） */
export const DI_POINTS_KEY = 'di_points'
export const DO_POINTS_KEY = 'do_points'
export const POINTS_POOL_KEYS = Object.freeze([DI_POINTS_KEY, DO_POINTS_KEY])

/**
 * 前端授權模組目錄（對齊後端 constants/baLicenseFeatures.js）
 * unit：devices=台數（maxDevices）；pool=點數計入 DI／DO 點數池（di_points／do_points.maxPoints）
 * elevator：台數用 maxDevices，樓層偵測 DI 點走 DI 點數池
 */
export const BA_FEATURES = Object.freeze([
  { value: 'people_counting', label: '門禁管理', unit: 'devices' },
  { value: 'roll_call', label: '時段簽到', unit: 'devices' },
  { value: 'elevator', label: '電梯管理', unit: 'devices' },
  { value: 'lighting', label: '照明系統', unit: 'pool' },
  { value: 'hvac', label: '空調系統', unit: 'pool' },
  { value: 'air_circulation', label: '空氣循環', unit: 'pool' },
  { value: 'drainage', label: '排水系統', unit: 'pool' },
  { value: 'power', label: '電力系統', unit: 'pool' },
  { value: 'energy', label: '能源管理系統', unit: 'pool' },
  { value: 'fire', label: '消防系統', unit: 'pool' },
  { value: 'fire_warning', label: '火災預警', unit: 'devices' },
  { value: 'emergency_rescue', label: '緊急求救', unit: 'pool' },
  { value: 'smoke_alarm', label: '煙霧警報', unit: 'pool' },
  { value: 'environment', label: '環境品質', unit: 'pool' },
  { value: 'surveillance', label: '影像監控', unit: 'devices' },
  { value: 'vehicle_access', label: '車輛進出', unit: 'devices' },
  { value: 'multimedia', label: '多媒體資訊牆席次', unit: 'devices' },
  { value: 'intercom', label: '對講系統', unit: 'devices' },
  { value: 'security', label: '保全系統', unit: 'pool' },
])

const CONSTRUCTION_KEYS = Object.freeze([
  'people_counting',
  'environment',
  'surveillance',
  'vehicle_access',
  'roll_call',
])

const FEATURE_BY_VALUE = Object.freeze(Object.fromEntries(BA_FEATURES.map((f) => [f.value, f])))

export const getFeatureUnit = (featureKey) => FEATURE_BY_VALUE[featureKey]?.unit || 'devices'

export const isPointsPoolMember = (featureKey) => getFeatureUnit(featureKey) === 'pool'

export const isPointsPoolKey = (key) => POINTS_POOL_KEYS.includes(key)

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

/** 是否需要列出 DI／DO 點數池 */
export const hasPointsPoolScope = (features, quotas) =>
  hasPointsPoolConsumer(features) || hasPointsPoolQuota(quotas)

/** DI／DO 點數池欄位說明（表單、檢視共用） */
export const POINTS_POOL_FIELDS = Object.freeze([
  { key: DI_POINTS_KEY, label: 'DI 點數', hint: '數位輸入 DI、唯讀 AI、環境／能源參數、電梯樓層偵測' },
  { key: DO_POINTS_KEY, label: 'DO 點數', hint: '數位輸出 DO、可寫類比輸出 AO（空調設定溫度、風速）' },
])

export const getFeatureLabel = (featureKey) => FEATURE_BY_VALUE[featureKey]?.label || featureKey

/** YSOP 不提供時段簽到 */
const CENTRAL_KEYS = Object.freeze(
  BA_FEATURES.map((f) => f.value).filter((key) => key !== 'roll_call'),
)

export const getAllowedFeatureKeysByProfile = (deploymentProfile) => {
  if (deploymentProfile === 'construction') return [...CONSTRUCTION_KEYS]
  return [...CENTRAL_KEYS]
}

/** 各方案新增主 LK 的基本數量（對齊後端 PROFILE_BASE_QUOTAS） */
const PROFILE_BASE_QUOTAS = Object.freeze({
  central: {
    people_counting: { maxDevices: 2 },
    vehicle_access: { maxDevices: 2 },
    surveillance: { maxDevices: 2 },
    elevator: { maxDevices: 2 },
    intercom: { maxDevices: 1 },
    fire_warning: { maxDevices: 1 },
    multimedia: { maxDevices: 1 },
    [DI_POINTS_KEY]: { maxPoints: 16 },
    [DO_POINTS_KEY]: { maxPoints: 2 },
  },
  construction: {
    people_counting: { maxDevices: 2 },
    roll_call: { maxDevices: 2 },
    vehicle_access: { maxDevices: 2 },
    surveillance: { maxDevices: 2 },
    [DI_POINTS_KEY]: { maxPoints: 2 },
    [DO_POINTS_KEY]: { maxPoints: 0 },
  },
})

const getProfileBaseQuotas = (deploymentProfile) =>
  PROFILE_BASE_QUOTAS[deploymentProfile] || PROFILE_BASE_QUOTAS.central

/** 新增主 LK 的預填值（回傳可直接修改的副本） */
export const getProfileDefaults = (deploymentProfile) => {
  const quotas = structuredClone(getProfileBaseQuotas(deploymentProfile))
  return { features: Object.keys(quotas).filter((key) => !isPointsPoolKey(key)), quotas }
}

/** 勾選設備模組時的預設台數：方案基本數量，未定義則 1 台 */
export const getDefaultMaxDevices = (deploymentProfile, featureKey) =>
  getProfileBaseQuotas(deploymentProfile)[featureKey]?.maxDevices ?? 1

export const getQuotaFieldLabel = (featureKey) =>
  getFeatureUnit(featureKey) === 'pool' ? 'DI／DO 點數池' : '台數'

/** DI／DO 點數池顯示 */
export const formatPointsPoolDisplay = (poolQuota) =>
  isBlankPoints(poolQuota?.maxPoints) ? '不限' : `${poolQuota.maxPoints} 點`

/** 點數模組顯示「DI／DO 點數池」，其餘依 maxDevices 顯示台數 */
export const formatQuotaDisplay = (featureKey, quota) => {
  if (isPointsPoolMember(featureKey)) return 'DI／DO 點數池'
  const maxDevices = quota?.maxDevices
  if (maxDevices === undefined || maxDevices === null || maxDevices === '') return '不限'
  return `${maxDevices} 台`
}
