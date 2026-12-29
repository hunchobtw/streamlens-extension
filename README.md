# StreamLens — HLS & M3U8 Inspector (MV3)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-0A84FF.svg)](#)
[![Zero Telemetry](https://img.shields.io/badge/telemetry-none-30D158.svg)](#)

**StreamLens** is an open-source, read-only Manifest V3 browser extension for **Firefox, Microsoft Edge, Google Chrome, and Apple Safari** that passively detects and inspects **HLS (`.m3u8`)**, **M3U (`.m3u`)**, and **MPEG-DASH (`.mpd`)** manifests in real time.

> **100% Policy Compliant:** StreamLens is strictly a technical stream manifest inspector. It has **zero video downloading**, **zero segment saving**, **zero DRM bypass**, and **zero tracking**.

---

## Features

- **Passive Tab Detection**: Observes `.m3u8`, `.m3u`, and `.mpd` network responses in the active tab via non-blocking `webRequest` and shows a crisp badge count.
- **Live HLS & DASH Parser**:
  - Full ABR variant table (4K UHD / 1080p / 720p, bandwidth & average bitrate, frame rate)
  - Human-readable codec decoding (`avc1` H.264, `hev1`/`hvc1` HEVC, `dvh1`/`dvhe` Dolby Vision, `av01` AV1, `mp4a` AAC, `ac-3`, `ec-3`)
  - HDR / Video Range (`Dolby Vision`, `HDR10 PQ`, `HLG`, `SDR`)
  - Media playlist inspection (`VOD`, `Live`, `LL-HLS Live`, fMP4/CMAF vs MPEG-TS, segment count, encryption method)
  - Live HTTP status, latency, and **CORS (`Access-Control-Allow-Origin`)** check
- **Apple Dark OLED Popup**: Minimalist dark UI with manual URL inspection bar and collapsible raw manifest viewer.
- **One-Click Actions**:
  - **Copy URL**
  - **Inspect Manifest**
  - **Test in Web HLS Inspector** → opens [`nativetv.app/tools/hls-stream-tester/`](https://nativetv.app/tools/hls-stream-tester/)
  - **Play on Apple TV / Mac / Android** → instant **100% local offline QR code** (pure JS ISO/IEC 18004 Reed-Solomon encoder, zero external API) + direct links to **[Native IPTV](https://nativetv.app/)** on the [App Store (`id6810691537`)](https://apps.apple.com/app/id6810691537) and [Google Play (`com.samuelbinisti.nativeiptv`)](https://play.google.com/store/apps/details?id=com.samuelbinisti.nativeiptv)

---

## Build, Test & Load Locally

### Run unit tests (HLS/DASH parser + local QR Reed-Solomon encoder)
```bash
npm test
```

### Generate icons & package store-ready ZIP archives
```bash
bash build-zips.sh
```
This builds and validates:
- `dist/streamlens-chrome-edge.zip` — Chrome Web Store & Microsoft Edge Add-ons (`service_worker` MV3)
- `dist/streamlens-firefox.zip` — Firefox Add-ons (`browser_specific_settings.gecko`, `data_collection_permissions: ["none"]`)

### Load unpacked for local development
- **Chrome / Edge**: Open `chrome://extensions` or `edge://extensions` → enable **Developer Mode** → **Load unpacked** → select `streamlens-extension/`.
- **Firefox**: Open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → select `dist/streamlens-firefox.zip` (or `manifest.json`).
- **Safari (macOS / iOS)**: Convert directly into an Xcode Safari Web Extension wrapper:
  ```bash
  xcrun safari-web-extension-converter . --project-location ./safari-build --app-name "StreamLens" --bundle-identifier app.nativetv.streamlens --no-open
  ```

---

## Works great with Native IPTV

Need to test 4K HDR10, Dolby Vision, AV1, or multi-channel LPCM audio directly on your television, phone, tablet, or Mac?
- **Web M3U8 & HLS Stream Player / Tester (free, client-side)**: https://nativetv.app/tools/hls-stream-tester/
- **All 16 Free Private IPTV, EPG, Codec & NAS Web Tools**: https://nativetv.app/tools/ (incl. [Apple TV 4K Codec Checker](https://nativetv.app/tools/apple-tv-codec-checker/) & [NAS SMBv3 URL Builder](https://nativetv.app/tools/nas-smb-url-builder/))
- **Native IPTV for Apple TV 4K, iPhone, iPad & Mac (App Store)**: https://apps.apple.com/app/id6810691537
- **Native IPTV for Android, Android TV & Google TV (Google Play)**: https://play.google.com/store/apps/details?id=com.samuelbinisti.nativeiptv

*(Strict BYOP: StreamLens and Native IPTV never provide, host, or recommend video content, channels, or playlists.)*

## License

[MIT](./LICENSE) © 2026 Samuel Binisti
