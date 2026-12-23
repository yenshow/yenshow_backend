# BA-system 授權系統規格（SSOT）

本文件為 YenShow 授權平台（`BA-system`）的唯一規格來源。對接方專用交付文件：

- **BA 系統對接**：[docs/交付BA_Agent.md](./交付BA_Agent.md)
- **CRM 系統對接**：[docs/crm-license/交付CRM_Agent.md](./crm-license/交付CRM_Agent.md)

> **產品邊界**：**訪客 Kiosk 為獨立授權，不列入 `BA-system`**（日後另案設計獨立產品與授權流程）。

---

## 1. 授權模型與生命週期

主授權與副授權共用 `License` 集合（`server/models/License.js`）：

| 類型 | 識別方式 | 審核後產生 | 說明 |
|---|---|---|---|
| **主授權（主 LK）** | `parentLicenseKey === null && parentLicenseId === null` | `serialNumber` + `licenseKey` | 專案基底，綁定單一設備指紋 |
| **副授權（副 LK）** | `parentLicenseKey` 或 `parentLicenseId` 有值 | 僅 `licenseKey`（無 SN） | 掛在主授權下，追加設備台數、DI／DO 點數或兩者 |

狀態流轉：

```
pending（審核中） →（管理員審核）→ available（可啟用） →（BA 線上／離線啟用）→ active（使用中）
```

- 副授權於主授權仍在 `pending` 時即可申請，但**必須先審核主授權，才能審核副授權**。
- 副授權啟用前，主授權必須已 `active`，且請求帶入的 `deviceFingerprint` 必須與資料庫中主授權綁定的指紋一致。
- 管理員可於 YenShow 後台對 `active` 授權執行換機解綁（重設為 `available` 並清空 `deviceFingerprint`）。

---

## 2. 方案、功能目錄與基本數量

常數唯一來源：`server/constants/baLicenseFeatures.js`（前端鏡像 `client/src/enums/baLicenseFeatures.js`）。

| `deploymentProfile` | 名稱 | 可簽發鍵數 | 說明 |
|---|---|---|---|
| `central` | YSOP 中央管理平台 | 18 鍵 | **不含 `roll_call`（時段簽到）**；含 `fire_warning`（火災預警） |
| `construction` | YSOS 工地管理平台 | 5 鍵 | `people_counting`、`environment`、`surveillance`、`vehicle_access`、`roll_call` |

### 2.1 功能鍵清單（全集 19 鍵）

| key | 中文名稱 | unit | YSOP | YSOS |
|---|---|:---:|:---:|:---:|
| `people_counting` | 門禁管理 | `devices` | ✓ | ✓ |
| `roll_call` | 時段簽到 | `devices` | | ✓ |
| `elevator` | 電梯管理 | `devices`（樓層偵測 DI 計入 DI 池） | ✓ | |
| `lighting` | 照明系統 | `pool` | ✓ | |
| `hvac` | 空調系統 | `pool` | ✓ | |
| `air_circulation` | 空氣循環 | `pool` | ✓ | |
| `drainage` | 排水系統 | `pool` | ✓ | |
| `power` | 電力系統 | `pool` | ✓ | |
| `energy` | 能源管理系統 | `pool` | ✓ | |
| `fire` | 消防系統 | `pool` | ✓ | |
| `fire_warning` | 火災預警 | `devices` | ✓ | |
| `emergency_rescue` | 緊急求救 | `pool` | ✓ | |
| `smoke_alarm` | 煙霧警報 | `pool` | ✓ | |
| `environment` | 環境品質 | `pool` | ✓ | ✓ |
| `surveillance` | 影像監控 | `devices` | ✓ | ✓ |
| `vehicle_access` | 車輛進出 | `devices` | ✓ | ✓ |
| `multimedia` | 多媒體資訊牆席次 | `devices` | ✓ | |
| `intercom` | 對講系統 | `devices` | ✓ | |
| `security` | 保全系統 | `pool` | ✓ | |

### 2.2 新增主授權基本數量（`PROFILE_BASE_QUOTAS`）

由目錄 API（`GET /api/crm/licenses/catalog` 的 `profiles[].defaults`）對外提供，管理後台與 CRM 新增主授權時依此預填；**切換方案時替換為新方案的預填值**（含 DI／DO 點數）；**追加副授權不預填**。

| 方案 | 預填設備（台） | DI 點數 | DO 點數 |
|---|---|---|---|
| YSOP（`central`） | 門禁管理 2、車輛進出 2、影像監控 2、電梯管理 2、對講系統 1、火災預警 1、多媒體資訊牆席次 1 | 16 | 2 |
| YSOS（`construction`） | 門禁管理 2、時段簽到 2、車輛進出 2、影像監控 2 | 2 | 0 |

---

## 3. 配額規則（設備台數 ＋ DI／DO 雙點數池）

| 類別 | Wire 格式 | 規則 |
|---|---|---|
| 設備台數（`unit === "devices"`） | `quotas[key].maxDevices` | 非負安全整數（`0` 或正整數）；省略／`null`＝不限。key 必在本次 `features[]` 內。 |
| DI 點數池（保留鍵 `di_points`） | `quotas.di_points.maxPoints` | 數位輸入 DI、唯讀 AI、環境／能源參數、電梯樓層偵測 DI。不可放進 `features[]`。 |
| DO 點數池（保留鍵 `do_points`） | `quotas.do_points.maxPoints` | 數位輸出 DO、可寫類比輸出 AO（空調設定溫度、風速）。不可放進 `features[]`。 |

- **舊鍵 `points_pool` 已停用**：API 收到即回 `400`。既有資料庫舊授權請用 `npm run migrate-license-quotas`（`server/scripts/mongoDB/migrate-points-pool-to-di-do.js`）盤點與遷移。
- **空白與 `0`**：空白／`null` 省略該鍵（不限）；`0` 保留送出（該池不允許任何點）。
- **主 LK 填點數**：自動將該方案所有 `pool` 類功能補入 `features[]`。
- **副 LK 純加點**：允許 `features: []` 搭配 `di_points`／`do_points`，持久化時保留 `features: []`，由 BA 逐池加總。

---

## 4. 公開啟用 API（供 BA 呼叫）

路由：`server/routes/license.js`，控制器：`server/controllers/common/licenseController.js`。

| 端點 | 用途 | Request Body |
|---|---|---|
| `POST /api/license/activate` | 線上啟用（主／副 LK） | `{ licenseKey, deviceFingerprint }` |
| `POST /api/license/offline-activate` | 離線啟用（主／副 LK，回傳簽章回應檔） | `{ licenseKey, deviceFingerprint }` |

核心行為：

1. **原子啟用**：以 `License.updateOne({ _id, status: "available" }, { $set: { status: "active", deviceFingerprint, activationMethod } })` 條件更新，避免併發覆蓋指紋；若已被另一設備搶先啟用，回 `403 LICENSE_ALREADY_USED`（同指紋併發視為重送成功）。
2. **同指紋冪等重送**：已 `active` 且 `deviceFingerprint` 相同時，直接回傳完整成功回應（不重複寫入），確保 BA 拒收後現場重試可恢復。
3. **副 LK 回應必帶 `parentLicenseKey`**（不帶 `serialNumber`）；主 LK 帶 `serialNumber`（線上不帶 `parentLicenseKey`，離線簽章 payload 中 `parentLicenseKey: null`）。
4. **離線簽章**：HMAC-SHA256（`server/utils/licenseSign.js`，頂層 key 排序）；先簽章成功才原子寫入 `active`。
5. **統一錯誤格式**：由 `licenseApiErrorHandler` 輸出 `{ success: false, message, statusCode, code }`。

---

## 5. 內部管理與 CRM 入口

| 入口 | 路徑前綴 | 認證方式 |
|---|---|---|
| YenShow 管理後台 | `/api/users/licenses*` | 後台帳號登入（staff／admin） |
| CRM 系統串接 | `/api/crm/licenses*` | Bearer Token ＋ IP 白名單 ＋ `X-Crm-Actor-*` ＋ `Idempotency-Key` |

PDF 證書（`server/utils/baSystemLicensePdf.js`）與 Email 通知（`server/services/emailService.js`）皆依最新 DI／DO 雙點數池格式輸出。
