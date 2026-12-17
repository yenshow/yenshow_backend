/** quotas 保留鍵：所有「點」共用一個點數池（不是 feature key） */
export const POINTS_POOL_KEY = 'points_pool'

/**
 * 前端授權模組目錄（對齊後端 constants/baLicenseFeatures.js）
 * unit：devices=台數（maxDevices）；pool=點數計入共用點數池（points_pool.maxPoints）
 * elevator：台數用 maxDevices，樓層偵測 DI 點走共用點數池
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

export const normalizeFeatureKey = (featureKey) =>
  featureKey === 'access_security' ? 'intercom' : featureKey

export const getFeatureUnit = (featureKey) =>
  FEATURE_BY_VALUE[normalizeFeatureKey(featureKey)]?.unit || 'devices'

export const isPointsPoolMember = (featureKey) => getFeatureUnit(featureKey) === 'pool'

export const usesPointsPool = (featureKey) =>
  normalizeFeatureKey(featureKey) === 'elevator' || isPointsPoolMember(featureKey)

/** features 內是否有任何點數會計入共用池的模組（含 elevator 的 DI 點） */
export const hasPointsPoolConsumer = (features) =>
  Array.isArray(features) && features.some(usesPointsPool)

export const getFeatureLabel = (featureKey) => {
  const key = normalizeFeatureKey(featureKey)
  return FEATURE_BY_VALUE[key]?.label || (featureKey === 'visitor' ? '訪客系統' : featureKey)
}

export const getAllowedFeatureKeysByProfile = (deploymentProfile) => {
  if (deploymentProfile === 'construction') return [...CONSTRUCTION_KEYS]
  return BA_FEATURES.map((f) => f.value)
}

export const getQuotaFieldLabel = (featureKey) =>
  getFeatureUnit(featureKey) === 'pool' ? '共用點數池' : '台數'

/** 共用點數池顯示 */
export const formatPointsPoolDisplay = (poolQuota) => {
  const maxPoints = poolQuota?.maxPoints
  if (maxPoints === undefined || maxPoints === null || maxPoints === '') return '不限'
  return `${maxPoints} 點`
}

/** 舊格式（池成員 maxDevices、電梯 maxPoints）尚未換算前仍可顯示 */
export const formatQuotaDisplay = (featureKey, quota) => {
  const unit = getFeatureUnit(featureKey)
  const isObject = quota != null && typeof quota === 'object' && !Array.isArray(quota)

  const fmt = (n, suffix) => {
    if (n === undefined || n === null || n === '') return null
    return `${n} ${suffix}`
  }

  if (unit === 'pool') {
    const legacyPoints = isObject ? fmt(quota.maxDevices, '點') : null
    return legacyPoints ? `${legacyPoints}（舊格式）` : '共用點數池'
  }

  if (!isObject) return '不限'
  const devices = fmt(quota.maxDevices, '台')
  const legacyPoints = normalizeFeatureKey(featureKey) === 'elevator' ? fmt(quota.maxPoints, '點') : null
  if (devices && legacyPoints) return `${devices}／${legacyPoints}（舊格式）`
  return devices || (legacyPoints ? `${legacyPoints}（舊格式）` : '不限')
}

/** 顯示用：舊 access_security → intercom，略過 visitor */
export const normalizeFeaturesForDisplay = (features) => {
  const list = Array.isArray(features) ? features : []
  const out = []
  const seen = new Set()
  for (const raw of list) {
    const key = normalizeFeatureKey(raw)
    if (key === 'visitor') continue
    if (seen.has(key)) continue
    seen.add(key)
    out.push(key)
  }
  return out
}
