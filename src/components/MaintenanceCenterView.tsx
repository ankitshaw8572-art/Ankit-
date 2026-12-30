import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Clock,
  Pause,
  Play,
  PlusCircle,
  ShieldAlert,
  Square,
  Wrench,
} from 'lucide-react';
import type {
  MaintenanceHistoryRecord,
  MaintenanceScope,
  MaintenanceState,
  MaintenanceType,
} from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';

export function formatCountdownMs(ms: number | null): string {
  if (ms === null || ms < 0) return '-- : -- : --';
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${String(hrs).padStart(2, '0')} : ${String(mins).padStart(2, '0')} : ${String(secs).padStart(2, '0')}`;
}

export function formatCompactCountdownMs(ms: number | null): string {
  if (ms === null || ms < 0) return '--:--:--';
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface PublicMaintenanceStatus {
  active: boolean;
  scheduledPending: boolean;
  paused: boolean;
  type: MaintenanceType;
  scope: MaintenanceScope;
  selectedSections: string[];
  reason: string;
  customMessage: string;
  expectedEndIst: string;
  endTimeMs: number | null;
  remainingMs: number | null;
  serverNowMs: number;
}

export const FullMaintenanceBlocker: React.FC<{
  status: PublicMaintenanceStatus;
  remainingMs: number | null;
  onLogout: () => void;
}> = ({ status, remainingMs, onLogout }) => {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
      <div className="max-w-lg w-full border border-red-200 dark:border-red-900 bg-white dark:bg-slate-900 rounded-2xl p-8 text-center space-y-5 shadow-lg">
        <div className="w-12 h-12 mx-auto rounded-xl bg-red-600 text-white flex items-center justify-center">
          <Wrench className="w-6 h-6" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight">Website Under Maintenance</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {status.customMessage || 'We are currently improving our website. Please come back later.'}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-800 space-y-1">
          <div className="text-xs font-mono text-slate-500">
            {status.paused ? 'Maintenance Paused' : 'Maintenance in Progress'}
          </div>
          <div className="text-4xl font-mono font-bold tabular-nums tracking-wider">
            {formatCompactCountdownMs(remainingMs)}
          </div>
          <div className="text-xs font-mono text-slate-500">
            Expected End Time: {status.expectedEndIst || 'Until Admin Ends'}
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          Return to Login Screen
        </button>
      </div>
    </div>
  );
};

interface MaintenanceCenterViewProps {
  onStatusChanged: () => void;
}

const SECTION_OPTIONS = [
  { id: 'file_opener', label: 'File Opener & Manager' },
  { id: 'work_queue', label: 'Work Queue' },
  { id: 'ai_tools', label: 'AI Tools Suite' },
  { id: 'pincode', label: 'PIN Code Finder' },
  { id: 'calling', label: 'Voice & Video Calling' },
  { id: 'tutorials', label: 'Tutorial Center' },
];

const DURATION_PRESETS = [
  { label: '5 Minutes', minutes: 5 },
  { label: '15 Minutes', minutes: 15 },
  { label: '30 Minutes', minutes: 30 },
  { label: '1 Hour', minutes: 60 },
  { label: '2 Hours', minutes: 120 },
  { label: '6 Hours', minutes: 360 },
  { label: '12 Hours', minutes: 720 },
  { label: '24 Hours', minutes: 1440 },
];

export const MaintenanceCenterView: React.FC<MaintenanceCenterViewProps> = ({
  onStatusChanged,
}) => {
  const [maintenance, setMaintenance] = useState<MaintenanceState | null>(null);
  const [history, setHistory] = useState<MaintenanceHistoryRecord[]>([]);
  const [nowTick, setNowTick] = useState(Date.now());
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  // Form state
  const [mType, setMType] = useState<MaintenanceType>('immediate');
  const [mScope, setMScope] = useState<MaintenanceScope>('full');
  const [selectedSections, setSelectedSections] = useState<string[]>(['file_opener']);
  const [durationChoice, setDurationChoice] = useState<string>('30');
  const [customMinutes, setCustomMinutes] = useState<string>('45');
  const [startDate, setStartDate] = useState(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
  );
  const [startTime, setStartTime] = useState('17:00');
  const [reason, setReason] = useState('Scheduled Server & Security Upgrade');
  const [customMessage, setCustomMessage] = useState(
    'The website is currently under maintenance. Please wait until the scheduled restoration time.'
  );
  const [extendEndDate, setExtendEndDate] = useState(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
  );
  const [extendEndTime, setExtendEndTime] = useState('18:00');

  const loadAdminMaintenance = async () => {
    try {
      const res = await apiFetch<{
        maintenance: MaintenanceState;
        history: MaintenanceHistoryRecord[];
      }>('/api/maintenance/admin');
      setMaintenance(res.maintenance);
      setHistory(res.history);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load maintenance state.');
    }
  };

  useEffect(() => {
    loadAdminMaintenance();
    const t = setInterval(() => setNowTick(Date.now()), 1000);
    const poll = setInterval(() => loadAdminMaintenance(), 5000);
    return () => {
      clearInterval(t);
      clearInterval(poll);
    };
  }, []);

  const istTimeStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(nowTick));

  const istDateStr = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date(nowTick));

  const activeRemainingMs = maintenance?.active
    ? maintenance.paused
      ? maintenance.pausedRemainingMs
      : maintenance.endTimeMs
        ? Math.max(0, maintenance.endTimeMs - nowTick)
        : null
    : null;

  const startMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    const durationMinutes =
      durationChoice === 'manual'
        ? null
        : durationChoice === 'custom'
          ? Math.max(1, Number(customMinutes) || 15)
          : Number(durationChoice);

    try {
      const res = await apiFetch<{ maintenance: MaintenanceState }>('/api/maintenance/start', {
        method: 'POST',
        body: JSON.stringify({
          type: mType,
          scope: mScope,
          selectedSections: mScope === 'selected' ? selectedSections : [],
          startDate,
          startTime,
          durationMinutes,
          reason,
          customMessage,
        }),
      });
      setMaintenance(res.maintenance);
      setFeedback(
        res.maintenance.scheduledPending
          ? `Maintenance scheduled for ${startDate} ${startTime} IST.`
          : 'Maintenance started. Agent Login Red Bar and IST Countdown are now live.'
      );
      onStatusChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start maintenance.');
    }
  };

  const extendMaintenance = async (payload: {
    additionalMinutes?: number;
    newEndDate?: string;
    newEndTime?: string;
  }) => {
    setError('');
    try {
      const res = await apiFetch<{ maintenance: MaintenanceState }>('/api/maintenance/extend', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setMaintenance(res.maintenance);
      setFeedback(`Maintenance extended. Expected End: ${res.maintenance.expectedEndIst}`);
      onStatusChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Extension failed.');
    }
  };

  const togglePause = async () => {
    setError('');
    try {
      const res = await apiFetch<{ maintenance: MaintenanceState }>(
        '/api/maintenance/pause-toggle',
        { method: 'POST' }
      );
      setMaintenance(res.maintenance);
      onStatusChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pause/Resume failed.');
    }
  };

  const stopMaintenance = async () => {
    setError('');
    try {
      const res = await apiFetch<{
        maintenance: MaintenanceState;
        history: MaintenanceHistoryRecord[];
      }>('/api/maintenance/stop', { method: 'POST' });
      setMaintenance(res.maintenance);
      setHistory(res.history);
      setFeedback('Maintenance stopped. Website availability notice dispatched.');
      onStatusChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to stop maintenance.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight">
            Admin Maintenance & IST Scheduler
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Server-side IST (`Asia/Kolkata`) timer controls website maintenance and the Agent Login
            Maintenance Red Bar.
          </p>
        </div>

        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl px-4 py-2.5 flex items-center gap-3">
          <Clock className="w-4 h-4 text-slate-500" />
          <div className="text-right">
            <div className="text-xs font-mono font-bold tabular-nums">{istTimeStr} IST</div>
            <div className="text-[11px] text-slate-500">{istDateStr}</div>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {/* Live Maintenance Banner + Controls */}
      {maintenance && (maintenance.active || maintenance.scheduledPending) && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-bold text-red-700 dark:text-red-300 flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4" />
                {maintenance.scheduledPending
                  ? `SCHEDULED MAINTENANCE (${maintenance.startDate} ${maintenance.startTime} IST)`
                  : maintenance.paused
                    ? 'MAINTENANCE PAUSED'
                    : 'MAINTENANCE ACTIVE'}
                {' · '}Scope: {maintenance.scope.toUpperCase()}
              </div>
              <div className="text-sm font-semibold">{maintenance.reason}</div>
              <div className="text-xs text-slate-600 dark:text-slate-300">
                {maintenance.customMessage}
              </div>
            </div>

            <div className="text-right">
              <div className="text-[11px] font-mono text-red-700 dark:text-red-300">
                REMAINING COUNTDOWN
              </div>
              <div className="text-3xl font-mono font-bold tabular-nums text-red-700 dark:text-red-200">
                {maintenance.endTimeMs
                  ? formatCountdownMs(activeRemainingMs)
                  : 'UNTIL ADMIN ENDS'}
              </div>
              <div className="text-xs font-mono text-slate-600 dark:text-slate-400">
                Expected End Time: {maintenance.expectedEndIst || 'Manual Stop'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-red-200 dark:border-red-900">
            <button
              type="button"
              onClick={togglePause}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 flex items-center gap-1.5"
            >
              {maintenance.paused ? (
                <>
                  <Play className="w-3.5 h-3.5" /> Resume Timer
                </>
              ) : (
                <>
                  <Pause className="w-3.5 h-3.5" /> Pause Timer
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => extendMaintenance({ additionalMinutes: 15 })}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 flex items-center gap-1"
            >
              <PlusCircle className="w-3.5 h-3.5" /> +15 Min
            </button>
            <button
              type="button"
              onClick={() => extendMaintenance({ additionalMinutes: 30 })}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 flex items-center gap-1"
            >
              <PlusCircle className="w-3.5 h-3.5" /> +30 Min
            </button>
            <button
              type="button"
              onClick={() => extendMaintenance({ additionalMinutes: 60 })}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 flex items-center gap-1"
            >
              <PlusCircle className="w-3.5 h-3.5" /> +1 Hour
            </button>

            <div className="flex items-center gap-1.5 ml-auto flex-wrap">
              <input
                type="date"
                value={extendEndDate}
                onChange={(e) => setExtendEndDate(e.target.value)}
                className="px-2 py-1 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="time"
                value={extendEndTime}
                onChange={(e) => setExtendEndTime(e.target.value)}
                className="px-2 py-1 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="button"
                onClick={() =>
                  extendMaintenance({ newEndDate: extendEndDate, newEndTime: extendEndTime })
                }
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                Change End Time
              </button>
              <button
                type="button"
                onClick={stopMaintenance}
                className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 flex items-center gap-1.5"
              >
                <Square className="w-3.5 h-3.5" />
                Stop Maintenance Now
              </button>
            </div>
          </div>
        </motion.div>
      )}

      {/* Start / Schedule Maintenance Form */}
      <div className="grid lg:grid-cols-12 gap-6">
        <form
          onSubmit={startMaintenance}
          className="lg:col-span-7 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4"
        >
          <h3 className="text-base font-bold flex items-center gap-2">
            <Wrench className="w-4 h-4" />
            Configure & Start Maintenance
          </h3>

          <div className="grid sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-medium text-slate-500 mb-1">Maintenance Type</label>
              <select
                value={mType}
                onChange={(e) => setMType(e.target.value as MaintenanceType)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="immediate">Immediate Maintenance (Start Now)</option>
                <option value="scheduled">Scheduled Maintenance (IST Date & Time)</option>
                <option value="timer">Timer-Based Maintenance</option>
                <option value="manual">Manual Maintenance (Admin Start & Stop)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">Maintenance Scope</label>
              <select
                value={mScope}
                onChange={(e) => setMScope(e.target.value as MaintenanceScope)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="full">Full Website Maintenance</option>
                <option value="file_opener">File Opener Only</option>
                <option value="selected">Selected Sections Maintenance</option>
              </select>
            </div>
          </div>

          {mScope === 'selected' && (
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 space-y-2">
              <div className="text-xs font-medium text-slate-500">Select Sections to Lock:</div>
              <div className="flex flex-wrap gap-2">
                {SECTION_OPTIONS.map((sec) => {
                  const checked = selectedSections.includes(sec.id);
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() =>
                        setSelectedSections((prev) =>
                          prev.includes(sec.id)
                            ? prev.filter((s) => s !== sec.id)
                            : [...prev, sec.id]
                        )
                      }
                      className={`px-2.5 py-1 text-xs rounded border ${
                        checked
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {sec.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {mType === 'scheduled' && (
            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-500 mb-1">Start Date (IST)</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-500 mb-1">Start Time (IST)</label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
          )}

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-500">
              Maintenance Duration
            </label>
            <div className="flex flex-wrap gap-1.5">
              {DURATION_PRESETS.map((d) => (
                <button
                  key={d.minutes}
                  type="button"
                  onClick={() => setDurationChoice(String(d.minutes))}
                  className={`px-2.5 py-1.5 text-xs rounded-lg border ${
                    durationChoice === String(d.minutes)
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {d.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setDurationChoice('custom')}
                className={`px-2.5 py-1.5 text-xs rounded-lg border ${
                  durationChoice === 'custom'
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
              >
                Custom Duration
              </button>
              <button
                type="button"
                onClick={() => setDurationChoice('manual')}
                className={`px-2.5 py-1.5 text-xs rounded-lg border ${
                  durationChoice === 'manual'
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
              >
                Until Admin Ends
              </button>
            </div>
            {durationChoice === 'custom' && (
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="number"
                  min={1}
                  max={10080}
                  value={customMinutes}
                  onChange={(e) => setCustomMinutes(e.target.value)}
                  className="w-28 px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <span className="text-xs text-slate-500">minutes</span>
              </div>
            )}
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-medium text-slate-500 mb-1">Maintenance Reason</label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">
                Custom User Message (Shown on Agent Login Red Bar & Maintenance Screen)
              </label>
              <textarea
                rows={2}
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <button
            type="submit"
            className="px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-slate-800"
          >
            {mType === 'scheduled' ? 'Schedule Maintenance' : 'Start Maintenance Now'}
          </button>
        </form>

        {/* Agent Login Red Bar Preview + Maintenance History */}
        <div className="lg:col-span-5 space-y-6">
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold">Agent Login Maintenance Red Bar Preview</h3>
            <p className="text-xs text-slate-500">
              Automatically shown below the Login Card before sign-in whenever maintenance is active:
            </p>
            <div className="rounded-xl bg-red-600 text-white p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" />
                  Website Under Maintenance
                </span>
                <span className="font-mono opacity-90">(Maintenance)</span>
              </div>
              <p className="text-xs text-red-100 leading-relaxed">{customMessage}</p>
              <div className="pt-2 border-t border-red-500 flex items-center justify-between">
                <div>
                  <div className="text-[10px] tracking-wider uppercase text-red-100">
                    COUNTDOWN TILL WEBSITE AVAILABLE
                  </div>
                  <div className="text-xl font-mono font-bold tabular-nums">
                    {maintenance?.active
                      ? formatCountdownMs(activeRemainingMs)
                      : '00 : 30 : 00'}
                  </div>
                </div>
                <div className="text-right text-[11px] font-mono text-red-100">
                  Expected End Time:
                  <div className="font-semibold text-white">
                    {maintenance?.active ? maintenance.expectedEndIst : 'IST Schedule'}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold">Maintenance History ({history.length})</h3>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500">No previous maintenance sessions recorded.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto text-xs">
                {history.map((h) => (
                  <div key={h.id} className="py-2.5 space-y-0.5">
                    <div className="flex items-center justify-between font-semibold">
                      <span>{h.reason}</span>
                      <span className="font-mono text-slate-500">{h.durationMinutes} min</span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      Scope: {h.scope} · By {h.startedBy} · Stopped by {h.stoppedBy}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
