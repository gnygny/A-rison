import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { COUNTRY_COORDS } from '../data/seedData';
import type {
  CountryPresentationMode,
  RadioCategory,
  RadioGroupMode,
  RadioProtocol,
  RadioStation,
} from '../types/audio';
import {
  deduplicateStations,
  groupStationsBy,
  isDuplicateStation,
  parseStationsCsv,
  parseStationsJson,
  parseStationsM3u,
  validateStationInput,
  type StationImportAnalysis,
} from '../utils/audioLogic';
import {
  searchRadioBrowserStations,
  type RadioBrowserOrder,
} from '../utils/radioBrowser';
import { SwFrame, SwKey } from './InstrumentKit';
import { KubaiIcons } from './KubaiIcons';
import { RadioGlobeCanvas } from './RadioGlobeCanvas';
import { SwipeToDeleteRow, TRASH_VANISH_DURATION_MS } from './SwipeDeleteItem';

interface RadioViewProps {
  stations: RadioStation[];
  activeStationId: string | null;
  lastPlayedStationId?: string | null;
  isScreenActive?: boolean;
  isPlaying: boolean;
  onPlayStation: (station: RadioStation) => void;
  onAddStation: (station: RadioStation) => boolean;
  onBulkAddStations: (stations: RadioStation[]) => { added: number; skipped: number };
  onUpdateStation: (station: RadioStation) => void;
  onDeleteStation: (stationId: string) => void;
  onDeleteStations?: (stationIds: string[]) => void;
  onSyncOpenStations: () => Promise<string>;
  pqVaultUpdatedAt: string | null;
  onExportPqVault: (passphrase?: string) => Promise<void>;
  onImportPqVault: (fileText: string, passphrase?: string) => Promise<string>;
  swipeToDeleteEnabled?: boolean;
  isMobileNavMode?: boolean;
  mobileContextMenuOpen?: boolean;
  mobileMainMenuOpen?: boolean;
}

const PROTOCOLS: RadioProtocol[] = ['Icecast 2', 'Shoutcast v2', 'Shoutcast v1', 'HTTP Audio'];
const CODECS = ['MP3', 'OGG', 'FLAC', 'AAC'];

const SAMPLE_JSON = JSON.stringify(
  [
    {
      name: 'Radio Paradise FLAC',
      streamURL: 'https://stream.radioparadise.com/flac',
      protocol: 'Icecast 2',
      genre: 'Eclectic',
      country: 'US',
      countryName: 'United States',
      city: 'Paradise',
      language: 'en',
      languageName: 'English',
      bitrate: 1411,
      codec: 'FLAC',
      lat: 39.7596,
      lng: -121.6219,
    },
    {
      name: 'FIP Jazz Paris',
      streamURL: 'https://icecast.radiofrance.fr/fipjazz-hifi.aac',
      protocol: 'Icecast 2',
      genre: 'Jazz',
      country: 'FR',
      countryName: 'France',
      city: 'Paris',
      language: 'fr',
      languageName: 'French',
      bitrate: 192,
      codec: 'AAC',
      lat: 48.8566,
      lng: 2.3522,
    },
  ],
  null,
  2
);

const SAMPLE_CSV = `name,streamURL,protocol,genre,country,city,language,bitrate,codec,lat,lng
"ByteFM Hamburg",https://bytefm.stream35.radiohost.de/bytefm-main_mp3-128,Icecast 2,Indie,DE,Hamburg,de,128,MP3,53.5511,9.9937
"Radio Meuh Reblochon",https://radiomeuh.ice.infomaniak.ch/radiomeuh-128.mp3,Icecast 2,Eclectic,FR,La Clusaz,fr,128,MP3,45.9042,6.4231`;

const SAMPLE_HAM_JSON = JSON.stringify(
  [
    {
      name: 'W6EK Sierra Foothills 2m Repeater',
      streamURL: 'https://sdr.w6ek.org/stream/145430.mp3',
      protocol: 'Icecast 2',
      category: 'ham',
      callsign: 'W6EK',
      frequencyMhz: '145.430 MHz',
      modulation: 'FM',
      genre: '2m VHF Repeater',
      country: 'US',
      countryName: 'United States',
      city: 'Auburn, CA',
      language: 'en',
      languageName: 'English',
      bitrate: 64,
      codec: 'MP3',
      lat: 38.8966,
      lng: -121.0769,
    },
  ],
  null,
  2
);

const SAMPLE_HAM_CSV = `name,streamURL,category,callsign,frequencyMhz,modulation,genre,country,city,language,bitrate,codec,lat,lng
"VE3TOR Toronto VHF Repeater",https://sdr.ve3tor.ca/vhf.mp3,ham,VE3TOR,146.940 MHz,FM,2m VHF Repeater,CA,Toronto,en,64,MP3,43.6532,-79.3832`;

const SAMPLE_M3U = `#EXTM3U
#EXTINF:-1 tvg-country="FR" tvg-language="French" group-title="Jazz" bitrate="192" codec="AAC",TSF Jazz Paris (192k AAC)
https://tsfjazz.ice.infomaniak.ch/tsfjazz-high.mp3
#EXTINF:-1 tvg-country="GB" tvg-language="English" group-title="Electronic" bitrate="320" codec="MP3",Rinse FM London
https://admin.stream.rinse.fm/proxy/rinse_uk/stream
#EXTINF:-1 tvg-country="CH" tvg-language="French" group-title="Eclectic" bitrate="128" codec="MP3",Couleur 3 RTS Lausanne
https://stream.srg-ssr.ch/m/couleur3/mp3_128`;

const SAMPLE_HAM_M3U = `#EXTM3U
#EXTINF:-1 callsign="HB9GL" freq="145.775 MHz" mode="FM" tvg-country="CH" tvg-language="German" city="Glarus" group-title="2m VHF Repeater" bitrate="64" codec="MP3",HB9GL Alpine 2m Repeater (145.775 MHz FM)
https://sdr.hb9gl.ch/stream/145775.mp3
#EXTINF:-1 callsign="K6KPH" freq="14.050 MHz" mode="CW" tvg-country="US" tvg-language="English" city="Point Reyes, CA" group-title="20m HF CW" bitrate="64" codec="MP3",K6KPH Maritime Amateur CW Monitor (14.050 MHz)
https://sdr.k6kph.org/stream/20m-cw.mp3`;

export const RadioView: React.FC<RadioViewProps> = ({
  stations,
  activeStationId,
  lastPlayedStationId = null,
  isScreenActive = false,
  isPlaying,
  onPlayStation,
  onAddStation,
  onBulkAddStations,
  onUpdateStation,
  onDeleteStation,
  onDeleteStations,
  onSyncOpenStations,
  pqVaultUpdatedAt,
  onExportPqVault,
  onImportPqVault,
  swipeToDeleteEnabled = false,
  isMobileNavMode = false,
  mobileContextMenuOpen = false,
  mobileMainMenuOpen = false,
}) => {
  const initialMemoryStation = useMemo(
    () =>
      lastPlayedStationId
        ? stations.find((s) => s.id === lastPlayedStationId) ?? null
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const [activeCategory, setActiveCategory] = useState<RadioCategory>(
    () => initialMemoryStation?.category ?? 'broadcast'
  );
  const [groupMode, setGroupMode] = useState<RadioGroupMode>('country');
  const [countryPresentation, setCountryPresentation] = useState<CountryPresentationMode>('list');
  const [selectedStationId, setSelectedStationId] = useState<string | null>(
    () => initialMemoryStation?.id ?? stations[0]?.id ?? null
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [syncMessage, setSyncMessage] = useState('');
  const [syncing, setSyncing] = useState(false);

  // Trash multi-selection, confirmation modal, drag-and-drop & vanish animation state
  const [deleteSelectionMode, setDeleteSelectionMode] = useState(false);
  const [selectedDeleteIds, setSelectedDeleteIds] = useState<string[]>([]);
  const [deletingStationIds, setDeletingStationIds] = useState<string[]>([]);
  const [confirmDeleteStations, setConfirmDeleteStations] = useState<RadioStation[] | null>(null);
  const [draggingStationIds, setDraggingStationIds] = useState<string[]>([]);
  const [isTrashOver, setIsTrashOver] = useState(false);
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const shouldScrollToSelectedRef = useRef(Boolean(initialMemoryStation));
  const userSelectedStationRef = useRef(false);
  const restoredMemoryStationRef = useRef(Boolean(initialMemoryStation));
  const wasScreenActiveRef = useRef(isScreenActive);
  const deleteTimersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      deleteTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
      deleteTimersRef.current = [];
    };
  }, []);

  // Radio backup (.aerison-pq) bar state
  const [showVaultBarInGlobe, setShowVaultBarInGlobe] = useState(false);
  const [vaultPassphrase, setVaultPassphrase] = useState('');
  const [vaultStatus, setVaultStatus] = useState('');
  const radioPqImportRef = useRef<HTMLInputElement | null>(null);

  // Add / Edit modal form state
  const [formOpen, setFormOpen] = useState<'add' | 'edit' | null>(null);
  const [addTab, setAddTab] = useState<'single' | 'api' | 'json' | 'csv' | 'm3u'>('single');
  const [importCategory, setImportCategory] = useState<RadioCategory>('broadcast');
  const [importDraft, setImportDraft] = useState('');
  const [importFileInfo, setImportFileInfo] = useState<{ name: string; sizeBytes: number } | null>(
    null
  );
  const [isDraggingImportFile, setIsDraggingImportFile] = useState(false);
  const [importError, setImportError] = useState('');
  const [isImportingBulk, setIsImportingBulk] = useState(false);
  const [importBusyLabel, setImportBusyLabel] = useState('');
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

  // Live fi1.api.radio-browser.info API Search & Import state
  const [rbQueryName, setRbQueryName] = useState('');
  const [rbQueryCountry, setRbQueryCountry] = useState('');
  const [rbQueryTag, setRbQueryTag] = useState('');
  const [rbQueryCodec, setRbQueryCodec] = useState('');
  const [rbQueryBitrateMin, setRbQueryBitrateMin] = useState<number>(128);
  const [rbQueryOrder, setRbQueryOrder] = useState<RadioBrowserOrder>('clickcount');
  const [rbLoading, setRbLoading] = useState(false);
  const [rbError, setRbError] = useState('');
  const [rbMirrorUsed, setRbMirrorUsed] = useState('fi1.api.radio-browser.info');
  const [rbResults, setRbResults] = useState<RadioStation[]>([]);

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [formState, setFormState] = useState({
    id: '',
    name: '',
    streamURL: '',
    protocol: 'Icecast 2' as RadioProtocol,
    category: 'broadcast' as RadioCategory,
    callsign: '',
    frequencyMhz: '',
    modulation: 'FM',
    country: 'FR',
    countryName: 'France',
    city: 'Paris',
    genre: 'Electronic',
    language: 'fr',
    languageName: 'French',
    bitrate: 192,
    codec: 'MP3',
    lat: 48.8566,
    lng: 2.3522,
    homepage: '',
  });

  const broadcastStations = useMemo(
    () => stations.filter((s) => (s.category ?? 'broadcast') === 'broadcast'),
    [stations]
  );
  const hamStations = useMemo(
    () => stations.filter((s) => s.category === 'ham'),
    [stations]
  );

  // Search filter across all stations (for Globe/Map both-color display)
  const searchFilteredAll = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return stations;
    return stations.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.countryName.toLowerCase().includes(q) ||
        s.city.toLowerCase().includes(q) ||
        s.genre.toLowerCase().includes(q) ||
        s.languageName.toLowerCase().includes(q) ||
        (s.callsign && s.callsign.toLowerCase().includes(q)) ||
        (s.frequencyMhz && s.frequencyMhz.toLowerCase().includes(q))
    );
  }, [stations, searchQuery]);

  // Separated list stations for active category (Broadcast Radio vs HAM Radio)
  const filteredCategoryStations = useMemo(
    () => searchFilteredAll.filter((s) => (s.category ?? 'broadcast') === activeCategory),
    [searchFilteredAll, activeCategory]
  );

  const groups = useMemo(
    () => groupStationsBy(filteredCategoryStations, groupMode),
    [filteredCategoryStations, groupMode]
  );

  const selectedStation = useMemo(
    () => stations.find((s) => s.id === selectedStationId) ?? null,
    [stations, selectedStationId]
  );

  // Prune stale delete selection IDs whenever station list changes
  useEffect(() => {
    const valid = new Set(stations.map((s) => s.id));
    setSelectedDeleteIds((prev) => {
      const next = prev.filter((id) => valid.has(id));
      return next.length === prev.length ? prev : next;
    });
    if (stations.length === 0) {
      setDeleteSelectionMode(false);
    }
  }, [stations]);

  // Restore last played radio station if it arrives asynchronously from the encrypted vault or Radio-Browser API
  useEffect(() => {
    if (restoredMemoryStationRef.current || userSelectedStationRef.current) return;
    if (!lastPlayedStationId) return;
    const matched = stations.find((s) => s.id === lastPlayedStationId);
    if (!matched) return;
    restoredMemoryStationRef.current = true;
    setSelectedStationId(matched.id);
    setActiveCategory(matched.category ?? 'broadcast');
    shouldScrollToSelectedRef.current = true;
  }, [lastPlayedStationId, stations]);

  // Scroll to the pointed/remembered station once when entering the Radio screen
  useEffect(() => {
    if (isScreenActive && !wasScreenActiveRef.current && selectedStationId) {
      shouldScrollToSelectedRef.current = true;
    }
    wasScreenActiveRef.current = isScreenActive;
  }, [isScreenActive, selectedStationId]);

  // Keep selected radio visible ONLY when returning from Globe/Map, entering Radio screen, or switching group views.
  // Never scrolls when clicking, selecting, or deleting a station inside the list window.
  useEffect(() => {
    if (!shouldScrollToSelectedRef.current) return;
    if (!selectedStationId) return;
    if (groupMode === 'country' && countryPresentation === 'globe') return;
    shouldScrollToSelectedRef.current = false;
    const container = listContainerRef.current;
    if (!container) return;
    const target = Array.from(container.querySelectorAll<HTMLElement>('[data-station-id]')).find(
      (el) => el.dataset.stationId === selectedStationId
    );
    if (target) {
      const containerRect = container.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      if (containerRect.height > 0) {
        const offsetTop = targetRect.top - containerRect.top + container.scrollTop;
        const desiredTop = Math.max(
          0,
          offsetTop - container.clientHeight / 2 + targetRect.height / 2
        );
        container.scrollTo({ top: desiredTop, behavior: 'smooth' });
      }
    }
  }, [groupMode, countryPresentation, activeCategory, selectedStationId, isScreenActive]);

  const handleSelectStation = (station: RadioStation) => {
    userSelectedStationRef.current = true;
    setSelectedStationId(station.id);
    const cat: RadioCategory = station.category ?? 'broadcast';
    if (cat !== activeCategory) {
      setActiveCategory(cat);
    }
  };

  const handleSwitchGroupMode = (mode: RadioGroupMode) => {
    if (selectedStation) {
      setActiveCategory(selectedStation.category ?? 'broadcast');
      shouldScrollToSelectedRef.current = true;
    }
    setGroupMode(mode);
  };

  const handleSwitchToListPresentation = () => {
    if (selectedStation) {
      setActiveCategory(selectedStation.category ?? 'broadcast');
      shouldScrollToSelectedRef.current = true;
    }
    setCountryPresentation('list');
  };

  const toggleDeleteSelection = (stationId: string) => {
    setSelectedDeleteIds((prev) =>
      prev.includes(stationId) ? prev.filter((id) => id !== stationId) : [...prev, stationId]
    );
  };

  const exitDeleteSelectionMode = () => {
    setDeleteSelectionMode(false);
    setSelectedDeleteIds([]);
  };

  const commitDeleteStations = (unique: string[]) => {
    const savedScrollTop = listContainerRef.current?.scrollTop ?? null;
    shouldScrollToSelectedRef.current = false;

    if (onDeleteStations) {
      onDeleteStations(unique);
    } else {
      unique.forEach((id) => onDeleteStation(id));
    }

    const deletedSet = new Set(unique);
    setDeletingStationIds((prev) => prev.filter((id) => !deletedSet.has(id)));
    setSelectedDeleteIds((prev) => prev.filter((id) => !deletedSet.has(id)));
    if (selectedStationId && deletedSet.has(selectedStationId)) {
      setSelectedStationId(null);
    }

    // Preserve exact window scroll position after the deleted card disappears
    if (savedScrollTop !== null) {
      window.requestAnimationFrame(() => {
        if (listContainerRef.current) {
          listContainerRef.current.scrollTop = savedScrollTop;
        }
      });
    }

    setSyncMessage(`Deleted ${unique.length} radio station${unique.length > 1 ? 's' : ''}`);
    window.setTimeout(() => setSyncMessage(''), 3500);
  };

  const executeDeleteStations = (ids: string[]) => {
    const unique = Array.from(new Set(ids)).filter(
      (id) => Boolean(id) && !deletingStationIds.includes(id)
    );
    if (unique.length === 0) return;

    const deletedSet = new Set(unique);
    shouldScrollToSelectedRef.current = false;
    setSelectedDeleteIds((prev) => prev.filter((id) => !deletedSet.has(id)));

    const isGlobeMode = groupMode === 'country' && countryPresentation === 'globe';
    if (isGlobeMode) {
      commitDeleteStations(unique);
      return;
    }

    // Animate border glow beam + fade to transparent in place without moving the window
    setDeletingStationIds((prev) => Array.from(new Set([...prev, ...unique])));
    const timerId = window.setTimeout(() => {
      deleteTimersRef.current = deleteTimersRef.current.filter((t) => t !== timerId);
      commitDeleteStations(unique);
    }, TRASH_VANISH_DURATION_MS);
    deleteTimersRef.current.push(timerId);
  };

  const requestConfirmDeleteSelected = () => {
    if (selectedDeleteIds.length === 0) return;
    const targets = stations.filter((s) => selectedDeleteIds.includes(s.id));
    if (targets.length === 0) return;
    setConfirmDeleteStations(targets);
  };

  const handleTrashButtonClick = () => {
    if (!deleteSelectionMode) {
      if (stations.length === 0) return;
      setDeleteSelectionMode(true);
      setSelectedDeleteIds([]);
      setSyncMessage('Select radio station(s), then click Trash again to confirm deletion');
      window.setTimeout(() => setSyncMessage(''), 4000);
      return;
    }
    if (selectedDeleteIds.length > 0) {
      requestConfirmDeleteSelected();
    } else {
      exitDeleteSelectionMode();
    }
  };

  const handleDropOnTrash = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsTrashOver(false);
    let idsToRemove = draggingStationIds;
    if (idsToRemove.length === 0) {
      try {
        const raw = e.dataTransfer.getData('application/x-aerison-radio-ids');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) idsToRemove = parsed;
        }
      } catch {
        // ignore invalid drag payload
      }
    }
    if (idsToRemove.length > 0) {
      executeDeleteStations(idsToRemove);
    }
    setDraggingStationIds([]);
  };

  const parsedImport = useMemo(() => {
    if (!importDraft.trim() || addTab === 'single' || addTab === 'api') {
      return {
        stations: [] as RadioStation[],
        uniqueStations: [] as RadioStation[],
        uniqueCount: 0,
        duplicateCount: 0,
        analysis: undefined as StationImportAnalysis | undefined,
        error: undefined as string | undefined,
      };
    }
    const res =
      addTab === 'json'
        ? parseStationsJson(importDraft, importCategory)
        : addTab === 'm3u'
          ? parseStationsM3u(importDraft, importCategory)
          : parseStationsCsv(importDraft, importCategory);
    const dedup = deduplicateStations(res.stations, stations);
    return {
      stations: res.stations,
      uniqueStations: dedup.added,
      uniqueCount: dedup.added.length,
      duplicateCount: dedup.skippedCount,
      analysis: res.analysis,
      error: res.error,
    };
  }, [importDraft, addTab, importCategory, stations]);

  const openAddForm = (initialTab: 'single' | 'api' | 'json' | 'csv' | 'm3u' = 'single') => {
    setFormErrors({});
    setAddTab(initialTab);
    setImportCategory(activeCategory);
    setImportDraft('');
    setImportFileInfo(null);
    setImportError('');
    setFormState({
      id: '',
      name: '',
      streamURL: '',
      protocol: 'Icecast 2',
      category: activeCategory,
      callsign: '',
      frequencyMhz: activeCategory === 'ham' ? '145.500 MHz' : '',
      modulation: 'FM',
      country: 'FR',
      countryName: 'France',
      city: '',
      genre: activeCategory === 'ham' ? '2m VHF Repeater' : '',
      language: 'en',
      languageName: 'English',
      bitrate: activeCategory === 'ham' ? 64 : 192,
      codec: 'MP3',
      lat: 48.8566,
      lng: 2.3522,
      homepage: '',
    });
    setFormOpen('add');
  };

  const openEditForm = () => {
    if (!selectedStation) return;
    setFormErrors({});
    setAddTab('single');
    const cat: RadioCategory = selectedStation.category ?? 'broadcast';
    setImportCategory(cat);
    setFormState({
      id: selectedStation.id,
      name: selectedStation.name,
      streamURL: selectedStation.streamURL,
      protocol: selectedStation.protocol,
      category: cat,
      callsign: selectedStation.callsign ?? '',
      frequencyMhz: selectedStation.frequencyMhz ?? '',
      modulation: selectedStation.modulation ?? 'FM',
      country: selectedStation.country,
      countryName: selectedStation.countryName,
      city: selectedStation.city,
      genre: selectedStation.genre,
      language: selectedStation.language,
      languageName: selectedStation.languageName,
      bitrate: selectedStation.bitrate,
      codec: selectedStation.codec,
      lat: selectedStation.lat,
      lng: selectedStation.lng,
      homepage: selectedStation.homepage,
    });
    setFormOpen('edit');
  };

  const handleCountryCodeChange = (code: string) => {
    const upper = code.toUpperCase();
    const known = COUNTRY_COORDS[upper];
    setFormState((prev) => ({
      ...prev,
      country: upper,
      countryName: known ? known.name : prev.countryName,
      lat: known ? known.lat : prev.lat,
      lng: known ? known.lng : prev.lng,
    }));
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateStationInput(formState);
    const existingToCheck =
      formOpen === 'edit' && formState.id
        ? stations.filter((s) => s.id !== formState.id)
        : stations;
    if (
      !errs.streamURL &&
      formState.streamURL.trim() &&
      isDuplicateStation(
        {
          name: formState.name.trim(),
          streamURL: formState.streamURL.trim(),
          country: formState.country.trim().toUpperCase(),
          category: formState.category,
        },
        existingToCheck
      )
    ) {
      errs.streamURL =
        'Duplicate station blocked: this stream URL or station already exists.';
    }
    if (Object.keys(errs).length > 0) {
      setFormErrors(errs);
      return;
    }

    const payload: RadioStation = {
      id: formOpen === 'edit' && formState.id ? formState.id : `custom-${formState.category}-${Date.now()}`,
      name: formState.name.trim(),
      streamURL: formState.streamURL.trim(),
      protocol: formState.protocol,
      category: formState.category,
      ...(formState.category === 'ham' && formState.callsign.trim()
        ? { callsign: formState.callsign.trim().toUpperCase() }
        : {}),
      ...(formState.category === 'ham' && formState.frequencyMhz.trim()
        ? { frequencyMhz: formState.frequencyMhz.trim() }
        : {}),
      ...(formState.category === 'ham' && formState.modulation.trim()
        ? { modulation: formState.modulation.trim().toUpperCase() }
        : {}),
      genre: formState.genre.trim(),
      country: formState.country.trim().toUpperCase(),
      countryName: formState.countryName.trim() || formState.country.trim().toUpperCase(),
      city: formState.city.trim() || formState.countryName.trim() || 'Broadcast',
      language: formState.language.trim().toLowerCase() || 'en',
      languageName: formState.languageName.trim() || 'English',
      bitrate: Number(formState.bitrate),
      codec: formState.codec,
      homepage: formState.homepage.trim(),
      lat: Number(formState.lat),
      lng: Number(formState.lng),
      isCustom: true,
    };

    if (formOpen === 'edit') {
      const others = stations.filter((s) => s.id !== payload.id);
      if (isDuplicateStation(payload, others)) {
        setFormErrors({
          streamURL: 'Duplicate station detected: another station already uses this stream URL or name/country.',
        });
        return;
      }
      onUpdateStation(payload);
    } else {
      if (isDuplicateStation(payload, stations)) {
        setFormErrors({
          streamURL: 'Duplicate station blocked: this stream URL or station already exists.',
        });
        return;
      }
      const added = onAddStation(payload);
      if (!added) {
        setFormErrors({
          streamURL: 'Duplicate station blocked: this stream URL or station already exists.',
        });
        return;
      }
      setActiveCategory(payload.category ?? 'broadcast');
      setSelectedStationId(payload.id);
      setSyncMessage(`Added ${payload.category === 'ham' ? 'HAM' : 'Radio'} station "${payload.name}"`);
      window.setTimeout(() => setSyncMessage(''), 3500);
    }
    setFormOpen(null);
  };

  const handleBulkImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isImportingBulk) return;
    if (!importDraft.trim()) {
      setImportError(`Paste or upload a ${addTab.toUpperCase()} file first.`);
      return;
    }
    setIsImportingBulk(true);
    setImportBusyLabel(`Importing ${addTab.toUpperCase()} stations...`);
    setImportError('');
    try {
      // Yield a paint frame so the left-side spinner renders visibly during parsing & bulk insert
      await new Promise((resolve) => window.setTimeout(resolve, 140));
      const result =
        addTab === 'json'
          ? parseStationsJson(importDraft, importCategory)
          : addTab === 'm3u'
            ? parseStationsM3u(importDraft, importCategory)
            : parseStationsCsv(importDraft, importCategory);
      if (result.error || result.stations.length === 0) {
        setImportError(result.error ?? 'No valid radio stations found.');
        return;
      }
      const stats = onBulkAddStations(result.stations);
      if (stats.added === 0) {
        setImportError(`All ${stats.skipped} station(s) are duplicates and were skipped.`);
        return;
      }
      const firstCat = result.stations[0].category ?? importCategory;
      setActiveCategory(firstCat);
      setSelectedStationId(result.stations[0].id);
      setSyncMessage(
        `Imported ${stats.added} ${firstCat === 'ham' ? 'HAM' : 'Radio'} station(s)${
          stats.skipped > 0 ? ` · ${stats.skipped} duplicate(s) skipped` : ''
        }`
      );
      window.setTimeout(() => setSyncMessage(''), 4500);
      setFormOpen(null);
    } finally {
      setIsImportingBulk(false);
      setImportBusyLabel('');
    }
  };

  const loadImportFile = async (file: File) => {
    setIsImportingBulk(true);
    setImportBusyLabel(`Reading ${file.name}...`);
    setImportError('');
    try {
      const [text] = await Promise.all([
        file.text(),
        new Promise((resolve) => window.setTimeout(resolve, 120)),
      ]);
      setImportDraft(text);
      setImportFileInfo({ name: file.name, sizeBytes: file.size });
      const lower = file.name.toLowerCase();
      const trimmed = text.replace(/^\uFEFF/, '').trimStart();
      if (
        lower.endsWith('.m3u') ||
        lower.endsWith('.m3u8') ||
        /^#EXTM3U/i.test(trimmed) ||
        /^#EXTINF:/i.test(trimmed)
      ) {
        setAddTab('m3u');
      } else if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
        setAddTab('csv');
      } else if (lower.endsWith('.json') || lower.endsWith('.geojson') || lower.endsWith('.ndjson')) {
        setAddTab('json');
      }
    } finally {
      setIsImportingBulk(false);
      setImportBusyLabel('');
    }
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await loadImportFile(file);
    e.target.value = '';
  };

  const handleImportDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingImportFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await loadImportFile(file);
    }
  };

  const handleRadioBrowserSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setRbLoading(true);
    setRbError('');
    try {
      const res = await searchRadioBrowserStations({
        name: rbQueryName,
        countrycode: rbQueryCountry,
        tag: rbQueryTag || (importCategory === 'ham' ? 'ham' : ''),
        codec: rbQueryCodec,
        bitrateMin: rbQueryBitrateMin,
        order: rbQueryOrder,
        limit: 40,
        httpsOnly: importCategory !== 'ham',
        hasGeoInfo: !rbQueryName.trim() && !rbQueryCountry.trim() && !rbQueryTag.trim(),
        defaultCategory: importCategory,
      });
      setRbMirrorUsed(res.mirror);
      setRbResults(res.stations);
      if (res.stations.length === 0) {
        setRbError('No matching active streams found. Try broadening filters.');
      }
    } catch {
      setRbError('Unable to reach fi1.api.radio-browser.info. Check connectivity and retry.');
    } finally {
      setRbLoading(false);
    }
  };

  const rbDedupSummary = useMemo(
    () => deduplicateStations(rbResults, stations),
    [rbResults, stations]
  );

  const handleSync = async () => {
    setSyncing(true);
    const msg = await onSyncOpenStations();
    setSyncMessage(msg);
    setSyncing(false);
    window.setTimeout(() => setSyncMessage(''), 4000);
  };

  return (
    <div className="relative flex h-full min-h-0 flex-row gap-3 p-3 sm:p-5">
      {/* Vertical Bar Icons-Only Menu: Hidden on Android until 1st left-swipe */}
      <div
        data-testid="radio-vertical-menu"
        data-menu-visible={!isMobileNavMode || mobileContextMenuOpen ? 'true' : 'false'}
        aria-hidden={isMobileNavMode && !mobileContextMenuOpen}
        className={
          isMobileNavMode
            ? `absolute inset-y-3 z-40 flex transition-all duration-200 ease-out ${
                mobileContextMenuOpen
                  ? mobileMainMenuOpen
                    ? 'left-[68px] translate-x-0 opacity-100'
                    : 'left-2 translate-x-0 opacity-100'
                  : 'left-2 -translate-x-[130%] opacity-0 pointer-events-none'
              }`
            : 'flex shrink-0'
        }
      >
        <SwFrame
          className={`flex w-[54px] shrink-0 flex-col items-center gap-1.5 py-2.5 px-1.5 ${
            isMobileNavMode ? 'bg-[var(--panel-bg)] shadow-[12px_0_32px_rgba(0,0,0,0.72)]' : ''
          }`}
        >
        <SwKey
          size="icon"
          aria-label="Add radio station"
          title="Add radio station / Import M3U, JSON & CSV"
          onClick={() => openAddForm('single')}
        >
          <KubaiIcons.Plus size={19} />
        </SwKey>
        <SwKey
          size="icon"
          disabled={!selectedStation}
          aria-label="Modify selected radio station"
          title="Modify selected station"
          onClick={openEditForm}
        >
          <KubaiIcons.Edit size={18} />
        </SwKey>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            setIsTrashOver(true);
          }}
          onDragLeave={() => setIsTrashOver(false)}
          onDrop={handleDropOnTrash}
          className="relative"
        >
          <SwKey
            size="icon"
            variant="danger"
            active={deleteSelectionMode || isTrashOver}
            disabled={stations.length === 0}
            data-testid="radio-trash-btn"
            data-drag-over={isTrashOver ? 'true' : 'false'}
            aria-pressed={deleteSelectionMode}
            aria-label={
              deleteSelectionMode
                ? selectedDeleteIds.length > 0
                  ? `Delete ${selectedDeleteIds.length} selected radio station(s)`
                  : 'Exit radio delete selection mode'
                : 'Select radio stations to delete, or drag a radio here to delete'
            }
            title={
              deleteSelectionMode
                ? selectedDeleteIds.length > 0
                  ? `Click to confirm deleting ${selectedDeleteIds.length} station(s), or drop a radio here`
                  : 'Click to cancel selection, or drop a radio here to delete'
                : 'Click to select radios to delete, or drag & drop a radio here to delete'
            }
            onClick={handleTrashButtonClick}
            className={
              isTrashOver
                ? '!border-dashed !border-[#E15554] !bg-[#E15554]/25 !text-[#FFD1D1] scale-105'
                : deleteSelectionMode
                  ? '!border-[#E15554] !bg-[#E15554]/20 !text-[#F18B8B]'
                  : ''
            }
          >
            <KubaiIcons.Trash size={18} />
          </SwKey>
          {deleteSelectionMode && selectedDeleteIds.length > 0 && (
            <span
              data-testid="radio-trash-count-badge"
              className="pointer-events-none absolute -top-1 -right-1 inline-flex h-4 min-w-[16px] items-center justify-center bg-[#E15554] px-1 font-mono-tabular text-[9px] font-bold text-white"
            >
              {selectedDeleteIds.length}
            </span>
          )}
        </div>

        {/* Required visual separator */}
        <div role="separator" className="my-1.5 h-px w-8 bg-[var(--hairline-strong)]" />

        <SwKey
          size="icon"
          active={groupMode === 'country'}
          led
          data-testid="radio-group-country-btn"
          aria-label="Browse radio stations by country"
          title="Per Country"
          onClick={() => handleSwitchGroupMode('country')}
        >
          <KubaiIcons.CountryPin size={19} />
        </SwKey>
        <SwKey
          size="icon"
          active={groupMode === 'style'}
          led
          data-testid="radio-group-style-btn"
          aria-label="Browse radio stations by music style or band and mode"
          title={activeCategory === 'ham' ? 'Per Band / Mode' : 'Per Style / Band'}
          onClick={() => handleSwitchGroupMode('style')}
        >
          <KubaiIcons.MusicStyle size={19} />
        </SwKey>
        <SwKey
          size="icon"
          active={groupMode === 'language'}
          led
          data-testid="radio-group-language-btn"
          aria-label="Browse radio stations by language"
          title="Per Language"
          onClick={() => handleSwitchGroupMode('language')}
        >
          <KubaiIcons.Language size={19} />
        </SwKey>

        <div className="mt-auto flex flex-col items-center gap-1.5 pt-2">
          <SwKey
            size="icon"
            active={showVaultBarInGlobe}
            aria-label="Toggle radio backup controls"
            title="Save / Load .aerison-pq Radio Backup"
            onClick={() => setShowVaultBarInGlobe((v) => !v)}
          >
            <KubaiIcons.LockShield size={17} />
          </SwKey>
          <SwKey
            size="icon"
            disabled={syncing}
            aria-label="Sync Radio-Browser API and OpenStations catalog"
            title="Sync api.radio-browser.info & OpenStations"
            onClick={handleSync}
          >
            <KubaiIcons.Refresh size={17} />
          </SwKey>
        </div>
      </SwFrame>
      </div>

      {/* Main Radio Viewport */}
      <SwFrame
        label={`${activeCategory === 'ham' ? 'HAM AMATEUR RADIO' : 'OPENSTATIONS RADIO'} · ${
          groupMode === 'country'
            ? 'PER COUNTRY'
            : groupMode === 'style'
              ? activeCategory === 'ham'
                ? 'PER BAND / MODE'
                : 'PER MUSIC STYLE'
              : 'PER LANGUAGE'
        }`}
        rightSlot={
          <div className="flex items-center gap-2">
            {/* When "By Country" is selected, show the 2 Presentation Mode icons: List or Globe */}
            {groupMode === 'country' && (
              <div className="flex items-center gap-1 border border-[var(--hairline)] bg-[var(--well-bg)] p-0.5">
                <button
                  type="button"
                  data-testid="radio-presentation-list-btn"
                  aria-label="Country presentation mode: List"
                  title="List view"
                  onClick={handleSwitchToListPresentation}
                  className={`inline-flex h-8 w-8 items-center justify-center transition-colors cursor-pointer ${
                    countryPresentation === 'list'
                      ? 'bg-[rgba(var(--signal-rgb),0.18)] text-[var(--signal)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <KubaiIcons.ListRows size={17} />
                </button>
                <button
                  type="button"
                  data-testid="radio-presentation-globe-btn"
                  aria-label="Country presentation mode: Globe"
                  title="3D Globe & Flat Map view"
                  onClick={() => setCountryPresentation('globe')}
                  className={`inline-flex h-8 w-8 items-center justify-center transition-colors cursor-pointer ${
                    countryPresentation === 'globe'
                      ? 'bg-[rgba(var(--signal-rgb),0.18)] text-[var(--signal)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <KubaiIcons.Globe size={17} />
                </button>
              </div>
            )}
            <span className="hidden sm:inline font-mono-tabular text-[11px] text-[var(--ink-muted)]">
              {groupMode === 'country' && countryPresentation === 'globe'
                ? `${searchFilteredAll.length} TOTAL`
                : `${filteredCategoryStations.length} ${activeCategory === 'ham' ? 'HAM' : 'RADIO'}`}
            </span>
          </div>
        }
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        {/* Separated Broadcast Radio / HAM Radio Switcher + Search Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--hairline)] bg-[rgba(var(--well-rgb),0.65)] px-3 py-2">
          <div
            className="flex items-center gap-1 border border-[var(--hairline)] bg-[var(--well-bg)] p-0.5"
            role="tablist"
            aria-label="Radio directory category"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeCategory === 'broadcast'}
              data-testid="radio-tab-broadcast"
              onClick={() => setActiveCategory('broadcast')}
              className={`inline-flex min-h-[30px] items-center gap-1.5 px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                activeCategory === 'broadcast'
                  ? 'bg-[rgba(var(--signal-rgb),0.18)] text-[var(--signal)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <span className="inline-block h-2 w-2 rounded-full bg-[#E8AE5A]" />
              <KubaiIcons.Radio size={14} />
              <span>Broadcast Radio</span>
              <span className="font-mono-tabular text-[10px] opacity-80">
                {broadcastStations.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeCategory === 'ham'}
              data-testid="radio-tab-ham"
              onClick={() => setActiveCategory('ham')}
              className={`inline-flex min-h-[30px] items-center gap-1.5 px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                activeCategory === 'ham'
                  ? 'bg-[#22D3EE]/18 text-[#22D3EE]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <span className="inline-block h-2 w-2 rotate-45 bg-[#22D3EE]" />
              <KubaiIcons.AntennaHam size={14} />
              <span>HAM Radio</span>
              <span className="font-mono-tabular text-[10px] opacity-80">{hamStations.length}</span>
            </button>
          </div>

          <div className="relative flex flex-1 min-w-[170px] max-w-sm items-center">
            <KubaiIcons.Search
              size={15}
              className="pointer-events-none absolute left-2.5 text-[var(--ink-muted)]"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                activeCategory === 'ham'
                  ? 'Filter HAM callsigns, MHz, repeaters, countries...'
                  : 'Filter stations, countries, styles, languages...'
              }
              aria-label="Filter radio stations"
              className="w-full border border-[var(--hairline)] bg-[var(--well-bg)] py-1.5 pl-8 pr-3 text-xs text-[var(--ink)] placeholder-[var(--ink-muted)] focus:border-[var(--signal)] focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SwKey
              size="icon"
              data-testid="radio-quick-import-m3u-btn"
              aria-label="Import radio playlist file"
              title="Import .m3u / .m3u8 radio stations"
              onClick={() => openAddForm('m3u')}
              className="h-8 w-8"
            >
              <KubaiIcons.Import size={15} />
            </SwKey>
            {syncMessage && (
              <span className="font-mono-tabular text-[11px] text-[var(--signal)]">{syncMessage}</span>
            )}
          </div>
        </div>

        {/* Hidden file picker for .aerison-pq radio backup import */}
        <input
          ref={radioPqImportRef}
          type="file"
          accept=".aerison-pq,.sonor-pq,.json"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const text = await file.text();
            const msg = await onImportPqVault(text, vaultPassphrase.trim() || undefined);
            setVaultStatus(msg);
            window.setTimeout(() => setVaultStatus(''), 4500);
            e.target.value = '';
          }}
          className="hidden"
        />

        {/* Compact Radio Backup Strip (always shown in List view, toggleable in Globe view) */}
        {(groupMode !== 'country' || countryPresentation !== 'globe' || showVaultBarInGlobe) && (
          <div
            data-testid="radio-pq-vault-bar"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--hairline)] bg-[rgba(var(--panel-rgb),0.72)] px-3 py-1.5"
          >
            <div className="flex items-center gap-2 text-xs text-[var(--ink)]">
              <KubaiIcons.LockShield size={15} className="text-[var(--signal)] shrink-0" />
              <span className="font-mono-tabular text-[11px]">
                {broadcastStations.length} RADIO · {hamStations.length} HAM
              </span>
              {pqVaultUpdatedAt && !vaultStatus && (
                <span className="hidden lg:inline font-mono-tabular text-[10px] text-[var(--ink-muted)]">
                  · AUTO-SAVED
                </span>
              )}
              {vaultStatus && (
                <span className="font-mono-tabular text-[11px] text-[var(--signal)]">
                  · {vaultStatus}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="password"
                value={vaultPassphrase}
                onChange={(e) => setVaultPassphrase(e.target.value)}
                placeholder="Optional passphrase..."
                aria-label="Optional passphrase for .aerison-pq file"
                className="min-h-[30px] w-40 border border-[var(--hairline)] bg-[var(--well-bg)] px-2 text-xs text-[var(--ink)] placeholder-[var(--ink-muted)] focus:border-[var(--signal)] focus:outline-none"
              />
              <SwKey
                size="sm"
                variant="primary"
                data-testid="radio-export-pq-btn"
                aria-label="Save radio stations to .aerison-pq file"
                onClick={async () => {
                  await onExportPqVault(vaultPassphrase.trim() || undefined);
                  setVaultStatus(`Saved ${stations.length} stations to aerison-vault.aerison-pq`);
                  window.setTimeout(() => setVaultStatus(''), 4000);
                }}
              >
                <KubaiIcons.Import size={13} />
                <span>Save .aerison-pq</span>
              </SwKey>
              <SwKey
                size="sm"
                data-testid="radio-import-pq-btn"
                aria-label="Load radio stations from .aerison-pq file"
                onClick={() => radioPqImportRef.current?.click()}
              >
                <KubaiIcons.Upload size={13} />
                <span>Load .aerison-pq</span>
              </SwKey>
            </div>
          </div>
        )}

        {/* Delete Selection Toolbar when Trash mode is active */}
        {deleteSelectionMode && (
          <div
            data-testid="radio-delete-selection-bar"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E15554]/50 bg-[#E15554]/12 px-3 py-1.5"
          >
            <span className="font-mono-tabular text-[11px] text-[#F4B4B4]">
              DELETE MODE · {selectedDeleteIds.length} SELECTED · Click Trash to confirm or drag any radio to Trash
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="radio-delete-select-all-btn"
                onClick={() => {
                  const pool =
                    groupMode === 'country' && countryPresentation === 'globe'
                      ? searchFilteredAll
                      : filteredCategoryStations;
                  if (selectedDeleteIds.length >= pool.length && pool.length > 0) {
                    setSelectedDeleteIds([]);
                  } else {
                    setSelectedDeleteIds(pool.map((s) => s.id));
                  }
                }}
                className="border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-2 py-0.5 font-mono-tabular text-[10px] text-[var(--ink)] hover:border-[var(--signal)] cursor-pointer"
              >
                Select All
              </button>
              <SwKey
                size="sm"
                variant="danger"
                disabled={selectedDeleteIds.length === 0}
                data-testid="radio-delete-bar-trigger-btn"
                onClick={requestConfirmDeleteSelected}
              >
                <KubaiIcons.Trash size={13} />
                <span>Delete ({selectedDeleteIds.length})</span>
              </SwKey>
              <SwKey size="sm" onClick={exitDeleteSelectionMode}>
                Cancel
              </SwKey>
            </div>
          </div>
        )}

        {/* Globe & Flat Map Presentation (Both Broadcast Amber + HAM Cyan pins) OR Separated Grouped List */}
        {groupMode === 'country' && countryPresentation === 'globe' ? (
          <RadioGlobeCanvas
            stations={searchFilteredAll}
            activeStationId={activeStationId}
            isPlaying={isPlaying}
            selectedStationId={selectedStationId}
            deleteSelectionMode={deleteSelectionMode}
            selectedDeleteIds={selectedDeleteIds}
            onToggleDeleteSelect={toggleDeleteSelection}
            onDragStartStations={setDraggingStationIds}
            onDragEndStations={() => {
              setDraggingStationIds([]);
              setIsTrashOver(false);
            }}
            onSelectStation={handleSelectStation}
            onPlayStation={(st) => {
              handleSelectStation(st);
              onPlayStation(st);
            }}
            hideControlsOnMobile={swipeToDeleteEnabled}
          />
        ) : (
          <div ref={listContainerRef} className="flex-1 overflow-y-auto p-3 space-y-4">
            {groups.length === 0 ? (
              <div className="flex h-48 flex-col items-center justify-center gap-2 text-sm text-[var(--ink-muted)]">
                {activeCategory === 'ham' ? (
                  <KubaiIcons.AntennaHam size={28} className="text-[#22D3EE]" />
                ) : (
                  <KubaiIcons.Radio size={28} className="text-[var(--ink-muted)]" />
                )}
                <p>
                  No {activeCategory === 'ham' ? 'HAM radio' : 'broadcast radio'} stations match "
                  {searchQuery}".
                </p>
              </div>
            ) : (
              groups.map((grp) => (
                <div key={grp.key} className="space-y-1.5">
                  <div className="flex items-center justify-between border-b border-[var(--hairline)] pb-1">
                    <h2 className="font-display text-sm font-semibold text-[var(--ink)]">
                      {grp.label}
                    </h2>
                    <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)]">
                      {grp.stations.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 md:grid-cols-2">
                    {grp.stations.map((st) => {
                      const isPlayingThis = st.id === activeStationId && isPlaying;
                      const isSel = st.id === selectedStationId;
                      const isDeleting = deletingStationIds.includes(st.id);
                      const isDeleteChecked =
                        deleteSelectionMode && selectedDeleteIds.includes(st.id);
                      const isHam = st.category === 'ham';
                      return (
                        <SwipeToDeleteRow
                          key={st.id}
                          enabled={swipeToDeleteEnabled}
                          isDeleting={isDeleting}
                          deleteAriaLabel={`Delete radio station ${st.name}`}
                          testId="radio-station-swipe-row"
                          beamTestId="radio-delete-glow-beam"
                          onRequestDelete={() => executeDeleteStations([st.id])}
                        >
                          <div
                            data-testid={isHam ? 'ham-station-card' : 'broadcast-station-card'}
                            data-station-id={st.id}
                            data-selected={isSel ? 'true' : 'false'}
                            data-last-played={st.id === lastPlayedStationId ? 'true' : 'false'}
                            data-deleting={isDeleting ? 'true' : 'false'}
                            draggable={!isDeleting && !swipeToDeleteEnabled}
                            onDragStart={(e) => {
                              if (isDeleting) return;
                              const ids = isDeleteChecked ? selectedDeleteIds : [st.id];
                              setDraggingStationIds(ids);
                              e.dataTransfer.effectAllowed = 'move';
                              try {
                                e.dataTransfer.setData(
                                  'application/x-aerison-radio-ids',
                                  JSON.stringify(ids)
                                );
                              } catch {
                                // ignore dataTransfer restrictions
                              }
                            }}
                            onDragEnd={() => {
                              setDraggingStationIds([]);
                              setIsTrashOver(false);
                            }}
                            onClick={() => {
                              if (isDeleting) return;
                              userSelectedStationRef.current = true;
                              setSelectedStationId(st.id);
                              if (deleteSelectionMode) {
                                toggleDeleteSelection(st.id);
                              }
                            }}
                            className={`relative flex items-center justify-between gap-2.5 border px-3 py-2.5 transition-colors select-none ${
                              isDeleting
                                ? 'pointer-events-none border-[#E15554]/85 bg-[#E15554]/14'
                                : isDeleteChecked
                                  ? 'cursor-pointer border-[#E15554] bg-[#E15554]/15'
                                  : isPlayingThis
                                    ? isHam
                                      ? 'cursor-pointer border-[#22D3EE] bg-[#22D3EE]/12'
                                      : 'cursor-pointer border-[var(--signal)] bg-[rgba(var(--signal-rgb),0.12)]'
                                    : isSel
                                      ? isHam
                                        ? 'cursor-pointer border-[#22D3EE]/80 bg-[#22D3EE]/10 ring-1 ring-[#22D3EE]/40'
                                        : 'cursor-pointer border-[var(--signal)]/80 bg-[rgba(var(--signal-rgb),0.08)] ring-1 ring-[rgba(var(--signal-rgb),0.35)]'
                                      : 'cursor-pointer border-[var(--hairline)] bg-[var(--well-bg)] hover:border-[var(--hairline-strong)]'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              {deleteSelectionMode && (
                                <input
                                  type="checkbox"
                                  data-testid="radio-delete-checkbox"
                                  checked={isDeleteChecked}
                                  onChange={() => {}}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedStationId(st.id);
                                    toggleDeleteSelection(st.id);
                                  }}
                                  aria-label={`Select ${st.name} for deletion`}
                                  className="h-4 w-4 shrink-0 accent-[#E15554] cursor-pointer"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`inline-block h-2 w-2 shrink-0 ${
                                      isHam ? 'rotate-45 bg-[#22D3EE]' : 'rounded-full bg-[#E8AE5A]'
                                    }`}
                                  />
                                  <span
                                    className={`truncate text-sm font-medium ${
                                      isPlayingThis || isSel
                                        ? isHam
                                          ? 'text-[#22D3EE]'
                                          : 'text-[var(--signal)]'
                                        : 'text-[var(--ink)]'
                                    }`}
                                  >
                                    {st.name}
                                  </span>
                                  {isHam && st.callsign && (
                                    <span className="font-mono-tabular text-[11px] font-semibold text-[#22D3EE] shrink-0">
                                      {st.callsign}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 font-mono-tabular text-[11px] text-[var(--ink-muted)] truncate">
                                  {st.city}, {st.country} · {st.genre}
                                  {isHam && st.frequencyMhz
                                    ? ` · ${st.frequencyMhz}${st.modulation ? ` (${st.modulation})` : ''}`
                                    : ''}{' '}
                                  · {st.protocol} · {st.codec} {st.bitrate} kbps
                                </div>
                              </div>
                            </div>
                            <SwKey
                              size="icon"
                              variant={isPlayingThis ? 'primary' : 'default'}
                              data-testid="radio-station-play-btn"
                              aria-pressed={isPlayingThis}
                              aria-label={
                                isPlayingThis
                                  ? `Stop radio station ${st.name}`
                                  : `Play radio station ${st.name}`
                              }
                              title={isPlayingThis ? 'Stop station' : 'Play station'}
                              className="touch-manipulation"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedStationId(st.id);
                                onPlayStation(st);
                              }}
                            >
                              {isPlayingThis ? (
                                <KubaiIcons.Stop size={15} />
                              ) : (
                                <KubaiIcons.Play size={15} />
                              )}
                            </SwKey>
                          </div>
                        </SwipeToDeleteRow>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </SwFrame>

      {/* Add / Modify Radio Station Full Details Modal + JSON/CSV Bulk Importer (Portaled) */}
      {formOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={formOpen === 'add' ? 'Add Radio Station' : 'Modify Radio Station'}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          >
            <SwFrame
              label={
                formOpen === 'add'
                  ? 'ADD RADIO STATION · SINGLE / RADIO-BROWSER API / JSON / CSV / M3U'
                  : 'MODIFY RADIO STATION'
              }
              rightSlot={
                <button
                  type="button"
                  aria-label="Close station form"
                  onClick={() => setFormOpen(null)}
                  className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <KubaiIcons.Close size={18} />
                </button>
              }
              className="w-full max-w-2xl max-h-[90vh] overflow-y-auto !bg-[var(--panel-bg)]"
            >
              {/* Mode Tabs & Broadcast Radio / HAM Radio Selector */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--hairline)] bg-[var(--well-bg)] px-4 py-2">
                {formOpen === 'add' ? (
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        { id: 'single', label: 'Single Station' },
                        { id: 'api', label: 'Radio-Browser API' },
                        { id: 'json', label: 'Import JSON' },
                        { id: 'csv', label: 'Import CSV' },
                        { id: 'm3u', label: 'Import M3U' },
                      ] as const
                    ).map((tab) => (
                      <SwKey
                        key={tab.id}
                        size="sm"
                        data-testid={`radio-tab-import-${tab.id}`}
                        active={addTab === tab.id}
                        led
                        onClick={() => {
                          setAddTab(tab.id);
                          setImportError('');
                          if (tab.id === 'api' && rbResults.length === 0 && !rbLoading) {
                            void handleRadioBrowserSearch();
                          }
                        }}
                      >
                        {tab.label}
                      </SwKey>
                    ))}
                  </div>
                ) : (
                  <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)]">
                    STATION TYPE
                  </span>
                )}

                {/* Radio vs HAM Radio Selector (applies to Single Add, Edit, JSON Import & CSV Import) */}
                <div
                  className="flex items-center gap-1 border border-[var(--hairline)] bg-[var(--panel-bg)] p-0.5"
                  role="group"
                  aria-label="Select Broadcast Radio or HAM Radio"
                >
                  <button
                    type="button"
                    data-testid="modal-category-broadcast"
                    onClick={() => {
                      setImportCategory('broadcast');
                      setFormState((prev) => ({ ...prev, category: 'broadcast' }));
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                      (addTab === 'single' ? formState.category : importCategory) === 'broadcast'
                        ? 'bg-[#E8AE5A]/20 text-[#F6CA83]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <span className="h-2 w-2 rounded-full bg-[#E8AE5A]" />
                    <span>Radio</span>
                  </button>
                  <button
                    type="button"
                    data-testid="modal-category-ham"
                    onClick={() => {
                      setImportCategory('ham');
                      setFormState((prev) => ({
                        ...prev,
                        category: 'ham',
                        genre: prev.genre || '2m VHF Repeater',
                        bitrate: prev.bitrate > 128 ? 64 : prev.bitrate,
                      }));
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                      (addTab === 'single' ? formState.category : importCategory) === 'ham'
                        ? 'bg-[#22D3EE]/20 text-[#22D3EE]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <span className="h-2 w-2 rotate-45 bg-[#22D3EE]" />
                    <span>HAM Radio</span>
                  </button>
                </div>
              </div>

              {formOpen === 'add' && addTab === 'api' ? (
                <div className="flex flex-col gap-3 p-4" data-testid="radio-browser-api-panel">
                  <form
                    onSubmit={handleRadioBrowserSearch}
                    className="grid grid-cols-2 gap-2 sm:grid-cols-6"
                  >
                    <input
                      type="text"
                      value={rbQueryName}
                      onChange={(e) => setRbQueryName(e.target.value)}
                      placeholder="Station name..."
                      aria-label="Radio-Browser station name"
                      className="col-span-2 border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-2.5 py-1.5 text-xs text-[var(--ink)] placeholder-[var(--ink-muted)] focus:border-[var(--signal)] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={rbQueryTag}
                      onChange={(e) => setRbQueryTag(e.target.value)}
                      placeholder="Genre/tag (jazz, flac...)"
                      aria-label="Radio-Browser genre or tag"
                      className="col-span-2 border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-2.5 py-1.5 text-xs text-[var(--ink)] placeholder-[var(--ink-muted)] focus:border-[var(--signal)] focus:outline-none"
                    />
                    <input
                      type="text"
                      maxLength={2}
                      value={rbQueryCountry}
                      onChange={(e) => setRbQueryCountry(e.target.value.toUpperCase())}
                      placeholder="ISO (FR, US)"
                      aria-label="Radio-Browser 2-letter country code"
                      className="border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-2.5 py-1.5 font-mono-tabular text-xs uppercase text-[var(--ink)] placeholder-[var(--ink-muted)] focus:border-[var(--signal)] focus:outline-none"
                    />
                    <select
                      value={rbQueryCodec}
                      onChange={(e) => setRbQueryCodec(e.target.value)}
                      aria-label="Radio-Browser audio codec filter"
                      className="border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-2 py-1.5 font-mono-tabular text-xs text-[var(--ink)] focus:border-[var(--signal)] focus:outline-none"
                    >
                      <option value="">Any Codec</option>
                      <option value="FLAC">FLAC</option>
                      <option value="OGG">OGG</option>
                      <option value="AAC">AAC</option>
                      <option value="MP3">MP3</option>
                    </select>
                    <select
                      value={rbQueryBitrateMin}
                      onChange={(e) => setRbQueryBitrateMin(Number(e.target.value))}
                      aria-label="Radio-Browser minimum bitrate"
                      className="col-span-2 border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-2 py-1.5 font-mono-tabular text-xs text-[var(--ink)] focus:border-[var(--signal)] focus:outline-none"
                    >
                      <option value={0}>Any Bitrate</option>
                      <option value={128}>128+ kbps</option>
                      <option value={192}>192+ kbps</option>
                      <option value={256}>256+ kbps Hi-Fi</option>
                      <option value={320}>320+ kbps / Lossless</option>
                    </select>
                    <select
                      value={rbQueryOrder}
                      onChange={(e) => setRbQueryOrder(e.target.value as RadioBrowserOrder)}
                      aria-label="Radio-Browser sort order"
                      className="col-span-2 border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-2 py-1.5 font-mono-tabular text-xs text-[var(--ink)] focus:border-[var(--signal)] focus:outline-none"
                    >
                      <option value="clickcount">Most Clicked</option>
                      <option value="votes">Most Voted</option>
                      <option value="bitrate">Highest Bitrate</option>
                      <option value="clicktrend">Trending Now</option>
                    </select>
                    <div className="col-span-2 flex justify-end">
                      <SwKey
                        type="submit"
                        size="sm"
                        variant="primary"
                        disabled={rbLoading}
                        data-testid="rb-search-submit-btn"
                        className="w-full"
                      >
                        <KubaiIcons.Search size={14} />
                        <span>{rbLoading ? 'Querying fi1...' : 'Search Directory'}</span>
                      </SwKey>
                    </div>
                  </form>

                  {/* Live API status strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border border-[var(--hairline)] bg-[var(--well-bg)] px-3 py-2 font-mono-tabular text-[11px]">
                    <span className="text-[var(--ink-muted)]">
                      MIRROR · {rbMirrorUsed}
                    </span>
                    <span className="text-[var(--signal)]">
                      {rbDedupSummary.added.length} new
                      {rbDedupSummary.skippedCount > 0
                        ? ` · ${rbDedupSummary.skippedCount} already in library`
                        : ''}
                    </span>
                  </div>

                  {rbError && <p className="text-xs text-[#F18B8B]">{rbError}</p>}

                  {/* Live Deduplicated Search Results */}
                  <div className="max-h-64 space-y-1.5 overflow-y-auto border border-[var(--hairline)] bg-[var(--well-bg)] p-2">
                    {rbLoading ? (
                      <div className="py-10 text-center font-mono-tabular text-xs text-[var(--ink-muted)]">
                        Querying {rbMirrorUsed}...
                      </div>
                    ) : rbResults.length === 0 ? (
                      <div className="py-10 text-center text-xs text-[var(--ink-muted)]">
                        Search 69,000+ live internet radio stations via fi1.api.radio-browser.info.
                      </div>
                    ) : (
                      rbResults.map((st) => {
                        const alreadyExists = isDuplicateStation(st, stations);
                        const isHam = st.category === 'ham';
                        return (
                          <div
                            key={st.id}
                            data-testid="rb-result-row"
                            className="flex items-center justify-between gap-2 border border-[var(--hairline)] bg-[var(--panel-bg)] px-2.5 py-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`inline-block h-1.5 w-1.5 shrink-0 ${
                                    isHam
                                      ? 'rotate-45 bg-[#22D3EE]'
                                      : 'rounded-full bg-[#E8AE5A]'
                                  }`}
                                />
                                <span className="truncate text-xs font-medium text-[var(--ink)]">
                                  {st.name}
                                </span>
                              </div>
                              <div className="truncate font-mono-tabular text-[10px] text-[var(--ink-muted)]">
                                {st.city}, {st.country} · {st.genre} · {st.codec} {st.bitrate} kbps
                              </div>
                            </div>
                            {alreadyExists ? (
                              <span className="shrink-0 font-mono-tabular text-[10px] text-[var(--ink-muted)]">
                                IN LIBRARY
                              </span>
                            ) : (
                              <SwKey
                                size="sm"
                                onClick={() => {
                                  const ok = onAddStation(st);
                                  if (ok) {
                                    setActiveCategory(st.category ?? 'broadcast');
                                    setSelectedStationId(st.id);
                                  }
                                }}
                              >
                                <KubaiIcons.Plus size={12} />
                                <span>Add</span>
                              </SwKey>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2 border-t border-[var(--hairline)] pt-3">
                    <SwKey onClick={() => setFormOpen(null)}>Close</SwKey>
                    <SwKey
                      variant="primary"
                      data-testid="rb-import-all-btn"
                      disabled={rbDedupSummary.added.length === 0}
                      onClick={() => {
                        const stats = onBulkAddStations(rbDedupSummary.added);
                        if (stats.added > 0) {
                          setActiveCategory(rbDedupSummary.added[0].category ?? 'broadcast');
                          setSelectedStationId(rbDedupSummary.added[0].id);
                          setSyncMessage(
                            `Imported ${stats.added} station(s) from ${rbMirrorUsed}${
                              stats.skipped > 0 ? ` · ${stats.skipped} duplicate(s) skipped` : ''
                            }`
                          );
                          window.setTimeout(() => setSyncMessage(''), 4500);
                        }
                        setFormOpen(null);
                      }}
                    >
                      <KubaiIcons.Import size={15} />
                      <span>Import {rbDedupSummary.added.length || ''} New Station{rbDedupSummary.added.length === 1 ? '' : 's'}</span>
                    </SwKey>
                  </div>
                </div>
              ) : formOpen === 'add' && addTab !== 'single' ? (
                <form onSubmit={handleBulkImportSubmit} className="flex flex-col gap-3 p-4">
                  <input
                    ref={importFileInputRef}
                    data-testid="radio-import-file-input"
                    type="file"
                    accept={
                      addTab === 'json'
                        ? '.json,.geojson,.ndjson,application/json'
                        : addTab === 'm3u'
                          ? '.m3u,.m3u8,audio/x-mpegurl,application/vnd.apple.mpegurl,text/plain'
                          : '.csv,.tsv,.txt,text/csv,text/tab-separated-values'
                    }
                    onChange={handleImportFileChange}
                    className="hidden"
                  />

                  {/* Dedicated File Import Dropzone (Browse or Drag & Drop) */}
                  <div
                    data-testid="radio-import-file-dropzone"
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDraggingImportFile(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDraggingImportFile(false);
                    }}
                    onDrop={handleImportDrop}
                    className={`flex flex-wrap items-center justify-between gap-2.5 border border-dashed px-3 py-2.5 transition-colors ${
                      isDraggingImportFile
                        ? 'border-[var(--signal)] bg-[rgba(var(--signal-rgb),0.14)]'
                        : 'border-[var(--hairline-strong)] bg-[var(--well-bg)]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <KubaiIcons.Upload size={17} className="shrink-0 text-[var(--signal)]" />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-[var(--ink)]">
                          {importFileInfo
                            ? `${importFileInfo.name} (${(importFileInfo.sizeBytes / 1024).toFixed(1)} KB)`
                            : addTab === 'json'
                              ? 'Import a .json, .geojson, or .ndjson station file'
                              : addTab === 'm3u'
                                ? 'Import an .m3u or .m3u8 internet radio playlist file'
                                : 'Import a .csv or .tsv station file (comma, semicolon, or tab)'}
                        </div>
                        <div className="truncate font-mono-tabular text-[10px] text-[var(--ink-muted)]">
                          {addTab === 'json'
                            ? 'Auto-analyzes arrays, nested wrappers, GeoJSON, Radio-Browser & object maps'
                            : addTab === 'm3u'
                              ? 'Parses #EXTM3U, #EXTINF (tvg-country, group-title, bitrate, callsign), #EXTGRP & URL lists'
                              : 'Auto-detects delimiter & maps common columns (name, url, country, bitrate, callsign...)'}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <SwKey
                        size="sm"
                        variant="primary"
                        data-testid="radio-import-browse-btn"
                        onClick={() => importFileInputRef.current?.click()}
                        aria-label={`Choose ${addTab.toUpperCase()} file to import`}
                      >
                        <KubaiIcons.FolderOpen size={13} />
                        <span>Choose File</span>
                      </SwKey>
                      <SwKey
                        size="sm"
                        data-testid="radio-import-load-sample-btn"
                        onClick={() => {
                          setImportDraft(
                            addTab === 'json'
                              ? importCategory === 'ham'
                                ? SAMPLE_HAM_JSON
                                : SAMPLE_JSON
                              : addTab === 'm3u'
                                ? importCategory === 'ham'
                                  ? SAMPLE_HAM_M3U
                                  : SAMPLE_M3U
                                : importCategory === 'ham'
                                  ? SAMPLE_HAM_CSV
                                  : SAMPLE_CSV
                          );
                          setImportFileInfo(null);
                          setImportError('');
                        }}
                      >
                        Load {importCategory === 'ham' ? 'HAM ' : ''}Sample
                      </SwKey>
                      {importDraft && (
                        <SwKey
                          size="sm"
                          onClick={() => {
                            setImportDraft('');
                            setImportFileInfo(null);
                            setImportError('');
                          }}
                        >
                          Clear
                        </SwKey>
                      )}
                    </div>
                  </div>

                  <div>
                    <label htmlFor="st-bulk-input" className="sr-only">
                      {addTab.toUpperCase()} station data
                    </label>
                    <textarea
                      id="st-bulk-input"
                      rows={7}
                      value={importDraft}
                      onChange={(e) => {
                        setImportDraft(e.target.value);
                        setImportError('');
                      }}
                      placeholder={
                        addTab === 'json'
                          ? 'Paste any custom JSON (array, nested object, GeoJSON, Radio-Browser, NDJSON) or choose a file above...'
                          : addTab === 'm3u'
                            ? 'Paste #EXTM3U / #EXTINF playlist or one stream URL per line, or drop/choose an .m3u / .m3u8 file above...'
                            : 'Paste CSV/TSV with header row (comma, semicolon, or tab) or choose a file above...'
                      }
                      className="w-full border border-[var(--hairline-strong)] bg-[var(--well-bg)] p-2.5 font-mono-tabular text-xs text-[var(--ink)] placeholder-[var(--ink-muted)] focus:border-[var(--signal)] focus:outline-none"
                    />
                  </div>

                  {/* Live Custom JSON / CSV Analyzer Report & Preview */}
                  <div
                    data-testid="radio-import-analysis"
                    className="space-y-2 border border-[var(--hairline)] bg-[var(--well-bg)] px-3 py-2.5 font-mono-tabular text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[var(--ink-muted)]">
                        {parsedImport.analysis
                          ? `ANALYZED · ${parsedImport.analysis.detectedStructure}`
                          : 'IMPORT ANALYZER'}
                      </span>
                      <span
                        className={
                          parsedImport.uniqueCount > 0
                            ? importCategory === 'ham'
                              ? 'text-[#22D3EE] font-medium'
                              : 'text-[var(--signal)] font-medium'
                            : 'text-[var(--ink-muted)]'
                        }
                      >
                        {parsedImport.uniqueCount} new
                        {parsedImport.duplicateCount > 0
                          ? ` · ${parsedImport.duplicateCount} dup skipped`
                          : ''}
                        {parsedImport.analysis && parsedImport.analysis.skippedInvalidCount > 0
                          ? ` · ${parsedImport.analysis.skippedInvalidCount} invalid`
                          : ''}
                      </span>
                    </div>

                    {parsedImport.analysis && parsedImport.analysis.detectedFields.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--ink-muted)]">
                        <span>FIELDS:</span>
                        {parsedImport.analysis.detectedFields.slice(0, 7).map((field) => (
                          <span
                            key={field}
                            className="border border-[var(--hairline)] bg-[var(--panel-bg)] px-1.5 py-0.5 text-[var(--ink)]"
                          >
                            {field}
                          </span>
                        ))}
                        {parsedImport.analysis.hamCount > 0 && (
                          <span className="ml-auto text-[#22D3EE]">
                            {parsedImport.analysis.hamCount} HAM
                          </span>
                        )}
                      </div>
                    )}

                    {parsedImport.uniqueStations.length > 0 && (
                      <div className="space-y-1 border-t border-[var(--hairline)] pt-2">
                        {parsedImport.uniqueStations.slice(0, 4).map((st) => (
                          <div
                            key={st.id}
                            className="flex items-center justify-between gap-2 text-[11px]"
                          >
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span
                                className={`inline-block h-1.5 w-1.5 shrink-0 ${
                                  st.category === 'ham'
                                    ? 'rotate-45 bg-[#22D3EE]'
                                    : 'rounded-full bg-[#E8AE5A]'
                                }`}
                              />
                              <span className="truncate text-[var(--ink)]">{st.name}</span>
                              {st.callsign && (
                                <span className="text-[#22D3EE] shrink-0">{st.callsign}</span>
                              )}
                            </div>
                            <span className="shrink-0 text-[10px] text-[var(--ink-muted)]">
                              {st.country} · {st.codec} {st.bitrate}k
                            </span>
                          </div>
                        ))}
                        {parsedImport.uniqueStations.length > 4 && (
                          <div className="text-[10px] text-[var(--ink-muted)]">
                            +{parsedImport.uniqueStations.length - 4} more station(s) ready to import
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {(importError || (importDraft.trim() && parsedImport.error)) && (
                    <p className="text-xs text-[#F18B8B]">
                      {importError || parsedImport.error}
                    </p>
                  )}

                  <div className="mt-1 flex items-center justify-between gap-2 border-t border-[var(--hairline)] pt-3">
                    <div className="flex min-w-0 items-center gap-2">
                      {isImportingBulk && (
                        <div
                          data-testid="radio-import-spinner"
                          role="status"
                          aria-live="polite"
                          className="inline-flex items-center gap-2 font-mono-tabular text-xs text-[var(--signal)]"
                        >
                          <span className="inline-block h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-[var(--signal)] border-t-transparent" />
                          <span className="truncate">
                            {importBusyLabel || `Importing ${addTab.toUpperCase()}...`}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <SwKey disabled={isImportingBulk} onClick={() => setFormOpen(null)}>
                        Cancel
                      </SwKey>
                      <SwKey
                        type="submit"
                        variant="primary"
                        data-testid="radio-import-submit-btn"
                        disabled={isImportingBulk || parsedImport.uniqueCount === 0}
                      >
                        <KubaiIcons.Import size={15} />
                        <span>
                          Import {parsedImport.uniqueCount || ''}{' '}
                          {importCategory === 'ham' ? 'HAM' : ''} Station
                          {parsedImport.uniqueCount === 1 ? '' : 's'}
                        </span>
                      </SwKey>
                    </div>
                  </div>
                </form>
              ) : (
                <form
                  onSubmit={handleFormSubmit}
                  className="grid grid-cols-1 gap-2.5 p-3.5 pb-0 sm:grid-cols-2"
                >
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="st-name"
                      className="block text-xs font-medium text-[var(--ink-muted)] mb-1"
                    >
                      {formState.category === 'ham' ? 'HAM Repeater / WebSDR Name *' : 'Station Name *'}
                    </label>
                    <input
                      id="st-name"
                      type="text"
                      value={formState.name}
                      onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                      placeholder={
                        formState.category === 'ham'
                          ? 'e.g. HB9GL Alpine 2m Repeater'
                          : 'e.g. FIP Lossless Paris'
                      }
                      className="w-full border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-3 py-2 text-sm text-[var(--ink)] focus:border-[var(--signal)] focus:outline-none"
                    />
                    {formErrors.name && (
                      <p className="mt-1 text-xs text-[#F18B8B]">{formErrors.name}</p>
                    )}
                  </div>

                  {/* HAM-Specific Amateur Radio Fields */}
                  {formState.category === 'ham' && (
                    <>
                      <div>
                        <label
                          htmlFor="st-callsign"
                          className="block text-xs font-medium text-[#22D3EE] mb-1"
                        >
                          Amateur Callsign
                        </label>
                        <input
                          id="st-callsign"
                          type="text"
                          value={formState.callsign}
                          onChange={(e) =>
                            setFormState({ ...formState, callsign: e.target.value.toUpperCase() })
                          }
                          placeholder="W1AW, HB9GL, F5ZGY..."
                          className="w-full border border-[#22D3EE]/50 bg-[var(--well-bg)] px-3 py-2 font-mono-tabular text-sm text-[var(--ink)] uppercase focus:border-[#22D3EE] focus:outline-none"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label
                            htmlFor="st-freq"
                            className="block text-xs font-medium text-[#22D3EE] mb-1"
                          >
                            Frequency
                          </label>
                          <input
                            id="st-freq"
                            type="text"
                            value={formState.frequencyMhz}
                            onChange={(e) =>
                              setFormState({ ...formState, frequencyMhz: e.target.value })
                            }
                            placeholder="14.230 MHz"
                            className="w-full border border-[#22D3EE]/50 bg-[var(--well-bg)] px-2.5 py-2 font-mono-tabular text-xs text-[var(--ink)] focus:border-[#22D3EE] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="st-mod"
                            className="block text-xs font-medium text-[#22D3EE] mb-1"
                          >
                            Mode
                          </label>
                          <select
                            id="st-mod"
                            value={formState.modulation}
                            onChange={(e) =>
                              setFormState({ ...formState, modulation: e.target.value })
                            }
                            className="w-full border border-[#22D3EE]/50 bg-[var(--well-bg)] px-2 py-2 text-xs text-[var(--ink)] focus:border-[#22D3EE] focus:outline-none"
                          >
                            {['FM', 'USB', 'LSB', 'CW', 'DMR', 'AM'].map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </>
                  )}

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="st-url"
                      className="block text-xs font-medium text-[var(--ink-muted)] mb-1"
                    >
                      Stream URL (Shoutcast / Icecast / WebSDR / HTTP) *
                    </label>
                    <input
                      id="st-url"
                      type="text"
                      value={formState.streamURL}
                      onChange={(e) => setFormState({ ...formState, streamURL: e.target.value })}
                      placeholder="https://ice1.somafm.com/groovesalad-128-mp3"
                      className="w-full border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-3 py-2 font-mono-tabular text-xs text-[var(--ink)] focus:border-[var(--signal)] focus:outline-none"
                    />
                    {formErrors.streamURL && (
                      <p data-testid="station-form-error" className="mt-1 text-xs text-[#F18B8B]">
                        {formErrors.streamURL}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="st-protocol"
                      className="block text-xs font-medium text-[var(--ink-muted)] mb-1"
                    >
                      Streaming Protocol
                    </label>
                    <select
                      id="st-protocol"
                      value={formState.protocol}
                      onChange={(e) =>
                        setFormState({ ...formState, protocol: e.target.value as RadioProtocol })
                      }
                      className="w-full border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-3 py-2 text-sm text-[var(--ink)] focus:border-[var(--signal)] focus:outline-none"
                    >
                      {PROTOCOLS.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="st-genre"
                      className="block text-xs font-medium text-[var(--ink-muted)] mb-1"
                    >
                      {formState.category === 'ham' ? 'Amateur Band / Service *' : 'Music Style / Genre *'}
                    </label>
                    <input
                      id="st-genre"
                      type="text"
                      value={formState.genre}
                      onChange={(e) => setFormState({ ...formState, genre: e.target.value })}
                      placeholder={
                        formState.category === 'ham'
                          ? '20m HF Band, 2m VHF Repeater...'
                          : 'Ambient, Jazz, Techno...'
                      }
                      className="w-full border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-3 py-2 text-sm text-[var(--ink)] focus:border-[var(--signal)] focus:outline-none"
                    />
                    {formErrors.genre && (
                      <p className="mt-1 text-xs text-[#F18B8B]">{formErrors.genre}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="st-country"
                      className="block text-xs font-medium text-[var(--ink-muted)] mb-1"
                    >
                      Country Code (ISO) *
                    </label>
                    <input
                      id="st-country"
                      type="text"
                      maxLength={3}
                      value={formState.country}
                      onChange={(e) => handleCountryCodeChange(e.target.value)}
                      placeholder="FR, US, JP, DE..."
                      className="w-full border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-3 py-2 font-mono-tabular text-sm text-[var(--ink)] uppercase focus:border-[var(--signal)] focus:outline-none"
                    />
                    {formErrors.country && (
                      <p className="mt-1 text-xs text-[#F18B8B]">{formErrors.country}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="st-country-name"
                      className="block text-xs font-medium text-[var(--ink-muted)] mb-1"
                    >
                      Country Name
                    </label>
                    <input
                      id="st-country-name"
                      type="text"
                      value={formState.countryName}
                      onChange={(e) => setFormState({ ...formState, countryName: e.target.value })}
                      placeholder="France"
                      className="w-full border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-3 py-2 text-sm text-[var(--ink)] focus:border-[var(--signal)] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="st-city"
                      className="block text-xs font-medium text-[var(--ink-muted)] mb-1"
                    >
                      City
                    </label>
                    <input
                      id="st-city"
                      type="text"
                      value={formState.city}
                      onChange={(e) => setFormState({ ...formState, city: e.target.value })}
                      placeholder="Paris"
                      className="w-full border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-3 py-2 text-sm text-[var(--ink)] focus:border-[var(--signal)] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="st-lang"
                      className="block text-xs font-medium text-[var(--ink-muted)] mb-1"
                    >
                      Language
                    </label>
                    <input
                      id="st-lang"
                      type="text"
                      value={formState.languageName}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          languageName: e.target.value,
                          language: e.target.value.slice(0, 2).toLowerCase() || 'en',
                        })
                      }
                      placeholder="English, French..."
                      className="w-full border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-3 py-2 text-sm text-[var(--ink)] focus:border-[var(--signal)] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="st-lat"
                      className="block text-xs font-medium text-[var(--ink-muted)] mb-1"
                    >
                      Latitude (Globe Pin)
                    </label>
                    <input
                      id="st-lat"
                      type="number"
                      step="0.0001"
                      value={formState.lat}
                      onChange={(e) => setFormState({ ...formState, lat: Number(e.target.value) })}
                      className="w-full border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-3 py-2 font-mono-tabular text-sm text-[var(--ink)] focus:border-[var(--signal)] focus:outline-none"
                    />
                    {formErrors.lat && (
                      <p className="mt-1 text-xs text-[#F18B8B]">{formErrors.lat}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="st-lng"
                      className="block text-xs font-medium text-[var(--ink-muted)] mb-1"
                    >
                      Longitude (Globe Pin)
                    </label>
                    <input
                      id="st-lng"
                      type="number"
                      step="0.0001"
                      value={formState.lng}
                      onChange={(e) => setFormState({ ...formState, lng: Number(e.target.value) })}
                      className="w-full border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-3 py-2 font-mono-tabular text-sm text-[var(--ink)] focus:border-[var(--signal)] focus:outline-none"
                    />
                    {formErrors.lng && (
                      <p className="mt-1 text-xs text-[#F18B8B]">{formErrors.lng}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="st-bitrate"
                      className="block text-xs font-medium text-[var(--ink-muted)] mb-1"
                    >
                      Bitrate (kbps)
                    </label>
                    <input
                      id="st-bitrate"
                      type="number"
                      value={formState.bitrate}
                      onChange={(e) =>
                        setFormState({ ...formState, bitrate: Number(e.target.value) })
                      }
                      className="w-full border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-3 py-2 font-mono-tabular text-sm text-[var(--ink)] focus:border-[var(--signal)] focus:outline-none"
                    />
                    {formErrors.bitrate && (
                      <p className="mt-1 text-xs text-[#F18B8B]">{formErrors.bitrate}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="st-codec"
                      className="block text-xs font-medium text-[var(--ink-muted)] mb-1"
                    >
                      Audio Codec
                    </label>
                    <select
                      id="st-codec"
                      value={formState.codec}
                      onChange={(e) => setFormState({ ...formState, codec: e.target.value })}
                      className="w-full border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-3 py-2 text-sm text-[var(--ink)] focus:border-[var(--signal)] focus:outline-none"
                    >
                      {CODECS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="st-home"
                      className="block text-xs font-medium text-[var(--ink-muted)] mb-1"
                    >
                      Station Homepage (Optional)
                    </label>
                    <input
                      id="st-home"
                      type="url"
                      value={formState.homepage}
                      onChange={(e) => setFormState({ ...formState, homepage: e.target.value })}
                      placeholder="https://station-website.org"
                      className="w-full border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-3 py-2 text-sm text-[var(--ink)] focus:border-[var(--signal)] focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2 sticky bottom-0 -mx-3.5 mt-1 flex items-center justify-end gap-2 border-t border-[var(--hairline)] bg-[var(--panel)] px-3.5 py-2.5">
                    <SwKey onClick={() => setFormOpen(null)}>Cancel</SwKey>
                    <SwKey type="submit" variant="primary">
                      {formOpen === 'add' ? 'Save Station' : 'Update Station'}
                    </SwKey>
                  </div>
                </form>
              )}
            </SwFrame>
          </div>,
          document.body
        )}

      {/* Confirmation Modal Before Deleting Selected Radio Station(s) */}
      {confirmDeleteStations &&
        confirmDeleteStations.length > 0 &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirm delete radio stations"
            data-testid="radio-delete-confirm-modal"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          >
            <SwFrame
              label="CONFIRM DELETE RADIO STATIONS"
              rightSlot={
                <button
                  type="button"
                  aria-label="Close delete confirmation"
                  onClick={() => setConfirmDeleteStations(null)}
                  className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <KubaiIcons.Close size={17} />
                </button>
              }
              className="w-full max-w-md !bg-[var(--panel-bg)]"
            >
              <div className="space-y-3 p-4">
                <p className="text-sm text-[var(--ink)]">
                  Are you sure you want to delete{' '}
                  <strong className="text-[#F18B8B]">
                    {confirmDeleteStations.length} radio station
                    {confirmDeleteStations.length > 1 ? 's' : ''}
                  </strong>
                  ?
                </p>
                <div className="max-h-40 space-y-1 overflow-y-auto border border-[var(--hairline)] bg-[var(--well-bg)] p-2.5 font-mono-tabular text-xs text-[var(--ink-muted)]">
                  {confirmDeleteStations.slice(0, 6).map((st) => (
                    <div key={st.id} className="truncate text-[var(--ink)]">
                      · {st.name} ({st.country})
                    </div>
                  ))}
                  {confirmDeleteStations.length > 6 && (
                    <div className="text-[11px] text-[var(--ink-muted)]">
                      + {confirmDeleteStations.length - 6} more station(s)
                    </div>
                  )}
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <SwKey
                    data-testid="radio-delete-cancel-btn"
                    onClick={() => setConfirmDeleteStations(null)}
                  >
                    Cancel
                  </SwKey>
                  <SwKey
                    variant="danger"
                    data-testid="radio-delete-confirm-btn"
                    onClick={() => {
                      const ids = confirmDeleteStations.map((s) => s.id);
                      executeDeleteStations(ids);
                      setConfirmDeleteStations(null);
                      exitDeleteSelectionMode();
                    }}
                  >
                    <KubaiIcons.Trash size={14} />
                    <span>Delete ({confirmDeleteStations.length})</span>
                  </SwKey>
                </div>
              </div>
            </SwFrame>
          </div>,
          document.body
        )}
    </div>
  );
};
