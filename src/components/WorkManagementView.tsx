import React, { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpDown,
  CalendarClock,
  Camera,
  CheckCircle2,
  CheckSquare,
  FileCheck2,
  Image as ImageIcon,
  Plus,
  Search,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  resolveCompletedReason,
  resolveRejectionReason,
  type CompletedArchiveEntry,
  type PublicUser,
  type WorkDetailPhoto,
  type WorkRecord,
  type WorkServiceCategory,
  type WorkStatus,
  type WorkUpdateSubType,
} from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';
import { playSound } from '../lib/soundEffects.ts';

interface WorkManagementViewProps {
  sectionStatusFilter: WorkStatus | 'ALL';
  sectionTitle: string;
  currentUser: PublicUser;
  works: WorkRecord[];
  completedArchive?: CompletedArchiveEntry[];
  agents: Array<{ id: string; name: string; role: string; status: string }>;
  onRefresh: () => Promise<void>;
}

const ALL_STATUSES: WorkStatus[] = [
  'Today',
  'Tomorrow',
  'Upcoming',
  'Pending',
  'Processing',
  'Verification Pending',
  'Rejected',
  'Re-submitted',
  'Completed',
];

function getISTTodayInput(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

async function convertToGrayscaleDataUrl(dataUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = imageData.data;
      for (let i = 0; i < d.length; i += 4) {
        const avg = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        d[i] = avg;
        d[i + 1] = avg;
        d[i + 2] = avg;
      }
      ctx.putImageData(imageData, 0, 0);
      resolve(canvas.toDataURL('image/jpeg', 0.88));
    };
    img.onerror = () => reject(new Error('Failed to load image for B&W conversion'));
    img.src = dataUrl;
  });
}

async function compressImageUrlToDataUrl(url: string, maxDim = 380, quality = 0.52): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round((img.width || 1) * scale));
      const h = Math.max(1, Math.round((img.height || 1) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => reject(new Error('Failed to load image for compression'));
    img.src = url;
  });
}

async function compressWorkPhotosForArchive(
  work: WorkRecord
): Promise<Array<{ dataUrl: string; caption?: string }>> {
  const candidates: Array<{ url: string; caption?: string }> = [];
  if (Array.isArray(work.detailPhotos)) {
    for (const p of work.detailPhotos) {
      if (p.url) candidates.push({ url: p.url, caption: p.caption });
    }
  }
  if (work.photoOriginalUrl && !candidates.some((c) => c.url === work.photoOriginalUrl)) {
    candidates.push({ url: work.photoOriginalUrl, caption: 'Verification Photo' });
  }

  const out: Array<{ dataUrl: string; caption?: string }> = [];
  for (const item of candidates.slice(0, 6)) {
    try {
      const dataUrl = await compressImageUrlToDataUrl(item.url);
      out.push({ dataUrl, caption: item.caption });
    } catch {
      // Skip unreadable file safely
    }
  }
  return out;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

function formatBytesCompact(bytes: number): string {
  if (!bytes || bytes <= 0) return 'Compressed';
  if (bytes < 1024) return `${bytes} B`;
  return `${Math.round(bytes / 1024)} KB`;
}

export const WorkManagementView: React.FC<WorkManagementViewProps> = ({
  sectionStatusFilter,
  sectionTitle,
  currentUser,
  works,
  completedArchive = [],
  agents,
  onRefresh,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const canEditStatus = isAdmin || currentUser.canEditWorkStatus;
  const isProcessOrRejectSection =
    sectionStatusFilter === 'Processing' || sectionStatusFilter === 'Rejected';

  const [searchQuery, setSearchQuery] = useState('');
  const [filterAgent, setFilterAgent] = useState('ALL');
  const [agentScopeMode, setAgentScopeMode] = useState<'all' | 'selected'>('all');
  const [selectedScopeAgentIds, setSelectedScopeAgentIds] = useState<string[]>([]);
  const [selectedWorkIds, setSelectedWorkIds] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);

  const [filterDate, setFilterDate] = useState('');
  const [sortOrder, setSortOrder] = useState<'schedule_asc' | 'schedule_desc' | 'updated_desc'>(
    'schedule_asc'
  );
  const [error, setError] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');

  // Verification Pending & Processing Note Drafts + Busy states
  const [verificationDrafts, setVerificationDrafts] = useState<Record<string, string>>({});
  const [cardInlineError, setCardInlineError] = useState<Record<string, string>>({});
  const [decisionBusyId, setDecisionBusyId] = useState<string | null>(null);

  // Completed archive delete confirmation (two-click inline, no native confirm)
  const [confirmRemoveArchiveId, setConfirmRemoveArchiveId] = useState<string | null>(null);

  // Assign / Send Work Details Modal
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [serviceCategory, setServiceCategory] = useState<WorkServiceCategory>('New');
  const [updateSubType, setUpdateSubType] = useState<WorkUpdateSubType>('Biometric Update');
  const [customServiceType, setCustomServiceType] = useState('');
  const [personName, setPersonName] = useState('');
  const [newName, setNewName] = useState('');
  const [newDob, setNewDob] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [motherName, setMotherName] = useState('');
  const [address, setAddress] = useState('');
  const [workDetails, setWorkDetails] = useState('');
  const [workDate, setWorkDate] = useState(getISTTodayInput);
  const [expectedArrivalTime, setExpectedArrivalTime] = useState('10:30');
  const [assignStatus, setAssignStatus] = useState<WorkStatus | 'AUTO'>('AUTO');
  const [targetMode, setTargetMode] = useState<'single' | 'multiple' | 'all'>('single');
  const [selectedAgentIds, setSelectedAgentIds] = useState<string[]>([]);
  const [previousRecordId, setPreviousRecordId] = useState('');
  const [previousRejectedSummary, setPreviousRejectedSummary] = useState('');
  const [draftPhotos, setDraftPhotos] = useState<Array<{ dataUrl: string; caption: string }>>([]);
  const [assignFormError, setAssignFormError] = useState('');
  const [submittingWork, setSubmittingWork] = useState(false);

  // Quick Attach Detail Photo Modal
  const [attachPhotoWork, setAttachPhotoWork] = useState<WorkRecord | null>(null);
  const [attachDraftPhotos, setAttachDraftPhotos] = useState<
    Array<{ dataUrl: string; caption: string }>
  >([]);
  const [attachingPhotos, setAttachingPhotos] = useState(false);

  // Photo Lightbox Preview
  const [previewPhoto, setPreviewPhoto] = useState<{
    url: string;
    title: string;
    meta?: string;
  } | null>(null);

  // PROCESS Confirmation Modal (§10)
  const [processConfirmWork, setProcessConfirmWork] = useState<{
    workId: string;
    isDailyConfirm?: boolean;
  } | null>(null);
  const [processInputWord, setProcessInputWord] = useState('');

  // Rejection Reason Modal (Required when rejecting or editing a Rejected item's reason; TR -> Technical Reason)
  const [rejectReasonModal, setRejectReasonModal] = useState<{
    mode: 'single' | 'batch' | 'edit_only';
    workIds: string[];
    title: string;
  } | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState('');
  const [rejectReasonSubmitting, setRejectReasonSubmitting] = useState(false);
  const [slipDeleteBusyId, setSlipDeleteBusyId] = useState<string | null>(null);
  const [deleteSlipOnComplete, setDeleteSlipOnComplete] = useState(true);

  // AI Photo Matching Modal (§12)
  const [photoMatchWork, setPhotoMatchWork] = useState<WorkRecord | null>(null);
  const [refPhotoDataUrl, setRefPhotoDataUrl] = useState('');
  const [capPhotoDataUrl, setCapPhotoDataUrl] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraTarget, setCameraTarget] = useState<'match' | 'create' | 'attach'>('match');
  const [matchingBusy, setMatchingBusy] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const rejectedWorks = works.filter((w) => w.status === 'Rejected');
  const activeAgentDirectory = agents.filter((a) => a.role === 'agent');

  const filteredWorks = works
    .filter((w) => {
      if (sectionStatusFilter !== 'ALL' && w.status !== sectionStatusFilter) return false;
      if (isAdmin && isProcessOrRejectSection) {
        if (agentScopeMode === 'selected') {
          if (
            selectedScopeAgentIds.length > 0 &&
            !selectedScopeAgentIds.includes(w.assignedAgentId)
          ) {
            return false;
          }
          if (selectedScopeAgentIds.length === 0) return false;
        }
      } else if (filterAgent !== 'ALL' && w.assignedAgentId !== filterAgent) {
        return false;
      }
      if (filterDate && w.workDate !== filterDate) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay =
          `${w.id} ${w.personName} ${w.newName || ''} ${w.newDob || ''} ${w.fatherName || ''} ${w.motherName || ''} ${w.address || ''} ${w.serviceCategory || ''} ${w.updateSubType || ''} ${w.customServiceType || ''} ${w.personId} ${w.assignedAgentName} ${w.assignedAgentId} ${w.submittedByName || ''} ${w.verificationNote || ''} ${w.workDetails}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (sortOrder === 'updated_desc') {
        return b.updatedAt.localeCompare(a.updatedAt);
      }
      const aKey = `${a.workDate || '9999-12-31'}T${a.expectedArrivalTime || '23:59'}`;
      const bKey = `${b.workDate || '9999-12-31'}T${b.expectedArrivalTime || '23:59'}`;
      if (aKey !== bKey) {
        return sortOrder === 'schedule_asc' ? aKey.localeCompare(bKey) : bKey.localeCompare(aKey);
      }
      return b.createdAt.localeCompare(a.createdAt);
    });

  const filteredCompletedArchive = completedArchive.filter((c) => {
    if (filterAgent !== 'ALL' && c.assignedAgentId !== filterAgent) return false;
    if (filterDate && c.workDate !== filterDate) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const hay =
        `${c.id} ${c.workId} ${c.personName} ${c.personId} ${c.assignedAgentName} ${c.assignedAgentId} ${c.verificationNote || ''} ${c.workDetails}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const getDraftNote = (work: WorkRecord): string =>
    verificationDrafts[work.id] !== undefined
      ? verificationDrafts[work.id]
      : work.verificationNote || '';

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setAssignFormError('');

    if (serviceCategory === 'New') {
      if (!personName.trim()) {
        setAssignFormError('Applicant Name is required.');
        return;
      }
      if (!fatherName.trim()) {
        setAssignFormError("Father's Name is required for New application.");
        return;
      }
      if (!motherName.trim()) {
        setAssignFormError("Mother's Name is required for New application.");
        return;
      }
      if (!newDob.trim()) {
        setAssignFormError('Date of Birth is required for New application.');
        return;
      }
      if (!address.trim()) {
        setAssignFormError('Address is required for New application.');
        return;
      }
    } else if (serviceCategory === 'Other' && !customServiceType.trim()) {
      setAssignFormError('Please type the custom work/service name under Other.');
      return;
    } else if (serviceCategory === 'Update' && updateSubType === 'Name Update') {
      if (!newName.trim()) {
        setAssignFormError('New Name is required for Name Update.');
        return;
      }
    } else if (serviceCategory === 'Update' && updateSubType === 'Date of Birth Update') {
      if (!personName.trim()) {
        setAssignFormError('Applicant Name is required.');
        return;
      }
      if (!newDob.trim()) {
        setAssignFormError('New Date of Birth is required for Date of Birth Update.');
        return;
      }
    } else if (!personName.trim()) {
      setAssignFormError('Applicant Name is required.');
      return;
    }

    if (draftPhotos.length === 0) {
      setAssignFormError(
        'Photo upload is required — Please upload or snap at least 1 photo before submitting.'
      );
      return;
    }

    const effectivePersonName =
      serviceCategory === 'Update' && updateSubType === 'Name Update'
        ? newName.trim()
        : personName.trim();

    setSubmittingWork(true);
    try {
      await apiFetch('/api/works', {
        method: 'POST',
        body: JSON.stringify({
          personName: effectivePersonName,
          workDetails: workDetails.trim() || undefined,
          serviceCategory,
          updateSubType: serviceCategory === 'Update' ? updateSubType : undefined,
          customServiceType: serviceCategory === 'Other' ? customServiceType.trim() : undefined,
          newName:
            serviceCategory === 'Update' && updateSubType === 'Name Update'
              ? newName.trim()
              : undefined,
          newDob: newDob.trim() || undefined,
          fatherName: fatherName.trim() || undefined,
          motherName: motherName.trim() || undefined,
          address: address.trim() || undefined,
          workDate,
          expectedArrivalTime,
          status: assignStatus,
          ...(isAdmin ? { targetMode, agentIds: selectedAgentIds } : {}),
          previousRecordId: previousRecordId || undefined,
          previousRejectedSummary: previousRejectedSummary || undefined,
          photos: draftPhotos,
        }),
      });
      stopCamera();
      setShowAssignModal(false);
      setServiceCategory('New');
      setUpdateSubType('Biometric Update');
      setCustomServiceType('');
      setPersonName('');
      setNewName('');
      setNewDob('');
      setFatherName('');
      setMotherName('');
      setAddress('');
      setWorkDetails('');
      setPreviousRecordId('');
      setPreviousRejectedSummary('');
      setDraftPhotos([]);
      setAssignFormError('');
      setNoticeMsg(
        isAdmin
          ? 'Work record saved automatically to its scheduled queue (Today/Upcoming). Accounts are never affected.'
          : 'Work details and photo(s) saved automatically to Work Queue.'
      );
      await onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save work details.';
      setAssignFormError(msg);
      setError(msg);
    } finally {
      setSubmittingWork(false);
    }
  };

  const handleAttachPhotosSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attachPhotoWork || attachDraftPhotos.length === 0) return;
    setError('');
    setAttachingPhotos(true);
    try {
      await apiFetch(`/api/works/${attachPhotoWork.id}/photos`, {
        method: 'POST',
        body: JSON.stringify({ photos: attachDraftPhotos }),
      });
      stopCamera();
      setNoticeMsg(`Attached ${attachDraftPhotos.length} detail photo(s) to ${attachPhotoWork.id}.`);
      setAttachPhotoWork(null);
      setAttachDraftPhotos([]);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to attach photo(s).');
    } finally {
      setAttachingPhotos(false);
    }
  };

  const handleVerificationDecision = async (
    work: WorkRecord,
    decision: 'Rejected' | 'Processing' | 'Processed' | 'NOTE_ONLY'
  ) => {
    setError('');
    setNoticeMsg('');
    const rawDraft = getDraftNote(work).trim();
    if (decision !== 'Processed' && !rawDraft) {
      const msg =
        decision === 'Rejected'
          ? 'Please write a Rejection Reason (type TR for Technical Reason) before rejecting.'
          : 'Please write what is currently happening before selecting an option.';
      setCardInlineError((prev) => ({ ...prev, [work.id]: msg }));
      setError(`${work.id}: ${msg}`);
      return;
    }
    const noteText =
      decision === 'Rejected'
        ? resolveRejectionReason(rawDraft).text
        : decision === 'Processed'
          ? resolveCompletedReason(rawDraft)
          : rawDraft;

    setCardInlineError((prev) => ({ ...prev, [work.id]: '' }));
    setDecisionBusyId(work.id);

    try {
      let compressedPhotos: Array<{ dataUrl: string; caption?: string }> | undefined;
      if (decision === 'Processed') {
        compressedPhotos = await compressWorkPhotosForArchive(work);
      }

      const res = await apiFetch<{
        completedAndArchived?: boolean;
        deletedWorkId?: string;
        archiveEntry?: CompletedArchiveEntry;
      }>(`/api/works/${work.id}/verification-decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          note: noteText,
          ...(decision === 'Processed' ? { deleteSlipAfterMatch: deleteSlipOnComplete } : {}),
          ...(compressedPhotos ? { compressedPhotos } : {}),
        }),
      });

      if (res.completedAndArchived) {
        setNoticeMsg(
          `Completed: Stored ${work.personName} (${work.id}) with ${
            res.archiveEntry?.compressedPhotos.length || 0
          } compressed photo(s) in Completed Work. Reason: ${noteText}`
        );
      } else if (decision === 'Processing') {
        setNoticeMsg(
          `${work.id} (${work.personName}) moved to Validation / Processing hold with your current status note.`
        );
      } else if (decision === 'Rejected') {
        setNoticeMsg(
          `${work.id} (${work.personName}) moved to Rejected Work with reason: ${noteText}`
        );
      } else {
        setNoticeMsg(`Current update saved on ${work.id}.`);
      }

      setVerificationDrafts((prev) => {
        const next = { ...prev };
        delete next[work.id];
        return next;
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification decision failed.');
    } finally {
      setDecisionBusyId(null);
    }
  };

  const handleStatusChange = async (work: WorkRecord, nextStatus: WorkStatus) => {
    setError('');
    setNoticeMsg('');
    if (nextStatus === 'Processing') {
      setProcessInputWord('');
      setProcessConfirmWork({ workId: work.id });
      return;
    }
    if (nextStatus === 'Rejected') {
      setRejectReasonInput(work.rejectionReason || getDraftNote(work).trim() || '');
      setRejectReasonModal({
        mode: 'single',
        workIds: [work.id],
        title: `Rejection Reason — ${work.personName} (${work.id})`,
      });
      return;
    }
    try {
      let compressedPhotos: Array<{ dataUrl: string; caption?: string }> | undefined;
      if (nextStatus === 'Completed') {
        compressedPhotos = await compressWorkPhotosForArchive(work);
      }
      const noteForUpdate =
        nextStatus === 'Completed'
          ? resolveCompletedReason(getDraftNote(work).trim())
          : getDraftNote(work).trim() || undefined;
      const res = await apiFetch<{
        permanentlyDeleted?: boolean;
        completedAndArchived?: boolean;
        deletedId?: string;
        archiveEntry?: CompletedArchiveEntry;
      }>(`/api/works/${work.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          verificationNote: noteForUpdate,
          ...(nextStatus === 'Completed' ? { deleteSlipAfterMatch: deleteSlipOnComplete } : {}),
          ...(compressedPhotos ? { compressedPhotos } : {}),
        }),
      });
      if (res.completedAndArchived || res.permanentlyDeleted) {
        setNoticeMsg(
          `Work ${res.deletedId} (${work.personName}) marked Completed — Person name & ${
            res.archiveEntry?.compressedPhotos.length || 0
          } compressed photo(s) saved in Completed Work. Accounts are never deleted.`
        );
      } else {
        setNoticeMsg(`Updated ${work.id} (${work.personName}) to ${nextStatus}.`);
      }
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  const submitRejectReasonModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectReasonModal) return;
    const resolved = resolveRejectionReason(rejectReasonInput);
    if (!resolved.text) {
      setError('Please enter a Rejection Reason (type TR for Technical Reason).');
      return;
    }
    setRejectReasonSubmitting(true);
    setError('');
    setNoticeMsg('');
    try {
      for (const workId of rejectReasonModal.workIds) {
        await apiFetch(`/api/works/${workId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            ...(rejectReasonModal.mode !== 'edit_only' ? { status: 'Rejected' as WorkStatus } : {}),
            rejectionReason: resolved.text,
            verificationNote: resolved.text,
          }),
        });
      }
      setNoticeMsg(
        rejectReasonModal.mode === 'edit_only'
          ? `Updated rejection reason: ${resolved.text}`
          : `Rejected ${rejectReasonModal.workIds.length} work(s) with reason: ${resolved.text}`
      );
      if (rejectReasonModal.mode === 'batch') {
        setSelectedWorkIds([]);
      }
      setRejectReasonModal(null);
      setRejectReasonInput('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save rejection reason.');
    } finally {
      setRejectReasonSubmitting(false);
    }
  };

  const handleBatchSelectedAction = async (
    targetAction: 'Completed' | 'Rejected' | 'Verification Pending' | 'Re-submitted' | 'Processing'
  ) => {
    if (selectedWorkIds.length === 0) return;
    if (targetAction === 'Rejected') {
      setRejectReasonInput('');
      setRejectReasonModal({
        mode: 'batch',
        workIds: [...selectedWorkIds],
        title: `Rejection Reason for ${selectedWorkIds.length} Selected Work(s)`,
      });
      return;
    }
    setBatchBusy(true);
    setError('');
    setNoticeMsg('');
    try {
      const chosenWorks = filteredWorks.filter((w) => selectedWorkIds.includes(w.id));
      for (const w of chosenWorks) {
        if (targetAction === 'Completed') {
          const compressedPhotos = await compressWorkPhotosForArchive(w);
          await apiFetch(`/api/works/${w.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              status: 'Completed',
              verificationNote: resolveCompletedReason(getDraftNote(w).trim() || w.verificationNote),
              compressedPhotos,
            }),
          });
        } else if (targetAction === 'Processing') {
          await apiFetch(`/api/works/${w.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              status: 'Processing',
              confirmWord: 'PROCESS',
            }),
          });
        } else {
          await apiFetch(`/api/works/${w.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              status: targetAction,
            }),
          });
        }
      }
      setNoticeMsg(
        targetAction === 'Completed'
          ? `Completed ${chosenWorks.length} selected work(s): names & compressed photos stored in Completed Work.`
          : `Moved ${chosenWorks.length} selected work(s) to ${targetAction}.`
      );
      setSelectedWorkIds([]);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Batch work update failed.');
    } finally {
      setBatchBusy(false);
    }
  };

  const confirmProcessWord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!processConfirmWork) return;
    setError('');
    try {
      if (processConfirmWork.isDailyConfirm) {
        await apiFetch(`/api/works/${processConfirmWork.workId}/daily-confirm`, {
          method: 'POST',
          body: JSON.stringify({ status: 'Processing', confirmWord: processInputWord }),
        });
      } else {
        await apiFetch(`/api/works/${processConfirmWork.workId}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'Processing', confirmWord: processInputWord }),
        });
      }
      setProcessConfirmWork(null);
      setProcessInputWord('');
      setNoticeMsg('Confirmed PROCESS. Work status moved to Processing.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Exact word PROCESS required.');
    }
  };

  const handleDailyConfirm = async (work: WorkRecord, status: WorkStatus) => {
    setError('');
    if (status === 'Processing') {
      setProcessInputWord('');
      setProcessConfirmWork({ workId: work.id, isDailyConfirm: true });
      return;
    }
    try {
      let compressedPhotos: Array<{ dataUrl: string; caption?: string }> | undefined;
      if (status === 'Completed') {
        compressedPhotos = await compressWorkPhotosForArchive(work);
      }
      const res = await apiFetch<{
        permanentlyDeleted?: boolean;
        completedAndArchived?: boolean;
        deletedId?: string;
      }>(`/api/works/${work.id}/daily-confirm`, {
        method: 'POST',
        body: JSON.stringify({
          status,
          ...(compressedPhotos ? { compressedPhotos } : {}),
        }),
      });
      if (res.completedAndArchived || res.permanentlyDeleted) {
        setNoticeMsg(
          `Work ${res.deletedId} completed — name & compressed photo(s) archived in Completed Work.`
        );
      } else {
        setNoticeMsg(`Daily confirmation recorded for ${work.id}.`);
      }
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Daily confirmation failed.');
    }
  };

  const handleDateChange = async (workId: string, newDate: string) => {
    setError('');
    try {
      await apiFetch(`/api/works/${workId}`, {
        method: 'PATCH',
        body: JSON.stringify({ workDate: newDate }),
      });
      setNoticeMsg(`Updated work date for ${workId} and preserved date history.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Date update failed.');
    }
  };

  const handleSelectForWork5Pm = async (work: WorkRecord) => {
    if (!isAdmin) return;
    setError('');
    try {
      await apiFetch(`/api/works/${work.id}/select-for-work`, {
        method: 'POST',
        body: JSON.stringify({
          selected: !work.adminSelectedForWork,
          moveToProcessing: !work.adminSelectedForWork && work.status !== 'Processing' && work.status !== 'Completed',
        }),
      });
      setNoticeMsg(
        !work.adminSelectedForWork
          ? `Selected ${work.personName} (${work.id}) for Admin Processing & 5:00 PM EID/SID slip upload.`
          : `Removed ${work.personName} (${work.id}) from 5:00 PM selected work queue.`
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update work selection.');
    }
  };

  const handleMatchAndDeleteSlipOnCard = async (work: WorkRecord) => {
    if (!canEditStatus) return;
    setSlipDeleteBusyId(work.id);
    setError('');
    setNoticeMsg('');
    try {
      await apiFetch(`/api/works/${work.id}/slip/match-and-delete`, { method: 'POST' });
      setNoticeMsg(
        `Slip matched & photo deleted for ${work.personName} (${work.id}). EID/SID preserved and storage reclaimed.`
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to match and delete slip.');
    } finally {
      setSlipDeleteBusyId(null);
    }
  };

  const handleRemoveCompletedEntry = async (entryId: string) => {
    setError('');
    try {
      await apiFetch(`/api/works/completed-archive/${entryId}`, { method: 'DELETE' });
      setConfirmRemoveArchiveId(null);
      setNoticeMsg(`Removed completed archive entry ${entryId}. User accounts remain untouched.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove archive entry.');
    }
  };

  const startCamera = async (target: 'match' | 'create' | 'attach' = 'match') => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      streamRef.current = stream;
      setCameraTarget(target);
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 50);
    } catch {
      setError('Camera permission denied or unavailable. Please upload a photo instead.');
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const capturePhotoFromCamera = () => {
    if (!videoRef.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth || 640;
    canvas.height = videoRef.current.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
      playSound('camera');
      const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
      if (cameraTarget === 'create') {
        setDraftPhotos((prev) => [...prev.slice(0, 5), { dataUrl, caption: '' }]);
      } else if (cameraTarget === 'attach') {
        setAttachDraftPhotos((prev) => [...prev.slice(0, 5), { dataUrl, caption: '' }]);
      } else {
        setCapPhotoDataUrl(dataUrl);
      }
      stopCamera();
    }
  };

  const runAiPhotoMatch = async () => {
    if (!photoMatchWork || !refPhotoDataUrl || !capPhotoDataUrl) {
      setError('Provide both a reference photo and a captured/uploaded photo.');
      return;
    }
    setMatchingBusy(true);
    setError('');
    try {
      const bwImage = await convertToGrayscaleDataUrl(capPhotoDataUrl);
      await apiFetch(`/api/works/${photoMatchWork.id}/photo-match`, {
        method: 'POST',
        body: JSON.stringify({
          referenceImage: refPhotoDataUrl,
          capturedImage: capPhotoDataUrl,
          bwImage,
        }),
      });
      setNoticeMsg(
        `AI Photo Match attached (Original + Black & White + Match Result) to ${photoMatchWork.id}.`
      );
      setPhotoMatchWork(null);
      setRefPhotoDataUrl('');
      setCapPhotoDataUrl('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI Photo Match failed.');
    } finally {
      setMatchingBusy(false);
    }
  };

  const allShownSelected =
    filteredWorks.length > 0 && filteredWorks.every((w) => selectedWorkIds.includes(w.id));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight">{sectionTitle}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {sectionStatusFilter === 'Completed'
              ? `${filteredCompletedArchive.length} completed record(s) — Stores completed person names & lightweight compressed photos while heavy raw files are cleared.`
              : `${filteredWorks.length} active record(s) shown · Flow: Today's Work → Pending (auto rollover) → Verification Pending → Rejected / Validation (Processing) / Processed (Completed Archive)`}
          </p>
        </div>

        {sectionStatusFilter !== 'Completed' && (
          <button
            type="button"
            onClick={() => {
              setWorkDate(getISTTodayInput());
              setAssignStatus('AUTO');
              if (isAdmin && selectedAgentIds.length === 0) {
                if (activeAgentDirectory.length > 0) {
                  setSelectedAgentIds([activeAgentDirectory[0].id]);
                } else {
                  setSelectedAgentIds([currentUser.id]);
                }
              }
              setShowAssignModal(true);
            }}
            className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            {isAdmin ? 'Assign / Add Work' : 'Send Work Details'}
          </button>
        )}
      </div>

      {/* Account Safety Guarantee Banner */}
      <div className="px-3.5 py-2.5 rounded-lg bg-slate-100 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-2">
        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
        <span>
          <strong>Account Safety:</strong> Saving, processing, rejecting, or completing work
          never deletes any Agent or Admin account. Only Admin can remove accounts inside{' '}
          <strong>Agents &amp; Appeals</strong>.
        </span>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {noticeMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{noticeMsg}</span>
        </div>
      )}

      {/* Search & Date Filters */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="sm:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              sectionStatusFilter === 'Completed'
                ? 'Search completed person name, ID, work ID, or agent...'
                : 'Search by Name, Person ID, Work ID, Note, or Agent...'
            }
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
        </div>
        {isAdmin && !isProcessOrRejectSection && (
          <select
            value={filterAgent}
            onChange={(e) => setFilterAgent(e.target.value)}
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="ALL">All Agents</option>
            {activeAgentDirectory.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.id})
              </option>
            ))}
          </select>
        )}
        <input
          type="date"
          value={filterDate}
          onChange={(e) => setFilterDate(e.target.value)}
          aria-label="Filter by work date"
          className="px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
        />
        {sectionStatusFilter !== 'Completed' && (
          <div className="relative">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3 pointer-events-none" />
            <select
              aria-label="Sort work items"
              value={sortOrder}
              onChange={(e) =>
                setSortOrder(e.target.value as 'schedule_asc' | 'schedule_desc' | 'updated_desc')
              }
              className="w-full pl-8 pr-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="schedule_asc">Work Schedule: Soonest First ↑</option>
              <option value="schedule_desc">Work Schedule: Latest First ↓</option>
              <option value="updated_desc">Recently Updated</option>
            </select>
          </div>
        )}
      </div>

      {/* All Agents vs Selected Agents Scope + Selected Work Batch Controls in Processing & Rejected Work */}
      {isAdmin && isProcessOrRejectSection && (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-slate-500" />
              <span className="text-xs font-semibold">
                {sectionStatusFilter === 'Processing'
                  ? 'Processing Work Agent Scope'
                  : 'Rejected Work Agent Scope'}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setAgentScopeMode('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                  agentScopeMode === 'all'
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600'
                    : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {sectionStatusFilter === 'Processing'
                  ? 'All Agents Process Work'
                  : 'All Agents Rejected Work'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAgentScopeMode('selected');
                  if (selectedScopeAgentIds.length === 0 && activeAgentDirectory.length > 0) {
                    setSelectedScopeAgentIds([activeAgentDirectory[0].id]);
                  }
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                  agentScopeMode === 'selected'
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600'
                    : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {sectionStatusFilter === 'Processing'
                  ? 'Selected Agents Process Work'
                  : 'Selected Agents Rejected Work'}
              </button>
            </div>
          </div>

          {agentScopeMode === 'selected' && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>
                  Choose agent(s) to view ({selectedScopeAgentIds.length} selected):
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedScopeAgentIds(activeAgentDirectory.map((a) => a.id))}
                    className="text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Select All Agents
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedScopeAgentIds([])}
                    className="text-slate-500 hover:underline"
                  >
                    Clear
                  </button>
                </div>
              </div>
              {activeAgentDirectory.length === 0 ? (
                <p className="text-xs text-slate-500">No active agents registered yet.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {activeAgentDirectory.map((a) => {
                    const active = selectedScopeAgentIds.includes(a.id);
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() =>
                          setSelectedScopeAgentIds((prev) =>
                            prev.includes(a.id)
                              ? prev.filter((id) => id !== a.id)
                              : [...prev, a.id]
                          )
                        }
                        className={`px-2.5 py-1 text-xs rounded-lg border flex items-center gap-1.5 ${
                          active
                            ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-500 text-blue-700 dark:text-blue-300 font-semibold'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {active ? (
                          <CheckSquare className="w-3.5 h-3.5" />
                        ) : (
                          <Square className="w-3.5 h-3.5" />
                        )}
                        {a.name} ({a.id})
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Selected Work Batch Bar for Processing & Rejected Work */}
          {filteredWorks.length > 0 && canEditStatus && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedWorkIds(
                      allShownSelected ? [] : filteredWorks.map((w) => w.id)
                    )
                  }
                  className="font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 hover:underline"
                >
                  {allShownSelected ? (
                    <CheckSquare className="w-3.5 h-3.5 text-blue-600" />
                  ) : (
                    <Square className="w-3.5 h-3.5" />
                  )}
                  {allShownSelected ? 'Unselect All Shown' : 'Select All Shown'}
                </button>
                <span className="text-slate-500 font-mono">
                  {selectedWorkIds.length} work selected
                </span>
              </div>

              {selectedWorkIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {sectionStatusFilter === 'Processing' ? (
                    <>
                      <button
                        type="button"
                        disabled={batchBusy}
                        onClick={() => handleBatchSelectedAction('Completed')}
                        className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {batchBusy ? 'Working...' : 'Processed (Complete Selected)'}
                      </button>
                      <button
                        type="button"
                        disabled={batchBusy}
                        onClick={() => handleBatchSelectedAction('Rejected')}
                        className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        Reject Selected
                      </button>
                      <button
                        type="button"
                        disabled={batchBusy}
                        onClick={() => handleBatchSelectedAction('Verification Pending')}
                        className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                      >
                        Back to Verification Pending
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={batchBusy}
                        onClick={() => handleBatchSelectedAction('Verification Pending')}
                        className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 text-white disabled:opacity-50"
                      >
                        {batchBusy ? 'Working...' : 'Send Selected to Verification'}
                      </button>
                      <button
                        type="button"
                        disabled={batchBusy}
                        onClick={() => handleBatchSelectedAction('Re-submitted')}
                        className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                      >
                        Move Selected to Re-submitted
                      </button>
                      <button
                        type="button"
                        disabled={batchBusy}
                        onClick={() => handleBatchSelectedAction('Processing')}
                        className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-amber-400 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 disabled:opacity-50"
                      >
                        Move Selected to Processing
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* COMPLETED WORK: Stored Names & Compressed Photos Directory */}
      {sectionStatusFilter === 'Completed' ? (
        filteredCompletedArchive.length === 0 ? (
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-8 text-center space-y-2">
            <FileCheck2 className="w-8 h-8 text-slate-400 mx-auto" />
            <h3 className="text-base font-semibold">No Completed People Stored Yet</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl mx-auto leading-relaxed">
              When any work is marked <strong>Processed (Complete)</strong>, the active raw files
              are cleared and the completed person&apos;s name, details, and compressed photo(s)
              are stored here automatically. User accounts are never deleted.
            </p>
          </div>
        ) : (
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
            {filteredCompletedArchive.map((entry) => (
              <div key={entry.id} className="p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      <span>{entry.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>Work: {entry.workId}</span>
                      <span aria-hidden="true">·</span>
                      <span>Person ID: {entry.personId}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Agent: {entry.assignedAgentName} ({entry.assignedAgentId})
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      {entry.personName}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-wrap">
                      {entry.workDetails}
                    </p>
                    {entry.verificationNote && entry.verificationNote !== 'Completed' && (
                      <div className="text-xs bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 font-semibold rounded-lg px-3 py-1.5 inline-block mt-1">
                        {resolveCompletedReason(entry.verificationNote)}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col items-end gap-1.5 text-xs">
                    <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-semibold">
                      Completed
                    </span>
                    <span className="font-mono text-slate-500">
                      Work Date: {entry.workDate}
                    </span>
                    <span className="font-mono text-slate-500">
                      Completed: {new Date(entry.completedAt).toLocaleString()}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      By {entry.completedByName} ({entry.completedById})
                    </span>
                  </div>
                </div>

                {(entry.eidNumber || entry.sidNumber || entry.slipPhotoUrl) && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Acknowledgement EID / SID &amp; Slip
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
                      <span>EID: {entry.eidNumber || '—'}</span>
                      <span>SID: {entry.sidNumber || '—'}</span>
                      <span>
                        Date/Time: {entry.slipDate || '—'} {entry.slipTime || ''}
                      </span>
                    </div>
                    {entry.slipPhotoUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewPhoto({
                            url: entry.slipPhotoUrl!,
                            title: `Slip — ${entry.personName} (${entry.workId})`,
                            meta: `EID: ${entry.eidNumber || '—'} · SID: ${entry.sidNumber || '—'} · ${entry.slipDate || ''} ${entry.slipTime || ''}`,
                          })
                        }
                        className="border border-slate-200 dark:border-slate-700 rounded-lg p-1.5 bg-slate-50 dark:bg-slate-800/50 hover:border-blue-500 inline-flex items-center gap-2 text-xs"
                      >
                        <img
                          src={entry.slipPhotoUrl}
                          alt={`Slip for ${entry.personName}`}
                          referrerPolicy="no-referrer"
                          className="w-20 h-14 object-cover rounded"
                        />
                        <span>View Acknowledgement Slip Photo</span>
                      </button>
                    )}
                  </div>
                )}

                {entry.compressedPhotos && entry.compressedPhotos.length > 0 ? (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5" />
                      Compressed Photos ({entry.compressedPhotos.length})
                    </div>
                    <div className="flex flex-wrap gap-3">
                      {entry.compressedPhotos.map((cp) => (
                        <button
                          key={cp.id}
                          type="button"
                          onClick={() =>
                            setPreviewPhoto({
                              url: cp.url,
                              title: `${entry.personName} (${entry.personId})`,
                              meta: `Compressed Archive Photo · ${formatBytesCompact(cp.sizeBytes)}${
                                cp.caption ? ` · ${cp.caption}` : ''
                              }`,
                            })
                          }
                          className="text-left border border-slate-200 dark:border-slate-700 rounded-lg p-1.5 bg-slate-50 dark:bg-slate-800/50 hover:border-blue-500 transition-colors max-w-[160px]"
                        >
                          <img
                            src={cp.url}
                            alt={cp.caption || entry.personName}
                            referrerPolicy="no-referrer"
                            className="w-28 h-20 object-cover rounded"
                          />
                          <div className="text-[10px] font-mono text-emerald-700 dark:text-emerald-300 mt-1">
                            Compressed · {formatBytesCompact(cp.sizeBytes)}
                          </div>
                          {cp.caption && (
                            <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                              {cp.caption}
                            </div>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400 italic">
                    No photo was attached to this work item.
                  </div>
                )}

                {isAdmin && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                    {confirmRemoveArchiveId === entry.id ? (
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-slate-500">
                          Remove archive record only (accounts unaffected)?
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveCompletedEntry(entry.id)}
                          className="px-2.5 py-1 rounded bg-red-600 text-white font-medium"
                        >
                          Confirm Remove
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveArchiveId(null)}
                          className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveArchiveId(entry.id)}
                        className="px-3 py-1 text-xs font-medium text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove Archive Entry
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )
      ) : filteredWorks.length === 0 ? (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-8 text-center text-sm text-slate-500">
          {isAdmin && isProcessOrRejectSection && agentScopeMode === 'selected' && selectedScopeAgentIds.length === 0
            ? 'Select at least one Agent above to view their work.'
            : 'No work records match this view.'}
        </div>
      ) : (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
          <AnimatePresence initial={false}>
            {filteredWorks.map((work, idx) => {
              const isRejected = work.status === 'Rejected';
              const isVerificationPending = work.status === 'Verification Pending';
              const isProcessing = work.status === 'Processing';
              const isSelected = selectedWorkIds.includes(work.id);
              const draftNote = getDraftNote(work);

              return (
                <motion.div
                  key={work.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: 24 }}
                  transition={{
                    duration: 0.2,
                    delay: Math.min(idx * 0.03, 0.18),
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className="p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      {isAdmin && isProcessOrRejectSection && canEditStatus && (
                        <button
                          type="button"
                          aria-label={`Select work ${work.id}`}
                          onClick={() =>
                            setSelectedWorkIds((prev) =>
                              prev.includes(work.id)
                                ? prev.filter((id) => id !== work.id)
                                : [...prev, work.id]
                            )
                          }
                          className="mt-1 text-slate-500 hover:text-blue-600"
                        >
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-blue-600" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      )}
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          <span>{work.id}</span>
                          {work.personId && !work.personId.startsWith('REF-') && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Person ID: {work.personId}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>
                            Agent: {work.assignedAgentName} ({work.assignedAgentId})
                          </span>
                          {work.submittedByRole === 'agent' && (
                            <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-sans font-semibold">
                              Sent by Agent: {work.submittedByName || work.assignedAgentName}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                            {work.personName}
                          </h3>
                          {work.serviceCategory && (
                            <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                              {work.serviceCategory === 'Update' && work.updateSubType
                                ? `Update · ${work.updateSubType}`
                                : work.serviceCategory === 'Other' && work.customServiceType
                                  ? `Other · ${work.customServiceType}`
                                  : work.serviceCategory}
                            </span>
                          )}
                        </div>
                        {(work.newName || work.newDob || work.fatherName || work.motherName || work.address) && (
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1.5 rounded-lg border border-slate-200/70 dark:border-slate-700/70">
                            {work.newName && (
                              <span>
                                <strong className="font-semibold">New Name:</strong> {work.newName}
                              </span>
                            )}
                            {work.newDob && (
                              <span>
                                <strong className="font-semibold">New DOB:</strong>{' '}
                                <span className="font-mono">{work.newDob}</span>
                              </span>
                            )}
                            {work.fatherName && (
                              <span>
                                <strong className="font-semibold">Father:</strong> {work.fatherName}
                              </span>
                            )}
                            {work.motherName && (
                              <span>
                                <strong className="font-semibold">Mother:</strong> {work.motherName}
                              </span>
                            )}
                            {work.address && (
                              <span>
                                <strong className="font-semibold">Address:</strong> {work.address}
                              </span>
                            )}
                          </div>
                        )}
                        <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap">
                          {work.workDetails}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1.5 text-xs">
                      <span
                        className={`font-semibold ${
                          isRejected
                            ? 'text-red-600 dark:text-red-400'
                            : work.unresolved
                              ? 'text-red-600 dark:text-red-400'
                              : isProcessing
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {work.status}
                        {work.unresolved ? ' · UNRESOLVED (7+ Days)' : ''}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                        <CalendarClock className="w-3 h-3" />
                        Work Scheduled: {work.workDate} · {work.expectedArrivalTime}
                      </span>
                      <span className="font-mono tabular-nums text-slate-500">
                        Added: {work.assignedDate} · Daily Check: {work.dailyConfirmations}/7
                      </span>
                      {work.adminSelectedForWork && (
                        <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                          Selected by Admin (5:00 PM Slip Queue)
                        </span>
                      )}
                    </div>
                  </div>

                  {work.previousRecordId && (
                    <div className="text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 px-3 py-2 rounded-lg">
                      Linked Previous Rejected Record:{' '}
                      <span className="font-mono font-semibold text-red-600 dark:text-red-400">
                        {work.previousRecordId}
                      </span>
                      {work.previousRejectedSummary ? ` — ${work.previousRejectedSummary}` : ''}
                    </div>
                  )}

                  {isRejected ? (
                    <div className="text-xs bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="text-red-700 dark:text-red-300 font-semibold">
                        <span>Rejection Reason: </span>
                        <span>
                          {resolveRejectionReason(
                            work.rejectionReason || work.verificationNote || work.previousRejectedSummary
                          ).text || 'Reason not written yet — click Add Reason'}
                        </span>
                      </div>
                      {canEditStatus && (
                        <button
                          type="button"
                          onClick={() => {
                            setRejectReasonInput(
                              work.rejectionReason || work.verificationNote || ''
                            );
                            setRejectReasonModal({
                              mode: 'edit_only',
                              workIds: [work.id],
                              title: `Rejection Reason — ${work.personName} (${work.id})`,
                            });
                          }}
                          className="px-2.5 py-1 text-[11px] font-medium rounded border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/60"
                        >
                          {work.rejectionReason || work.verificationNote ? 'Edit Reason' : 'Write Reason'}
                        </button>
                      )}
                    </div>
                  ) : (
                    work.verificationNote &&
                    !isVerificationPending &&
                    !isProcessing && (
                      <div className="text-xs bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
                        <span className="font-semibold">Latest Status Note:</span>{' '}
                        <span>{work.verificationNote}</span>
                      </div>
                    )
                  )}

                  {work.verificationHistory && work.verificationHistory.length > 0 && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1 bg-slate-50/70 dark:bg-slate-950/50 rounded-lg px-3 py-2">
                      <div className="font-semibold text-slate-600 dark:text-slate-300">
                        Verification &amp; Progress History
                      </div>
                      {work.verificationHistory.slice(0, 3).map((h, hIdx) => {
                        const isHistRejected = h.decision === 'Rejected';
                        const isHistCompleted = h.decision === 'Processed';
                        const displayHistNote = isHistRejected
                          ? resolveRejectionReason(h.note).text
                          : isHistCompleted
                            ? resolveCompletedReason(h.note)
                            : h.note;
                        return (
                          <div key={hIdx} className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`font-semibold ${
                                isHistRejected
                                  ? 'text-red-600 dark:text-red-400'
                                  : isHistCompleted
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              [{isHistCompleted ? 'Completed' : h.decision}]
                            </span>
                            <span
                              className={
                                isHistRejected
                                  ? 'text-red-600 dark:text-red-400 font-medium'
                                  : isHistCompleted
                                    ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                    : ''
                              }
                            >
                              {displayHistNote}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              ({h.byName} · {new Date(h.at).toLocaleString()})
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {work.dateHistory.length > 1 && (
                    <div className="text-xs text-slate-500 font-mono">
                      Date History: {work.dateHistory.map((d) => d.date).join(' -> ')}
                    </div>
                  )}

                  {/* Verification Pending / Processing Action Panel */}
                  {(isVerificationPending || isProcessing) && (
                    <div className="border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/20 rounded-xl p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor={`vnote-${work.id}`}
                          className="text-xs font-bold text-slate-800 dark:text-slate-100"
                        >
                          {isVerificationPending
                            ? 'Rejection Reason / Progress Note (Required for Rejected; type TR for Technical Reason)'
                            : 'Validation / Processing Progress Note'}
                        </label>
                        {canEditStatus && (
                          <button
                            type="button"
                            onClick={() => {
                              setVerificationDrafts((prev) => ({ ...prev, [work.id]: 'TR' }));
                              setCardInlineError((prev) => ({ ...prev, [work.id]: '' }));
                            }}
                            className="px-2 py-0.5 text-[11px] font-semibold rounded border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/70"
                          >
                            TR → Technical Reason
                          </button>
                        )}
                      </div>

                      <textarea
                        id={`vnote-${work.id}`}
                        rows={2}
                        value={draftNote}
                        onChange={(e) => {
                          setVerificationDrafts((prev) => ({ ...prev, [work.id]: e.target.value }));
                          if (cardInlineError[work.id]) {
                            setCardInlineError((prev) => ({ ...prev, [work.id]: '' }));
                          }
                        }}
                        placeholder="Write Rejection Reason (type TR for Technical Reason) or optional Completed note..."
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />

                      {(draftNote.trim().toUpperCase() === 'TR' || draftNote.trim() === 'टीआर') && (
                        <div className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                          TR = Technical Reason
                        </div>
                      )}

                      {cardInlineError[work.id] && (
                        <div className="text-xs text-red-600 dark:text-red-400 font-medium">
                          {cardInlineError[work.id]}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        {canEditStatus ? (
                          <>
                            <button
                              type="button"
                              disabled={decisionBusyId === work.id}
                              onClick={() => handleVerificationDecision(work, 'Rejected')}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 flex items-center gap-1"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Rejected (→ Rejected Work)
                            </button>

                            {isVerificationPending ? (
                              <button
                                type="button"
                                disabled={decisionBusyId === work.id}
                                onClick={() => handleVerificationDecision(work, 'Processing')}
                                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
                              >
                                Pending / Validation (→ Hold in Processing)
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={decisionBusyId === work.id}
                                onClick={() => handleVerificationDecision(work, 'NOTE_ONLY')}
                                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                              >
                                Save Progress Note
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={decisionBusyId === work.id}
                              onClick={() => handleVerificationDecision(work, 'Processed')}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 flex items-center gap-1"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {decisionBusyId === work.id
                                ? 'Compressing & Saving...'
                                : 'Processed (Complete Work)'}
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={decisionBusyId === work.id}
                            onClick={() => handleVerificationDecision(work, 'NOTE_ONLY')}
                            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-blue-600 text-white disabled:opacity-50"
                          >
                            Save Current Update for Verification
                          </button>
                        )}
                      </div>
                      {canEditStatus && work.slipPhotoUrl && (
                        <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={deleteSlipOnComplete}
                            onChange={(e) => setDeleteSlipOnComplete(e.target.checked)}
                          />
                          <span>
                            Match &amp; delete slip photo automatically when marking Completed (saves
                            storage)
                          </span>
                        </label>
                      )}
                    </div>
                  )}

                  {work.detailPhotos && work.detailPhotos.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                      <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                        <ImageIcon className="w-3.5 h-3.5" />
                        Work Detail Photos ({work.detailPhotos.length})
                      </div>
                      <div className="flex flex-wrap gap-3">
                        {work.detailPhotos.map((photo: WorkDetailPhoto) => (
                          <button
                            key={photo.id}
                            type="button"
                            onClick={() =>
                              setPreviewPhoto({
                                url: photo.url,
                                title: photo.caption || `${work.personName} (${work.id})`,
                                meta: `Uploaded by ${photo.uploadedByName} (${photo.uploadedById})`,
                              })
                            }
                            className="group text-left border border-slate-200 dark:border-slate-700 rounded-lg p-1.5 bg-slate-50 dark:bg-slate-800/50 hover:border-blue-500 transition-colors max-w-[160px]"
                          >
                            <img
                              src={photo.url}
                              alt={photo.caption || 'Work detail photo'}
                              referrerPolicy="no-referrer"
                              className="w-28 h-20 object-cover rounded"
                            />
                            {photo.caption && (
                              <div className="text-[11px] font-medium text-slate-700 dark:text-slate-200 truncate mt-1">
                                {photo.caption}
                              </div>
                            )}
                            <div className="text-[10px] text-slate-500 truncate">
                              By {photo.uploadedByName}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {(work.eidNumber ||
                    work.sidNumber ||
                    work.slipPhotoUrl ||
                    work.slipPhotoDeletedAfterMatch) && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                          <FileCheck2 className="w-3.5 h-3.5" />
                          Acknowledgement Slip &amp; EID / SID Details
                        </div>
                        {canEditStatus && work.slipPhotoUrl && (
                          <button
                            type="button"
                            disabled={slipDeleteBusyId === work.id}
                            onClick={() => handleMatchAndDeleteSlipOnCard(work)}
                            className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                            {slipDeleteBusyId === work.id
                              ? 'Deleting Slip...'
                              : 'Match & Delete Slip'}
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
                        <span>EID: {work.eidNumber || '—'}</span>
                        <span>SID: {work.sidNumber || '—'}</span>
                        <span>
                          Date &amp; Time: {work.slipDate || '—'} {work.slipTime || ''}
                        </span>
                        {work.slipUploadedByName && (
                          <span className="font-sans text-slate-500">
                            Uploaded by {work.slipUploadedByName}
                          </span>
                        )}
                      </div>
                      {work.slipPhotoUrl ? (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewPhoto({
                              url: work.slipPhotoUrl!,
                              title: `Acknowledgement Slip — ${work.personName} (${work.id})`,
                              meta: `EID: ${work.eidNumber || '—'} · SID: ${work.sidNumber || '—'} · ${work.slipDate || ''} ${work.slipTime || ''}`,
                            })
                          }
                          className="border border-slate-200 dark:border-slate-700 rounded-2xl p-1.5 bg-slate-50 dark:bg-slate-800/50 hover:border-blue-500 inline-flex items-center gap-2.5 text-xs"
                        >
                          <img
                            src={work.slipPhotoUrl}
                            alt={`Slip for ${work.personName}`}
                            referrerPolicy="no-referrer"
                            className="w-28 h-20 object-contain rounded-2xl"
                          />
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            View / Match Rounded Slip Photo
                          </span>
                        </button>
                      ) : (
                        work.slipPhotoDeletedAfterMatch && (
                          <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Slip Matched &amp; Photo Deleted by{' '}
                              {work.slipMatchedByName || 'Processor'} (EID / SID Preserved)
                            </span>
                          </div>
                        )
                      )}
                    </div>
                  )}

                  {work.photoOriginalUrl && (
                    <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewPhoto({
                              url: work.photoOriginalUrl!,
                              title: `AI Photo Match — ${work.personName}`,
                              meta: work.photoMatchNotes,
                            })
                          }
                          className="rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700"
                        >
                          <img
                            src={work.photoOriginalUrl}
                            alt="Original work capture"
                            referrerPolicy="no-referrer"
                            className="w-16 h-16 object-cover"
                          />
                        </button>
                        {work.photoBwUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewPhoto({
                                url: work.photoBwUrl!,
                                title: `B&W Archival Copy — ${work.personName}`,
                                meta: work.photoMatchNotes,
                              })
                            }
                            className="rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700"
                          >
                            <img
                              src={work.photoBwUrl}
                              alt="Black and white archival copy"
                              referrerPolicy="no-referrer"
                              className="w-16 h-16 object-cover"
                            />
                          </button>
                        )}
                      </div>
                      <div className="text-xs space-y-0.5 max-w-lg">
                        <div className="font-semibold">
                          AI Photo Match: {work.photoMatchResult} ({work.photoMatchConfidence}%)
                        </div>
                        <p className="text-slate-500 dark:text-slate-400">{work.photoMatchNotes}</p>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-2">
                      {canEditStatus ? (
                        <select
                          aria-label={`Change status for ${work.id}`}
                          value={work.status}
                          onChange={(e) =>
                            handleStatusChange(work, e.target.value as WorkStatus)
                          }
                          className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          {ALL_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {st === 'Completed'
                                ? 'Processed / Completed (Store Name & Photo)'
                                : st}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-xs text-slate-400">
                          Status edits require Admin permission
                        </span>
                      )}

                      {canEditStatus && work.status === 'Today' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(work, 'Pending')}
                          className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1"
                        >
                          <ArrowRight className="w-3 h-3" />
                          Move to Pending
                        </button>
                      )}

                      {canEditStatus && (work.status === 'Today' || work.status === 'Pending') && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(work, 'Verification Pending')}
                          className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center gap-1"
                        >
                          <ArrowRight className="w-3 h-3" />
                          Verification Pending
                        </button>
                      )}

                      {isAdmin && (
                        <input
                          type="date"
                          aria-label={`Change date for ${work.id}`}
                          value={work.workDate}
                          onChange={(e) => handleDateChange(work.id, e.target.value)}
                          className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setAttachDraftPhotos([]);
                          setAttachPhotoWork(work);
                        }}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        Attach Photo
                      </button>

                      <button
                        type="button"
                        onClick={() => setPhotoMatchWork(work)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        AI Photo Match
                      </button>

                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => handleSelectForWork5Pm(work)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-lg border flex items-center gap-1.5 ${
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
                          {work.adminSelectedForWork ? 'Selected (5 PM)' : 'Select Work'}
                        </button>
                      )}

                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => handleDailyConfirm(work, work.status)}
                          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          Daily Confirm ({work.dailyConfirmations}/7)
                        </button>
                      )}

                      {canEditStatus && !isVerificationPending && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(work, 'Completed')}
                          className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800"
                        >
                          Processed (Complete Work)
                        </button>
                      )}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}

      {/* Assign / Send Work Details Modal */}
      <AnimatePresence>
        {showAssignModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">
                  {isAdmin ? 'Assign / Add New Work' : 'Send Work Details to Work Queue'}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setAssignFormError('');
                    setShowAssignModal(false);
                  }}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {assignFormError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{assignFormError}</span>
                </div>
              )}
              <form onSubmit={handleAssignSubmit} className="space-y-3">
                {/* 1. Primary Category Selector: New / Update / Other */}
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                      1. Select Application / Work Type *
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['New', 'Update', 'Other'] as WorkServiceCategory[]).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            setServiceCategory(cat);
                            setAssignFormError('');
                          }}
                          className={`py-2 px-3 text-xs font-semibold rounded-lg border transition-colors ${
                            serviceCategory === cat
                              ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Update Sub-Type Selector */}
                  {serviceCategory === 'Update' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                        2. Select Update Option *
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            'Biometric Update',
                            'Name Update',
                            'Date of Birth Update',
                          ] as WorkUpdateSubType[]
                        ).map((sub) => (
                          <button
                            key={sub}
                            type="button"
                            onClick={() => {
                              setUpdateSubType(sub);
                              setAssignFormError('');
                            }}
                            className={`py-2 px-2 text-[11px] font-semibold rounded-lg border transition-colors ${
                              updateSubType === sub
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {sub}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Other Custom Input */}
                  {serviceCategory === 'Other' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        Write Custom Work / Service Type *
                      </label>
                      <input
                        type="text"
                        required
                        value={customServiceType}
                        onChange={(e) => setCustomServiceType(e.target.value)}
                        placeholder="Type work name manually (e.g., Address Update, Mobile Link...)"
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                  )}
                </div>

                {/* Conditional Fields Based on Selection */}
                {serviceCategory === 'Update' && updateSubType === 'Name Update' ? (
                  <div className="space-y-3">
                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          New Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={newName}
                          onChange={(e) => setNewName(e.target.value)}
                          placeholder="Enter New Name"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-500 mb-1">
                          Father&apos;s Name (Optional)
                        </label>
                        <input
                          type="text"
                          value={fatherName}
                          onChange={(e) => setFatherName(e.target.value)}
                          placeholder="Father's Name (Optional)"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-500 mb-1">
                          Mother&apos;s Name (Optional)
                        </label>
                        <input
                          type="text"
                          value={motherName}
                          onChange={(e) => setMotherName(e.target.value)}
                          placeholder="Mother's Name (Optional)"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-500 mb-1">
                          Address (Optional)
                        </label>
                        <input
                          type="text"
                          value={address}
                          onChange={(e) => setAddress(e.target.value)}
                          placeholder="Full Address (Optional)"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                    </div>
                  </div>
                ) : serviceCategory === 'Update' && updateSubType === 'Date of Birth Update' ? (
                  <div className="space-y-3">
                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Applicant Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={personName}
                          onChange={(e) => setPersonName(e.target.value)}
                          placeholder="Applicant Full Name"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          New Date of Birth *
                        </label>
                        <input
                          type="date"
                          required
                          value={newDob}
                          onChange={(e) => setNewDob(e.target.value)}
                          className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-500 mb-1">
                          Father&apos;s Name (Optional)
                        </label>
                        <input
                          type="text"
                          value={fatherName}
                          onChange={(e) => setFatherName(e.target.value)}
                          placeholder="Father's Name (Optional)"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-500 mb-1">
                          Mother&apos;s Name (Optional)
                        </label>
                        <input
                          type="text"
                          value={motherName}
                          onChange={(e) => setMotherName(e.target.value)}
                          placeholder="Mother's Name (Optional)"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        Address (Optional)
                      </label>
                      <input
                        type="text"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="Address (Optional)"
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                  </div>
                ) : serviceCategory === 'New' ? (
                  <div className="space-y-3">
                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Applicant Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={personName}
                          onChange={(e) => setPersonName(e.target.value)}
                          placeholder="Applicant Full Name"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Date of Birth *
                        </label>
                        <input
                          type="date"
                          required
                          value={newDob}
                          onChange={(e) => setNewDob(e.target.value)}
                          className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Father&apos;s Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={fatherName}
                          onChange={(e) => setFatherName(e.target.value)}
                          placeholder="Father's Name"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Mother&apos;s Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={motherName}
                          onChange={(e) => setMotherName(e.target.value)}
                          placeholder="Mother's Name"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Address *
                      </label>
                      <input
                        type="text"
                        required
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="Full Address"
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Applicant Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={personName}
                          onChange={(e) => setPersonName(e.target.value)}
                          placeholder="Applicant Full Name"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-500 mb-1">
                          Father&apos;s Name (Optional)
                        </label>
                        <input
                          type="text"
                          value={fatherName}
                          onChange={(e) => setFatherName(e.target.value)}
                          placeholder="Father's Name (Optional)"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        Address (Optional)
                      </label>
                      <input
                        type="text"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="Address (Optional)"
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">
                    Additional Notes / Work Details (Optional)
                  </label>
                  <textarea
                    rows={2}
                    value={workDetails}
                    onChange={(e) => setWorkDetails(e.target.value)}
                    placeholder="Any extra notes, mobile number, or instructions..."
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      Work Date (Kab Kaam Hoga)
                    </label>
                    <input
                      type="date"
                      required
                      value={workDate}
                      onChange={(e) => setWorkDate(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      Work Time
                    </label>
                    <input
                      type="time"
                      value={expectedArrivalTime}
                      onChange={(e) => setExpectedArrivalTime(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      Queue Category
                    </label>
                    <select
                      value={assignStatus}
                      onChange={(e) => setAssignStatus(e.target.value as WorkStatus | 'AUTO')}
                      className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="AUTO">Auto (By Work Date)</option>
                      {(isAdmin
                        ? ALL_STATUSES.filter((s) => s !== 'Completed' && s !== 'Processing')
                        : (['Today', 'Tomorrow', 'Upcoming', 'Pending', 'Verification Pending'] as WorkStatus[])
                      ).map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Work Detail Photos Section — MANDATORY */}
                <div
                  className={`border rounded-lg p-3 space-y-2.5 ${
                    assignFormError && draftPhotos.length === 0
                      ? 'border-red-400 bg-red-50/40 dark:bg-red-950/20 dark:border-red-800'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-blue-600" />
                      Photo Upload (Required *)
                      <span className="text-[11px] font-medium text-red-600 dark:text-red-400">
                        {draftPhotos.length === 0 ? '· Min 1 Photo' : `· ${draftPhotos.length}/6 Added`}
                      </span>
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          cameraActive && cameraTarget === 'create'
                            ? capturePhotoFromCamera()
                            : startCamera('create')
                        }
                        className="px-2.5 py-1 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 flex items-center gap-1"
                      >
                        <Camera className="w-3 h-3" />
                        {cameraActive && cameraTarget === 'create' ? 'Snap' : 'Camera'}
                      </button>
                      <label className="cursor-pointer px-2.5 py-1 text-xs font-medium rounded bg-blue-600 text-white hover:bg-blue-700 flex items-center gap-1">
                        <Upload className="w-3 h-3" />
                        Add Photo *
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={async (e) => {
                            const files = Array.from(e.target.files || []).slice(
                              0,
                              Math.max(0, 6 - draftPhotos.length)
                            );
                            const loaded: Array<{ dataUrl: string; caption: string }> = [];
                            for (const f of files) {
                              loaded.push({ dataUrl: await readFileAsDataUrl(f), caption: '' });
                            }
                            setDraftPhotos((prev) => [...prev, ...loaded].slice(0, 6));
                            setAssignFormError('');
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Uploading or capturing at least 1 document/applicant photo is mandatory (Max 6).
                  </p>

                  {cameraActive && cameraTarget === 'create' && (
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      className="w-full h-36 object-cover rounded-lg bg-black"
                    />
                  )}

                  {draftPhotos.length > 0 && (
                    <div className="grid sm:grid-cols-2 gap-2">
                      {draftPhotos.map((p, idx) => (
                        <div
                          key={idx}
                          className="flex items-center gap-2 p-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50"
                        >
                          <img
                            src={p.dataUrl}
                            alt={`Detail ${idx + 1}`}
                            className="w-12 h-12 object-cover rounded shrink-0"
                          />
                          <input
                            type="text"
                            value={p.caption}
                            onChange={(e) =>
                              setDraftPhotos((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, caption: e.target.value } : item
                                )
                              )
                            }
                            placeholder="Photo caption..."
                            className="flex-1 min-w-0 px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setDraftPhotos((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label="Remove photo"
                            className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {isAdmin && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        Assignment Target
                      </label>
                      <div className="flex gap-2">
                        {(['single', 'multiple', 'all'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setTargetMode(m)}
                            className={`px-3 py-1.5 text-xs font-medium rounded-lg border ${
                              targetMode === m
                                ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600'
                                : 'border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            {m === 'single'
                              ? 'Single Agent'
                              : m === 'multiple'
                                ? 'Multiple Agents'
                                : 'All Agents'}
                          </button>
                        ))}
                      </div>
                    </div>

                    {targetMode !== 'all' && (
                      <div>
                        <label className="block text-xs font-medium text-slate-500 mb-1">
                          Assign To (Required — Unassigned Work Disabled)
                        </label>
                        <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-2 max-h-36 overflow-y-auto space-y-1">
                          {activeAgentDirectory.length === 0 && (
                            <p className="text-[11px] text-amber-600 dark:text-amber-400 px-1 pb-1">
                              No active Agents yet — you can assign to yourself (Admin) or add an Agent in Agents &amp; Appeals.
                            </p>
                          )}
                          {[
                            ...activeAgentDirectory,
                            { id: currentUser.id, name: `${currentUser.name} (Self Admin)`, role: 'admin', status: 'active' },
                          ].map((a) => {
                            const checked = selectedAgentIds.includes(a.id);
                            return (
                              <label key={a.id} className="flex items-center gap-2 text-xs p-1 cursor-pointer">
                                <input
                                  type={targetMode === 'single' ? 'radio' : 'checkbox'}
                                  name="agentTarget"
                                  checked={checked}
                                  onChange={() => {
                                    if (targetMode === 'single') {
                                      setSelectedAgentIds([a.id]);
                                    } else {
                                      setSelectedAgentIds((prev) =>
                                        prev.includes(a.id)
                                          ? prev.filter((id) => id !== a.id)
                                          : [...prev, a.id]
                                      );
                                    }
                                  }}
                                />
                                <span>
                                  {a.name} (<span className="font-mono">{a.id}</span>)
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {rejectedWorks.length > 0 && (
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                        <label className="block text-xs font-medium text-slate-500">
                          Link Previous Rejected Record (Optional for Re-submitted Work)
                        </label>
                        <select
                          value={previousRecordId}
                          onChange={(e) => {
                            setPreviousRecordId(e.target.value);
                            const found = rejectedWorks.find((r) => r.id === e.target.value);
                            if (found) {
                              setPreviousRejectedSummary(
                                `Previously rejected on ${found.workDate} (${found.personName})`
                              );
                              setAssignStatus('Re-submitted');
                            }
                          }}
                          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="">None</option>
                          {rejectedWorks.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.id} — {r.personName} ({r.workDate})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </>
                )}

                <button
                  type="submit"
                  disabled={
                    submittingWork ||
                    (isAdmin &&
                      ((targetMode === 'all' && activeAgentDirectory.length === 0) ||
                        (targetMode !== 'all' && selectedAgentIds.length === 0)))
                  }
                  className="w-full py-2.5 px-4 text-sm font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg disabled:opacity-50"
                >
                  {submittingWork
                    ? 'Saving Work Details...'
                    : isAdmin
                      ? 'Create & Assign Work'
                      : 'Send Work Details & Photo'}
                </button>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* PROCESS Confirmation Popup (§10) */}
      <AnimatePresence>
        {processConfirmWork && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              onSubmit={confirmProcessWord}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-4"
            >
              <h3 className="text-lg font-bold">Processing Confirmation Required</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Type the exact word <span className="font-mono font-bold">PROCESS</span> to transition
                work <span className="font-mono">{processConfirmWork.workId}</span> to Processing. Any
                other input will cancel the status change.
              </p>
              <input
                type="text"
                autoFocus
                required
                value={processInputWord}
                onChange={(e) => setProcessInputWord(e.target.value)}
                placeholder="Type PROCESS"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setProcessConfirmWork(null)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
                >
                  Confirm Status
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* AI Photo Matching Modal (§12) */}
      <AnimatePresence>
        {photoMatchWork && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">
                  AI Photo Matching — {photoMatchWork.personName} ({photoMatchWork.id})
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setPhotoMatchWork(null);
                  }}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-500">
                Capture or upload a live photo and compare against a reference photo. Original photo,
                automatic Black &amp; White archival copy, and Match Result are attached together. Low
                confidence or mismatches require manual review.
              </p>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2">
                  <div className="text-xs font-semibold">1. Reference Photo</div>
                  <label className="block cursor-pointer px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-center hover:bg-slate-50 dark:hover:bg-slate-800">
                    <Upload className="w-3.5 h-3.5 inline mr-1.5" />
                    Upload Reference Image
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (f) setRefPhotoDataUrl(await readFileAsDataUrl(f));
                      }}
                    />
                  </label>
                  {refPhotoDataUrl && (
                    <img
                      src={refPhotoDataUrl}
                      alt="Reference preview"
                      className="w-full h-40 object-cover rounded-lg"
                    />
                  )}
                </div>

                <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2">
                  <div className="text-xs font-semibold">2. Captured / Live Photo</div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        cameraActive && cameraTarget === 'match'
                          ? capturePhotoFromCamera()
                          : startCamera('match')
                      }
                      className="flex-1 px-2.5 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 text-white"
                    >
                      <Camera className="w-3.5 h-3.5 inline mr-1" />
                      {cameraActive && cameraTarget === 'match' ? 'Snap Photo' : 'Use Camera'}
                    </button>
                    <label className="flex-1 cursor-pointer px-2.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-center">
                      Upload
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (f) setCapPhotoDataUrl(await readFileAsDataUrl(f));
                        }}
                      />
                    </label>
                  </div>
                  {cameraActive && cameraTarget === 'match' && (
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      className="w-full h-40 object-cover rounded-lg bg-black"
                    />
                  )}
                  {!(cameraActive && cameraTarget === 'match') && capPhotoDataUrl && (
                    <img
                      src={capPhotoDataUrl}
                      alt="Captured preview"
                      className="w-full h-40 object-cover rounded-lg"
                    />
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={matchingBusy || !refPhotoDataUrl || !capPhotoDataUrl}
                onClick={runAiPhotoMatch}
                className="w-full py-2.5 px-4 text-sm font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg disabled:opacity-50"
              >
                {matchingBusy
                  ? 'Running AI Comparison & Generating B&W Copy...'
                  : 'Verify Photo & Attach Original + B&W'}
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Attach Work Detail Photo Modal */}
      <AnimatePresence>
        {attachPhotoWork && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              onSubmit={handleAttachPhotosSubmit}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold">
                  Attach Detail Photo(s) — {attachPhotoWork.personName} ({attachPhotoWork.id})
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setAttachPhotoWork(null);
                  }}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    cameraActive && cameraTarget === 'attach'
                      ? capturePhotoFromCamera()
                      : startCamera('attach')
                  }
                  className="flex-1 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 flex items-center justify-center gap-1.5"
                >
                  <Camera className="w-3.5 h-3.5" />
                  {cameraActive && cameraTarget === 'attach' ? 'Snap Photo' : 'Use Camera'}
                </button>
                <label className="flex-1 cursor-pointer px-3 py-2 text-xs font-medium rounded-lg bg-slate-100 dark:bg-slate-800 text-center flex items-center justify-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" />
                  Choose Photo(s)
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={async (e) => {
                      const files = Array.from(e.target.files || []).slice(
                        0,
                        Math.max(0, 6 - attachDraftPhotos.length)
                      );
                      const loaded: Array<{ dataUrl: string; caption: string }> = [];
                      for (const f of files) {
                        loaded.push({ dataUrl: await readFileAsDataUrl(f), caption: '' });
                      }
                      setAttachDraftPhotos((prev) => [...prev, ...loaded].slice(0, 6));
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {cameraActive && cameraTarget === 'attach' && (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  className="w-full h-44 object-cover rounded-lg bg-black"
                />
              )}

              {attachDraftPhotos.length > 0 && (
                <div className="space-y-2">
                  {attachDraftPhotos.map((p, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 dark:border-slate-700"
                    >
                      <img
                        src={p.dataUrl}
                        alt={`Upload ${idx + 1}`}
                        className="w-14 h-14 object-cover rounded shrink-0"
                      />
                      <input
                        type="text"
                        value={p.caption}
                        onChange={(e) =>
                          setAttachDraftPhotos((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, caption: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Photo note / caption (optional)"
                        className="flex-1 px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setAttachDraftPhotos((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="p-1 text-red-500"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <button
                type="submit"
                disabled={attachingPhotos || attachDraftPhotos.length === 0}
                className="w-full py-2.5 px-4 text-sm font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg disabled:opacity-50"
              >
                {attachingPhotos ? 'Uploading Photo(s)...' : 'Save Photo(s) to Work Details'}
              </button>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Required Rejection Reason Modal (supports TR -> Technical Reason in Red) */}
      <AnimatePresence>
        {rejectReasonModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              onSubmit={submitRejectReasonModal}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-red-600 dark:text-red-400">
                    {rejectReasonModal.title}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Write why this work is rejected. Typing <strong className="text-red-600">TR</strong>{' '}
                    automatically records <strong className="text-red-600">Technical Reason</strong> in red.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRejectReasonModal(null)}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setRejectReasonInput('TR')}
                  className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/70"
                >
                  TR (Technical Reason)
                </button>
                {['Document Mismatch', 'Incomplete Photo / Blur', 'Wrong Details'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRejectReasonInput(preset)}
                    className="px-2.5 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  Rejection Reason (Required)
                </label>
                <textarea
                  required
                  rows={3}
                  value={rejectReasonInput}
                  onChange={(e) => setRejectReasonInput(e.target.value)}
                  placeholder="Type TR for Technical Reason, or enter exact rejection reason..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-slate-950 text-red-700 dark:text-red-300"
                />
                {rejectReasonInput.trim() && (
                  <div className="mt-1.5 text-xs font-semibold text-red-600 dark:text-red-400">
                    Saved Display: {resolveRejectionReason(rejectReasonInput).text}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectReasonModal(null)}
                  className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={rejectReasonSubmitting || !rejectReasonInput.trim()}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {rejectReasonSubmitting ? 'Saving...' : 'Save Rejection Reason'}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Photo Details Preview Lightbox */}
      <AnimatePresence>
        {previewPhoto && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setPreviewPhoto(null)}
            className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-slate-900 rounded-xl max-w-2xl w-full p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold">{previewPhoto.title}</div>
                  {previewPhoto.meta && (
                    <div className="text-xs text-slate-500">{previewPhoto.meta}</div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewPhoto(null)}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <img
                src={previewPhoto.url}
                alt={previewPhoto.title}
                className="w-full max-h-[70vh] object-contain rounded-lg bg-slate-100 dark:bg-slate-950"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
