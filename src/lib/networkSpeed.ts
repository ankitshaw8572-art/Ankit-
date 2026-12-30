export type NetworkQualityRating =
  | 'Excellent'
  | 'Very Good'
  | 'Good'
  | 'Fair'
  | 'Poor'
  | 'Very Poor'
  | 'Offline';

export interface NetworkRatingMeta {
  rating: NetworkQualityRating;
  bars: number;
  summary: string;
  badgeClass: string;
  dotClass: string;
  barActiveClass: string;
}

export interface BrowserConnectionSnapshot {
  online: boolean;
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
}

export interface NetworkSpeedResult {
  id: string;
  online: boolean;
  pingMs: number;
  jitterMs: number;
  downloadMbps: number;
  uploadMbps: number | null;
  ratingMeta: NetworkRatingMeta;
  connection: BrowserConnectionSnapshot;
  measuredAtIso: string;
  mode: 'quick' | 'full';
  errorReason?: string;
}

interface NavigatorConnectionLike {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
  addEventListener?: (type: string, cb: () => void) => void;
  removeEventListener?: (type: string, cb: () => void) => void;
}

export function getBrowserConnectionSnapshot(): BrowserConnectionSnapshot {
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const conn =
    typeof navigator !== 'undefined'
      ? ((navigator as unknown as { connection?: NavigatorConnectionLike }).connection ?? undefined)
      : undefined;
  return {
    online,
    effectiveType: conn?.effectiveType,
    downlink: typeof conn?.downlink === 'number' ? conn.downlink : undefined,
    rtt: typeof conn?.rtt === 'number' ? conn.rtt : undefined,
    saveData: typeof conn?.saveData === 'boolean' ? conn.saveData : undefined,
  };
}

export function subscribeBrowserConnection(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  const conn = (navigator as unknown as { connection?: NavigatorConnectionLike }).connection;
  conn?.addEventListener?.('change', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
    conn?.removeEventListener?.('change', onChange);
  };
}

export function rateNetworkSpeed(params: {
  online: boolean;
  downloadMbps: number;
  pingMs: number;
  uploadMbps?: number | null;
}): NetworkRatingMeta {
  if (!params.online) {
    return {
      rating: 'Offline',
      bars: 0,
      summary: 'No internet connection detected.',
      badgeClass:
        'bg-red-100 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
      dotClass: 'bg-red-600',
      barActiveClass: 'bg-red-600',
    };
  }

  const dl = Math.max(0, params.downloadMbps);
  const ping = Math.max(0, params.pingMs);

  if (dl < 1 || ping >= 800) {
    return {
      rating: 'Very Poor',
      bars: 1,
      summary: 'Extremely slow connection.',
      badgeClass:
        'bg-red-100 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
      dotClass: 'bg-red-600',
      barActiveClass: 'bg-red-500',
    };
  }

  if (dl < 5 || ping >= 350) {
    return {
      rating: 'Poor',
      bars: 2,
      summary: 'Weak connection.',
      badgeClass:
        'bg-orange-100 text-orange-800 border-orange-300 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800',
      dotClass: 'bg-orange-500',
      barActiveClass: 'bg-orange-500',
    };
  }

  if (dl < 15 || ping >= 150) {
    return {
      rating: 'Fair',
      bars: 3,
      summary: 'Usable speed for daily work.',
      badgeClass:
        'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
      dotClass: 'bg-amber-500',
      barActiveClass: 'bg-amber-500',
    };
  }

  if (dl < 40 || ping >= 90) {
    return {
      rating: 'Good',
      bars: 4,
      summary: 'Reliable speed.',
      badgeClass:
        'bg-teal-100 text-teal-800 border-teal-300 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800',
      dotClass: 'bg-teal-500',
      barActiveClass: 'bg-teal-500',
    };
  }

  if (dl < 100 || ping >= 50) {
    return {
      rating: 'Very Good',
      bars: 5,
      summary: 'Fast, responsive connection.',
      badgeClass:
        'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
      dotClass: 'bg-emerald-500',
      barActiveClass: 'bg-emerald-500',
    };
  }

  return {
    rating: 'Excellent',
    bars: 5,
    summary: 'Ultra-fast throughput.',
    badgeClass:
      'bg-emerald-100 text-emerald-900 border-emerald-400 dark:bg-emerald-950/70 dark:text-emerald-200 dark:border-emerald-700',
    dotClass: 'bg-emerald-600',
    barActiveClass: 'bg-emerald-600',
  };
}

async function measurePingSamples(count: number): Promise<{ pingMs: number; jitterMs: number }> {
  const samples: number[] = [];
  for (let i = 0; i < count; i++) {
    const start = performance.now();
    const res = await fetch(`/api/network/ping?n=${i}&t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`Ping failed`);
    await res.json();
    const elapsed = Math.max(1, performance.now() - start);
    samples.push(elapsed);
  }
  const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
  let jitter = 0;
  if (samples.length > 1) {
    let diffSum = 0;
    for (let i = 1; i < samples.length; i++) {
      diffSum += Math.abs(samples[i] - samples[i - 1]);
    }
    jitter = diffSum / (samples.length - 1);
  }
  return { pingMs: Math.round(avg), jitterMs: Math.round(jitter) };
}

async function measureDownloadMbps(sizeKb: number): Promise<number> {
  const start = performance.now();
  const res = await fetch(`/api/network/download?sizeKb=${sizeKb}&t=${Date.now()}`, {
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Download test failed`);
  const buf = await res.arrayBuffer();
  const seconds = Math.max(0.005, (performance.now() - start) / 1000);
  const mbps = (buf.byteLength * 8) / (seconds * 1_000_000);
  return Number(mbps.toFixed(2));
}

export async function runNetworkSpeedTest(options?: {
  mode?: 'quick' | 'full';
  onProgress?: (stage: 'ping' | 'download' | 'done') => void;
}): Promise<NetworkSpeedResult> {
  const mode = options?.mode ?? 'quick';
  const connection = getBrowserConnectionSnapshot();

  if (!connection.online) {
    return {
      id: `SPD-${Date.now()}`,
      online: false,
      pingMs: 0,
      jitterMs: 0,
      downloadMbps: 0,
      uploadMbps: null,
      ratingMeta: rateNetworkSpeed({ online: false, downloadMbps: 0, pingMs: 0 }),
      connection,
      measuredAtIso: new Date().toISOString(),
      mode,
      errorReason: 'Browser reports offline.',
    };
  }

  try {
    options?.onProgress?.('ping');
    const { pingMs, jitterMs } = await measurePingSamples(2);

    options?.onProgress?.('download');
    const downloadMbps = await measureDownloadMbps(256);

    options?.onProgress?.('done');
    const ratingMeta = rateNetworkSpeed({ online: true, downloadMbps, pingMs });

    return {
      id: `SPD-${Date.now()}`,
      online: true,
      pingMs,
      jitterMs,
      downloadMbps,
      uploadMbps: null,
      ratingMeta,
      connection: getBrowserConnectionSnapshot(),
      measuredAtIso: new Date().toISOString(),
      mode,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Speed test error.';
    return {
      id: `SPD-${Date.now()}`,
      online: false,
      pingMs: 0,
      jitterMs: 0,
      downloadMbps: 0,
      uploadMbps: null,
      ratingMeta: rateNetworkSpeed({ online: false, downloadMbps: 0, pingMs: 0 }),
      connection: getBrowserConnectionSnapshot(),
      measuredAtIso: new Date().toISOString(),
      mode,
      errorReason: msg,
    };
  }
}

export function formatMbps(mbps: number | null | undefined): string {
  if (mbps === null || mbps === undefined || Number.isNaN(mbps)) return '—';
  if (mbps >= 100) return `${mbps.toFixed(0)} Mbps`;
  if (mbps >= 10) return `${mbps.toFixed(1)} Mbps`;
  return `${mbps.toFixed(2)} Mbps`;
}
