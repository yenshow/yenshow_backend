import {
  POINTS_POOL_FIELDS,
  hasPointsPoolQuota,
  isPointsPoolKey,
  isPointsPoolMember,
} from '@/enums/baLicenseFeatures'

const getDefaultMaxDevicesByFeature = (featureKey) => (featureKey === 'surveillance' ? 4 : 2)

export const syncQuotaDraftWithFeatures = (quotaDraft, features) => {
  for (const key of Object.keys(quotaDraft)) {
    if (!isPointsPoolKey(key) && !features.includes(key)) delete quotaDraft[key]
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
  featureKeys.length > 0 || hasPointsPoolQuota(quotaDraft)

export const buildLicenseQuotasPayload = ({
  featureKeys,
  quotaDraft,
  getFeatureLabel,
  isExtension = false,
}) => {
  const quotasPayload = {}

  for (const { key, label } of POINTS_POOL_FIELDS) {
    const maxPoints = quotaDraft[key]?.maxPoints
    if (!hasQuotaValue(maxPoints)) continue
    if (!isQuotaNumber(maxPoints)) {
      return { error: `請輸入${isExtension ? '追加 ' : ''}${label}（0 或正整數）` }
    }
    quotasPayload[key] = { maxPoints }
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
