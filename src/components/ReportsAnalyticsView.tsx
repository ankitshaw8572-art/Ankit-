import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Download,
  FileDown,
  Printer,
  XCircle,
} from 'lucide-react';
import {
  resolveCompletedReason,
  resolveRejectionReason,
  type CompletedArchiveEntry,
  type WorkRecord,
} from '../../shared/types.ts';
import { downloadExcelReport } from '../lib/api.ts';

interface ReportsAnalyticsViewProps {
  works: WorkRecord[];
  completedArchive?: CompletedArchiveEntry[];
  agents: Array<{ id: string; name: string; role: string }>;
}

interface UnifiedOutcomeRow {
  id: string;
  workId: string;
  outcome: 'Completed' | 'Rejected';
  personName: string;
  personId: string;
  agentId: string;
  agentName: string;
  workDate: string;
  eventTimestamp: string;
  eidNumber?: string;
  sidNumber?: string;
  slipDate?: string;
  slipTime?: string;
  slipPhotoUrl?: string;
  note: string;
  workDetails: string;
}

const CHART_COLORS = [
  '#2563EB',
  '#0F172A',
  '#D97706',
  '#DC2626',
  '#16A34A',
  '#7C3AED',
  '#0891B2',
  '#64748B',
];

function buildLast24Months(): Array<{ key: string; label: string; year: string }> {
  const result: Array<{ key: string; label: string; year: string }> = [];
  const now = new Date();
  for (let offset = 0; offset < 24; offset++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const label = new Intl.DateTimeFormat('en-IN', {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(d);
    result.push({ key: `${y}-${m}`, label, year: String(y) });
  }
  return result;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const ReportsAnalyticsView: React.FC<ReportsAnalyticsViewProps> = ({
  works,
  completedArchive = [],
  agents,
}) => {
  const monthOptions = useMemo(() => buildLast24Months(), []);
  const currentMonthKey = monthOptions[0]?.key || new Date().toISOString().slice(0, 7);

  // Period selection: Minimum 1 Week OR 1-12 Months OR 1-2 Years
  const [periodMode, setPeriodMode] = useState<'quick' | 'months'>('quick');
  const [quickRange, setQuickRange] = useState<'1w' | '1m' | '1y' | '2y'>('1m');
  const [selectedMonths, setSelectedMonths] = useState<string[]>([currentMonthKey]);
  const [monthRuleWarning, setMonthRuleWarning] = useState('');

  // List filters
  const [outcomeFilter, setOutcomeFilter] = useState<'both' | 'Completed' | 'Rejected'>('both');
  const [exportScope, setExportScope] = useState<'all' | 'single' | 'multiple'>('all');
  const [selectedAgents, setSelectedAgents] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);

  const toggleMonth = (monthKey: string) => {
    setMonthRuleWarning('');
    setSelectedMonths((prev) => {
      if (prev.includes(monthKey)) {
        if (prev.length <= 1) {
          setMonthRuleWarning(
            'Minimum 1 month must stay selected (or switch to Quick Range for Minimum 1 Week).'
          );
          return prev;
        }
        return prev.filter((m) => m !== monthKey);
      }
      if (prev.length >= 12) {
        setMonthRuleWarning('Maximum 12 months can be selected at once.');
        return prev;
      }
      return [...prev, monthKey].sort((a, b) => b.localeCompare(a));
    });
  };

  const applyMonthPreset = (count: 1 | 3 | 6 | 12) => {
    setMonthRuleWarning('');
    setSelectedMonths(monthOptions.slice(0, count).map((m) => m.key));
  };

  const matchesSelectedPeriod = (workDate: string, isoTimestamp: string): boolean => {
    if (periodMode === 'months') {
      const ym = (workDate || isoTimestamp || '').slice(0, 7);
      return selectedMonths.includes(ym);
    }
    const refMs = new Date(workDate || isoTimestamp).getTime() || Date.now();
    const diff = Date.now() - refMs;
    if (quickRange === '1w') return diff <= 7 * 86400000;
    if (quickRange === '1m') return diff <= 31 * 86400000;
    if (quickRange === '1y') return diff <= 366 * 86400000;
    if (quickRange === '2y') return diff <= 731 * 86400000;
    return true;
  };

  const matchesAgentScope = (agentId: string): boolean => {
    if (exportScope === 'all' || selectedAgents.length === 0) return true;
    return selectedAgents.includes(agentId);
  };

  // Combined Completed (Green) + Rejected (Red) Register
  const unifiedRows = useMemo<UnifiedOutcomeRow[]>(() => {
    const rows: UnifiedOutcomeRow[] = [];

    for (const c of completedArchive) {
      rows.push({
        id: c.id,
        workId: c.workId,
        outcome: 'Completed',
        personName: c.personName,
        personId: c.personId,
        agentId: c.assignedAgentId,
        agentName: c.assignedAgentName,
        workDate: c.workDate,
        eventTimestamp: c.completedAt,
        eidNumber: c.eidNumber,
        sidNumber: c.sidNumber,
        slipDate: c.slipDate,
        slipTime: c.slipTime,
        slipPhotoUrl: c.slipPhotoUrl,
        note: resolveCompletedReason(c.verificationNote),
        workDetails: c.workDetails,
      });
    }

    for (const w of works) {
      if (w.status === 'Rejected') {
        const resolved = resolveRejectionReason(
          w.rejectionReason || w.verificationNote || w.previousRejectedSummary || 'Rejected'
        );
        rows.push({
          id: w.id,
          workId: w.id,
          outcome: 'Rejected',
          personName: w.personName,
          personId: w.personId,
          agentId: w.assignedAgentId,
          agentName: w.assignedAgentName,
          workDate: w.workDate,
          eventTimestamp: w.updatedAt,
          eidNumber: w.eidNumber,
          sidNumber: w.sidNumber,
          slipDate: w.slipDate,
          slipTime: w.slipTime,
          slipPhotoUrl: w.slipPhotoUrl,
          note: resolved.text || 'Rejected',
          workDetails: w.workDetails,
        });
      }
    }

    return rows
      .filter((r) => {
        if (outcomeFilter !== 'both' && r.outcome !== outcomeFilter) return false;
        if (!matchesAgentScope(r.agentId)) return false;
        return matchesSelectedPeriod(r.workDate, r.eventTimestamp);
      })
      .sort((a, b) => b.eventTimestamp.localeCompare(a.eventTimestamp));
  }, [completedArchive, works, outcomeFilter, exportScope, selectedAgents, periodMode, quickRange, selectedMonths]);

  const completedCount = unifiedRows.filter((r) => r.outcome === 'Completed').length;
  const rejectedCount = unifiedRows.filter((r) => r.outcome === 'Rejected').length;

  const periodSummaryLabel =
    periodMode === 'months'
      ? `${selectedMonths.length} Selected Month(s): ${selectedMonths.join(', ')}`
      : quickRange === '1w'
        ? 'Minimum 1 Week (Last 7 Days)'
        : quickRange === '1m'
          ? '1 Month (Last 31 Days)'
          : quickRange === '1y'
            ? '1 Year (12 Months)'
            : '2 Years (24 Months)';

  // Active Workload Analytics (filtered by same period + agent scope)
  const filteredActiveWorks = useMemo(
    () =>
      works.filter(
        (w) => matchesAgentScope(w.assignedAgentId) && matchesSelectedPeriod(w.workDate, w.createdAt)
      ),
    [works, exportScope, selectedAgents, periodMode, quickRange, selectedMonths]
  );

  const statusDistribution = useMemo(() => {
    const map = new Map<string, number>();
    for (const w of filteredActiveWorks) {
      map.set(w.status, (map.get(w.status) || 0) + 1);
    }
    return Array.from(map.entries()).map(([status, count], idx) => ({
      status,
      count,
      color: CHART_COLORS[idx % CHART_COLORS.length],
    }));
  }, [filteredActiveWorks]);

  const agentRanking = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    for (const w of filteredActiveWorks) {
      const entry = map.get(w.assignedAgentId) || {
        id: w.assignedAgentId,
        name: w.assignedAgentName,
        count: 0,
      };
      entry.count += 1;
      map.set(w.assignedAgentId, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [filteredActiveWorks]);

  const pieSlices = useMemo(() => {
    const total = statusDistribution.reduce((sum, s) => sum + s.count, 0);
    if (total === 0) return [];
    let cumulative = 0;
    return statusDistribution.map((item) => {
      const startAngle = (cumulative / total) * 2 * Math.PI;
      cumulative += item.count;
      const endAngle = (cumulative / total) * 2 * Math.PI;
      const x1 = 100 + 80 * Math.cos(startAngle - Math.PI / 2);
      const y1 = 100 + 80 * Math.sin(startAngle - Math.PI / 2);
      const x2 = 100 + 80 * Math.cos(endAngle - Math.PI / 2);
      const y2 = 100 + 80 * Math.sin(endAngle - Math.PI / 2);
      const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
      const d =
        total === item.count
          ? 'M 100 20 A 80 80 0 1 1 99.99 20 Z'
          : `M 100 100 L ${x1} ${y1} A 80 80 0 ${largeArc} 1 ${x2} ${y2} Z`;
      return {
        ...item,
        pct: Math.round((item.count / total) * 100),
        d,
      };
    });
  }, [statusDistribution]);

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const agentParam =
        exportScope === 'all' || selectedAgents.length === 0 ? 'all' : selectedAgents.join(',');
      await downloadExcelReport(
        periodMode === 'months' ? 'months' : quickRange,
        agentParam,
        periodMode === 'months' ? selectedMonths : undefined
      );
    } finally {
      setExporting(false);
    }
  };

  const handlePrintAllTogether = () => {
    window.print();
  };

  const handleDownloadPrintableHtml = () => {
    const rowsHtml = unifiedRows
      .map((r, i) => {
        const cls = r.outcome === 'Completed' ? 'reason-completed' : 'reason-rejected';
        return `
      <tr>
        <td>${i + 1}</td>
        <td class="${cls}">${escapeHtml(r.outcome)}</td>
        <td>${escapeHtml(r.personName)}<br><small>${escapeHtml(r.personId)} · ${escapeHtml(r.workId)}</small></td>
        <td>${escapeHtml(r.agentName)} (${escapeHtml(r.agentId)})</td>
        <td>${escapeHtml(r.workDate)}</td>
        <td>EID: ${escapeHtml(r.eidNumber || '—')}<br>SID: ${escapeHtml(r.sidNumber || '—')}</td>
        <td class="${cls}">${escapeHtml(r.note)}</td>
      </tr>`;
      })
      .join('');

    const htmlDoc = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Completed &amp; Rejected Work Register</title>
  <style>
    body { font-family: Arial, sans-serif; color: #0f172a; margin: 24px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    p { font-size: 12px; color: #475569; margin: 0 0 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; }
    .reason-completed { color: #15803d; font-weight: 700; }
    .reason-rejected { color: #dc2626; font-weight: 700; }
    @media print { body { margin: 10mm; -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
  </style>
</head>
<body onload="window.print()">
  <h1>Dharmendra Working Portal — Completed &amp; Rejected Work List</h1>
  <p>Period: ${escapeHtml(periodSummaryLabel)} · Total: ${unifiedRows.length} (Completed: ${completedCount}, Rejected: ${rejectedCount})</p>
  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>Status</th>
        <th>Person</th>
        <th>Agent</th>
        <th>Date</th>
        <th>EID / SID</th>
        <th>Reason / Note</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="7">No Completed or Rejected records in this period.</td></tr>'}
    </tbody>
  </table>
</body>
</html>`;

    const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `completed_rejected_print_${new Date().toISOString().slice(0, 10)}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Screen Header + Direct Print All + Export */}
      <div className="no-print print:hidden flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight">
            Completed &amp; Rejected List · Reports &amp; Batch Print
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            View both Completed (green) and Rejected (red reason, TR = Technical Reason) works
            together, filter by 1–12 Months, 1–2 Years, or Minimum 1 Week, and print all together
            directly.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handlePrintAllTogether}
            className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:opacity-95 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            Print All Together ({unifiedRows.length})
          </button>
          <button
            type="button"
            onClick={handleDownloadPrintableHtml}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <FileDown className="w-3.5 h-3.5" />
            Download Print Sheet
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={handleExportExcel}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting ? 'Exporting...' : 'Excel (.xlsx)'}
          </button>
        </div>
      </div>

      {/* Period Selector (Minimum 1 Week / 1 Month / 1-12 Selected Months / 1-2 Years) + Outcome + Agents */}
      <div className="no-print print:hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setPeriodMode('quick');
                setMonthRuleWarning('');
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                periodMode === 'quick'
                  ? 'bg-white dark:bg-slate-900 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Quick Range (Min 1 Week / 1–2 Years)
            </button>
            <button
              type="button"
              onClick={() => {
                setPeriodMode('months');
                setMonthRuleWarning('');
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap inline-flex items-center gap-1.5 ${
                periodMode === 'months'
                  ? 'bg-white dark:bg-slate-900 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              Select By Month ({selectedMonths.length}/12 Selected)
            </button>
          </div>

          {/* Outcome Toggle: Both Completed & Rejected | Completed | Rejected */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['both', 'Completed', 'Rejected'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setOutcomeFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  outcomeFilter === st
                    ? 'bg-white dark:bg-slate-900 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {st === 'both' ? 'Both Completed & Rejected' : `${st} Only`}
              </button>
            ))}
          </div>
        </div>

        {periodMode === 'quick' ? (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {(
              [
                { id: '1w', label: '1 Week (Minimum)' },
                { id: '1m', label: '1 Month' },
                { id: '1y', label: '1 Year (12 Months)' },
                { id: '2y', label: '2 Years (24 Months)' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setQuickRange(opt.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                  quickRange === opt.id
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600'
                    : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        ) : (
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-500">
                Select between <strong>1 and 12 months</strong> across the last 2 years (
                <span className="font-mono tabular-nums">{selectedMonths.length}/12</span> selected):
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => applyMonthPreset(1)}
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  1 Month (Min)
                </button>
                <button
                  type="button"
                  onClick={() => applyMonthPreset(3)}
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  3 Months
                </button>
                <button
                  type="button"
                  onClick={() => applyMonthPreset(6)}
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  6 Months
                </button>
                <button
                  type="button"
                  onClick={() => applyMonthPreset(12)}
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  12 Months (Max)
                </button>
              </div>
            </div>

            {monthRuleWarning && (
              <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{monthRuleWarning}</span>
              </div>
            )}

            <div className="grid grid-cols-3 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-12 gap-1.5">
              {monthOptions.map((m) => {
                const active = selectedMonths.includes(m.key);
                return (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => toggleMonth(m.key)}
                    className={`px-2 py-1.5 text-[11px] font-mono rounded-lg border text-center transition-colors ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600 font-semibold'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Agent Scope Filter */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 mr-1">Agent Filter:</span>
            {(['all', 'single', 'multiple'] as const).map((scope) => (
              <button
                key={scope}
                type="button"
                onClick={() => {
                  setExportScope(scope);
                  setSelectedAgents([]);
                }}
                className={`px-3 py-1 text-xs font-medium rounded-lg border ${
                  exportScope === scope
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
              >
                {scope === 'all'
                  ? 'All Agents'
                  : scope === 'single'
                    ? 'Single Agent'
                    : 'Multiple Agents'}
              </button>
            ))}
          </div>

          {exportScope !== 'all' && (
            <div className="flex flex-wrap gap-2 pt-1">
              {agents
                .filter((a) => a.role === 'agent')
                .map((a) => {
                  const selected = selectedAgents.includes(a.id);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        if (exportScope === 'single') setSelectedAgents([a.id]);
                        else
                          setSelectedAgents((prev) =>
                            prev.includes(a.id) ? prev.filter((id) => id !== a.id) : [...prev, a.id]
                          );
                      }}
                      className={`px-3 py-1 text-xs rounded-lg border ${
                        selected
                          ? 'bg-blue-50 dark:bg-blue-950 border-blue-500 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {a.name} ({a.id})
                    </button>
                  );
                })}
            </div>
          )}
        </div>
      </div>

      {/* PRINTABLE COMBINED COMPLETED & REJECTED REGISTER */}
      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold">
              Completed &amp; Rejected Combined Register
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 font-mono">
              Period: {periodSummaryLabel}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Completed: <strong className="font-mono">{completedCount}</strong>
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-red-600 dark:text-red-400">
              <XCircle className="w-3.5 h-3.5" />
              Rejected: <strong className="font-mono">{rejectedCount}</strong>
            </span>
            <span className="text-slate-500 font-mono">Total: {unifiedRows.length}</span>
          </div>
        </div>

        {unifiedRows.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No Completed or Rejected works found in the selected period ({periodSummaryLabel}).
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="py-2.5 px-4 font-medium">#</th>
                  <th className="py-2.5 px-4 font-medium">Outcome</th>
                  <th className="py-2.5 px-4 font-medium">Person &amp; Work ID</th>
                  <th className="py-2.5 px-4 font-medium">Agent</th>
                  <th className="py-2.5 px-4 font-medium">Work Date</th>
                  <th className="py-2.5 px-4 font-medium">EID / SID &amp; Slip</th>
                  <th className="py-2.5 px-4 font-medium">Reason / Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {unifiedRows.map((row, idx) => (
                  <tr key={`${row.outcome}-${row.id}`} className="print-break-avoid">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      {row.outcome === 'Completed' ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Completed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-semibold text-red-600 dark:text-red-400">
                          <XCircle className="w-3.5 h-3.5" />
                          Rejected
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {row.personName}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {row.personId} · {row.workId}
                      </div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div>{row.agentName}</div>
                      <div className="font-mono text-[11px] text-slate-500">{row.agentId}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">
                      {row.workDate}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">
                      <div>EID: {row.eidNumber || '—'}</div>
                      <div className="text-slate-500">SID: {row.sidNumber || '—'}</div>
                      {row.slipDate && (
                        <div className="text-[11px] text-slate-500">
                          {row.slipDate} {row.slipTime || ''}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 max-w-xs">
                      <div
                        className={
                          row.outcome === 'Rejected'
                            ? 'font-semibold text-red-600 dark:text-red-400'
                            : 'font-semibold text-emerald-700 dark:text-emerald-400'
                        }
                      >
                        {row.note}
                      </div>
                      {row.workDetails && (
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {row.workDetails}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Active Analytics Charts (Hidden during batch print) */}
      <div className="no-print print:hidden grid lg:grid-cols-2 gap-6">
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-4">
          <h3 className="text-base font-semibold">Active Status Distribution</h3>
          {pieSlices.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              No active works in this timeframe.
            </p>
          ) : (
            <div className="flex flex-col sm:flex-row items-center gap-6">
              <motion.svg
                key={periodSummaryLabel}
                initial={{ opacity: 0, scale: 0.92, rotate: -12 }}
                animate={{ opacity: 1, scale: 1, rotate: 0 }}
                transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                viewBox="0 0 200 200"
                className="w-44 h-44 shrink-0"
              >
                {pieSlices.map((s) => (
                  <path key={s.status} d={s.d} fill={s.color} stroke="#ffffff" strokeWidth="1.5" />
                ))}
              </motion.svg>
              <div className="flex-1 w-full space-y-2 text-xs">
                {pieSlices.map((s) => (
                  <div key={s.status} className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-3 h-3 rounded-sm shrink-0"
                        style={{ backgroundColor: s.color }}
                      />
                      <span>{s.status}</span>
                    </div>
                    <span className="font-mono tabular-nums font-medium">
                      {s.count} ({s.pct}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-4">
          <h3 className="text-base font-semibold">Agent Workload Ranking (Highest to Lowest)</h3>
          {agentRanking.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              No agent workload records found in this period.
            </p>
          ) : (
            <div className="space-y-3">
              {agentRanking.map((item, idx) => {
                const max = agentRanking[0]?.count || 1;
                const scaleRatio = Math.max(0.08, item.count / max);
                return (
                  <div key={item.id} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span>
                        <span className="font-mono text-slate-400 mr-2">#{idx + 1}</span>
                        {item.name} (<span className="font-mono">{item.id}</span>)
                      </span>
                      <span className="font-mono tabular-nums font-semibold">
                        {item.count} active
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <motion.div
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: scaleRatio }}
                        transition={{
                          duration: 0.35,
                          delay: idx * 0.04,
                          ease: [0.16, 1, 0.3, 1],
                        }}
                        style={{ transformOrigin: 'left center' }}
                        className="h-full w-full bg-slate-900 dark:bg-blue-500 rounded-full"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
