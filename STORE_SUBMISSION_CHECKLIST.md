# StreamLens v1.0.0 — Ready-to-Submit Browser Store Checklist

> **Extension:** `StreamLens — HLS & M3U8 Inspector` (`v1.0.0`, Manifest V3, MIT Open Source)
> **Positioning:** Strictly **read-only technical stream manifest inspector** for HLS (`.m3u8`), M3U (`.m3u`), and MPEG-DASH (`.mpd`). Zero video downloading, zero segment saving/muxing, zero DRM bypass, zero analytics/telemetry, zero user data collection.
> **Canonical Listing Copy:** See [`STORE_LISTING.md`](./STORE_LISTING.md) for copy-paste Short Summary (`130` chars) and Full Store Description.

---

## 0. Pre-Flight Build & Package Integrity (Run Once Before Upload)

```bash
npm test
npm run build
unzip -tq dist/streamlens-firefox.zip && unzip -tq dist/streamlens-chrome-edge.zip
```

| Artifact | Target Store(s) | Key Manifest Specifics | Verified SHA-256 (v1.0.0) |
| --- | --- | --- | --- |
| `dist/streamlens-firefox.zip` | **Firefox Add-ons (AMO)** | `background.scripts` (ESM), `gecko.id = "streamlens@nativetv.app"`, `strict_min_version = "121.0"`, `data_collection_permissions.required = ["none"]` | `c22a6c1d8b7bde810e29f8db8f473106347a33ad9f81bc9b7af37db1e476e5a8` |
| `dist/streamlens-chrome-edge.zip` | **Microsoft Edge Add-ons** & **Chrome Web Store** | `background.service_worker` (ESM), no `browser_specific_settings` key (zero Chromium manifest warnings) | `a15a9ce3a23cda9bd77092a0f2bc838730d2d9e654476ef58a68a9f98444b2cf` |

### Required Shared URLs & Contact Metadata
- **Privacy Policy URL:** `https://nativetv.app/privacy/`
- **Homepage URL:** `https://nativetv.app/tools/hls-stream-tester/`
- **Source Repository / Support URL:** `https://github.com/hunchobtw/streamlens-extension`
- **Issue Tracker / Support Email:** `https://github.com/hunchobtw/streamlens-extension/issues` · `support@nativetv.app`
- **Category:** Developer Tools
- **Pricing:** Free (MIT License)

---

## 1. Permission Justifications & Reviewer Verification Script (All 3 Stores)

### Single-Purpose Statement (Chrome Web Store / Edge / AMO)
> Passively detects HLS (`.m3u8`), M3U (`.m3u`), and MPEG-DASH (`.mpd`) manifest requests in the active browser tab and displays read-only technical diagnostics (ABR bitrate ladder, codecs, dynamic range, FPS, CORS headers, and local QR handoff).

### Exact Permission Justifications (Copy-Paste Ready)

| Permission | Justification to Paste in Store Review Form |
| --- | --- |
| `webRequest` | Used strictly in passive, non-blocking mode (`webRequest.onHeadersReceived`) to detect HTTP responses whose URL or `Content-Type` matches HLS (`.m3u8`), M3U (`.m3u`), or MPEG-DASH (`.mpd`) manifests and read their status code and `Access-Control-Allow-Origin` CORS header for the active tab. Never blocks, modifies, or redirects traffic. |
| `activeTab` | Used when the user opens the toolbar popup to query the active tab ID (`tabs.query({ active: true, currentWindow: true })`) so only manifests observed in that specific tab are shown. |
| `storage` | Used exclusively with `chrome.storage.session` / `browser.storage.session` to keep the temporary per-tab manifest list alive across Manifest V3 service-worker restarts. Entries are cleared immediately when a tab navigates or closes. Zero persistent user tracking or cross-session profiling. |
| `host_permissions` (`http://*/*`, `https://*/*`) | Required by `webRequest.onHeadersReceived` to observe manifest responses across arbitrary developer staging servers, CDNs, and local homelab hosts, and to fetch the raw manifest text on explicit user click (**Inspect Manifest**) even when the origin omits browser CORS headers. |

### Data Collection & Privacy Disclosure (All Stores)
- **Personal / Sensitive User Data Collected:** **None** (check *"Does not collect or use user data"* on CWS, *"No data collected"* on Edge, and `data_collection_permissions.required: ["none"]` already baked into Firefox ZIP).
- **Remote Code Execution:** **No** — 100% self-contained vanilla JavaScript inside the extension package (`popup.js`, `background.js`, `src/hls-parser.mjs`, `src/qrcode.mjs`). Zero remote scripts, zero `eval()`, zero external QR or analytics APIs.

### 30-Second Reviewer Test Instructions (Paste in "Notes to Reviewer")
1. Install the extension and open any page hosting an open public HLS test stream, such as Apple's official fMP4 test stream (`https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8`) or `https://nativetv.app/tools/hls-stream-tester/` and click **Apple BipBop fMP4**.
2. Notice the toolbar badge increments when the `.m3u8` manifest loads.
3. Click the **StreamLens** toolbar icon → click **Inspect Manifest** to view parsed ABR variants, codecs (`avc1`/`hev1`/`mp4a`), frame rates, CORS header status, and raw manifest text.
4. Click **QR Handoff** to confirm the QR code renders 100% offline in SVG (zero network calls) and **Open in Web HLS Inspector** opens `https://nativetv.app/tools/hls-stream-tester/?url=...`.
5. Confirm there is no download/save/record button and no DRM circumvention anywhere in the extension.

---

## 2. Visual Assets & Screenshot Requirements

Capture clean dark-mode screenshots using the official Apple BipBop fMP4 / Mux Big Buck Bunny public test streams (zero copyrighted third-party video frames):

| Asset | Dimensions | Format | Required By | Recommended Scene |
| --- | --- | --- | --- | --- |
| **Extension Icon** | `128×128` px (`icons/icon-128.png`) | PNG (alpha) | AMO, Edge, CWS | Already generated in `icons/icon-128.png` |
| **Screenshot 1 (Hero)** | `1280×800` px | PNG / JPEG (no alpha for CWS) | AMO, Edge, CWS | Popup open on `nativetv.app/tools/hls-stream-tester/` showing detected `.m3u8` badge + active stream list |
| **Screenshot 2 (Inspector)** | `1280×800` px | PNG / JPEG | AMO, Edge, CWS | Manifest Inspector drawer expanded with 4K/HDR ABR bitrate ladder, codec badges, FPS & CORS status |
| **Screenshot 3 (QR Handoff)** | `1280×800` px | PNG / JPEG | AMO, Edge, CWS | Local SVG QR Handoff panel (`/open` Apple TV / iOS / Mac handoff) + 1-click Web HLS Inspector button |
| **Small Promo Tile** | `440×280` px | PNG (24-bit, no alpha) | Edge, CWS | Dark OLED card (`#050711`) with StreamLens icon + *"HLS, M3U8 & DASH Technical Inspector"* |
| **Edge Store Logo** | `300×300` px | PNG | Edge Add-ons | High-res StreamLens icon on dark rounded tile |

---

## 3. Store-by-Store Submission Steps

### A. Firefox Add-ons (AMO) — **$0 (Free · Fastest Approval)**
- **Portal:** `https://addons.mozilla.org/developers/addon/submit/distribution`
- [ ] Select **On this site** (public AMO listing).
- [ ] Upload **`dist/streamlens-firefox.zip`**.
- [ ] Source code question (*"Do you need to submit source code?"*): select **No** — all JS/ESM files are unminified, unbundled, human-readable vanilla JS directly inside the ZIP (link `https://github.com/hunchobtw/streamlens-extension` in notes for transparency).
- [ ] Paste Short Summary & Full Description from `STORE_LISTING.md`.
- [ ] Category: **Web Development** (or **Other / Developer Tools**).
- [ ] License: **MIT License**.
- [ ] Privacy Policy URL: `https://nativetv.app/privacy/`.
- [ ] Homepage: `https://nativetv.app/tools/hls-stream-tester/` · Support Site: `https://github.com/hunchobtw/streamlens-extension`.
- [ ] Upload `icons/icon-128.png` + 3 screenshots (`1280×800`).
- [ ] Paste Reviewer Test Instructions & Permission Justifications from Section 1.
- [ ] Submit for review (typical turnaround: 1–3 business days).

### B. Microsoft Edge Add-ons — **$0 (Free)**
- **Portal:** `https://partner.microsoft.com/dashboard/microsoftedge/overview`
- [ ] Sign in to Microsoft Partner Center (free Edge developer registration, $0).
- [ ] Click **Create new extension** → upload **`dist/streamlens-chrome-edge.zip`**.
- [ ] **Properties:** Category = **Developer Tools**, Privacy Policy URL = `https://nativetv.app/privacy/`, Website URL = `https://nativetv.app/tools/hls-stream-tester/`.
- [ ] **Store listings (English):** Paste Short Summary & Full Description from `STORE_LISTING.md`; upload `300×300` logo, `440×280` small promo tile, and 3 screenshots (`1280×800`).
- [ ] **Notes for certification:** Paste the 30-second test steps + exact justification for `webRequest`, `activeTab`, `storage`, and `host_permissions` (`http://*/*`, `https://*/*`).
- [ ] Submit for certification (typical turnaround: 3–7 business days).

### C. Chrome Web Store — **$5 One-Time Registration**
- **Portal:** `https://chrome.google.com/webstore/devconsole`
- [ ] Pay one-time $5 developer account fee (if not already registered) and verify developer contact email (`support@nativetv.app`).
- [ ] Click **New Item** → upload **`dist/streamlens-chrome-edge.zip`**.
- [ ] **Store Listing:** Paste Short Summary (`≤ 132` chars) & Full Description from `STORE_LISTING.md`, Category = **Developer Tools**, Language = **English**, upload `128×128` icon + 3 screenshots (`1280×800`, 24-bit PNG without alpha) + `440×280` small promo tile.
- [ ] **Privacy Practices:**
  - Single purpose description: paste from Section 1.
  - Permission justifications (`webRequest`, `activeTab`, `storage`, `host_permissions`): paste from Section 1.
  - Remote code: select **No, I am not using remote code**.
  - Data usage: leave **all** user-data collection boxes **unchecked** and confirm the 3 Limited Use certifications.
  - Privacy Policy URL: `https://nativetv.app/privacy/`.
- [ ] **Test Instructions:** Paste the 30-second public BipBop stream verification steps from Section 1.
- [ ] Submit for review (typical turnaround: 2–5 business days).

---

## 4. Post-Approval Growth & Cross-Linking Actions
- [ ] Add live AMO, Edge Add-ons, and Chrome Web Store install badges to [`README.md`](./README.md).
- [ ] Add direct store badges inside the StreamLens OSS card on `https://nativetv.app/tools/hls-stream-tester/` (6 languages).
- [ ] Tag release `v1.0.0` on `https://github.com/hunchobtw/streamlens-extension/releases` attaching both verified ZIP archives.
