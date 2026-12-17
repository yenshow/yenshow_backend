# BA 系統授權（License / Feature Gate / Quota）— 契約文件

> 最後更新：2026-11-12  
> 本檔為 **授權平台側契約摘要 SSOT**（對齊 BA `FEATURE_KEYS_CENTRAL` 18 鍵與台／點口徑）。  
> BA 後端實作細節仍以 ba-system 契約為準；**本平台不得改 ba-system 程式**。

---

## 1. 系統概覽

本平台為 **BA（Building Automation）** 提供 **買斷制、以功能模組（Feature）為粒度** 的授權。

### 1.1 主 LK / 副 LK

- **主 License Key（主 LK）**：首次審核產生，代表一份合約，綁定初始功能與設備。
- **副 License Key（副 LK）**：追加模組時先 `pending`，審核通過後才有 `licenseKey`；隸屬某一主 LK，一主可有多副。

### 1.2 設計原則（摘要）

- 使用者流程（線上／離線）以 **License Key** 為操作鍵；**Serial Number** 僅供後台／稽核。
- **deviceFingerprint** 為設備識別，線上與離線皆需記錄；平台啟用副 LK 時以 **DB 中主 LK 的指紋**為準。
- BA 前端不直連平台；由 BA 後端代理呼叫平台並落地本地狀態。

---

## 2. Feature keys（模組授權）

### 2.1 `LICENSE_DEPLOYMENT_PROFILE`／白名單

| 值 | 說明 |
| ---- | ---- |
| `central`（預設） | **18 鍵**（與 BA `FEATURE_KEYS_CENTRAL` 完全一致）：`people_counting`、`roll_call`、`elevator`、`lighting`、`hvac`、`air_circulation`、`drainage`、`power`、`energy`、`fire`、`emergency_rescue`、`smoke_alarm`、`environment`、`surveillance`、`vehicle_access`、`multimedia`、`intercom`、`security` |
| `construction` | 5 keys：`people_counting`、`environment`、`surveillance`、`vehicle_access`、`roll_call` |

顯示名（平台 UI）：

| key | 顯示名 |
| --- | --- |
| `people_counting` | 門禁管理 |
| `roll_call` | 時段簽到 |
| `intercom` | 對講系統 |
| `security` | 保全系統 |
| （其餘） | 見後台 catalog／`FEATURE_LABELS` |

#### 舊鍵相容

- 舊 `access_security`：**讀取可接受**；**寫出／對 BA 回傳／審核通過落盤一律轉 `intercom`**。
- 新發 LK／審核通過：**禁止再寫入 `access_security`**。
- `intercom` 與 `security` **分開**，不可合併。
- 舊 `visitor` 已自 central 白名單移除；對 BA 回傳時略過。

### 2.2 Feature Gate（後端為準）

- BA 後端 `requireFeature(featureKey)` 未授權回 `403 FEATURE_NOT_LICENSED`。
- 前端可用授權狀態的 `features[]` 做 UI 鎖頭，但 **是否放行以後端為準**。

### 2.3 `LICENSE_OPEN_ALL_FEATURES`

- 開發／測試用；正式環境請關閉（同時略過 Feature Gate 與 Quota 檢查）。

---

## 3. Quota（授權配額：台數／點數）與 Usage

### 3.1 顯示口徑（對客戶／業務／審核 UI）

- **禁止**把所有模組單位都叫「額度」。
- **台數模組** → 標「台數」，數字後綴「台」。
- **點數模組** → 不再有個別上限，標「共用點數池」，數字後綴「點」。
- **elevator** → 台數用「N 台」；樓層偵測 DI 點計入共用點數池。
- 技術／API／DB 仍可用 `quotas`、`maxDevices`、`maxPoints` 等欄位名；UI label 用「台數上限／共用點數」。

#### 單位對照

**台數（devices）**  
`people_counting`、`roll_call`、`vehicle_access`、`surveillance`、`multimedia`、`intercom`、`elevator`（梯控主機台數）

**共用點數池（pool）** — 全部計入 `quotas.points_pool.maxPoints`\
`lighting`、`hvac`、`air_circulation`、`drainage`、`power`、`energy`、`fire`、`emergency_rescue`、`smoke_alarm`、`environment`、`security`，及 `elevator` 的樓層偵測 DI 點\
（保全 DI 點綁在 `security`；門禁／讀卡機台數歸 `people_counting`，不要另計 security 台）

### 3.2 平台回傳契約（quotas）

```json
{
  "features": ["people_counting", "intercom", "security", "lighting", "elevator"],
  "quotas": {
    "points_pool": { "maxPoints": 390 },
    "people_counting": { "maxDevices": 50 },
    "intercom": { "maxDevices": 20 },
    "elevator": { "maxDevices": 2 }
  }
}
```

規則：

- `quotas` key 必須是正式 feature key（不得再出現 `access_security`），唯一例外是保留鍵 `points_pool`（不放進 `features[]`）。
- 新增主、副 LK 時，可只填 `points_pool.maxPoints`（非負整數），由平台依方案開放其點數功能。選擇電梯須填共用點數。主 LK 填 `0` 表示允許 0 點，副 LK 填 `0` 表示追加 0 點。既有授權維持原功能範圍；未簽點數池仍依舊契約解讀為不限。
- 池成員**不要再簽** `maxDevices`／`maxPoints`（BA 會忽略）；電梯**不要再簽** `maxPoints`，台數仍用 `elevator.maxDevices`。
- 台數模組：`maxDevices` 為非負整數；缺 key／`null` → 視為不限。
- 點的計算：每個 Modbus 位址（設備＋暫存器類型＋位址）算 1 點；感測器每個 enabled 讀值算 1 點；同一點位只能綁在一處。
- 副 LK 的 `points_pool.maxPoints` 是「追加量」（例：主 300＋副追加 90＝有效 390）。

### 3.3 本地落地與副 LK 合併（BA）

- **主 LK**：覆寫 quotas；主 LK 重新啟用會整份取代本地帳本（副 LK 清空，需再逐張追加）。
- **副 LK**：台數逐 key **加總**（additive）；`points_pool.maxPoints` 亦加總。無主 LK 時副 LK 啟用被拒（`409 LICENSE_MAIN_REQUIRED`）。

### 3.4 Usage 顯示

- BA usage：台數模組顯示「N 台」；共用點數池顯示「N／上限 點」。
- Wire：`usedDevices`／`usedPoints`（欄位名不變）。

---

## 4. 平台 API（摘要）

| 方法 | 路徑 | 用途 |
| ---- | ---- | ---- |
| POST | `/api/license/activate` | 線上啟用（主/副 LK）；`result.features`／`result.quotas` 已 normalize |
| POST | `/api/license/offline-activate` | 離線啟用（回簽名 JSON）；簽章內容含 normalize 後的 features／quotas |

離線簽名：HMAC-SHA256，金鑰 `LICENSE_SIGN_SECRET`，BA 後端驗簽。

離線回應檔的 `deviceFingerprint`（納入簽章，BA 匯入時比對）：

| 類型 | `deviceFingerprint` |
| ---- | ---- |
| 主 LK | 申請檔內（BA 本機）指紋，原樣寫回 |
| 副 LK（`isExtension=true`，必帶 `licenseKey`） | 平台記錄的主 LK 指紋（與線上 `/activate` 副 LK 回應同義） |

換機：先對舊指紋解綁，客戶在新機重新產生申請檔，平台重新簽發；BA 不接受沿用舊機回應檔。

---

## 5. 遷移

平台腳本：`server/scripts/mongoDB/migrate-access-security-to-intercom.js`  
將 DB 中 `features`／`quotas` 的 `access_security` 轉為 `intercom`。

共用點數池換算：`server/scripts/mongoDB/convert-quotas-to-points-pool.js`\
逐客戶、逐筆人工處理（不批次、不雙寫）。詳見 [license-platform-quota-change-guide.md](./license-platform-quota-change-guide.md) §6。
