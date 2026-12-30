import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Download,
  Globe,
  HardDrive,
  KeyRound,
  Languages,
  Mail,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  AlarmReminder,
  CallSupportRequest,
  Notice,
  NotificationItem,
  PublicUser,
  RegistrationRequest,
  SupportedLanguage,
  SuspensionAppeal,
  UserDeletePreview,
  UserRole,
} from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';
import {
  connectGmailWithGoogle,
  getGmailAccessToken,
  sendEmailViaGmail,
} from '../lib/gmailClient.ts';
import { SUPPORTED_LANGUAGES } from '../lib/i18n.ts';
import {
  clearLocalVault,
  getVaultStats,
  saveVaultSnapshot,
} from '../lib/localVault.ts';
import { playSound } from '../lib/soundEffects.ts';

interface UtilitiesAndAdminViewProps {
  activeSection: 'notices' | 'clock' | 'notifications' | 'admin_users' | 'settings';
  currentUser: PublicUser;
  users: Array<PublicUser | { id: string; name: string; role: string; status: string; language: SupportedLanguage }>;
  registrationRequests: RegistrationRequest[];
  notifications: NotificationItem[];
  onRefreshAll: () => Promise<void>;
  onUpdateCurrentUser: (u: PublicUser) => void;
}

function playAlarmTone() {
  playSound('alarm');
}

export const UtilitiesAndAdminView: React.FC<UtilitiesAndAdminViewProps> = ({
  activeSection,
  currentUser,
  users,
  registrationRequests,
  notifications,
  onRefreshAll,
  onUpdateCurrentUser,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Notices state
  const [notices, setNotices] = useState<Notice[]>([]);
  const [ntTitle, setNtTitle] = useState('');
  const [ntContent, setNtContent] = useState('');
  const [ntPriority, setNtPriority] = useState<'normal' | 'important' | 'urgent'>('normal');
  const [ntTargetType, setNtTargetType] = useState<'all' | 'selected'>('all');
  const [ntSelectedAgents, setNtSelectedAgents] = useState<string[]>([]);
  const [ntStart, setNtStart] = useState(new Date().toISOString().slice(0, 10));
  const [ntExpiry, setNtExpiry] = useState(
    new Date(Date.now() + 86400000 * 7).toISOString().slice(0, 10)
  );
  const [ntAttachUrl, setNtAttachUrl] = useState('');
  const [ntAttachName, setNtAttachName] = useState('');
  const [translatedNotices, setTranslatedNotices] = useState<
    Record<string, { title: string; content: string; lang: string }>
  >({});

  // Clock & Alarm state
  const [istNow, setIstNow] = useState(new Date());
  const [alarms, setAlarms] = useState<AlarmReminder[]>([]);
  const [alarmTitle, setAlarmTitle] = useState('');
  const [alarmTime, setAlarmTime] = useState('09:00');
  const [alarmFreq, setAlarmFreq] = useState<AlarmReminder['frequency']>('daily');
  const [ringingAlarm, setRingingAlarm] = useState<AlarmReminder | null>(null);

  // Admin Users / Appeals / Call Support state
  const [createRole, setCreateRole] = useState<UserRole>('agent');
  const [newAgentName, setNewAgentName] = useState('');
  const [newAgentEmail, setNewAgentEmail] = useState('');
  const [newAgentMobile, setNewAgentMobile] = useState('');
  const [newAgentLang, setNewAgentLang] = useState<SupportedLanguage>('English');
  const [newAgentPwd, setNewAgentPwd] = useState('');
  const [verificationInvite, setVerificationInvite] = useState<{
    agentId: string;
    name: string;
    email: string;
    code: string;
    portalUrl: string;
    subject: string;
    body: string;
  } | null>(null);
  const [verifyCodeInput, setVerifyCodeInput] = useState('');
  const [verifyingCodeBusy, setVerifyingCodeBusy] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [confirmGmailInvite, setConfirmGmailInvite] = useState(false);
  const [sendingInviteGmail, setSendingInviteGmail] = useState(false);

  // Device Vault & Bulk Wipe state
  const [vaultStats, setVaultStats] = useState<{
    hasSnapshot: boolean;
    snapshotSavedAt: string | null;
    cachedFileCount: number;
    cachedBytes: number;
  } | null>(null);
  const [vaultBusy, setVaultBusy] = useState(false);
  const [bulkWipeModalOpen, setBulkWipeModalOpen] = useState(false);
  const [bulkWipeConfirmInput, setBulkWipeConfirmInput] = useState('');
  const [bulkWipeBusy, setBulkWipeBusy] = useState(false);

  // Notifications view filter & busy state
  const [notifView, setNotifView] = useState<'separated' | 'success' | 'failed'>('separated');
  const [notifBusy, setNotifBusy] = useState(false);

  const [appeals, setAppeals] = useState<SuspensionAppeal[]>([]);
  const [supportRequests, setSupportRequests] = useState<CallSupportRequest[]>([]);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<{
    id: string;
    name: string;
    email?: string;
    mode: 'delete' | 'permanent';
  } | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [deletePreview, setDeletePreview] = useState<UserDeletePreview | null>(null);
  const [loadingDeletePreview, setLoadingDeletePreview] = useState(false);
  const [selectedDeleteCats, setSelectedDeleteCats] = useState<string[]>([]);

  useEffect(() => {
    if (!confirmDeleteTarget || confirmDeleteTarget.mode !== 'permanent') {
      setDeletePreview(null);
      setSelectedDeleteCats([]);
      return;
    }
    let cancelled = false;
    setLoadingDeletePreview(true);
    apiFetch<{ preview: UserDeletePreview }>(`/api/admin/users/${confirmDeleteTarget.id}/delete-preview`)
      .then((res) => {
        if (cancelled) return;
        setDeletePreview(res.preview);
        setSelectedDeleteCats(
          res.preview.items.filter((i) => i.defaultSelected).map((i) => i.key)
        );
      })
      .catch(() => {
        if (!cancelled) setDeletePreview(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingDeletePreview(false);
      });
    return () => {
      cancelled = true;
    };
  }, [confirmDeleteTarget]);

  const loadSectionData = async () => {
    try {
      if (activeSection === 'notices') {
        const res = await apiFetch<{ notices: Notice[] }>('/api/notices');
        setNotices(res.notices);
      } else if (activeSection === 'clock') {
        const res = await apiFetch<{ alarms: AlarmReminder[] }>('/api/alarms');
        setAlarms(res.alarms);
      } else if (activeSection === 'admin_users' && isAdmin) {
        const [res, vs] = await Promise.all([
          apiFetch<{
            appeals: SuspensionAppeal[];
            supportRequests: CallSupportRequest[];
          }>('/api/appeals'),
          getVaultStats(),
        ]);
        setAppeals(res.appeals);
        setSupportRequests(res.supportRequests);
        setVaultStats(vs);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadSectionData();
  }, [activeSection]);

  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date();
      setIstNow(now);
      const hhmm = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(now);
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);

      alarms.forEach((al) => {
        if (al.active && al.time === hhmm && al.lastTriggeredDate !== today) {
          setRingingAlarm(al);
          playAlarmTone();
          apiFetch(`/api/alarms/${al.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ lastTriggeredDate: today }),
          })
            .then(() => loadSectionData())
            .catch(() => {});
        }
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [alarms]);

  const createNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/notices', {
        method: 'POST',
        body: JSON.stringify({
          title: ntTitle,
          content: ntContent,
          priority: ntPriority,
          targetType: ntTargetType,
          targetAgentIds: ntSelectedAgents,
          startDate: ntStart,
          expiryDate: ntExpiry,
          attachmentDataUrl: ntAttachUrl || undefined,
          attachmentName: ntAttachName || undefined,
        }),
      });
      setNtTitle('');
      setNtContent('');
      setNtAttachUrl('');
      setNtAttachName('');
      setFeedback('Notice published.');
      await loadSectionData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create notice.');
    }
  };

  const translateNoticeForUser = async (notice: Notice) => {
    setError('');
    try {
      const [tTitle, tBody] = await Promise.all([
        apiFetch<{ translatedText: string }>('/api/ai/translate', {
          method: 'POST',
          body: JSON.stringify({
            text: notice.title,
            sourceLang: 'auto',
            targetLang: currentUser.language,
          }),
        }),
        apiFetch<{ translatedText: string }>('/api/ai/translate', {
          method: 'POST',
          body: JSON.stringify({
            text: notice.content,
            sourceLang: 'auto',
            targetLang: currentUser.language,
          }),
        }),
      ]);
      setTranslatedNotices((prev) => ({
        ...prev,
        [notice.id]: {
          title: tTitle.translatedText,
          content: tBody.translatedText,
          lang: currentUser.language,
        },
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Translation failed.');
    }
  };

  const markNoticeRead = async (id: string) => {
    await apiFetch(`/api/notices/${id}/read`, { method: 'POST' });
    await loadSectionData();
  };

  const deleteNotice = async (id: string) => {
    await apiFetch(`/api/notices/${id}`, { method: 'DELETE' });
    await loadSectionData();
  };

  const createAlarm = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/alarms', {
      method: 'POST',
      body: JSON.stringify({ title: alarmTitle, time: alarmTime, frequency: alarmFreq }),
    });
    setAlarmTitle('');
    await loadSectionData();
  };

  const handleRegistrationDecision = async (id: string, decision: 'approve' | 'reject') => {
    setError('');
    setFeedback('');
    try {
      const res = await apiFetch<{
        verificationLink?: string;
        verificationInvite?: {
          agentId: string;
          name: string;
          email: string;
          code: string;
          portalUrl: string;
          subject: string;
          body: string;
        };
      }>(`/api/admin/registrations/${id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      if (decision === 'approve' && res.verificationInvite) {
        setVerificationInvite(res.verificationInvite);
        setVerifyCodeInput('');
        setCopiedInvite(false);
        setFeedback(
          `Approved ${res.verificationInvite.agentId}! Email Verification Code: ${res.verificationInvite.code} — send the verification email below or share this code with the agent.`
        );
      } else {
        setFeedback(
          decision === 'approve'
            ? `Approved! Verification link dispatched (${res.verificationLink}).`
            : 'Registration request rejected.'
        );
      }
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleCreateAgentDirect = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      const res = await apiFetch<{
        agent: PublicUser;
        restoredFromDeleted?: boolean;
        verificationInvite?: {
          agentId: string;
          name: string;
          email: string;
          code: string;
          portalUrl: string;
          subject: string;
          body: string;
        } | null;
      }>('/api/admin/agents', {
        method: 'POST',
        body: JSON.stringify({
          name: newAgentName,
          email: newAgentEmail,
          mobile: newAgentMobile,
          language: newAgentLang,
          password: newAgentPwd,
          role: createRole,
        }),
      });
      setNewAgentName('');
      setNewAgentEmail('');
      setNewAgentMobile('');
      setNewAgentPwd('');
      if (res.verificationInvite) {
        setVerificationInvite(res.verificationInvite);
        setVerifyCodeInput('');
        setCopiedInvite(false);
      } else {
        setVerificationInvite(null);
      }
      setFeedback(
        res.agent.role === 'admin'
          ? `Secondary Admin ${res.agent.id} (${res.agent.name}) created & synced to Device Vault — ready to log in immediately!`
          : res.restoredFromDeleted
            ? `Agent ${res.agent.id} re-added & mobile verified — copy or send the Email Verification message below.`
            : `Agent ${res.agent.id} created (Mobile Verified). Copy or send the Email Verification message below.`
      );
      await onRefreshAll();
      setVaultStats(await getVaultStats());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Account creation failed.');
    }
  };

  const handleSyncVaultNow = async () => {
    setError('');
    setFeedback('');
    setVaultBusy(true);
    try {
      const res = await apiFetch<{ snapshot: unknown }>('/api/admin/vault-snapshot');
      await saveVaultSnapshot(res.snapshot);
      const vs = await getVaultStats();
      setVaultStats(vs);
      setFeedback('Portal accounts, works, notices, and records synced to your Browser Device Vault.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync Device Vault.');
    } finally {
      setVaultBusy(false);
    }
  };

  const handleExportVaultBackup = async () => {
    setError('');
    setVaultBusy(true);
    try {
      const res = await apiFetch<{ version: number; exportedAt: string; snapshot: unknown }>(
        '/api/admin/vault-snapshot'
      );
      const blob = new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dharma_portal_backup_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setFeedback('Full Portal Backup (.json) downloaded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download backup.');
    } finally {
      setVaultBusy(false);
    }
  };

  const handleImportVaultBackup = async (file: File) => {
    setError('');
    setFeedback('');
    setVaultBusy(true);
    try {
      const rawText = await file.text();
      const parsed = JSON.parse(rawText) as { snapshot?: Record<string, unknown> } & Record<string, unknown>;
      const snapshot = parsed.snapshot && typeof parsed.snapshot === 'object' ? parsed.snapshot : parsed;
      const res = await apiFetch<{
        ok: boolean;
        restoredUsers: number;
        restoredWorks: number;
        restoredFiles: number;
      }>('/api/admin/vault-restore', {
        method: 'POST',
        body: JSON.stringify({ snapshot }),
      });
      await saveVaultSnapshot(snapshot);
      setVaultStats(await getVaultStats());
      setFeedback(
        `Backup restored: ${res.restoredUsers} user(s), ${res.restoredWorks} work(s), ${res.restoredFiles} file record(s).`
      );
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid backup file or restore failed.');
    } finally {
      setVaultBusy(false);
    }
  };

  const handleBulkWipeConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    setBulkWipeBusy(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        removedUsers: number;
        removedWorks: number;
        removedFiles: number;
      }>('/api/admin/bulk-wipe', {
        method: 'POST',
        body: JSON.stringify({ confirmText: bulkWipeConfirmInput }),
      });
      await clearLocalVault();
      setVaultStats(await getVaultStats());
      setBulkWipeModalOpen(false);
      setBulkWipeConfirmInput('');
      setFeedback(
        `Bulk delete completed: Removed ${res.removedUsers} account(s), ${res.removedWorks} work(s)/archive(s), and ${res.removedFiles} file(s). Main Admin Panel (ADM00001) stayed completely safe.`
      );
      await loadSectionData();
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk delete failed.');
    } finally {
      setBulkWipeBusy(false);
    }
  };

  const handleSendInviteViaGmail = async () => {
    if (!verificationInvite) return;
    setError('');
    setFeedback('');
    setSendingInviteGmail(true);
    try {
      if (!getGmailAccessToken()) {
        await connectGmailWithGoogle();
      }
      const res = await sendEmailViaGmail({
        to: verificationInvite.email,
        subject: verificationInvite.subject,
        body: verificationInvite.body,
      });
      await apiFetch('/api/emails/log-sent', {
        method: 'POST',
        body: JSON.stringify({
          toEmail: verificationInvite.email,
          subject: verificationInvite.subject,
          body: verificationInvite.body,
          sentVia: 'gmail',
          messageId: res.messageId,
        }),
      }).catch(() => undefined);
      setConfirmGmailInvite(false);
      setFeedback(`Verification email sent directly via Gmail to ${verificationInvite.email}!`);
    } catch (err) {
      setConfirmGmailInvite(false);
      setError(err instanceof Error ? err.message : 'Failed to send verification email via Gmail.');
    } finally {
      setSendingInviteGmail(false);
    }
  };

  const openVerificationInvite = async (agentId: string) => {
    setError('');
    setFeedback('');
    try {
      const res = await apiFetch<{
        emailVerified: boolean;
        verificationInvite: {
          agentId: string;
          name: string;
          email: string;
          code: string;
          portalUrl: string;
          subject: string;
          body: string;
        } | null;
      }>(`/api/admin/agents/${agentId}/verification-invite`);
      if (res.emailVerified || !res.verificationInvite) {
        setFeedback(`Agent ${agentId} email is already verified.`);
        setVerificationInvite(null);
        return;
      }
      setVerificationInvite(res.verificationInvite);
      setVerifyCodeInput('');
      setCopiedInvite(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load verification invite.');
    }
  };

  const handleRegenerateCode = async (agentId: string) => {
    setError('');
    setFeedback('');
    try {
      const res = await apiFetch<{
        verificationInvite: {
          agentId: string;
          name: string;
          email: string;
          code: string;
          portalUrl: string;
          subject: string;
          body: string;
        };
      }>(`/api/admin/agents/${agentId}/regenerate-code`, { method: 'POST' });
      setVerificationInvite(res.verificationInvite);
      setVerifyCodeInput('');
      setCopiedInvite(false);
      setFeedback(`New verification code generated for ${agentId}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to regenerate code.');
    }
  };

  const handleVerifyCodeSide = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verificationInvite) return;
    setError('');
    setFeedback('');
    setVerifyingCodeBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; agent: PublicUser }>(
        `/api/admin/agents/${verificationInvite.agentId}/verify-code`,
        {
          method: 'POST',
          body: JSON.stringify({ code: verifyCodeInput }),
        }
      );
      setFeedback(
        `Matched! Agent ${res.agent.id} (${res.agent.name}) is now Email Verified & Active.`
      );
      setVerificationInvite(null);
      setVerifyCodeInput('');
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Code verification failed.');
    } finally {
      setVerifyingCodeBusy(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!verificationInvite) return;
    const text = `Subject: ${verificationInvite.subject}\n\n${verificationInvite.body}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2500);
    } catch {
      setFeedback('Email text is displayed — select and copy it manually.');
    }
  };

  const handleClearNotifications = async (scope: 'all' | 'success' | 'failed') => {
    setError('');
    setFeedback('');
    setNotifBusy(true);
    try {
      const res = await apiFetch<{ cleared: number }>(`/api/notifications?scope=${scope}`, {
        method: 'DELETE',
      });
      setFeedback(
        scope === 'all'
          ? `Cleared all ${res.cleared} notification(s).`
          : `Cleared ${res.cleared} ${scope} notification(s).`
      );
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear notifications.');
    } finally {
      setNotifBusy(false);
    }
  };

  const handleMarkAllRead = async () => {
    setNotifBusy(true);
    try {
      await apiFetch('/api/notifications/mark-all-read', { method: 'POST' });
      await onRefreshAll();
    } finally {
      setNotifBusy(false);
    }
  };

  const toggleAgentWorkEdit = async (u: PublicUser) => {
    await apiFetch(`/api/admin/users/${u.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ canEditWorkStatus: !u.canEditWorkStatus }),
    });
    await onRefreshAll();
  };

  const toggleSuspendAgent = async (u: PublicUser) => {
    const nextStatus = u.status === 'active' ? 'suspended' : 'active';
    await apiFetch(`/api/admin/users/${u.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: nextStatus,
        suspensionReason:
          nextStatus === 'suspended' ? 'Suspended by Administrator review' : 'Restored by Admin',
      }),
    });
    await onRefreshAll();
  };

  const executeDeleteAgent = async () => {
    if (!confirmDeleteTarget) return;
    setError('');
    setFeedback('');
    setDeletingBusy(true);
    try {
      await apiFetch(
        `/api/admin/users/${confirmDeleteTarget.id}?mode=${confirmDeleteTarget.mode}`,
        {
          method: 'DELETE',
          body: JSON.stringify({
            mode: confirmDeleteTarget.mode,
            ...(confirmDeleteTarget.mode === 'permanent' && deletePreview
              ? { selectedCategories: selectedDeleteCats }
              : {}),
          }),
        }
      );
      setFeedback(
        confirmDeleteTarget.mode === 'permanent'
          ? `Agent ${confirmDeleteTarget.name} (${confirmDeleteTarget.id}) was permanently deleted (${selectedDeleteCats.length} selected data group(s) cleared). ID ${confirmDeleteTarget.id} is now free for reuse.`
          : `Agent ${confirmDeleteTarget.name} (${confirmDeleteTarget.id}) was deleted. Future login attempts will display "Your account is no longer available."`
      );
      setConfirmDeleteTarget(null);
      setDeletePreview(null);
      setSelectedDeleteCats([]);
      await loadSectionData();
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete agent account.');
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleAppealDecision = async (
    id: string,
    decision: 'restored' | 'kept_suspended' | 'rejected'
  ) => {
    await apiFetch(`/api/appeals/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, note: `Reviewed by ${currentUser.id}` }),
    });
    await loadSectionData();
    await onRefreshAll();
  };

  const updateSupportStatus = async (
    id: string,
    status: CallSupportRequest['status']
  ) => {
    await apiFetch(`/api/call-support/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadSectionData();
  };

  const updateLanguage = async (language: SupportedLanguage) => {
    const res = await apiFetch<{ user: PublicUser }>('/api/profile/settings', {
      method: 'PATCH',
      body: JSON.stringify({ language }),
    });
    onUpdateCurrentUser(res.user);
    setFeedback(`Language updated to ${language}.`);
  };

  const istTimeStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(istNow);

  const istDateStr = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(istNow);

  return (
    <div className="space-y-6">
      <AnimatePresence mode="wait">
        {error && (
          <motion.div
            key="util-error"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300"
          >
            {error}
          </motion.div>
        )}
        {feedback && (
          <motion.div
            key="util-feedback"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300"
          >
            {feedback}
          </motion.div>
        )}
      </AnimatePresence>

      {activeSection === 'notices' && (
        <div className="space-y-6">
          <div>
            <h2 className="text-xl font-bold tracking-tight">Notice Board</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Official notices with built-in translation into your selected language (
              {currentUser.language}).
            </p>
          </div>

          {isAdmin && (
            <form
              onSubmit={createNotice}
              className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3"
            >
              <h3 className="text-sm font-bold">Publish New Notice</h3>
              <div className="grid sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={ntTitle}
                  onChange={(e) => setNtTitle(e.target.value)}
                  placeholder="Notice Title"
                  className="sm:col-span-2 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <select
                  value={ntPriority}
                  onChange={(e) =>
                    setNtPriority(e.target.value as 'normal' | 'important' | 'urgent')
                  }
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="normal">Normal Priority</option>
                  <option value="important">Important Notice</option>
                  <option value="urgent">Urgent Notice</option>
                </select>
              </div>
              <textarea
                required
                rows={3}
                value={ntContent}
                onChange={(e) => setNtContent(e.target.value)}
                placeholder="Write notice content (Agents can translate into their own language)..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <div className="grid sm:grid-cols-4 gap-3 text-xs">
                <select
                  value={ntTargetType}
                  onChange={(e) => setNtTargetType(e.target.value as 'all' | 'selected')}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="all">All Agents</option>
                  <option value="selected">Selected Agents</option>
                </select>
                <input
                  type="date"
                  value={ntStart}
                  onChange={(e) => setNtStart(e.target.value)}
                  className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  type="date"
                  value={ntExpiry}
                  onChange={(e) => setNtExpiry(e.target.value)}
                  className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <label className="cursor-pointer px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-center truncate">
                  {ntAttachName || 'Attach Image'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setNtAttachName(f.name);
                      const reader = new FileReader();
                      reader.onload = () => setNtAttachUrl(String(reader.result));
                      reader.readAsDataURL(f);
                    }}
                  />
                </label>
              </div>
              {ntTargetType === 'selected' && (
                <div className="flex flex-wrap gap-2">
                  {users
                    .filter((u) => u.role === 'agent')
                    .map((a) => {
                      const sel = ntSelectedAgents.includes(a.id);
                      return (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() =>
                            setNtSelectedAgents((prev) =>
                              prev.includes(a.id) ? prev.filter((i) => i !== a.id) : [...prev, a.id]
                            )
                          }
                          className={`px-2.5 py-1 text-xs rounded border ${
                            sel ? 'bg-slate-900 text-white' : 'border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {a.name} ({a.id})
                        </button>
                      );
                    })}
                </div>
              )}
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
              >
                Publish Notice
              </button>
            </form>
          )}

          <div className="space-y-4">
            <AnimatePresence initial={false}>
              {notices.map((n, idx) => {
                const isRead = n.readBy.includes(currentUser.id);
                const tr = translatedNotices[n.id];
                return (
                  <motion.div
                    key={n.id}
                    layout
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.98 }}
                    transition={{ duration: 0.18, delay: Math.min(idx * 0.03, 0.15), ease: [0.16, 1, 0.3, 1] }}
                    className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3"
                  >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-xs text-slate-500 font-mono">
                        {n.priority.toUpperCase()} · {n.startDate} to {n.expiryDate} ·{' '}
                        {isRead ? 'Read' : 'Unread'}
                      </div>
                      <h3 className="text-base font-bold mt-0.5">{n.title}</h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => translateNoticeForUser(n)}
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 flex items-center gap-1"
                      >
                        <Languages className="w-3.5 h-3.5" />
                        Translate ({currentUser.language})
                      </button>
                      {!isRead && (
                        <button
                          type="button"
                          onClick={() => markNoticeRead(n.id)}
                          className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-900 dark:bg-blue-600 text-white"
                        >
                          Mark Read
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => deleteNotice(n.id)}
                          className="p-1.5 rounded-lg border border-red-300 text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                    {n.content}
                  </p>
                  {tr && (
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 space-y-1 text-sm">
                      <div className="text-xs font-semibold text-slate-500">
                        Translated ({tr.lang})
                      </div>
                      <div className="font-semibold">{tr.title}</div>
                      <p className="text-slate-700 dark:text-slate-300">{tr.content}</p>
                    </div>
                  )}
                  {n.attachmentUrl && (
                    <img
                      src={n.attachmentUrl}
                      alt={n.attachmentName || 'Notice attachment'}
                      className="max-h-48 rounded-lg border border-slate-200 dark:border-slate-800"
                    />
                  )}
                </motion.div>
              );
            })}
            </AnimatePresence>
          </div>
        </div>
      )}

      {activeSection === 'clock' && (
        <div className="space-y-6">
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-medium text-slate-500">
                Indian Standard Time (Asia/Kolkata)
              </div>
              <div className="text-4xl font-mono font-bold tabular-nums mt-1">{istTimeStr}</div>
              <div className="text-sm text-slate-600 dark:text-slate-400 mt-1">{istDateStr}</div>
            </div>
            <Clock className="w-10 h-10 text-slate-400" />
          </div>

          <AnimatePresence>
            {ringingAlarm && (
              <motion.div
                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.98 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 flex items-center justify-between"
              >
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <BellRing className="w-5 h-5 text-amber-600" />
                  Alarm Triggered: {ringingAlarm.title} ({ringingAlarm.time} IST)
                </div>
                <button
                  type="button"
                  onClick={() => setRingingAlarm(null)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 text-white"
                >
                  Dismiss
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          <form
            onSubmit={createAlarm}
            className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 grid sm:grid-cols-4 gap-3"
          >
            <input
              type="text"
              required
              value={alarmTitle}
              onChange={(e) => setAlarmTitle(e.target.value)}
              placeholder="Reminder / Alarm Title"
              className="sm:col-span-2 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="time"
              required
              value={alarmTime}
              onChange={(e) => setAlarmTime(e.target.value)}
              className="px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <div className="flex gap-2">
              <select
                value={alarmFreq}
                onChange={(e) => setAlarmFreq(e.target.value as AlarmReminder['frequency'])}
                className="flex-1 px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="once">Once</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
              <button
                type="submit"
                className="px-3 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </form>

          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
            {alarms.length === 0 ? (
              <p className="p-5 text-xs text-slate-500">No custom alarms set.</p>
            ) : (
              alarms.map((a) => (
                <div key={a.id} className="p-4 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-sm">{a.title}</div>
                    <div className="font-mono text-slate-500">
                      {a.time} IST · {a.frequency} · {a.missed ? 'MISSED' : a.active ? 'Active' : 'Paused'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/alarms/${a.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ active: !a.active, missed: false }),
                        });
                        loadSectionData();
                      }}
                      className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700"
                    >
                      {a.active ? 'Pause' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/alarms/${a.id}`, { method: 'DELETE' });
                        loadSectionData();
                      }}
                      className="p-1.5 rounded border border-red-300 text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {activeSection === 'notifications' && (() => {
        const isFailedNotif = (n: NotificationItem) =>
          n.outcome === 'failed' ||
          n.type === 'security' ||
          /failed|blocked|suspicious|rejected|mismatch|unauthorized|missed|denied|warning/i.test(
            `${n.title} ${n.message}`
          );
        const successNotifs = notifications.filter((n) => !isFailedNotif(n));
        const failedNotifs = notifications.filter((n) => isFailedNotif(n));

        const renderNotifList = (list: NotificationItem[], emptyText: string) =>
          list.length === 0 ? (
            <p className="p-5 text-xs text-slate-500">{emptyText}</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {list.map((n) => (
                <div key={n.id} className="p-4 flex items-start justify-between gap-4 text-xs">
                  <div className="space-y-0.5">
                    <div className="font-semibold flex items-center gap-1.5">
                      {isFailedNotif(n) ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      )}
                      {n.title}
                    </div>
                    <p className="text-slate-600 dark:text-slate-400">{n.message}</p>
                    <div className="font-mono text-slate-400">
                      {new Date(n.createdAt).toLocaleString()}
                    </div>
                  </div>
                  {!n.read && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/notifications/${n.id}/read`, { method: 'POST' });
                        onRefreshAll();
                      }}
                      className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 shrink-0"
                    >
                      Mark Read
                    </button>
                  )}
                </div>
              ))}
            </div>
          );

        return (
          <div className="space-y-4">
            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4" />
                <h2 className="text-xl font-bold tracking-tight">
                  Notifications ({notifications.length})
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setNotifView('separated')}
                    className={`px-3 py-1 rounded-md font-medium ${
                      notifView === 'separated'
                        ? 'bg-white dark:bg-slate-900 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Separated ({notifications.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotifView('success')}
                    className={`px-3 py-1 rounded-md font-medium ${
                      notifView === 'success'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    Success ({successNotifs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotifView('failed')}
                    className={`px-3 py-1 rounded-md font-medium ${
                      notifView === 'failed'
                        ? 'bg-red-600 text-white shadow-sm'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    Failed / Alerts ({failedNotifs.length})
                  </button>
                </div>

                {notifications.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {notifications.some((n) => !n.read) && (
                      <button
                        type="button"
                        disabled={notifBusy}
                        onClick={handleMarkAllRead}
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                      >
                        Mark All Read
                      </button>
                    )}
                    {successNotifs.length > 0 && (
                      <button
                        type="button"
                        disabled={notifBusy}
                        onClick={() => handleClearNotifications('success')}
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                      >
                        Clear Success
                      </button>
                    )}
                    {failedNotifs.length > 0 && (
                      <button
                        type="button"
                        disabled={notifBusy}
                        onClick={() => handleClearNotifications('failed')}
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
                      >
                        Clear Failed
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={notifBusy}
                      onClick={() => handleClearNotifications('all')}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg bg-red-600 hover:bg-red-700 text-white inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear All
                    </button>
                  </div>
                )}
              </div>
            </div>

            {(notifView === 'separated' || notifView === 'success') && (
              <div className="border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-slate-900 rounded-xl overflow-hidden">
                <div className="px-5 py-3 border-b border-emerald-100 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/20 flex items-center gap-2 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4" />
                  Success & Activity Notifications ({successNotifs.length})
                </div>
                {renderNotifList(successNotifs, 'No success or activity notifications.')}
              </div>
            )}

            {(notifView === 'separated' || notifView === 'failed') && (
              <div className="border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 rounded-xl overflow-hidden">
                <div className="px-5 py-3 border-b border-red-100 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/20 flex items-center gap-2 text-sm font-semibold text-red-700 dark:text-red-300">
                  <ShieldAlert className="w-4 h-4" />
                  Failed, Blocked & Security Alerts ({failedNotifs.length})
                </div>
                {renderNotifList(failedNotifs, 'No failed or security alert notifications.')}
              </div>
            )}
          </div>
        );
      })()}

      {activeSection === 'admin_users' && isAdmin && (
        <div className="space-y-6">
          <h2 className="text-xl font-bold tracking-tight">
            Agent Approvals, Accounts, Suspension & Appeals
          </h2>

          {/* Pending Registrations */}
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3">
            <h3 className="text-base font-semibold">
              Pending Agent Registration Requests (
              {registrationRequests.filter((r) => r.status === 'pending').length})
            </h3>
            {registrationRequests.filter((r) => r.status === 'pending').length === 0 ? (
              <p className="text-xs text-slate-500">No pending registration requests.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {registrationRequests
                  .filter((r) => r.status === 'pending')
                  .map((req) => (
                    <div key={req.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-sm">{req.name}</div>
                        <div className="font-mono text-slate-500">
                          {req.email} · {req.mobile} · {req.language}
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleRegistrationDecision(req.id, 'approve')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-medium flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Confirm & Send Verification
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRegistrationDecision(req.id, 'reject')}
                          className="px-3 py-1.5 rounded-lg border border-red-300 text-red-600 flex items-center gap-1"
                        >
                          <X className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>

          {/* Direct Agent or Secondary Admin Creation */}
          <form
            onSubmit={handleCreateAgentDirect}
            className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-semibold">
                Create {createRole === 'admin' ? 'Secondary Admin' : 'Agent'} Directly
              </h3>
              <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setCreateRole('agent')}
                  className={`px-3 py-1 rounded-md font-medium ${
                    createRole === 'agent'
                      ? 'bg-white dark:bg-slate-900 shadow-sm text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Agent (AGT...)
                </button>
                <button
                  type="button"
                  onClick={() => setCreateRole('admin')}
                  className={`px-3 py-1 rounded-md font-medium ${
                    createRole === 'admin'
                      ? 'bg-white dark:bg-slate-900 shadow-sm text-blue-700 dark:text-blue-300'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Secondary Admin (ADM...)
                </button>
              </div>
            </div>
            <div className="grid sm:grid-cols-5 gap-3">
              <input
                type="text"
                required
                value={newAgentName}
                onChange={(e) => setNewAgentName(e.target.value)}
                placeholder={createRole === 'admin' ? 'Secondary Admin Name' : 'Agent Name'}
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="email"
                required
                value={newAgentEmail}
                onChange={(e) => setNewAgentEmail(e.target.value)}
                placeholder="Email"
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="tel"
                required
                value={newAgentMobile}
                onChange={(e) => setNewAgentMobile(e.target.value)}
                placeholder="10-digit Mobile"
                className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <select
                value={newAgentLang}
                onChange={(e) => setNewAgentLang(e.target.value as SupportedLanguage)}
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
              <input
                type="password"
                required
                minLength={6}
                value={newAgentPwd}
                onChange={(e) => setNewAgentPwd(e.target.value)}
                placeholder="Password"
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                {createRole === 'admin'
                  ? 'Secondary Admin receives full Admin privileges and activates immediately; Main Admin ADM00001 always remains protected.'
                  : 'Mobile number is marked verified automatically; website generates a random Email Verification Code and full email text for you to send.'}
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
              >
                {createRole === 'admin'
                  ? 'Create Secondary Admin Now'
                  : 'Create Agent & Generate Email Code'}
              </button>
            </div>
          </form>

          {/* Ready-to-Send Email & Side-by-Side Code Verifier */}
          {verificationInvite && (
            <div className="border-2 border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-blue-950/20 rounded-xl p-5 grid lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-white">
                      <Mail className="w-4 h-4 text-blue-600" />
                      Send This Verification Email to {verificationInvite.name} ({verificationInvite.agentId})
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Copy this ready-written email message and send it to{' '}
                      <span className="font-mono font-semibold">{verificationInvite.email}</span>.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleRegenerateCode(verificationInvite.agentId)}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 inline-flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" />
                      New Code
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmGmailInvite(true)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white inline-flex items-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Send via Gmail
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyInvite}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-800 text-white inline-flex items-center gap-1.5"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {copiedInvite ? 'Copied Email!' : 'Copy Full Email'}
                    </button>
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <div>
                      <span className="text-slate-500">6-Digit Code to Send to Agent:</span>{' '}
                      <span className="font-mono text-base font-bold tracking-widest text-blue-700 dark:text-blue-400 select-all">
                        {verificationInvite.code}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(verificationInvite.code);
                          setFeedback(`Copied code ${verificationInvite.code} for ${verificationInvite.agentId}.`);
                        } catch {
                          setVerifyCodeInput(verificationInvite.code);
                        }
                      }}
                      className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium inline-flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      Copy Code
                    </button>
                  </div>
                  <div className="font-semibold text-slate-700 dark:text-slate-300">
                    Subject: {verificationInvite.subject}
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-slate-600 dark:text-slate-300 leading-relaxed select-all">
                    {verificationInvite.body}
                  </pre>
                </div>
              </div>

              <form
                onSubmit={handleVerifyCodeSide}
                className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-col justify-between space-y-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold flex items-center gap-1.5">
                      <KeyRound className="w-4 h-4 text-emerald-600" />
                      Side Verification Code Check
                    </h4>
                    <button
                      type="button"
                      onClick={() => setVerificationInvite(null)}
                      className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Enter the 6-digit code sent to <span className="font-mono">{verificationInvite.email}</span> to verify immediately — OR when the user signs in and enters that code, their account verifies and logs in automatically.
                  </p>
                  <input
                    type="text"
                    required
                    value={verifyCodeInput}
                    onChange={(e) => setVerifyCodeInput(e.target.value)}
                    placeholder="Enter 6-digit verification code"
                    className="w-full px-3 py-2 text-sm font-mono tracking-widest rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <button
                  type="submit"
                  disabled={verifyingCodeBusy}
                  className="w-full py-2 px-3 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
                >
                  {verifyingCodeBusy ? 'Checking Code...' : 'Verify Code & Activate Agent'}
                </button>
              </form>
            </div>
          )}

          {/* Accounts Directory (Primary Admin + Secondary Admins + Agents) */}
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="py-2.5 px-4">ID / Role</th>
                  <th className="py-2.5 px-4">Name / Email</th>
                  <th className="py-2.5 px-4">Mobile / Lang</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Work Edit Permission</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(users as PublicUser[]).map((u) => {
                  const isPrimaryAdmin = u.id === 'ADM00001';
                  const isSelf = u.id === currentUser.id;
                  return (
                    <tr key={u.id}>
                      <td className="py-2.5 px-4 font-mono font-semibold">
                        <div>{u.id}</div>
                        <div className={`text-[10px] font-sans uppercase ${u.role === 'admin' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500'}`}>
                          {isPrimaryAdmin ? 'Main Admin Panel' : u.role === 'admin' ? 'Secondary Admin' : 'Field Agent'}
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium">{u.name}</div>
                        <div className="text-slate-500 flex flex-wrap items-center gap-1.5">
                          <span>{u.email}</span>
                          <span>·</span>
                          <span className={u.emailVerified ? 'text-emerald-600 font-medium' : 'text-amber-600 font-medium'}>
                            {u.emailVerified ? 'Email Verified' : 'Email Pending Code'}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono">
                        <div>{u.mobile} · {u.language}</div>
                        {u.mobileVerified && (
                          <div className="text-[11px] font-sans text-emerald-600">Mobile Verified (Admin)</div>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`font-semibold ${
                            u.status === 'deleted'
                              ? 'text-red-700 dark:text-red-400'
                              : u.status === 'suspended'
                                ? 'text-amber-600'
                                : 'text-emerald-600'
                          }`}
                        >
                          {u.status.toUpperCase()}
                        </span>
                      </td>
                      <td className="py-2.5 px-4">
                        {u.role === 'agent' ? (
                          <button
                            type="button"
                            disabled={u.status === 'deleted'}
                            onClick={() => toggleAgentWorkEdit(u)}
                            className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                          >
                            {u.canEditWorkStatus ? 'Allowed' : 'Restricted'}
                          </button>
                        ) : (
                          <span className="text-slate-500 font-medium">Full Admin</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        {isPrimaryAdmin ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                            Protected Main Admin
                          </span>
                        ) : (
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {u.role === 'agent' && !u.emailVerified && u.status !== 'deleted' && (
                              <button
                                type="button"
                                onClick={() => openVerificationInvite(u.id)}
                                className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white inline-flex items-center gap-1"
                              >
                                <Mail className="w-3 h-3" />
                                Email Code
                              </button>
                            )}
                            {u.role === 'agent' && (
                              <button
                                type="button"
                                onClick={() => toggleSuspendAgent(u)}
                                className={`px-2.5 py-1 rounded text-white ${
                                  u.status === 'active' ? 'bg-amber-600 hover:bg-amber-700' : 'bg-emerald-600 hover:bg-emerald-700'
                                }`}
                              >
                                {u.status === 'active' ? (
                                  <span className="inline-flex items-center gap-1">
                                    <UserX className="w-3 h-3" /> Suspend
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1">
                                    <UserCheck className="w-3 h-3" /> Restore
                                  </span>
                                )}
                              </button>
                            )}
                            {!isSelf && u.status !== 'deleted' && (
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDeleteTarget({
                                    id: u.id,
                                    name: u.name,
                                    email: u.email,
                                    mode: 'delete',
                                  })
                                }
                                className="px-2.5 py-1 rounded border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center gap-1"
                              >
                                <Trash2 className="w-3 h-3" />
                                Delete
                              </button>
                            )}
                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDeleteTarget({
                                    id: u.id,
                                    name: u.name,
                                    email: u.email,
                                    mode: 'permanent',
                                  })
                                }
                                className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white inline-flex items-center gap-1"
                              >
                                <Trash2 className="w-3 h-3" />
                                Delete Permanently
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Local Device Vault Sync, 1 TB Quota Info & Bulk Delete (Keep Main Admin Panel) */}
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold flex items-center gap-2">
                    <Database className="w-4 h-4 text-blue-600" />
                    In-Built Device Vault Sync & Backup (No External Server)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    1,024 GB (1 TB) is the portal&apos;s soft storage capacity monitor & quota inside Settings &gt; Storage. Accounts, works, and uploaded files are saved on server disk AND automatically mirrored into your browser&apos;s IndexedDB Vault so they restore cleanly even after restarts.
                  </p>
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="text-slate-500">Vault Snapshot</div>
                  <div className="font-semibold mt-0.5">
                    {vaultStats?.hasSnapshot ? 'Synced & Protected' : 'Not Synced Yet'}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="text-slate-500">Last Auto-Sync</div>
                  <div className="font-mono text-[11px] mt-0.5">
                    {vaultStats?.snapshotSavedAt
                      ? new Date(vaultStats.snapshotSavedAt).toLocaleString()
                      : 'Pending'}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="text-slate-500">Cached File Binaries</div>
                  <div className="font-mono font-semibold mt-0.5">
                    {vaultStats?.cachedFileCount ?? 0} file(s)
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  disabled={vaultBusy}
                  onClick={handleSyncVaultNow}
                  className="px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 text-white font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  {vaultBusy ? 'Syncing...' : 'Sync Device Vault Now'}
                </button>
                <button
                  type="button"
                  disabled={vaultBusy}
                  onClick={handleExportVaultBackup}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Full Backup (.json)
                </button>
                <label className="cursor-pointer px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium inline-flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" />
                  Restore Backup (.json)
                  <input
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleImportVaultBackup(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>

            <div className="lg:col-span-5 border-2 border-red-200 dark:border-red-900/70 bg-red-50/40 dark:bg-red-950/20 rounded-xl p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-red-700 dark:text-red-400 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Bulk Delete All Portal Data (Keep Main Admin Panel)
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Deletes all Agents, Secondary Admins, Works, Completed Archives, Uploaded Files, Notices, Emails, Wallets, and Appeals in one click — while keeping your{' '}
                  <span className="font-mono font-semibold">Main Admin Panel (ADM00001)</span> completely safe and logged in.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setBulkWipeConfirmInput('');
                  setBulkWipeModalOpen(true);
                }}
                className="w-full py-2.5 px-4 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                Delete All Data (Keep ADM00001 Safe)
              </button>
            </div>
          </div>

          {/* Suspension Appeals & Call Support Queue */}
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3">
              <h3 className="text-base font-semibold">Suspension Appeals ({appeals.length})</h3>
              {appeals.length === 0 ? (
                <p className="text-xs text-slate-500">No suspension appeals filed.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {appeals.map((a) => {
                    const matchedAgent = (users as PublicUser[]).find((u) => u.id === a.agentId);
                    return (
                      <div key={a.id} className="py-3 space-y-2">
                        <div className="flex justify-between font-semibold">
                          <span>
                            {a.agentName} ({a.agentId})
                          </span>
                          <span className="uppercase">{a.status}</span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-400">{a.appealDetails}</p>
                        <div className="flex flex-wrap gap-2">
                          {a.status === 'pending' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleAppealDecision(a.id, 'restored')}
                                className="px-2.5 py-1 rounded bg-emerald-600 text-white"
                              >
                                Restore
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAppealDecision(a.id, 'kept_suspended')}
                                className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700"
                              >
                                Keep Suspended
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAppealDecision(a.id, 'rejected')}
                                className="px-2.5 py-1 rounded border border-red-300 text-red-600"
                              >
                                Reject Appeal
                              </button>
                            </>
                          )}
                          {matchedAgent && matchedAgent.status !== 'deleted' && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDeleteTarget({
                                  id: matchedAgent.id,
                                  name: matchedAgent.name,
                                  email: matchedAgent.email,
                                  mode: 'delete',
                                })
                              }
                              className="px-2.5 py-1 rounded border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3 h-3" />
                              Delete
                            </button>
                          )}
                          {matchedAgent && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDeleteTarget({
                                  id: matchedAgent.id,
                                  name: matchedAgent.name,
                                  email: matchedAgent.email,
                                  mode: 'permanent',
                                })
                              }
                              className="px-2.5 py-1 rounded bg-red-600 text-white inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3 h-3" />
                              Delete Permanently
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3">
              <h3 className="text-base font-semibold">
                Call Support Queue ({supportRequests.length})
              </h3>
              {supportRequests.length === 0 ? (
                <p className="text-xs text-slate-500">No call support requests.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {supportRequests.map((s) => (
                    <div key={s.id} className="py-3 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold">
                          {s.agentName} ({s.agentId}) · {s.requestType.toUpperCase()}
                        </div>
                        <div className="font-mono text-slate-500">{s.mobile}</div>
                      </div>
                      <select
                        value={s.status}
                        onChange={(e) =>
                          updateSupportStatus(
                            s.id,
                            e.target.value as CallSupportRequest['status']
                          )
                        }
                        className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="Requested">Requested</option>
                        <option value="Calling">Calling</option>
                        <option value="Connected">Connected</option>
                        <option value="Completed">Completed</option>
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeSection === 'settings' && (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 max-w-xl space-y-4">
          <h2 className="text-lg font-bold flex items-center gap-2">
            <Globe className="w-4 h-4" />
            Account & Language Settings
          </h2>
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <div className="text-slate-500">Account ID</div>
              <div className="font-mono font-semibold text-sm mt-0.5">{currentUser.id}</div>
            </div>
            <div>
              <div className="text-slate-500">Role</div>
              <div className="font-semibold text-sm capitalize mt-0.5">{currentUser.role}</div>
            </div>
            <div>
              <div className="text-slate-500">Email</div>
              <div className="text-sm mt-0.5">{currentUser.email}</div>
            </div>
            <div>
              <div className="text-slate-500">Mobile</div>
              <div className="font-mono text-sm mt-0.5">{currentUser.mobile}</div>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1.5">
              Preferred Language (Default: English)
            </label>
            <select
              value={currentUser.language}
              onChange={(e) => updateLanguage(e.target.value as SupportedLanguage)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Delete / Permanent Delete Confirmation Modal */}
      <AnimatePresence>
        {confirmDeleteTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-red-600 dark:text-red-400 flex items-center gap-2">
                  <Trash2 className="w-4 h-4" />
                  {confirmDeleteTarget.mode === 'permanent'
                    ? 'Delete Account Permanently (Select What to Erase)'
                    : 'Delete Agent Account'}
                </h3>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteTarget(null)}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {confirmDeleteTarget.mode === 'permanent' ? (
                  <>
                    Permanently deleting{' '}
                    <span className="font-semibold">{confirmDeleteTarget.name}</span> (
                    <span className="font-mono">{confirmDeleteTarget.id}</span>) removes the login account and frees ID{' '}
                    <span className="font-mono font-semibold">{confirmDeleteTarget.id}</span> for reuse. Select exactly which related data should also be deleted:
                  </>
                ) : (
                  <>
                    Delete <span className="font-semibold">{confirmDeleteTarget.name}</span> (
                    <span className="font-mono">{confirmDeleteTarget.id}</span>)? They will be
                    immediately logged out and blocked from logging in with{' '}
                    <span className="font-semibold">"Your account is no longer available."</span>{' '}
                    (You can still restore or permanently delete this record later.)
                  </>
                )}
              </p>

              {confirmDeleteTarget.mode === 'permanent' && (
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden text-xs">
                  <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      What Will Be Deleted ({selectedDeleteCats.length} group(s) selected)
                    </span>
                    {deletePreview && (
                      <div className="flex items-center gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setSelectedDeleteCats(deletePreview.items.map((i) => i.key))}
                          className="text-red-600 hover:underline font-medium"
                        >
                          Select All
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedDeleteCats([])}
                          className="text-slate-500 hover:underline"
                        >
                          Clear
                        </button>
                      </div>
                    )}
                  </div>
                  {loadingDeletePreview ? (
                    <div className="p-4 text-center text-slate-500">Scanning linked records...</div>
                  ) : deletePreview ? (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
                      {deletePreview.items.map((item) => {
                        const checked = selectedDeleteCats.includes(item.key);
                        return (
                          <label
                            key={item.key}
                            className="flex items-start gap-2.5 px-3.5 py-2.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedDeleteCats((prev) => [...prev, item.key]);
                                } else {
                                  setSelectedDeleteCats((prev) => prev.filter((k) => k !== item.key));
                                }
                              }}
                              className="mt-0.5"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-slate-900 dark:text-white">
                                  {item.label}
                                </span>
                                <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                                  {item.count}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500">{item.description}</div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-3 text-slate-500">Unable to load detailed record counts.</div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteTarget(null)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingBusy}
                  onClick={executeDeleteAgent}
                  className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-50"
                >
                  {deletingBusy
                    ? 'Deleting...'
                    : confirmDeleteTarget.mode === 'permanent'
                      ? 'Confirm Delete Permanently'
                      : 'Confirm Delete'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Confirm Sending Verification Invite via Gmail Modal */}
      <AnimatePresence>
        {confirmGmailInvite && verificationInvite && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold flex items-center gap-2">
                  <Send className="w-4 h-4 text-blue-600" />
                  Send Verification Email via Gmail
                </h3>
                <button
                  type="button"
                  onClick={() => setConfirmGmailInvite(false)}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 text-xs space-y-1.5">
                <div>
                  <span className="text-slate-500">To:</span>{' '}
                  <span className="font-mono font-semibold">{verificationInvite.email}</span>
                </div>
                <div>
                  <span className="text-slate-500">Subject:</span>{' '}
                  <span className="font-semibold">{verificationInvite.subject}</span>
                </div>
                <pre className="pt-2 border-t border-slate-200 dark:border-slate-700 whitespace-pre-wrap font-sans max-h-40 overflow-y-auto text-slate-600 dark:text-slate-300">
                  {verificationInvite.body}
                </pre>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={sendingInviteGmail}
                  onClick={() => setConfirmGmailInvite(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={sendingInviteGmail}
                  onClick={handleSendInviteViaGmail}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  {sendingInviteGmail ? 'Sending...' : 'Confirm & Send via Gmail'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bulk Wipe Confirmation Modal */}
      <AnimatePresence>
        {bulkWipeModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          >
            <motion.form
              onSubmit={handleBulkWipeConfirm}
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              className="bg-white dark:bg-slate-900 border border-red-300 dark:border-red-900 rounded-xl max-w-md w-full p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-red-600 dark:text-red-400 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" />
                  Confirm Bulk Delete All Data
                </h3>
                <button
                  type="button"
                  onClick={() => setBulkWipeModalOpen(false)}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                This will permanently erase all Agents, Secondary Admins, Works, Completed Archives, Files, Notices, Emails, Wallets, Appeals, and your local Device Vault — while keeping your{' '}
                <span className="font-mono font-bold">Main Admin Panel (ADM00001)</span> safe.
              </p>
              <div className="text-xs">
                <label className="block font-semibold mb-1.5">
                  Type <span className="font-mono text-red-600">DELETE ALL</span> to confirm:
                </label>
                <input
                  type="text"
                  required
                  value={bulkWipeConfirmInput}
                  onChange={(e) => setBulkWipeConfirmInput(e.target.value)}
                  placeholder="DELETE ALL"
                  className="w-full px-3 py-2 font-mono text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={bulkWipeBusy}
                  onClick={() => setBulkWipeModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={bulkWipeBusy || bulkWipeConfirmInput.trim().toUpperCase() !== 'DELETE ALL'}
                  className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-50"
                >
                  {bulkWipeBusy ? 'Wiping Data...' : 'Delete Everything (Keep ADM00001)'}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
