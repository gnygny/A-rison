import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bpmDistance,
  buildSmartBpmPlaylist,
  collectFolderTrackIds,
  computeAutoGainDb,
  computeBeatSyncRatio,
  computeEqCurveDb,
  deduplicateStations,
  detectAudioFormat,
  filterImportableAudioFiles,
  formatAudioQuality,
  formatDuration,
  groupStationsBy,
  isStrictSupportedAudioFile,
  normalizeStreamUrl,
  parseStationsCsv,
  parseStationsJson,
  parseStationsM3u,
  projectLatLngToFlatMap,
  projectLatLngToGlobe,
  removeTracksFromPlayerState,
  reorderList,
  sanitizeUniqueStations,
  sortAndFilterTracks,
  validateStationInput,
} from './audioLogic';
import {
  analyzeAudioMetadata,
  buildCoverCacheKey,
  clearCoverCache,
  extractFlacCover,
  extractId3v2Cover,
  getCachedCover,
  NEUTRAL_COVER_DATA_URI,
  resolveTrackMetadataAndCover,
  resolveTrackMetadataAndCoverFromBytes,
  setCachedCover,
} from './coverArt';
import {
  buildAndroidDefaultDrives,
  buildAndroidDefaultFolders,
  DEFAULT_ANDROID_DOWNLOAD_PATH,
  isAndroidRuntime,
  mapTrackPathsForAndroid,
} from './localFsBridge';
import { decryptLovedTracksVault, encryptLovedTracksVault } from './pqCrypto';
import {
  balanceStationsByCountry,
  buildRadioBrowserSearchQuery,
  mapRadioBrowserRecords,
  pickPrimaryRadioBrowserGenre,
} from './radioBrowser';
import { matchCountryFeature, WORLD_BORDERS, WORLD_COUNTRIES } from './worldAtlasGeo';
import { COLOR_THEMES } from '../data/themes';
import {
  ALL_INITIAL_STATIONS,
  DEFAULT_EQ_BANDS,
  INITIAL_FOLDERS,
  INITIAL_HAM_STATIONS,
  INITIAL_PLAYLISTS,
  INITIAL_RADIO_STATIONS,
  INITIAL_TRACKS,
} from '../data/seedData';

test('formatDuration formats seconds into tabular mm:ss and h:mm:ss', () => {
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(65), '01:05');
  assert.equal(formatDuration(3661), '1:01:01');
  assert.equal(formatDuration(-5), '00:00');
});

test('bpmDistance accounts for direct and double/half time harmony', () => {
  assert.equal(bpmDistance(120, 124), 4);
  assert.equal(bpmDistance(128, 64), 0);
  assert.equal(bpmDistance(70, 140), 0);
});

test('buildSmartBpmPlaylist preserves all tracks and minimizes tempo jumps', () => {
  const ordered = buildSmartBpmPlaylist(INITIAL_TRACKS, 2); // start at 88 BPM Ambient
  assert.equal(ordered.length, INITIAL_TRACKS.length);
  const ids = new Set(ordered.map((t) => t.id));
  assert.equal(ids.size, INITIAL_TRACKS.length);
  // First track should be seedIndex=2 (88 BPM) and next should be close in BPM (96 BPM)
  assert.equal(ordered[0].bpm, 88);
  assert.ok(Math.abs(ordered[1].bpm - ordered[0].bpm) <= 12);
});

test('computeBeatSyncRatio clamps DJ pitch shift to +/- 8%', () => {
  assert.equal(computeBeatSyncRatio(124, 124), 1);
  assert.equal(computeBeatSyncRatio(126, 120), 1.05);
  assert.equal(computeBeatSyncRatio(140, 100), 1.08); // clamped max
  assert.equal(computeBeatSyncRatio(90, 120), 0.92); // clamped min
});

test('reorderList moves dragged item cleanly without mutating original', () => {
  const src = ['a', 'b', 'c', 'd'];
  const moved = reorderList(src, 0, 2);
  assert.deepEqual(moved, ['b', 'c', 'a', 'd']);
  assert.deepEqual(src, ['a', 'b', 'c', 'd']);
});

test('computeEqCurveDb calculates flat bypass and peak boost accurately', () => {
  const boosted = DEFAULT_EQ_BANDS.map((b) =>
    b.frequency === 1000 ? { ...b, gain: 6 } : b
  );
  assert.equal(computeEqCurveDb(1000, boosted, 2, true), 0); // bypassed
  const at1k = computeEqCurveDb(1000, boosted, 1, false);
  assert.ok(at1k > 6.5 && at1k <= 7.1, `Expected ~7 dB at 1kHz, got ${at1k}`);
});

test('projectLatLngToGlobe places front-facing point at center and hides back side', () => {
  const front = projectLatLngToGlobe(0, 0, 0, 0, 200, 300, 300);
  assert.equal(front.visible, true);
  assert.ok(Math.abs(front.x - 300) < 0.01);
  assert.ok(Math.abs(front.y - 300) < 0.01);

  const back = projectLatLngToGlobe(0, 180, 0, 0, 200, 300, 300);
  assert.equal(back.visible, false);
});

test('projectLatLngToFlatMap applies pan, zoom, and 90-degree rotation accurately', () => {
  const unrotated = projectLatLngToFlatMap(0, 90, 1000, 500, 0, 0, 1, 0);
  assert.ok(unrotated.x > 500 && Math.abs(unrotated.y - 250) < 0.01);

  const rotated90 = projectLatLngToFlatMap(0, 90, 1000, 500, 20, -10, 2, 90);
  // After 90deg clockwise rotation, +X moves to +Y
  assert.ok(Math.abs(rotated90.x - 520) < 0.01);
  assert.ok(rotated90.y > 240);
});

test('groupStationsBy organizes OpenStations by country, style, and language', () => {
  const byCountry = groupStationsBy(INITIAL_RADIO_STATIONS, 'country');
  const byStyle = groupStationsBy(INITIAL_RADIO_STATIONS, 'style');
  const byLang = groupStationsBy(INITIAL_RADIO_STATIONS, 'language');
  assert.ok(byCountry.length >= 15);
  assert.ok(byStyle.some((g) => g.key === 'Jazz'));
  assert.ok(byLang.some((g) => g.key === 'fr'));
});

test('validateStationInput rejects missing fields and invalid URLs', () => {
  const bad = validateStationInput({
    name: '',
    streamURL: 'ftp://invalid',
    country: '',
    countryName: '',
    city: '',
    genre: '',
    language: 'en',
    languageName: 'English',
    bitrate: 4,
    codec: 'MP3',
    lat: 120,
    lng: 0,
    homepage: '',
  });
  assert.ok(bad.name);
  assert.ok(bad.streamURL);
  assert.ok(bad.genre);
  assert.ok(bad.lat);
  assert.ok(bad.bitrate);

  const good = validateStationInput({
    name: 'Test Icecast',
    streamURL: 'https://ice1.somafm.com/groovesalad-128-mp3',
    country: 'FR',
    countryName: 'France',
    city: 'Paris',
    genre: 'Ambient',
    language: 'fr',
    languageName: 'French',
    bitrate: 192,
    codec: 'MP3',
    lat: 48.85,
    lng: 2.35,
    homepage: 'https://example.org',
  });
  assert.equal(Object.keys(good).length, 0);
});

test('detectAudioFormat identifies FLAC, OGG Vorbis, MP3, and WAV', () => {
  assert.equal(detectAudioFormat('master.flac'), 'FLAC');
  assert.equal(detectAudioFormat('track.ogg'), 'OGG');
  assert.equal(detectAudioFormat('mix.mp3'), 'MP3');
  assert.equal(detectAudioFormat('studio.wav'), 'WAV');
  assert.equal(detectAudioFormat('notes.txt'), null);
});

test('formatAudioQuality formats Hi-Res Lossless, Lossless, and MP3 with KBPS', () => {
  const flac24 = formatAudioQuality({
    format: 'FLAC',
    bitrateKbps: 2840,
    bitDepth: 24,
    sampleRateHz: 96000,
  });
  assert.equal(flac24.tier, 'Hi-Res Lossless');
  assert.match(flac24.compact, /2840 kbps/);
  assert.match(flac24.detailed, /96\.0 kHz/);

  const mp3 = formatAudioQuality({
    format: 'MP3',
    bitrateKbps: 320,
    sampleRateHz: 44100,
  });
  assert.equal(mp3.tier, 'High Quality');
  assert.equal(mp3.compact, 'MP3 · 320 kbps');
});

test('parseStationsJson and parseStationsCsv import Broadcast and HAM catalogs cleanly', () => {
  const jsonRes = parseStationsJson(
    JSON.stringify([
      {
        name: 'Zurich Deep FM',
        streamURL: 'https://ice.zurich.ch/deep.mp3',
        genre: 'Deep House',
        country: 'CH',
        language: 'de',
        bitrate: 320,
        codec: 'MP3',
      },
    ])
  );
  assert.equal(jsonRes.stations.length, 1);
  assert.equal(jsonRes.stations[0].bitrate, 320);
  assert.equal(jsonRes.stations[0].category, 'broadcast');

  const csvRes = parseStationsCsv(
    'name,streamURL,genre,country,language,bitrate,codec,city,callsign,frequencyMhz,modulation\n"Paris HAM Relay",https://sdr.paris.fr/f5zgy.mp3,20m HF,FR,fr,64,MP3,Paris,F5ZGY,14.230 MHz,USB',
    'ham'
  );
  assert.equal(csvRes.stations.length, 1);
  assert.equal(csvRes.stations[0].category, 'ham');
  assert.equal(csvRes.stations[0].callsign, 'F5ZGY');
  assert.equal(csvRes.stations[0].frequencyMhz, '14.230 MHz');
  assert.equal(csvRes.stations[0].modulation, 'USB');
});

test('40 distinct color themes are registered', () => {
  assert.equal(COLOR_THEMES.length, 40);
  assert.equal(new Set(COLOR_THEMES.map((t) => t.id)).size, 40);
});

test('extractId3v2Cover extracts embedded APIC image payload from MP3 binary header', () => {
  const mime = Array.from('image/jpeg').map((c) => c.charCodeAt(0));
  const payload = [0xff, 0xd8, 0xff, 0xe0];
  const apicBody = [0x00, ...mime, 0x00, 0x03, 0x00, ...payload];
  const frameLen = apicBody.length;
  const tagLen = 10 + frameLen;
  const bytes = new Uint8Array([
    0x49, 0x44, 0x33, 0x03, 0x00, 0x00,
    0x00, 0x00, 0x00, tagLen,
    0x41, 0x50, 0x49, 0x43, // APIC
    0x00, 0x00, 0x00, frameLen,
    0x00, 0x00,
    ...apicBody,
  ]);
  const pic = extractId3v2Cover(bytes);
  assert.ok(pic);
  assert.equal(pic.mime, 'image/jpeg');
  assert.deepEqual(Array.from(pic.bytes), payload);
});

test('extractFlacCover extracts embedded METADATA_BLOCK_PICTURE block type 6', () => {
  const mime = Array.from('image/png').map((c) => c.charCodeAt(0));
  const img = [0x89, 0x50, 0x4e, 0x47];
  const picBlock = [
    0, 0, 0, 3,
    0, 0, 0, mime.length, ...mime,
    0, 0, 0, 0,
    0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 24, 0, 0, 0, 0,
    0, 0, 0, img.length, ...img,
  ];
  const blen = picBlock.length;
  const flacBytes = new Uint8Array([
    0x66, 0x4c, 0x61, 0x43,
    0x80 | 6,
    (blen >> 16) & 0xff, (blen >> 8) & 0xff, blen & 0xff,
    ...picBlock,
  ]);
  const pic = extractFlacCover(flacBytes);
  assert.ok(pic);
  assert.equal(pic.mime, 'image/png');
  assert.deepEqual(Array.from(pic.bytes), img);
});

test('computeAutoGainDb normalizes quiet and loud tracks safely to -14 LUFS', () => {
  assert.equal(computeAutoGainDb(-18.4, -14), 4.4);
  assert.equal(computeAutoGainDb(-8.6, -14), -5.4);
  assert.equal(computeAutoGainDb(-34, -14), 12); // clamped max
  assert.equal(computeAutoGainDb(2, -14), -12); // clamped min
});

test('sortAndFilterTracks filters by query and sorts by artist, album, and track title', () => {
  const byArtist = sortAndFilterTracks(INITIAL_TRACKS, '', 'artist');
  assert.equal(byArtist[0].artist, 'Fjord Acoustic');

  const byAlbum = sortAndFilterTracks(INITIAL_TRACKS, '', 'album');
  assert.equal(byAlbum[0].album, 'Analog Horizon');

  const byTitle = sortAndFilterTracks(INITIAL_TRACKS, '', 'title');
  assert.equal(byTitle[0].title, 'Basalt Tide (Live Master)');

  const searched = sortAndFilterTracks(INITIAL_TRACKS, 'Shinjuku', 'title');
  assert.equal(searched.length, 1);
  assert.equal(searched[0].id, 'trk-04');
});

test('deduplicateStations blocks duplicate stream URLs and duplicate name+country entries', () => {
  assert.equal(
    normalizeStreamUrl('HTTPS://WWW.Ice1.SomaFM.com:443/groovesalad-128-mp3/'),
    'https://ice1.somafm.com/groovesalad-128-mp3'
  );
  const incoming = [
    { ...INITIAL_RADIO_STATIONS[0], id: 'dup-url', streamURL: 'https://ice1.somafm.com/groovesalad-128-mp3/' },
    { ...INITIAL_HAM_STATIONS[0], id: 'ham-unique-1' },
    { ...INITIAL_HAM_STATIONS[0], id: 'ham-dup-in-batch' },
  ];
  const res = deduplicateStations(incoming, INITIAL_RADIO_STATIONS);
  assert.equal(res.added.length, 1);
  assert.equal(res.skippedCount, 2);
  assert.equal(res.added[0].category, 'ham');
});

test('encryptLovedTracksVault & decryptLovedTracksVault enforce AES-256-GCM integrity and PQ envelope', async () => {
  const loved = [INITIAL_TRACKS[0], INITIAL_TRACKS[3]];
  const secret = 'test-quantum-safe-passphrase-256bit';
  const stationsToSave = [INITIAL_RADIO_STATIONS[0], INITIAL_HAM_STATIONS[0]];
  const env = await encryptLovedTracksVault(['trk-01', 'trk-04'], loved, secret, stationsToSave);
  assert.equal(env.format, 'SONOR-PQ-VAULT-V1');
  assert.equal(env.cipher, 'AES-256-GCM');
  assert.equal(env.kdf, 'PBKDF2-HMAC-SHA-512');
  assert.equal(env.quantumSecurityBits, 128);
  assert.equal(env.trackCount, 2);
  assert.equal(env.stationCount, 2);

  const decrypted = await decryptLovedTracksVault(env, secret);
  assert.deepEqual(decrypted.lovedTrackIds, ['trk-01', 'trk-04']);
  assert.equal(decrypted.tracks.length, 2);
  assert.equal(decrypted.radioStations?.length, 2);
  assert.equal(decrypted.radioStations?.[0].name, INITIAL_RADIO_STATIONS[0].name);
  assert.equal(decrypted.radioStations?.[1].category, 'ham');
  assert.equal(decrypted.radioStations?.[1].callsign, INITIAL_HAM_STATIONS[0].callsign);

  // Wrong passphrase must fail authentication
  await assert.rejects(() => decryptLovedTracksVault(env, 'wrong-passphrase'));
});

test('encryptLovedTracksVault strips unsafe non-HTTP(S) radio stream URLs', async () => {
  const secret = 'radio-url-guard-secret-256bit';
  const unsafeStation = {
    ...INITIAL_RADIO_STATIONS[0],
    id: 'bad-proto',
    streamURL: 'javascript:alert(1)',
  };
  const env = await encryptLovedTracksVault([], [], secret, [
    INITIAL_RADIO_STATIONS[0],
    unsafeStation,
    INITIAL_HAM_STATIONS[0],
  ]);
  assert.equal(env.stationCount, 2);
  const decrypted = await decryptLovedTracksVault(env, secret);
  assert.equal(decrypted.radioStations?.length, 2);
  assert.ok(decrypted.radioStations?.every((s) => s.streamURL.startsWith('https://')));
});

test('parseStationsJson deeply analyzes nested custom JSON, GeoJSON, keyed maps, and NDJSON', () => {
  // 1. Nested custom wrapper with Radio-Browser style aliases + nested streams array
  const nestedJson = JSON.stringify({
    meta: { version: 2 },
    payload: {
      channels: [
        {
          title: 'FIP Electro Custom',
          url_resolved: 'https://icecast.radiofrance.fr/fipelectro-hifi.aac',
          countrycode: 'FR',
          tags: 'Electronic, Chill',
          geo_lat: 48.8566,
          geo_long: 2.3522,
          bitrate: '192 kbps',
        },
        {
          station_name: 'HB9GL Alpine Relay',
          streams: [{ url: 'https://sdr.hb9gl.ch/2m.mp3' }],
          country: 'Switzerland',
          call_sign: 'HB9GL',
          freq: '145.775 MHz',
          mode: 'FM',
          qth: 'Glarus',
        },
        {
          title: 'Invalid Entry Without Stream',
          country: 'US',
        },
      ],
    },
  });
  const nestedRes = parseStationsJson(nestedJson, 'broadcast');
  assert.equal(nestedRes.stations.length, 2);
  assert.equal(nestedRes.analysis?.totalRecords, 3);
  assert.equal(nestedRes.analysis?.skippedInvalidCount, 1);
  assert.match(nestedRes.analysis?.detectedStructure ?? '', /Nested JSON/i);
  assert.equal(nestedRes.stations[0].codec, 'AAC');
  assert.equal(nestedRes.stations[0].bitrate, 192);
  assert.equal(nestedRes.stations[0].genre, 'Electronic / Chill');
  assert.equal(nestedRes.stations[1].category, 'ham');
  assert.equal(nestedRes.stations[1].callsign, 'HB9GL');
  assert.equal(nestedRes.stations[1].city, 'Glarus');

  // 2. GeoJSON FeatureCollection with [lng, lat]
  const geoJson = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [139.6917, 35.6895] },
        properties: {
          name: 'Tokyo Shibuya Stream',
          listen_url: 'https://stream.shibuya.jp/live.flac',
          country: 'JP',
          genre: 'Ambient',
        },
      },
    ],
  });
  const geoRes = parseStationsJson(geoJson);
  assert.equal(geoRes.stations.length, 1);
  assert.equal(geoRes.analysis?.detectedStructure, 'GeoJSON FeatureCollection');
  assert.equal(geoRes.stations[0].codec, 'FLAC');
  assert.ok(Math.abs(geoRes.stations[0].lat - 35.6895) < 0.001);
  assert.ok(Math.abs(geoRes.stations[0].lng - 139.6917) < 0.001);

  // 3. Keyed object map
  const mapJson = JSON.stringify({
    'ch-1': { name: 'Nordic Ambient', stream: 'https://nordic.fm/live.ogg', country: 'NO' },
    'ch-2': { name: 'Berlin Dub', stream: 'https://dub.berlin/live.mp3', country: 'DE' },
  });
  const mapRes = parseStationsJson(mapJson);
  assert.equal(mapRes.stations.length, 2);
  assert.equal(mapRes.analysis?.detectedStructure, 'Keyed JSON Object Map');

  // 4. NDJSON
  const ndjson = [
    JSON.stringify({ name: 'Line One Radio', url: 'https://one.example.org/a.mp3', country: 'US' }),
    JSON.stringify({ name: 'Line Two Radio', url: 'https://two.example.org/b.ogg', country: 'CA' }),
  ].join('\n');
  const ndRes = parseStationsJson(ndjson);
  assert.equal(ndRes.stations.length, 2);
  assert.equal(ndRes.analysis?.detectedStructure, 'NDJSON (JSON Lines)');
});

test('parseStationsCsv auto-detects semicolon and tab delimiters with custom column aliases', () => {
  const semiCsv = [
    '# Custom European radio export',
    'title;url_resolved;tags;countrycode;qth;bitrate;call_sign;freq',
    '"Lyon Jazz Club";https://stream.lyonjazz.fr/live.mp3;Jazz;FR;Lyon;256;;',
    '"F5ZGY Beacon";https://sdr.f5zgy.fr/2m.mp3;2m VHF;FR;Grenoble;64;F5ZGY;145.650 MHz',
  ].join('\n');
  const res = parseStationsCsv(semiCsv, 'broadcast');
  assert.equal(res.stations.length, 2);
  assert.equal(res.analysis?.detectedStructure, 'CSV (semicolon-delimited)');
  assert.equal(res.stations[0].city, 'Lyon');
  assert.equal(res.stations[0].bitrate, 256);
  assert.equal(res.stations[1].category, 'ham');
  assert.equal(res.stations[1].callsign, 'F5ZGY');
});

test('deduplicateStations and sanitizeUniqueStations prevent duplicate React keys on same station ID', () => {
  const existing = INITIAL_RADIO_STATIONS;
  // Simulate OpenStations remote sync returning same IDs with different mirror URLs & names
  const collidingIncoming = [
    {
      ...existing.find((s) => s.id === 'somafm-drone-zone')!,
      name: 'SomaFM: Drone Zone (Mirror)',
      streamURL: 'https://ice2.somafm.com/dronezone-256-mp3',
    },
    {
      ...existing.find((s) => s.id === 'kexp-seattle')!,
      name: 'KEXP 90.3 FM',
      streamURL: 'https://kexp.streamguys1.com/kexp160.aac',
    },
  ];

  const dedup = deduplicateStations(collidingIncoming, existing);
  assert.equal(dedup.added.length, 0);
  assert.equal(dedup.skippedCount, 2);

  // Also verify already-corrupted persisted catalogs are healed cleanly
  const corrupted = [...existing, ...collidingIncoming];
  const healed = sanitizeUniqueStations(corrupted);
  const uniqueIds = new Set(healed.map((s) => s.id));
  assert.equal(uniqueIds.size, healed.length);
  assert.equal(healed.filter((s) => s.id === 'somafm-drone-zone').length, 1);
  assert.equal(healed.filter((s) => s.id === 'kexp-seattle').length, 1);
});

test('mapRadioBrowserRecords filters broken/HLS streams, preserves geo coords, and avoids http/https duplicates', () => {
  const mapped = mapRadioBrowserRecords([
    {
      stationuuid: 'uuid-1',
      name: 'Radio Meuh Alpine Live',
      url: 'http://radiomeuh.example.fr/midfi.mp3',
      url_resolved: 'https://radiomeuh.example.fr/hifi.aac',
      country: 'France',
      countrycode: 'FR',
      state: 'Paris',
      language: 'french',
      languagecodes: 'fr',
      tags: 'eclectic, jazz, electronic',
      codec: 'AAC',
      bitrate: 192,
      hls: 0,
      lastcheckok: 1,
      geo_lat: 48.8566,
      geo_long: 2.3522,
    },
    {
      stationuuid: 'uuid-broken',
      name: 'Offline Stream',
      url_resolved: 'https://offline.example.org/stream.mp3',
      lastcheckok: 0,
      hls: 0,
    },
    {
      stationuuid: 'uuid-hls',
      name: 'HLS Only Stream',
      url_resolved: 'https://hls.example.org/live.m3u8',
      lastcheckok: 1,
      hls: 1,
    },
    {
      stationuuid: 'uuid-dup-http',
      name: 'SomaFM Groove Salad HTTP Mirror',
      url_resolved: 'http://ice1.somafm.com/groovesalad-128-mp3',
      country: 'United States',
      countrycode: 'US',
      codec: 'MP3',
      bitrate: 128,
      hls: 0,
      lastcheckok: 1,
    },
  ]);

  // Offline and HLS streams must be excluded
  assert.equal(mapped.length, 2);
  assert.equal(mapped[0].id, 'rb-uuid-1');
  assert.equal(mapped[0].genre, 'Eclectic');
  assert.equal(mapped[0].city, 'Paris');
  assert.ok(Math.abs(mapped[0].lat - 48.8566) < 0.001);

  // Merging into INITIAL_RADIO_STATIONS must block the http:// duplicate of https://ice1.somafm.com/groovesalad-128-mp3
  const dedup = deduplicateStations(mapped, INITIAL_RADIO_STATIONS);
  assert.equal(dedup.added.length, 1);
  assert.equal(dedup.skippedCount, 1);
  assert.equal(dedup.added[0].id, 'rb-uuid-1');
});

test('Natural Earth 1:50m world atlas loads 240+ countries, internal borders, and ISO country matching', () => {
  assert.ok(WORLD_COUNTRIES.length >= 240, `Expected >=240 countries, got ${WORLD_COUNTRIES.length}`);
  assert.ok(WORLD_BORDERS.coordinates.length > 100);
  assert.equal(matchCountryFeature('France', 'FR')?.name, 'France');
  assert.equal(matchCountryFeature('United States', 'US')?.name, 'United States of America');
  assert.equal(matchCountryFeature('Switzerland', 'CH')?.name, 'Switzerland');
  assert.equal(matchCountryFeature('Japan', 'JP')?.name, 'Japan');
});

test('fi1.api.radio-browser.info helpers skip numeric tags, build search queries, and balance countries', () => {
  assert.equal(
    pickPrimaryRadioBrowserGenre('1930,1940,hd,mp3,jazz,lounge'),
    'Jazz'
  );
  const qs = buildRadioBrowserSearchQuery({
    name: 'FIP',
    countrycode: 'fr',
    tag: 'Jazz',
    codec: 'flac',
    bitrateMin: 256,
    order: 'bitrate',
    limit: 25,
    httpsOnly: true,
    hasGeoInfo: true,
  });
  assert.match(qs, /order=bitrate/);
  assert.match(qs, /countrycode=FR/);
  assert.match(qs, /codec=FLAC/);
  assert.match(qs, /bitrateMin=256/);
  assert.match(qs, /is_https=true/);
  assert.match(qs, /has_geo_info=true/);

  // Country balancing caps broadcast spam per country while preserving HAM stations
  const spam = Array.from({ length: 10 }, (_, i) => ({
    ...INITIAL_RADIO_STATIONS[0],
    id: `dz-${i}`,
    name: `Local ${i}`,
    streamURL: `https://dz${i}.example.org/live.mp3`,
    country: 'DZ',
    category: 'broadcast' as const,
  }));
  const balanced = balanceStationsByCountry([...spam, ...INITIAL_HAM_STATIONS.slice(0, 2)], 4);
  assert.equal(balanced.filter((s) => s.country === 'DZ').length, 4);
  assert.equal(balanced.filter((s) => s.category === 'ham').length, 2);
});

test('filterImportableAudioFiles strictly imports only FLAC/OGG/MP3/WAV and enforces includeSubfolders', () => {
  assert.equal(isStrictSupportedAudioFile('song.flac'), true);
  assert.equal(isStrictSupportedAudioFile('song.ogg'), true);
  assert.equal(isStrictSupportedAudioFile('song.mp3'), true);
  assert.equal(isStrictSupportedAudioFile('song.wav'), true);
  assert.equal(isStrictSupportedAudioFile('song.m4a'), false);
  assert.equal(isStrictSupportedAudioFile('cover.jpg'), false);
  assert.equal(isStrictSupportedAudioFile('readme.txt'), false);

  const mockDirFiles = [
    { name: '01_root.flac', webkitRelativePath: 'Album/01_root.flac' },
    { name: '02_root.mp3', webkitRelativePath: 'Album/02_root.mp3' },
    { name: 'cover.png', webkitRelativePath: 'Album/cover.png' },
    { name: '03_sub.ogg', webkitRelativePath: 'Album/Bonus/03_sub.ogg' },
    { name: '04_deep.wav', webkitRelativePath: 'Album/Bonus/Live/04_deep.wav' },
    { name: 'video.mp4', webkitRelativePath: 'Album/Bonus/video.mp4' },
  ];

  const topOnly = filterImportableAudioFiles(mockDirFiles, false);
  assert.deepEqual(
    topOnly.map((f) => f.name),
    ['01_root.flac', '02_root.mp3']
  );

  const withSubs = filterImportableAudioFiles(mockDirFiles, true);
  assert.deepEqual(
    withSubs.map((f) => f.name),
    ['01_root.flac', '02_root.mp3', '03_sub.ogg', '04_deep.wav']
  );
});

test('collectFolderTrackIds respects includeSubfolders toggle on directory tree', () => {
  const withoutSubs = collectFolderTrackIds(INITIAL_FOLDERS, ['dir-root'], false);
  assert.deepEqual(withoutSubs, ['trk-06']);

  const withSubs = collectFolderTrackIds(INITIAL_FOLDERS, ['dir-root'], true);
  assert.ok(withSubs.includes('trk-06'));
  assert.ok(withSubs.includes('trk-01'));
  assert.ok(withSubs.includes('trk-02'));
  assert.ok(withSubs.includes('trk-04'));
});

test('removeTracksFromPlayerState removes single and multiple tracks cleanly from player and playlists only', () => {
  const tracksMap = Object.fromEntries(INITIAL_TRACKS.map((t) => [t.id, t]));
  const res = removeTracksFromPlayerState(
    tracksMap,
    INITIAL_PLAYLISTS,
    ['trk-01', 'trk-02', 'trk-03'],
    ['trk-01', 'trk-05']
  );
  assert.equal(res.removedCount, 2);
  assert.equal(res.tracksById['trk-01'], undefined);
  assert.equal(res.tracksById['trk-05'], undefined);
  assert.ok(res.tracksById['trk-02']);
  assert.ok(res.playlists.every((pl) => !pl.trackIds.includes('trk-01') && !pl.trackIds.includes('trk-05')));
  assert.deepEqual(res.lovedTrackIds, ['trk-02', 'trk-03']);
});

test('ALL_INITIAL_STATIONS bundles 80+ pre-loaded unique Broadcast and HAM stations with zero duplicate keys', () => {
  assert.ok(
    ALL_INITIAL_STATIONS.length >= 80,
    `Expected >=80 pre-loaded stations, got ${ALL_INITIAL_STATIONS.length}`
  );
  const idSet = new Set(ALL_INITIAL_STATIONS.map((s) => s.id.toLowerCase()));
  assert.equal(idSet.size, ALL_INITIAL_STATIONS.length);
  assert.ok(ALL_INITIAL_STATIONS.filter((s) => s.category === 'ham').length >= 15);
  assert.ok(ALL_INITIAL_STATIONS.filter((s) => s.category !== 'ham').length >= 60);
});

test('parseStationsM3u parses Extended #EXTM3U, #EXTINF attributes, #EXTGRP, HAM repeaters, and skips non-HTTP lines', () => {
  const m3u = [
    '#EXTM3U',
    '#EXTINF:-1 tvg-id="tsf-1" tvg-country="FR" tvg-language="French" group-title="Jazz, Swing" bitrate="192" codec="AAC",TSF Jazz, Paris',
    '#EXTVLCOPT:network-caching=1000',
    'https://tsfjazz.example.fr/live-hifi.aac',
    '#EXTINF:-1,Nordic Ambient Radio (320k OGG)',
    '#EXTGRP:Ambient',
    'https://nordic.example.no/ambient.ogg',
    '#EXTINF:-1 callsign="HB9GL" freq="145.775 MHz" mode="FM" tvg-country="CH" city="Glarus" group-title="2m VHF Repeater",HB9GL Alpine Relay',
    'https://sdr.hb9gl.example.ch/2m.mp3',
    '#EXTINF:240,Local Music File Should Be Skipped',
    '/home/user/Music/local-song.flac',
  ].join('\n');

  const res = parseStationsM3u(m3u, 'broadcast');
  assert.equal(res.error, undefined);
  assert.equal(res.stations.length, 3);
  assert.equal(res.analysis?.detectedStructure, 'Extended M3U (#EXTM3U)');
  assert.equal(res.analysis?.totalRecords, 4);
  assert.equal(res.analysis?.skippedInvalidCount, 1);
  assert.equal(res.analysis?.broadcastCount, 2);
  assert.equal(res.analysis?.hamCount, 1);

  assert.equal(res.stations[0].name, 'TSF Jazz, Paris');
  assert.equal(res.stations[0].country, 'FR');
  assert.equal(res.stations[0].codec, 'AAC');
  assert.equal(res.stations[0].bitrate, 192);
  assert.equal(res.stations[0].genre, 'Jazz / Swing');

  assert.equal(res.stations[1].genre, 'Ambient');
  assert.equal(res.stations[1].bitrate, 320);
  assert.equal(res.stations[1].codec, 'OGG');

  assert.equal(res.stations[2].category, 'ham');
  assert.equal(res.stations[2].callsign, 'HB9GL');
  assert.equal(res.stations[2].frequencyMhz, '145.775 MHz');
  assert.equal(res.stations[2].city, 'Glarus');
});

test('parseStationsM3u handles plain URL M3U lists, deduplication, and local-only M3U errors', () => {
  const plainM3u = [
    'https://ice1.somafm.com/groovesalad-128-mp3',
    'https://custom.example.org/jazz-256.flac',
  ].join('\n');

  const res = parseStationsM3u(plainM3u, 'broadcast');
  assert.equal(res.stations.length, 2);
  assert.equal(res.analysis?.detectedStructure, 'Plain M3U URL List');
  assert.equal(res.stations[1].codec, 'FLAC');

  const dedup = deduplicateStations(res.stations, INITIAL_RADIO_STATIONS);
  assert.equal(dedup.added.length, 1);
  assert.equal(dedup.skippedCount, 1);
  assert.equal(dedup.added[0].streamURL, 'https://custom.example.org/jazz-256.flac');

  const localOnly = parseStationsM3u('#EXTM3U\n#EXTINF:180,Track 1\nC:\\Music\\track1.mp3');
  assert.equal(localOnly.stations.length, 0);
  assert.match(localOnly.error ?? '', /No valid http\/https/i);
});

test('analyzeAudioMetadata parses ID3v2 tags, FLAC Vorbis comments, and filename fallback', () => {
  const encodeId3Frame = (id: string, text: string): number[] => {
    const payload = [0x03, ...Array.from(new TextEncoder().encode(text))];
    const len = payload.length;
    return [
      ...Array.from(id).map((c) => c.charCodeAt(0)),
      (len >> 24) & 0xff,
      (len >> 16) & 0xff,
      (len >> 8) & 0xff,
      len & 0xff,
      0x00,
      0x00,
      ...payload,
    ];
  };

  const frames = [
    ...encodeId3Frame('TIT2', 'Midnight Sun'),
    ...encodeId3Frame('TPE1', 'Kora Ensemble'),
    ...encodeId3Frame('TALB', 'Polar Echoes'),
    ...encodeId3Frame('TCON', '(17)Ambient'),
    ...encodeId3Frame('TBPM', '118'),
  ];
  const tagSize = frames.length;
  const id3Bytes = new Uint8Array([
    0x49, 0x44, 0x33, 0x03, 0x00, 0x00,
    (tagSize >> 21) & 0x7f,
    (tagSize >> 14) & 0x7f,
    (tagSize >> 7) & 0x7f,
    tagSize & 0x7f,
    ...frames,
  ]);

  const id3Meta = analyzeAudioMetadata(id3Bytes, 'fallback.mp3');
  assert.equal(id3Meta.title, 'Midnight Sun');
  assert.equal(id3Meta.artist, 'Kora Ensemble');
  assert.equal(id3Meta.album, 'Polar Echoes');
  assert.equal(id3Meta.style, 'Ambient');
  assert.equal(id3Meta.bpm, 118);

  // Build synthetic FLAC Vorbis comment block (block type 4)
  const le32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff];
  const comments = ['TITLE=Fjord Mist', 'ARTIST=Sora Duo', 'ALBUM=Northward', 'GENRE=Jazz', 'BPM=96'];
  const vcBody: number[] = [...le32(4), ...Array.from('test').map((c) => c.charCodeAt(0)), ...le32(comments.length)];
  for (const c of comments) {
    const encoded = Array.from(new TextEncoder().encode(c));
    vcBody.push(...le32(encoded.length), ...encoded);
  }
  const flacBytes = new Uint8Array([
    0x66, 0x4c, 0x61, 0x43,
    0x80 | 4,
    (vcBody.length >> 16) & 0xff,
    (vcBody.length >> 8) & 0xff,
    vcBody.length & 0xff,
    ...vcBody,
  ]);
  const flacMeta = analyzeAudioMetadata(flacBytes, 'ignored.flac');
  assert.equal(flacMeta.title, 'Fjord Mist');
  assert.equal(flacMeta.artist, 'Sora Duo');
  assert.equal(flacMeta.album, 'Northward');
  assert.equal(flacMeta.style, 'Jazz');
  assert.equal(flacMeta.bpm, 96);

  // Filename fallback when no embedded tags exist
  const nameMeta = analyzeAudioMetadata(new Uint8Array([0, 1, 2, 3]), '04 - Miles Davis - Blue in Green.flac');
  assert.equal(nameMeta.artist, 'Miles Davis');
  assert.equal(nameMeta.title, 'Blue in Green');
});

test('resolveTrackMetadataAndCover extracts embedded art, caches covers, searches online, and falls back to neutral cover', async () => {
  clearCoverCache();

  const encodeTextFrame = (id: string, text: string): number[] => {
    const payload = [0x03, ...Array.from(new TextEncoder().encode(text))];
    const len = payload.length;
    return [
      ...Array.from(id).map((c) => c.charCodeAt(0)),
      (len >> 24) & 0xff,
      (len >> 16) & 0xff,
      (len >> 8) & 0xff,
      len & 0xff,
      0x00,
      0x00,
      ...payload,
    ];
  };

  // Build ID3v2.3 with TIT2/TPE1/TALB + APIC (>64 bytes)
  const mime = Array.from('image/jpeg').map((c) => c.charCodeAt(0));
  const fakeJpeg = new Array(96).fill(0xab);
  fakeJpeg[0] = 0xff;
  fakeJpeg[1] = 0xd8;
  const apicBody = [0x00, ...mime, 0x00, 0x03, 0x00, ...fakeJpeg];
  const apicFrame = [
    0x41, 0x50, 0x49, 0x43,
    (apicBody.length >> 24) & 0xff,
    (apicBody.length >> 16) & 0xff,
    (apicBody.length >> 8) & 0xff,
    apicBody.length & 0xff,
    0x00,
    0x00,
    ...apicBody,
  ];
  const frames = [
    ...encodeTextFrame('TIT2', 'Track One'),
    ...encodeTextFrame('TPE1', 'Studio Band'),
    ...encodeTextFrame('TALB', 'Velvet Sessions'),
    ...apicFrame,
  ];
  const tagSize = frames.length;
  const mp3WithArt = new Uint8Array([
    0x49, 0x44, 0x33, 0x03, 0x00, 0x00,
    (tagSize >> 21) & 0x7f,
    (tagSize >> 14) & 0x7f,
    (tagSize >> 7) & 0x7f,
    tagSize & 0x7f,
    ...frames,
  ]);
  const fileWithArt = new File([mp3WithArt], '01_track_one.mp3', { type: 'audio/mpeg' });

  let onlineCalls = 0;
  const onlineStub = async (title: string) => {
    onlineCalls++;
    if (title === 'Online Track') return 'https://cdn.example.org/cover-600.jpg';
    return null;
  };

  // 1. Embedded cover extracted + cached
  const resEmbedded = await resolveTrackMetadataAndCover(fileWithArt, 'Fallback', undefined, {
    onlineLookupFn: onlineStub,
  });
  assert.equal(resEmbedded.coverSource, 'embedded');
  assert.ok(resEmbedded.coverUrl.startsWith('data:image/jpeg;base64,'));
  assert.equal(resEmbedded.metadata.album, 'Velvet Sessions');
  assert.equal(onlineCalls, 0);

  const albumKey = buildCoverCacheKey('Track One', 'Studio Band', 'Velvet Sessions');
  assert.equal(getCachedCover(albumKey)?.url, resEmbedded.coverUrl);

  // 2. Second track from the same album (no embedded art) hits cache without calling online lookup
  const framesNoArt = [
    ...encodeTextFrame('TIT2', 'Track Two'),
    ...encodeTextFrame('TPE1', 'Studio Band'),
    ...encodeTextFrame('TALB', 'Velvet Sessions'),
  ];
  const mp3SameAlbum = new Uint8Array([
    0x49, 0x44, 0x33, 0x03, 0x00, 0x00,
    (framesNoArt.length >> 21) & 0x7f,
    (framesNoArt.length >> 14) & 0x7f,
    (framesNoArt.length >> 7) & 0x7f,
    framesNoArt.length & 0x7f,
    ...framesNoArt,
  ]);
  const fileSameAlbum = new File([mp3SameAlbum], '02_track_two.mp3', { type: 'audio/mpeg' });
  const resCached = await resolveTrackMetadataAndCover(fileSameAlbum, 'Track Two', undefined, {
    onlineLookupFn: onlineStub,
  });
  assert.equal(resCached.coverSource, 'cached');
  assert.equal(resCached.coverUrl, resEmbedded.coverUrl);
  assert.equal(onlineCalls, 0);

  // 3. No embedded art & cache miss -> online search succeeds and caches result
  const fileOnline = new File([new Uint8Array(32)], 'Indie Artist - Online Track.mp3', {
    type: 'audio/mpeg',
  });
  const resOnline = await resolveTrackMetadataAndCover(fileOnline, 'Online Track', undefined, {
    onlineLookupFn: onlineStub,
  });
  assert.equal(resOnline.coverSource, 'internet');
  assert.equal(resOnline.coverUrl, 'https://cdn.example.org/cover-600.jpg');
  assert.equal(onlineCalls, 1);

  // 4. No embedded art, no cache, online lookup returns null -> neutral picture fallback
  const fileNeutral = new File([new Uint8Array(32)], 'Unknown Band - Obscure Demo.wav', {
    type: 'audio/wav',
  });
  const resNeutral = await resolveTrackMetadataAndCover(fileNeutral, 'Obscure Demo', undefined, {
    onlineLookupFn: onlineStub,
  });
  assert.equal(resNeutral.coverSource, 'neutral');
  assert.equal(resNeutral.coverUrl, NEUTRAL_COVER_DATA_URI);

  // Neutral cover must never pollute the cache
  setCachedCover('neutral-test', NEUTRAL_COVER_DATA_URI, 'internet');
  assert.equal(getCachedCover('neutral-test'), null);
  clearCoverCache();
});

test('Android File System Explorer replaces C:\\ and D:\\ drives with default Download folder path', () => {
  assert.equal(isAndroidRuntime('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 'localhost', undefined), true);
  assert.equal(isAndroidRuntime('Mozilla/5.0 (X11; Linux x86_64)', 'appassets.androidplatform.net', undefined), true);
  assert.equal(isAndroidRuntime('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'localhost', undefined), false);

  const drives = buildAndroidDefaultDrives();
  assert.equal(drives.length, 1);
  assert.equal(drives[0].path, DEFAULT_ANDROID_DOWNLOAD_PATH);
  assert.equal(drives[0].label, DEFAULT_ANDROID_DOWNLOAD_PATH);
  assert.ok(!drives.some((d) => /C:|D:/i.test(d.label) || /C:|D:/i.test(d.path)));

  const folders = buildAndroidDefaultFolders(DEFAULT_ANDROID_DOWNLOAD_PATH, ['trk-01', 'trk-02']);
  assert.equal(folders.length, 1);
  assert.equal(folders[0].path, DEFAULT_ANDROID_DOWNLOAD_PATH);
  assert.equal(folders[0].name, 'Download');

  const remapped = mapTrackPathsForAndroid(INITIAL_TRACKS, DEFAULT_ANDROID_DOWNLOAD_PATH);
  assert.ok(remapped.every((t) => t.filePath.startsWith(`${DEFAULT_ANDROID_DOWNLOAD_PATH}/`)));
  assert.ok(remapped.every((t) => !/^[CD]:/i.test(t.filePath)));
});

test('resolveTrackMetadataAndCoverFromBytes extracts metadata and embedded artwork from fetched audio byte buffers', async () => {
  clearCoverCache();
  const encodeTextFrame = (id: string, text: string): number[] => {
    const payload = [0x03, ...Array.from(new TextEncoder().encode(text))];
    const len = payload.length;
    return [
      ...Array.from(id).map((c) => c.charCodeAt(0)),
      (len >> 24) & 0xff,
      (len >> 16) & 0xff,
      (len >> 8) & 0xff,
      len & 0xff,
      0x00,
      0x00,
      ...payload,
    ];
  };
  const mime = Array.from('image/png').map((c) => c.charCodeAt(0));
  const fakePng = new Array(80).fill(0x55);
  fakePng[0] = 0x89;
  fakePng[1] = 0x50;
  fakePng[2] = 0x4e;
  fakePng[3] = 0x47;
  const apicBody = [0x00, ...mime, 0x00, 0x03, 0x00, ...fakePng];
  const apicFrame = [
    0x41, 0x50, 0x49, 0x43,
    (apicBody.length >> 24) & 0xff,
    (apicBody.length >> 16) & 0xff,
    (apicBody.length >> 8) & 0xff,
    apicBody.length & 0xff,
    0x00,
    0x00,
    ...apicBody,
  ];
  const frames = [
    ...encodeTextFrame('TIT2', 'Explorer Stream Song'),
    ...encodeTextFrame('TPE1', 'Alpine Quartet'),
    ...encodeTextFrame('TALB', 'High Altitude'),
    ...apicFrame,
  ];
  const tagSize = frames.length;
  const bytes = new Uint8Array([
    0x49, 0x44, 0x33, 0x03, 0x00, 0x00,
    (tagSize >> 21) & 0x7f,
    (tagSize >> 14) & 0x7f,
    (tagSize >> 7) & 0x7f,
    tagSize & 0x7f,
    ...frames,
  ]);

  const res = await resolveTrackMetadataAndCoverFromBytes(
    bytes,
    'explorer_stream.mp3',
    'Explorer Fallback',
    undefined,
    { onlineLookupFn: async () => null }
  );
  assert.equal(res.coverSource, 'embedded');
  assert.ok(res.coverUrl.startsWith('data:image/png;base64,'));
  assert.equal(res.metadata.title, 'Explorer Stream Song');
  assert.equal(res.metadata.artist, 'Alpine Quartet');
  assert.equal(res.metadata.album, 'High Altitude');
  clearCoverCache();
});

