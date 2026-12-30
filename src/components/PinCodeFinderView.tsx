import React, { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Compass,
  Copy,
  Crosshair,
  ExternalLink,
  MapPin,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  DigiPinDecodeResult,
  DigiPinEncodeResult,
  PinLookupResponse,
  PinOfficeRecord,
  RandomAddressByPinResponse,
} from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';

const DIGIPIN_CITY_PRESETS = [
  { label: 'Chennai Sample', lat: '13.11179621', lon: '80.20264269' },
  { label: 'Bengaluru Sample', lat: '12.971601', lon: '77.594584' },
  { label: 'New Delhi GPO', lat: '28.628921', lon: '77.211641' },
  { label: 'Mumbai GPO', lat: '18.938771', lon: '72.835335' },
  { label: 'Kolkata GPO', lat: '22.571808', lon: '88.348320' },
];

export const PinCodeFinderView: React.FC = () => {
  const [mode, setMode] = useState<'pin' | 'postoffice' | 'district' | 'random' | 'digipin'>('pin');
  const [statesMap, setStatesMap] = useState<Record<string, string[]>>({});
  const [pinInput, setPinInput] = useState('110001');
  const [branchInput, setBranchInput] = useState('New Delhi');
  const [selectedState, setSelectedState] = useState('West Bengal');
  const [selectedDistrict, setSelectedDistrict] = useState('Kolkata');
  const [offices, setOffices] = useState<PinOfficeRecord[]>([]);
  const [lookupMeta, setLookupMeta] = useState<{
    status: 'Success' | 'Error';
    message: string;
    source?: string;
  } | null>(null);
  const [copiedPin, setCopiedPin] = useState('');
  const [randomResult, setRandomResult] = useState<{
    office: PinOfficeRecord;
    mapsUrl: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Random Valid Address by PIN state
  const [addrPinInput, setAddrPinInput] = useState('700001');
  const [addrResult, setAddrResult] = useState<RandomAddressByPinResponse | null>(null);
  const [addrLoading, setAddrLoading] = useState(false);
  const [addrError, setAddrError] = useState('');

  // DIGIPIN state
  const [latInput, setLatInput] = useState('13.11179621');
  const [lonInput, setLonInput] = useState('80.20264269');
  const [encodeResult, setEncodeResult] = useState<DigiPinEncodeResult | null>(null);
  const [encodeError, setEncodeError] = useState('');
  const [encodeLoading, setEncodeLoading] = useState(false);

  const [digiPinInput, setDigiPinInput] = useState('4P3JK852C9');
  const [decodeResult, setDecodeResult] = useState<DigiPinDecodeResult | null>(null);
  const [decodeError, setDecodeError] = useState('');
  const [decodeLoading, setDecodeLoading] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [lastApiPayload, setLastApiPayload] = useState<{ endpoint: string; data: unknown } | null>(null);

  useEffect(() => {
    apiFetch<{ states: Record<string, string[]> }>('/api/pincode/meta')
      .then((res) => {
        setStatesMap(res.states);
        const firstState = Object.keys(res.states)[0];
        if (firstState) {
          setSelectedState(firstState);
          setSelectedDistrict(res.states[firstState][0] || '');
        }
      })
      .catch(() => {});
  }, []);

  const copyPin = (value: string) => {
    if (!value) return;
    navigator.clipboard.writeText(value);
    setCopiedPin(value);
    setTimeout(() => setCopiedPin((curr) => (curr === value ? '' : curr)), 1800);
  };

  const runPinLookup = async (pinValue: string) => {
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<PinLookupResponse>(
        `/api/pincode/search/${encodeURIComponent(pinValue.trim())}`
      );
      setOffices(res.offices || []);
      setLookupMeta({
        status: res.status,
        message: res.message,
        source: res.source,
      });
    } catch (err) {
      setOffices([]);
      setLookupMeta(null);
      setError(err instanceof Error ? err.message : 'PIN lookup failed.');
    } finally {
      setLoading(false);
    }
  };

  const searchPin = async (e: React.FormEvent) => {
    e.preventDefault();
    await runPinLookup(pinInput);
  };

  const runPostOfficeLookup = async (branchValue: string) => {
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<PinLookupResponse>(
        `/api/pincode/postoffice?name=${encodeURIComponent(branchValue.trim())}`
      );
      setOffices(res.offices || []);
      setLookupMeta({
        status: res.status,
        message: res.message,
        source: res.source,
      });
    } catch (err) {
      setOffices([]);
      setLookupMeta(null);
      setError(err instanceof Error ? err.message : 'Post Office branch search failed.');
    } finally {
      setLoading(false);
    }
  };

  const searchPostOffice = async (e: React.FormEvent) => {
    e.preventDefault();
    await runPostOfficeLookup(branchInput);
  };

  const searchDistrict = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{
        status?: 'Success' | 'Error';
        message?: string;
        offices: PinOfficeRecord[];
      }>(
        `/api/pincode/district?state=${encodeURIComponent(selectedState)}&district=${encodeURIComponent(selectedDistrict)}`
      );
      setOffices(res.offices);
      setLookupMeta({
        status: res.status || (res.offices.length > 0 ? 'Success' : 'Error'),
        message: res.message || `Number of Post office(s) found: ${res.offices.length}`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'District search failed.');
    } finally {
      setLoading(false);
    }
  };

  const generateRandomPin = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ office: PinOfficeRecord; mapsUrl: string }>(
        `/api/pincode/random?state=${encodeURIComponent(selectedState)}&district=${encodeURIComponent(selectedDistrict)}`
      );
      setRandomResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch verified PIN.');
    } finally {
      setLoading(false);
    }
  };

  const runEncodeDigiPin = async (latStr: string, lonStr: string) => {
    setEncodeError('');
    setEncodeLoading(true);
    const endpoint = `/api/digipin/encode?latitude=${encodeURIComponent(latStr.trim())}&longitude=${encodeURIComponent(lonStr.trim())}`;
    try {
      const res = await apiFetch<DigiPinEncodeResult>(endpoint);
      setEncodeResult(res);
      setLastApiPayload({ endpoint, data: res });
    } catch (err) {
      setEncodeResult(null);
      setEncodeError(err instanceof Error ? err.message : 'Failed to encode DIGIPIN.');
    } finally {
      setEncodeLoading(false);
    }
  };

  const handleEncodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await runEncodeDigiPin(latInput, lonInput);
  };

  const runDecodeDigiPin = async (codeStr: string) => {
    setDecodeError('');
    setDecodeLoading(true);
    const endpoint = `/api/digipin/decode?digipin=${encodeURIComponent(codeStr.trim())}`;
    try {
      const res = await apiFetch<DigiPinDecodeResult>(endpoint);
      setDecodeResult(res);
      setLastApiPayload({ endpoint, data: res });
    } catch (err) {
      setDecodeResult(null);
      setDecodeError(err instanceof Error ? err.message : 'Failed to decode DIGIPIN.');
    } finally {
      setDecodeLoading(false);
    }
  };

  const handleDecodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await runDecodeDigiPin(digiPinInput);
  };

  const runRandomAddressByPin = async (pinValue: string) => {
    setAddrError('');
    setAddrLoading(true);
    try {
      const clean = pinValue.trim();
      const url = clean
        ? `/api/v1/random-address?pincode=${encodeURIComponent(clean)}`
        : '/api/v1/random-address';
      const res = await apiFetch<RandomAddressByPinResponse>(url);
      setAddrResult(res);
    } catch (err) {
      setAddrResult(null);
      setAddrError(err instanceof Error ? err.message : 'Unable to generate random valid address.');
    } finally {
      setAddrLoading(false);
    }
  };

  const useBrowserGps = () => {
    if (!navigator.geolocation) {
      setEncodeError('Geolocation is not supported in this browser.');
      return;
    }
    setEncodeError('');
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const latStr = pos.coords.latitude.toFixed(8);
        const lonStr = pos.coords.longitude.toFixed(8);
        setLatInput(latStr);
        setLonInput(lonStr);
        setLocatingGps(false);
        runEncodeDigiPin(latStr, lonStr);
      },
      (geoErr) => {
        setLocatingGps(false);
        setEncodeError(geoErr.message || 'Unable to access GPS coordinates.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const stateNames = Object.keys(statesMap);
  const districtOptions = statesMap[selectedState] || [];
  const originBase = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight">
            Indian Postal PIN &amp; DIGIPIN Finder
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Search live Indian Post Offices by 6-digit PIN, branch, or district, and encode or
            decode 10-character DIGIPIN geo-addresses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setMode('pin')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              mode === 'pin'
                ? 'bg-white dark:bg-slate-900 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            By PIN Code
          </button>
          <button
            type="button"
            onClick={() => setMode('postoffice')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              mode === 'postoffice'
                ? 'bg-white dark:bg-slate-900 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            By Branch Name
          </button>
          <button
            type="button"
            onClick={() => setMode('district')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              mode === 'district'
                ? 'bg-white dark:bg-slate-900 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            State &amp; District
          </button>
          <button
            type="button"
            onClick={() => setMode('random')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              mode === 'random'
                ? 'bg-white dark:bg-slate-900 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Random PIN &amp; Address
          </button>
          <button
            type="button"
            onClick={() => setMode('digipin')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
              mode === 'digipin'
                ? 'bg-white dark:bg-slate-900 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            DIGIPIN API
          </button>
        </div>
      </div>

      {error && mode !== 'digipin' && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <AnimatePresence mode="wait">
        {mode === 'pin' && (
          <motion.form
            key="mode-pin"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            onSubmit={searchPin}
            className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3"
          >
            <div className="flex flex-wrap gap-3">
              <input
                type="text"
                maxLength={6}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                placeholder="Enter 6-digit Indian PIN (e.g. 110001 or 700001)"
                className="flex-1 min-w-[220px] px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="submit"
                disabled={loading}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Search className="w-3.5 h-3.5" />
                {loading ? 'Searching...' : 'Search by PIN'}
              </motion.button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
              <span>Quick test PINs:</span>
              {['110001', '700001', '400001', '560001', '600001'].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => {
                    setPinInput(sample);
                    runPinLookup(sample);
                  }}
                  className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 font-mono hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {sample}
                </button>
              ))}
            </div>
          </motion.form>
        )}

        {mode === 'postoffice' && (
          <motion.form
            key="mode-postoffice"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            onSubmit={searchPostOffice}
            className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3"
          >
            <div className="flex flex-wrap gap-3">
              <div className="flex-1 min-w-[220px] relative">
                <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={branchInput}
                  onChange={(e) => setBranchInput(e.target.value)}
                  placeholder="Enter Post Office Branch Name (e.g. New Delhi, Baroda House, Salt Lake)"
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="submit"
                disabled={loading}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Search className="w-3.5 h-3.5" />
                {loading ? 'Searching...' : 'Search Branch Name'}
              </motion.button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
              <span>Examples:</span>
              {['New Delhi', 'Baroda House', 'Salt Lake', 'Andheri', 'Indiranagar'].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => {
                    setBranchInput(sample);
                    runPostOfficeLookup(sample);
                  }}
                  className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {sample}
                </button>
              ))}
            </div>
          </motion.form>
        )}

        {(mode === 'district' || mode === 'random') && (
          <motion.form
            key={`mode-${mode}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            onSubmit={(e) => {
              e.preventDefault();
              if (mode === 'district') searchDistrict(e);
              else generateRandomPin();
            }}
            className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 grid sm:grid-cols-3 gap-3"
          >
            <select
              value={selectedState}
              onChange={(e) => {
                const st = e.target.value;
                setSelectedState(st);
                setSelectedDistrict(statesMap[st]?.[0] || '');
              }}
              className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {stateNames.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              value={selectedDistrict}
              onChange={(e) => setSelectedDistrict(e.target.value)}
              className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {districtOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <motion.button
              whileTap={{ scale: 0.97 }}
              type="submit"
              disabled={loading}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {mode === 'random' ? (
                <>
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  {loading ? 'Generating...' : 'Generate Real PIN'}
                </>
              ) : (
                <>
                  <Search className="w-3.5 h-3.5" />
                  {loading ? 'Searching...' : 'Search District PINs'}
                </>
              )}
            </motion.button>
          </motion.form>
        )}

        {mode === 'digipin' && (
          <motion.div
            key="mode-digipin"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-5"
          >
            <div className="grid lg:grid-cols-2 gap-5 items-stretch">
              {/* Encode Coordinates to DIGIPIN */}
              <form
                onSubmit={handleEncodeSubmit}
                className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Encode Coordinates to DIGIPIN
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        2.5°–38.5° N · 63.5°–99.5° E · 4m × 4m Grid Precision
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={useBrowserGps}
                      disabled={locatingGps}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Compass className={`w-3.5 h-3.5 ${locatingGps ? 'animate-spin' : ''}`} />
                      {locatingGps ? 'Locating...' : 'Use My GPS'}
                    </button>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                        Latitude
                      </span>
                      <input
                        type="text"
                        value={latInput}
                        onChange={(e) => setLatInput(e.target.value)}
                        placeholder="13.11179621"
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                        Longitude
                      </span>
                      <input
                        type="text"
                        value={lonInput}
                        onChange={(e) => setLonInput(e.target.value)}
                        placeholder="80.20264269"
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                    <span>Presets:</span>
                    {DIGIPIN_CITY_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setLatInput(preset.lat);
                          setLonInput(preset.lon);
                          runEncodeDigiPin(preset.lat, preset.lon);
                        }}
                        className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  {encodeError && (
                    <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                      {encodeError}
                    </div>
                  )}

                  {encodeResult && (
                    <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="text-[11px] text-slate-500">
                            Official DIGIPIN · Continuous API Format
                          </div>
                          <div className="text-2xl font-mono font-bold tracking-wider tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                            ⌖ {encodeResult.digipin}
                          </div>
                          <div className="text-xs text-slate-500 font-mono mt-0.5">
                            Display (3-4-3): ⌖ {encodeResult.displayFormat}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => copyPin(encodeResult.digipin)}
                            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            {copiedPin === encodeResult.digipin ? 'Copied' : 'Copy Code'}
                          </button>
                          <a
                            href={encodeResult.mapsUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="px-3 py-1.5 text-xs rounded-lg bg-slate-900 dark:bg-blue-600 text-white inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <MapPin className="w-3.5 h-3.5" />
                            Map
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-500 font-mono tabular-nums">
                        <div>
                          Cell Lat: {encodeResult.bounds.minLat} – {encodeResult.bounds.maxLat}
                        </div>
                        <div>
                          Cell Lon: {encodeResult.bounds.minLon} – {encodeResult.bounds.maxLon}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="pt-2 flex justify-end">
                  <motion.button
                    whileTap={{ scale: 0.97 }}
                    type="submit"
                    disabled={encodeLoading}
                    className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    {encodeLoading ? 'Encoding...' : 'Encode to DIGIPIN'}
                  </motion.button>
                </div>
              </form>

              {/* Decode DIGIPIN to Coordinates */}
              <form
                onSubmit={handleDecodeSubmit}
                className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Decode DIGIPIN to Coordinates
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      10-character alphanumeric code (2–9, C, F, J, K, L, M, P, T) · Hyphens not
                      permitted
                    </p>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      DIGIPIN Code
                    </span>
                    <input
                      type="text"
                      maxLength={12}
                      value={digiPinInput}
                      onChange={(e) => setDigiPinInput(e.target.value.toUpperCase())}
                      placeholder="4P3JK852C9"
                      className="w-full px-3 py-2 text-sm font-mono tracking-wider uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                    <span>Examples:</span>
                    {['4P3JK852C9', '4T396F42L7', 'C4P 8K63 M4M'].map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => {
                          setDigiPinInput(sample);
                          runDecodeDigiPin(sample);
                        }}
                        className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 font-mono hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>

                  {decodeError && (
                    <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                      {decodeError}
                    </div>
                  )}

                  {decodeResult && (
                    <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="text-[11px] text-slate-500">
                            Grid Cell Center Coordinates · ⌖ {decodeResult.displayFormat}
                          </div>
                          <div className="text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                            {decodeResult.latitude}, {decodeResult.longitude}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              copyPin(`${decodeResult.latitude}, ${decodeResult.longitude}`)
                            }
                            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            {copiedPin === `${decodeResult.latitude}, ${decodeResult.longitude}`
                              ? 'Copied'
                              : 'Copy Lat/Lon'}
                          </button>
                          <a
                            href={decodeResult.mapsUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="px-3 py-1.5 text-xs rounded-lg bg-slate-900 dark:bg-blue-600 text-white inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <MapPin className="w-3.5 h-3.5" />
                            Map
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-500 font-mono tabular-nums">
                        <div>
                          Cell Lat: {decodeResult.bounds.minLat} – {decodeResult.bounds.maxLat}
                        </div>
                        <div>
                          Cell Lon: {decodeResult.bounds.minLon} – {decodeResult.bounds.maxLon}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="pt-2 flex justify-end">
                  <motion.button
                    whileTap={{ scale: 0.97 }}
                    type="submit"
                    disabled={decodeLoading}
                    className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Search className="w-3.5 h-3.5" />
                    {decodeLoading ? 'Decoding...' : 'Decode DIGIPIN'}
                  </motion.button>
                </div>
              </form>
            </div>

            {/* Live REST API Endpoints & Format Rules */}
            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    DIGIPIN REST API Endpoints
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Department of Posts compatible REST endpoints · Continuous 10-character output
                    without hyphens
                  </p>
                </div>
                <a
                  href="/api/digipin/docs"
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  Open API Spec
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              <div className="grid md:grid-cols-2 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                <div className="space-y-1.5">
                  <div className="font-medium text-slate-700 dark:text-slate-200">
                    1. Encode Coordinates to DIGIPIN
                  </div>
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] overflow-x-auto">
                    <span className="truncate">
                      GET /api/digipin/encode?latitude={latInput || '13.11179621'}&amp;longitude=
                      {lonInput || '80.20264269'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        copyPin(
                          `${originBase}/api/digipin/encode?latitude=${encodeURIComponent(latInput)}&longitude=${encodeURIComponent(lonInput)}`
                        )
                      }
                      className="text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="font-medium text-slate-700 dark:text-slate-200">
                    2. Decode DIGIPIN to Coordinates
                  </div>
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] overflow-x-auto">
                    <span className="truncate">
                      GET /api/digipin/decode?digipin={digiPinInput || '4P3JK852C9'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        copyPin(
                          `${originBase}/api/digipin/decode?digipin=${encodeURIComponent(digiPinInput)}`
                        )
                      }
                      className="text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {lastApiPayload && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                  <div className="text-[11px] text-slate-500 font-mono">
                    Last API Response · GET {lastApiPayload.endpoint}
                  </div>
                  <pre className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-mono overflow-x-auto text-slate-800 dark:text-slate-200">
                    {JSON.stringify(lastApiPayload.data, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {mode !== 'random' && mode !== 'digipin' && lookupMeta && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
            lookupMeta.status === 'Success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
              : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-200'
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            {lookupMeta.status === 'Success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 shrink-0" />
            )}
            <span>
              <strong>{lookupMeta.status}:</strong> {lookupMeta.message}
            </span>
          </div>
          {lookupMeta.source && (
            <span className="font-mono text-[11px] opacity-80">
              Source: {lookupMeta.source}
            </span>
          )}
        </div>
      )}

      <AnimatePresence mode="wait">
        {mode === 'random' && randomResult && (
          <motion.div
            key={randomResult.office.pincode + randomResult.office.name}
            initial={{ opacity: 0, y: 8, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs text-slate-500">Verified Indian Postal Code</div>
                <div className="text-3xl font-mono font-bold tabular-nums mt-0.5">
                  {randomResult.office.pincode}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={randomResult.mapsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 text-xs rounded-lg bg-slate-900 dark:bg-blue-600 text-white flex items-center gap-1"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  Google Maps
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
            <div className="grid sm:grid-cols-3 gap-3 text-xs pt-3 border-t border-slate-100 dark:border-slate-800">
              <div>
                <span className="text-slate-500">Post Office Name:</span> {randomResult.office.name} (
                {randomResult.office.branchType})
              </div>
              <div>
                <span className="text-slate-500">Police Station Name:</span>{' '}
                <span className="font-semibold">{randomResult.office.policeStation || '—'}</span>
              </div>
              <div className="text-[11px]">
                <span className="text-slate-500">Circle / Division:</span>{' '}
                {randomResult.office.circle || '—'} / {randomResult.office.division || '—'}
              </div>
              <div className="text-[11px]">
                <span className="text-slate-500">Block / District:</span>{' '}
                {randomResult.office.block || '—'} / {randomResult.office.district}
              </div>
              <div className="text-[11px]">
                <span className="text-slate-500">State / Country:</span>{' '}
                {randomResult.office.state}, {randomResult.office.country}
              </div>
              <div className="text-[11px]">
                <span className="text-slate-500">Delivery Status:</span>{' '}
                {randomResult.office.deliveryStatus}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {mode === 'random' && (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-blue-600" />
                Random Valid Indian Address by PIN Code
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Generates a verified street/landmark address strictly matching any 6-digit Indian
                PIN code (via India Post &amp; OpenStreetMap).
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              GET /api/v1/random-address?pincode={addrPinInput || '700001'}
            </span>
          </div>

          <div className="flex flex-wrap gap-3">
            <input
              type="text"
              maxLength={6}
              value={addrPinInput}
              onChange={(e) => setAddrPinInput(e.target.value.replace(/\D/g, ''))}
              placeholder="Enter 6-digit PIN (e.g. 700001)"
              className="flex-1 min-w-[200px] px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <button
              type="button"
              disabled={addrLoading}
              onClick={() => runRandomAddressByPin(addrPinInput)}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${addrLoading ? 'animate-spin' : ''}`} />
              {addrLoading ? 'Generating...' : 'Generate Valid Address'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
            <span>Quick PINs:</span>
            {['700001', '700016', '110001', '400001', '560001', '600001', '500001'].map((pin) => (
              <button
                key={pin}
                type="button"
                onClick={() => {
                  setAddrPinInput(pin);
                  void runRandomAddressByPin(pin);
                }}
                className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 font-mono hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {pin}
              </button>
            ))}
          </div>

          {addrError && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {addrError}
            </div>
          )}

          {addrResult && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3 text-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] text-slate-500">
                    Valid Generated Address · {addrResult.source}
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1">
                    {addrResult.address.full_address}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => copyPin(addrResult.address.full_address)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 inline-flex items-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copiedPin === addrResult.address.full_address ? 'Copied' : 'Copy Address'}
                  </button>
                  <a
                    href={addrResult.mapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white inline-flex items-center gap-1"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    Map
                  </a>
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-2 pt-2 border-t border-slate-200 dark:border-slate-700 text-[11px]">
                <div>
                  <span className="text-slate-500">House / Plot:</span>{' '}
                  <span className="font-medium">{addrResult.address.house_or_plot}</span>
                </div>
                <div>
                  <span className="text-slate-500">Street / Landmark:</span>{' '}
                  <span className="font-medium">{addrResult.address.street_or_landmark}</span>
                </div>
                <div>
                  <span className="text-slate-500">Locality:</span>{' '}
                  <span className="font-medium">{addrResult.address.locality}</span>
                </div>
                <div>
                  <span className="text-slate-500">Post Office:</span>{' '}
                  <span className="font-medium">{addrResult.address.post_office}</span>
                </div>
                <div>
                  <span className="text-slate-500">Police Station:</span>{' '}
                  <span className="font-medium">{addrResult.address.police_station}</span>
                </div>
                <div>
                  <span className="text-slate-500">PIN / District:</span>{' '}
                  <span className="font-mono font-semibold">
                    {addrResult.pincode} · {addrResult.district}, {addrResult.state}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {mode !== 'random' && mode !== 'digipin' && offices.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl overflow-x-auto"
        >
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 text-[11px]">
              <tr>
                <th className="py-2 px-2.5 font-medium whitespace-nowrap">PIN Code</th>
                <th className="py-2 px-2.5 font-medium">Post Office Name</th>
                <th className="py-2 px-2.5 font-medium">Police Station Name</th>
                <th className="py-2 px-2.5 font-medium">Circle / Division</th>
                <th className="py-2 px-2.5 font-medium">Block / District</th>
                <th className="py-2 px-2.5 font-medium">State / Country</th>
                <th className="py-2 px-2.5 font-medium text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {offices.map((o, idx) => {
                const mapsQuery = encodeURIComponent(
                  `${o.name} ${o.pincode} ${o.district} ${o.state} ${o.country}`
                );
                return (
                  <tr key={`${o.pincode}-${o.name}-${idx}`}>
                    <td className="py-2 px-2.5 font-mono font-bold tabular-nums whitespace-nowrap">
                      {o.pincode || '—'}
                    </td>
                    <td className="py-2 px-2.5">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {o.name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {o.branchType} · {o.deliveryStatus}
                      </div>
                      {o.description && (
                        <div className="text-[10px] text-slate-400">{o.description}</div>
                      )}
                    </td>
                    <td className="py-2 px-2.5 font-medium text-slate-800 dark:text-slate-200">
                      {o.policeStation || '—'}
                    </td>
                    <td className="py-2 px-2.5 text-[11px] leading-snug">
                      <div>{o.circle || '—'}</div>
                      <div className="text-slate-500">
                        {o.division || '—'}{o.region ? ` · ${o.region}` : ''}
                      </div>
                    </td>
                    <td className="py-2 px-2.5 text-[11px] leading-snug">
                      <div>{o.block || '—'}</div>
                      <div className="text-slate-500">{o.district}</div>
                    </td>
                    <td className="py-2 px-2.5 text-[11px] leading-snug">
                      <div>{o.state}</div>
                      <div className="text-slate-500">{o.country}</div>
                    </td>
                    <td className="py-2 px-2.5 text-right whitespace-nowrap">
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${mapsQuery}`}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                      >
                        <MapPin className="w-3 h-3" />
                        Map
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </motion.div>
      )}
    </div>
  );
};
