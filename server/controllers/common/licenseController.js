import { StatusCodes } from "http-status-codes";
import { ApiError, successResponse } from "../../utils/responseHandler.js";
import { signLicensePayload } from "../../utils/licenseSign.js";
import License from "../../models/License.js";
import { buildLicenseBaPayload } from "../../services/licenseShared.js";

const licenseNotFoundError = () =>
	ApiError.notFound("找不到對應的授權，請確認 License Key 是否正確", { code: "LICENSE_NOT_FOUND" });

/**
 * 用 licenseKey 查詢授權（所有 API 統一用 LK）
 */
const findLicenseByKey = async (licenseKey) => {
	if (!licenseKey) {
		throw ApiError.badRequest("需要提供 licenseKey", { code: "MISSING_LICENSE_KEY" });
	}
	const license = await License.findOne({ licenseKey });
	if (!license) throw licenseNotFoundError();
	return license;
};

/**
 * 線上回應 result（不含 customerName、usedAt）；啟用成功後狀態必為 active，指紋即本次請求指紋
 * - 主 LK：帶 serialNumber
 * - 副 LK：必帶 parentLicenseKey（BA 核對須等於本機主 LK），不帶 serialNumber
 * - deviceFingerprint：副 LK 已驗證等於主 LK 綁定的指紋
 */
const buildActivationResult = (license, deviceFingerprint) => {
	const isExtension = Boolean(license.parentLicenseKey);
	return {
		licenseKey: license.licenseKey,
		...(isExtension ? { parentLicenseKey: license.parentLicenseKey } : { serialNumber: license.serialNumber }),
		isExtension,
		product: license.product,
		deploymentProfile: license.deploymentProfile || "central",
		...buildLicenseBaPayload(license),
		status: "active",
		deviceFingerprint
	};
};

/** 離線回應檔：線上 result ＋ activatedAt ＋ signature；主 LK 的 parentLicenseKey 為 null（簽章範圍內） */
const buildSignedOfflineResult = (license, deviceFingerprint) => {
	const payload = {
		...buildActivationResult(license, deviceFingerprint),
		parentLicenseKey: license.parentLicenseKey || null,
		activatedAt: new Date().toISOString()
	};
	return { ...payload, signature: signLicensePayload(payload) };
};

/**
 * 驗證副 LK 的主 LK 狀態與設備指紋一致性
 * Server 端比對 DB 中主 LK 記錄的 fingerprint（不信任 client 傳來的值）
 */
const assertParentLicenseActive = async (license, deviceFingerprint) => {
	const parentLicense = await License.findOne({ licenseKey: license.parentLicenseKey });

	if (!parentLicense) {
		throw ApiError.notFound("找不到此副 LK 的主授權", { code: "PARENT_NOT_FOUND" });
	}
	if (parentLicense.status !== "active") {
		throw ApiError.forbidden("主授權尚未啟用，無法啟用副授權", {
			code: "PARENT_NOT_ACTIVE",
			parentStatus: parentLicense.status
		});
	}
	if (!parentLicense.deviceFingerprint || parentLicense.deviceFingerprint !== deviceFingerprint) {
		throw ApiError.forbidden("設備指紋與主授權綁定的設備不一致", { code: "DEVICE_MISMATCH" });
	}
};

/**
 * 檢查授權可否由此設備啟用
 * - available：首次啟用 → false
 * - active 且指紋相同：重送 → true（BA 拒收時不寫帳本，現場會用同一 LK 重試）
 * - active 但指紋不同：已在其他設備使用
 * - 其他（pending）：尚未可啟用
 * @returns {boolean} isResend
 */
const assertActivatable = (license, deviceFingerprint) => {
	const isResend = license.status === "active";
	if (isResend && license.deviceFingerprint !== deviceFingerprint) {
		throw ApiError.forbidden("此授權已在其他設備啟用", { code: "LICENSE_ALREADY_USED" });
	}
	if (!isResend && license.status !== "available") {
		throw ApiError.forbidden("授權尚未審核通過，無法啟用", { code: "LICENSE_INACTIVE", status: license.status });
	}
	return isResend;
};

/**
 * 原子寫入 active：僅在 status 仍為 available 時更新，避免併發覆蓋 deviceFingerprint
 * 未命中時依最新狀態判斷（同指紋＝重送成功；異指紋＝LICENSE_ALREADY_USED）
 */
const commitActivation = async (licenseId, deviceFingerprint, activationMethod) => {
	const { matchedCount } = await License.updateOne(
		{ _id: licenseId, status: "available" },
		{ $set: { status: "active", deviceFingerprint, activationMethod } }
	);
	if (matchedCount > 0) return;

	const current = await License.findById(licenseId);
	if (!current) throw licenseNotFoundError();
	if (!assertActivatable(current, deviceFingerprint)) {
		await commitActivation(licenseId, deviceFingerprint, activationMethod);
	}
};

/**
 * 線上／離線共用啟用流程：檢查 → 產生回應（離線含簽章）→ 首次啟用才原子寫入
 * 先產生回應再寫入，簽章失敗時授權不會被鎖住
 */
const activateLicense = async ({ licenseKey, deviceFingerprint }, activationMethod, buildResult) => {
	if (!deviceFingerprint) {
		throw ApiError.badRequest("需要提供 deviceFingerprint（設備指紋）", { code: "MISSING_DEVICE_FINGERPRINT" });
	}

	const license = await findLicenseByKey(licenseKey);
	const isResend = assertActivatable(license, deviceFingerprint);
	if (license.parentLicenseKey) await assertParentLicenseActive(license, deviceFingerprint);

	const result = buildResult(license, deviceFingerprint);
	if (!isResend) await commitActivation(license._id, deviceFingerprint, activationMethod);
	return result;
};

/**
 * 公開授權 API Controller
 *
 * 所有 API 統一以 licenseKey 為查詢鍵；失敗回應由 routes/license.js 統一輸出 { success: false, message, statusCode, code }。
 * 後台「管理員／員工」對授權的檢視、審核、刪除、追加、解綁等權限，請見 /api/users/licenses*（admin 控制器）。
 */
class LicenseController {
	/**
	 * 線上啟用
	 * POST /api/license/activate
	 *
	 * - 主 LK（無 parentLicenseKey）：綁定 deviceFingerprint → active
	 * - 副 LK（有 parentLicenseKey）：驗證主 LK 已 active 且 DB 中指紋一致 → active
	 * - 同 LK、同指紋重送：回傳完整成功回應
	 */
	static async activate(req, res, next) {
		try {
			const result = await activateLicense(req.body, "online", buildActivationResult);
			return successResponse(res, StatusCodes.OK, "授權啟用成功", { result });
		} catch (error) {
			console.error("啟用授權失敗:", error);
			next(error);
		}
	}

	/**
	 * 離線啟用
	 * POST /api/license/offline-activate
	 *
	 * 統一處理主 LK 首次啟用與副 LK 功能追加；同 LK、同指紋重送時重新產生回應檔。
	 * Request body: { licenseKey, deviceFingerprint }
	 */
	static async offlineActivate(req, res, next) {
		try {
			const result = await activateLicense(req.body, "offline", buildSignedOfflineResult);
			return successResponse(res, StatusCodes.OK, "離線授權啟用成功", { result });
		} catch (error) {
			console.error("離線授權啟用失敗:", error);
			next(error);
		}
	}
}

export default LicenseController;
