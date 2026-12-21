import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyStreamUrl,
  parseStreamManifest,
  describeCodec,
  formatBitrate
} from '../src/hls-parser.mjs';

test('classifyStreamUrl detects .m3u8, .m3u, .mpd and MIME types while ignoring media segments', () => {
  assert.deepEqual(classifyStreamUrl('https://cdn.example.com/live/master.m3u8?token=abc'), {
    format: 'HLS',
    extension: 'm3u8'
  });
  assert.deepEqual(classifyStreamUrl('https://example.org/playlist.m3u'), {
    format: 'M3U',
    extension: 'm3u'
  });
  assert.deepEqual(classifyStreamUrl('https://cdn.example.com/manifest.mpd'), {
    format: 'DASH',
    extension: 'mpd'
  });
  assert.deepEqual(
    classifyStreamUrl('https://cdn.example.com/stream/playlist', 'application/vnd.apple.mpegurl'),
    { format: 'HLS', extension: 'm3u8' }
  );
  // Segments must NEVER be classified as manifests
  assert.equal(classifyStreamUrl('https://cdn.example.com/seg-001.ts'), null);
  assert.equal(classifyStreamUrl('https://cdn.example.com/chunk.m4s'), null);
  assert.equal(classifyStreamUrl('https://cdn.example.com/video.mp4'), null);
});

test('parseStreamManifest parses HLS Master Playlist with 4K Dolby Vision, HEVC, AV1, H.264, FPS & audio/sub tracks', () => {
  const manifest = `#EXTM3U
#EXT-X-VERSION:7
#EXT-X-INDEPENDENT-SEGMENTS
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud-ec3",NAME="English Atmos",LANGUAGE="en",CHANNELS="6",DEFAULT=YES,AUTOSELECT=YES,URI="audio/en_ec3.m3u8"
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="French",LANGUAGE="fr",URI="subs/fr.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=24500000,AVERAGE-BANDWIDTH=21000000,RESOLUTION=3840x2160,FRAME-RATE=59.940,CODECS="dvh1.08.06,ec-3",VIDEO-RANGE=PQ,AUDIO="aud-ec3",SUBTITLES="subs"
video/2160p_dv.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=15000000,RESOLUTION=3840x2160,FRAME-RATE=50.000,CODECS="hev1.2.4.L153.B0,mp4a.40.2",VIDEO-RANGE=HLG,AUDIO="aud-ec3"
video/2160p_hlg.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=8500000,RESOLUTION=1920x1080,FRAME-RATE=23.976,CODECS="av01.0.08M.10,mp4a.40.2",VIDEO-RANGE=SDR
video/1080p_av1.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=4200000,RESOLUTION=1280x720,FRAME-RATE=30.000,CODECS="avc1.64001f,mp4a.40.2"
video/720p_avc.m3u8
`;

  const parsed = parseStreamManifest(manifest, 'https://media.example.org/hls/master.m3u8');
  assert.equal(parsed.kind, 'hls-master');
  assert.equal(parsed.version, 7);
  assert.equal(parsed.independentSegments, true);
  assert.equal(parsed.variantCount, 4);
  assert.equal(parsed.maxResolution, '4K UHD');
  assert.equal(parsed.audioTracks.length, 1);
  assert.equal(parsed.subtitleTracks.length, 1);

  assert.deepEqual(parsed.videoCodecs, ['Dolby Vision', 'HEVC', 'AV1', 'H.264']);
  assert.deepEqual(parsed.hdrFormats, ['Dolby Vision', 'HLG']);

  // Top variant should be 4K Dolby Vision sorted first
  assert.equal(parsed.variants[0].resolution, '3840x2160');
  assert.equal(parsed.variants[0].frameRate, 59.94);
  assert.equal(parsed.variants[0].hdrFormat, 'Dolby Vision');
  assert.equal(parsed.variants[0].uri, 'https://media.example.org/hls/video/2160p_dv.m3u8');
  assert.equal(parsed.variants[2].videoCodecs[0].badge, 'AV1');
});

test('parseStreamManifest distinguishes Live, LL-HLS Live, and VOD Media Playlists', () => {
  const vod = `#EXTM3U
#EXT-X-VERSION:6
#EXT-X-TARGETDURATION:6
#EXT-X-PLAYLIST-TYPE:VOD
#EXT-X-MAP:URI="init.mp4"
#EXTINF:6.0,
seg1.m4s
#EXTINF:5.5,
seg2.m4s
#EXT-X-ENDLIST`;

  const vodRes = parseStreamManifest(vod);
  assert.equal(vodRes.kind, 'hls-media');
  assert.equal(vodRes.streamType, 'VOD');
  assert.equal(vodRes.isLive, false);
  assert.equal(vodRes.segmentContainer, 'fMP4 (CMAF)');
  assert.equal(vodRes.segmentCount, 2);
  assert.equal(vodRes.totalDurationSec, 11.5);

  const live = `#EXTM3U
#EXT-X-VERSION:9
#EXT-X-SERVER-CONTROL:CAN-BLOCK-RELOAD=YES,PART-HOLD-BACK=1.0
#EXT-X-TARGETDURATION:4
#EXT-X-MEDIA-SEQUENCE:1042
#EXT-X-PART:DURATION=0.5,URI="part1.m4s"
#EXTINF:4.0,
seg1042.ts`;

  const liveRes = parseStreamManifest(live);
  assert.equal(liveRes.kind, 'hls-media');
  assert.equal(liveRes.streamType, 'LL-HLS Live');
  assert.equal(liveRes.isLive, true);
  assert.equal(liveRes.isLowLatency, true);
});

test('parseStreamManifest parses DASH MPD XML and M3U playlists', () => {
  const mpd = `<?xml version="1.0" encoding="utf-8"?>
<MPD type="dynamic" mediaPresentationDuration="PT0H10M0S">
  <Period>
    <AdaptationSet mimeType="video/mp4">
      <Representation id="1" width="3840" height="2160" bandwidth="18000000" frameRate="60000/1001" codecs="hev1.2.4.L153.B0"/>
      <Representation id="2" width="1920" height="1080" bandwidth="6000000" frameRate="30" codecs="avc1.640028"/>
    </AdaptationSet>
  </Period>
</MPD>`;

  const dash = parseStreamManifest(mpd);
  assert.equal(dash.kind, 'dash-mpd');
  assert.equal(dash.streamType, 'DASH Live');
  assert.equal(dash.maxResolution, '4K UHD');
  assert.equal(dash.variants[0].frameRate, 59.94);

  assert.equal(describeCodec('av01.0.08M.10').badge, 'AV1');
  assert.equal(formatBitrate(18_000_000), '18.00 Mbps');
});
