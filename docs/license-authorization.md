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
| **副授權（副 LK）** | `parentLicenseKey` 或 `parentLicenseId` 有值 | 僅 `licenseKey`（無 SN） | 掛在主授權下，追加功能開關、硬體台數、資訊牆席次、DI／DO 點數 |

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
| `construction` | YSOS 工地管理平台 | 6 鍵 | `people_counting`、`environment`、`surveillance`、`vehicle_access`、`roll_call`、`fire_warning` |

### 2.1 功能鍵清單（全集 19 鍵）

Feature 只當開關。台數改依硬體種類（§3）；唯一仍帶席次的 Feature 是 `multimedia`。

| key | 中文名稱 | unit | YSOP | YSOS |
|---|---|:---:|:---:|:---:|
| `people_counting` | 門禁管理 | `switch` | ✓ | ✓ |
| `roll_call` | 時段簽到 | `switch` | | ✓ |
| `elevator` | 電梯管理 | `switch`（樓層偵測 DI 計入 DI 池） | ✓ | |
| `lighting` | 照明系統 | `pool` | ✓ | |
| `hvac` | 空調系統 | `pool` | ✓ | |
| `air_circulation` | 空氣循環 | `pool` | ✓ | |
| `drainage` | 排水系統 | `pool` | ✓ | |
| `power` | 電力系統 | `pool` | ✓ | |
| `energy` | 能源管理系統 | `pool` | ✓ | |
| `fire` | 消防系統 | `pool` | ✓ | |
| `fire_warning` | 火災預警 | `switch` | ✓ | ✓ |
| `emergency_rescue` | 緊急求救 | `pool` | ✓ | |
| `smoke_alarm` | 煙霧警報 | `pool` | ✓ | |
| `environment` | 環境品質 | `pool` | ✓ | ✓ |
| `surveillance` | 影像監控 | `switch` | ✓ | ✓ |
| `vehicle_access` | 車輛進出 | `switch` | ✓ | ✓ |
| `multimedia` | 多媒體資訊牆席次 | `devices` | ✓ | |
| `intercom` | 對講系統 | `switch` | ✓ | |
| `security` | 保全系統 | `pool` | ✓ | |

### 2.2 硬體台數鍵

硬體鍵是 `quotas` 保留鍵，不可放進 `features[]`。

| quota 鍵 | 顯示名 | YSOP | YSOS |
|---|---|:---:|:---:|
| `access_controllers` | 門禁機 | ✓ | ✓ |
| `people_counting_cameras` | 人流攝影機 | ✓ | ✓ |
| `lpr_cameras` | 車牌攝影機 | ✓ | ✓ |
| `surveillance_cameras` | 監控攝影機 | ✓ | ✓ |
| `fire_detection_cameras` | 火災檢測攝影機 | ✓ | ✓ |
| `intercom_units` | 對講機 | ✓ | |
| `elevator_controllers` | 梯控主機 | ✓ | |

### 2.3 新增主授權基本數量（`PROFILE_BASE_FEATURES`／`PROFILE_BASE_QUOTAS`）

由目錄 API（`GET /api/crm/licenses/catalog` 的 `profiles[].defaults`）對外提供，管理後台與 CRM 新增主授權時依此預填；**切換方案時替換為新方案的預填值**（含硬體台數與 DI／DO 點數）；**追加副授權不預填**。

| 方案 | 預勾功能 | 預填硬體台數 | 資訊牆席次 | DI 點數 | DO 點數 |
|---|---|---|---|---|---|
| YSOP（`central`） | 門禁管理、車輛進出、影像監控、電梯管理、對講系統、火災預警、多媒體資訊牆 | 門禁機 2、人流攝影機 2、車牌攝影機 2、監控攝影機 2、火災檢測攝影機 1、對講機 1、梯控主機 2 | 1 | 16 | 2 |
| YSOS（`construction`） | 門禁管理、時段簽到、車輛進出、影像監控、火災預警 | 門禁機 2、人流攝影機 2、車牌攝影機 2、監控攝影機 2、火災檢測攝影機 2 | — | 2 | 0 |

---

## 3. 配額規則（硬體台數 ＋ 資訊牆席次 ＋ DI／DO 雙點數池）

| 類別 | Wire 格式 | 規則 |
|---|---|---|
| 硬體台數 | `quotas.{硬體鍵}.maxDevices` | 非負安全整數（`0` 或正整數）；省略／`null`＝不限。**不必**出現在 `features[]`。 |
| 資訊牆席次 | `quotas.multimedia.maxDevices` | 同上；key 必在本次 `features[]` 內。 |
| DI 點數池（保留鍵 `di_points`） | `quotas.di_points.maxPoints` | 數位輸入 DI、唯讀 AI、環境／能源參數、電梯樓層偵測 DI。不可放進 `features[]`。 |
| DO 點數池（保留鍵 `do_points`） | `quotas.do_points.maxPoints` | 數位輸出 DO、可寫類比輸出 AO（空調設定溫度、風速）。不可放進 `features[]`。 |

- **舊 Feature 台數鍵已停用**（`people_counting.maxDevices`、`surveillance.maxDevices` 等，`multimedia` 除外）：API 收到即回 `400`。
- **舊鍵 `points_pool` 已停用**：API 收到即回 `400`。
- **空白與 `0`**：空白／`null` 省略該鍵（不限）；`0` 保留送出（該項不允許任何台／點／席）。
- **主 LK 填點數**：自動將該方案所有 `pool` 類功能補入 `features[]`。
- **主 LK 最低條件**：至少一個 Feature，或填了 DI／DO 任一值。硬體台數不能單獨構成主授權。
- **副 LK**：允許 `features: []` 只追加硬體台數、只追加點數，或兩者；BA 端逐鍵加總。
- 既有含舊 Feature 台數鍵的 LK：`npm run migrate-license-hardware-quotas` 盤點後依人工對照檔寫回同一張 LK（不自動換算）。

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

啟用回應的 `quotas` 範例：

```json
{
  "features": ["people_counting", "roll_call", "elevator", "lighting"],
  "quotas": {
    "access_controllers": { "maxDevices": 10 },
    "people_counting_cameras": { "maxDevices": 4 },
    "elevator_controllers": { "maxDevices": 2 },
    "di_points": { "maxPoints": 400 },
    "do_points": { "maxPoints": 120 }
  }
}
```

---

## 5. 內部管理與 CRM 入口

| 入口 | 路徑前綴 | 認證方式 |
|---|---|---|
| YenShow 管理後台 | `/api/users/licenses*` | 後台帳號登入（staff／admin） |
| CRM 系統串接 | `/api/crm/licenses*` | Bearer Token ＋ IP 白名單 ＋ `X-Crm-Actor-*` ＋ `Idempotency-Key` |

PDF 證書（`server/utils/baSystemLicensePdf.js`）與 Email 通知（`server/services/emailService.js`）依功能開關、硬體台數、資訊牆席次與 DI／DO 點數池輸出。

報價／合約改為逐項列硬體台數；範本不在本 repo。
