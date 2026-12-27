import { parseStreamManifest } from './src/hls-parser.mjs';
import { renderQRCodeSVG } from './src/qrcode.mjs';

const ext = typeof browser !== 'undefined' ? browser : chrome;
const WEB_INSPECTOR_BASE = 'https://nativetv.app/tools/hls-stream-tester/';
const APP_STORE_URL = 'https://nativetv.app/go/streamlens?src=streamlens&cpp=live';
const UNIVERSAL_OPEN_BASE = 'https://nativetv.app/open';

const els = {
  streamCount: document.getElementById('stream-count'),
  clearBtn: document.getElementById('clear-btn'),
  manualForm: document.getElementById('manual-form'),
  manualUrl: document.getElementById('manual-url'),
  streamsSection: document.getElementById('streams-section'),
  emptyState: document.getElementById('empty-state'),
  inspector: document.getElementById('inspector-panel'),
  inspectorKind: document.getElementById('inspector-kind'),
  inspectorCors: document.getElementById('inspector-cors'),
  inspectorStatus: document.getElementById('inspector-status'),
  inspectorUrl: document.getElementById('inspector-url'),
  inspectorMetrics: document.getElementById('inspector-metrics'),
  inspectorTracks: document.getElementById('inspector-tracks'),
  variantsWrap: document.getElementById('variants-wrap'),
  variantsBody: document.getElementById('variants-body'),
  rawManifest: document.getElementById('raw-manifest'),
  closeInspector: document.getElementById('close-inspector'),
  qrModal: document.getElementById('qr-modal'),
  closeQr: document.getElementById('close-qr'),
  qrTabStream: document.getElementById('qr-tab-stream'),
  qrTabApp: document.getElementById('qr-tab-app'),
  qrSvgWrap: document.getElementById('qr-svg-wrap'),
  qrCaption: document.getElementById('qr-caption'),
  qrCopyBtn: document.getElementById('qr-copy-btn')
};

let activeTabId = null;
let currentQrStreamUrl = '';
let currentQrTab = 'stream';

function formatTime(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function sendBgMessage(payload) {
  return new Promise((resolve) => {
    if (!ext?.runtime?.sendMessage) {
      resolve({ ok: false, error: 'Extension runtime unavailable' });
      return;
    }
    ext.runtime.sendMessage(payload, (response) => {
      if (ext.runtime.lastError) {
        resolve({ ok: false, error: ext.runtime.lastError.message });
      } else {
        resolve(response || { ok: false });
      }
    });
  });
}

async function copyText(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
    if (btn) {
      const prev = btn.textContent;
      btn.classList.add('copied');
      btn.textContent = 'Copied';
      setTimeout(() => {
        btn.classList.remove('copied');
        btn.textContent = prev;
      }, 1200);
    }
  } catch {
    // Fallback ignored in restricted clipboard contexts
  }
}

function renderCorsBadge(el, corsHeader) {
  el.className = 'badge';
  if (corsHeader === '*') {
    el.classList.add('badge-green');
    el.textContent = 'CORS: *';
  } else if (corsHeader) {
    el.classList.add('badge-green');
    el.textContent = 'CORS: Origin';
  } else {
    el.classList.add('badge-amber');
    el.textContent = 'CORS: None';
  }
}

function renderStreamList(streams) {
  els.streamCount.textContent = String(streams.length);
  els.streamsSection.textContent = '';

  if (!streams.length) {
    els.emptyState.classList.remove('hidden');
    return;
  }

  els.emptyState.classList.add('hidden');

  for (const stream of streams) {
    const card = document.createElement('article');
    card.className = 'stream-card';

    const meta = document.createElement('div');
    meta.className = 'stream-meta';

    const badges = document.createElement('div');
    badges.className = 'stream-badges';

    const fmtBadge = document.createElement('span');
    fmtBadge.className = 'badge badge-accent';
    fmtBadge.textContent = `${stream.format || 'HLS'} .${stream.extension || 'm3u8'}`;
    badges.appendChild(fmtBadge);

    const corsBadge = document.createElement('span');
    renderCorsBadge(corsBadge, stream.cors);
    badges.appendChild(corsBadge);

    const statusBadge = document.createElement('span');
    statusBadge.className = `badge ${stream.statusCode >= 400 ? 'badge-red' : 'badge-muted'}`;
    statusBadge.textContent = `HTTP ${stream.statusCode || 200}`;
    badges.appendChild(statusBadge);

    const timeEl = document.createElement('span');
    timeEl.className = 'stream-time';
    timeEl.textContent = formatTime(stream.timestamp);

    meta.append(badges, timeEl);

    const urlEl = document.createElement('div');
    urlEl.className = 'stream-url';
    urlEl.title = stream.url;
    urlEl.textContent = stream.url;

    const actions = document.createElement('div');
    actions.className = 'stream-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'act-btn';
    copyBtn.textContent = 'Copy URL';
    copyBtn.addEventListener('click', () => copyText(stream.url, copyBtn));

    const inspectBtn = document.createElement('button');
    inspectBtn.type = 'button';
    inspectBtn.className = 'act-btn accent';
    inspectBtn.textContent = 'Inspect Manifest';
    inspectBtn.addEventListener('click', () => inspectUrl(stream.url));

    const webBtn = document.createElement('button');
    webBtn.type = 'button';
    webBtn.className = 'act-btn';
    webBtn.textContent = 'Web HLS Inspector';
    webBtn.addEventListener('click', () => {
      const target = `${WEB_INSPECTOR_BASE}?url=${encodeURIComponent(stream.url)}`;
      if (ext?.tabs?.create) ext.tabs.create({ url: target });
      else window.open(target, '_blank', 'noopener');
    });

    const tvBtn = document.createElement('button');
    tvBtn.type = 'button';
    tvBtn.className = 'act-btn';
    tvBtn.textContent = 'Apple TV / Android QR';
    tvBtn.addEventListener('click', () => openQrModal(stream.url));

    actions.append(copyBtn, inspectBtn, webBtn, tvBtn);
    card.append(meta, urlEl, actions);
    els.streamsSection.appendChild(card);
  }
}

function addMetric(label, value) {
  const box = document.createElement('div');
  box.className = 'metric-box';
  const l = document.createElement('div');
  l.className = 'metric-label';
  l.textContent = label;
  const v = document.createElement('div');
  v.className = 'metric-value';
  v.textContent = value;
  box.append(l, v);
  els.inspectorMetrics.appendChild(box);
}

async function inspectUrl(url) {
  els.inspector.classList.remove('hidden');
  els.inspectorKind.textContent = 'Inspecting…';
  els.inspectorUrl.textContent = url;
  els.inspectorMetrics.textContent = '';
  els.inspectorTracks.textContent = '';
  els.inspectorTracks.classList.add('hidden');
  els.variantsWrap.classList.add('hidden');
  els.rawManifest.textContent = 'Fetching manifest…';

  let resp = await sendBgMessage({ type: 'INSPECT_MANIFEST', url });
  if (!resp.ok && !resp.data) {
    // Direct fallback when running popup standalone
    try {
      const start = Date.now();
      const r = await fetch(url, { cache: 'no-store' });
      const text = await r.text();
      resp = {
        ok: true,
        data: {
          ok: r.ok,
          status: r.status,
          cors: r.headers.get('access-control-allow-origin'),
          latencyMs: Date.now() - start,
          text: text.slice(0, 262144)
        }
      };
    } catch (err) {
      els.inspectorKind.textContent = 'Fetch Error';
      els.rawManifest.textContent = err.message || 'Unable to fetch manifest';
      return;
    }
  }

  const data = resp.data;
  renderCorsBadge(els.inspectorCors, data.cors);
  els.inspectorStatus.textContent = `HTTP ${data.status} · ${data.latencyMs}ms`;
  els.rawManifest.textContent = data.text || '(empty response)';

  const parsed = parseStreamManifest(data.text, data.finalUrl || url);
  els.inspectorKind.textContent = parsed.streamType || parsed.kind || 'Manifest';

  if (parsed.kind === 'hls-master' || parsed.kind === 'dash-mpd') {
    addMetric('Max Quality', parsed.maxResolution || '—');
    addMetric('Peak Bitrate', parsed.maxBitrate || '—');
    addMetric('Variants', String(parsed.variantCount || 0));

    if (parsed.hdrFormats?.length) {
      addMetric('Dynamic Range', parsed.hdrFormats.join(', '));
    }
    if (parsed.videoCodecs?.length) {
      addMetric('Video Codecs', parsed.videoCodecs.join(', '));
    }
    if (parsed.audioTracks?.length || parsed.subtitleTracks?.length) {
      addMetric('Audio / Subs', `${parsed.audioTracks?.length || 0} / ${parsed.subtitleTracks?.length || 0}`);
    }

    if (parsed.audioTracks?.length) {
      els.inspectorTracks.classList.remove('hidden');
      for (const a of parsed.audioTracks.slice(0, 8)) {
        const chip = document.createElement('span');
        chip.className = 'badge';
        chip.textContent = `Audio: ${a.name || a.language || 'Track'}${a.channels ? ` (${a.channels}ch)` : ''}`;
        els.inspectorTracks.appendChild(chip);
      }
    }

    if (parsed.variants?.length) {
      els.variantsWrap.classList.remove('hidden');
      els.variantsBody.textContent = '';
      for (const v of parsed.variants) {
        const tr = document.createElement('tr');

        const tdQ = document.createElement('td');
        tdQ.textContent = v.resolution ? `${v.resolutionLabel} (${v.resolution})` : v.resolutionLabel;

        const tdC = document.createElement('td');
        const allCodecs = [...(v.videoCodecs || []), ...(v.audioCodecs || [])];
        if (allCodecs.length) {
          for (const c of allCodecs) {
            const chip = document.createElement('span');
            chip.className = 'codec-chip';
            chip.title = c.raw;
            chip.textContent = c.badge;
            tdC.appendChild(chip);
          }
        } else {
          tdC.textContent = '—';
        }

        const tdB = document.createElement('td');
        tdB.textContent = v.bitrateLabel;

        const tdF = document.createElement('td');
        tdF.textContent = v.frameRate ? `${v.frameRate}` : '—';

        tr.append(tdQ, tdC, tdB, tdF);
        els.variantsBody.appendChild(tr);
      }
    }
  } else if (parsed.kind === 'hls-media') {
    addMetric('Type', parsed.streamType);
    addMetric('Segments', String(parsed.segmentCount));
    addMetric('Target Dur.', parsed.targetDuration ? `${parsed.targetDuration}s` : '—');
    addMetric('Container', parsed.segmentContainer);
    addMetric('Duration', `${parsed.totalDurationSec}s`);
    addMetric('Encryption', parsed.encryption.length ? parsed.encryption.join(', ') : 'None');
  } else if (parsed.kind === 'm3u-playlist') {
    addMetric('Channels', String(parsed.channelCount));
    addMetric('Groups', String(parsed.groupCount));
    addMetric('Format', 'M3U Plus');
  } else {
    addMetric('Status', parsed.error || 'Unsupported format');
  }

  els.inspector.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function mountSafeSvg(container, svgMarkup) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgMarkup, 'image/svg+xml');
  const svgEl = doc.documentElement;
  container.replaceChildren();
  if (svgEl && svgEl.nodeName.toLowerCase() === 'svg') {
    container.appendChild(document.importNode(svgEl, true));
  }
}

function renderActiveQr() {
  const isStream = currentQrTab === 'stream';
  els.qrTabStream.classList.toggle('active', isStream);
  els.qrTabStream.setAttribute('aria-selected', String(isStream));
  els.qrTabApp.classList.toggle('active', !isStream);
  els.qrTabApp.setAttribute('aria-selected', String(!isStream));

  const streamOpenUrl = currentQrStreamUrl
    ? `${UNIVERSAL_OPEN_BASE}?url=${encodeURIComponent(currentQrStreamUrl)}&src=streamlens`
    : APP_STORE_URL;
  const payload = isStream ? streamOpenUrl : APP_STORE_URL;
  try {
    const { svg } = renderQRCodeSVG(payload, { size: 184, quietZone: 3 });
    mountSafeSvg(els.qrSvgWrap, svg);
    els.qrCaption.textContent = isStream
      ? 'Scan with iPhone, iPad, or Android Camera to open this stream in Native IPTV (Apple TV, iPhone, Mac & Android / Google TV).'
      : 'Scan to install Native IPTV on Apple TV 4K, iPhone, iPad, Mac & Android / Google TV.';
  } catch (err) {
    // Very long signed URLs (>367 bytes) fall back cleanly to smart store QR + Copy URL button
    const { svg } = renderQRCodeSVG(APP_STORE_URL, { size: 184, quietZone: 3 });
    mountSafeSvg(els.qrSvgWrap, svg);
    els.qrCaption.textContent =
      'Stream URL exceeds QR byte limit — use "Copy Stream URL" below, or scan to install Native IPTV on Apple TV, iPhone, Mac & Android / Google TV.';
  }
}

function openQrModal(url) {
  currentQrStreamUrl = url;
  currentQrTab = 'stream';
  renderActiveQr();
  els.qrModal.classList.remove('hidden');
}

async function init() {
  if (ext?.tabs?.query) {
    const tabs = await new Promise((resolve) =>
      ext.tabs.query({ active: true, currentWindow: true }, (t) => resolve(t || []))
    );
    activeTabId = tabs[0]?.id ?? null;
  }

  if (activeTabId !== null) {
    const res = await sendBgMessage({ type: 'GET_TAB_STREAMS', tabId: activeTabId });
    renderStreamList(res.streams || []);
  } else {
    renderStreamList([]);
  }
}

els.clearBtn.addEventListener('click', async () => {
  if (activeTabId !== null) {
    await sendBgMessage({ type: 'CLEAR_TAB_STREAMS', tabId: activeTabId });
  }
  renderStreamList([]);
  els.inspector.classList.add('hidden');
});

els.manualForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const url = els.manualUrl.value.trim();
  if (url) inspectUrl(url);
});

els.closeInspector.addEventListener('click', () => {
  els.inspector.classList.add('hidden');
});

els.closeQr.addEventListener('click', () => els.qrModal.classList.add('hidden'));
els.qrModal.addEventListener('click', (e) => {
  if (e.target === els.qrModal) els.qrModal.classList.add('hidden');
});
els.qrTabStream.addEventListener('click', () => {
  currentQrTab = 'stream';
  renderActiveQr();
});
els.qrTabApp.addEventListener('click', () => {
  currentQrTab = 'app';
  renderActiveQr();
});
els.qrCopyBtn.addEventListener('click', () => copyText(currentQrStreamUrl, els.qrCopyBtn));

init();
