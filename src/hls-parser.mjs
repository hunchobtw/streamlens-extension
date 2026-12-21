/**
 * StreamLens — Read-only HLS (.m3u8), M3U, and DASH (.mpd) technical manifest parser.
 * Zero video downloading, zero segment muxing, zero DRM bypass.
 */

const STREAM_EXT_RE = /\.(m3u8|m3u|mpd)(?:$|[?#])/i;
const STREAM_MIME_RE = /(application\/vnd\.apple\.mpegurl|application\/x-mpegurl|audio\/mpegurl|audio\/x-mpegurl|application\/dash\+xml)/i;
const IGNORED_SEGMENT_RE = /\.(ts|m4s|m4a|m4v|mp4|aac|cmfv|cmfa|vtt|webvtt|jpg|jpeg|png|webp|key)(?:$|[?#])/i;

export function classifyStreamUrl(url, contentType = '') {
  const raw = String(url || '').trim();
  if (!raw || !/^https?:\/\//i.test(raw)) return null;
  if (IGNORED_SEGMENT_RE.test(raw) && !STREAM_MIME_RE.test(contentType)) {
    return null;
  }

  const extMatch = STREAM_EXT_RE.exec(raw);
  if (extMatch) {
    const ext = extMatch[1].toLowerCase();
    if (ext === 'm3u8') return { format: 'HLS', extension: 'm3u8' };
    if (ext === 'm3u') return { format: 'M3U', extension: 'm3u' };
    if (ext === 'mpd') return { format: 'DASH', extension: 'mpd' };
  }

  if (STREAM_MIME_RE.test(contentType)) {
    if (/dash\+xml/i.test(contentType)) return { format: 'DASH', extension: 'mpd' };
    return { format: 'HLS', extension: 'm3u8' };
  }

  return null;
}

/**
 * Parse comma-separated HLS attribute list (RFC 8216), respecting quoted strings.
 */
export function parseHlsAttributeList(raw) {
  const attrs = {};
  if (!raw) return attrs;
  let i = 0;
  const n = raw.length;
  while (i < n) {
    while (i < n && (raw[i] === ' ' || raw[i] === ',')) i++;
    if (i >= n) break;
    const keyStart = i;
    while (i < n && raw[i] !== '=' && raw[i] !== ',') i++;
    const key = raw.slice(keyStart, i).trim();
    if (i >= n || raw[i] !== '=') {
      i++;
      continue;
    }
    i++; // '='
    let val = '';
    if (raw[i] === '"') {
      i++;
      const valStart = i;
      while (i < n && raw[i] !== '"') i++;
      val = raw.slice(valStart, i);
      if (raw[i] === '"') i++;
    } else {
      const valStart = i;
      while (i < n && raw[i] !== ',') i++;
      val = raw.slice(valStart, i).trim();
    }
    if (key) attrs[key] = val;
  }
  return attrs;
}

export function describeCodec(codec) {
  const c = String(codec || '').trim();
  const low = c.toLowerCase();
  if (!c) return null;
  if (low.startsWith('avc1') || low.startsWith('avc3')) {
    return { raw: c, family: 'H.264', kind: 'video', badge: 'H.264' };
  }
  if (low.startsWith('hev1') || low.startsWith('hvc1')) {
    return { raw: c, family: 'HEVC / H.265', kind: 'video', badge: 'HEVC' };
  }
  if (low.startsWith('dvh1') || low.startsWith('dvhe') || low.startsWith('dav1')) {
    return { raw: c, family: 'Dolby Vision', kind: 'video', badge: 'Dolby Vision' };
  }
  if (low.startsWith('av01')) {
    return { raw: c, family: 'AV1', kind: 'video', badge: 'AV1' };
  }
  if (low.startsWith('vp09') || low.startsWith('vp9')) {
    return { raw: c, family: 'VP9', kind: 'video', badge: 'VP9' };
  }
  if (low.startsWith('mp4a')) {
    return { raw: c, family: 'AAC', kind: 'audio', badge: 'AAC' };
  }
  if (low === 'ac-3' || low.startsWith('ac-3')) {
    return { raw: c, family: 'Dolby Digital (AC-3)', kind: 'audio', badge: 'AC-3' };
  }
  if (low === 'ec-3' || low.startsWith('ec-3')) {
    return { raw: c, family: 'Dolby Digital Plus (E-AC-3)', kind: 'audio', badge: 'E-AC-3' };
  }
  if (low.startsWith('opus')) {
    return { raw: c, family: 'Opus', kind: 'audio', badge: 'Opus' };
  }
  if (low.startsWith('flac')) {
    return { raw: c, family: 'FLAC', kind: 'audio', badge: 'FLAC' };
  }
  if (low.startsWith('stpp') || low.startsWith('wvtt')) {
    return { raw: c, family: 'Subtitles', kind: 'subtitle', badge: 'Subs' };
  }
  return { raw: c, family: c, kind: 'other', badge: c.split('.')[0] };
}

export function classifyResolution(width, height) {
  if (!width || !height) return null;
  const maxDim = Math.max(width, height);
  const minDim = Math.min(width, height);
  if (maxDim >= 7680 || minDim >= 4320) return '8K';
  if (maxDim >= 3840 || minDim >= 2160) return '4K UHD';
  if (maxDim >= 2560 || minDim >= 1440) return '1440p QHD';
  if (maxDim >= 1920 || minDim >= 1080) return '1080p';
  if (maxDim >= 1280 || minDim >= 720) return '720p';
  if (minDim >= 540) return '540p';
  if (minDim >= 480) return '480p';
  return `${minDim}p`;
}

export function formatBitrate(bps) {
  if (!Number.isFinite(bps) || bps <= 0) return '—';
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(2)} Mbps`;
  return `${Math.round(bps / 1000)} kbps`;
}

function resolveMaybeRelativeUrl(uri, baseUrl) {
  if (!uri) return '';
  try {
    return baseUrl ? new URL(uri, baseUrl).toString() : uri;
  } catch {
    return uri;
  }
}

/**
 * Parse an HLS Master or Media Playlist (RFC 8216), M3U channel playlist, or DASH MPD XML.
 */
export function parseStreamManifest(text, baseUrl = '') {
  const raw = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!raw) {
    return { kind: 'unknown', error: 'Empty manifest payload' };
  }

  if (raw.startsWith('<?xml') || /<MPD\b/i.test(raw)) {
    return parseDashMpd(raw, baseUrl);
  }

  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const hasExtM3u = lines[0]?.startsWith('#EXTM3U');

  const isHlsMaster = lines.some((l) => l.startsWith('#EXT-X-STREAM-INF:'));
  const isHlsMedia = lines.some(
    (l) =>
      l.startsWith('#EXT-X-TARGETDURATION:') ||
      l.startsWith('#EXT-X-MEDIA-SEQUENCE:') ||
      l.startsWith('#EXT-X-PLAYLIST-TYPE:') ||
      l.startsWith('#EXT-X-PART:')
  );

  if (isHlsMaster) {
    return parseHlsMaster(lines, baseUrl);
  }
  if (isHlsMedia) {
    return parseHlsMedia(lines, baseUrl);
  }
  if (hasExtM3u && lines.some((l) => l.startsWith('#EXTINF:'))) {
    return parseM3uPlaylistSummary(lines);
  }

  return {
    kind: 'unknown',
    error: 'Unrecognized manifest format (expected HLS .m3u8, M3U, or DASH .mpd)'
  };
}

function parseHlsMaster(lines, baseUrl) {
  let version = null;
  let independentSegments = false;
  const variants = [];
  const audioTracks = [];
  const subtitleTracks = [];
  const sessionEncryption = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.startsWith('#EXT-X-VERSION:')) {
      version = parseInt(line.slice(15), 10) || null;
      continue;
    }
    if (line === '#EXT-X-INDEPENDENT-SEGMENTS') {
      independentSegments = true;
      continue;
    }
    if (line.startsWith('#EXT-X-SESSION-KEY:')) {
      const attrs = parseHlsAttributeList(line.slice(19));
      if (attrs.METHOD) sessionEncryption.push(attrs.METHOD);
      continue;
    }
    if (line.startsWith('#EXT-X-MEDIA:')) {
      const attrs = parseHlsAttributeList(line.slice(13));
      const track = {
        type: attrs.TYPE || '',
        groupId: attrs['GROUP-ID'] || '',
        name: attrs.NAME || '',
        language: attrs.LANGUAGE || '',
        channels: attrs.CHANNELS || '',
        default: attrs.DEFAULT === 'YES',
        autoSelect: attrs.AUTOSELECT === 'YES',
        uri: attrs.URI ? resolveMaybeRelativeUrl(attrs.URI, baseUrl) : ''
      };
      if (track.type === 'AUDIO') audioTracks.push(track);
      else if (track.type === 'SUBTITLES' || track.type === 'CLOSED-CAPTIONS') subtitleTracks.push(track);
      continue;
    }
    if (line.startsWith('#EXT-X-STREAM-INF:')) {
      const attrs = parseHlsAttributeList(line.slice(18));
      let uri = '';
      for (let j = i + 1; j < lines.length; j++) {
        if (!lines[j].startsWith('#')) {
          uri = resolveMaybeRelativeUrl(lines[j], baseUrl);
          i = j;
          break;
        }
      }

      const bandwidth = parseInt(attrs.BANDWIDTH || '0', 10) || 0;
      const averageBandwidth = parseInt(attrs['AVERAGE-BANDWIDTH'] || '0', 10) || null;
      const frameRate = attrs['FRAME-RATE'] ? Number(parseFloat(attrs['FRAME-RATE']).toFixed(3)) : null;

      let width = null;
      let height = null;
      if (attrs.RESOLUTION && /^\d+x\d+$/i.test(attrs.RESOLUTION)) {
        const [w, h] = attrs.RESOLUTION.toLowerCase().split('x').map((v) => parseInt(v, 10));
        width = w;
        height = h;
      }

      const codecTokens = (attrs.CODECS || '')
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      const decodedCodecs = codecTokens.map(describeCodec).filter(Boolean);
      const videoCodecs = decodedCodecs.filter((c) => c.kind === 'video');
      const audioCodecs = decodedCodecs.filter((c) => c.kind === 'audio');

      const rawRange = (attrs['VIDEO-RANGE'] || '').toUpperCase();
      let hdrFormat = 'SDR';
      if (videoCodecs.some((c) => c.badge === 'Dolby Vision')) {
        hdrFormat = 'Dolby Vision';
      } else if (rawRange === 'PQ') {
        hdrFormat = 'HDR10 (PQ)';
      } else if (rawRange === 'HLG') {
        hdrFormat = 'HLG';
      } else if (rawRange && rawRange !== 'SDR') {
        hdrFormat = rawRange;
      }

      variants.push({
        bandwidth,
        averageBandwidth,
        bitrateLabel: formatBitrate(averageBandwidth || bandwidth),
        width,
        height,
        resolution: width && height ? `${width}x${height}` : null,
        resolutionLabel: classifyResolution(width, height) || (videoCodecs.length === 0 && audioCodecs.length > 0 ? 'Audio Only' : 'Adaptive'),
        frameRate,
        codecsRaw: codecTokens,
        videoCodecs,
        audioCodecs,
        videoRange: rawRange || 'SDR',
        hdrFormat,
        hdcpLevel: attrs['HDCP-LEVEL'] || null,
        audioGroup: attrs.AUDIO || null,
        subtitlesGroup: attrs.SUBTITLES || null,
        uri
      });
    }
  }

  variants.sort((a, b) => (b.height || 0) - (a.height || 0) || b.bandwidth - a.bandwidth);

  const maxVariant = variants[0] || null;
  const uniqueVideoCodecs = [...new Set(variants.flatMap((v) => v.videoCodecs.map((c) => c.badge)))];
  const uniqueAudioCodecs = [...new Set(variants.flatMap((v) => v.audioCodecs.map((c) => c.badge)))];
  const hdrFormats = [...new Set(variants.map((v) => v.hdrFormat).filter((h) => h && h !== 'SDR'))];

  return {
    kind: 'hls-master',
    streamType: 'Master Playlist',
    version,
    independentSegments,
    variantCount: variants.length,
    maxResolution: maxVariant?.resolutionLabel || 'Unknown',
    maxBitrate: maxVariant ? formatBitrate(maxVariant.bandwidth) : '—',
    videoCodecs: uniqueVideoCodecs,
    audioCodecs: uniqueAudioCodecs,
    hdrFormats,
    audioTracks,
    subtitleTracks,
    encryption: [...new Set(sessionEncryption)],
    variants
  };
}

function parseHlsMedia(lines, baseUrl) {
  let version = null;
  let targetDuration = null;
  let mediaSequence = 0;
  let playlistType = null;
  let hasEndList = false;
  let isLowLatency = false;
  let segmentContainer = 'MPEG-TS';
  let segmentCount = 0;
  let totalDurationSec = 0;
  const encryption = new Set();

  for (const line of lines) {
    if (line.startsWith('#EXT-X-VERSION:')) version = parseInt(line.slice(15), 10) || null;
    else if (line.startsWith('#EXT-X-TARGETDURATION:')) targetDuration = parseFloat(line.slice(22)) || null;
    else if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) mediaSequence = parseInt(line.slice(22), 10) || 0;
    else if (line.startsWith('#EXT-X-PLAYLIST-TYPE:')) playlistType = line.slice(21).trim().toUpperCase();
    else if (line === '#EXT-X-ENDLIST') hasEndList = true;
    else if (line.startsWith('#EXT-X-PART:') || line.startsWith('#EXT-X-SERVER-CONTROL:')) isLowLatency = true;
    else if (line.startsWith('#EXT-X-MAP:')) segmentContainer = 'fMP4 (CMAF)';
    else if (line.startsWith('#EXT-X-KEY:')) {
      const attrs = parseHlsAttributeList(line.slice(11));
      if (attrs.METHOD && attrs.METHOD !== 'NONE') encryption.add(attrs.METHOD);
    } else if (line.startsWith('#EXTINF:')) {
      segmentCount++;
      const dur = parseFloat(line.slice(8).split(',')[0]);
      if (Number.isFinite(dur)) totalDurationSec += dur;
    }
  }

  let streamType = 'Live';
  if (playlistType === 'VOD' || hasEndList) streamType = 'VOD';
  else if (playlistType === 'EVENT') streamType = 'Event (Live)';
  if (isLowLatency && streamType !== 'VOD') streamType = 'LL-HLS Live';

  return {
    kind: 'hls-media',
    streamType,
    isLive: streamType !== 'VOD',
    isLowLatency,
    version,
    targetDuration,
    mediaSequence,
    segmentContainer,
    segmentCount,
    totalDurationSec: Number(totalDurationSec.toFixed(1)),
    encryption: [...encryption],
    baseUrl
  };
}

function parseM3uPlaylistSummary(lines) {
  let channelCount = 0;
  const groups = new Set();
  for (const line of lines) {
    if (line.startsWith('#EXTINF:')) {
      channelCount++;
      const m = /group-title="([^"]+)"/i.exec(line);
      if (m) groups.add(m[1]);
    }
  }
  return {
    kind: 'm3u-playlist',
    streamType: 'M3U Channel List',
    channelCount,
    groupCount: groups.size,
    sampleGroups: [...groups].slice(0, 8)
  };
}

function parseDashMpd(xml, baseUrl) {
  const typeMatch = /\btype=(["'])(.*?)\1/i.exec(xml);
  const mpdType = (typeMatch?.[2] || 'static').toLowerCase();
  const isLive = mpdType === 'dynamic';

  const variants = [];
  const repRe = /<Representation\b([^>]*?)(?:\/>|>)/gi;
  let m;
  while ((m = repRe.exec(xml)) !== null) {
    const attrsStr = m[1];
    const getAttr = (name) => {
      const r = new RegExp(`\\b${name}=(["'])(.*?)\\1`, 'i').exec(attrsStr);
      return r ? r[2] : '';
    };
    const bandwidth = parseInt(getAttr('bandwidth') || '0', 10) || 0;
    const width = parseInt(getAttr('width') || '0', 10) || null;
    const height = parseInt(getAttr('height') || '0', 10) || null;
    const codecsRaw = getAttr('codecs')
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);
    const decoded = codecsRaw.map(describeCodec).filter(Boolean);
    const frameRateRaw = getAttr('frameRate');
    let frameRate = null;
    if (frameRateRaw) {
      if (frameRateRaw.includes('/')) {
        const [num, den] = frameRateRaw.split('/').map(Number);
        if (num && den) frameRate = Number((num / den).toFixed(3));
      } else {
        const f = parseFloat(frameRateRaw);
        if (Number.isFinite(f)) frameRate = f;
      }
    }

    if (width || height || bandwidth) {
      variants.push({
        bandwidth,
        bitrateLabel: formatBitrate(bandwidth),
        width,
        height,
        resolution: width && height ? `${width}x${height}` : null,
        resolutionLabel: classifyResolution(width, height) || (decoded.some((c) => c.kind === 'audio') ? 'Audio Only' : 'DASH Track'),
        frameRate,
        codecsRaw,
        videoCodecs: decoded.filter((c) => c.kind === 'video'),
        audioCodecs: decoded.filter((c) => c.kind === 'audio'),
        hdrFormat: decoded.some((c) => c.badge === 'Dolby Vision') ? 'Dolby Vision' : 'SDR'
      });
    }
  }

  variants.sort((a, b) => (b.height || 0) - (a.height || 0) || b.bandwidth - a.bandwidth);
  const videoVariants = variants.filter((v) => v.width && v.height);

  return {
    kind: 'dash-mpd',
    streamType: isLive ? 'DASH Live' : 'DASH VOD',
    isLive,
    variantCount: variants.length,
    maxResolution: videoVariants[0]?.resolutionLabel || 'Unknown',
    maxBitrate: variants[0]?.bitrateLabel || '—',
    videoCodecs: [...new Set(variants.flatMap((v) => v.videoCodecs.map((c) => c.badge)))],
    audioCodecs: [...new Set(variants.flatMap((v) => v.audioCodecs.map((c) => c.badge)))],
    variants,
    baseUrl
  };
}
