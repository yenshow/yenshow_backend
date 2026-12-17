import crypto from "crypto";
import License from "../models/License.js";
import { ApiError } from "../utils/responseHandler.js";
import fileUpload from "../utils/fileUpload.js";
import {
	CENTRAL_FEATURES,
	CONSTRUCTION_FEATURES,
	FEATURE_LABELS,
	FEATURE_META,
	LEGACY_FEATURE_KEY_MAP,
	LICENSE_FEATURE_ENUM,
	POINTS_POOL_KEY,
	formatQuotaDisplay,
	getFeatureLabel,
	getFeatureUnit,
	hasPointsPoolConsumer,
	isPointsPoolMember,
	normalizeFeatureKey
} from "../constants/baLicenseFeatures.js";

export {
	CENTRAL_FEATURES,
	CONSTRUCTION_FEATURES,
	FEATURE_LABELS,
	FEATURE_META,
	LEGACY_FEATURE_KEY_MAP,
	LICENSE_FEATURE_ENUM,
	POINTS_POOL_KEY,
	formatQuotaDisplay,
	getFeatureLabel,
	getFeatureUnit,
	normalizeFeatureKey
};

export const LICENSE_EXT_SORT = { appliedAt: 1, createdAt: 1, _id: 1 };

/**
 * 正規化 features[]：access_security→intercom、去重、去掉已廢止 visitor（對 BA／新寫入）
 */
export const normalizeFeaturesList = (features, { dropVisitor = true } = {}) => {
	const list = Array.isArray(features) ? features : [];
	const out = [];
	const seen = new Set();
	for (const raw of list) {
		if (typeof raw !== "string" || !raw) continue;
		const key = normalizeFeatureKey(raw);
		if (dropVisitor && key === "visitor") continue;
		if (seen.has(key)) continue;
		seen.add(key);
		out.push(key);
	}
	return out;
};

const isPlainObject = (value) => {
	if (!value || typeof value !== "object") return false;
	const prototype = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
};

const isBlank = (value) => value === undefined || value === null || value === "";

const pickMax = (a, b) => {
	if (isBlank(a)) return b ?? null;
	if (isBlank(b)) return a;
	if (typeof a === "number" && typeof b === "number") return Math.max(a, b);
	return a;
};

/**
 * 正規化 quotas：key 轉正式鍵；合併衝突時保留較大 maxDevices／maxPoints
 * points_pool 為保留鍵：僅保留 maxPoints（缺值＝不限＝不輸出；型別由 validateQuotas 檢查）
 */
export const normalizeQuotasMap = (quotas) => {
	if (quotas === undefined || quotas === null) return null;
	if (typeof quotas !== "object" || Array.isArray(quotas)) return null;

	const merged = Object.create(null);
	for (const [rawKey, quotaValue] of Object.entries(quotas)) {
		if (rawKey === POINTS_POOL_KEY) {
			if (!isPlainObject(quotaValue)) continue;
			const maxPoints = pickMax(merged[POINTS_POOL_KEY]?.maxPoints, quotaValue.maxPoints);
			if (!isBlank(maxPoints)) merged[POINTS_POOL_KEY] = { maxPoints };
			continue;
		}

		const featureKey = normalizeFeatureKey(rawKey);
		if (featureKey === "visitor") continue;

		const incoming = quotaValue === null ? { maxDevices: null } : typeof quotaValue === "object" && !Array.isArray(quotaValue) ? { ...quotaValue } : null;
		if (!incoming) continue;

		const prev = merged[featureKey];
		if (!prev) {
			merged[featureKey] = incoming;
			continue;
		}

		const next = { maxDevices: pickMax(prev.maxDevices, incoming.maxDevices) };
		if (featureKey === "elevator") {
			next.maxPoints = pickMax(prev.maxPoints, incoming.maxPoints);
		}
		merged[featureKey] = next;
	}

	return Object.keys(merged).length > 0 ? { ...merged } : null;
};

/**
 * 對 BA／對外 payload：features＋quotas 一律正式鍵
 * points_pool 不是 feature key：僅在授權含池成員或 elevator 時輸出
 */
export const normalizeLicensePayloadForBa = (license) => {
	const features = normalizeFeaturesList(license?.features);
	const featureSet = new Set(features);
	const keepPool = hasPointsPoolConsumer(features);
	const quotas = normalizeQuotasMap(license?.quotas);
	const filtered = quotas == null ? null : Object.fromEntries(Object.entries(quotas).filter(([k]) => (k === POINTS_POOL_KEY ? keepPool : featureSet.has(k))));
	return {
		features,
		quotas: filtered && Object.keys(filtered).length > 0 ? filtered : null
	};
};

export const getLicenseCatalog = () => ({
	product: "BA-system",
	profiles: [
		{
			value: "central",
			label: "YSOP 中央管理平台",
			features: [...CENTRAL_FEATURES]
		},
		{
			value: "construction",
			label: "YSOS 工地管理平台",
			features: [...CONSTRUCTION_FEATURES]
		}
	],
	featureLabels: { ...FEATURE_LABELS },
	featureUnits: Object.fromEntries(Object.entries(FEATURE_META).map(([k, v]) => [k, v.unit]))
});

export const trimAccount = (value) => (typeof value === "string" ? value.trim() : "");

export const normalizeDeploymentProfile = (value) => {
	if (!value) return "central";
	if (value === "center") return "central";
	return value;
};

export const getAllowedFeaturesByProfile = (deploymentProfile) => {
	if (deploymentProfile === "construction") return [...CONSTRUCTION_FEATURES];
	return [...CENTRAL_FEATURES];
};

export const assertFeaturesForProfile = (features, deploymentProfile, emptyMessage, { allowEmpty = false } = {}) => {
	if (!Array.isArray(features)) {
		throw ApiError.badRequest(emptyMessage);
	}

	const forbiddenLegacy = features.filter((f) => f === "access_security");
	if (forbiddenLegacy.length > 0) {
		throw ApiError.badRequest("已停用 access_security，請改用 intercom（對講系統）");
	}

	const normalized = normalizeFeaturesList(features);
	if (!allowEmpty && normalized.length === 0) throw ApiError.badRequest(emptyMessage);
	const allowed = getAllowedFeaturesByProfile(deploymentProfile);
	const invalidFeatures = normalized.filter((f) => !allowed.includes(f));
	if (invalidFeatures.length > 0) {
		throw ApiError.badRequest(`無效的功能模組：${invalidFeatures.join(", ")}`);
	}
	return normalized;
};

const parseNonNegIntOrNull = (value, fieldPath) => {
	if (value === undefined || value === null || value === "") return null;
	if (!Number.isSafeInteger(value) || value < 0) {
		throw ApiError.badRequest(`${fieldPath} 必須為非負整數或 null`);
	}
	return value;
};

const assertQuotaInput = (quotas, features, { allowLegacy = false } = {}) => {
	if (quotas === undefined || quotas === null) return;
	if (!isPlainObject(quotas)) {
		throw ApiError.badRequest("quotas 必須為 object");
	}

	const normalizedFeatures = normalizeFeaturesList(features);
	const featureSet = new Set(normalizedFeatures);

	for (const [rawKey, quotaValue] of Object.entries(quotas)) {
		const featureKey = normalizeFeatureKey(rawKey);
		const field = `quotas.${rawKey}`;
		if (featureKey === "visitor") continue;
		if (quotaValue !== null && !isPlainObject(quotaValue)) {
			throw ApiError.badRequest(`${field} 必須為 object 或 null`);
		}
		if (featureKey === POINTS_POOL_KEY) {
			if (!hasPointsPoolConsumer(normalizedFeatures)) {
				throw ApiError.badRequest(`${POINTS_POOL_KEY} 需至少選擇一個點數模組或電梯管理`);
			}
			if (Object.keys(quotaValue || {}).some((key) => key !== "maxPoints")) {
				throw ApiError.badRequest(`${field} 僅可使用 maxPoints`);
			}
			parseNonNegIntOrNull(quotaValue?.maxPoints, `${field}.maxPoints`);
			continue;
		}

		if (!featureSet.has(featureKey)) {
			throw ApiError.badRequest(`quotas 的 key 必須同時出現在 features[]：${featureKey}`);
		}
		if (Object.keys(quotaValue || {}).some((key) => key !== "maxDevices" && key !== "maxPoints")) {
			throw ApiError.badRequest(`${field} 含有不支援的配額欄位`);
		}
		if (!isBlank(quotaValue?.maxPoints) && !(allowLegacy && featureKey === "elevator")) {
			throw ApiError.badRequest(`${field} 不可使用 maxPoints，點數請改用 ${POINTS_POOL_KEY}.maxPoints`);
		}
		if (!allowLegacy && isPointsPoolMember(featureKey) && !isBlank(quotaValue?.maxDevices)) {
			throw ApiError.badRequest(`${field} 的點數請改用 ${POINTS_POOL_KEY}.maxPoints`);
		}
		parseNonNegIntOrNull(quotaValue?.maxPoints, `${field}.maxPoints`);
		parseNonNegIntOrNull(quotaValue?.maxDevices, `${field}.maxDevices`);
	}
};

export const validateQuotas = (quotas, features) => {
	assertQuotaInput(quotas, features);
	const normalized = {};

	for (const [featureKey, quotaValue] of Object.entries(normalizeQuotasMap(quotas) || {})) {
		if (featureKey === POINTS_POOL_KEY) {
			normalized[POINTS_POOL_KEY] = quotaValue;
			continue;
		}
		if (isPointsPoolMember(featureKey)) continue;
		normalized[featureKey] = {
			maxDevices: isBlank(quotaValue.maxDevices) ? null : quotaValue.maxDevices
		};
	}

	return Object.keys(normalized).length > 0 ? normalized : null;
};

/**
 * 舊格式（池成員各自 maxDevices、電梯 maxPoints）→ 新格式 points_pool
 * - 已有 points_pool：以它為準，丟棄舊欄位
 * - 否則 maxPoints = Σ 已選池成員舊 maxDevices ＋ 電梯舊 maxPoints（若有）
 * - 任一已選池成員未簽（不限）→ 不簽 points_pool（維持不限，不用加總蓋掉）
 * - 台數模組與 elevator.maxDevices 原樣保留
 * @returns {{ quotas: object|null, converted: boolean, poolMaxPoints: number|null, formula: string }}
 */
export const convertLegacyQuotasToPointsPool = (features, quotas) => {
	assertQuotaInput(quotas, features, { allowLegacy: true });
	const normalizedFeatures = normalizeFeaturesList(features);
	const source = normalizeQuotasMap(quotas);
	if (!source) return { quotas: null, converted: false, poolMaxPoints: null, formula: "" };

	const out = {};
	let converted = false;
	for (const [key, value] of Object.entries(source)) {
		if (key === POINTS_POOL_KEY) continue;
		if (isPointsPoolMember(key)) {
			converted = true;
			continue;
		}
		if (key === "elevator") {
			if (Object.hasOwn(value, "maxPoints")) converted = true;
			out.elevator = { maxDevices: value?.maxDevices ?? null };
			continue;
		}
		out[key] = value;
	}

	const hasExplicitPool = Object.hasOwn(quotas, POINTS_POOL_KEY);
	let poolMaxPoints = source[POINTS_POOL_KEY]?.maxPoints ?? null;
	let formula = hasExplicitPool ? `既有 ${POINTS_POOL_KEY}.maxPoints=${poolMaxPoints ?? "不限"}` : "";

	if (!hasExplicitPool) {
		const terms = [];
		let sum = 0;
		let hasUnlimitedMember = false;
		for (const key of normalizedFeatures.filter(isPointsPoolMember)) {
			const legacyPoints = source[key]?.maxDevices;
			if (typeof legacyPoints === "number") sum += legacyPoints;
			else hasUnlimitedMember = true;
			terms.push(`${key}=${typeof legacyPoints === "number" ? legacyPoints : "不限"}`);
		}
		const elevatorPoints = normalizedFeatures.includes("elevator") ? source.elevator?.maxPoints : undefined;
		if (typeof elevatorPoints === "number") {
			sum += elevatorPoints;
			terms.push(`elevator.maxPoints=${elevatorPoints}`);
		}

		if (hasUnlimitedMember) {
			formula = `${terms.join(" + ")} → 有池成員為不限，不簽 ${POINTS_POOL_KEY}（不限）`;
		} else if (terms.length > 0) {
			poolMaxPoints = parseNonNegIntOrNull(sum, `quotas.${POINTS_POOL_KEY}.maxPoints`);
			formula = `${terms.join(" + ")} = ${sum}`;
		}
	}

	if (poolMaxPoints !== null) out[POINTS_POOL_KEY] = { maxPoints: poolMaxPoints };

	return {
		quotas: Object.keys(out).length > 0 ? out : null,
		converted,
		poolMaxPoints,
		formula
	};
};

/**
 * 建立／追加寫入前：features／quotas 轉正式鍵，禁止落盤 access_security；
 * 新授權的共用點數開放方案內的點數模組。既有授權的讀取、審核與遷移沿用已簽功能。
 */
export const prepareFeaturesAndQuotasForPersist = (features, quotas, deploymentProfile, emptyMessage) => {
	const hasPoolInput = isPlainObject(quotas) && Object.hasOwn(quotas, POINTS_POOL_KEY);
	const selectedFeatures = assertFeaturesForProfile(
		hasPoolInput && features === undefined ? [] : features,
		deploymentProfile,
		emptyMessage,
		{ allowEmpty: hasPoolInput }
	);
	const poolFeatures = getAllowedFeaturesByProfile(deploymentProfile).filter(isPointsPoolMember);
	const { quotas: convertedQuotas, poolMaxPoints } = convertLegacyQuotasToPointsPool(
		hasPoolInput ? [...selectedFeatures, ...poolFeatures] : selectedFeatures,
		quotas
	);
	if ((hasPoolInput || hasPointsPoolConsumer(selectedFeatures)) && poolMaxPoints === null) {
		throw ApiError.badRequest(`請設定共用點數配額 quotas.${POINTS_POOL_KEY}.maxPoints（0 或正整數）`);
	}
	const grantedFeatures =
		poolMaxPoints === null ? selectedFeatures : [...new Set([...selectedFeatures, ...poolFeatures])];
	return { features: grantedFeatures, quotas: validateQuotas(convertedQuotas, grantedFeatures) };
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

/**
 * 審核通過前：僅舊鍵→正式鍵（允許讀取 access_security → intercom）。
 * 不做舊格式→points_pool 換算：舊格式合約須待客戶 BA 升級後，以 CLI 腳本逐筆換算。
 */
export const rewriteLicenseFeaturesForIssue = (license) => {
	const features = assertFeaturesForProfile(normalizeFeaturesList(license.features), license.deploymentProfile || "central", "必須指定至少一個授權模組");
	assertQuotaInput(license.quotas, features, { allowLegacy: true });
	license.features = features;
	license.quotas = normalizeQuotasMap(license.quotas);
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
