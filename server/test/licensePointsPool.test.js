import assert from "node:assert/strict";
import { test } from "node:test";
import { CENTRAL_FEATURES, isPointsPoolMember } from "../constants/baLicenseFeatures.js";
import LicenseController from "../controllers/common/licenseController.js";
import License from "../models/License.js";
import { licenseApiErrorHandler } from "../routes/license.js";
import { buildMigratedDiDoQuotas } from "../scripts/mongoDB/licenseQuotaMigration.js";
import {
	assertLicenseReadyForIssue,
	buildLicenseBaPayload,
	prepareFeaturesAndQuotasForPersist
} from "../services/licenseShared.js";
import { verifyLicensePayloadSignature } from "../utils/licenseSign.js";

const prepare = (features, quotas, profile = "central", options = {}) =>
	prepareFeaturesAndQuotasForPersist(features, quotas, profile, "請指定授權功能", options);

test("主 LK 設定 DI／DO 點數依方案開放點數功能，不增加設備功能", () => {
	const quotas = { di_points: { maxPoints: 400 }, do_points: { maxPoints: 120 } };
	const central = prepare([], quotas);
	assert.deepEqual(central.features, CENTRAL_FEATURES.filter(isPointsPoolMember));
	assert.deepEqual(buildLicenseBaPayload(central), { features: central.features, quotas });

	assert.deepEqual(prepare(undefined, { di_points: { maxPoints: 80 } }, "construction"), {
		features: ["environment"],
		quotas: { di_points: { maxPoints: 80 } }
	});
});

test("只帶 di_points 不帶 do_points 時，do_points 不輸出（不限）；0 點仍是明確配額", () => {
	const result = prepare(["elevator"], {
		elevator: { maxDevices: 2 },
		di_points: { maxPoints: 100 },
		do_points: { maxPoints: 0 }
	});
	assert.ok(result.features.includes("elevator"));
	assert.ok(result.features.includes("lighting"));
	assert.deepEqual(result.quotas, {
		elevator: { maxDevices: 2 },
		di_points: { maxPoints: 100 },
		do_points: { maxPoints: 0 }
	});

	const onlyDi = prepare(["elevator"], {
		elevator: { maxDevices: 2 },
		di_points: { maxPoints: 100 },
		do_points: { maxPoints: null }
	});
	assert.deepEqual(onlyDi.quotas, {
		elevator: { maxDevices: 2 },
		di_points: { maxPoints: 100 }
	});
});

test("拒絕舊鍵 points_pool 與非法型別（字串、負數、小數、NaN）", () => {
	assert.throws(() => prepare(["lighting"], { points_pool: { maxPoints: 100 } }), { statusCode: 400 });
	assert.throws(() => prepare(["lighting"], { di_points: { maxPoints: "100" } }), { statusCode: 400 });
	assert.throws(() => prepare(["lighting"], { di_points: { maxPoints: -1 } }), { statusCode: 400 });
	assert.throws(() => prepare(["lighting"], { do_points: { maxPoints: 1.5 } }), { statusCode: 400 });
	assert.throws(() => prepare(["lighting"], { do_points: { maxPoints: Number.NaN } }), { statusCode: 400 });
	assert.throws(() => prepare(["lighting"], { lighting: { maxDevices: 5 } }), { statusCode: 400 });
	assert.throws(() => prepare(["elevator"], { elevator: { maxPoints: 10 } }), { statusCode: 400 });
});

/** 呼叫授權 API；失敗時經 licenseApiErrorHandler 轉成 BA 解析的回應格式 */
const callLicenseApi = async (handler, body) => {
	let response = null;
	const res = {
		status: (statusCode) => ({ json: (json) => (response = { statusCode, json }) })
	};
	await handler({ body }, res, (err) => licenseApiErrorHandler(err, { body }, res));
	return response;
};

const mockLicenses = (t, licenses) => {
	const byKey = new Map(licenses.map((license) => [license.licenseKey, license]));
	t.mock.method(License, "findOne", async ({ licenseKey }) => byKey.get(licenseKey));
	t.mock.method(console, "error", () => {});
};

test("副 LK 可純加 DO 點數（features: []），線上主 LK／離線副 LK 皆回傳 di_points／do_points", async (t) => {
	const main = {
		...prepare(["surveillance", "elevator"], {
			surveillance: { maxDevices: 20 },
			elevator: { maxDevices: 2 },
			di_points: { maxPoints: 400 },
			do_points: { maxPoints: 120 }
		}),
		licenseKey: "MAIN-XXXX",
		serialNumber: "SN-0001",
		status: "available",
		async save() {}
	};
	const extension = {
		...prepare([], { do_points: { maxPoints: 50 } }, "central", { isExtension: true }),
		licenseKey: "EXT-0001",
		parentLicenseKey: main.licenseKey,
		status: "available",
		async save() {}
	};

	assert.deepEqual(extension.features, []);
	assert.deepEqual(extension.quotas, { do_points: { maxPoints: 50 } });
	assertLicenseReadyForIssue(extension);
	mockLicenses(t, [main, extension]);

	const mainRes = await callLicenseApi(LicenseController.activate, { licenseKey: "MAIN-XXXX", deviceFingerprint: "fp-1" });
	assert.equal(mainRes.json.success, true);
	assert.deepEqual(mainRes.json.result.quotas, main.quotas);

	process.env.LICENSE_SIGN_SECRET = "test-sign-secret";
	const offlineBody = { licenseKey: "EXT-0001", deviceFingerprint: "fp-1" };
	const offline = (await callLicenseApi(LicenseController.offlineActivate, offlineBody)).json.result;
	assert.equal(offline.isExtension, true);
	assert.equal(offline.parentLicenseKey, "MAIN-XXXX");
	assert.equal(offline.deviceFingerprint, "fp-1");
	assert.deepEqual(offline.features, []);
	assert.deepEqual(offline.quotas, { do_points: { maxPoints: 50 } });
	assert.equal(verifyLicensePayloadSignature(offline), true);

	const offlineResend = (await callLicenseApi(LicenseController.offlineActivate, offlineBody)).json.result;
	assert.equal(verifyLicensePayloadSignature(offlineResend), true);
	assert.deepEqual(offlineResend.quotas, offline.quotas);
});

test("線上副 LK 帶 parentLicenseKey；同指紋重送回完整成功；異常情境帶 code", async (t) => {
	const main = {
		...prepare(["surveillance"], { surveillance: { maxDevices: 4 }, di_points: { maxPoints: 400 } }),
		licenseKey: "MAIN-0001",
		serialNumber: "SN-0001",
		status: "available",
		async save() {}
	};
	const extension = {
		...prepare([], { do_points: { maxPoints: 50 } }, "central", { isExtension: true }),
		licenseKey: "EXT-0001",
		parentLicenseKey: main.licenseKey,
		status: "available",
		async save() {}
	};
	const pending = { ...extension, licenseKey: "EXT-PENDING", status: "pending" };
	mockLicenses(t, [main, extension, pending]);

	const mainRes = await callLicenseApi(LicenseController.activate, { licenseKey: "MAIN-0001", deviceFingerprint: "fp-1" });
	assert.equal(mainRes.json.result.isExtension, false);
	assert.equal(mainRes.json.result.serialNumber, "SN-0001");
	assert.equal("parentLicenseKey" in mainRes.json.result, false);

	const extBody = { licenseKey: "EXT-0001", deviceFingerprint: "fp-1" };
	const first = await callLicenseApi(LicenseController.activate, extBody);
	assert.equal(first.statusCode, 200);
	assert.equal(first.json.result.parentLicenseKey, "MAIN-0001");
	assert.equal(first.json.result.isExtension, true);
	assert.equal("serialNumber" in first.json.result, false);
	assert.equal(extension.status, "active");

	const resend = await callLicenseApi(LicenseController.activate, extBody);
	assert.equal(resend.statusCode, 200);
	assert.deepEqual(resend.json.result, first.json.result);

	const otherDevice = await callLicenseApi(LicenseController.activate, { ...extBody, deviceFingerprint: "fp-2" });
	assert.equal(otherDevice.statusCode, 403);
	assert.equal(otherDevice.json.success, false);
	assert.equal(otherDevice.json.statusCode, 403);
	assert.equal(otherDevice.json.code, "LICENSE_ALREADY_USED");

	const notIssued = await callLicenseApi(LicenseController.activate, { licenseKey: "EXT-PENDING", deviceFingerprint: "fp-1" });
	assert.equal(notIssued.json.code, "LICENSE_INACTIVE");

	main.status = "available";
	extension.status = "available";
	const parentInactive = await callLicenseApi(LicenseController.activate, extBody);
	assert.equal(parentInactive.json.code, "PARENT_NOT_ACTIVE");
	assert.equal(extension.status, "available");

	const notFound = await callLicenseApi(LicenseController.activate, { licenseKey: "NOPE", deviceFingerprint: "fp-1" });
	assert.deepEqual(notFound.json, {
		code: "LICENSE_NOT_FOUND",
		success: false,
		message: "找不到對應的授權，請確認 License Key 是否正確",
		statusCode: 404
	});
});

test("遷移工具 buildMigratedDiDoQuotas 正確移除 points_pool 並寫入 DI／DO", () => {
	const migrated = buildMigratedDiDoQuotas(
		{ surveillance: { maxDevices: 10 }, points_pool: { maxPoints: 500 } },
		{ diMaxPoints: 380, doMaxPoints: 120 }
	);
	assert.deepEqual(migrated, {
		surveillance: { maxDevices: 10 },
		di_points: { maxPoints: 380 },
		do_points: { maxPoints: 120 }
	});

	const onlyDi = buildMigratedDiDoQuotas(
		{ points_pool: { maxPoints: 200 } },
		{ diMaxPoints: 200, doMaxPoints: null }
	);
	assert.deepEqual(onlyDi, { di_points: { maxPoints: 200 } });

	assert.throws(() => buildMigratedDiDoQuotas({ points_pool: { maxPoints: 100 } }, { diMaxPoints: -1, doMaxPoints: 0 }));
});
