import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Lock,
  Plus,
  Sun,
  Trash2,
} from 'lucide-react';
import type { CalendarHoliday, PublicUser } from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';
import { playSound } from '../lib/soundEffects.ts';

interface CalendarHolidaysViewProps {
  currentUser: PublicUser;
  refreshNonce?: number;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toDateStr(year: number, monthIdx: number, day: number): string {
  return `${year}-${pad2(monthIdx + 1)}-${pad2(day)}`;
}

function formatReadableDate(dateStr: string): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateStr;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d);
}

function getTodayIstString(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export const CalendarHolidaysView: React.FC<CalendarHolidaysViewProps> = ({
  currentUser,
  refreshNonce = 0,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const initialToday = useMemo(() => getTodayIstString(), []);
  const [initY, initM] = initialToday.split('-').map(Number);

  const [viewYear, setViewYear] = useState(initY || 2026);
  const [viewMonth, setViewMonth] = useState((initM || 1) - 1);
  const [todayIst, setTodayIst] = useState(initialToday);
  const [selectedDate, setSelectedDate] = useState(initialToday);
  const [holidays, setHolidays] = useState<CalendarHoliday[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Admin add custom holiday form
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<CalendarHoliday['type']>('custom');
  const [newDesc, setNewDesc] = useState('');

  const loadHolidays = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        holidays: CalendarHoliday[];
        todayIst: string;
      }>('/api/calendar/holidays');
      setHolidays(res.holidays || []);
      if (res.todayIst) setTodayIst(res.todayIst);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load calendar holidays.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHolidays();
  }, [loadHolidays, refreshNonce]);

  const holidayMap = useMemo(() => {
    const map = new Map<string, CalendarHoliday[]>();
    for (const h of holidays) {
      const list = map.get(h.date) || [];
      list.push(h);
      map.set(h.date, list);
    }
    return map;
  }, [holidays]);

  const calendarCells = useMemo(() => {
    const firstDayWeekday = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    const cells: Array<{ dateStr: string; day: number; inMonth: boolean; isSunday: boolean }> = [];

    // Leading empty padding
    const prevMonthDays = new Date(Date.UTC(viewYear, viewMonth, 0)).getUTCDate();
    for (let i = firstDayWeekday - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      const prevM = viewMonth === 0 ? 11 : viewMonth - 1;
      const prevY = viewMonth === 0 ? viewYear - 1 : viewYear;
      const dateStr = toDateStr(prevY, prevM, d);
      cells.push({
        dateStr,
        day: d,
        inMonth: false,
        isSunday: cells.length % 7 === 0,
      });
    }

    // Current month days
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = toDateStr(viewYear, viewMonth, d);
      cells.push({
        dateStr,
        day: d,
        inMonth: true,
        isSunday: cells.length % 7 === 0,
      });
    }

    // Trailing padding to complete row
    let nextDay = 1;
    while (cells.length % 7 !== 0) {
      const nextM = viewMonth === 11 ? 0 : viewMonth + 1;
      const nextY = viewMonth === 11 ? viewYear + 1 : viewYear;
      const dateStr = toDateStr(nextY, nextM, nextDay);
      cells.push({
        dateStr,
        day: nextDay,
        inMonth: false,
        isSunday: cells.length % 7 === 0,
      });
      nextDay++;
    }

    return cells;
  }, [viewYear, viewMonth]);

  const monthHolidays = useMemo(() => {
    const prefix = `${viewYear}-${pad2(viewMonth + 1)}-`;
    return holidays.filter((h) => h.date.startsWith(prefix));
  }, [holidays, viewYear, viewMonth]);

  const upcomingHolidays = useMemo(() => {
    return holidays.filter((h) => h.date >= todayIst).slice(0, 8);
  }, [holidays, todayIst]);

  const selectedHolidays = holidayMap.get(selectedDate) || [];
  const isSelectedSunday = useMemo(() => {
    const [y, m, d] = selectedDate.split('-').map(Number);
    if (!y || !m || !d) return false;
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0;
  }, [selectedDate]);

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const goToday = () => {
    const [y, m] = todayIst.split('-').map(Number);
    setViewYear(y);
    setViewMonth(m - 1);
    setSelectedDate(todayIst);
  };

  const jumpToDate = (dateStr: string) => {
    const [y, m] = dateStr.split('-').map(Number);
    if (y && m) {
      setViewYear(y);
      setViewMonth(m - 1);
      setSelectedDate(dateStr);
    }
  };

  const handleAddHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setError('');
    setFeedback('');
    setBusy(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        holiday: CalendarHoliday;
        holidays: CalendarHoliday[];
      }>('/api/calendar/holidays', {
        method: 'POST',
        body: JSON.stringify({
          date: selectedDate,
          name: newName.trim(),
          type: newType,
          description: newDesc.trim() || undefined,
        }),
      });
      setHolidays(res.holidays);
      setNewName('');
      setNewDesc('');
      playSound('success');
      setFeedback(`Added holiday "${res.holiday.name}" on ${res.holiday.date}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add holiday.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteHoliday = async (holiday: CalendarHoliday) => {
    if (!isAdmin || holiday.isBuiltIn) return;
    setError('');
    setFeedback('');
    setBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; holidays: CalendarHoliday[] }>(
        `/api/calendar/holidays/${encodeURIComponent(holiday.id)}`,
        { method: 'DELETE' }
      );
      setHolidays(res.holidays);
      playSound('success');
      setFeedback(`Removed holiday "${holiday.name}" (${holiday.date}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete holiday.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <CalendarIcon className="w-5 h-5 text-amber-600 dark:text-yellow-400" />
            Calendar &amp; Holidays
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            All official and custom holiday dates are highlighted in{' '}
            <span className="inline-block px-1.5 py-0.5 rounded bg-yellow-100 dark:bg-yellow-900/50 border border-yellow-300 dark:border-yellow-700 text-yellow-900 dark:text-yellow-100 font-semibold">
              light yellow
            </span>
            . Today (IST): <span className="font-mono font-semibold">{todayIst}</span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={goPrevMonth}
            className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Previous month"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={goToday}
            className="px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Today
          </button>
          <button
            type="button"
            onClick={goNextMonth}
            className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Next month"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Month Grid Calendar */}
        <div className="lg:col-span-8 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-bold">
              {MONTH_NAMES[viewMonth]} {viewYear}
            </h3>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded bg-yellow-100 dark:bg-yellow-900/50 border border-yellow-400 dark:border-yellow-600" />
                Holiday ({monthHolidays.length} this month)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded border-2 border-blue-500" />
                Today
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="font-bold text-red-500">Sun</span>
                Weekend
              </span>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {WEEKDAYS.map((wd, idx) => (
              <div
                key={wd}
                className={`py-1.5 ${idx === 0 ? 'text-red-500 dark:text-red-400' : ''}`}
              >
                {wd}
              </div>
            ))}
          </div>

          {loading && holidays.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">Loading calendar...</div>
          ) : (
            <div className="grid grid-cols-7 gap-1.5">
              {calendarCells.map((cell) => {
                const cellHolidays = holidayMap.get(cell.dateStr) || [];
                const isHoliday = cellHolidays.length > 0;
                const isToday = cell.dateStr === todayIst;
                const isSelected = cell.dateStr === selectedDate;

                let cellClass =
                  'bg-slate-50/70 dark:bg-slate-950/40 border-slate-200/80 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800/70';
                if (isHoliday) {
                  cellClass =
                    'bg-yellow-100 dark:bg-yellow-900/40 border-yellow-300 dark:border-yellow-600/80 text-yellow-950 dark:text-yellow-100 hover:bg-yellow-200/80 dark:hover:bg-yellow-900/60';
                }
                if (!cell.inMonth) {
                  cellClass += ' opacity-45';
                }
                if (isToday) {
                  cellClass += ' ring-2 ring-blue-500 ring-offset-1 dark:ring-offset-slate-900';
                }
                if (isSelected && !isToday) {
                  cellClass += ' ring-2 ring-slate-700 dark:ring-slate-300 ring-offset-1 dark:ring-offset-slate-900';
                }

                return (
                  <button
                    key={cell.dateStr}
                    type="button"
                    onClick={() => setSelectedDate(cell.dateStr)}
                    className={`min-h-[68px] sm:min-h-[82px] p-1.5 sm:p-2 rounded-lg border text-left flex flex-col justify-between transition-colors cursor-pointer ${cellClass}`}
                    title={
                      isHoliday
                        ? `${cell.dateStr}: ${cellHolidays.map((h) => h.name).join(', ')}`
                        : cell.dateStr
                    }
                  >
                    <div className="flex items-center justify-between gap-1 w-full">
                      <span
                        className={`text-xs sm:text-sm font-bold font-mono ${
                          isHoliday
                            ? 'text-yellow-900 dark:text-yellow-100'
                            : cell.isSunday
                              ? 'text-red-500 dark:text-red-400'
                              : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {cell.day}
                      </span>
                      {isHoliday && (
                        <Sun className="w-3.5 h-3.5 text-amber-600 dark:text-yellow-300 shrink-0" />
                      )}
                    </div>

                    {isHoliday && (
                      <div className="w-full space-y-0.5 mt-1">
                        {cellHolidays.slice(0, 2).map((h) => (
                          <div
                            key={h.id}
                            className="text-[10px] leading-tight font-semibold truncate text-yellow-900 dark:text-yellow-100"
                          >
                            {h.name}
                          </div>
                        ))}
                        {cellHolidays.length > 2 && (
                          <div className="text-[9px] font-medium text-yellow-800 dark:text-yellow-200">
                            +{cellHolidays.length - 2} more
                          </div>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Panel: Selected Date + Admin Form + Upcoming Holidays */}
        <div className="lg:col-span-4 space-y-5">
          {/* Selected Date Details */}
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] uppercase tracking-wide font-semibold text-slate-400">
                  Selected Date
                </div>
                <div className="text-sm font-bold mt-0.5">{formatReadableDate(selectedDate)}</div>
                <div className="font-mono text-[11px] text-slate-500">{selectedDate}</div>
              </div>
              {selectedHolidays.length > 0 && (
                <span className="px-2 py-0.5 rounded bg-yellow-100 dark:bg-yellow-900/50 border border-yellow-300 dark:border-yellow-700 text-yellow-900 dark:text-yellow-100 font-semibold text-[11px]">
                  Holiday
                </span>
              )}
            </div>

            {selectedHolidays.length > 0 ? (
              <div className="space-y-2">
                {selectedHolidays.map((h) => (
                  <div
                    key={h.id}
                    className="p-3 rounded-lg bg-yellow-100 dark:bg-yellow-900/35 border border-yellow-300 dark:border-yellow-700 text-yellow-950 dark:text-yellow-100 flex items-start justify-between gap-2"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-bold text-xs">{h.name}</div>
                      <div className="text-[10px] uppercase tracking-wide font-semibold text-yellow-800 dark:text-yellow-300">
                        {h.type} {h.isBuiltIn ? '· Built-in' : '· Custom'}
                      </div>
                      {h.description && (
                        <div className="text-[11px] text-yellow-900/80 dark:text-yellow-200/80">
                          {h.description}
                        </div>
                      )}
                    </div>
                    {isAdmin && !h.isBuiltIn && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeleteHoliday(h)}
                        className="p-1.5 rounded border border-red-300 dark:border-red-800 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50 shrink-0 cursor-pointer"
                        title="Remove custom holiday"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                {isSelectedSunday
                  ? 'Sunday (Weekly Off) — no official holiday listed.'
                  : 'Regular working day — no holiday listed on this date.'}
              </div>
            )}

            {isAdmin ? (
              <form
                onSubmit={handleAddHoliday}
                className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5"
              >
                <div className="font-bold text-xs flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5 text-amber-600" />
                  Mark {selectedDate} as Holiday
                </div>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Holiday name (e.g. Office Closed)"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as CalendarHoliday['type'])}
                    className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="custom">Custom</option>
                    <option value="festival">Festival</option>
                    <option value="national">National</option>
                  </select>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {busy ? 'Saving...' : 'Add Holiday'}
                  </button>
                </div>
                <input
                  type="text"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Optional note or timing"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px]"
                />
              </form>
            ) : (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-1.5 text-[11px] text-slate-500">
                <Lock className="w-3 h-3 shrink-0" />
                <span>Only Admins can add or remove custom holidays.</span>
              </div>
            )}
          </div>

          {/* Upcoming Holidays List */}
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Sun className="w-4 h-4 text-amber-500" />
              Upcoming Holidays ({upcomingHolidays.length})
            </h3>
            {upcomingHolidays.length === 0 ? (
              <div className="text-slate-500">No upcoming holidays listed.</div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {upcomingHolidays.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => jumpToDate(h.date)}
                    className="w-full text-left p-2.5 rounded-lg bg-yellow-100/80 dark:bg-yellow-900/30 border border-yellow-300/80 dark:border-yellow-700/70 hover:bg-yellow-200/80 dark:hover:bg-yellow-900/50 transition-colors cursor-pointer flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-yellow-950 dark:text-yellow-100 truncate">
                        {h.name}
                      </div>
                      <div className="text-[10px] font-mono text-yellow-800 dark:text-yellow-300">
                        {h.date} · {h.type}
                      </div>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-yellow-800 dark:text-yellow-300 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
