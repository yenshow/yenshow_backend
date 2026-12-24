import {
  HARDWARE_QUOTA_KEYS,
  MULTIMEDIA_KEY,
  POINTS_POOL_FIELDS,
  getAllowedHardwareKeysByProfile,
  getDefaultMaxDevices,
  getHardwareQuotaLabel,
  hasHardwareQuota,
  hasPointsPoolQuota,
  isHardwareQuotaKey,
  isPointsPoolKey,
} from '@/enums/baLicenseFeatures'

export const syncQuotaDraftWithFeatures = (quotaDraft, features, deploymentProfile) => {
  if (!features.includes(MULTIMEDIA_KEY)) delete quotaDraft[MULTIMEDIA_KEY]
  else quotaDraft[MULTIMEDIA_KEY] ??= { maxDevices: getDefaultMaxDevices(deploymentProfile, MULTIMEDIA_KEY) }

  for (const key of Object.keys(quotaDraft)) {
    if (isPointsPoolKey(key) || isHardwareQuotaKey(key) || key === MULTIMEDIA_KEY) continue
    delete quotaDraft[key]
  }
}

const hasQuotaValue = (value) => value != null && value !== ''
const isQuotaNumber = (value) => Number.isSafeInteger(value) && value >= 0

export const hasLicenseSelection = (featureKeys, quotaDraft, { isExtension = false } = {}) =>
  featureKeys.length > 0 || hasPointsPoolQuota(quotaDraft) || (isExtension && hasHardwareQuota(quotaDraft))

export const buildLicenseQuotasPayload = ({
  featureKeys,
  quotaDraft,
  getFeatureLabel,
  isExtension = false,
  deploymentProfile = 'central',
}) => {
  const quotasPayload = {}
  const allowedHardware = new Set(getAllowedHardwareKeysByProfile(deploymentProfile))

  for (const { key, label } of POINTS_POOL_FIELDS) {
    const maxPoints = quotaDraft[key]?.maxPoints
    if (!hasQuotaValue(maxPoints)) continue
    if (!isQuotaNumber(maxPoints)) {
      return { error: `請輸入${isExtension ? '追加 ' : ''}${label}（0 或正整數）` }
    }
    quotasPayload[key] = { maxPoints }
  }

  for (const key of HARDWARE_QUOTA_KEYS) {
    if (!allowedHardware.has(key)) continue
    const maxDevices = quotaDraft[key]?.maxDevices
    if (!hasQuotaValue(maxDevices)) continue
    if (!isQuotaNumber(maxDevices)) {
      return { error: `${getHardwareQuotaLabel(key)}的台數須為 0 或正整數` }
    }
    quotasPayload[key] = { maxDevices }
  }

  if (featureKeys.includes(MULTIMEDIA_KEY)) {
    const maxDevices = quotaDraft[MULTIMEDIA_KEY]?.maxDevices
    if (hasQuotaValue(maxDevices)) {
      if (!isQuotaNumber(maxDevices)) {
        return { error: `${getFeatureLabel(MULTIMEDIA_KEY)}的席次須為 0 或正整數` }
      }
      quotasPayload[MULTIMEDIA_KEY] = { maxDevices }
    }
  }

  return { quotas: Object.keys(quotasPayload).length > 0 ? quotasPayload : null }
}
