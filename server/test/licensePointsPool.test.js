import assert from "node:assert/strict";
import { test } from "node:test";
import { CENTRAL_FEATURES, isPointsPoolMember } from "../constants/baLicenseFeatures.js";
import LicenseController from "../controllers/common/licenseController.js";
import License from "../models/License.js";
import { licenseApiErrorHandler } from "../routes/license.js";
import { buildMigratedDiDoQuotas, buildMigratedHardwareQuotas } from "../scripts/mongoDB/licenseQuotaMigration.js";
import {
	assertLicenseReadyForIssue,
	buildLicenseBaPayload,
	getLicenseCatalog,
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

test("目錄提供各方案基本數量，預填值可直接送出；YSOP 不提供時段簽到", () => {
	const catalog = getLicenseCatalog();
	const profiles = Object.fromEntries(catalog.profiles.map((p) => [p.value, p]));
	assert.ok(!profiles.central.features.includes("roll_call"));
	assert.ok(profiles.construction.features.includes("roll_call"));
	assert.ok(profiles.construction.features.includes("fire_warning"));
	assert.equal(catalog.featureUnits.people_counting, "switch");
	assert.equal(catalog.featureUnits.multimedia, "devices");
	assert.deepEqual(catalog.hardwareKeys, [
		"access_controllers",
		"people_counting_cameras",
		"lpr_cameras",
		"surveillance_cameras",
		"fire_detection_cameras",
		"intercom_units",
		"elevator_controllers"
	]);
	assert.throws(() => prepare(["roll_call"], { roll_call: { maxDevices: 2 } }), { statusCode: 400 });

	assert.deepEqual(profiles.construction.defaults, {
		features: ["people_counting", "roll_call", "vehicle_access", "surveillance", "fire_warning"],
		quotas: {
			access_controllers: { maxDevices: 2 },
			people_counting_cameras: { maxDevices: 2 },
			lpr_cameras: { maxDevices: 2 },
			surveillance_cameras: { maxDevices: 2 },
			fire_detection_cameras: { maxDevices: 2 },
			di_points: { maxPoints: 2 },
			do_points: { maxPoints: 0 }
		}
	});

	for (const { value, defaults } of Object.values(profiles)) {
		const result = prepare(defaults.features, defaults.quotas, value);
		assert.deepEqual(result.quotas, defaults.quotas);
	}
	assert.equal(profiles.central.defaults.quotas.di_points.maxPoints, 16);
	assert.equal(profiles.central.defaults.quotas.fire_detection_cameras.maxDevices, 1);
	assert.equal(profiles.central.defaults.quotas.multimedia.maxDevices, 1);
});

test("只帶 di_points 不帶 do_points 時，do_points 不輸出（不限）；0 點仍是明確配額", () => {
	const result = prepare(["elevator"], {
		elevator_controllers: { maxDevices: 2 },
		di_points: { maxPoints: 100 },
		do_points: { maxPoints: 0 }
	});
	assert.ok(result.features.includes("elevator"));
	assert.ok(result.features.includes("lighting"));
	assert.deepEqual(result.quotas, {
		elevator_controllers: { maxDevices: 2 },
		di_points: { maxPoints: 100 },
		do_points: { maxPoints: 0 }
	});

	const onlyDi = prepare(["elevator"], {
		elevator_controllers: { maxDevices: 2 },
		di_points: { maxPoints: 100 },
		do_points: { maxPoints: null }
	});
	assert.deepEqual(onlyDi.quotas, {
		elevator_controllers: { maxDevices: 2 },
		di_points: { maxPoints: 100 }
	});
});

test("拒絕舊鍵 points_pool、舊 Feature 台數鍵與非法型別（字串、負數、小數、NaN）", () => {
	assert.throws(() => prepare(["lighting"], { points_pool: { maxPoints: 100 } }), { statusCode: 400 });
	assert.throws(() => prepare(["lighting"], { di_points: { maxPoints: "100" } }), { statusCode: 400 });
	assert.throws(() => prepare(["lighting"], { di_points: { maxPoints: -1 } }), { statusCode: 400 });
	assert.throws(() => prepare(["lighting"], { do_points: { maxPoints: 1.5 } }), { statusCode: 400 });
	assert.throws(() => prepare(["lighting"], { do_points: { maxPoints: Number.NaN } }), { statusCode: 400 });
	assert.throws(() => prepare(["lighting"], { lighting: { maxDevices: 5 } }), { statusCode: 400 });
	assert.throws(() => prepare(["elevator"], { elevator: { maxPoints: 10 } }), { statusCode: 400 });
	assert.throws(() => prepare(["people_counting"], { people_counting: { maxDevices: 5 } }), { statusCode: 400 });
	assert.throws(() => prepare(["surveillance"], { surveillance_cameras: { maxDevices: "4" } }), { statusCode: 400 });
	assert.throws(() => prepare(["surveillance"], { surveillance_cameras: { maxDevices: -1 } }), { statusCode: 400 });
	assert.throws(() => prepare(["people_counting"], { elevator_controllers: { maxDevices: 1 } }, "construction"), {
		statusCode: 400
	});
});

test("硬體台數不必出現在 features[]；主 LK 可只開 roll_call 仍簽門禁機", () => {
	const result = prepare(["roll_call"], { access_controllers: { maxDevices: 10 } }, "construction");
	assert.deepEqual(result.features, ["roll_call"]);
	assert.deepEqual(result.quotas, { access_controllers: { maxDevices: 10 } });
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
	const byKey = new Map();
	const byId = new Map();
	for (const license of licenses) {
		license._id ??= license.licenseKey;
		byKey.set(license.licenseKey, license);
		byId.set(license._id, license);
	}
	t.mock.method(License, "findOne", async ({ licenseKey }) => {
		const doc = byKey.get(licenseKey);
		return doc ? { ...doc } : null;
	});
	t.mock.method(License, "findById", async (id) => {
		const doc = byId.get(id);
		return doc ? { ...doc } : null;
	});
	t.mock.method(License, "updateOne", async (filter, update) => {
		const doc = byId.get(filter._id);
		if (!doc || doc.status !== filter.status) return { matchedCount: 0 };
		Object.assign(doc, update.$set);
		return { matchedCount: 1 };
	});
	t.mock.method(console, "error", () => {});
};

test("副 LK 可純加 DO 點數（features: []），線上主 LK／離線副 LK 皆回傳 di_points／do_points", async (t) => {
	const main = {
		...prepare(["surveillance", "elevator"], {
			surveillance_cameras: { maxDevices: 20 },
			elevator_controllers: { maxDevices: 2 },
			di_points: { maxPoints: 400 },
			do_points: { maxPoints: 120 }
		}),
		licenseKey: "MAIN-XXXX",
		serialNumber: "SN-0001",
		status: "available"
	};
	const extension = {
		...prepare([], { do_points: { maxPoints: 50 } }, "central", { isExtension: true }),
		licenseKey: "EXT-0001",
		parentLicenseKey: main.licenseKey,
		status: "available"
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

test("副 LK 可只追加硬體台數（features: []），離線 quotas 與線上相同", async (t) => {
	const main = {
		...prepare(["roll_call"], { access_controllers: { maxDevices: 10 } }, "construction"),
		licenseKey: "MAIN-HW",
		serialNumber: "SN-HW",
		deploymentProfile: "construction",
		status: "available"
	};
	const extension = {
		...prepare([], { access_controllers: { maxDevices: 5 } }, "construction", { isExtension: true }),
		licenseKey: "EXT-HW",
		parentLicenseKey: main.licenseKey,
		deploymentProfile: "construction",
		status: "available"
	};
	assert.deepEqual(extension.features, []);
	assert.deepEqual(extension.quotas, { access_controllers: { maxDevices: 5 } });
	assertLicenseReadyForIssue(extension);
	mockLicenses(t, [main, extension]);

	const mainRes = await callLicenseApi(LicenseController.activate, { licenseKey: "MAIN-HW", deviceFingerprint: "fp-hw" });
	assert.equal(mainRes.json.success, true);
	assert.deepEqual(mainRes.json.result.quotas, { access_controllers: { maxDevices: 10 } });

	const extRes = await callLicenseApi(LicenseController.activate, { licenseKey: "EXT-HW", deviceFingerprint: "fp-hw" });
	assert.equal(extRes.json.success, true);
	assert.deepEqual(extRes.json.result.features, []);
	assert.deepEqual(extRes.json.result.quotas, { access_controllers: { maxDevices: 5 } });

	process.env.LICENSE_SIGN_SECRET = "test-sign-secret";
	main.status = "available";
	main.deviceFingerprint = null;
	extension.status = "available";
	extension.deviceFingerprint = null;
	await callLicenseApi(LicenseController.activate, { licenseKey: "MAIN-HW", deviceFingerprint: "fp-hw" });
	const offline = (
		await callLicenseApi(LicenseController.offlineActivate, { licenseKey: "EXT-HW", deviceFingerprint: "fp-hw" })
	).json.result;
	assert.equal(verifyLicensePayloadSignature(offline), true);
	assert.deepEqual(offline.quotas, { access_controllers: { maxDevices: 5 } });
});

test("線上副 LK 帶 parentLicenseKey；同指紋重送回完整成功；異常情境帶 code", async (t) => {
	const main = {
		...prepare(["surveillance"], { surveillance_cameras: { maxDevices: 4 }, di_points: { maxPoints: 400 } }),
		licenseKey: "MAIN-0001",
		serialNumber: "SN-0001",
		status: "available"
	};
	const extension = {
		...prepare([], { do_points: { maxPoints: 50 } }, "central", { isExtension: true }),
		licenseKey: "EXT-0001",
		parentLicenseKey: main.licenseKey,
		status: "available"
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

test("併發啟用同一張 available LK：異指紋僅一方成功、同指紋皆回成功", async (t) => {
	const main = {
		...prepare(["surveillance"], { surveillance_cameras: { maxDevices: 2 } }),
		licenseKey: "RACE-MAIN",
		serialNumber: "SN-RACE",
		status: "available"
	};
	mockLicenses(t, [main]);

	const [resA, resB] = await Promise.all([
		callLicenseApi(LicenseController.activate, { licenseKey: "RACE-MAIN", deviceFingerprint: "fp-A" }),
		callLicenseApi(LicenseController.activate, { licenseKey: "RACE-MAIN", deviceFingerprint: "fp-B" })
	]);
	assert.equal(resA.statusCode, 200);
	assert.equal(resA.json.result.deviceFingerprint, "fp-A");
	assert.equal(resB.statusCode, 403);
	assert.equal(resB.json.code, "LICENSE_ALREADY_USED");
	assert.equal(main.deviceFingerprint, "fp-A");

	main.status = "available";
	main.deviceFingerprint = null;
	const [same1, same2] = await Promise.all([
		callLicenseApi(LicenseController.activate, { licenseKey: "RACE-MAIN", deviceFingerprint: "fp-C" }),
		callLicenseApi(LicenseController.activate, { licenseKey: "RACE-MAIN", deviceFingerprint: "fp-C" })
	]);
	assert.equal(same1.statusCode, 200);
	assert.equal(same2.statusCode, 200);
	assert.deepEqual(same1.json.result, same2.json.result);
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

test("遷移工具 buildMigratedHardwareQuotas 剝掉舊 Feature 台數並寫入人工對照硬體鍵", () => {
	const migrated = buildMigratedHardwareQuotas(
		{
			people_counting: { maxDevices: 5 },
			surveillance: { maxDevices: 8 },
			multimedia: { maxDevices: 1 },
			di_points: { maxPoints: 16 },
			do_points: { maxPoints: 2 }
		},
		{
			access_controllers: 4,
			people_counting_cameras: 3,
			surveillance_cameras: 6,
			fire_detection_cameras: 2,
			lpr_cameras: null
		}
	);
	assert.deepEqual(migrated, {
		multimedia: { maxDevices: 1 },
		di_points: { maxPoints: 16 },
		do_points: { maxPoints: 2 },
		access_controllers: { maxDevices: 4 },
		people_counting_cameras: { maxDevices: 3 },
		surveillance_cameras: { maxDevices: 6 },
		fire_detection_cameras: { maxDevices: 2 }
	});
	assert.throws(() => buildMigratedHardwareQuotas({}, { access_controllers: -1 }));
});
