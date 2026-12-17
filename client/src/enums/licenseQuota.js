import {
  POINTS_POOL_KEY,
  hasPointsPoolConsumer,
  isPointsPoolMember,
} from '@/enums/baLicenseFeatures'

const getDefaultMaxDevicesByFeature = (featureKey) => (featureKey === 'surveillance' ? 4 : 2)

export const syncQuotaDraftWithFeatures = (quotaDraft, features) => {
  for (const key of Object.keys(quotaDraft)) {
    if (key !== POINTS_POOL_KEY && !features.includes(key)) delete quotaDraft[key]
  }

  for (const feature of features) {
    if (!isPointsPoolMember(feature)) {
      quotaDraft[feature] ??= { maxDevices: getDefaultMaxDevicesByFeature(feature) }
    }
  }
}

const hasQuotaValue = (value) => value != null && value !== ''
const isQuotaNumber = (value) => Number.isSafeInteger(value) && value >= 0

export const hasLicenseSelection = (featureKeys, quotaDraft) =>
  featureKeys.length > 0 || hasQuotaValue(quotaDraft[POINTS_POOL_KEY]?.maxPoints)

export const buildLicenseQuotasPayload = ({
  featureKeys,
  quotaDraft,
  getFeatureLabel,
  isExtension = false,
}) => {
  const quotasPayload = {}

  const maxPoints = quotaDraft[POINTS_POOL_KEY]?.maxPoints
  if (hasQuotaValue(maxPoints) || hasPointsPoolConsumer(featureKeys)) {
    const label = isExtension ? '追加點數' : '共用點數上限'
    if (!isQuotaNumber(maxPoints)) {
      return { error: `請輸入${label}（0 或正整數）` }
    }
    quotasPayload[POINTS_POOL_KEY] = { maxPoints }
  }

  for (const feature of featureKeys) {
    if (isPointsPoolMember(feature)) continue
    const maxDevices = quotaDraft[feature]?.maxDevices
    if (!hasQuotaValue(maxDevices)) continue
    if (!isQuotaNumber(maxDevices)) {
      return { error: `${getFeatureLabel(feature)}的台數須為 0 或正整數` }
    }
    quotasPayload[feature] = { maxDevices }
  }

  return { quotas: Object.keys(quotasPayload).length > 0 ? quotasPayload : null }
}
