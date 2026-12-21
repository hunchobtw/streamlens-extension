# StreamLens — Store Listing & Compliance Kit (Firefox AMO, Edge Add-ons, Chrome Web Store & Safari)

> **Compliance Notice:** StreamLens is strictly a **read-only technical stream manifest inspector** for HLS (`.m3u8`), M3U (`.m3u`), and MPEG-DASH (`.mpd`). It contains **ZERO video downloading, ZERO segment saving/muxing, ZERO DRM bypass, and ZERO site-specific scraping** — making it 100% compliant with Mozilla Add-ons (AMO), Microsoft Edge Add-ons, Chrome Web Store, and Apple App Review policies.

---

## Short Summary (≤ 132 characters — Chrome Web Store / Edge / AMO)

Inspect HLS (.m3u8), M3U, and DASH (.mpd) manifests in real time: 4K/HDR codecs, ABR bitrates, FPS, CORS headers & local QR handoff.

---

## Full Store Description (Ready to Paste for AMO, Edge & Chrome Web Store)

**StreamLens** is a lightweight, open-source (MIT) technical inspector built for video engineers, homelab builders, broadcasters, and streaming developers who need instant visibility into **HLS (`.m3u8`)**, **M3U (`.m3u`)**, and **MPEG-DASH (`.mpd`)** manifests directly from their browser toolbar.

### Key Features
- **Passive Manifest Detection**: Automatically lists `.m3u8`, `.m3u`, and `.mpd` manifest requests observed in the active browser tab (with per-tab badge counter and one-click clear).
- **Live HLS & DASH Manifest Parser**: Inspect Master and Media playlists in one click:
  - Adaptive Bitrate (ABR) variant ladder sorted by resolution (`4K UHD`, `1080p`, `720p`, etc.)
  - Video & audio codec breakdown (`avc1` H.264, `hev1`/`hvc1` HEVC, `dvh1`/`dvhe` Dolby Vision, `av01` AV1, `mp4a` AAC, `ac-3`/`ec-3`)
  - Dynamic range (`HDR10 PQ`, `HLG`, `Dolby Vision`, `SDR`), frame rate (`23.976` / `50` / `59.94` fps), and bitrate (`Mbps`/`kbps`)
  - Stream type (`Master Playlist`, `VOD`, `Live`, `LL-HLS Live`, `DASH VOD/Live`), segment container (`fMP4/CMAF` vs `MPEG-TS`), audio tracks & subtitle tracks
  - HTTP response status, latency, and `Access-Control-Allow-Origin` **CORS diagnostics**
- **Manual URL Inspector**: Paste any stream manifest URL directly into the popup to inspect its headers and variants on demand.
- **One-Click Workflows**:
  - **Copy URL** to clipboard
  - **Inspect Manifest** in an Apple Dark OLED drawer with raw manifest preview
  - **Test in Web HLS Inspector** (`nativetv.app/tools/hls-stream-tester/`) for full playback telemetry
  - **Apple TV / Mac QR Handoff**: Generates a crisp QR code **100% locally in JavaScript** (zero external QR API) so you can scan and open your stream URL on iPhone, iPad, Mac, or Apple TV (including Native IPTV)

### Privacy & Store Policy Compliance
- **Read-Only Inspector Only**: StreamLens does **not** download, save, record, transcode, or mux video/audio files, and does **not** bypass DRM or paywalls.
- **Zero Telemetry & Zero Tracking**: No analytics SDKs, no remote logging, no user accounts. Observed manifest URLs are kept strictly in temporary local browser session memory and cleared automatically when you close or navigate away from a tab.
- **Open Source (MIT)**: Full source code is auditable on GitHub.

---

## Permission Justifications (Reviewer Notes — AMO / Edge / Chrome Web Store)

| Permission | Why It Is Required |
| --- | --- |
| `webRequest` | Passively listens to `webRequest.onHeadersReceived` (non-blocking) to detect `.m3u8`, `.m3u`, and `.mpd` manifest responses and read `Content-Type` and `Access-Control-Allow-Origin` headers for the active tab. |
| `activeTab` | Queries the currently active tab ID when the user opens the toolbar popup so only streams detected in that tab are displayed. |
| `storage` | Persists the temporary per-tab stream list in `storage.session` across Manifest V3 service worker wakeups; cleared on tab close or top-level navigation. |
| `host_permissions` (`http://*/*`, `https://*/*`) | Required by `webRequest` to passively observe manifest requests on arbitrary developer/CDN domains and to fetch the manifest text on explicit user click ("Inspect Manifest") regardless of origin CORS headers. |

## Category & Metadata Recommendations
- **Category**: Developer Tools
- **Language**: English
- **Privacy Policy URL**: `https://nativetv.app/privacy/`
- **Homepage / Support URL**: `https://github.com/hunchobtw/streamlens-extension`
- **Pricing**: 100% Free (Open Source MIT)
- **Target Stores**:
  1. **Firefox Add-ons (AMO)** — Free ($0) — Upload `dist/streamlens-firefox.zip`
  2. **Microsoft Edge Add-ons** — Free ($0) — Upload `dist/streamlens-chrome-edge.zip`
  3. **Chrome Web Store** — Optional ($5 one-time developer registration) — Upload `dist/streamlens-chrome-edge.zip`
  4. **Apple Safari Web Extension** — Free ($0, bundled via `xcrun safari-web-extension-converter` into macOS/iOS app)
