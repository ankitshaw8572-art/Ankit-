import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Gauge,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  formatMbps,
  runNetworkSpeedTest,
  type NetworkQualityRating,
  type NetworkSpeedResult,
} from '../lib/networkSpeed.ts';
import { playSound } from '../lib/soundEffects.ts';

interface NetworkSpeedViewProps {
  latestResult: NetworkSpeedResult | null;
  onResultUpdated: (result: NetworkSpeedResult) => void;
}

const HISTORY_STORAGE_KEY = 'dharma_network_speed_history_v1';

const RATING_SCALE: Array<{
  label: NetworkQualityRating;
  downloadRule: string;
  pingRule: string;
  colorClass: string;
  useCase: string;
}> = [
  {
    label: 'Excellent',
    downloadRule: '100+ Mbps',
    pingRule: '< 50 ms',
    colorClass: 'bg-emerald-600 text-white',
    useCase: 'Instant bulk uploads, HD video calls, zero lag',
  },
  {
    label: 'Very Good',
    downloadRule: '40 – 99 Mbps',
    pingRule: '< 90 ms',
    colorClass: 'bg-emerald-500 text-white',
    useCase: 'Fast multi-photo forms, smooth calling & sync',
  },
  {
    label: 'Good',
    downloadRule: '15 – 39 Mbps',
    pingRule: '< 150 ms',
    colorClass: 'bg-teal-500 text-white',
    useCase: 'Steady daily workflow, uploads & PIN lookups',
  },
  {
    label: 'Fair',
    downloadRule: '5 – 14 Mbps',
    pingRule: '< 350 ms',
    colorClass: 'bg-amber-500 text-white',
    useCase: 'Standard forms ok; larger file uploads slightly slower',
  },
  {
    label: 'Poor',
    downloadRule: '1 – 4.9 Mbps',
    pingRule: '350 – 799 ms',
    colorClass: 'bg-orange-500 text-white',
    useCase: 'Slow media loading; compress large photos before upload',
  },
  {
    label: 'Very Poor',
    downloadRule: '< 1 Mbps',
    pingRule: '800+ ms',
    colorClass: 'bg-red-600 text-white',
    useCase: 'Severe delay; switch Wi-Fi/SIM network if uploads fail',
  },
];

export const SignalBars: React.FC<{ bars: number; activeClass: string; size?: 'sm' | 'md' }> = ({
  bars,
  activeClass,
  size = 'md',
}) => {
  const heights =
    size === 'sm' ? ['h-1.5', 'h-2', 'h-2.5', 'h-3', 'h-3.5'] : ['h-2', 'h-3', 'h-4', 'h-5', 'h-6'];
  const width = size === 'sm' ? 'w-1' : 'w-1.5';
  return (
    <span className="inline-flex items-end gap-0.5" aria-hidden="true">
      {heights.map((h, i) => (
        <span
          key={i}
          className={`${width} ${h} rounded-xs transition-colors ${
            i < bars ? activeClass : 'bg-slate-200 dark:bg-slate-700'
          }`}
        />
      ))}
    </span>
  );
};

export const NetworkSpeedView: React.FC<NetworkSpeedViewProps> = ({
  latestResult,
  onResultUpdated,
}) => {
  const [testing, setTesting] = useState(false);
  const [stage, setStage] = useState<'idle' | 'ping' | 'download' | 'done'>('idle');
  const [history, setHistory] = useState<NetworkSpeedResult[]>(() => {
    try {
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as NetworkSpeedResult[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, 15)));
    } catch {
      // ignore
    }
  }, [history]);

  const handleRunTest = async () => {
    if (testing) return;
    setTesting(true);
    setStage('ping');
    try {
      const res = await runNetworkSpeedTest({
        mode: 'quick',
        onProgress: (s) => setStage(s),
      });
      onResultUpdated(res);
      playSound(res.online ? 'speedDone' : 'error');
      setHistory((prev) => [res, ...prev.filter((item) => item.id !== res.id)].slice(0, 15));
    } finally {
      setTesting(false);
      setStage('done');
    }
  };

  const current = latestResult;
  const ratingMeta = current?.ratingMeta;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Gauge className="w-5 h-5 text-blue-600" />
            Network Speed &amp; Connection Quality
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Live continuous monitoring, download throughput, and latency rating (Very Poor to Excellent).
          </p>
        </div>
        <button
          type="button"
          disabled={testing}
          onClick={handleRunTest}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-blue-600 text-white hover:opacity-95 disabled:opacity-50 flex items-center gap-2"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
          {testing
            ? stage === 'ping'
              ? 'Checking Ping...'
              : stage === 'download'
                ? 'Testing Download...'
                : 'Finalizing...'
            : 'Run Live Speed Test'}
        </button>
      </div>

      {/* Primary Speed & Rating Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
              {current?.online === false ? (
                <WifiOff className="w-5 h-5 text-red-500" />
              ) : (
                <Wifi className="w-5 h-5 text-slate-700 dark:text-slate-200" />
              )}
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Continuous Connection Rating
              </div>
              <div className="flex items-center gap-2.5 mt-0.5">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-bold rounded-md border ${
                    ratingMeta?.badgeClass ||
                    'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${ratingMeta?.dotClass || 'bg-slate-400'}`}
                  />
                  {ratingMeta?.rating || 'Syncing...'}
                </span>
                {ratingMeta && (
                  <SignalBars bars={ratingMeta.bars} activeClass={ratingMeta.barActiveClass} />
                )}
              </div>
            </div>
          </div>

          <div className="text-right text-xs text-slate-500 dark:text-slate-400 space-y-0.5">
            <div>
              Auto-Synced At:{' '}
              <span className="font-mono text-slate-700 dark:text-slate-200">
                {current
                  ? new Date(current.measuredAtIso).toLocaleTimeString('en-IN', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })
                  : '—'}
              </span>
            </div>
            <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
              ● Live background sync active (every 30s)
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300">
          {current?.errorReason
            ? `Sync error — Reason: ${current.errorReason}`
            : ratingMeta?.summary || 'Measuring live throughput...'}
        </p>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70">
            <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
              <ArrowDown className="w-3.5 h-3.5 text-emerald-600" />
              Download Speed
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
              {current ? formatMbps(current.downloadMbps) : '—'}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70">
            <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
              <ArrowUp className="w-3.5 h-3.5 text-blue-600" />
              Upload Status
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
              Ready
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70">
            <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-amber-600" />
              Ping / Latency
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
              {current ? `${current.pingMs} ms` : '—'}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70">
            <div className="text-[11px] font-medium text-slate-500">Jitter</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
              {current ? `${current.jitterMs} ms` : '—'}
            </div>
          </div>
        </div>
      </div>

      {/* Rating Scale Reference */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Speed Rating Guide
        </h3>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {RATING_SCALE.map((tier) => {
            const isCurrent = ratingMeta?.rating === tier.label;
            return (
              <div
                key={tier.label}
                className={`p-3 rounded-lg border text-xs space-y-1 ${
                  isCurrent
                    ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${tier.colorClass}`}>
                    {tier.label}
                  </span>
                  <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                    {tier.downloadRule} · {tier.pingRule}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{tier.useCase}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Recent History */}
      {history.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Continuous Sync History
            </h3>
            <button
              type="button"
              onClick={() => setHistory([])}
              className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" />
              Clear Log
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3 font-medium">Time</th>
                  <th className="py-2 pr-3 font-medium">Rating</th>
                  <th className="py-2 pr-3 font-medium">Download</th>
                  <th className="py-2 pr-3 font-medium">Ping</th>
                  <th className="py-2 font-medium">Jitter</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                {history.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2 pr-3 text-slate-600 dark:text-slate-300">
                      {new Date(item.measuredAtIso).toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </td>
                    <td className="py-2 pr-3 font-sans">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold border ${item.ratingMeta.badgeClass}`}
                      >
                        {item.ratingMeta.rating}
                      </span>
                    </td>
                    <td className="py-2 pr-3">{formatMbps(item.downloadMbps)}</td>
                    <td className="py-2 pr-3">{item.pingMs} ms</td>
                    <td className="py-2">{item.jitterMs} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
