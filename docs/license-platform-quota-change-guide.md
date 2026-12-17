# 授權中心（後台）— Quota 改版對接說明（BA System）

> 版本：v3（共用點數池／離線指紋／主副 LK 順序）\
> 對接對象：授權中心 / 授權平台後台 API  
> 目的：BA 後端改版後，平台簽發內容須對應調整，否則點數額度不會生效。

---

## 1. 核心原則

- **`features[]`**：僅使用正式鍵（central **18 鍵**；含 `intercom`／`security`，**不要** `access_security`）。
- **設備台數配額為選填**。新建主、副 LK 只要含點數模組或電梯，即須設定共用點數。
- **所有「點」共用一個點數池**：`quotas.points_pool.maxPoints`（保留鍵，不是 feature key）。
- **點數功能由方案決定**：新授權填入共用點數後，平台會將該方案允許的點數功能補進 `features[]`。DI／DO、環境等點位由 BA 合計使用量，設備台數維持各模組配額。
- **部署樣貌過濾**：BA 端會依 `LICENSE_DEPLOYMENT_PROFILE` 過濾 feature keys；平台若回多餘 keys，會被忽略。
- **對外匯案**：禁止把單位一律叫「額度」；台數模組標「台數」，點數標「共用點數」。

### 1.1 變更摘要

| # | 變更 | 平台做法 | 不做的後果 |
| --- | --- | --- | --- |
| 1 | 共用點數池 | `quotas` 簽 `points_pool.maxPoints` | 池視為不限，點數完全不受限 |
| 2 | 離線匯入比對設備指紋 | 離線回應檔帶正確 `deviceFingerprint`（見 §4） | 匯入被擋（`403`／`400`） |
| 3 | 副 LK 須先有主 LK | 客服說明（見 §5） | 無主 LK 時副 LK 啟用被擋（`409`） |
| 4 | 舊版升級後須重新啟用 | 逐筆人工處理（見 §6） | 客戶升級後授權為空 |

---

## 2. quotas 格式

```json
{
  "features": ["lighting", "hvac", "environment", "energy", "elevator", "surveillance"],
  "quotas": {
    "points_pool": { "maxPoints": 390 },
    "elevator": { "maxDevices": 2 },
    "surveillance": { "maxDevices": 20 }
  }
}
```

規則：

- `points_pool` 為**保留鍵**，不放進 `features[]`；只有 `maxPoints`（非負整數）有效。
- 池成員：`lighting`、`hvac`、`air_circulation`、`drainage`、`power`、`fire`、`emergency_rescue`、`smoke_alarm`、`security`、`environment`、`energy`，以及電梯樓層偵測 DI 點（歸 `elevator`，但**點**走池）。
- 新格式只在池上簽點數。電梯台數仍用 `elevator.maxDevices`。舊格式輸入依 §3 的規則換算。
- 台數模組（`people_counting`、`roll_call`、`vehicle_access`、`surveillance`、`intercom`、`multimedia`）繼續用 `maxDevices`。
- 新增主、副 LK 時，可只填 `points_pool.maxPoints`，由平台依方案產生點數功能清單。選擇電梯仍須填共用點數，電梯台數獨立選填。`maxPoints: 0` 表示主 LK 允許 0 點，或副 LK 追加 0 點。既有授權維持原功能清單與配額。
- 主＋副 LK 的 `points_pool.maxPoints` 由 BA 加總；副 LK 只簽「追加量」。
- 副 LK 若帶台數 `quotas`，BA 端採逐 key 加總（不支援降配）。

---

## 3. 平台輸入與換算

- 後台建立／追加授權、CRM `POST /api/crm/licenses`（及 `extend`）：
  - 新格式（`points_pool`）：嚴格驗證後存檔。
  - 舊格式（池成員 `maxDevices`、電梯 `maxPoints`）：自動換算出有限點數後存檔。若舊資料無法算出上限，建立或追加時需明確提供 `points_pool.maxPoints`。
- 換算規則：
  ```
  points_pool.maxPoints = Σ（已選池成員各自的舊 maxDevices）＋ elevator 舊 maxPoints（若有）
  ```
  遷移既有合約時，任一已選池成員原為不限（未簽），換算後維持省略 `points_pool`。
- **審核（review）不換算**：舊格式的待審核合約維持原樣，直到該客戶 BA 升級日用腳本換算（見 §6）。舊版 BA 不認識 `points_pool`。
- 後台 UI：主 LK 填「共用點數上限」，副 LK 填「追加共用點數」，欄位下方列出該方案的適用系統。純設備授權可留空，設備台數在各模組旁設定。

體驗測試流程時，在 `client/.env` 設定 `VITE_LICENSE_TEST_MODE=true`，重啟 Vite 後重新整理授權管理頁。開發版前端會送出測試標記，後端在 `NODE_ENV=development` 或 `NODE_ENV=test` 時將新增與追加授權的報價單改為選填，並略過授權通知。正式環境維持必填附件及原有的通知設定。

---

## 4. 離線授權（驗簽）與設備指紋

- 申請檔格式不變：Base64(`JSON.stringify([licenseKey, deviceFingerprint])`)。
- `quotas`、`deviceFingerprint` 必須納入簽章內容（payload 不含 `signature`，key 字母排序後 `JSON.stringify`，HMAC-SHA256 hex 小寫，金鑰 `LICENSE_SIGN_SECRET`）。
- BA 匯入時比對 `deviceFingerprint`：

| 匯入類型 | 回應檔 `deviceFingerprint` | 不符 |
| --- | --- | --- |
| 主 LK（`isExtension=false`） | 申請檔內（BA 本機）指紋，原樣寫回 | `403 OFFLINE_LICENSE_DEVICE_MISMATCH` |
| 副 LK（`isExtension=true`） | 平台記錄的主 LK 指紋 | 同上 |
| 缺 `deviceFingerprint` | — | `400 INVALID_LICENSE_PAYLOAD` |

- 主 LK 回應帶 `serialNumber`；副 LK 回應 `isExtension: true` 且必帶 `licenseKey`。
- 線上 `/activate`：BA 傳 `{ licenseKey, deviceFingerprint }`；副 LK 回應的 `deviceFingerprint` 為主 LK 指紋。
- 換機：平台先對舊指紋解綁，客戶在新機重新產生申請檔，平台重新簽發；BA 不接受沿用舊機回應檔。

---

## 5. 主／副 LK 順序（客服／操作說明）

- BA 強制：**尚無主 LK 時，副 LK（線上或離線）一律被拒**（`409 LICENSE_MAIN_REQUIRED`）。
- 請客戶先啟用主 LK，再依序追加副 LK。
- 主 LK 重新啟用會**整份取代**本地帳本（副 LK 清空），需再逐張追加副 LK。平台端對主 LK「解除綁定」時，其下副 LK 一併重置為可啟用。

---

## 6. 既有客戶升級（逐筆人工處理）

BA 新版**不再讀取**舊版授權設定，升級後授權為空，客戶須重新啟用。每位客戶在其 BA 升級當天人工處理：

1. 客戶 BA 升級**之後**，才改該客戶合約為新格式；尚未升級的客戶不要改。
2. 以腳本先 dry-run，把換算結果與商務確認：
   ```
   node scripts/mongoDB/convert-quotas-to-points-pool.js --license-key <主LK>
   ```
   腳本會逐張列出主 LK 與其下所有副 LK 的「換算前 → 換算後」與計算式；已是新格式者略過。
3. 商務確認後加 `--apply` 寫入：
   ```
   node scripts/mongoDB/convert-quotas-to-points-pool.js --license-key <主LK> --apply
   ```
   寫入需要支援交易的 MongoDB replica set 或 sharded cluster。腳本先驗證整組主、副 LK，再以同一筆交易寫入。執行成功後重跑預覽，應顯示將更新 0 張。
   注意：電梯舊 `maxPoints` 未簽時，依規則字面「若有才加」處理，不視為「不限」；任一已選池成員未簽則 `points_pool` 不簽（不限），腳本會標註，務必確認。
4. 在後台對該客戶的主 LK 執行「解除綁定」（副 LK 一併重置）。
5. 在客戶 BA 授權頁依序輸入：先主 LK，再逐張副 LK（離線客戶：重新產生申請檔、平台重簽回應檔後匯入）。
6. 到 BA 授權頁核對 features、各模組台數上限、共用點數池上限與合約一致。

尚未啟用（狀態「可啟用」）的 LK 不需解綁，換算後直接簽發即可。

不做：新舊格式雙寫、全量批次遷移。BA 端沒有過渡相容：沒簽 `points_pool`＝點數不限，因此新格式務必在重新啟用前寫好。

---

## 7. 驗收清單

- [ ] 新合約簽發結果含 `quotas.points_pool.maxPoints`，不含池成員的 `maxDevices`／`maxPoints`，電梯無 `maxPoints`。
- [ ] 只填共用點數時，YSOP／YSOS 的 `features[]` 含各自允許的點數功能。BA 使用同一點數池檢查跨功能的合計使用量。
- [ ] 副 LK 的 `points_pool.maxPoints` 為追加量；主＋副在 BA 授權頁顯示的池上限為加總。
- [ ] 主 LK 僅含設備時，啟用含 `100` 點的副 LK 後，BA 開放該方案的點數功能，套用 `100` 點總上限，並保留主 LK 的設備台數。各系統合計用滿 `100` 點時，BA 拒絕第 `101` 點。
- [ ] 離線主 LK 回應檔 `deviceFingerprint` ＝ 申請檔指紋；匯入成功。
- [ ] 離線副 LK 回應檔 `deviceFingerprint` ＝ 主 LK 指紋；匯入成功。
- [ ] 改一個字元的指紋後重簽，BA 匯入回 `403 OFFLINE_LICENSE_DEVICE_MISMATCH`。
- [ ] 無主 LK 時啟用副 LK，BA 回 `409 LICENSE_MAIN_REQUIRED`。
- [ ] 舊合約換算結果已與商務確認，並在該客戶 BA 升級後才改成新格式。
