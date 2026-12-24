import crypto from "crypto";
import License from "../models/License.js";
import { ApiError } from "../utils/responseHandler.js";
import fileUpload from "../utils/fileUpload.js";
import {
	CENTRAL_FEATURES,
	CONSTRUCTION_FEATURES,
	DI_POINTS_KEY,
	DO_POINTS_KEY,
	FEATURE_LABELS,
	FEATURE_META,
	HARDWARE_QUOTA_KEYS,
	HARDWARE_QUOTA_LABELS,
	LEGACY_POINTS_POOL_KEY,
	MULTIMEDIA_KEY,
	PROFILE_BASE_FEATURES,
	PROFILE_BASE_QUOTAS,
	formatQuotaDisplay,
	getAllowedHardwareKeysByProfile,
	getFeatureLabel,
	getFeatureUnit,
	hasHardwareQuota,
	hasPointsPoolQuota,
	isHardwareQuotaKey,
	isLegacyFeatureDeviceKey,
	isPointsPoolKey,
	isPointsPoolMember
} from "../constants/baLicenseFeatures.js";

export {
	CENTRAL_FEATURES,
	CONSTRUCTION_FEATURES,
	FEATURE_LABELS,
	FEATURE_META,
	formatQuotaDisplay,
	getFeatureLabel,
	getFeatureUnit
};

export const LICENSE_EXT_SORT = { appliedAt: 1, createdAt: 1, _id: 1 };

const isPlainObject = (value) => {
	if (!value || typeof value !== "object") return false;
	const prototype = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
};

const isBlank = (value) => value === undefined || value === null || value === "";

/**
 * 對 BA／對外 payload：features＋quotas（資料已於寫入時驗證為正式格式）
 * quotas 為空物件時一律輸出 null
 */
export const buildLicenseBaPayload = (license) => {
	const quotas = license?.quotas;
	return {
		features: Array.isArray(license?.features) ? [...license.features] : [],
		quotas: isPlainObject(quotas) && Object.keys(quotas).length > 0 ? { ...quotas } : null
	};
};

/** 新增主 LK 的預填值：features＝方案預勾開關，quotas＝硬體台數／席次／點數（深拷貝） */
const buildProfileDefaults = (deploymentProfile) => ({
	features: [...PROFILE_BASE_FEATURES[deploymentProfile]],
	quotas: structuredClone(PROFILE_BASE_QUOTAS[deploymentProfile])
});

export const getLicenseCatalog = () => ({
	product: "BA-system",
	profiles: [
		{
			value: "central",
			label: "YSOP 中央管理平台",
			features: [...CENTRAL_FEATURES],
			hardwareKeys: getAllowedHardwareKeysByProfile("central"),
			defaults: buildProfileDefaults("central")
		},
		{
			value: "construction",
			label: "YSOS 工地管理平台",
			features: [...CONSTRUCTION_FEATURES],
			hardwareKeys: getAllowedHardwareKeysByProfile("construction"),
			defaults: buildProfileDefaults("construction")
		}
	],
	featureLabels: { ...FEATURE_LABELS },
	featureUnits: Object.fromEntries(Object.entries(FEATURE_META).map(([k, v]) => [k, v.unit])),
	hardwareKeys: [...HARDWARE_QUOTA_KEYS],
	hardwareLabels: { ...HARDWARE_QUOTA_LABELS }
});

export const trimAccount = (value) => (typeof value === "string" ? value.trim() : "");

export const normalizeDeploymentProfile = (value) => value || "central";

export const getAllowedFeaturesByProfile = (deploymentProfile) => {
	if (deploymentProfile === "construction") return [...CONSTRUCTION_FEATURES];
	return [...CENTRAL_FEATURES];
};

export const assertFeaturesForProfile = (features, deploymentProfile, emptyMessage, { allowEmpty = false } = {}) => {
	if (!Array.isArray(features)) {
		throw ApiError.badRequest(emptyMessage);
	}

	const uniqueFeatures = [...new Set(features.filter((feature) => typeof feature === "string" && feature))];
	if (!allowEmpty && uniqueFeatures.length === 0) throw ApiError.badRequest(emptyMessage);
	const allowed = getAllowedFeaturesByProfile(deploymentProfile);
	const invalidFeatures = uniqueFeatures.filter((feature) => !allowed.includes(feature));
	if (invalidFeatures.length > 0) {
		throw ApiError.badRequest(`無效的功能模組：${invalidFeatures.join(", ")}`);
	}
	return uniqueFeatures;
};

const parseNonNegIntOrNull = (value, fieldPath) => {
	if (isBlank(value)) return null;
	if (!Number.isSafeInteger(value) || value < 0) {
		throw ApiError.badRequest(`${fieldPath} 必須為非負整數或 null`);
	}
	return value;
};

const LEGACY_POOL_MESSAGE = `${LEGACY_POINTS_POOL_KEY} 已停用，請改用 ${DI_POINTS_KEY}.maxPoints 與 ${DO_POINTS_KEY}.maxPoints`;
const LEGACY_FEATURE_DEVICE_MESSAGE = "舊 Feature 台數鍵已停用，請改用硬體台數鍵（multimedia 席次除外）";

const assertMaxDevicesQuota = (quotaValue, field) => {
	if (Object.keys(quotaValue || {}).some((name) => name !== "maxDevices")) {
		throw ApiError.badRequest(`${field} 僅可使用 maxDevices（點數請改用 ${DI_POINTS_KEY}.maxPoints／${DO_POINTS_KEY}.maxPoints）`);
	}
	parseNonNegIntOrNull(quotaValue?.maxDevices, `${field}.maxDevices`);
};

const assertQuotaInput = (quotas, features, deploymentProfile) => {
	if (quotas === undefined || quotas === null) return;
	if (!isPlainObject(quotas)) {
		throw ApiError.badRequest("quotas 必須為 object");
	}

	const featureSet = new Set(features);
	const allowedHardware = new Set(getAllowedHardwareKeysByProfile(deploymentProfile));

	for (const [key, quotaValue] of Object.entries(quotas)) {
		const field = `quotas.${key}`;
		if (key === LEGACY_POINTS_POOL_KEY) throw ApiError.badRequest(LEGACY_POOL_MESSAGE);
		if (isLegacyFeatureDeviceKey(key)) throw ApiError.badRequest(LEGACY_FEATURE_DEVICE_MESSAGE);
		if (quotaValue !== null && !isPlainObject(quotaValue)) {
			throw ApiError.badRequest(`${field} 必須為 object 或 null`);
		}

		if (isPointsPoolKey(key)) {
			if (Object.keys(quotaValue || {}).some((name) => name !== "maxPoints")) {
				throw ApiError.badRequest(`${field} 僅可使用 maxPoints`);
			}
			parseNonNegIntOrNull(quotaValue?.maxPoints, `${field}.maxPoints`);
			continue;
		}

		if (isHardwareQuotaKey(key)) {
			if (!allowedHardware.has(key)) {
				throw ApiError.badRequest(`此方案不可簽發硬體台數：${key}`);
			}
			assertMaxDevicesQuota(quotaValue, field);
			continue;
		}

		if (key === MULTIMEDIA_KEY) {
			if (!featureSet.has(MULTIMEDIA_KEY)) {
				throw ApiError.badRequest(`quotas 的 key 必須同時出現在 features[]：${key}`);
			}
			assertMaxDevicesQuota(quotaValue, field);
			continue;
		}

		if (isPointsPoolMember(key)) {
			throw ApiError.badRequest(`${field} 的點數請改用 ${DI_POINTS_KEY}.maxPoints／${DO_POINTS_KEY}.maxPoints`);
		}
		throw ApiError.badRequest(`無效的配額鍵：${key}`);
	}
};

/**
 * 驗證並整理 quotas：點數池缺 maxPoints＝不限＝不輸出；硬體鍵／資訊牆席次可獨立於 features[]（席次除外）
 * @returns {object|null}
 */
export const validateQuotas = (quotas, features, deploymentProfile = "central") => {
	assertQuotaInput(quotas, features, deploymentProfile);
	if (!quotas) return null;

	const normalized = {};
	for (const [key, quotaValue] of Object.entries(quotas)) {
		if (isPointsPoolKey(key)) {
			if (!isBlank(quotaValue?.maxPoints)) normalized[key] = { maxPoints: quotaValue.maxPoints };
			continue;
		}
		if (!isHardwareQuotaKey(key) && key !== MULTIMEDIA_KEY) continue;
		normalized[key] = { maxDevices: isBlank(quotaValue?.maxDevices) ? null : quotaValue.maxDevices };
	}

	return Object.keys(normalized).length > 0 ? normalized : null;
};

/**
 * 建立／追加寫入前驗證 features／quotas。
 * - 主 LK 含 di_points／do_points 時，依部署方案開放方案內的所有點數模組。
 * - 副 LK 純加點或只加硬體台數時允許 features: []。
 * - di_points／do_points 各自可留空（不輸出＝不限），有填時須為 0 或正整數。
 */
export const prepareFeaturesAndQuotasForPersist = (
	features,
	quotas,
	deploymentProfile,
	emptyMessage,
	{ isExtension = false } = {}
) => {
	if (quotas !== undefined && quotas !== null && !isPlainObject(quotas)) {
		throw ApiError.badRequest("quotas 必須為 object");
	}
	if (isPlainObject(quotas) && Object.hasOwn(quotas, LEGACY_POINTS_POOL_KEY)) {
		throw ApiError.badRequest(LEGACY_POOL_MESSAGE);
	}

	const hasPoolInput = hasPointsPoolQuota(quotas);
	const hasHardwareInput = hasHardwareQuota(quotas);
	const allowEmpty = isExtension ? hasPoolInput || hasHardwareInput : hasPoolInput;
	const selectedFeatures = assertFeaturesForProfile(
		(hasPoolInput || (isExtension && hasHardwareInput)) && features === undefined ? [] : features,
		deploymentProfile,
		emptyMessage,
		{ allowEmpty }
	);

	const poolFeatures = getAllowedFeaturesByProfile(deploymentProfile).filter(isPointsPoolMember);
	const grantedFeatures =
		!isExtension && hasPoolInput ? [...new Set([...selectedFeatures, ...poolFeatures])] : selectedFeatures;
	return { features: grantedFeatures, quotas: validateQuotas(quotas, grantedFeatures, deploymentProfile) };
};

export const applyStaffApplicantFilter = (query, staffAcc) => {
	if (staffAcc) query.applicant = staffAcc;
	return query;
};

export const buildMainLicenseChildrenFilter = (mainLicense) => {
	const parentId = mainLicense._id?.toString() || mainLicense.id;
	const or = parentId ? [{ parentLicenseId: parentId }] : [];
	if (mainLicense.licenseKey) or.push({ parentLicenseKey: mainLicense.licenseKey });
	return or.length === 1 ? or[0] : { $or: or };
};

const groupExtensionsBy = (extensions, field) => {
	const map = {};
	for (const ext of extensions) {
		const key = ext[field];
		if (!key) continue;
		if (!map[key]) map[key] = [];
		map[key].push(ext);
	}
	return map;
};

export const attachExtensionsToMainLicenses = async (licenses, staffAcc) => {
	const licenseKeys = licenses.map((l) => l.licenseKey).filter((k) => typeof k === "string" && k.length > 0);
	const pendingParentIds = licenses
		.filter((l) => !l.parentLicenseKey && !l.licenseKey)
		.map((l) => (l._id != null ? String(l._id) : null))
		.filter(Boolean);

	const fetches = [];
	if (licenseKeys.length > 0) {
		fetches.push(
			License.collection
				.find(applyStaffApplicantFilter({ parentLicenseKey: { $in: licenseKeys } }, staffAcc))
				.sort(LICENSE_EXT_SORT)
				.toArray()
		);
	}
	if (pendingParentIds.length > 0) {
		fetches.push(
			License.collection
				.find(applyStaffApplicantFilter({ parentLicenseId: { $in: pendingParentIds } }, staffAcc))
				.sort(LICENSE_EXT_SORT)
				.toArray()
		);
	}

	const fetchResults = await Promise.all(fetches);
	let ri = 0;
	const byKeyExts = licenseKeys.length > 0 ? fetchResults[ri++] : [];
	const byIdExts = pendingParentIds.length > 0 ? fetchResults[ri++] : [];
	const extensionMap = groupExtensionsBy(byKeyExts, "parentLicenseKey");
	const extensionMapByParentId = groupExtensionsBy(byIdExts, "parentLicenseId");

	for (const license of licenses) {
		const parentId = license._id != null ? String(license._id) : null;
		const byKey = license.licenseKey ? extensionMap[license.licenseKey] || [] : [];
		const byId = parentId ? extensionMapByParentId[parentId] || [] : [];
		license.extensions = [...byKey, ...byId];
	}
};

export const linkPendingExtensionsToMainLicenseKey = async (mainLicense) => {
	if (!mainLicense?.licenseKey || mainLicense.parentLicenseKey) return;
	const parentId = mainLicense._id?.toString();
	if (!parentId) return;

	await License.updateMany({ parentLicenseId: parentId }, { $set: { parentLicenseKey: mainLicense.licenseKey }, $unset: { parentLicenseId: "" } });
};

export const parseJsonPart = (raw, fieldName) => {
	if (typeof raw !== "string") return raw;
	try {
		return JSON.parse(raw);
	} catch {
		throw ApiError.badRequest(`無法解析 ${fieldName} JSON 字串`);
	}
};

export const parseCreateLicenseBody = (req) => {
	if (req.is("multipart/form-data") && req.body?.licenseDataPayload) {
		return parseJsonPart(req.body.licenseDataPayload, "licenseDataPayload");
	}
	return { ...req.body };
};

export const parseExtendLicenseBody = (req) => {
	if (req.is("multipart/form-data") && req.body?.extendDataPayload) {
		return parseJsonPart(req.body.extendDataPayload, "extendDataPayload");
	}
	return { ...req.body };
};

export const generateSerialNumberAndLicenseKey = async () => {
	const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
	let serialNumber = `SN-${dateStr}-${Math.floor(Math.random() * 10000)
		.toString()
		.padStart(4, "0")}`;
	let attempts = 0;

	while (attempts < 10) {
		const existing = await License.findOne({ serialNumber });
		if (!existing) break;
		serialNumber = `SN-${dateStr}-${Math.floor(Math.random() * 10000)
			.toString()
			.padStart(4, "0")}`;
		attempts++;
	}

	if (attempts >= 10) {
		throw ApiError.internal("無法生成唯一的 SerialNumber");
	}

	let finalLicenseKey;
	attempts = 0;

	while (attempts < 10) {
		const timestamp = Date.now();
		const random = crypto.randomBytes(8).toString("hex");
		const data = `${serialNumber}:${timestamp}:${random}`;
		const hash = crypto.createHash("sha256").update(data).digest("hex");
		const licenseKey = hash
			.substring(0, 16)
			.match(/.{1,4}/g)
			.join("-")
			.toUpperCase();

		const existingKey = await License.findOne({ licenseKey });
		if (!existingKey) {
			finalLicenseKey = licenseKey;
			break;
		}
		attempts++;
	}

	if (attempts >= 10) {
		throw ApiError.internal("無法生成唯一的 License Key");
	}

	return { serialNumber, licenseKey: finalLicenseKey };
};

export const generateLicenseKey = async () => {
	let attempts = 0;
	while (attempts < 10) {
		const timestamp = Date.now();
		const random = crypto.randomBytes(8).toString("hex");
		const data = `EXT:${timestamp}:${random}`;
		const hash = crypto.createHash("sha256").update(data).digest("hex");
		const licenseKey = hash
			.substring(0, 16)
			.match(/.{1,4}/g)
			.join("-")
			.toUpperCase();

		const existingKey = await License.findOne({ licenseKey });
		if (!existingKey) return licenseKey;
		attempts++;
	}

	throw ApiError.internal("無法生成唯一的 License Key");
};

export const applyLicenseKeysForAvailable = async (license, mode) => {
	const isReview = mode === "review";
	const isChild = Boolean(license.parentLicenseKey);

	if (isChild) {
		if (isReview || !license.licenseKey) {
			license.licenseKey = await generateLicenseKey();
		}
		return;
	}

	if (isReview || !license.serialNumber || !license.licenseKey) {
		const gen = await generateSerialNumberAndLicenseKey();
		license.serialNumber = gen.serialNumber;
		license.licenseKey = gen.licenseKey;
	}
};

/** 審核通過前再驗證一次 features／quotas（須為正式格式） */
export const assertLicenseReadyForIssue = (license) => {
	const isExtension = Boolean(license.parentLicenseKey || license.parentLicenseId);
	const deploymentProfile = normalizeDeploymentProfile(license.deploymentProfile);
	const allowEmpty = isExtension && (hasPointsPoolQuota(license.quotas) || hasHardwareQuota(license.quotas));
	const features = assertFeaturesForProfile(
		license.features,
		deploymentProfile,
		"必須指定至少一個授權模組",
		{ allowEmpty }
	);
	license.features = features;
	license.quotas = validateQuotas(license.quotas, features, deploymentProfile);
};

export const saveLicenseAttachment = async (license, attachment, orderNo) => {
	const { fileName, assetCategory } = fileUpload.resolveLicenseAttachmentMeta(orderNo, attachment.originalname, attachment.mimetype);
	license.imageUrl = fileUpload.saveAsset(attachment.buffer, "licenses", { id: license._id.toString() }, assetCategory, fileName, "");
	await license.save();
	return license;
};

const toIso = (value) => {
	if (!value) return value;
	if (value instanceof Date) return value.toISOString();
	return value;
};

export const serializeLicense = (doc) => {
	if (!doc) return doc;
	const raw = typeof doc.toJSON === "function" ? doc.toJSON() : { ...doc };
	if (raw._id && !raw.id) raw.id = raw._id.toString();
	delete raw._id;
	raw.createdAt = toIso(raw.createdAt);
	raw.updatedAt = toIso(raw.updatedAt);
	raw.appliedAt = toIso(raw.appliedAt);
	raw.reviewedAt = toIso(raw.reviewedAt);
	if (Array.isArray(raw.extensions)) {
		raw.extensions = raw.extensions.map((item) => serializeLicense(item));
	}
	return raw;
};

export const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
