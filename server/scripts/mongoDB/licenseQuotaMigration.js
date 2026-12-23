/**
 * 授權資料升級規則（純函式，不連資料庫）。舊格式知識只存在於此，應用程式本體不再相容舊格式。
 *
 * quotas.points_pool（單一共用池）→ quotas.di_points／quotas.do_points（兩池各自上限）
 * - DI／DO 數值須由人工依合約或現場 I/O 清單確認，不自動平均分配。
 * - 非負整數（含 0）寫入該池；null＝不限＝不輸出該鍵。
 */
import { DI_POINTS_KEY, DO_POINTS_KEY, LEGACY_POINTS_POOL_KEY } from "../../constants/baLicenseFeatures.js";

const toPointsOrNull = (value, fieldName) => {
	if (value === null || value === undefined) return null;
	if (!Number.isSafeInteger(value) || value < 0) {
		throw new Error(`${fieldName} 必須為非負整數或 null，收到：${JSON.stringify(value)}`);
	}
	return value;
};

/**
 * @param {object|null|undefined} quotas 既有 quotas
 * @param {{ diMaxPoints?: number|null, doMaxPoints?: number|null }} points 人工確認的 DI／DO 上限
 * @returns {object|null}
 */
export const buildMigratedDiDoQuotas = (quotas, { diMaxPoints, doMaxPoints }) => {
	const pools = {
		[DI_POINTS_KEY]: toPointsOrNull(diMaxPoints, "diMaxPoints"),
		[DO_POINTS_KEY]: toPointsOrNull(doMaxPoints, "doMaxPoints")
	};

	const { [LEGACY_POINTS_POOL_KEY]: _legacy, [DI_POINTS_KEY]: _di, [DO_POINTS_KEY]: _do, ...rest } = quotas || {};
	for (const [key, maxPoints] of Object.entries(pools)) {
		if (maxPoints !== null) rest[key] = { maxPoints };
	}
	return Object.keys(rest).length > 0 ? rest : null;
};
