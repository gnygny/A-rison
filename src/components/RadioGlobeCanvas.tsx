import { geoDistance, geoEquirectangular, geoInterpolate, geoOrthographic, geoPath } from 'd3-geo';
import type { GeoPermissibleObjects } from 'd3-geo';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { MapProjectionMode, RadioStation } from '../types/audio';
import {
  ANTARCTIC_CIRCLE_LINE,
  ARCTIC_CIRCLE_LINE,
  EQUATOR_LINE,
  formatCountryMapLabel,
  GRATICULE_15,
  matchCountryFeature,
  PRIME_MERIDIAN_LINE,
  TROPIC_CANCER_LINE,
  TROPIC_CAPRICORN_LINE,
  WORLD_BORDERS,
  WORLD_CITIES,
  WORLD_COUNTRIES,
  WORLD_LAND,
  WORLD_RIVERS_GEO,
  type DetailedCountryFeature,
} from '../utils/worldAtlasGeo';
import { SwKey } from './InstrumentKit';
import { KubaiIcons } from './KubaiIcons';

interface RadioGlobeCanvasProps {
  stations: RadioStation[];
  activeStationId: string | null;
  isPlaying?: boolean;
  selectedStationId: string | null;
  deleteSelectionMode?: boolean;
  selectedDeleteIds?: string[];
  onToggleDeleteSelect?: (stationId: string) => void;
  onDragStartStations?: (stationIds: string[]) => void;
  onDragEndStations?: () => void;
  onSelectStation: (station: RadioStation) => void;
  onPlayStation: (station: RadioStation) => void;
  /** On Android/mobile, arrange globe commands vertically along the right edge and hide them until a swipe from the right. */
  hideControlsOnMobile?: boolean;
}

type LayerFilter = 'all' | 'broadcast' | 'ham';

// Subtle 4-tone dark marine cartographic palette for crisp country differentiation
const COUNTRY_FILL_PALETTE = ['#1B303E', '#203747', '#172A37', '#233D4E'] as const;

// Deterministic starfield backdrop for deep-space 3D globe framing
const GLOBE_STARS = Array.from({ length: 78 }, (_, i) => ({
  rx: ((Math.sin(i * 127.1 + 311.7) * 43758.5453) % 1 + 1) % 1,
  ry: ((Math.sin(i * 269.5 + 183.3) * 43758.5453) % 1 + 1) % 1,
  size: i % 5 === 0 ? 1.35 : 0.85,
  alpha: 0.14 + (i % 4) * 0.08,
}));

// Pre-baked Path2D cache in canonical degree space (x in [-180, 180], y in [-90, 90])
// for instant 120fps Flat Map panning, zooming (up to 8x), and 360deg rotation.
interface FlatAtlasPaths {
  land: Path2D;
  borders: Path2D;
  rivers: Path2D;
  graticule15: Path2D;
  equator: Path2D;
  primeMeridian: Path2D;
  tropics: Path2D;
  countryPaths: Map<string, Path2D>;
  countryByTone: [Path2D, Path2D, Path2D, Path2D];
}

let cachedFlatAtlasPaths: FlatAtlasPaths | null = null;

function buildPath2DFromGeo(
  pathGen: ReturnType<typeof geoPath>,
  obj: GeoPermissibleObjects
): Path2D {
  const svgStr = pathGen(obj);
  return svgStr ? new Path2D(svgStr) : new Path2D();
}

function getFlatAtlasPaths(): FlatAtlasPaths {
  if (cachedFlatAtlasPaths) return cachedFlatAtlasPaths;
  // Equirectangular projection mapped 1:1 to degrees: x = lng (-180..180), y = -lat (-90..90)
  const unitProj = geoEquirectangular().scale(180 / Math.PI).translate([0, 0]);
  const pathGen = geoPath(unitProj);

  const countryPaths = new Map<string, Path2D>();
  const toneBuckets: [Path2D, Path2D, Path2D, Path2D] = [
    new Path2D(),
    new Path2D(),
    new Path2D(),
    new Path2D(),
  ];

  for (const country of WORLD_COUNTRIES) {
    const p = buildPath2DFromGeo(pathGen, country.feature);
    countryPaths.set(country.id, p);
    toneBuckets[country.toneIdx].addPath(p);
  }

  const tropics = new Path2D();
  tropics.addPath(buildPath2DFromGeo(pathGen, TROPIC_CANCER_LINE));
  tropics.addPath(buildPath2DFromGeo(pathGen, TROPIC_CAPRICORN_LINE));
  tropics.addPath(buildPath2DFromGeo(pathGen, ARCTIC_CIRCLE_LINE));
  tropics.addPath(buildPath2DFromGeo(pathGen, ANTARCTIC_CIRCLE_LINE));

  cachedFlatAtlasPaths = {
    land: buildPath2DFromGeo(pathGen, WORLD_LAND),
    borders: buildPath2DFromGeo(pathGen, WORLD_BORDERS),
    rivers: buildPath2DFromGeo(pathGen, WORLD_RIVERS_GEO),
    graticule15: buildPath2DFromGeo(pathGen, GRATICULE_15),
    equator: buildPath2DFromGeo(pathGen, EQUATOR_LINE),
    primeMeridian: buildPath2DFromGeo(pathGen, PRIME_MERIDIAN_LINE),
    tropics,
    countryPaths,
    countryByTone: toneBuckets,
  };
  return cachedFlatAtlasPaths;
}

interface LabelBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function boxesOverlap(a: LabelBox, b: LabelBox): boolean {
  return !(a.x2 < b.x1 || a.x1 > b.x2 || a.y2 < b.y1 || a.y1 > b.y2);
}

function projectFlatPoint(
  lng: number,
  lat: number,
  w: number,
  h: number,
  panX: number,
  panY: number,
  zoom: number,
  rotationDeg: number
): { x: number; y: number } {
  const mapW = Math.min(w * 0.94, h * 0.88 * 2);
  const unitScale = mapW / 360;
  const baseX = lng * unitScale;
  const baseY = -lat * unitScale;
  const rad = (rotationDeg * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);
  const rx = (baseX * cosR - baseY * sinR) * zoom;
  const ry = (baseX * sinR + baseY * cosR) * zoom;
  return {
    x: w / 2 + panX + rx,
    y: h / 2 + panY + ry,
  };
}

export const RadioGlobeCanvas: React.FC<RadioGlobeCanvasProps> = ({
  stations,
  activeStationId,
  isPlaying = false,
  selectedStationId,
  deleteSelectionMode = false,
  selectedDeleteIds = [],
  onToggleDeleteSelect,
  onDragStartStations,
  onDragEndStations,
  onSelectStation,
  onPlayStation,
  hideControlsOnMobile = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [projection, setProjection] = useState<MapProjectionMode>('globe');
  const [layerFilter, setLayerFilter] = useState<LayerFilter>('all');
  const [hoveredStation, setHoveredStation] = useState<RadioStation | null>(null);
  const [hoveredCountryName, setHoveredCountryName] = useState<string | null>(null);
  const [globePanTool, setGlobePanTool] = useState(false);
  const [mobileControlsOpen, setMobileControlsOpen] = useState(false);
  const edgeSwipeRef = useRef<{
    active: boolean;
    mode: 'open' | 'close';
    startX: number;
    startY: number;
  }>({
    active: false,
    mode: 'open',
    startX: 0,
    startY: 0,
  });
  const suppressTapAfterSwipeRef = useRef(false);

  useEffect(() => {
    if (!hideControlsOnMobile && mobileControlsOpen) {
      setMobileControlsOpen(false);
    }
  }, [hideControlsOnMobile, mobileControlsOpen]);

  // Camera state for 3D Globe (rotate + zoom up to 6x + pan)
  const [globeView, setGlobeView] = useState({
    rotLng: 10,
    rotLat: 26,
    zoom: 1.04,
    panX: 0,
    panY: 0,
  });

  // Camera state for 2D Flat Map (pan + zoom up to 8x + full 360deg rotation)
  const [flatView, setFlatView] = useState({
    panX: 0,
    panY: 0,
    zoom: 1.06,
    rotationDeg: 0,
  });

  const dragRef = useRef<{
    dragging: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    mode: 'rotate' | 'pan';
  }>({
    dragging: false,
    moved: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    mode: 'rotate',
  });

  const hitNodesRef = useRef<Array<{ station: RadioStation; x: number; y: number }>>([]);

  const visibleStations = useMemo(
    () =>
      stations.filter((st) => {
        if (layerFilter === 'all') return true;
        return (st.category ?? 'broadcast') === layerFilter;
      }),
    [stations, layerFilter]
  );

  const highlightedCountry = useMemo<{
    feature: DetailedCountryFeature;
    isHam: boolean;
  } | null>(() => {
    const target =
      hoveredStation ??
      visibleStations.find((s) => s.id === (selectedStationId ?? activeStationId)) ??
      null;
    if (!target) return null;
    const matched = matchCountryFeature(target.countryName, target.country);
    if (!matched) return null;
    return { feature: matched, isHam: target.category === 'ham' };
  }, [hoveredStation, visibleStations, selectedStationId, activeStationId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(320, Math.floor(rect.width));
    const h = Math.max(280, Math.floor(rect.height));

    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Deep slate instrument backdrop
    const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.45, 24, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    bgGrad.addColorStop(0, '#0C1624');
    bgGrad.addColorStop(0.58, '#070E18');
    bgGrad.addColorStop(1, '#04080F');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    const hitList: Array<{ station: RadioStation; x: number; y: number }> = [];
    const activeStationObj = visibleStations.find((s) => s.id === activeStationId) ?? null;

    if (projection === 'globe') {
      const { rotLng, rotLat, zoom, panX, panY } = globeView;
      const cx = w / 2 + panX;
      const cy = h / 2 + panY;
      const radius = Math.min(w, h) * 0.425 * zoom;

      // 1. Subtle starfield dust outside the sphere
      for (const star of GLOBE_STARS) {
        const sx = star.rx * w;
        const sy = star.ry * h;
        const dist = Math.hypot(sx - cx, sy - cy);
        if (dist > radius * 1.03) {
          ctx.fillStyle = `rgba(186, 218, 244, ${star.alpha})`;
          ctx.fillRect(sx, sy, star.size, star.size);
        }
      }

      // 2. Layered atmospheric corona glow
      const atmo = ctx.createRadialGradient(cx, cy, radius * 0.9, cx, cy, radius * 1.18);
      atmo.addColorStop(0, 'rgba(66, 166, 224, 0.28)');
      atmo.addColorStop(0.45, 'rgba(38, 122, 186, 0.12)');
      atmo.addColorStop(1, 'rgba(10, 24, 42, 0)');
      ctx.fillStyle = atmo;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.18, 0, Math.PI * 2);
      ctx.fill();

      // Exact d3-geo Orthographic projection (automatic adaptive resampling & horizon clipping)
      const ortho = geoOrthographic()
        .rotate([-rotLng, -rotLat, 0])
        .scale(radius)
        .translate([cx, cy])
        .clipAngle(90);

      const path = geoPath(ortho, ctx);
      const viewCenter: [number, number] = [rotLng, rotLat];

      // 3. Clip interior of 3D sphere
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.clip();

      // Ocean 3D spherical lighting gradient
      const oceanGrad = ctx.createRadialGradient(
        cx - radius * 0.34,
        cy - radius * 0.3,
        radius * 0.06,
        cx,
        cy,
        radius * 1.06
      );
      oceanGrad.addColorStop(0, '#13324E');
      oceanGrad.addColorStop(0.52, '#0B2034');
      oceanGrad.addColorStop(0.84, '#071525');
      oceanGrad.addColorStop(1, '#040C17');
      ctx.fillStyle = oceanGrad;
      ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

      // 4. Precision 15° spherical navigation graticule + Equator / Tropics / Polar Circles
      ctx.beginPath();
      path(GRATICULE_15);
      ctx.strokeStyle = 'rgba(136, 194, 232, 0.09)';
      ctx.lineWidth = 0.65;
      ctx.stroke();

      ctx.beginPath();
      path(EQUATOR_LINE);
      path(PRIME_MERIDIAN_LINE);
      ctx.strokeStyle = 'rgba(148, 210, 246, 0.22)';
      ctx.lineWidth = 0.9;
      ctx.stroke();

      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      path(TROPIC_CANCER_LINE);
      path(TROPIC_CAPRICORN_LINE);
      path(ARCTIC_CIRCLE_LINE);
      path(ANTARCTIC_CIRCLE_LINE);
      ctx.strokeStyle = 'rgba(136, 194, 232, 0.13)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
      ctx.restore();

      // 5. Bathymetric continental shelf halo under 1:50m landmass
      ctx.save();
      ctx.beginPath();
      path(WORLD_LAND);
      ctx.shadowColor = 'rgba(52, 162, 222, 0.36)';
      ctx.shadowBlur = Math.min(20, 11 * Math.sqrt(zoom));
      ctx.fillStyle = '#182C3A';
      ctx.fill();
      ctx.restore();

      // 6. All 241 Natural Earth 1:50m countries with subtle cartographic tone variation
      for (let tone = 0; tone < 4; tone++) {
        ctx.beginPath();
        for (const country of WORLD_COUNTRIES) {
          if (country.toneIdx === tone) {
            path(country.feature);
          }
        }
        ctx.fillStyle = COUNTRY_FILL_PALETTE[tone];
        ctx.fill();
      }

      // 7. Highlight active / hovered station's exact country polygon
      if (highlightedCountry) {
        ctx.beginPath();
        path(highlightedCountry.feature.feature);
        ctx.fillStyle = highlightedCountry.isHam
          ? 'rgba(34, 211, 238, 0.22)'
          : 'rgba(242, 100, 25, 0.24)';
        ctx.fill();
        ctx.strokeStyle = highlightedCountry.isHam
          ? 'rgba(34, 211, 238, 0.85)'
          : 'rgba(246, 178, 92, 0.82)';
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }

      // 8. Crisp internal international country borders (single-pass TopoJSON mesh)
      ctx.beginPath();
      path(WORLD_BORDERS);
      ctx.strokeStyle = 'rgba(154, 206, 236, 0.26)';
      ctx.lineWidth = 0.7;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // 9. Major world rivers projected accurately onto sphere
      ctx.beginPath();
      path(WORLD_RIVERS_GEO);
      ctx.strokeStyle = 'rgba(72, 160, 216, 0.45)';
      ctx.lineWidth = 0.9;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      // 10. Razor-sharp 1:50m Natural Earth coastline stroke
      ctx.beginPath();
      path(WORLD_LAND);
      ctx.strokeStyle = 'rgba(168, 224, 250, 0.64)';
      ctx.lineWidth = 0.95;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // 11. Subtle 3D spherical lighting overlay (depth shadow on far rim + specular crest)
      const rimShade = ctx.createRadialGradient(
        cx - radius * 0.26,
        cy - radius * 0.24,
        radius * 0.2,
        cx,
        cy,
        radius
      );
      rimShade.addColorStop(0, 'rgba(190, 234, 255, 0.07)');
      rimShade.addColorStop(0.65, 'rgba(0, 0, 0, 0)');
      rimShade.addColorStop(0.9, 'rgba(2, 8, 16, 0.26)');
      rimShade.addColorStop(1, 'rgba(2, 6, 14, 0.58)');
      ctx.fillStyle = rimShade;
      ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

      // 12. Collision-free zoom-progressive Country & City labels on front hemisphere
      const placedBoxes: LabelBox[] = [];
      const minAreaThreshold =
        zoom >= 3.2 ? 0.0005 : zoom >= 2.0 ? 0.003 : zoom >= 1.35 ? 0.012 : 0.045;

      ctx.font = `500 ${zoom >= 2.2 ? 10 : 9}px "IBM Plex Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const candidateCountries = WORLD_COUNTRIES.filter((c) => c.area >= minAreaThreshold).sort(
        (a, b) => b.area - a.area
      );

      for (const country of candidateCountries) {
        if (!country.name) continue;
        const dist = geoDistance(country.centroid, viewCenter);
        if (dist > Math.PI * 0.43) continue;
        const pt = ortho(country.centroid);
        if (!pt) continue;
        const label = formatCountryMapLabel(country.name);
        const tw = ctx.measureText(label).width;
        const box: LabelBox = {
          x1: pt[0] - tw / 2 - 4,
          y1: pt[1] - 7,
          x2: pt[0] + tw / 2 + 4,
          y2: pt[1] + 7,
        };
        if (placedBoxes.some((b) => boxesOverlap(b, box))) continue;
        placedBoxes.push(box);

        const limbFade = Math.max(0.18, 1 - dist / (Math.PI * 0.46));
        const isHl = highlightedCountry?.feature.id === country.id;
        ctx.fillStyle = isHl
          ? highlightedCountry?.isHam
            ? 'rgba(176, 248, 255, 0.92)'
            : 'rgba(255, 224, 178, 0.92)'
          : `rgba(196, 224, 242, ${(0.5 * limbFade).toFixed(2)})`;
        ctx.fillText(label, pt[0], pt[1]);
      }

      // Broadcast hub cities appear cleanly when zoomed in
      if (zoom >= 1.4) {
        ctx.font = '500 9px "Manrope", sans-serif';
        ctx.textAlign = 'left';
        for (const city of WORLD_CITIES) {
          if (city.tier === 2 && zoom < 2.2) continue;
          const dist = geoDistance([city.lng, city.lat], viewCenter);
          if (dist > Math.PI * 0.42) continue;
          const pt = ortho([city.lng, city.lat]);
          if (!pt) continue;
          const tw = ctx.measureText(city.name).width;
          const box: LabelBox = {
            x1: pt[0] + 4,
            y1: pt[1] - 6,
            x2: pt[0] + tw + 10,
            y2: pt[1] + 6,
          };
          if (placedBoxes.some((b) => boxesOverlap(b, box))) continue;
          placedBoxes.push(box);

          ctx.fillStyle = 'rgba(182, 218, 242, 0.62)';
          ctx.beginPath();
          ctx.arc(pt[0], pt[1], 1.35, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(208, 232, 248, 0.66)';
          ctx.fillText(city.name, pt[0] + 5, pt[1]);
        }
      }

      // 13. Great-circle geodesic radio arc between playing station and hovered/selected station
      const targetStation =
        hoveredStation ?? visibleStations.find((s) => s.id === selectedStationId) ?? null;
      if (activeStationObj && targetStation && activeStationObj.id !== targetStation.id) {
        const interp = geoInterpolate(
          [activeStationObj.lng, activeStationObj.lat],
          [targetStation.lng, targetStation.lat]
        );
        const arcCoords: [number, number][] = [];
        for (let t = 0; t <= 40; t++) {
          arcCoords.push(interp(t / 40));
        }
        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        path({ type: 'LineString', coordinates: arcCoords });
        ctx.strokeStyle =
          targetStation.category === 'ham'
            ? 'rgba(34, 211, 238, 0.72)'
            : 'rgba(246, 178, 92, 0.72)';
        ctx.lineWidth = 1.35;
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore(); // End sphere interior clip

      // Crisp Fresnel rim ring
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(130, 204, 244, 0.44)';
      ctx.lineWidth = 1.25;
      ctx.stroke();

      // 14. Luminous Station Markers (Broadcast Amber Circles + HAM Cyan Diamonds)
      const frontNodes: Array<{ station: RadioStation; x: number; y: number; dist: number }> = [];
      for (const st of visibleStations) {
        const dist = geoDistance([st.lng, st.lat], viewCenter);
        if (dist > Math.PI * 0.495) continue;
        const pt = ortho([st.lng, st.lat]);
        if (!pt) continue;
        frontNodes.push({ station: st, x: pt[0], y: pt[1], dist });
      }
      // Draw furthest-from-center pins first so foreground pins sit cleanly on top
      frontNodes.sort((a, b) => b.dist - a.dist);

      for (const { station: st, x, y } of frontNodes) {
        const isHam = st.category === 'ham';
        const isActive = st.id === activeStationId;
        const isSelected = st.id === selectedStationId || hoveredStation?.id === st.id;
        hitList.push({ station: st, x, y });

        const haloR = isActive ? 16 : isSelected ? 13 : 8.5;
        const halo = ctx.createRadialGradient(x, y, 1, x, y, haloR);
        if (isHam) {
          halo.addColorStop(0, isActive ? 'rgba(0, 240, 255, 0.95)' : 'rgba(34, 211, 238, 0.72)');
          halo.addColorStop(1, 'rgba(34, 211, 238, 0)');
        } else {
          halo.addColorStop(0, isActive ? 'rgba(242, 100, 25, 0.94)' : 'rgba(236, 178, 86, 0.62)');
          halo.addColorStop(1, 'rgba(242, 100, 25, 0)');
        }
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(x, y, haloR, 0, Math.PI * 2);
        ctx.fill();

        if (isHam) {
          const r = isActive ? 6 : isSelected ? 5 : 4.2;
          ctx.beginPath();
          ctx.moveTo(x, y - r);
          ctx.lineTo(x + r, y);
          ctx.lineTo(x, y + r);
          ctx.lineTo(x - r, y);
          ctx.closePath();
          ctx.fillStyle = isActive ? '#00F0FF' : isSelected ? '#ECFEFF' : '#22D3EE';
          ctx.fill();
          ctx.strokeStyle = '#06151C';
          ctx.lineWidth = 1;
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(x, y, isActive ? 5.2 : isSelected ? 4.3 : 3.3, 0, Math.PI * 2);
          ctx.fillStyle = isActive ? '#F26419' : isSelected ? '#FFF4DC' : '#F0B65E';
          ctx.fill();
          ctx.strokeStyle = '#18100A';
          ctx.lineWidth = 0.9;
          ctx.stroke();
        }

        const isDeleteMarked = deleteSelectionMode && selectedDeleteIds.includes(st.id);
        if (isActive || isSelected || isDeleteMarked) {
          ctx.beginPath();
          ctx.arc(x, y, isDeleteMarked ? 10.5 : isActive ? 9.5 : 7.5, 0, Math.PI * 2);
          ctx.strokeStyle = isDeleteMarked
            ? '#E15554'
            : isHam
              ? isActive
                ? '#00F0FF'
                : 'rgba(34, 211, 238, 0.85)'
              : isActive
                ? '#F26419'
                : 'rgba(255, 240, 210, 0.85)';
          ctx.lineWidth = isDeleteMarked ? 1.8 : 1.25;
          ctx.stroke();
        }
      }
    } else {
      // =========================================================================
      // 2D FLAT MAP — Natural Earth 1:50m Vector Cartography (Pan, Zoom 8x, Rotate 360°)
      // =========================================================================
      const { panX, panY, zoom, rotationDeg } = flatView;
      const atlas = getFlatAtlasPaths();
      const mapW = Math.min(w * 0.94, h * 0.88 * 2);
      const mapH = mapW / 2;
      const unitScale = mapW / 360;
      const invScale = 1 / (zoom * unitScale);

      ctx.save();
      ctx.translate(w / 2 + panX, h / 2 + panY);
      ctx.rotate((rotationDeg * Math.PI) / 180);
      ctx.scale(zoom * unitScale, zoom * unitScale);

      // 1. Oceanic plate gradient in canonical degree bounds (-180..180, -90..90)
      const plateGrad = ctx.createLinearGradient(0, -90, 0, 90);
      plateGrad.addColorStop(0, '#0D2134');
      plateGrad.addColorStop(0.5, '#091827');
      plateGrad.addColorStop(1, '#0D2134');
      ctx.fillStyle = plateGrad;
      ctx.fillRect(-180, -90, 360, 180);

      // Clip interior to world plate
      ctx.save();
      ctx.beginPath();
      ctx.rect(-180, -90, 360, 180);
      ctx.clip();

      // 2. Precision 15° Graticule + Equator / Prime Meridian / Tropics
      ctx.strokeStyle = 'rgba(136, 192, 230, 0.09)';
      ctx.lineWidth = 0.65 * invScale;
      ctx.stroke(atlas.graticule15);

      ctx.strokeStyle = 'rgba(148, 210, 246, 0.22)';
      ctx.lineWidth = 0.95 * invScale;
      ctx.stroke(atlas.equator);
      ctx.stroke(atlas.primeMeridian);

      ctx.save();
      ctx.setLineDash([4 * invScale, 4 * invScale]);
      ctx.strokeStyle = 'rgba(136, 192, 230, 0.14)';
      ctx.lineWidth = 0.7 * invScale;
      ctx.stroke(atlas.tropics);
      ctx.restore();

      // 3. Bathymetric coastal shelf glow
      ctx.save();
      ctx.shadowColor = 'rgba(48, 152, 212, 0.32)';
      ctx.shadowBlur = 9 / Math.sqrt(zoom);
      ctx.fillStyle = '#182C3A';
      ctx.fill(atlas.land);
      ctx.restore();

      // 4. All 241 Natural Earth 1:50m countries with subtle cartographic tone variation
      for (let tone = 0; tone < 4; tone++) {
        ctx.fillStyle = COUNTRY_FILL_PALETTE[tone];
        ctx.fill(atlas.countryByTone[tone]);
      }

      // 5. Highlight active / hovered station's exact country polygon
      if (highlightedCountry) {
        const hlPath = atlas.countryPaths.get(highlightedCountry.feature.id);
        if (hlPath) {
          ctx.fillStyle = highlightedCountry.isHam
            ? 'rgba(34, 211, 238, 0.22)'
            : 'rgba(242, 100, 25, 0.24)';
          ctx.fill(hlPath);
          ctx.strokeStyle = highlightedCountry.isHam
            ? 'rgba(34, 211, 238, 0.85)'
            : 'rgba(246, 178, 92, 0.84)';
          ctx.lineWidth = 1.25 * invScale;
          ctx.stroke(hlPath);
        }
      }

      // 6. Crisp internal international country borders
      ctx.strokeStyle = 'rgba(154, 206, 236, 0.28)';
      ctx.lineWidth = 0.72 * invScale;
      ctx.lineJoin = 'round';
      ctx.stroke(atlas.borders);

      // 7. Major world rivers
      ctx.strokeStyle = 'rgba(72, 160, 216, 0.48)';
      ctx.lineWidth = 0.9 * invScale;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(atlas.rivers);

      // 8. Razor-sharp 1:50m coastlines
      ctx.strokeStyle = 'rgba(168, 224, 250, 0.64)';
      ctx.lineWidth = 0.92 * invScale;
      ctx.lineJoin = 'round';
      ctx.stroke(atlas.land);

      // 9. Degree axis labels (Latitude + Longitude)
      const degFont = Math.max(7, 9) * invScale;
      ctx.font = `500 ${degFont}px "IBM Plex Mono", monospace`;
      ctx.fillStyle = 'rgba(166, 202, 226, 0.44)';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      for (const lat of [60, 30, 0, -30, -60]) {
        const lbl = lat === 0 ? '0°' : lat > 0 ? `${lat}°N` : `${Math.abs(lat)}°S`;
        ctx.fillText(lbl, -178, -lat - 1.5 * invScale);
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (const lng of [-120, -60, 0, 60, 120]) {
        const lbl = lng === 0 ? '0°' : lng > 0 ? `${lng}°E` : `${Math.abs(lng)}°W`;
        ctx.fillText(lbl, lng, -88.5);
      }

      ctx.restore(); // End world plate clip

      // Clean instrument map frame border
      ctx.strokeStyle = 'rgba(142, 198, 232, 0.42)';
      ctx.lineWidth = 1.15 * invScale;
      ctx.strokeRect(-180, -90, 360, 180);
      ctx.restore();

      // 10. Screen-space upright collision-free Country & City labels (stay crisp even when rotated!)
      const placedBoxes: LabelBox[] = [];
      const minAreaThreshold =
        zoom >= 3.6 ? 0.0004 : zoom >= 2.2 ? 0.0025 : zoom >= 1.45 ? 0.01 : 0.036;

      ctx.font = `500 ${zoom >= 2.2 ? 10 : 8.8}px "IBM Plex Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const candidateCountries = WORLD_COUNTRIES.filter((c) => c.area >= minAreaThreshold).sort(
        (a, b) => b.area - a.area
      );

      for (const country of candidateCountries) {
        if (!country.name) continue;
        const pt = projectFlatPoint(
          country.centroid[0],
          country.centroid[1],
          w,
          h,
          panX,
          panY,
          zoom,
          rotationDeg
        );
        if (pt.x < 16 || pt.x > w - 16 || pt.y < 16 || pt.y > h - 16) continue;
        const label = formatCountryMapLabel(country.name);
        const tw = ctx.measureText(label).width;
        const box: LabelBox = {
          x1: pt.x - tw / 2 - 4,
          y1: pt.y - 7,
          x2: pt.x + tw / 2 + 4,
          y2: pt.y + 7,
        };
        if (placedBoxes.some((b) => boxesOverlap(b, box))) continue;
        placedBoxes.push(box);

        const isHl = highlightedCountry?.feature.id === country.id;
        ctx.fillStyle = isHl
          ? highlightedCountry?.isHam
            ? 'rgba(176, 248, 255, 0.92)'
            : 'rgba(255, 224, 178, 0.92)'
          : 'rgba(196, 224, 242, 0.48)';
        ctx.fillText(label, pt.x, pt.y);
      }

      if (zoom >= 1.55) {
        ctx.font = '500 9px "Manrope", sans-serif';
        ctx.textAlign = 'left';
        for (const city of WORLD_CITIES) {
          if (city.tier === 2 && zoom < 2.4) continue;
          const pt = projectFlatPoint(city.lng, city.lat, w, h, panX, panY, zoom, rotationDeg);
          if (pt.x < 16 || pt.x > w - 60 || pt.y < 16 || pt.y > h - 16) continue;
          const tw = ctx.measureText(city.name).width;
          const box: LabelBox = {
            x1: pt.x + 4,
            y1: pt.y - 6,
            x2: pt.x + tw + 10,
            y2: pt.y + 6,
          };
          if (placedBoxes.some((b) => boxesOverlap(b, box))) continue;
          placedBoxes.push(box);

          ctx.fillStyle = 'rgba(182, 218, 242, 0.65)';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 1.35, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(208, 232, 248, 0.72)';
          ctx.fillText(city.name, pt.x + 5, pt.y);
        }
      }

      // 11. Luminous Station Markers projected with exact mapW/unitScale math
      for (const st of visibleStations) {
        const p = projectFlatPoint(st.lng, st.lat, w, h, panX, panY, zoom, rotationDeg);
        const isHam = st.category === 'ham';
        const isActive = st.id === activeStationId;
        const isSelected = st.id === selectedStationId || hoveredStation?.id === st.id;
        hitList.push({ station: st, x: p.x, y: p.y });

        const haloR = isActive ? 16 : isSelected ? 13 : 8.5;
        const halo = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, haloR);
        if (isHam) {
          halo.addColorStop(0, isActive ? 'rgba(0, 240, 255, 0.95)' : 'rgba(34, 211, 238, 0.72)');
          halo.addColorStop(1, 'rgba(34, 211, 238, 0)');
        } else {
          halo.addColorStop(0, isActive ? 'rgba(242, 100, 25, 0.94)' : 'rgba(236, 178, 86, 0.62)');
          halo.addColorStop(1, 'rgba(242, 100, 25, 0)');
        }
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(p.x, p.y, haloR, 0, Math.PI * 2);
        ctx.fill();

        if (isHam) {
          const r = isActive ? 6 : isSelected ? 5 : 4.2;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y - r);
          ctx.lineTo(p.x + r, p.y);
          ctx.lineTo(p.x, p.y + r);
          ctx.lineTo(p.x - r, p.y);
          ctx.closePath();
          ctx.fillStyle = isActive ? '#00F0FF' : isSelected ? '#ECFEFF' : '#22D3EE';
          ctx.fill();
          ctx.strokeStyle = '#06151C';
          ctx.lineWidth = 1;
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(p.x, p.y, isActive ? 5.2 : isSelected ? 4.3 : 3.3, 0, Math.PI * 2);
          ctx.fillStyle = isActive ? '#F26419' : isSelected ? '#FFF4DC' : '#F0B65E';
          ctx.fill();
          ctx.strokeStyle = '#18100A';
          ctx.lineWidth = 0.9;
          ctx.stroke();
        }

        const isDeleteMarked = deleteSelectionMode && selectedDeleteIds.includes(st.id);
        if (isActive || isSelected || isDeleteMarked) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, isDeleteMarked ? 10.5 : isActive ? 9.5 : 7.5, 0, Math.PI * 2);
          ctx.strokeStyle = isDeleteMarked
            ? '#E15554'
            : isHam
              ? isActive
                ? '#00F0FF'
                : 'rgba(34, 211, 238, 0.85)'
              : isActive
                ? '#F26419'
                : 'rgba(255, 240, 210, 0.85)';
          ctx.lineWidth = isDeleteMarked ? 1.8 : 1.25;
          ctx.stroke();
        }
      }
      // keep mapH referenced cleanly
      void mapH;
    }

    // Crisp floating label for hovered or selected station
    const labelTarget =
      hoveredStation ?? visibleStations.find((s) => s.id === selectedStationId) ?? null;
    if (labelTarget) {
      const node = hitList.find((n) => n.station.id === labelTarget.id);
      if (node) {
        const isHam = labelTarget.category === 'ham';
        const text = isHam
          ? `${labelTarget.callsign ? `${labelTarget.callsign} · ` : ''}${labelTarget.name}${
              labelTarget.frequencyMhz ? ` · ${labelTarget.frequencyMhz}` : ''
            }`
          : `${labelTarget.name} · ${labelTarget.city} (${labelTarget.bitrate} kbps)`;
        ctx.font = '500 11px "IBM Plex Mono", monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        const tw = ctx.measureText(text).width;
        const bx = Math.min(w - tw - 22, Math.max(12, node.x + 12));
        const by = Math.max(26, node.y - 12);
        ctx.fillStyle = 'rgba(7, 13, 22, 0.92)';
        ctx.strokeStyle = isHam ? 'rgba(34, 211, 238, 0.88)' : 'rgba(240, 182, 94, 0.86)';
        ctx.lineWidth = 1;
        ctx.fillRect(bx, by - 16, tw + 14, 22);
        ctx.strokeRect(bx, by - 16, tw + 14, 22);
        ctx.fillStyle = isHam ? '#E2FDFF' : '#F4EFE4';
        ctx.fillText(text, bx + 7, by - 1);
      }
    }

    hitNodesRef.current = hitList;
  }, [
    visibleStations,
    projection,
    globeView,
    flatView,
    activeStationId,
    selectedStationId,
    hoveredStation,
    highlightedCountry,
    deleteSelectionMode,
    selectedDeleteIds,
  ]);

  const findHitStation = (clientX: number, clientY: number): RadioStation | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let closest: { station: RadioStation; dist: number } | null = null;
    for (const node of hitNodesRef.current) {
      const dist = Math.hypot(node.x - x, node.y - y);
      if (dist <= 16 && (!closest || dist < closest.dist)) {
        closest = { station: node.station, dist };
      }
    }
    return closest?.station ?? null;
  };

  const tryStartRightEdgeSwipe = (clientX: number, clientY: number): boolean => {
    if (!hideControlsOnMobile || mobileControlsOpen) return false;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return false;
    const distFromRight = rect.right - clientX;
    if (distFromRight <= 48 && distFromRight >= -4) {
      edgeSwipeRef.current = {
        active: true,
        mode: 'open',
        startX: clientX,
        startY: clientY,
      };
      return true;
    }
    return false;
  };

  const handleRightEdgeSwipeMove = (clientX: number, clientY: number): boolean => {
    const s = edgeSwipeRef.current;
    if (!s.active) return false;
    const dx = clientX - s.startX;
    const dy = clientY - s.startY;
    if (Math.abs(dy) > 36 && Math.abs(dy) > Math.abs(dx)) {
      s.active = false;
      return false;
    }
    if (s.mode === 'open' && dx <= -30 && Math.abs(dx) > Math.abs(dy) * 1.1) {
      setMobileControlsOpen(true);
      suppressTapAfterSwipeRef.current = true;
      s.active = false;
      return true;
    }
    if (s.mode === 'close' && dx >= 28 && Math.abs(dx) > Math.abs(dy) * 1.1) {
      setMobileControlsOpen(false);
      suppressTapAfterSwipeRef.current = true;
      s.active = false;
      return true;
    }
    return true;
  };

  const endRightEdgeSwipe = () => {
    edgeSwipeRef.current.active = false;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    suppressTapAfterSwipeRef.current = false;
    if (tryStartRightEdgeSwipe(e.clientX, e.clientY)) {
      e.currentTarget.setPointerCapture(e.pointerId);
      e.stopPropagation();
      return;
    }
    if (hideControlsOnMobile && mobileControlsOpen) {
      setMobileControlsOpen(false);
      suppressTapAfterSwipeRef.current = true;
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const mode =
      projection === 'flat'
        ? e.shiftKey
          ? 'rotate'
          : 'pan'
        : globePanTool || e.shiftKey
          ? 'pan'
          : 'rotate';

    dragRef.current = {
      dragging: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      mode,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (edgeSwipeRef.current.active) {
      handleRightEdgeSwipeMove(e.clientX, e.clientY);
      e.stopPropagation();
      return;
    }
    if (!dragRef.current.dragging) {
      const hit = findHitStation(e.clientX, e.clientY);
      setHoveredStation(hit);
      setHoveredCountryName(hit ? hit.countryName : null);
      return;
    }

    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;

    if (
      Math.hypot(e.clientX - dragRef.current.startX, e.clientY - dragRef.current.startY) > 4
    ) {
      dragRef.current.moved = true;
    }

    if (projection === 'globe') {
      if (dragRef.current.mode === 'pan') {
        setGlobeView((prev) => ({
          ...prev,
          panX: Math.max(-420, Math.min(420, prev.panX + dx)),
          panY: Math.max(-320, Math.min(320, prev.panY + dy)),
        }));
      } else {
        setGlobeView((prev) => ({
          ...prev,
          rotLng: prev.rotLng - dx * (0.36 / Math.sqrt(prev.zoom)),
          rotLat: Math.max(-80, Math.min(80, prev.rotLat + dy * (0.32 / Math.sqrt(prev.zoom)))),
        }));
      }
    } else if (dragRef.current.mode === 'rotate') {
      setFlatView((prev) => ({
        ...prev,
        rotationDeg: (prev.rotationDeg + dx * 0.45) % 360,
      }));
    } else {
      setFlatView((prev) => ({
        ...prev,
        panX: Math.max(-1400, Math.min(1400, prev.panX + dx)),
        panY: Math.max(-900, Math.min(900, prev.panY + dy)),
      }));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (edgeSwipeRef.current.active) {
      endRightEdgeSwipe();
      return;
    }
    if (suppressTapAfterSwipeRef.current) {
      suppressTapAfterSwipeRef.current = false;
      dragRef.current.dragging = false;
      return;
    }
    const wasMoved = dragRef.current.moved;
    dragRef.current.dragging = false;
    if (!wasMoved) {
      const hit = findHitStation(e.clientX, e.clientY);
      if (hit) {
        onSelectStation(hit);
        if (deleteSelectionMode && onToggleDeleteSelect) {
          onToggleDeleteSelect(hit.id);
        } else {
          onPlayStation(hit);
        }
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    if (projection === 'globe') {
      setGlobeView((prev) => ({
        ...prev,
        zoom: Math.max(0.7, Math.min(6.0, Number((prev.zoom * factor).toFixed(2)))),
      }));
    } else {
      setFlatView((prev) => ({
        ...prev,
        zoom: Math.max(0.7, Math.min(8.0, Number((prev.zoom * factor).toFixed(2)))),
      }));
    }
  };

  const handleZoomDelta = (dir: 1 | -1) => {
    const mult = dir > 0 ? 1.28 : 0.78;
    if (projection === 'globe') {
      setGlobeView((prev) => ({
        ...prev,
        zoom: Math.max(0.7, Math.min(6.0, Number((prev.zoom * mult).toFixed(2)))),
      }));
    } else {
      setFlatView((prev) => ({
        ...prev,
        zoom: Math.max(0.7, Math.min(8.0, Number((prev.zoom * mult).toFixed(2)))),
      }));
    }
  };

  const handleRotateStep = (deltaDeg: number) => {
    if (projection === 'globe') {
      setGlobeView((prev) => ({ ...prev, rotLng: prev.rotLng + deltaDeg }));
    } else {
      setFlatView((prev) => ({
        ...prev,
        rotationDeg: Math.round((prev.rotationDeg + deltaDeg) % 360),
      }));
    }
  };

  const handleResetCamera = () => {
    if (projection === 'globe') {
      setGlobeView({ rotLng: 10, rotLat: 26, zoom: 1.04, panX: 0, panY: 0 });
    } else {
      setFlatView({ panX: 0, panY: 0, zoom: 1.06, rotationDeg: 0 });
    }
  };

  const focusedStation =
    visibleStations.find((s) => s.id === (selectedStationId ?? activeStationId)) ?? visibleStations[0];
  const broadcastCount = stations.filter((s) => (s.category ?? 'broadcast') === 'broadcast').length;
  const hamCount = stations.filter((s) => s.category === 'ham').length;

  return (
    <div
      ref={containerRef}
      onTouchStart={(e) => {
        if (!hideControlsOnMobile || e.touches.length !== 1) return;
        const t = e.touches[0];
        if (!mobileControlsOpen) {
          if (tryStartRightEdgeSwipe(t.clientX, t.clientY)) {
            e.stopPropagation();
          }
        }
      }}
      onTouchMove={(e) => {
        if (!hideControlsOnMobile || !edgeSwipeRef.current.active || e.touches.length !== 1) return;
        const t = e.touches[0];
        if (handleRightEdgeSwipeMove(t.clientX, t.clientY)) {
          e.stopPropagation();
        }
      }}
      onTouchEnd={endRightEdgeSwipe}
      onTouchCancel={endRightEdgeSwipe}
      className="relative flex h-full min-h-[340px] flex-1 flex-col overflow-hidden bg-[#04080F]"
    >
      <canvas
        ref={canvasRef}
        data-testid="radio-globe-canvas"
        data-projection={projection}
        data-layer={layerFilter}
        data-zoom={projection === 'globe' ? globeView.zoom : flatView.zoom}
        data-rotation={projection === 'flat' ? flatView.rotationDeg : Math.round(globeView.rotLng)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        aria-label={
          projection === 'globe'
            ? 'Interactive high-detail 3D radio globe — drag to rotate, scroll to zoom, click a node to tune in'
            : 'Interactive high-detail 2D flat world radio map — drag to pan, scroll to zoom, rotate controls available'
        }
        className="h-full w-full flex-1 touch-none cursor-grab active:cursor-grabbing"
      />

      {/* Top-Left Mode Switch: 3D Globe <-> Flat Map + Broadcast / HAM Color Legend Filter */}
      <div className="absolute top-3 left-3 flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <SwKey
            size="sm"
            active={projection === 'globe'}
            led
            aria-label="Switch to 3D Globe projection"
            onClick={() => setProjection('globe')}
          >
            <KubaiIcons.Globe size={16} />
            <span>3D Globe</span>
          </SwKey>
          <SwKey
            size="sm"
            active={projection === 'flat'}
            led
            aria-label="Switch to 2D Flat Map projection"
            onClick={() => setProjection('flat')}
          >
            <KubaiIcons.FlatMap size={16} />
            <span>Flat Map</span>
          </SwKey>
        </div>

        {/* Separated Color Point Filter (Amber Broadcast Radio vs Cyan HAM Radio) */}
        <div
          className="flex flex-wrap items-center gap-1 border border-[#243242] bg-[#070E18]/88 p-1 backdrop-blur-xs"
          role="group"
          aria-label="Filter map pins by radio type"
        >
          <button
            type="button"
            data-testid="map-filter-all"
            onClick={() => setLayerFilter('all')}
            className={`px-2 py-1 font-mono-tabular text-[10px] transition-colors cursor-pointer ${
              layerFilter === 'all'
                ? 'bg-[rgba(var(--signal-rgb),0.2)] text-[var(--ink)]'
                : 'text-[#8FA0B2] hover:text-[#ECEAE4]'
            }`}
          >
            ALL ({stations.length})
          </button>
          <button
            type="button"
            data-testid="map-filter-broadcast"
            onClick={() => setLayerFilter('broadcast')}
            className={`inline-flex items-center gap-1.5 px-2 py-1 font-mono-tabular text-[10px] transition-colors cursor-pointer ${
              layerFilter === 'broadcast'
                ? 'bg-[#E8AE5A]/20 text-[#F6CA83]'
                : 'text-[#8FA0B2] hover:text-[#ECEAE4]'
            }`}
          >
            <span className="inline-block h-2 w-2 rounded-full bg-[#F0B65E]" />
            <span>RADIO ({broadcastCount})</span>
          </button>
          <button
            type="button"
            data-testid="map-filter-ham"
            onClick={() => setLayerFilter('ham')}
            className={`inline-flex items-center gap-1.5 px-2 py-1 font-mono-tabular text-[10px] transition-colors cursor-pointer ${
              layerFilter === 'ham'
                ? 'bg-[#22D3EE]/20 text-[#22D3EE]'
                : 'text-[#8FA0B2] hover:text-[#ECEAE4]'
            }`}
          >
            <span className="inline-block h-2 w-2 rotate-45 bg-[#22D3EE]" />
            <span>HAM ({hamCount})</span>
          </button>
        </div>
      </div>

      {/* Subtle right-edge swipe indicator on Android/mobile when vertical globe commands are hidden */}
      {hideControlsOnMobile && !mobileControlsOpen && (
        <div
          data-testid="globe-controls-swipe-edge"
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-0 z-20 h-16 w-1 -translate-y-1/2 rounded-l bg-[var(--signal)]/55"
        />
      )}

      {/* Camera Controls: Vertical slide-in right drawer on Android/mobile (swipe from right); horizontal top-right bar on desktop */}
      <div
        data-testid="globe-camera-controls"
        data-orientation={hideControlsOnMobile ? 'vertical' : 'horizontal'}
        data-controls-open={hideControlsOnMobile ? (mobileControlsOpen ? 'true' : 'false') : 'true'}
        aria-hidden={hideControlsOnMobile && !mobileControlsOpen}
        inert={hideControlsOnMobile && !mobileControlsOpen}
        onTouchStart={(e) => {
          if (!hideControlsOnMobile || !mobileControlsOpen || e.touches.length !== 1) return;
          const t = e.touches[0];
          edgeSwipeRef.current = {
            active: true,
            mode: 'close',
            startX: t.clientX,
            startY: t.clientY,
          };
          e.stopPropagation();
        }}
        onTouchMove={(e) => {
          if (!hideControlsOnMobile || !edgeSwipeRef.current.active || e.touches.length !== 1) return;
          const t = e.touches[0];
          handleRightEdgeSwipeMove(t.clientX, t.clientY);
          e.stopPropagation();
        }}
        onTouchEnd={endRightEdgeSwipe}
        onTouchCancel={endRightEdgeSwipe}
        className={
          hideControlsOnMobile
            ? `absolute top-1/2 right-2 z-30 flex -translate-y-1/2 flex-col items-center gap-1.5 border border-[#243242] bg-[#070E18]/92 p-1.5 backdrop-blur-xs transition-all duration-200 ease-out ${
                mobileControlsOpen
                  ? 'translate-x-0 opacity-100 shadow-[0_12px_32px_rgba(0,0,0,0.55)]'
                  : 'pointer-events-none translate-x-[calc(100%+14px)] opacity-0'
              }`
            : 'absolute top-3 right-3 flex items-center gap-1'
        }
      >
        {projection === 'globe' && (
          <SwKey
            size="icon"
            active={globePanTool}
            aria-label="Toggle globe pan mode"
            title={globePanTool ? 'Drag to Pan' : 'Drag to Rotate (click to Pan)'}
            className="touch-manipulation"
            onClick={() => setGlobePanTool((p) => !p)}
          >
            <KubaiIcons.HandPan size={15} />
          </SwKey>
        )}
        <SwKey
          size="icon"
          aria-label="Rotate left"
          title="Rotate Left"
          className="touch-manipulation"
          onClick={() => handleRotateStep(-18)}
        >
          <KubaiIcons.RotateLeft size={15} />
        </SwKey>
        <SwKey
          size="icon"
          aria-label="Rotate right"
          title="Rotate Right"
          className="touch-manipulation"
          onClick={() => handleRotateStep(18)}
        >
          <KubaiIcons.RotateRight size={15} />
        </SwKey>
        <SwKey
          size="icon"
          aria-label="Zoom in"
          title="Zoom In"
          className="touch-manipulation"
          onClick={() => handleZoomDelta(1)}
        >
          <KubaiIcons.Plus size={16} />
        </SwKey>
        <SwKey
          size="icon"
          aria-label="Zoom out"
          title="Zoom Out"
          className="touch-manipulation"
          onClick={() => handleZoomDelta(-1)}
        >
          <KubaiIcons.Minus size={16} />
        </SwKey>
        <SwKey
          size="icon"
          aria-label="Reset camera view"
          title="Reset View"
          className="touch-manipulation"
          onClick={handleResetCamera}
        >
          <KubaiIcons.Refresh size={15} />
        </SwKey>
      </div>

      {/* Bottom Station Inspector Strip (draggable to Trash bin) */}
      {focusedStation && (
        <div
          data-testid="globe-station-inspector"
          data-station-id={focusedStation.id}
          draggable
          onDragStart={(e) => {
            const ids =
              deleteSelectionMode && selectedDeleteIds.includes(focusedStation.id)
                ? selectedDeleteIds
                : [focusedStation.id];
            onDragStartStations?.(ids);
            e.dataTransfer.effectAllowed = 'move';
            try {
              e.dataTransfer.setData('application/x-aerison-radio-ids', JSON.stringify(ids));
            } catch {
              // ignore dataTransfer restrictions
            }
          }}
          onDragEnd={() => onDragEndStations?.()}
          className="absolute right-3 bottom-3 left-3 flex flex-wrap items-center justify-between gap-2 border border-[#243242] bg-[#070E18]/92 px-3 py-2 backdrop-blur-xs cursor-grab active:cursor-grabbing"
        >
          <div className="min-w-0 flex items-center gap-2.5">
            {deleteSelectionMode && onToggleDeleteSelect && (
              <input
                type="checkbox"
                data-testid="globe-delete-checkbox"
                checked={selectedDeleteIds.includes(focusedStation.id)}
                onChange={() => onToggleDeleteSelect(focusedStation.id)}
                aria-label={`Select ${focusedStation.name} for deletion`}
                className="h-4 w-4 shrink-0 accent-[#E15554] cursor-pointer"
              />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className={`inline-block h-2 w-2 shrink-0 ${
                    focusedStation.category === 'ham'
                      ? 'rotate-45 bg-[#22D3EE]'
                      : 'rounded-full bg-[#F0B65E]'
                  }`}
                />
                <span className="truncate text-sm font-medium text-[#ECEAE4]">
                  {focusedStation.name}
                </span>
                {focusedStation.category === 'ham' && focusedStation.callsign && (
                  <span className="font-mono-tabular text-[11px] font-semibold text-[#22D3EE]">
                    {focusedStation.callsign}
                  </span>
                )}
                <span
                  className={`font-mono-tabular text-[11px] ${
                    focusedStation.category === 'ham' ? 'text-[#22D3EE]' : 'text-[var(--signal)]'
                  }`}
                >
                  {focusedStation.country}
                </span>
                {hoveredCountryName && (
                  <span className="hidden sm:inline font-mono-tabular text-[10px] text-[#98B4CA]">
                    · {hoveredCountryName}
                  </span>
                )}
              </div>
              <div className="font-mono-tabular text-[11px] text-[#8FA0B2] truncate">
                {focusedStation.city} · {focusedStation.genre}
                {focusedStation.frequencyMhz
                  ? ` · ${focusedStation.frequencyMhz}${
                      focusedStation.modulation ? ` (${focusedStation.modulation})` : ''
                    }`
                  : ''}{' '}
                · {focusedStation.protocol} · {focusedStation.codec} {focusedStation.bitrate} kbps
                {projection === 'flat'
                  ? ` · ROT ${Math.round(flatView.rotationDeg)}° · ${flatView.zoom.toFixed(1)}x`
                  : ` · ${globeView.zoom.toFixed(1)}x`}
              </div>
            </div>
          </div>
          {(() => {
            const isFocusedPlaying = Boolean(
              focusedStation.id === activeStationId && isPlaying
            );
            return (
              <SwKey
                size="sm"
                variant="primary"
                data-testid="globe-station-play-toggle"
                aria-label={
                  isFocusedPlaying
                    ? `Stop radio station ${focusedStation.name}`
                    : `Tune in to ${focusedStation.name}`
                }
                onClick={() => onPlayStation(focusedStation)}
              >
                {isFocusedPlaying ? (
                  <>
                    <KubaiIcons.Stop size={14} />
                    <span>Stop</span>
                  </>
                ) : (
                  <>
                    <KubaiIcons.Play size={14} />
                    <span>Tune In</span>
                  </>
                )}
              </SwKey>
            );
          })()}
        </div>
      )}
    </div>
  );
};
