/**
 * StreamLens MV3 Background Service Worker (Chrome / Edge / Firefox / Safari).
 * Passively observes .m3u8 / .m3u / .mpd network requests on the active tab for technical inspection.
 * ZERO video downloading, ZERO segment saving, ZERO DRM bypass.
 */

import { classifyStreamUrl } from './src/hls-parser.mjs';

const ext = typeof browser !== 'undefined' ? browser : chrome;
const MAX_STREAMS_PER_TAB = 50;

// In-memory cache mirrored to storage.session when available (MV3 service worker wakeup resilience)
const tabStreams = new Map();

async function persistTab(tabId, list) {
  if (ext.storage?.session) {
    try {
      await ext.storage.session.set({ [`tab_${tabId}`]: list });
    } catch {
      // Ignore quota/storage edge errors
    }
  }
}

async function loadTab(tabId) {
  if (tabStreams.has(tabId)) {
    return tabStreams.get(tabId);
  }
  if (ext.storage?.session) {
    try {
      const key = `tab_${tabId}`;
      const stored = await ext.storage.session.get(key);
      if (Array.isArray(stored[key])) {
        tabStreams.set(tabId, stored[key]);
        return stored[key];
      }
    } catch {
      // Fallback to empty array
    }
  }
  return [];
}

function updateBadge(tabId, count) {
  if (tabId < 0 || !ext.action) return;
  try {
    ext.action.setBadgeText({ tabId, text: count > 0 ? String(count) : '' });
    if (count > 0) {
      ext.action.setBadgeBackgroundColor({ tabId, color: '#0A84FF' });
    }
  } catch {
    // Tab may already be closed
  }
}

function getHeaderValue(headers, name) {
  if (!Array.isArray(headers)) return '';
  const target = name.toLowerCase();
  const found = headers.find((h) => h.name && h.name.toLowerCase() === target);
  return found?.value || '';
}

async function recordStream(details) {
  if (details.tabId === undefined || details.tabId < 0) return;

  const contentType = getHeaderValue(details.responseHeaders, 'content-type');
  const classified = classifyStreamUrl(details.url, contentType);
  if (!classified) return;

  const corsHeader = getHeaderValue(details.responseHeaders, 'access-control-allow-origin');
  const existing = await loadTab(details.tabId);
  const idx = existing.findIndex((item) => item.url === details.url);

  const entry = {
    url: details.url,
    format: classified.format,
    extension: classified.extension,
    statusCode: details.statusCode || 200,
    contentType: contentType || '',
    cors: corsHeader || null,
    initiator: details.initiator || details.originUrl || '',
    timestamp: Date.now()
  };

  let next;
  if (idx >= 0) {
    next = [...existing];
    next[idx] = { ...existing[idx], ...entry };
  } else {
    next = [entry, ...existing].slice(0, MAX_STREAMS_PER_TAB);
  }

  tabStreams.set(details.tabId, next);
  updateBadge(details.tabId, next.length);
  await persistTab(details.tabId, next);
}

// Passive observation of completed manifest headers (no blocking, no modification)
if (ext.webRequest?.onHeadersReceived) {
  ext.webRequest.onHeadersReceived.addListener(
    (details) => {
      recordStream(details).catch(() => {});
    },
    { urls: ['http://*/*', 'https://*/*'] },
    ['responseHeaders']
  );
}

// Clear per-tab streams on tab close or top-level navigation
if (ext.tabs?.onRemoved) {
  ext.tabs.onRemoved.addListener((tabId) => {
    tabStreams.delete(tabId);
    if (ext.storage?.session) {
      ext.storage.session.remove(`tab_${tabId}`).catch(() => {});
    }
  });
}

if (ext.tabs?.onUpdated) {
  ext.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status === 'loading' && changeInfo.url) {
      tabStreams.delete(tabId);
      updateBadge(tabId, 0);
      if (ext.storage?.session) {
        ext.storage.session.remove(`tab_${tabId}`).catch(() => {});
      }
    }
  });
}

// Read-only manifest inspection handler for popup UI
async function fetchManifestForInspection(url) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    throw new Error('Only http:// and https:// manifest URLs can be inspected.');
  }
  const start = Date.now();
  const res = await fetch(url, {
    method: 'GET',
    cache: 'no-store',
    redirect: 'follow'
  });
  const text = await res.text();
  return {
    ok: res.ok,
    status: res.status,
    statusText: res.statusText,
    finalUrl: res.url || url,
    contentType: res.headers.get('content-type') || '',
    cors: res.headers.get('access-control-allow-origin') || null,
    cacheControl: res.headers.get('cache-control') || '',
    latencyMs: Date.now() - start,
    byteLength: text.length,
    // Limit returned preview to 256 KB to keep popup snappy
    text: text.slice(0, 262144)
  };
}

if (ext.runtime?.onMessage) {
  ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== 'object') return false;

    if (msg.type === 'GET_TAB_STREAMS') {
      loadTab(msg.tabId)
        .then((streams) => sendResponse({ ok: true, streams }))
        .catch((err) => sendResponse({ ok: false, error: err.message, streams: [] }));
      return true;
    }

    if (msg.type === 'CLEAR_TAB_STREAMS') {
      tabStreams.set(msg.tabId, []);
      updateBadge(msg.tabId, 0);
      persistTab(msg.tabId, [])
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: true }));
      return true;
    }

    if (msg.type === 'INSPECT_MANIFEST') {
      fetchManifestForInspection(msg.url)
        .then((data) => sendResponse({ ok: true, data }))
        .catch((err) => sendResponse({ ok: false, error: err.message || 'Network error' }));
      return true;
    }

    return false;
  });
}
