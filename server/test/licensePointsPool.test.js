import assert from "node:assert/strict";
import { test } from "node:test";
import { CENTRAL_FEATURES, isPointsPoolMember } from "../constants/baLicenseFeatures.js";
import LicenseController from "../controllers/common/licenseController.js";
import License from "../models/License.js";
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

test("副 LK 可純加 DO 點數（features: []），審核前檢查與線上／離線啟用皆回傳 di_points／do_points", async (t) => {
	const main = {
		...prepare(["surveillance", "elevator"], {
			surveillance: { maxDevices: 20 },
			elevator: { maxDevices: 2 },
			di_points: { maxPoints: 400 },
			do_points: { maxPoints: 120 }
		}),
		licenseKey: "MAIN-XXXX",
		serialNumber: "SN-0001",
		deploymentProfile: "central",
		status: "available",
		async save() {}
	};
	const extension = {
		...prepare([], { do_points: { maxPoints: 50 } }, "central", { isExtension: true }),
		licenseKey: "EXT-0001",
		parentLicenseKey: main.licenseKey,
		deploymentProfile: "central",
		status: "available",
		async save() {}
	};

	assert.deepEqual(extension.features, []);
	assert.deepEqual(extension.quotas, { do_points: { maxPoints: 50 } });
	assertLicenseReadyForIssue(extension);

	const licenses = new Map([
		[main.licenseKey, main],
		[extension.licenseKey, extension]
	]);
	t.mock.method(License, "findOne", async ({ licenseKey }) => licenses.get(licenseKey));

	// 線上啟用主 LK
	let mainResBody = null;
	await LicenseController.activate(
		{ body: { licenseKey: main.licenseKey, deviceFingerprint: "fp-1" } },
		{ status: () => ({ json: (body) => (mainResBody = body) }) },
		(err) => {
			if (err) throw err;
		}
	);
	assert.equal(mainResBody.success, true);
	assert.deepEqual(mainResBody.result.quotas, {
		surveillance: { maxDevices: 20 },
		elevator: { maxDevices: 2 },
		di_points: { maxPoints: 400 },
		do_points: { maxPoints: 120 }
	});

	// 離線啟用副 LK（純加 DO 點）並驗簽
	process.env.LICENSE_SIGN_SECRET = "test-sign-secret";
	let offlineResBody = null;
	await LicenseController.offlineActivate(
		{ body: { licenseKey: extension.licenseKey, deviceFingerprint: "fp-1" } },
		{ status: () => ({ json: (body) => (offlineResBody = body) }) },
		(err) => {
			if (err) throw err;
		}
	);
	assert.equal(offlineResBody.success, true);
	assert.equal(offlineResBody.result.isExtension, true);
	assert.deepEqual(offlineResBody.result.features, []);
	assert.deepEqual(offlineResBody.result.quotas, { do_points: { maxPoints: 50 } });
	assert.equal(verifyLicensePayloadSignature(offlineResBody.result), true);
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
