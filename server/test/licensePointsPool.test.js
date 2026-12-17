import assert from "node:assert/strict";
import { test } from "node:test";
import { CENTRAL_FEATURES, isPointsPoolMember } from "../constants/baLicenseFeatures.js";
import LicenseController from "../controllers/common/licenseController.js";
import License from "../models/License.js";
import {
	convertLegacyQuotasToPointsPool,
	normalizeLicensePayloadForBa,
	prepareFeaturesAndQuotasForPersist,
	rewriteLicenseFeaturesForIssue
} from "../services/licenseShared.js";

const prepare = (features, quotas, profile = "central") =>
	prepareFeaturesAndQuotasForPersist(features, quotas, profile, "請指定授權功能");

test("共用點數依方案開放點數功能，不增加設備功能", () => {
	const quotas = { points_pool: { maxPoints: 100 } };
	const central = prepare([], quotas);
	assert.deepEqual(central.features, CENTRAL_FEATURES.filter(isPointsPoolMember));
	assert.deepEqual(normalizeLicensePayloadForBa(central), { features: central.features, quotas });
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

test("既有合約換算與審核保留原點數功能，新申請的舊配額可換算後開放方案功能", () => {
	const legacy = { features: ["lighting"], quotas: { lighting: { maxDevices: 12 } } };
	const converted = convertLegacyQuotasToPointsPool(legacy.features, legacy.quotas);
	assert.deepEqual(normalizeLicensePayloadForBa({ ...legacy, quotas: converted.quotas }), {
		features: ["lighting"],
		quotas: { points_pool: { maxPoints: 12 } }
	});
	rewriteLicenseFeaturesForIssue(legacy);
	assert.deepEqual(legacy.features, ["lighting"]);
	assert.deepEqual(legacy.quotas, { lighting: { maxDevices: 12 } });

	const newLicense = prepare(legacy.features, legacy.quotas);
	assert.ok(newLicense.features.includes("environment"));
	assert.deepEqual(newLicense.quotas, { points_pool: { maxPoints: 12 } });
});
