import type { DigiPinDecodeResult, DigiPinEncodeResult } from '../shared/types.ts';

/**
 * Official India Post DIGIPIN 4x4 Hierarchical Grid
 * Developed by Department of Posts (Government of India) in collaboration
 * with IIT Hyderabad and NRSC / ISRO.
 *
 * Character set: 2, 3, 4, 5, 6, 7, 8, 9, C, F, J, K, L, M, P, T (16 symbols)
 * Bounding box: Latitude 2.5°N – 38.5°N | Longitude 63.5°E – 99.5°E
 * Levels: 10 hierarchical levels (~3.8m x 3.8m final cell precision)
 */
const DIGIPIN_GRID: readonly (readonly string[])[] = [
  ['F', 'C', '9', '8'],
  ['J', '3', '2', '7'],
  ['K', '4', '5', '6'],
  ['L', 'M', 'P', 'T'],
];

export const DIGIPIN_BOUNDS = {
  minLat: 2.5,
  maxLat: 38.5,
  minLon: 63.5,
  maxLon: 99.5,
} as const;

const VALID_DIGIPIN_CHARS = new Set(['2', '3', '4', '5', '6', '7', '8', '9', 'C', 'F', 'J', 'K', 'L', 'M', 'P', 'T']);

export function formatDigiPinDisplay(digipin: string): string {
  const clean = digipin.trim().toUpperCase();
  if (clean.length !== 10) return clean;
  return `${clean.slice(0, 3)} ${clean.slice(3, 7)} ${clean.slice(7, 10)}`;
}

export function normalizeAndValidateDigiPin(rawInput: string): string {
  const trimmed = rawInput.trim().toUpperCase();
  if (!trimmed) {
    throw new Error('DIGIPIN is required.');
  }
  // Per official India Post specification, hyphens and punctuation are not permitted
  if (trimmed.includes('-')) {
    throw new Error('Hyphens (-) are not permitted in a DIGIPIN. Use a continuous 10-character code (e.g. 4P3JK852C9) or 3-4-3 spaces.');
  }
  // Allow optional 3-4-3 space grouping for display inputs, reject other punctuation
  if (/[^A-Z0-9\s]/.test(trimmed)) {
    throw new Error('Punctuation or special characters are not permitted in a DIGIPIN.');
  }
  const hasSpaces = /\s/.test(trimmed);
  if (hasSpaces && !/^[A-Z0-9]{3}\s[A-Z0-9]{4}\s[A-Z0-9]{3}$/.test(trimmed)) {
    throw new Error('Spaces in DIGIPIN are only permitted in 3-4-3 grouping (e.g. C4P 8K63 M4M).');
  }
  const compact = trimmed.replace(/\s+/g, '');
  if (compact.length !== 10) {
    throw new Error('DIGIPIN must be exactly 10 alphanumeric characters.');
  }
  for (const ch of compact) {
    if (!VALID_DIGIPIN_CHARS.has(ch)) {
      throw new Error(
        `Invalid DIGIPIN character "${ch}". Allowed characters: 2-9, C, F, J, K, L, M, P, T.`
      );
    }
  }
  return compact;
}

export function getDigiPin(latitudeInput: number | string, longitudeInput: number | string): DigiPinEncodeResult {
  const lat = typeof latitudeInput === 'number' ? latitudeInput : Number(String(latitudeInput).trim());
  const lon = typeof longitudeInput === 'number' ? longitudeInput : Number(String(longitudeInput).trim());

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new Error('Valid numeric latitude and longitude query parameters are required.');
  }
  if (lat < DIGIPIN_BOUNDS.minLat || lat > DIGIPIN_BOUNDS.maxLat) {
    throw new Error(
      `Latitude must be within India DIGIPIN range (${DIGIPIN_BOUNDS.minLat}° to ${DIGIPIN_BOUNDS.maxLat}°).`
    );
  }
  if (lon < DIGIPIN_BOUNDS.minLon || lon > DIGIPIN_BOUNDS.maxLon) {
    throw new Error(
      `Longitude must be within India DIGIPIN range (${DIGIPIN_BOUNDS.minLon}° to ${DIGIPIN_BOUNDS.maxLon}°).`
    );
  }

  let minLat: number = DIGIPIN_BOUNDS.minLat;
  let maxLat: number = DIGIPIN_BOUNDS.maxLat;
  let minLon: number = DIGIPIN_BOUNDS.minLon;
  let maxLon: number = DIGIPIN_BOUNDS.maxLon;
  let digipin = '';

  for (let level = 1; level <= 10; level++) {
    const latDiv = (maxLat - minLat) / 4;
    const lonDiv = (maxLon - minLon) / 4;

    let row = 3 - Math.floor((lat - minLat) / latDiv);
    let col = Math.floor((lon - minLon) / lonDiv);

    if (lat === maxLat) row = 0;
    if (lon === maxLon) col = 3;

    row = Math.max(0, Math.min(3, row));
    col = Math.max(0, Math.min(3, col));

    digipin += DIGIPIN_GRID[row][col];

    const nextMinLat = minLat + latDiv * (3 - row);
    const nextMaxLat = minLat + latDiv * (4 - row);
    const nextMinLon = minLon + lonDiv * col;
    const nextMaxLon = minLon + lonDiv * (col + 1);

    minLat = nextMinLat;
    maxLat = nextMaxLat;
    minLon = nextMinLon;
    maxLon = nextMaxLon;
  }

  const centerLat = ((minLat + maxLat) / 2).toFixed(6);
  const centerLon = ((minLon + maxLon) / 2).toFixed(6);

  return {
    digipin,
    displayFormat: formatDigiPinDisplay(digipin),
    latitude: lat.toString(),
    longitude: lon.toString(),
    cellCenter: {
      latitude: centerLat,
      longitude: centerLon,
    },
    bounds: {
      minLat: Number(minLat.toFixed(6)),
      maxLat: Number(maxLat.toFixed(6)),
      minLon: Number(minLon.toFixed(6)),
      maxLon: Number(maxLon.toFixed(6)),
    },
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${centerLat},${centerLon}`,
  };
}

export function getLatLngFromDigiPin(digipinInput: string): DigiPinDecodeResult {
  const digipin = normalizeAndValidateDigiPin(digipinInput);

  let minLat: number = DIGIPIN_BOUNDS.minLat;
  let maxLat: number = DIGIPIN_BOUNDS.maxLat;
  let minLon: number = DIGIPIN_BOUNDS.minLon;
  let maxLon: number = DIGIPIN_BOUNDS.maxLon;

  for (let level = 0; level < digipin.length; level++) {
    const ch = digipin[level];
    let row = -1;
    let col = -1;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        if (DIGIPIN_GRID[r][c] === ch) {
          row = r;
          col = c;
          break;
        }
      }
      if (row !== -1) break;
    }

    if (row === -1 || col === -1) {
      throw new Error(`Invalid DIGIPIN symbol "${ch}" at position ${level + 1}.`);
    }

    const latDiv = (maxLat - minLat) / 4;
    const lonDiv = (maxLon - minLon) / 4;

    const nextMaxLat = maxLat - latDiv * row;
    const nextMinLat = maxLat - latDiv * (row + 1);
    const nextMinLon = minLon + lonDiv * col;
    const nextMaxLon = minLon + lonDiv * (col + 1);

    minLat = nextMinLat;
    maxLat = nextMaxLat;
    minLon = nextMinLon;
    maxLon = nextMaxLon;
  }

  const latitude = ((minLat + maxLat) / 2).toFixed(6);
  const longitude = ((minLon + maxLon) / 2).toFixed(6);

  return {
    digipin,
    displayFormat: formatDigiPinDisplay(digipin),
    latitude,
    longitude,
    bounds: {
      minLat: Number(minLat.toFixed(6)),
      maxLat: Number(maxLat.toFixed(6)),
      minLon: Number(minLon.toFixed(6)),
      maxLon: Number(maxLon.toFixed(6)),
    },
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`,
  };
}
