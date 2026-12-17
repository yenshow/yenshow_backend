import assert from "node:assert/strict";
import { test } from "node:test";
import { CENTRAL_FEATURES, isPointsPoolMember } from "../constants/baLicenseFeatures.js";
import LicenseController from "../controllers/common/licenseController.js";
import License from "../models/License.js";
import { migrateLicenseDoc } from "../scripts/mongoDB/licenseQuotaMigration.js";
import {
	assertLicenseReadyForIssue,
	buildLicenseBaPayload,
	prepareFeaturesAndQuotasForPersist
} from "../services/licenseShared.js";

const prepare = (features, quotas, profile = "central") =>
	prepareFeaturesAndQuotasForPersist(features, quotas, profile, "請指定授權功能");

test("共用點數依方案開放點數功能，不增加設備功能", () => {
	const quotas = { points_pool: { maxPoints: 100 } };
	const central = prepare([], quotas);
	assert.deepEqual(central.features, CENTRAL_FEATURES.filter(isPointsPoolMember));
	assert.deepEqual(buildLicenseBaPayload(central), { features: central.features, quotas });
	assert.deepEqual(prepare(undefined, quotas, "construction"), {
		features: ["environment"],
		quotas
	});
});

test("電梯台數與共用點數分開，0 點仍是明確的配額", () => {
	const quotas = { points_pool: { maxPoints: 0 }, elevator: { maxDevices: 2 } };
	const result = prepare(["elevator"], quotas);
	assert.ok(result.features.includes("elevator"));
	assert.ok(result.features.includes("lighting"));
	assert.deepEqual(result.quotas, quotas);
	assert.throws(() => prepare(["elevator"], { elevator: { maxDevices: 2 } }), { statusCode: 400 });
});

test("純設備沿用台數配額，拒絕空點數和方案外功能", () => {
	const quotas = { surveillance: { maxDevices: 4 } };
	assert.deepEqual(prepare(["surveillance"], quotas), { features: ["surveillance"], quotas });
	assert.throws(() => prepare([], { points_pool: {} }), { statusCode: 400 });
	assert.throws(() => prepare(["lighting"], { points_pool: { maxPoints: 25 } }, "construction"), {
		statusCode: 400
	});
});

test("主 LK 只授權設備時，副 LK 可獨立提供共用點數及方案內的點數功能", async (t) => {
	const main = {
		...prepare(["surveillance"], { surveillance: { maxDevices: 4 } }),
		licenseKey: "MAIN",
		status: "available",
		async save() {}
	};
	const extension = {
		...prepare([], { points_pool: { maxPoints: 100 } }),
		licenseKey: "EXT",
		parentLicenseKey: main.licenseKey,
		status: "available",
		async save() {}
	};
	const licenses = new Map([[main.licenseKey, main], [extension.licenseKey, extension]]);
	t.mock.method(License, "findOne", async ({ licenseKey }) => licenses.get(licenseKey));

	const activate = async (licenseKey) => {
		let payload;
		const res = {
			status(code) {
				assert.equal(code, 200);
				return this;
			},
			json(body) {
				payload = body.result;
			}
		};
		await LicenseController.activate(
			{ body: { licenseKey, deviceFingerprint: "test-device" } },
			res,
			(error) => {
				throw error;
			}
		);
		return payload;
	};

	const mainPayload = await activate(main.licenseKey);
	assert.deepEqual(mainPayload.features, ["surveillance"]);
	assert.deepEqual(mainPayload.quotas, { surveillance: { maxDevices: 4 } });

	const extensionPayload = await activate(extension.licenseKey);
	assert.deepEqual(extensionPayload.features, CENTRAL_FEATURES.filter(isPointsPoolMember));
	assert.deepEqual(extensionPayload.quotas, { points_pool: { maxPoints: 100 } });
	assert.equal(extensionPayload.deviceFingerprint, mainPayload.deviceFingerprint);
});

test("舊格式配額不再被接受：寫入與審核都必須使用 points_pool", () => {
	const legacyQuotas = { lighting: { maxDevices: 12 } };
	assert.throws(() => prepare(["lighting"], legacyQuotas), { statusCode: 400 });
	assert.throws(() => prepare(["elevator"], { points_pool: { maxPoints: 1 }, elevator: { maxPoints: 4 } }), {
		statusCode: 400
	});
	assert.throws(() => prepare(["access_security"], null), { statusCode: 400 });
	assert.throws(() => assertLicenseReadyForIssue({ features: ["lighting"], quotas: legacyQuotas }), {
		statusCode: 400
	});

	const current = { features: ["lighting"], quotas: { points_pool: { maxPoints: 12 } } };
	assertLicenseReadyForIssue(current);
	assert.deepEqual(current, { features: ["lighting"], quotas: { points_pool: { maxPoints: 12 } } });
});

test("批次升級：池成員與電梯舊點數加總成 points_pool，並保留已簽功能", () => {
	const result = migrateLicenseDoc({
		features: ["lighting", "hvac", "elevator", "surveillance"],
		quotas: {
			lighting: { maxDevices: 2 },
			hvac: { maxDevices: 3 },
			elevator: { maxDevices: 2, maxPoints: 5 },
			surveillance: { maxDevices: 4 }
		}
	});
	assert.deepEqual(result.fields, {
		features: ["lighting", "hvac", "elevator", "surveillance"],
		quotas: {
			elevator: { maxDevices: 2 },
			surveillance: { maxDevices: 4 },
			points_pool: { maxPoints: 10 }
		}
	});
	assert.equal(result.poolMaxPoints, 10);
	assert.equal(result.formula, "lighting=2 + hvac=3 + elevator.maxPoints=5 = 10");
	assertLicenseReadyForIssue({ deploymentProfile: "central", ...result.fields });
});

test("批次升級：有池成員為不限則不簽 points_pool；已有 points_pool 以它為準", () => {
	const unlimited = migrateLicenseDoc({ features: ["lighting", "hvac"], quotas: { lighting: { maxDevices: 2 } } });
	assert.deepEqual(unlimited.fields.quotas, null);
	assert.equal(unlimited.poolMaxPoints, null);

	const explicit = migrateLicenseDoc({
		features: ["lighting"],
		quotas: { lighting: { maxDevices: 2 }, points_pool: { maxPoints: 50 } }
	});
	assert.deepEqual(explicit.fields.quotas, { points_pool: { maxPoints: 50 } });
});

test("批次升級：access_security、visitor、center 轉為正式格式，新格式與重跑不再變動", () => {
	const result = migrateLicenseDoc({
		deploymentProfile: "center",
		features: ["access_security", "intercom", "visitor", "surveillance"],
		quotas: { access_security: { maxDevices: 3 }, intercom: { maxDevices: 5 }, visitor: { maxDevices: 1 } }
	});
	assert.deepEqual(result.fields, {
		features: ["intercom", "surveillance"],
		quotas: { intercom: { maxDevices: 5 } },
		deploymentProfile: "central"
	});

	assert.equal(migrateLicenseDoc({ features: ["intercom"], quotas: { intercom: { maxDevices: 5 } } }), null);
	assert.equal(
		migrateLicenseDoc({ features: ["lighting"], quotas: { points_pool: { maxPoints: 12 } } }),
		null
	);
	assert.equal(migrateLicenseDoc({ features: ["surveillance"], quotas: null }), null);
});
