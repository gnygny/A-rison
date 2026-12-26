import { geoArea, geoCentroid, geoGraticule } from 'd3-geo';
import type { Feature, FeatureCollection, Geometry, LineString, MultiLineString, Polygon, MultiPolygon } from 'geojson';
import * as topojson from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import countries50mRaw from 'world-atlas/countries-50m.json';
import { MAJOR_RIVERS } from './worldMapData';

interface CountryProperties {
  name?: string;
}

type WorldAtlasTopology = Topology<{
  countries: GeometryCollection<CountryProperties>;
  land: GeometryCollection<Record<string, never>>;
}>;

const worldTopology = countries50mRaw as unknown as WorldAtlasTopology;

export interface DetailedCountryFeature {
  id: string;
  name: string;
  normalizedName: string;
  feature: Feature<Polygon | MultiPolygon, CountryProperties>;
  centroid: [number, number]; // [lng, lat]
  area: number; // steradians
  toneIdx: number; // 0..3 subtle cartographic shading bucket
}

export interface WorldCityLabel {
  name: string;
  lng: number;
  lat: number;
  tier: 1 | 2;
}

// Unified 1:50m Natural Earth landmass coastline geometry (islands, fjords, peninsulas, bays)
export const WORLD_LAND = topojson.feature(
  worldTopology,
  worldTopology.objects.land
) as unknown as FeatureCollection<Geometry> | Feature<Geometry>;

// Shared internal international country boundaries (single-pass hairline mesh, never double-stroked)
export const WORLD_BORDERS: MultiLineString = topojson.mesh(
  worldTopology,
  worldTopology.objects.countries,
  (a, b) => a !== b
);

// All 241 Natural Earth 1:50m countries with precomputed centroids, areas, and tonal buckets
const rawCountriesFc = topojson.feature(
  worldTopology,
  worldTopology.objects.countries
) as unknown as FeatureCollection<Polygon | MultiPolygon, CountryProperties>;

function normalizeCountryKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function hashTone(id: string, name: string): number {
  const s = id || name;
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h * 31 + s.charCodeAt(i)) >>> 0;
  }
  return h % 4;
}

export const WORLD_COUNTRIES: DetailedCountryFeature[] = rawCountriesFc.features
  .filter((f) => Boolean(f.geometry))
  .map((f, idx) => {
    const id = String(f.id ?? `c-${idx}`);
    const name = String(f.properties?.name ?? '').trim();
    const centroid = geoCentroid(f) as [number, number];
    const area = geoArea(f);
    return {
      id,
      name,
      normalizedName: normalizeCountryKey(name),
      feature: f,
      centroid: Number.isFinite(centroid[0]) && Number.isFinite(centroid[1]) ? centroid : [0, 0],
      area,
      toneIdx: hashTone(id, name),
    };
  });

// Common ISO-2 / display name aliases to Natural Earth country names for highlighting
const COUNTRY_ALIASES: Record<string, string> = {
  us: 'united states of america',
  usa: 'united states of america',
  'united states': 'united states of america',
  uk: 'united kingdom',
  gb: 'united kingdom',
  'great britain': 'united kingdom',
  ru: 'russia',
  'russian federation': 'russia',
  kr: 'south korea',
  'republic of korea': 'south korea',
  cz: 'czechia',
  'czech republic': 'czechia',
  tw: 'taiwan',
  vn: 'vietnam',
  ir: 'iran',
  tr: 'turkey',
  turkiye: 'turkey',
  uae: 'united arab emirates',
  ch: 'switzerland',
  fr: 'france',
  de: 'germany',
  jp: 'japan',
  es: 'spain',
  it: 'italy',
  nl: 'netherlands',
  be: 'belgium',
  se: 'sweden',
  no: 'norway',
  fi: 'finland',
  dk: 'denmark',
  pl: 'poland',
  at: 'austria',
  pt: 'portugal',
  gr: 'greece',
  ie: 'ireland',
  is: 'iceland',
  ca: 'canada',
  mx: 'mexico',
  br: 'brazil',
  ar: 'argentina',
  cl: 'chile',
  co: 'colombia',
  au: 'australia',
  nz: 'new zealand',
  za: 'south africa',
  dz: 'algeria',
  ma: 'morocco',
  eg: 'egypt',
  ng: 'nigeria',
  in: 'india',
  cn: 'china',
  id: 'indonesia',
};

const COUNTRY_LOOKUP = new Map<string, DetailedCountryFeature>();
for (const c of WORLD_COUNTRIES) {
  if (c.normalizedName) {
    COUNTRY_LOOKUP.set(c.normalizedName, c);
  }
}

export function matchCountryFeature(
  countryName?: string,
  countryCode?: string
): DetailedCountryFeature | null {
  const codeKey = (countryCode ?? '').trim().toLowerCase();
  if (codeKey && COUNTRY_ALIASES[codeKey]) {
    const byAlias = COUNTRY_LOOKUP.get(COUNTRY_ALIASES[codeKey]);
    if (byAlias) return byAlias;
  }
  const norm = normalizeCountryKey(countryName ?? '');
  if (!norm) return null;
  if (COUNTRY_LOOKUP.has(norm)) return COUNTRY_LOOKUP.get(norm)!;
  if (COUNTRY_ALIASES[norm] && COUNTRY_LOOKUP.has(COUNTRY_ALIASES[norm])) {
    return COUNTRY_LOOKUP.get(COUNTRY_ALIASES[norm])!;
  }
  for (const c of WORLD_COUNTRIES) {
    if (c.normalizedName && (c.normalizedName.includes(norm) || norm.includes(c.normalizedName))) {
      return c;
    }
  }
  return null;
}

// Precision navigation graticules (15° detailed grid + 30° major grid)
export const GRATICULE_15: MultiLineString = geoGraticule().step([15, 15])();
export const GRATICULE_30: MultiLineString = geoGraticule().step([30, 30])();

function makeParallelLine(lat: number): LineString {
  const coords: [number, number][] = [];
  for (let lng = -180; lng <= 180; lng += 3) {
    coords.push([lng, lat]);
  }
  return { type: 'LineString', coordinates: coords };
}

function makeMeridianLine(lng: number): LineString {
  const coords: [number, number][] = [];
  for (let lat = -85; lat <= 85; lat += 3) {
    coords.push([lng, lat]);
  }
  return { type: 'LineString', coordinates: coords };
}

export const EQUATOR_LINE: LineString = makeParallelLine(0);
export const PRIME_MERIDIAN_LINE: LineString = makeMeridianLine(0);
export const TROPIC_CANCER_LINE: LineString = makeParallelLine(23.436);
export const TROPIC_CAPRICORN_LINE: LineString = makeParallelLine(-23.436);
export const ARCTIC_CIRCLE_LINE: LineString = makeParallelLine(66.564);
export const ANTARCTIC_CIRCLE_LINE: LineString = makeParallelLine(-66.564);

// Major world rivers formatted as GeoJSON MultiLineString for exact d3-geo projection
export const WORLD_RIVERS_GEO: MultiLineString = {
  type: 'MultiLineString',
  coordinates: MAJOR_RIVERS.map((r) => r.points),
};

// Curated global broadcast hubs & capital cities for zoom-progressive map labeling
export const WORLD_CITIES: WorldCityLabel[] = [
  { name: 'London', lng: -0.12, lat: 51.51, tier: 1 },
  { name: 'Paris', lng: 2.35, lat: 48.86, tier: 1 },
  { name: 'Berlin', lng: 13.4, lat: 52.52, tier: 1 },
  { name: 'Madrid', lng: -3.7, lat: 40.42, tier: 1 },
  { name: 'Rome', lng: 12.5, lat: 41.9, tier: 1 },
  { name: 'Zurich', lng: 8.54, lat: 47.37, tier: 2 },
  { name: 'Vienna', lng: 16.37, lat: 48.21, tier: 2 },
  { name: 'Amsterdam', lng: 4.9, lat: 52.37, tier: 2 },
  { name: 'Stockholm', lng: 18.07, lat: 59.33, tier: 2 },
  { name: 'Warsaw', lng: 21.01, lat: 52.23, tier: 2 },
  { name: 'Athens', lng: 23.73, lat: 37.98, tier: 2 },
  { name: 'Istanbul', lng: 28.98, lat: 41.01, tier: 1 },
  { name: 'Reykjavik', lng: -21.9, lat: 64.15, tier: 2 },
  { name: 'Algiers', lng: 3.06, lat: 36.75, tier: 2 },
  { name: 'Casablanca', lng: -7.59, lat: 33.57, tier: 2 },
  { name: 'Cairo', lng: 31.24, lat: 30.04, tier: 1 },
  { name: 'Lagos', lng: 3.38, lat: 6.52, tier: 1 },
  { name: 'Nairobi', lng: 36.82, lat: -1.29, tier: 2 },
  { name: 'Johannesburg', lng: 28.05, lat: -26.2, tier: 1 },
  { name: 'Dubai', lng: 55.27, lat: 25.2, tier: 1 },
  { name: 'Mumbai', lng: 72.88, lat: 19.08, tier: 1 },
  { name: 'New Delhi', lng: 77.21, lat: 28.61, tier: 2 },
  { name: 'Bangkok', lng: 100.5, lat: 13.76, tier: 2 },
  { name: 'Singapore', lng: 103.82, lat: 1.35, tier: 1 },
  { name: 'Hong Kong', lng: 114.17, lat: 22.32, tier: 2 },
  { name: 'Beijing', lng: 116.41, lat: 39.9, tier: 1 },
  { name: 'Shanghai', lng: 121.47, lat: 31.23, tier: 2 },
  { name: 'Seoul', lng: 126.98, lat: 37.57, tier: 1 },
  { name: 'Tokyo', lng: 139.69, lat: 35.69, tier: 1 },
  { name: 'Sydney', lng: 151.21, lat: -33.87, tier: 1 },
  { name: 'Melbourne', lng: 144.96, lat: -37.81, tier: 2 },
  { name: 'Auckland', lng: 174.76, lat: -36.85, tier: 2 },
  { name: 'New York', lng: -74.01, lat: 40.71, tier: 1 },
  { name: 'Chicago', lng: -87.63, lat: 41.88, tier: 2 },
  { name: 'Miami', lng: -80.19, lat: 25.76, tier: 2 },
  { name: 'Los Angeles', lng: -118.24, lat: 34.05, tier: 1 },
  { name: 'San Francisco', lng: -122.42, lat: 37.77, tier: 2 },
  { name: 'Seattle', lng: -122.33, lat: 47.61, tier: 2 },
  { name: 'Toronto', lng: -79.38, lat: 43.65, tier: 1 },
  { name: 'Mexico City', lng: -99.13, lat: 19.43, tier: 1 },
  { name: 'Bogotá', lng: -74.07, lat: 4.71, tier: 2 },
  { name: 'Lima', lng: -77.04, lat: -12.05, tier: 2 },
  { name: 'São Paulo', lng: -46.63, lat: -23.55, tier: 1 },
  { name: 'Buenos Aires', lng: -58.38, lat: -34.6, tier: 1 },
];

// Compact label overrides so large countries read cleanly on screen
export const SHORT_COUNTRY_LABELS: Record<string, string> = {
  'United States of America': 'UNITED STATES',
  'United Kingdom': 'UK',
  'Russian Federation': 'RUSSIA',
  'Democratic Republic of the Congo': 'DR CONGO',
  'Central African Republic': 'CAR',
  'South Africa': 'SOUTH AFRICA',
  'Saudi Arabia': 'SAUDI ARABIA',
  'United Arab Emirates': 'UAE',
  'New Zealand': 'NEW ZEALAND',
};

export function formatCountryMapLabel(name: string): string {
  return SHORT_COUNTRY_LABELS[name] ?? name.toUpperCase();
}
