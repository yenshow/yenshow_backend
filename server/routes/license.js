/**
 * 公開授權 API（啟用／離線啟用）。
 * 後台管理員／員工的授權權限矩陣由 /api/users/licenses* 路由與 admin 控制器實作。
 */
import { Router } from "express";
import { StatusCodes } from "http-status-codes";
import LicenseController from "../controllers/common/licenseController.js";
const router = Router();

router.post("/activate", LicenseController.activate);
router.post("/offline-activate", LicenseController.offlineActivate);

/** BA 依 { success: false, message, statusCode, code } 解析失敗回應，不受 NODE_ENV 影響 */
export const licenseApiErrorHandler = (err, req, res, _next) => {
	const statusCode = err.statusCode || StatusCodes.INTERNAL_SERVER_ERROR;
	const message = err.isOperational ? err.message : "伺服器錯誤";
	res.status(statusCode).json({ ...err.details, success: false, message, statusCode });
};

router.use(licenseApiErrorHandler);

export default router;
