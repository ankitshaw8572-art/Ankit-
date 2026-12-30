import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  CheckSquare,
  Clock,
  Copy,
  Database,
  Download,
  Eye,
  FileCheck2,
  Image as ImageIcon,
  Lock,
  ScanText,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import type {
  CompletedArchiveEntry,
  DetectedSlipCandidate,
  PublicUser,
  SlipStorageStats,
  SlipWindowStatus,
  WorkRecord,
} from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';

interface EveningSlipHubViewProps {
  currentUser: PublicUser;
  works: WorkRecord[];
  completedArchive?: CompletedArchiveEntry[];
  onRefresh: () => Promise<void>;
}

interface MatchedSlipDraft extends DetectedSlipCandidate {
  originalDataUrl: string;
  croppedDataUrl: string;
  useCropped: boolean;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function formatStorageBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * Crops (optional OCR bounding box) and saves the acknowledgement slip with
 * smooth rounded corners + lightweight JPEG compression (~45-75 KB per slip)
 * so 1,000+ slips save cleanly well within the 1,024 GB storage quota.
 */
async function roundAndCropSlipImage(
  dataUrl: string,
  box?: { ymin: number; xmin: number; ymax: number; xmax: number }
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || img.width || 1;
      const h = img.naturalHeight || img.height || 1;

      let sx = 0;
      let sy = 0;
      let sw = w;
      let sh = h;
      if (box) {
        const padX = 15;
        const padY = 15;
        const xmin = Math.max(0, box.xmin - padX);
        const ymin = Math.max(0, box.ymin - padY);
        const xmax = Math.min(1000, box.xmax + padX);
        const ymax = Math.min(1000, box.ymax + padY);
        sx = Math.round((xmin / 1000) * w);
        sy = Math.round((ymin / 1000) * h);
        sw = Math.max(20, Math.round(((xmax - xmin) / 1000) * w));
        sh = Math.max(20, Math.round(((ymax - ymin) / 1000) * h));
      }

      const maxOut = 920;
      const scale = Math.min(1, maxOut / Math.max(sw, sh));
      const outW = Math.max(40, Math.round(sw * scale));
      const outH = Math.max(40, Math.round(sh * scale));

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }

      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, outW, outH);

      const radius = Math.max(18, Math.round(Math.min(outW, outH) * 0.06));
      ctx.save();
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(4, 4, outW - 8, outH - 8, radius);
      } else {
        ctx.rect(4, 4, outW - 8, outH - 8);
      }
      ctx.clip();
      ctx.drawImage(img, sx, sy, sw, sh, 4, 4, outW - 8, outH - 8);
      ctx.restore();

      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(4, 4, outW - 8, outH - 8, radius);
      } else {
        ctx.rect(4, 4, outW - 8, outH - 8);
      }
      ctx.stroke();

      resolve(canvas.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export const EveningSlipHubView: React.FC<EveningSlipHubViewProps> = ({
  currentUser,
  works,
  completedArchive = [],
  onRefresh,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const canMatchDelete = isAdmin;
  const [windowStatus, setWindowStatus] = useState<SlipWindowStatus | null>(null);
  const [storageStats, setStorageStats] = useState<SlipStorageStats | null>(null);
  const [togglingWindow, setTogglingWindow] = useState(false);
  const [subTab, setSubTab] = useState<'queue' | 'uploaded'>(isAdmin ? 'queue' : 'uploaded');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  // OCR Multi-Slip Upload State (supports up to 1,000 slips in chunked batches)
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrProgress, setOcrProgress] = useState('');
  const [batchSaving, setBatchSaving] = useState(false);
  const [batchProgress, setBatchProgress] = useState('');
  const [matchedDrafts, setMatchedDrafts] = useState<MatchedSlipDraft[]>([]);
  const [matchingBusyId, setMatchingBusyId] = useState<string | null>(null);
  const [bulkDeleteBusy, setBulkDeleteBusy] = useState(false);

  // Single-Work Manual Slip Upload Modal
  const [editingWork, setEditingWork] = useState<WorkRecord | null>(null);
  const [eidInput, setEidInput] = useState('');
  const [sidInput, setSidInput] = useState('');
  const [slipDateInput, setSlipDateInput] = useState('');
  const [slipTimeInput, setSlipTimeInput] = useState('');
  const [slipPhotoInput, setSlipPhotoInput] = useState('');
  const [singleSaving, setSingleSaving] = useState(false);

  // Lightbox Zoom
  const [previewSlip, setPreviewSlip] = useState<{
    url: string;
    title: string;
    subtitle?: string;
  } | null>(null);

  const loadWindowStatus = useCallback(async () => {
    try {
      const [status, stats] = await Promise.all([
        apiFetch<SlipWindowStatus>('/api/works/slip-window/status'),
        apiFetch<SlipStorageStats>('/api/works/slips/storage-stats'),
      ]);
      setWindowStatus(status);
      setStorageStats(stats);
    } catch {
      // Ignore transient status fetch issues
    }
  }, []);

  useEffect(() => {
    loadWindowStatus();
    const timer = setInterval(loadWindowStatus, 30000);
    return () => clearInterval(timer);
  }, [loadWindowStatus]);

  const copyValue = (key: string, val: string) => {
    if (!val) return;
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((c) => (c === key ? '' : c)), 1600);
  };

  const toggleManualWindow = async () => {
    if (!isAdmin) return;
    setTogglingWindow(true);
    setError('');
    try {
      const next = await apiFetch<SlipWindowStatus>('/api/works/slip-window/toggle', {
        method: 'POST',
        body: JSON.stringify({
          manualOverrideOpen: !windowStatus?.manualOverrideOpen,
        }),
      });
      setWindowStatus(next);
      setNotice(
        next.manualOverrideOpen
          ? '5:00 PM EID/SID Slip Upload Window is now manually OPEN.'
          : 'Returned to automatic 5:00 PM IST schedule.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to toggle 5:00 PM slip window.');
    } finally {
      setTogglingWindow(false);
    }
  };

  const toggleSelectWorkFor5Pm = async (work: WorkRecord, moveToProcessing = false) => {
    if (!isAdmin) return;
    setError('');
    try {
      await apiFetch(`/api/works/${work.id}/select-for-work`, {
        method: 'POST',
        body: JSON.stringify({
          selected: !work.adminSelectedForWork,
          moveToProcessing,
        }),
      });
      setNotice(
        !work.adminSelectedForWork
          ? `Selected ${work.personName} (${work.id}) for Admin processing & 5:00 PM slip upload.`
          : `Unselected ${work.personName} (${work.id}).`
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update work selection.');
    }
  };

  const handleMultiSlipFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError('');
    setNotice('');
    setOcrBusy(true);
    setOcrProgress('');
    try {
      const files = Array.from(fileList).slice(0, 1000);
      const chunkSize = 5;
      const totalChunks = Math.ceil(files.length / chunkSize);
      const allDrafts: MatchedSlipDraft[] = [];

      for (let cIdx = 0; cIdx < totalChunks; cIdx++) {
        setOcrProgress(`Scanning & rounding batch ${cIdx + 1} / ${totalChunks}...`);
        const chunkFiles = files.slice(cIdx * chunkSize, (cIdx + 1) * chunkSize);
        const dataUrls = await Promise.all(chunkFiles.map((f) => readFileAsDataUrl(f)));
        const res = await apiFetch<{ candidates: DetectedSlipCandidate[] }>(
          '/api/works/slips/ocr-analyze',
          {
            method: 'POST',
            body: JSON.stringify({ images: dataUrls }),
          }
        );

        for (const c of res.candidates) {
          const originalDataUrl = await roundAndCropSlipImage(
            dataUrls[c.sourceImageIndex] || dataUrls[0]
          );
          const croppedDataUrl = await roundAndCropSlipImage(
            dataUrls[c.sourceImageIndex] || dataUrls[0],
            c.cropBox
          );
          allDrafts.push({
            ...c,
            tempId: `${c.tempId}-${cIdx}`,
            originalDataUrl,
            croppedDataUrl,
            useCropped: true,
          });
        }
      }

      setMatchedDrafts((prev) => [...prev, ...allDrafts]);
      const autoMatchedCount = allDrafts.filter((d) => Boolean(d.matchedWorkId)).length;
      setNotice(
        `Scanned ${files.length} image(s), detected & rounded ${allDrafts.length} slip(s), and auto-matched ${autoMatchedCount} record(s) by name.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Multi-slip OCR scanning failed.');
    } finally {
      setOcrBusy(false);
      setOcrProgress('');
    }
  };

  const handleBatchAssignSlips = async () => {
    const readyItems = matchedDrafts.filter((d) => Boolean(d.matchedWorkId));
    if (readyItems.length === 0) {
      setError('Assign a Person / Work Record to at least one scanned slip before uploading.');
      return;
    }
    setBatchSaving(true);
    setBatchProgress('');
    setError('');
    setNotice('');
    try {
      const chunkSize = 25;
      const totalChunks = Math.ceil(readyItems.length / chunkSize);
      let totalUpdated = 0;

      for (let i = 0; i < totalChunks; i++) {
        setBatchProgress(`Saving rounded slips batch ${i + 1} / ${totalChunks}...`);
        const chunk = readyItems.slice(i * chunkSize, (i + 1) * chunkSize);
        const res = await apiFetch<{
          updatedCount: number;
          skipped: Array<{ workId: string; reason: string }>;
          storageStats?: SlipStorageStats;
        }>('/api/works/slips/batch-assign', {
          method: 'POST',
          body: JSON.stringify({
            items: chunk.map((d) => ({
              workId: d.matchedWorkId,
              eidNumber: d.eidNumber,
              sidNumber: d.sidNumber,
              slipDate: d.slipDate,
              slipTime: d.slipTime,
              croppedPhotoDataUrl: d.useCropped ? d.croppedDataUrl : d.originalDataUrl,
            })),
          }),
        });
        totalUpdated += res.updatedCount;
        if (res.storageStats) setStorageStats(res.storageStats);
      }

      setMatchedDrafts((prev) => prev.filter((d) => !d.matchedWorkId));
      setNotice(
        `Saved & rounded ${totalUpdated} slip(s) with EID/SID. Agents & Processor can view, match, and clear slips cleanly.`
      );
      setSubTab('uploaded');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Batch slip upload failed.');
    } finally {
      setBatchSaving(false);
      setBatchProgress('');
    }
  };

  const handleMatchAndDeleteSlip = async (work: WorkRecord) => {
    if (!canMatchDelete) return;
    setMatchingBusyId(work.id);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ work: WorkRecord; storageStats: SlipStorageStats }>(
        `/api/works/${work.id}/slip/match-and-delete`,
        { method: 'POST' }
      );
      if (res.storageStats) setStorageStats(res.storageStats);
      setNotice(
        `Slip matched & photo deleted for ${work.personName} (${work.id}). EID/SID numbers remain preserved.`
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to match and delete slip.');
    } finally {
      setMatchingBusyId(null);
    }
  };

  const handleBulkMatchDeleteSlips = async () => {
    if (!canMatchDelete) return;
    const targetIds = works.filter((w) => Boolean(w.slipPhotoUrl)).map((w) => w.id);
    if (targetIds.length === 0) return;
    setBulkDeleteBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ deletedCount: number; storageStats: SlipStorageStats }>(
        '/api/works/slips/match-delete-bulk',
        {
          method: 'POST',
          body: JSON.stringify({ workIds: targetIds }),
        }
      );
      if (res.storageStats) setStorageStats(res.storageStats);
      setNotice(
        `Matched & deleted ${res.deletedCount} slip photo file(s) to reclaim storage while preserving all EID/SID details.`
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk slip delete failed.');
    } finally {
      setBulkDeleteBusy(false);
    }
  };

  const openSingleSlipEditor = (work: WorkRecord) => {
    setEditingWork(work);
    setEidInput(work.eidNumber || '');
    setSidInput(work.sidNumber || '');
    setSlipDateInput(work.slipDate || windowStatus?.istDate || '');
    setSlipTimeInput(work.slipTime || (windowStatus?.istTime ? windowStatus.istTime.slice(0, 5) : '17:00'));
    setSlipPhotoInput('');
  };

  const handleSingleSlipSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWork) return;
    setSingleSaving(true);
    setError('');
    try {
      await apiFetch(`/api/works/${editingWork.id}/slip`, {
        method: 'POST',
        body: JSON.stringify({
          eidNumber: eidInput,
          sidNumber: sidInput,
          slipDate: slipDateInput,
          slipTime: slipTimeInput,
          ...(slipPhotoInput ? { slipPhotoDataUrl: slipPhotoInput } : {}),
        }),
      });
      setNotice(
        `Saved EID/SID & slip photo for ${editingWork.personName} (${editingWork.id}). Assigned agent can view it now.`
      );
      setEditingWork(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save slip details.');
    } finally {
      setSingleSaving(false);
    }
  };

  const isWindowOpen = Boolean(windowStatus?.isOpen);
  const selectedOrActiveWorks = [...works].sort((a, b) => {
    const aScore = (a.adminSelectedForWork ? 2 : 0) + (a.status === 'Processing' ? 1 : 0);
    const bScore = (b.adminSelectedForWork ? 2 : 0) + (b.status === 'Processing' ? 1 : 0);
    if (aScore !== bScore) return bScore - aScore;
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  const worksWithSlips = works.filter(
    (w) => Boolean(w.eidNumber || w.sidNumber || w.slipPhotoUrl)
  );
  const archivedWithSlips = completedArchive.filter(
    (c) => Boolean(c.eidNumber || c.sidNumber || c.slipPhotoUrl)
  );
  const selectedPendingCount = works.filter(
    (w) => (w.adminSelectedForWork || w.status === 'Processing') && !w.slipPhotoUrl && !w.eidNumber && !w.sidNumber
  ).length;

  return (
    <div className="space-y-6">
      {/* Header & 5:00 PM IST Window Control */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight">
            5:00 PM Evening EID / SID Slips &amp; Auto-OCR
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isAdmin
              ? 'Select agent-submitted works, open the 5:00 PM IST acknowledgement window, and auto-crop + auto-match multiple slips by name via OCR.'
              : 'View work selected by Admin along with uploaded EID / SID numbers, slip date & time, and acknowledgement slip photos.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`px-3 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 tabular-nums ${
              isWindowOpen
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
                : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-200'
            }`}
          >
            {isWindowOpen ? (
              <Unlock className="w-3.5 h-3.5" />
            ) : (
              <Lock className="w-3.5 h-3.5" />
            )}
            <span>
              {isWindowOpen
                ? `5:00 PM Window OPEN · IST ${windowStatus?.istTime || ''}`
                : `Opens at 5:00 PM IST · Now ${windowStatus?.istTime || ''}`}
            </span>
          </div>

          {isAdmin && (
            <button
              type="button"
              disabled={togglingWindow}
              onClick={toggleManualWindow}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {togglingWindow
                ? 'Updating...'
                : windowStatus?.manualOverrideOpen
                  ? 'Use Auto 5:00 PM Schedule'
                  : 'Open 5:00 PM Window Now'}
            </button>
          )}
        </div>
      </div>

      {/* Summary & 1,000+ Slip / 1,024 GB Storage Capacity Strip */}
      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl px-5 py-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-6 tabular-nums">
            <div>
              <span className="text-slate-500">Selected / Pending Slip:</span>{' '}
              <strong className="font-mono text-slate-900 dark:text-white">
                {selectedPendingCount}
              </strong>
            </div>
            <div>
              <span className="text-slate-500">Active Slips:</span>{' '}
              <strong className="font-mono text-slate-900 dark:text-white">
                {worksWithSlips.length}
              </strong>
            </div>
            <div>
              <span className="text-slate-500">Matched &amp; Deleted:</span>{' '}
              <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                {storageStats?.matchedDeletedCount ?? 0}
              </strong>
            </div>
            <div className="inline-flex items-center gap-1.5 font-mono text-slate-600 dark:text-slate-300">
              <Database className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>
                {formatStorageBytes(storageStats?.totalSlipBytes ?? 0)} / 1,024 GB · Batch Ready: 1,000+ Slips
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setSubTab('queue')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                subTab === 'queue'
                  ? 'bg-white dark:bg-slate-900 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {isAdmin ? 'Admin Selection & Upload Queue' : 'Selected & Pending Work'}
            </button>
            <button
              type="button"
              onClick={() => setSubTab('uploaded')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                subTab === 'uploaded'
                  ? 'bg-white dark:bg-slate-900 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Uploaded EID/SID &amp; Slip Photos ({worksWithSlips.length + archivedWithSlips.length})
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* ADMIN MULTI-SLIP AUTO-CROP + ROUNDED SAVE + OCR AUTO-MATCH UPLOADER */}
      {isAdmin && (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <ScanText className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Smart Multi-Slip OCR Auto-Crop &amp; Rounded Save (Up to 1,000 Slips / 1,024 GB)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Upload multiple slip photos at once (up to 1,000 slips in automatic batches). Each
                slip is cropped with rounded corners, compressed cleanly, matched by name, and saved.
              </p>
            </div>

            <label className="cursor-pointer px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 text-white hover:opacity-95 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
              <Upload className="w-3.5 h-3.5" />
              {ocrBusy ? ocrProgress || 'Scanning & Rounding...' : 'Select Slip Images (Up to 1,000)'}
              <input
                type="file"
                accept="image/*"
                multiple
                disabled={ocrBusy}
                onChange={(e) => {
                  handleMultiSlipFilesSelected(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>
          </div>

          {!isWindowOpen && (
            <div className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <span>
                You can scan &amp; preview OCR matches right now, and click{' '}
                <strong>Open 5:00 PM Window Now</strong> above when ready to publish slips to agents.
              </span>
            </div>
          )}

          {matchedDrafts.length > 0 && (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                  Detected &amp; Auto-Cropped Slips ({matchedDrafts.length})
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMatchedDrafts([])}
                    className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Clear Queue
                  </button>
                  <button
                    type="button"
                    disabled={batchSaving || !isWindowOpen}
                    onClick={handleBatchAssignSlips}
                    className="px-4 py-1.5 text-xs font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {batchSaving
                      ? batchProgress || 'Uploading Slips...'
                      : `Upload & Assign All Matched (${matchedDrafts.filter((d) => d.matchedWorkId).length})`}
                  </button>
                </div>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {matchedDrafts.map((draft, idx) => {
                  const previewUrl = draft.useCropped ? draft.croppedDataUrl : draft.originalDataUrl;
                  return (
                    <div
                      key={draft.tempId}
                      className="p-4 bg-slate-50/50 dark:bg-slate-950/40 grid lg:grid-cols-12 gap-4 items-start"
                    >
                      {/* Cropped Photo Preview */}
                      <div className="lg:col-span-3 space-y-2">
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewSlip({
                              url: previewUrl,
                              title: draft.detectedName || `Slip #${idx + 1}`,
                              subtitle: `OCR EID: ${draft.eidNumber || '—'} · SID: ${draft.sidNumber || '—'}`,
                            })
                          }
                          className="block w-full border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden bg-white dark:bg-slate-900 hover:border-blue-500"
                        >
                          <img
                            src={previewUrl}
                            alt={draft.detectedName || 'Auto-cropped rounded slip'}
                            referrerPolicy="no-referrer"
                            className="w-full h-36 object-contain rounded-2xl bg-slate-100 dark:bg-slate-900"
                          />
                        </button>
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() =>
                              setMatchedDrafts((prev) =>
                                prev.map((item) =>
                                  item.tempId === draft.tempId
                                    ? { ...item, useCropped: !item.useCropped }
                                    : item
                                )
                              )
                            }
                            className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                          >
                            {draft.useCropped ? 'Showing Auto-Crop (Switch Full)' : 'Showing Full (Use Crop)'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setMatchedDrafts((prev) =>
                                prev.filter((item) => item.tempId !== draft.tempId)
                              )
                            }
                            className="text-red-600 hover:underline inline-flex items-center gap-0.5"
                          >
                            <Trash2 className="w-3 h-3" />
                            Remove
                          </button>
                        </div>
                      </div>

                      {/* Auto-Match Target + Extracted EID/SID/Date/Time */}
                      <div className="lg:col-span-9 space-y-3">
                        <div className="grid sm:grid-cols-2 gap-3">
                          <div>
                            <div className="text-[11px] text-slate-500">
                              OCR Read Person Name
                            </div>
                            <div className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                              {draft.detectedName || 'Name not legible on slip'}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {draft.matchReason} · Confidence:{' '}
                              <span className="font-mono font-semibold tabular-nums">
                                {draft.matchConfidence}%
                              </span>
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">
                              Matched Person &amp; Work Record
                            </label>
                            <select
                              value={draft.matchedWorkId}
                              onChange={(e) => {
                                const val = e.target.value;
                                setMatchedDrafts((prev) =>
                                  prev.map((item) =>
                                    item.tempId === draft.tempId
                                      ? { ...item, matchedWorkId: val }
                                      : item
                                  )
                                );
                              }}
                              className={`w-full px-3 py-2 text-xs rounded-lg border bg-white dark:bg-slate-900 ${
                                draft.matchedWorkId
                                  ? 'border-emerald-400 dark:border-emerald-700'
                                  : 'border-amber-400 dark:border-amber-700'
                              }`}
                            >
                              <option value="">— Select Person / Work Record —</option>
                              {selectedOrActiveWorks.map((w) => (
                                <option key={w.id} value={w.id}>
                                  {w.personName} ({w.id}) · Agent: {w.assignedAgentName} [{w.status}]
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="grid sm:grid-cols-4 gap-2.5">
                          <label className="block">
                            <span className="text-[11px] text-slate-500">EID Number</span>
                            <input
                              type="text"
                              value={draft.eidNumber}
                              onChange={(e) =>
                                setMatchedDrafts((prev) =>
                                  prev.map((item) =>
                                    item.tempId === draft.tempId
                                      ? { ...item, eidNumber: e.target.value }
                                      : item
                                  )
                                )
                              }
                              placeholder="EID Number"
                              className="w-full mt-0.5 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] text-slate-500">SID Number</span>
                            <input
                              type="text"
                              value={draft.sidNumber}
                              onChange={(e) =>
                                setMatchedDrafts((prev) =>
                                  prev.map((item) =>
                                    item.tempId === draft.tempId
                                      ? { ...item, sidNumber: e.target.value }
                                      : item
                                  )
                                )
                              }
                              placeholder="SID Number"
                              className="w-full mt-0.5 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] text-slate-500">Slip Date</span>
                            <input
                              type="date"
                              value={draft.slipDate}
                              onChange={(e) =>
                                setMatchedDrafts((prev) =>
                                  prev.map((item) =>
                                    item.tempId === draft.tempId
                                      ? { ...item, slipDate: e.target.value }
                                      : item
                                  )
                                )
                              }
                              className="w-full mt-0.5 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] text-slate-500">Slip Time</span>
                            <input
                              type="time"
                              value={draft.slipTime}
                              onChange={(e) =>
                                setMatchedDrafts((prev) =>
                                  prev.map((item) =>
                                    item.tempId === draft.tempId
                                      ? { ...item, slipTime: e.target.value }
                                      : item
                                  )
                                )
                              }
                              className="w-full mt-0.5 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                            />
                          </label>
                        </div>

                        {draft.rawSnippet && (
                          <div className="text-[11px] text-slate-500 truncate">
                            OCR Read: {draft.rawSnippet}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 1: SELECTION & PENDING 5:00 PM SLIP QUEUE */}
      {subTab === 'queue' && (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
          {selectedOrActiveWorks.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No active work records found. Agents can submit person details and photos in the Work
              Queue first.
            </div>
          ) : (
            selectedOrActiveWorks.map((work) => {
              const hasSlip = Boolean(work.eidNumber || work.sidNumber || work.slipPhotoUrl);
              return (
                <div key={work.id} className="p-5 flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                      <span>{work.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>Person ID: {work.personId}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Agent: {work.assignedAgentName} ({work.assignedAgentId})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{work.status}</span>
                    </div>
                    <h4 className="text-base font-semibold text-slate-900 dark:text-white">
                      {work.personName}
                    </h4>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{work.workDetails}</p>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 pt-1">
                      <span className="inline-flex items-center gap-1 font-mono">
                        <CalendarClock className="w-3.5 h-3.5" />
                        Work Date: {work.workDate} · {work.expectedArrivalTime}
                      </span>
                      {work.adminSelectedForWork && (
                        <span className="font-semibold text-blue-700 dark:text-blue-400">
                          Selected by Admin for Work
                        </span>
                      )}
                      {hasSlip && (
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                          Slip Uploaded ({work.slipDate} {work.slipTime})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {isAdmin ? (
                      <>
                        <button
                          type="button"
                          onClick={() => toggleSelectWorkFor5Pm(work, !work.adminSelectedForWork)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 ${
                            work.adminSelectedForWork
                              ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-400 dark:border-blue-700 text-blue-700 dark:text-blue-300'
                              : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          {work.adminSelectedForWork ? (
                            <CheckSquare className="w-3.5 h-3.5" />
                          ) : (
                            <Square className="w-3.5 h-3.5" />
                          )}
                          {work.adminSelectedForWork ? 'Selected for Work' : 'Select for Work'}
                        </button>
                        <button
                          type="button"
                          disabled={!isWindowOpen}
                          onClick={() => openSingleSlipEditor(work)}
                          className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 text-white hover:opacity-95 disabled:opacity-45 inline-flex items-center gap-1.5"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          {hasSlip ? 'Update EID/SID Slip' : 'Enter EID/SID & Slip'}
                        </button>
                      </>
                    ) : (
                      <div className="text-xs text-slate-500">
                        {hasSlip ? (
                          <button
                            type="button"
                            onClick={() => setSubTab('uploaded')}
                            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-600 text-white inline-flex items-center gap-1.5"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            View Slip &amp; EID/SID
                          </button>
                        ) : work.adminSelectedForWork ? (
                          <span className="text-blue-700 dark:text-blue-400 font-medium inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            Selected — Waiting for 5:00 PM Slip
                          </span>
                        ) : (
                          <span>Awaiting Admin selection</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: UPLOADED EID / SID & SLIP PHOTOS (VISIBLE TO AGENTS & PROCESSOR MATCH & DELETE) */}
      {subTab === 'uploaded' && (
        <div className="space-y-4">
          {canMatchDelete && works.some((w) => Boolean(w.slipPhotoUrl)) && (
            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  <strong>Processor Match &amp; Clean:</strong> Match uploaded slips against the
                  person&apos;s EID/SID and delete slip photos to keep storage free for 1,000+ new
                  slips.
                </span>
              </div>
              <button
                type="button"
                disabled={bulkDeleteBusy}
                onClick={handleBulkMatchDeleteSlips}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {bulkDeleteBusy
                  ? 'Matching & Deleting...'
                  : `Match & Delete All Listed Slips (${works.filter((w) => Boolean(w.slipPhotoUrl)).length})`}
              </button>
            </div>
          )}

          {worksWithSlips.length === 0 && archivedWithSlips.length === 0 ? (
            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-8 text-center space-y-2">
              <FileCheck2 className="w-8 h-8 text-slate-400 mx-auto" />
              <h3 className="text-sm font-semibold">No EID / SID Slips Uploaded Yet</h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Once Admin selects work and uploads rounded EID/SID slip photos after 5:00 PM IST,
                agents can inspect them and Processors can verify &amp; delete slip photos here.
              </p>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {worksWithSlips.map((work) => (
                <motion.div
                  key={work.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs text-slate-500 font-mono tabular-nums">
                        {work.id} · Person ID: {work.personId} · Agent: {work.assignedAgentName}
                      </div>
                      <h4 className="text-base font-semibold text-slate-900 dark:text-white mt-0.5">
                        {work.personName}
                      </h4>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {isAdmin && isWindowOpen && (
                        <button
                          type="button"
                          onClick={() => openSingleSlipEditor(work)}
                          className="px-2.5 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          Edit Slip
                        </button>
                      )}
                      {canMatchDelete && work.slipPhotoUrl && (
                        <button
                          type="button"
                          disabled={matchingBusyId === work.id}
                          onClick={() => handleMatchAndDeleteSlip(work)}
                          className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          {matchingBusyId === work.id ? 'Deleting...' : 'Match & Delete Slip'}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <div>
                      <div className="text-[11px] text-slate-500">EID Number</div>
                      <div className="flex items-center gap-1.5 font-mono font-semibold tabular-nums mt-0.5">
                        <span className="truncate">{work.eidNumber || '—'}</span>
                        {work.eidNumber && (
                          <button
                            type="button"
                            onClick={() => copyValue(`eid-${work.id}`, work.eidNumber!)}
                            className="text-slate-400 hover:text-slate-900 dark:hover:text-white"
                            title="Copy EID"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                        )}
                        {copiedKey === `eid-${work.id}` && (
                          <span className="text-[10px] text-emerald-600 font-sans">Copied</span>
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] text-slate-500">SID Number</div>
                      <div className="flex items-center gap-1.5 font-mono font-semibold tabular-nums mt-0.5">
                        <span className="truncate">{work.sidNumber || '—'}</span>
                        {work.sidNumber && (
                          <button
                            type="button"
                            onClick={() => copyValue(`sid-${work.id}`, work.sidNumber!)}
                            className="text-slate-400 hover:text-slate-900 dark:hover:text-white"
                            title="Copy SID"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                        )}
                        {copiedKey === `sid-${work.id}` && (
                          <span className="text-[10px] text-emerald-600 font-sans">Copied</span>
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] text-slate-500">Acknowledgement Date &amp; Time</div>
                      <div className="font-mono tabular-nums mt-0.5">
                        {work.slipDate || '—'} · {work.slipTime || '—'}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] text-slate-500">Uploaded By</div>
                      <div className="mt-0.5 truncate">{work.slipUploadedByName || 'Admin'}</div>
                    </div>
                  </div>

                  {work.slipPhotoUrl ? (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                          <ImageIcon className="w-3.5 h-3.5" />
                          Rounded Acknowledgement Slip Photo
                        </span>
                        <a
                          href={work.slipPhotoUrl}
                          download={`slip_${work.personName}_${work.id}.jpg`}
                          className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" />
                          Download
                        </a>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewSlip({
                            url: work.slipPhotoUrl!,
                            title: `${work.personName} (${work.id})`,
                            subtitle: `EID: ${work.eidNumber || '—'} · SID: ${work.sidNumber || '—'} · ${work.slipDate || ''} ${work.slipTime || ''}`,
                          })
                        }
                        className="block w-full border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden hover:border-blue-500"
                      >
                        <img
                          src={work.slipPhotoUrl}
                          alt={`Slip for ${work.personName}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-44 object-contain rounded-2xl bg-slate-50 dark:bg-slate-950"
                        />
                      </button>
                    </div>
                  ) : (
                    work.slipPhotoDeletedAfterMatch && (
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Slip Matched &amp; Photo Deleted by {work.slipMatchedByName || 'Processor'}{' '}
                          (EID / SID Kept)
                        </span>
                      </div>
                    )
                  )}
                </motion.div>
              ))}

              {archivedWithSlips.map((entry) => (
                <div
                  key={entry.id}
                  className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3"
                >
                  <div className="text-xs text-slate-500 font-mono tabular-nums">
                    Completed Archive {entry.id} ({entry.workId}) · Agent: {entry.assignedAgentName}
                  </div>
                  <h4 className="text-base font-semibold text-slate-900 dark:text-white">
                    {entry.personName}
                  </h4>
                  <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-100 dark:border-slate-800 font-mono tabular-nums">
                    <div>EID: {entry.eidNumber || '—'}</div>
                    <div>SID: {entry.sidNumber || '—'}</div>
                    <div>
                      Slip: {entry.slipDate || '—'} {entry.slipTime || ''}
                    </div>
                  </div>
                  {entry.slipPhotoUrl ? (
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewSlip({
                          url: entry.slipPhotoUrl!,
                          title: `${entry.personName} (${entry.workId})`,
                          subtitle: `EID: ${entry.eidNumber || '—'} · SID: ${entry.sidNumber || '—'}`,
                        })
                      }
                      className="block w-full border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden"
                    >
                      <img
                        src={entry.slipPhotoUrl}
                        alt={`Completed slip for ${entry.personName}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-40 object-contain rounded-2xl bg-slate-50 dark:bg-slate-950"
                      />
                    </button>
                  ) : (
                    entry.slipPhotoDeletedAfterMatch && (
                      <div className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                        Slip Matched &amp; Photo Deleted ({entry.slipMatchedByName || 'Processor'})
                      </div>
                    )
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Single Work Manual EID/SID & Slip Modal */}
      {editingWork && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">Upload EID / SID &amp; Slip Photo</h3>
                <p className="text-xs text-slate-500">
                  {editingWork.personName} ({editingWork.id}) · Agent: {editingWork.assignedAgentName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingWork(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSingleSlipSave} className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  EID Number (Enrolment ID)
                </span>
                <input
                  type="text"
                  value={eidInput}
                  onChange={(e) => setEidInput(e.target.value)}
                  placeholder="e.g. 1234/56789/01234"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  SID Number (SRN / Acknowledgement No)
                </span>
                <input
                  type="text"
                  value={sidInput}
                  onChange={(e) => setSidInput(e.target.value)}
                  placeholder="e.g. S1234567890123"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Slip Date
                  </span>
                  <input
                    type="date"
                    required
                    value={slipDateInput}
                    onChange={(e) => setSlipDateInput(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Slip Time
                  </span>
                  <input
                    type="time"
                    required
                    value={slipTimeInput}
                    onChange={(e) => setSlipTimeInput(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300 block">
                  Acknowledgement Slip Photo
                </span>
                <label className="cursor-pointer px-3 py-2 text-xs rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center gap-2">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{slipPhotoInput ? 'Change Slip Photo' : 'Choose Slip Photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const rawUrl = await readFileAsDataUrl(file);
                      const roundedUrl = await roundAndCropSlipImage(rawUrl);
                      setSlipPhotoInput(roundedUrl);
                    }}
                    className="hidden"
                  />
                </label>
                {(slipPhotoInput || editingWork.slipPhotoUrl) && (
                  <img
                    src={slipPhotoInput || editingWork.slipPhotoUrl}
                    alt="Rounded slip preview"
                    referrerPolicy="no-referrer"
                    className="w-full h-36 object-contain rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingWork(null)}
                  className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={singleSaving}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 text-white disabled:opacity-50"
                >
                  {singleSaving ? 'Saving...' : 'Save EID/SID & Slip'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Fullscreen Slip Photo Lightbox */}
      {previewSlip && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setPreviewSlip(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-3xl w-full p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold">{previewSlip.title}</h4>
                {previewSlip.subtitle && (
                  <p className="text-xs font-mono text-slate-500">{previewSlip.subtitle}</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={previewSlip.url}
                  download={`slip_${previewSlip.title.replace(/\s+/g, '_')}.jpg`}
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewSlip(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <img
              src={previewSlip.url}
              alt={previewSlip.title}
              referrerPolicy="no-referrer"
              className="w-full max-h-[75vh] object-contain rounded-lg bg-slate-50 dark:bg-slate-950"
            />
          </div>
        </div>
      )}
    </div>
  );
};
