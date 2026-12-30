import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Accessibility,
  Bell,
  Calendar,
  Check,
  Clock,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  Fingerprint,
  FolderCog,
  Globe,
  HardDrive,
  Info,
  KeyRound,
  Lock,
  Mail,
  Palette,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ScanFace,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  UserCog,
} from 'lucide-react';
import type {
  AppearanceMode,
  AutoLockTimer,
  ExperienceMode,
  NotificationCategoryToggles,
  PortalUpdateInfo,
  PublicUser,
  StorageCategoryKey,
  StorageCleanupResult,
  StorageItemSummary,
  SupportedLanguage,
  SystemStorageReport,
  UserPreferences,
} from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';
import { SUPPORTED_LANGUAGES, t } from '../lib/i18n.ts';
import {
  createDevicePasskeyCredential,
  removeLocalPasskeyHint,
  saveLocalPasskeyHint,
} from '../lib/passkey.ts';
import {
  getBackgroundCallPushStatus,
  sendTestBackgroundCallRing,
  subscribeToBackgroundCallPush,
  unsubscribeFromBackgroundCallPush,
  type PortalNotificationPermission,
} from '../lib/pwa.ts';

export type SettingsTab =
  | 'profile'
  | 'appearance'
  | 'experience'
  | 'notifications'
  | 'applock'
  | 'language_privacy'
  | 'files_access'
  | 'storage'
  | 'updates'
  | 'backup_about';

interface SettingsCenterViewProps {
  currentUser: PublicUser;
  onUpdateCurrentUser: (u: PublicUser) => void;
  onLockNow: () => void;
  onPreviewAvailabilityNotice: () => void;
  onPreviewSmartNotification: () => void;
  onOpenUpdatePopup?: () => void;
  requestedTab?: { tab: SettingsTab; nonce: number } | null;
}

const NOTIFICATION_TOGGLE_LABELS: Array<{ key: keyof NotificationCategoryToggles; label: string; locked?: boolean }> = [
  { key: 'all', label: 'All Notifications (Master Switch)' },
  { key: 'newWorkAssigned', label: 'New Work Assigned' },
  { key: 'workStatusChanged', label: 'Work Status Changed' },
  { key: 'pendingReminder', label: 'Pending Reminder' },
  { key: 'dailyReminder', label: 'Daily Reminder' },
  { key: 'adminNotice', label: 'Admin Notice' },
  { key: 'voiceCall', label: 'Voice Call' },
  { key: 'videoCall', label: 'Video Call' },
  { key: 'missedCall', label: 'Missed Call' },
  { key: 'securityAlert', label: 'Security Alert (Required by System Policy)', locked: true },
  { key: 'loginAlert', label: 'Login Alert' },
  { key: 'emailNotification', label: 'Email Notification' },
  { key: 'alarmNotification', label: 'Alarm Notification' },
];

export const SettingsCenterView: React.FC<SettingsCenterViewProps> = ({
  currentUser,
  onUpdateCurrentUser,
  onLockNow,
  onPreviewAvailabilityNotice,
  onPreviewSmartNotification,
  onOpenUpdatePopup,
  requestedTab,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>(requestedTab?.tab || 'profile');
  const [prefs, setPrefs] = useState<UserPreferences>(currentUser.preferences!);
  const [pinInput, setPinInput] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Account Profile Edit State
  const [profileName, setProfileName] = useState(currentUser.name);
  const [profileEmail, setProfileEmail] = useState(currentUser.email);
  const [profileMobile, setProfileMobile] = useState(currentUser.mobile);
  const [profileLanguage, setProfileLanguage] = useState<SupportedLanguage>(currentUser.language);
  const [profileCurrentPassword, setProfileCurrentPassword] = useState('');
  const [showProfilePassword, setShowProfilePassword] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  // Change Password State
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [showPwFields, setShowPwFields] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  // Storage & In-Built Time State
  const [storageReport, setStorageReport] = useState<SystemStorageReport | null>(null);
  const [loadingStorage, setLoadingStorage] = useState(false);
  const [selectedStorageMonth, setSelectedStorageMonth] = useState<string>('ALL');
  const [liveNowMs, setLiveNowMs] = useState<number>(() => Date.now());
  const isAdminUser = currentUser.role === 'admin';
  const [selectedStorageCats, setSelectedStorageCats] = useState<StorageCategoryKey[]>([]);
  const [expandedStorageCat, setExpandedStorageCat] = useState<StorageCategoryKey | null>(null);
  const [categoryItems, setCategoryItems] = useState<StorageItemSummary[]>([]);
  const [loadingCatItems, setLoadingCatItems] = useState(false);
  const [selectedStorageFiles, setSelectedStorageFiles] = useState<string[]>([]);
  const [storageCleanupBusy, setStorageCleanupBusy] = useState(false);
  const [confirmStorageCleanup, setConfirmStorageCleanup] = useState<{
    mode: 'clear_all' | 'selected_categories' | 'selected_files';
    title: string;
    detail: string;
  } | null>(null);

  const loadCategoryItems = async (cat: StorageCategoryKey) => {
    if (!isAdminUser) return;
    setLoadingCatItems(true);
    try {
      const res = await apiFetch<{ items: StorageItemSummary[] }>(
        `/api/admin/storage/items?category=${encodeURIComponent(cat)}`
      );
      setCategoryItems(res.items);
      setSelectedStorageFiles([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load category items.');
    } finally {
      setLoadingCatItems(false);
    }
  };

  const executeStorageCleanup = async () => {
    if (!confirmStorageCleanup || !isAdminUser) return;
    setStorageCleanupBusy(true);
    setError('');
    setFeedback('');
    try {
      const res = await apiFetch<StorageCleanupResult>('/api/admin/storage/cleanup', {
        method: 'POST',
        body: JSON.stringify({
          mode: confirmStorageCleanup.mode,
          categories:
            confirmStorageCleanup.mode === 'selected_categories' ? selectedStorageCats : undefined,
          fileNames:
            confirmStorageCleanup.mode === 'selected_files' ? selectedStorageFiles : undefined,
        }),
      });
      setStorageReport(res.storageReport);
      setSelectedStorageCats([]);
      setSelectedStorageFiles([]);
      setConfirmStorageCleanup(null);
      if (expandedStorageCat) {
        await loadCategoryItems(expandedStorageCat);
      }
      const mb = (res.freedBytes / (1024 * 1024)).toFixed(2);
      setFeedback(
        `Storage cleanup complete: removed ${res.deletedFiles} file(s), freed ${res.freedBytes < 1024 * 1024 ? `${(res.freedBytes / 1024).toFixed(1)} KB` : `${mb} MB`}. Accounts & ADM00001 stayed safe.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Storage cleanup failed.');
    } finally {
      setStorageCleanupBusy(false);
    }
  };

  // Passkey Sign-In Management State
  const [passkeyLabel, setPasskeyLabel] = useState('');
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [issuedPortalKey, setIssuedPortalKey] = useState<string | null>(null);
  const [copiedPasskey, setCopiedPasskey] = useState(false);

  // Admin Portal Version & Live Update Broadcast State
  const [updVersion, setUpdVersion] = useState('');
  const [updTitle, setUpdTitle] = useState('');
  const [updMessage, setUpdMessage] = useState('');
  const [updHighlights, setUpdHighlights] = useState('');
  const [currentPortalVersion, setCurrentPortalVersion] = useState<PortalUpdateInfo | null>(null);
  const [publishingUpdate, setPublishingUpdate] = useState(false);

  const loadPortalVersionInfo = async () => {
    try {
      const info = await apiFetch<PortalUpdateInfo>('/api/portal/version');
      setCurrentPortalVersion(info);
    } catch {
      // ignore
    }
  };

  // Background Closed-App Call Push State
  const [pushStatus, setPushStatus] = useState<{
    supported: boolean;
    permission: PortalNotificationPermission;
    localSubscribed: boolean;
    serverCount: number;
    devices: Array<{ id: string; deviceLabel: string; updatedAt: string }>;
  } | null>(null);
  const [pushBusy, setPushBusy] = useState(false);

  const loadPushStatus = async () => {
    try {
      const status = await getBackgroundCallPushStatus();
      setPushStatus(status);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (activeTab === 'backup_about' || activeTab === 'updates') {
      void loadPortalVersionInfo();
    }
    if (activeTab === 'notifications') {
      void loadPushStatus();
    }
  }, [activeTab]);

  const handleEnableBackgroundCalls = async () => {
    setPushBusy(true);
    setError('');
    setFeedback('');
    try {
      const res = await subscribeToBackgroundCallPush({ requestPermission: true });
      if (!res.ok) {
        setError(res.reason || 'Could not enable background call alerts.');
      } else {
        setFeedback(
          'Background Call Alerts enabled! Calls will now arrive, vibrate, and ring even when the app is closed.'
        );
      }
      await loadPushStatus();
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisableBackgroundCalls = async () => {
    setPushBusy(true);
    setError('');
    setFeedback('');
    try {
      await unsubscribeFromBackgroundCallPush();
      setFeedback('Background call alerts turned off for this device.');
      await loadPushStatus();
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestBackgroundCall = async () => {
    setPushBusy(true);
    setError('');
    setFeedback('');
    try {
      const res = await sendTestBackgroundCallRing();
      if (res.ok) {
        setFeedback('Test call ring sent! Check your notification tray for the ring & vibration alert.');
      } else {
        setError('Could not deliver test call ring. Re-enable Background Call Alerts and try again.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Test call ring failed.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleBroadcastUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdminUser) return;
    setError('');
    setFeedback('');
    setPublishingUpdate(true);
    try {
      const res = await apiFetch<PortalUpdateInfo & { ok: boolean }>(
        '/api/admin/portal/version-bump',
        {
          method: 'POST',
          body: JSON.stringify({
            version: updVersion.trim(),
            title: updTitle.trim(),
            updateMessage: updMessage.trim(),
            highlights: updHighlights,
          }),
        }
      );
      setCurrentPortalVersion(res);
      setUpdVersion('');
      setUpdTitle('');
      setUpdMessage('');
      setUpdHighlights('');
      setFeedback(`Update ${res.version} published! Every user will see the update popup.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish portal update.');
    } finally {
      setPublishingUpdate(false);
    }
  };

  const loadStorageReport = async () => {
    setLoadingStorage(true);
    try {
      const data = await apiFetch<SystemStorageReport>('/api/settings/storage');
      setStorageReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load storage analytics.');
    } finally {
      setLoadingStorage(false);
    }
  };

  useEffect(() => {
    if (requestedTab?.tab) {
      setActiveTab(requestedTab.tab);
    }
  }, [requestedTab]);

  useEffect(() => {
    if (activeTab === 'storage') {
      loadStorageReport();
      const timer = window.setInterval(() => setLiveNowMs(Date.now()), 1000);
      return () => window.clearInterval(timer);
    }
    return undefined;
  }, [activeTab]);

  useEffect(() => {
    if (currentUser.preferences) {
      setPrefs(currentUser.preferences);
    }
    setProfileName(currentUser.name);
    setProfileEmail(currentUser.email);
    setProfileMobile(currentUser.mobile);
    setProfileLanguage(currentUser.language);
  }, [currentUser]);

  const savePreferences = async (nextPrefs: UserPreferences, notice = 'Settings saved.') => {
    setPrefs(nextPrefs);
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      const res = await apiFetch<{ user: PublicUser }>('/api/profile/preferences', {
        method: 'PATCH',
        body: JSON.stringify(nextPrefs),
      });
      onUpdateCurrentUser(res.user);
      setFeedback(notice);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save preferences.');
    } finally {
      setSaving(false);
    }
  };

  const updateLanguage = async (language: SupportedLanguage) => {
    setError('');
    setFeedback('');
    try {
      const res = await apiFetch<{ user: PublicUser }>('/api/profile/settings', {
        method: 'PATCH',
        body: JSON.stringify({ language }),
      });
      onUpdateCurrentUser(res.user);
      setFeedback(`Language saved: ${language}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update language.');
    }
  };

  const contactChanged =
    profileEmail.trim().toLowerCase() !== currentUser.email.toLowerCase() ||
    profileMobile.replace(/\D/g, '').slice(-10) !== currentUser.mobile.replace(/\D/g, '').slice(-10);

  const profileDirty =
    profileName.trim() !== currentUser.name ||
    contactChanged ||
    profileLanguage !== currentUser.language;

  const handleSaveProfileDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');

    if (contactChanged && !profileCurrentPassword) {
      setError('Please enter your Current Password to update Email or Mobile Number.');
      return;
    }

    setSavingProfile(true);
    try {
      const res = await apiFetch<{ user: PublicUser; changedFields: string[] }>(
        '/api/profile/details',
        {
          method: 'PATCH',
          body: JSON.stringify({
            name: profileName.trim(),
            email: profileEmail.trim(),
            mobile: profileMobile.trim(),
            language: profileLanguage,
            ...(profileCurrentPassword ? { currentPassword: profileCurrentPassword } : {}),
          }),
        }
      );
      onUpdateCurrentUser(res.user);
      setProfileCurrentPassword('');
      setFeedback(
        res.changedFields.length > 0
          ? `Account details updated (${res.changedFields.join(', ')}).`
          : 'No changes detected.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update account details.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');

    if (pwNew.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (pwNew !== pwConfirm) {
      setError('New password and confirm password do not match.');
      return;
    }

    setSavingPassword(true);
    try {
      const res = await apiFetch<{ ok: boolean; user: PublicUser }>('/api/profile/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: pwCurrent,
          newPassword: pwNew,
          confirmPassword: pwConfirm,
        }),
      });
      onUpdateCurrentUser(res.user);
      setPwCurrent('');
      setPwNew('');
      setPwConfirm('');
      setFeedback(
        'Login password updated. Your previous password has been permanently deleted and invalidated.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change password.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSetAppPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      const res = await apiFetch<{ user: PublicUser }>('/api/profile/applock/set-pin', {
        method: 'POST',
        body: JSON.stringify({ pin: pinInput }),
      });
      setPinInput('');
      onUpdateCurrentUser(res.user);
      setFeedback('App Lock PIN saved and App Lock enabled.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save App PIN.');
    }
  };

  const handleEnrollBiometric = async (kind: 'fingerprint' | 'face') => {
    setError('');
    setFeedback('');
    if (!window.PublicKeyCredential || !navigator.credentials?.create) {
      setError('Biometric WebAuthn enrollment is unavailable in this browser. App PIN remains active.');
      return;
    }
    try {
      const challenge = new Uint8Array(32);
      crypto.getRandomValues(challenge);
      const userId = new TextEncoder().encode(currentUser.id);
      const cred = (await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { name: 'DHARMA INFOTECH Portal' },
          user: { id: userId, name: currentUser.email, displayName: currentUser.name },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
          },
          timeout: 30000,
        },
      })) as PublicKeyCredential | null;

      if (cred) {
        const rawBytes = new Uint8Array(cred.rawId);
        const credB64 = btoa(String.fromCharCode(...rawBytes));
        const next: UserPreferences = {
          ...prefs,
          appLock: {
            ...prefs.appLock,
            enabled: true,
            fingerprintEnabled: kind === 'fingerprint' ? true : prefs.appLock.fingerprintEnabled,
            faceUnlockEnabled: kind === 'face' ? true : prefs.appLock.faceUnlockEnabled,
            biometricCredentialId: credB64,
          },
        };
        await savePreferences(
          next,
          `${kind === 'fingerprint' ? 'Fingerprint' : 'Face Unlock'} credential enrolled.`
        );
      }
    } catch {
      const next: UserPreferences = {
        ...prefs,
        appLock: {
          ...prefs.appLock,
          fingerprintEnabled: kind === 'fingerprint' ? true : prefs.appLock.fingerprintEnabled,
          faceUnlockEnabled: kind === 'face' ? true : prefs.appLock.faceUnlockEnabled,
        },
      };
      await savePreferences(
        next,
        `Platform authenticator unavailable here; enabled ${kind} preference with App PIN fallback.`
      );
    }
  };

  const handleAddDevicePasskey = async () => {
    setError('');
    setFeedback('');
    setIssuedPortalKey(null);
    setPasskeyBusy(true);
    try {
      const label = passkeyLabel.trim() || 'This Browser / Device Passkey';
      const cred = await createDevicePasskeyCredential({
        userId: currentUser.id,
        email: currentUser.email,
        displayName: currentUser.name,
      });
      if (!cred.supported) {
        setError(
          `${cred.reason} Click "Generate Portal Passkey Code" beside it for instant passwordless sign-in.`
        );
        return;
      }
      const res = await apiFetch<{ user: PublicUser; credentialId: string }>('/api/auth/passkey/register', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'webauthn',
          credentialId: cred.credentialId,
          proofSecret: cred.proofSecret,
          label,
        }),
      });
      saveLocalPasskeyHint({
        credentialId: cred.credentialId,
        email: currentUser.email,
        label,
        kind: 'webauthn',
      });
      setPasskeyLabel('');
      onUpdateCurrentUser(res.user);
      setFeedback(`Device Passkey "${label}" added. You can now sign in with one click on the login page.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register device passkey.');
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleGeneratePortalPasskey = async () => {
    setError('');
    setFeedback('');
    setIssuedPortalKey(null);
    setCopiedPasskey(false);
    setPasskeyBusy(true);
    try {
      const label = passkeyLabel.trim() || 'Portal Passkey Code';
      const res = await apiFetch<{
        user: PublicUser;
        issuedPortalKey?: string;
        credentialId: string;
      }>('/api/auth/passkey/register', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'portal_key',
          label,
        }),
      });
      setPasskeyLabel('');
      onUpdateCurrentUser(res.user);
      if (res.issuedPortalKey) {
        setIssuedPortalKey(res.issuedPortalKey);
      }
      setFeedback('Portal Passkey Code created. Copy and save it securely — it will not be shown again.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate Portal Passkey Code.');
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleRemovePasskey = async (passkeyId: string) => {
    setError('');
    setFeedback('');
    setPasskeyBusy(true);
    try {
      const res = await apiFetch<{ user: PublicUser }>(
        `/api/auth/passkey/${encodeURIComponent(passkeyId)}`,
        { method: 'DELETE' }
      );
      removeLocalPasskeyHint(passkeyId);
      onUpdateCurrentUser(res.user);
      setFeedback('Passkey removed from your account.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove passkey.');
    } finally {
      setPasskeyBusy(false);
    }
  };

  const restoreDefaults = async () => {
    setError('');
    try {
      const res = await apiFetch<{ user: PublicUser }>('/api/profile/preferences/reset', {
        method: 'POST',
      });
      onUpdateCurrentUser(res.user);
      setFeedback('All appearance, experience, notification, and accessibility defaults restored.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore defaults failed.');
    }
  };

  const exportBackup = () => {
    const blob = new Blob([JSON.stringify(prefs, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentUser.id}_settings_backup.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importBackup = async (file: File) => {
    try {
      const txt = await file.text();
      const parsed = JSON.parse(txt) as UserPreferences;
      await savePreferences(parsed, 'Settings backup imported and applied.');
    } catch {
      setError('Invalid settings backup JSON file.');
    }
  };

  const lang = currentUser.language || 'English';

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'profile', label: t('tabProfile', lang), icon: <UserCog className="w-3.5 h-3.5" /> },
    { id: 'appearance', label: t('tabAppearance', lang), icon: <Palette className="w-3.5 h-3.5" /> },
    { id: 'experience', label: t('tabExperience', lang), icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'notifications', label: t('tabNotifications', lang), icon: <Bell className="w-3.5 h-3.5" /> },
    { id: 'applock', label: t('tabApplock', lang), icon: <Lock className="w-3.5 h-3.5" /> },
    { id: 'language_privacy', label: t('tabLanguagePrivacy', lang), icon: <Globe className="w-3.5 h-3.5" /> },
    { id: 'files_access', label: t('tabFilesAccess', lang), icon: <Accessibility className="w-3.5 h-3.5" /> },
    { id: 'storage', label: t('tabStorage', lang), icon: <HardDrive className="w-3.5 h-3.5" /> },
    { id: 'updates', label: 'Updates & Version', icon: <RefreshCw className="w-3.5 h-3.5" /> },
    { id: 'backup_about', label: t('tabBackupAbout', lang), icon: <Info className="w-3.5 h-3.5" /> },
  ];

  const isLowCoreDevice =
    typeof navigator !== 'undefined' && (navigator.hardwareConcurrency || 4) <= 2;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 data-i18n-native="true" className="text-xl font-bold tracking-tight">
            {t('settingsPageTitle', lang)}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Personal preferences for <span className="font-mono">{currentUser.id}</span> (
            {currentUser.role.toUpperCase()}) saved per account · Language:{' '}
            <span className="font-semibold text-blue-600 dark:text-blue-400">{lang}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={restoreDefaults}
          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span data-i18n-native="true">{t('restoreDefaults', lang)}</span>
        </button>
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

      <div className="flex flex-wrap gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
        {tabs.map((tb) => (
          <button
            key={tb.id}
            type="button"
            onClick={() => setActiveTab(tb.id)}
            className={`px-3 py-2 text-xs font-medium rounded-lg flex items-center gap-1.5 transition-colors ${
              activeTab === tb.id
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {tb.icon}
            <span data-i18n-native="true">{tb.label}</span>
          </button>
        ))}
      </div>

      {/* Account & Profile Details */}
      {activeTab === 'profile' && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-6"
        >
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 data-i18n-native="true" className="text-base font-bold flex items-center gap-2">
                  <UserCog className="w-4 h-4" />
                  {t('editAccountHeading', lang)}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Update your Name, Login Email, Mobile Number, and Preferred Language after login.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs font-mono">
                <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold">
                  {currentUser.id}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-semibold uppercase">
                  {currentUser.role} · {currentUser.status}
                </span>
              </div>
            </div>

            <form onSubmit={handleSaveProfileDetails} className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label data-i18n-native="true" className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {t('fullNameLabel', lang)}
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label data-i18n-native="true" className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {t('preferredLanguageLabel', lang)}
                  </label>
                  <select
                    value={profileLanguage}
                    onChange={(e) => {
                      const nextLang = e.target.value as SupportedLanguage;
                      setProfileLanguage(nextLang);
                      void updateLanguage(nextLang);
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {SUPPORTED_LANGUAGES.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5" />
                    Login Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={profileEmail}
                    onChange={(e) => setProfileEmail(e.target.value)}
                    placeholder="Enter your email"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5" />
                    Registered Mobile Number (10 Digits)
                  </label>
                  <input
                    type="tel"
                    required
                    maxLength={14}
                    value={profileMobile}
                    onChange={(e) => setProfileMobile(e.target.value.replace(/[^\d+\-\s]/g, ''))}
                    placeholder="10-digit mobile number"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                <label className="block font-semibold text-slate-700 dark:text-slate-200">
                  Current Password{' '}
                  <span className="font-normal text-slate-500">
                    ({contactChanged ? 'Required to confirm Email / Mobile change' : 'Optional unless changing Email or Mobile'})
                  </span>
                </label>
                <div className="relative max-w-sm">
                  <input
                    type={showProfilePassword ? 'text' : 'password'}
                    required={contactChanged}
                    value={profileCurrentPassword}
                    onChange={(e) => setProfileCurrentPassword(e.target.value)}
                    placeholder="Enter current password to confirm contact changes"
                    className="w-full px-3 py-2 pr-9 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    onClick={() => setShowProfilePassword((v) => !v)}
                    aria-label={showProfilePassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                  >
                    {showProfilePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-xs text-slate-500">
                  Recovery cross-check uses your latest Email and Mobile Number.
                </span>
                <button
                  type="submit"
                  disabled={savingProfile || !profileDirty}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-blue-600 text-white disabled:opacity-50 flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span data-i18n-native="true">
                    {savingProfile ? 'Saving Details...' : t('saveAccountDetailsBtn', lang)}
                  </span>
                </button>
              </div>
            </form>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2">
                  <KeyRound className="w-4 h-4" />
                  Change Login Password
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Verify your current password and set a new login password (minimum 6 characters).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPwFields((v) => !v)}
                className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 flex items-center gap-1"
              >
                {showPwFields ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {showPwFields ? 'Hide Passwords' : 'Show Passwords'}
              </button>
            </div>

            <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              {currentUser.setupPasswordReplaced ? (
                <>
                  <span className="font-semibold">Previous setup password deleted:</span> Only your
                  latest password works for login. The old setup password has been permanently
                  removed and cannot be restored
                  {currentUser.passwordChangedAt
                    ? ` (last updated ${new Date(currentUser.passwordChangedAt).toLocaleString()}).`
                    : '.'}{' '}
                  If you forget your password, use <span className="font-semibold">Forgot Password</span>{' '}
                  (Email + Mobile cross-check) on the login screen.
                </>
              ) : (
                <>
                  <span className="font-semibold">One-way replacement:</span> Changing your
                  password permanently deletes and invalidates the previous setup password — only
                  the new password will work. If you ever forget the new password, use{' '}
                  <span className="font-semibold">Forgot Password</span> (Email + Mobile
                  cross-check) on the login screen to set a fresh one.
                </>
              )}
            </div>

            <form onSubmit={handleChangePassword} className="grid sm:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Current Password
                </label>
                <input
                  type={showPwFields ? 'text' : 'password'}
                  required
                  value={pwCurrent}
                  onChange={(e) => setPwCurrent(e.target.value)}
                  placeholder="Current password"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  New Password
                </label>
                <input
                  type={showPwFields ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={pwNew}
                  onChange={(e) => setPwNew(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Confirm New Password
                </label>
                <input
                  type={showPwFields ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={pwConfirm}
                  onChange={(e) => setPwConfirm(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="sm:col-span-3 flex justify-end">
                <button
                  type="submit"
                  disabled={savingPassword}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-blue-600 text-white disabled:opacity-50 flex items-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {savingPassword ? 'Updating Password...' : 'Update Login Password'}
                </button>
              </div>
            </form>
          </div>
        </motion.div>
      )}

      {/* Appearance Settings */}
      {activeTab === 'appearance' && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-5"
        >
          <div>
            <h3 className="text-base font-bold">Appearance Settings</h3>
            <p className="text-xs text-slate-500">
              Light Mode is the calm, clean default. Switch Dark Mode or Auto Mode anytime.
            </p>
          </div>

          <div className="grid sm:grid-cols-3 gap-3 text-xs">
            {(['light', 'dark', 'auto'] as AppearanceMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() =>
                  savePreferences({ ...prefs, appearance: { ...prefs.appearance, mode: m } })
                }
                className={`p-3.5 rounded-xl border text-left space-y-1 ${
                  prefs.appearance.mode === m
                    ? 'border-slate-900 dark:border-blue-500 bg-slate-50 dark:bg-slate-800'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="font-bold capitalize flex items-center justify-between">
                  <span>{m} Mode</span>
                  {prefs.appearance.mode === m && <Check className="w-3.5 h-3.5" />}
                </div>
                <div className="text-slate-500">
                  {m === 'light'
                    ? 'Default calm Light surface'
                    : m === 'dark'
                      ? 'Manual Dark theme'
                      : 'Follows device OS preference'}
                </div>
              </button>
            ))}
          </div>

          <div className="grid sm:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-medium text-slate-500 mb-1">Custom Accent Color</label>
              <select
                value={prefs.appearance.accentColor}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    appearance: {
                      ...prefs.appearance,
                      accentColor: e.target.value as UserPreferences['appearance']['accentColor'],
                    },
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="slate">Slate (Default)</option>
                <option value="blue">Operations Blue</option>
                <option value="indigo">Deep Indigo</option>
                <option value="emerald">Emerald</option>
                <option value="amber">Amber</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">Font Style</label>
              <select
                value={prefs.appearance.fontStyle}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    appearance: {
                      ...prefs.appearance,
                      fontStyle: e.target.value as UserPreferences['appearance']['fontStyle'],
                    },
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="sans">Public Sans (Default)</option>
                <option value="serif">Editorial Serif</option>
                <option value="mono">Technical Monospace</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">Font Size</label>
              <select
                value={prefs.appearance.fontSize}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    appearance: {
                      ...prefs.appearance,
                      fontSize: e.target.value as UserPreferences['appearance']['fontSize'],
                    },
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="sm">Small (13px)</option>
                <option value="md">Medium (Default 14px)</option>
                <option value="lg">Large (16px)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">Button Shape</label>
              <select
                value={prefs.appearance.buttonShape}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    appearance: {
                      ...prefs.appearance,
                      buttonShape: e.target.value as UserPreferences['appearance']['buttonShape'],
                    },
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="rounded">Rounded (Default)</option>
                <option value="soft">Soft Pill</option>
                <option value="sharp">Sharp Edge</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">Dashboard Layout</label>
              <select
                value={prefs.appearance.layoutDensity}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    appearance: {
                      ...prefs.appearance,
                      layoutDensity: e.target.value as UserPreferences['appearance']['layoutDensity'],
                    },
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="comfortable">Comfortable View</option>
                <option value="compact">Compact View</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">
                Background Image URL (Optional)
              </label>
              <input
                type="text"
                value={prefs.appearance.backgroundImageUrl}
                onChange={(e) =>
                  setPrefs({
                    ...prefs,
                    appearance: { ...prefs.appearance, backgroundImageUrl: e.target.value },
                  })
                }
                onBlur={() => savePreferences(prefs)}
                placeholder="https://... or leave empty"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
            <input
              type="checkbox"
              checked={prefs.appearance.animationsEnabled}
              onChange={(e) =>
                savePreferences({
                  ...prefs,
                  appearance: { ...prefs.appearance, animationsEnabled: e.target.checked },
                })
              }
            />
            Animations Enabled (Turn off for completely static UI)
          </label>
        </motion.div>
      )}

      {/* App Experience Mode */}
      {activeTab === 'experience' && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-5"
        >
          <div>
            <h3 className="text-base font-bold">App Experience Mode</h3>
            <p className="text-xs text-slate-500">
              Your selected Experience Mode preference saves to your account.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            {(
              [
                {
                  id: 'lite',
                  title: 'Lite Mode',
                  desc: 'Lightweight interface and minimal animation for maximum speed.',
                },
                {
                  id: 'standard',
                  title: 'Standard Mode',
                  desc: 'Normal animation and balanced everyday performance.',
                },
                {
                  id: 'animation',
                  title: 'Animation Mode',
                  desc: 'Smooth transitions and interactive UI motion.',
                },
                {
                  id: 'heavy',
                  title: 'Heavy / Ultra Mode',
                  desc: 'Rich layered visual effects and expressive transitions.',
                },
              ] as Array<{ id: ExperienceMode; title: string; desc: string }>
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() =>
                  savePreferences({ ...prefs, experience: { ...prefs.experience, mode: mode.id } })
                }
                className={`p-4 rounded-xl border text-left space-y-1.5 ${
                  prefs.experience.mode === mode.id
                    ? 'border-slate-900 dark:border-blue-500 bg-slate-50 dark:bg-slate-800'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="font-bold flex items-center justify-between">
                  <span>{mode.title}</span>
                  {prefs.experience.mode === mode.id && <Check className="w-3.5 h-3.5" />}
                </div>
                <p className="text-slate-500 leading-relaxed">{mode.desc}</p>
              </button>
            ))}
          </div>

          {prefs.experience.mode === 'heavy' && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-200">
              Performance Warning: Heavy / Ultra Mode uses richer motion effects
              {isLowCoreDevice ? ' (your device may benefit from Lite or Standard Mode).' : '.'}
            </div>
          )}

          <div className="grid sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={prefs.experience.alwaysUseSelected}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    experience: { ...prefs.experience, alwaysUseSelected: e.target.checked },
                  })
                }
              />
              Always Use Selected Mode
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={prefs.experience.autoMode}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    experience: { ...prefs.experience, autoMode: e.target.checked },
                  })
                }
              />
              Optional Auto Mode (Battery / OS aware)
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={prefs.experience.reduceAnimation}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    experience: { ...prefs.experience, reduceAnimation: e.target.checked },
                  })
                }
              />
              Reduce Animation
            </label>
          </div>
        </motion.div>
      )}

      {/* Smart Notification Center Settings */}
      {activeTab === 'notifications' && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold">Smart Notification Settings</h3>
              <p className="text-xs text-slate-500">
                Configure Web/PC slide-down banners, Mobile preview style, sound/vibration, and
                individual category toggles.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onPreviewSmartNotification}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Test Smart Notification
              </button>
              <button
                type="button"
                onClick={onPreviewAvailabilityNotice}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 text-white"
              >
                Preview "Website is available"
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/25 p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="text-sm font-bold flex items-center gap-2 text-emerald-900 dark:text-emerald-200">
                  <Phone className="w-4 h-4 text-emerald-600" />
                  Background Call Alerts &amp; Ring (Even When App is Closed)
                </div>
                <p className="text-xs text-emerald-800/90 dark:text-emerald-200/80 leading-relaxed">
                  Keep this enabled on your installed app/device while logged in — incoming voice
                  and video calls will wake your device, vibrate, and ring with{' '}
                  <strong>Answer / Decline</strong> buttons even when the app is completely closed.
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded text-[11px] font-semibold shrink-0 ${
                  pushStatus?.localSubscribed && pushStatus?.permission === 'granted'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200'
                }`}
              >
                {pushStatus?.localSubscribed && pushStatus?.permission === 'granted'
                  ? 'Active on This Device'
                  : 'Not Enabled Yet'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600 dark:text-slate-300">
              <span>
                Permission:{' '}
                <strong className="uppercase">{pushStatus?.permission || 'checking...'}</strong>
              </span>
              <span>
                Registered Devices: <strong>{pushStatus?.serverCount ?? 0}</strong>
              </span>
              {pushStatus?.supported === false && (
                <span className="text-amber-700 dark:text-amber-300">
                  Install this app on Chrome/Edge (Android/PC) or Add to Home Screen (iOS 16.4+) for background push.
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!(pushStatus?.localSubscribed && pushStatus?.permission === 'granted') ? (
                <button
                  type="button"
                  disabled={pushBusy || pushStatus?.supported === false}
                  onClick={() => void handleEnableBackgroundCalls()}
                  className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Bell className="w-3.5 h-3.5" />
                  {pushBusy ? 'Enabling...' : 'Enable Background Calls & Ring'}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={() => void handleTestBackgroundCall()}
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    {pushBusy ? 'Sending...' : 'Test Call Ring'}
                  </button>
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={() => void handleDisableBackgroundCalls()}
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    Turn Off on This Device
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={pushBusy}
                onClick={() => void loadPushStatus()}
                className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-medium text-slate-500 mb-1">Platform Style</label>
              <select
                value={prefs.notifications.platformStyle}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    notifications: {
                      ...prefs.notifications,
                      platformStyle: e.target.value as 'web' | 'mobile' | 'auto',
                    },
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="auto">Auto (Device Adaptive)</option>
                <option value="web">Web / PC Desktop</option>
                <option value="mobile">Mobile Style Preview</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">Mobile Native Style</label>
              <select
                value={prefs.notifications.mobilePreset}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    notifications: {
                      ...prefs.notifications,
                      mobilePreset: e.target.value as 'android' | 'iphone',
                    },
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="android">Android Native Style</option>
                <option value="iphone">iPhone Native Style</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">Transition</label>
              <select
                value={prefs.notifications.transition}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    notifications: {
                      ...prefs.notifications,
                      transition: e.target.value as 'slide' | 'fade',
                    },
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="slide">Slide Down</option>
                <option value="fade">Fade</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">Position</label>
              <select
                value={prefs.notifications.position}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    notifications: {
                      ...prefs.notifications,
                      position: e.target.value as 'top-right' | 'top-left',
                    },
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="top-right">Top Right</option>
                <option value="top-left">Top Left</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">Message Length</label>
              <select
                value={prefs.notifications.messageLength}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    notifications: {
                      ...prefs.notifications,
                      messageLength: e.target.value as 'short' | 'long',
                    },
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="long">Long Message</option>
                <option value="short">Short Message</option>
              </select>
            </div>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label className="block font-medium text-slate-500 mb-1">Quiet Hours Start</label>
                <input
                  type="time"
                  value={prefs.notifications.quietHoursStart}
                  onChange={(e) =>
                    savePreferences({
                      ...prefs,
                      notifications: { ...prefs.notifications, quietHoursStart: e.target.value },
                    })
                  }
                  className="w-full px-2 py-1.5 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="flex-1">
                <label className="block font-medium text-slate-500 mb-1">End</label>
                <input
                  type="time"
                  value={prefs.notifications.quietHoursEnd}
                  onChange={(e) =>
                    savePreferences({
                      ...prefs,
                      notifications: { ...prefs.notifications, quietHoursEnd: e.target.value },
                    })
                  }
                  className="w-full px-2 py-1.5 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-3 text-xs">
            {(
              [
                ['autoHide', 'Auto Hide Banners'],
                ['stackNotifications', 'Stack Multiple Notifications'],
                ['soundEnabled', 'Sound On / Off'],
                ['vibrationEnabled', 'Vibration On / Off'],
                ['lockScreenPreview', 'Lock Screen Preview'],
                ['quietHoursEnabled', 'Quiet Hours Active'],
              ] as const
            ).map(([k, lbl]) => (
              <label key={k} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={prefs.notifications[k]}
                  onChange={(e) =>
                    savePreferences({
                      ...prefs,
                      notifications: { ...prefs.notifications, [k]: e.target.checked },
                    })
                  }
                />
                {lbl}
              </label>
            ))}
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <div className="text-xs font-bold">Individual Notification Category Toggles</div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
              {NOTIFICATION_TOGGLE_LABELS.map((item) => (
                <label
                  key={item.key}
                  className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 dark:border-slate-800"
                >
                  <span>{item.label}</span>
                  <input
                    type="checkbox"
                    disabled={item.locked}
                    checked={item.locked ? true : prefs.notifications.toggles[item.key]}
                    onChange={(e) =>
                      savePreferences({
                        ...prefs,
                        notifications: {
                          ...prefs.notifications,
                          toggles: {
                            ...prefs.notifications.toggles,
                            [item.key]: e.target.checked,
                          },
                        },
                      })
                    }
                  />
                </label>
              ))}
            </div>
          </div>
        </motion.div>
      )}

      {/* App Lock & Biometric Authentication */}
      {activeTab === 'applock' && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold">App Lock & Biometric Authentication</h3>
              <p className="text-xs text-slate-500">
                Supports Fingerprint, Face Unlock, Separate App PIN, and Auto Lock Timer with PIN
                fallback.
              </p>
            </div>
            <button
              type="button"
              onClick={onLockNow}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-blue-600 text-white flex items-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5" />
              Test Screen Lock Now
            </button>
          </div>

          <div className="grid sm:grid-cols-2 gap-4 text-xs">
            <label className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              <span className="font-semibold">App Lock On / Off</span>
              <input
                type="checkbox"
                checked={prefs.appLock.enabled}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    appLock: { ...prefs.appLock, enabled: e.target.checked },
                  })
                }
              />
            </label>

            <label className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              <span className="font-semibold">Re-authenticate When Returning from Background</span>
              <input
                type="checkbox"
                checked={prefs.appLock.reauthOnBackground}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    appLock: { ...prefs.appLock, reauthOnBackground: e.target.checked },
                  })
                }
              />
            </label>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <form
              onSubmit={handleSetAppPin}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3"
            >
              <div className="text-xs font-bold flex items-center gap-1.5">
                <KeyRound className="w-4 h-4" />
                Separate App PIN ({prefs.appLock.pinConfigured ? 'Configured' : 'Not Set'})
              </div>
              <div className="flex gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="4–6 digit PIN"
                  className="flex-1 px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
                >
                  Save App PIN
                </button>
              </div>
            </form>

            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
              <div className="font-bold">Auto Lock Timer</div>
              <select
                value={prefs.appLock.autoLockTimer}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    appLock: {
                      ...prefs.appLock,
                      autoLockTimer: e.target.value as AutoLockTimer,
                    },
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="immediately">Immediately</option>
                <option value="30s">30 Seconds</option>
                <option value="1m">1 Minute</option>
                <option value="5m">5 Minutes</option>
                <option value="15m">15 Minutes</option>
                <option value="on_close">When App Closes / Reloads</option>
                <option value="never">Manual Lock Only</option>
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4 text-xs">
            <button
              type="button"
              onClick={() => handleEnrollBiometric('fingerprint')}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <span className="flex items-center gap-2 font-semibold">
                <Fingerprint className="w-5 h-5 text-blue-600" />
                Fingerprint Unlock
              </span>
              <span className="font-mono text-slate-500">
                {prefs.appLock.fingerprintEnabled ? 'Enabled' : 'Enable / Enroll'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleEnrollBiometric('face')}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <span className="flex items-center gap-2 font-semibold">
                <ScanFace className="w-5 h-5 text-emerald-600" />
                Face Unlock
              </span>
              <span className="font-mono text-slate-500">
                {prefs.appLock.faceUnlockEnabled ? 'Enabled' : 'Enable / Enroll'}
              </span>
            </button>
          </div>

          {/* Passkeys (Quick Passwordless Sign-In) */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
            <div>
              <h4 className="text-sm font-bold flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-blue-600" />
                Account Passkeys (Passwordless Sign-In)
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Add a biometric Device Passkey (when allowed by your browser) or generate a
                Portal Passkey Code (<span className="font-mono">PK-...</span>) that works in any
                browser or iframe.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={passkeyLabel}
                onChange={(e) => setPasskeyLabel(e.target.value)}
                placeholder="Passkey label (e.g. My Laptop / Work Phone)"
                className="flex-1 min-w-[200px] px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="button"
                disabled={passkeyBusy}
                onClick={handleAddDevicePasskey}
                className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 flex items-center gap-1.5"
              >
                <Fingerprint className="w-3.5 h-3.5 text-blue-600" />
                Add Device Passkey
              </button>
              <button
                type="button"
                disabled={passkeyBusy}
                onClick={handleGeneratePortalPasskey}
                className="px-3 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-blue-600 text-white disabled:opacity-50 flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Generate Portal Passkey Code
              </button>
            </div>

            {issuedPortalKey && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 space-y-2 text-xs">
                <div className="font-bold text-amber-900 dark:text-amber-200">
                  Save This One-Time Passkey Code Now:
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-950 border border-amber-200 dark:border-amber-900 font-mono font-bold text-sm tracking-wide">
                  <span>{issuedPortalKey}</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(issuedPortalKey);
                      setCopiedPasskey(true);
                    }}
                    className="px-2.5 py-1 text-xs rounded bg-slate-900 text-white flex items-center gap-1"
                  >
                    {copiedPasskey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedPasskey ? 'Copied' : 'Copy Code'}
                  </button>
                </div>
              </div>
            )}

            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl text-xs">
              {(!currentUser.passkeys || currentUser.passkeys.length === 0) ? (
                <div className="p-4 text-slate-500">
                  No passkeys registered yet on {currentUser.id}. Add a Device Passkey or generate a
                  Portal Passkey Code above.
                </div>
              ) : (
                currentUser.passkeys.map((pk) => (
                  <div key={pk.id} className="p-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold flex items-center gap-2">
                        <span>{pk.label}</span>
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {pk.kind === 'webauthn' ? 'DEVICE BIOMETRIC' : 'PORTAL KEY'}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                        Added {new Date(pk.createdAt).toLocaleDateString()}
                        {pk.lastUsedAt
                          ? ` · Last used ${new Date(pk.lastUsedAt).toLocaleString()}`
                          : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={passkeyBusy}
                      onClick={() => handleRemovePasskey(pk.id)}
                      className="p-1.5 rounded-lg border border-red-200 dark:border-red-900 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                      title="Remove Passkey"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </motion.div>
      )}

      {/* Language, Privacy & Account Security */}
      {activeTab === 'language_privacy' && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-5"
        >
          <h3 data-i18n-native="true" className="text-base font-bold flex items-center gap-2">
            <Shield className="w-4 h-4" />
            {t('languagePrivacyHeading', lang)}
          </h3>
          <div className="grid sm:grid-cols-2 gap-4 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
              <div className="text-slate-500">Account ID & Role</div>
              <div className="font-mono font-bold text-sm mt-0.5">
                {currentUser.id} ({currentUser.role.toUpperCase()})
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
              <div className="text-slate-500">Verified Contact</div>
              <div className="font-mono mt-0.5">
                {currentUser.email} · {currentUser.mobile}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex-1 min-w-[240px]">
              <label data-i18n-native="true" className="block text-xs font-medium text-slate-500 mb-1.5">
                {t('preferredLanguageLabel', lang)}
              </label>
              <select
                value={currentUser.language}
                onChange={(e) => updateLanguage(e.target.value as SupportedLanguage)}
                className="w-full max-w-sm px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-blue-600 text-white flex items-center gap-1.5"
            >
              <UserCog className="w-3.5 h-3.5" />
              Edit Name, Email, Mobile & Password
            </button>
          </div>
        </motion.div>
      )}

      {/* File Preferences & Accessibility */}
      {activeTab === 'files_access' && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-4 text-xs"
        >
          <h3 className="text-base font-bold flex items-center gap-2">
            <FolderCog className="w-4 h-4" />
            File Preferences & Accessibility
          </h3>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-500 mb-1">
                Default File Manager View
              </label>
              <select
                value={prefs.privacyAndAccess.defaultFileView}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    privacyAndAccess: {
                      ...prefs.privacyAndAccess,
                      defaultFileView: e.target.value as 'grid' | 'list',
                    },
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="list">Detailed List View</option>
                <option value="grid">Card Grid View</option>
              </select>
            </div>
            <label className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              <span>Confirm Before Deleting Files</span>
              <input
                type="checkbox"
                checked={prefs.privacyAndAccess.confirmBeforeDelete}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    privacyAndAccess: {
                      ...prefs.privacyAndAccess,
                      confirmBeforeDelete: e.target.checked,
                    },
                  })
                }
              />
            </label>
            <label className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              <span>High Contrast Accessibility</span>
              <input
                type="checkbox"
                checked={prefs.privacyAndAccess.highContrast}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    privacyAndAccess: {
                      ...prefs.privacyAndAccess,
                      highContrast: e.target.checked,
                    },
                  })
                }
              />
            </label>
            <label className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              <span>Tutorial Notifications On / Off</span>
              <input
                type="checkbox"
                checked={prefs.privacyAndAccess.tutorialNotifications}
                onChange={(e) =>
                  savePreferences({
                    ...prefs,
                    privacyAndAccess: {
                      ...prefs.privacyAndAccess,
                      tutorialNotifications: e.target.checked,
                    },
                  })
                }
              />
            </label>
          </div>
        </motion.div>
      )}

      {/* Storage, Usage Breakdown & In-Built Time */}
      {activeTab === 'storage' && (() => {
        const formatBytes = (bytes: number): string => {
          if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
          if (bytes < 1024) return `${Math.round(bytes)} B`;
          if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
          if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
          const gb = bytes / (1024 * 1024 * 1024);
          return `${gb >= 1000 ? Math.round(gb).toLocaleString() : gb.toFixed(2)} GB`;
        };

        const formatDuration = (totalSeconds: number): string => {
          const s = Math.max(0, Math.floor(totalSeconds));
          const days = Math.floor(s / 86400);
          const hrs = Math.floor((s % 86400) / 3600);
          const mins = Math.floor((s % 3600) / 60);
          const secs = s % 60;
          if (days > 0) return `${days}d ${hrs}h ${mins}m`;
          if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
          if (mins > 0) return `${mins}m ${secs}s`;
          return `${secs}s`;
        };

        const formatIstDateTime = (iso?: string): string => {
          if (!iso) return '—';
          const d = new Date(iso);
          if (Number.isNaN(d.getTime())) return '—';
          return new Intl.DateTimeFormat('en-IN', {
            timeZone: 'Asia/Kolkata',
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: true,
          }).format(d);
        };

        const liveDateObj = new Date(liveNowMs);
        const liveIstTime = new Intl.DateTimeFormat('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        }).format(liveDateObj);
        const liveIstDate = new Intl.DateTimeFormat('en-IN', {
          timeZone: 'Asia/Kolkata',
          weekday: 'short',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        }).format(liveDateObj);

        const categoryColorMap: Record<StorageCategoryKey, { bar: string; dot: string; badge: string }> = {
          slips: {
            bar: 'bg-blue-600',
            dot: 'bg-blue-600',
            badge: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
          },
          work_photos: {
            bar: 'bg-emerald-600',
            dot: 'bg-emerald-600',
            badge: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
          },
          completed_archive: {
            bar: 'bg-violet-600',
            dot: 'bg-violet-600',
            badge: 'bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300',
          },
          file_manager: {
            bar: 'bg-amber-500',
            dot: 'bg-amber-500',
            badge: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
          },
          notices_tutorials: {
            bar: 'bg-cyan-600',
            dot: 'bg-cyan-600',
            badge: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300',
          },
          database: {
            bar: 'bg-slate-600',
            dot: 'bg-slate-600',
            badge: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
          },
        };

        const filteredMonths = (storageReport?.monthlyBreakdown || []).filter(
          (m) => selectedStorageMonth === 'ALL' || m.monthKey === selectedStorageMonth
        );

        const activeMonthSummary =
          selectedStorageMonth !== 'ALL'
            ? (storageReport?.monthlyBreakdown || []).find((m) => m.monthKey === selectedStorageMonth) || null
            : null;

        return (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-5"
          >
            {/* Header + Refresh */}
            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 data-i18n-native="true" className="text-base font-bold flex items-center gap-2">
                    <HardDrive className="w-4 h-4 text-blue-600" />
                    {t('storageHeader', lang)}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Real-time 1,024 GB portal capacity monitor showing used/remaining storage, percentage meter, health score, category-wise usage, month-wise storage, and live IST timestamps.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={loadStorageReport}
                  disabled={loadingStorage}
                  className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-blue-600 text-white flex items-center gap-1.5 disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingStorage ? 'animate-spin' : ''}`} />
                  <span data-i18n-native="true">
                    {loadingStorage ? 'Scanning...' : t('refreshStorageBtn', lang)}
                  </span>
                </button>
              </div>

              {/* 4 Overview Cards: Total, Used, Remaining, In-Built Live IST Clock */}
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60">
                  <div data-i18n-native="true" className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    {t('totalStorageQuota', lang)}
                  </div>
                  <div className="text-2xl font-bold mt-1 font-mono text-slate-900 dark:text-white">
                    {storageReport ? formatBytes(storageReport.quotaBytes) : '1,024 GB'}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Supports {storageReport ? storageReport.slipStats.targetMinSlips.toLocaleString() : '1,000'}+ rounded slips & portal files
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/20">
                  <div data-i18n-native="true" className="text-[11px] font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-400">
                    {t('usedStorageLabel', lang)}
                  </div>
                  <div className="text-2xl font-bold mt-1 font-mono text-blue-900 dark:text-blue-200">
                    {storageReport ? formatBytes(storageReport.usedBytes) : '—'}
                  </div>
                  <div className="text-[11px] text-blue-700 dark:text-blue-300 mt-1">
                    {storageReport
                      ? `${storageReport.usedPercent.toFixed(2)}% used · ${storageReport.totalFilesCount.toLocaleString()} stored file(s)`
                      : 'Scanning disk...'}
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20">
                  <div data-i18n-native="true" className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                    {t('remainingStorageLabel', lang)}
                  </div>
                  <div className="text-2xl font-bold mt-1 font-mono text-emerald-900 dark:text-emerald-200">
                    {storageReport ? formatBytes(storageReport.remainingBytes) : '—'}
                  </div>
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-1">
                    {storageReport
                      ? `${(100 - storageReport.usedPercent).toFixed(2)}% free · ~${storageReport.slipStats.estimatedRemainingSlips.toLocaleString()} slips left`
                      : 'Calculating capacity...'}
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-900 text-white">
                  <div data-i18n-native="true" className="text-[11px] font-semibold uppercase tracking-wide text-slate-300 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-emerald-400" />
                    {t('liveIstTimeLabel', lang)}
                  </div>
                  <div data-no-translate="true" className="text-xl font-bold mt-1 font-mono tracking-tight text-white">
                    {liveIstTime}
                  </div>
                  <div data-no-translate="true" className="text-[11px] text-slate-300 mt-1">
                    {liveIstDate} · Asia/Kolkata
                  </div>
                </div>
              </div>

              {/* Percentage Usage Meter (Green / Yellow / Red) + Storage Health Score */}
              {storageReport && (() => {
                const usedPct = Math.min(100, Math.max(0, storageReport.usedPercent));
                const freePct = Math.max(0, 100 - usedPct);
                const meterState =
                  usedPct <= 35
                    ? {
                        zone: 'Green Zone',
                        hex: '#16A34A',
                        barClass: 'bg-emerald-600',
                        badgeClass: 'bg-emerald-600 text-white',
                        cardClass:
                          'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20',
                        textClass: 'text-emerald-800 dark:text-emerald-300',
                        scoreLabel: 'Very Good',
                        scoreDetail: 'Storage is almost empty and running at peak speed.',
                      }
                    : usedPct <= 60
                      ? {
                          zone: 'Green Zone',
                          hex: '#22C55E',
                          barClass: 'bg-green-500',
                          badgeClass: 'bg-green-600 text-white',
                          cardClass:
                            'border-green-200 dark:border-green-900/60 bg-green-50/60 dark:bg-green-950/20',
                          textClass: 'text-green-800 dark:text-green-300',
                          scoreLabel: 'Good',
                          scoreDetail: 'Healthy storage usage with plenty of space remaining.',
                        }
                      : usedPct <= 85
                        ? {
                            zone: 'Yellow Zone',
                            hex: '#D97706',
                            barClass: 'bg-amber-500',
                            badgeClass: 'bg-amber-500 text-white',
                            cardClass:
                              'border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20',
                            textClass: 'text-amber-800 dark:text-amber-300',
                            scoreLabel: 'Moderate (Yellow Alert)',
                            scoreDetail: 'Over 60% used — match and clear completed slips soon.',
                          }
                        : {
                            zone: 'Red Zone',
                            hex: '#DC2626',
                            barClass: 'bg-red-600',
                            badgeClass: 'bg-red-600 text-white',
                            cardClass:
                              'border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/20',
                            textClass: 'text-red-800 dark:text-red-300',
                            scoreLabel: 'Critical (Red Alert)',
                            scoreDetail: 'Storage is nearly full — clean matched slips immediately.',
                          };

                const radius = 78;
                const arcLen = Math.PI * radius;
                const visualPct = storageReport.usedBytes > 0 ? Math.max(usedPct, 1.5) : 0;
                const dashOffset = arcLen * (1 - visualPct / 100);
                const needleDeg = -90 + (usedPct / 100) * 180;

                return (
                  <div className="grid lg:grid-cols-12 gap-4 pt-1 items-stretch">
                    {/* Visual Gauge Meter + Score Underneath */}
                    <div
                      className={`lg:col-span-5 rounded-xl border p-4 flex flex-col items-center justify-between text-center ${meterState.cardClass}`}
                    >
                      <div className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                        Storage Usage Meter &amp; Score
                      </div>

                      <div className="relative w-52 h-32 flex items-end justify-center my-1">
                        <svg viewBox="0 0 200 115" className="w-full h-full overflow-visible">
                          {/* Background track */}
                          <path
                            d="M 22 100 A 78 78 0 0 1 178 100"
                            fill="none"
                            stroke="currentColor"
                            className="text-slate-200 dark:text-slate-800"
                            strokeWidth="16"
                            strokeLinecap="round"
                          />
                          {/* Dynamic Green / Yellow / Red fill arc */}
                          <path
                            d="M 22 100 A 78 78 0 0 1 178 100"
                            fill="none"
                            stroke={meterState.hex}
                            strokeWidth="16"
                            strokeLinecap="round"
                            strokeDasharray={arcLen}
                            strokeDashoffset={dashOffset}
                          />
                          {/* Needle pointer */}
                          <g transform={`translate(100, 100) rotate(${needleDeg})`}>
                            <line
                              x1="0"
                              y1="0"
                              x2="0"
                              y2="-62"
                              stroke={meterState.hex}
                              strokeWidth="3.5"
                              strokeLinecap="round"
                            />
                            <circle cx="0" cy="0" r="6" fill={meterState.hex} />
                          </g>
                          <text x="16" y="113" fontSize="9" fill="#64748B" fontFamily="monospace">
                            0%
                          </text>
                          <text x="92" y="14" fontSize="9" fill="#64748B" fontFamily="monospace">
                            50%
                          </text>
                          <text x="170" y="113" fontSize="9" fill="#64748B" fontFamily="monospace">
                            100%
                          </text>
                        </svg>
                        <div className="absolute bottom-2 inset-x-0 text-center pointer-events-none">
                          <div className="text-2xl font-extrabold font-mono text-slate-900 dark:text-white leading-none">
                            {usedPct.toFixed(2)}%
                          </div>
                          <div className="text-[10px] font-semibold text-slate-500 mt-0.5">
                            Used ({freePct.toFixed(2)}% Free)
                          </div>
                        </div>
                      </div>

                      {/* Score Badge Directly Under Meter */}
                      <div className="w-full pt-2 border-t border-black/10 dark:border-white/10 space-y-1.5">
                        <div className="flex items-center justify-center gap-2">
                          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                            Score:
                          </span>
                          <span
                            className={`px-3 py-1 rounded-md text-xs font-bold tracking-wide shadow-sm ${meterState.badgeClass}`}
                          >
                            {meterState.scoreLabel}
                          </span>
                        </div>
                        <p className={`text-[11px] font-medium ${meterState.textClass}`}>
                          {meterState.scoreDetail}
                        </p>
                      </div>
                    </div>

                    {/* Horizontal Threshold Meter + Category Bar + Zone Rules */}
                    <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between space-y-4">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-slate-800 dark:text-slate-100">
                            Usage Percentage Meter ({formatBytes(storageReport.usedBytes)} / {formatBytes(storageReport.quotaBytes)})
                          </span>
                          <span className={`px-2 py-0.5 rounded font-mono text-[11px] font-bold ${meterState.badgeClass}`}>
                            {usedPct.toFixed(2)}% Used · {meterState.zone}
                          </span>
                        </div>
                        <div className="w-full h-4 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden p-0.5 border border-slate-200 dark:border-slate-700">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${meterState.barClass}`}
                            style={{ width: `${Math.min(100, Math.max(storageReport.usedBytes > 0 ? 1.5 : 0, usedPct))}%` }}
                          />
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px] font-medium pt-1">
                          <div className="px-2 py-1 rounded bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-900">
                            0–35%: Very Good (Green)
                          </div>
                          <div className="px-2 py-1 rounded bg-green-50 text-green-800 dark:bg-green-950/40 dark:text-green-300 border border-green-200/80 dark:border-green-900">
                            35–60%: Good (Green)
                          </div>
                          <div className="px-2 py-1 rounded bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200/80 dark:border-amber-900">
                            60–85%: Yellow Alert
                          </div>
                          <div className="px-2 py-1 rounded bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-300 border border-red-200/80 dark:border-red-900">
                            85–100%: Red Alert
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-700 dark:text-slate-300">
                            Category Proportion Across Used Space
                          </span>
                          <span className="font-mono text-slate-500">
                            {freePct.toFixed(2)}% Free
                          </span>
                        </div>
                        <div className="w-full h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                          {storageReport.categories.map((cat) => {
                            const widthPct =
                              storageReport.usedBytes > 0
                                ? (cat.bytes / storageReport.usedBytes) * 100
                                : 0;
                            if (cat.bytes <= 0) return null;
                            return (
                              <div
                                key={cat.key}
                                style={{ width: `${Math.max(widthPct, 1.2)}%` }}
                                className={`${categoryColorMap[cat.key].bar} h-full`}
                                title={`${cat.label}: ${formatBytes(cat.bytes)} (${cat.percentOfUsed.toFixed(1)}%)`}
                              />
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* In-Built Time & System Timestamps Bar */}
              {storageReport && (
                <div className="space-y-3 pt-1">
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-[11px] pt-1">
                    <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
                      <span className="text-slate-500 block">Last Storage Scan (IST)</span>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {storageReport.istDate} · {storageReport.istTime}
                      </span>
                    </div>
                    <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
                      <span className="text-slate-500 block">Server In-Built Uptime</span>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {formatDuration(storageReport.serverUptimeSeconds)}
                      </span>
                    </div>
                    <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
                      <span className="text-slate-500 block">Oldest Stored Item</span>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {formatIstDateTime(storageReport.oldestItemAt)}
                      </span>
                    </div>
                    <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
                      <span className="text-slate-500 block">Latest Stored Item</span>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {formatIstDateTime(storageReport.newestItemAt)}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* What Filled The Storage (Category Breakdown) */}
            {storageReport && (
              <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-bold flex items-center gap-2">
                      <Database className="w-4 h-4 text-blue-600" />
                      Storage Filled By Category (किस चीज़ का कितना भरा है)
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Exact disk breakdown across EID/SID slips, work photos, completed archives, File Manager documents, notices/tutorials, and portal database.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 text-[11px] font-mono">
                    <span className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800">
                      Active Works: {storageReport.recordsSummary.activeWorks}
                    </span>
                    <span className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800">
                      Archive: {storageReport.recordsSummary.completedArchive}
                    </span>
                    <span className="px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                      Active Slips: {storageReport.recordsSummary.activeSlips}
                    </span>
                    <span className="px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                      Matched & Deleted Slips: {storageReport.recordsSummary.matchedDeletedSlips}
                    </span>
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-3">
                  {storageReport.categories.map((cat) => {
                    const palette = categoryColorMap[cat.key];
                    const clearable = cat.key !== 'database';
                    const isChecked = selectedStorageCats.includes(cat.key);
                    const isExpanded = expandedStorageCat === cat.key;
                    return (
                      <div
                        key={cat.key}
                        className={`p-4 rounded-xl border bg-slate-50/50 dark:bg-slate-950/40 space-y-2 transition-colors ${
                          isChecked
                            ? 'border-red-400 dark:border-red-700 bg-red-50/20 dark:bg-red-950/10'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2">
                            {isAdminUser && clearable ? (
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedStorageCats((prev) => [...prev, cat.key]);
                                  } else {
                                    setSelectedStorageCats((prev) => prev.filter((k) => k !== cat.key));
                                  }
                                }}
                                aria-label={`Select ${cat.label}`}
                                className="mt-1 shrink-0"
                              />
                            ) : (
                              <span className={`w-2.5 h-2.5 rounded-full mt-1 shrink-0 ${palette.dot}`} />
                            )}
                            <div>
                              <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                                <span>{cat.label}</span>
                                {!clearable && (
                                  <span className="text-[10px] font-normal px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                    Protected
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500">{cat.description}</div>
                            </div>
                          </div>
                          <span className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold shrink-0 ${palette.badge}`}>
                            {formatBytes(cat.bytes)}
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full ${palette.bar}`}
                            style={{ width: `${Math.min(100, Math.max(cat.bytes > 0 ? 2 : 0, cat.percentOfUsed))}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono">
                          <span>{cat.fileCount.toLocaleString()} file(s)</span>
                          <div className="flex items-center gap-2">
                            <span>{cat.percentOfUsed.toFixed(1)}% of used storage</span>
                            {isAdminUser && clearable && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (isExpanded) {
                                    setExpandedStorageCat(null);
                                  } else {
                                    setExpandedStorageCat(cat.key);
                                    void loadCategoryItems(cat.key);
                                  }
                                }}
                                className="font-sans text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                              >
                                {isExpanded ? 'Hide Files' : 'View Files'}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Expanded File-Level Selector Drawer */}
                {isAdminUser && expandedStorageCat && (
                  <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden text-xs">
                    <div className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">
                        Files in {storageReport.categories.find((c) => c.key === expandedStorageCat)?.label} ({categoryItems.length})
                      </span>
                      <div className="flex items-center gap-2">
                        {categoryItems.some((i) => i.clearable) && (
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedStorageFiles(
                                selectedStorageFiles.length === categoryItems.filter((i) => i.clearable).length
                                  ? []
                                  : categoryItems.filter((i) => i.clearable).map((i) => i.fileName)
                              )
                            }
                            className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            {selectedStorageFiles.length === categoryItems.filter((i) => i.clearable).length
                              ? 'Unselect All Files'
                              : 'Select All Files'}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={selectedStorageFiles.length === 0 || storageCleanupBusy}
                          onClick={() =>
                            setConfirmStorageCleanup({
                              mode: 'selected_files',
                              title: `Delete ${selectedStorageFiles.length} Selected File(s)?`,
                              detail: `Only the ${selectedStorageFiles.length} checked file(s) inside this category will be permanently deleted.`,
                            })
                          }
                          className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white font-semibold disabled:opacity-40 cursor-pointer"
                        >
                          Delete Selected Files ({selectedStorageFiles.length})
                        </button>
                      </div>
                    </div>
                    {loadingCatItems ? (
                      <div className="p-4 text-center text-slate-500">Loading stored files...</div>
                    ) : categoryItems.length === 0 ? (
                      <div className="p-4 text-center text-slate-500">No files currently stored in this category.</div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
                        {categoryItems.map((item) => (
                          <label
                            key={item.fileName}
                            className="flex items-center justify-between gap-3 px-4 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                disabled={!item.clearable}
                                checked={selectedStorageFiles.includes(item.fileName)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedStorageFiles((prev) => [...prev, item.fileName]);
                                  } else {
                                    setSelectedStorageFiles((prev) => prev.filter((f) => f !== item.fileName));
                                  }
                                }}
                              />
                              <div className="min-w-0">
                                <div className="font-medium truncate">{item.label}</div>
                                <div className="font-mono text-[10px] text-slate-400 truncate">
                                  {item.fileName} · {formatIstDateTime(item.updatedAt)}
                                </div>
                              </div>
                            </div>
                            <span className="font-mono text-[11px] font-semibold shrink-0">
                              {formatBytes(item.sizeBytes)}
                            </span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Bottom Action Bar directly underneath Storage Boxes */}
                {isAdminUser ? (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const allClearable = storageReport.categories
                            .filter((c) => c.key !== 'database')
                            .map((c) => c.key);
                          setSelectedStorageCats(
                            selectedStorageCats.length === allClearable.length ? [] : allClearable
                          );
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium cursor-pointer"
                      >
                        {selectedStorageCats.length === 5 ? 'Unselect All' : 'Select All Boxes'}
                      </button>
                      <span className="text-slate-500">
                        {selectedStorageCats.length} box(es) selected (
                        {formatBytes(
                          storageReport.categories
                            .filter((c) => selectedStorageCats.includes(c.key))
                            .reduce((sum, c) => sum + c.bytes, 0)
                        )}
                        )
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={selectedStorageCats.length === 0 || storageCleanupBusy}
                        onClick={() =>
                          setConfirmStorageCleanup({
                            mode: 'selected_categories',
                            title: `Delete Selected Storage (${selectedStorageCats.length} box(es))?`,
                            detail: `Clears all files inside: ${selectedStorageCats.join(', ')}. User accounts, ADM00001, and portal database remain protected.`,
                          })
                        }
                        className="px-3.5 py-2 rounded-lg border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Selected ({selectedStorageCats.length})
                      </button>
                      <button
                        type="button"
                        disabled={storageCleanupBusy}
                        onClick={() =>
                          setConfirmStorageCleanup({
                            mode: 'clear_all',
                            title: 'Clear All Uploaded Storage?',
                            detail:
                              'Deletes all uploaded slips, work photos, completed archives, File Manager files, and notice/tutorial media to free maximum storage. User accounts, ADM00001, and database records remain safe.',
                          })
                        }
                        className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Clear All Storage
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 text-xs text-slate-500">
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>Agents have read-only storage view and cannot permanently delete storage files (Admin only).</span>
                  </div>
                )}

                {/* Confirm Storage Cleanup Modal */}
                {confirmStorageCleanup && (
                  <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-slate-900 border border-red-300 dark:border-red-900 rounded-xl max-w-md w-full p-6 space-y-4">
                      <h4 className="text-base font-bold text-red-600 dark:text-red-400 flex items-center gap-2">
                        <Trash2 className="w-4 h-4" />
                        {confirmStorageCleanup.title}
                      </h4>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {confirmStorageCleanup.detail}
                      </p>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          disabled={storageCleanupBusy}
                          onClick={() => setConfirmStorageCleanup(null)}
                          className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={storageCleanupBusy}
                          onClick={() => void executeStorageCleanup()}
                          className="px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 hover:bg-red-700 text-white disabled:opacity-50 cursor-pointer"
                        >
                          {storageCleanupBusy ? 'Deleting...' : 'Confirm Delete'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Month-by-Month Storage Breakdown */}
            {storageReport && (
              <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-bold flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-blue-600" />
                      Month-Wise Storage Breakdown (कौन सा मंथ का कितना डेटा)
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Select any month to check how much storage was filled in that month across slips, work photos, archives, and files.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor="storage-month-filter" className="text-xs font-medium text-slate-500">
                      Filter Month:
                    </label>
                    <select
                      id="storage-month-filter"
                      value={selectedStorageMonth}
                      onChange={(e) => setSelectedStorageMonth(e.target.value)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="ALL">All Months ({storageReport.monthlyBreakdown.length})</option>
                      {storageReport.monthlyBreakdown.map((m) => (
                        <option key={m.monthKey} value={m.monthKey}>
                          {m.monthLabel} ({m.monthKey}) — {formatBytes(m.bytes)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {activeMonthSummary && (
                  <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/20 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                    <div>
                      <div className="text-[11px] text-slate-500">Selected Month</div>
                      <div className="font-bold text-slate-900 dark:text-white">
                        {activeMonthSummary.monthLabel}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Month Total Used</div>
                      <div className="font-mono font-bold text-blue-700 dark:text-blue-300">
                        {formatBytes(activeMonthSummary.bytes)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">EID/SID Slips</div>
                      <div className="font-mono font-semibold">
                        {formatBytes(activeMonthSummary.slipsBytes)} ({activeMonthSummary.slipsCount})
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Work Photos</div>
                      <div className="font-mono font-semibold">
                        {formatBytes(activeMonthSummary.workPhotosBytes)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Files & Archive</div>
                      <div className="font-mono font-semibold">
                        {formatBytes(activeMonthSummary.filesBytes + activeMonthSummary.archiveBytes)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Latest Activity (IST)</div>
                      <div className="font-mono text-[11px]">
                        {formatIstDateTime(activeMonthSummary.newestAt)}
                      </div>
                    </div>
                  </div>
                )}

                {filteredMonths.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500 rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
                    No stored files found for this month yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 text-[11px] uppercase text-slate-500">
                        <tr>
                          <th className="px-3.5 py-2.5 font-semibold">Month</th>
                          <th className="px-3.5 py-2.5 font-semibold">Files</th>
                          <th className="px-3.5 py-2.5 font-semibold">EID/SID Slips</th>
                          <th className="px-3.5 py-2.5 font-semibold">Work Photos</th>
                          <th className="px-3.5 py-2.5 font-semibold">Archive</th>
                          <th className="px-3.5 py-2.5 font-semibold">File Manager</th>
                          <th className="px-3.5 py-2.5 font-semibold">Other & DB</th>
                          <th className="px-3.5 py-2.5 font-semibold">Total Month Size</th>
                          <th className="px-3.5 py-2.5 font-semibold">Latest Time (IST)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredMonths.map((row) => (
                          <tr
                            key={row.monthKey}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                          >
                            <td className="px-3.5 py-2.5 font-semibold whitespace-nowrap">
                              <div>{row.monthLabel}</div>
                              <div className="text-[10px] font-mono text-slate-400">{row.monthKey}</div>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono">{row.fileCount.toLocaleString()}</td>
                            <td className="px-3.5 py-2.5 font-mono whitespace-nowrap">
                              {formatBytes(row.slipsBytes)}{' '}
                              <span className="text-slate-400">({row.slipsCount})</span>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono whitespace-nowrap">
                              {formatBytes(row.workPhotosBytes)}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono whitespace-nowrap">
                              {formatBytes(row.archiveBytes)}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono whitespace-nowrap">
                              {formatBytes(row.filesBytes)}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono whitespace-nowrap">
                              {formatBytes(row.otherBytes)}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                              {formatBytes(row.bytes)}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                              {formatIstDateTime(row.newestAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </motion.div>
        );
      })()}

      {/* Updates & Version (Toggle Popup On/Off + Latest Notes + Admin Broadcast) */}
      {activeTab === 'updates' && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-5 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold flex items-center gap-2">
                <RefreshCw className="w-4 h-4 text-blue-600" />
                Portal Updates &amp; Version
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Control whether automatic update popups appear when a new version is released. Each version shows only once.
              </p>
            </div>
            {currentPortalVersion && (
              <span className="font-mono text-xs font-bold px-3 py-1 rounded-full bg-yellow-100 dark:bg-yellow-900/50 border border-yellow-300 dark:border-yellow-700 text-yellow-950 dark:text-yellow-100">
                {currentPortalVersion.version}
              </span>
            )}
          </div>

          {/* Toggle Switch for Automatic Update Popups */}
          <label className="flex items-center justify-between gap-4 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 cursor-pointer">
            <div>
              <div className="font-semibold text-sm text-slate-900 dark:text-white">
                Show Update Popups Automatically
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Turn off if you only want to check updates here in Settings. When turned on, each new version popup shows strictly once.
              </div>
            </div>
            <div className="relative inline-flex items-center shrink-0">
              <input
                type="checkbox"
                className="sr-only peer"
                checked={prefs.privacyAndAccess.showUpdatePopups !== false}
                onChange={(e) =>
                  savePreferences(
                    {
                      ...prefs,
                      privacyAndAccess: {
                        ...prefs.privacyAndAccess,
                        showUpdatePopups: e.target.checked,
                      },
                    },
                    e.target.checked
                      ? 'Automatic update popups turned ON (once per new version).'
                      : 'Automatic update popups turned OFF.'
                  )
                }
              />
              <div className="w-11 h-6 rounded-full bg-slate-300 dark:bg-slate-700 peer-checked:bg-blue-600 transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-5 after:h-5 after:bg-white after:rounded-full after:transition-transform peer-checked:after:translate-x-5" />
            </div>
          </label>

          {/* Current Version Release Notes */}
          {currentPortalVersion && (
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-sm">{currentPortalVersion.title}</div>
                  <div className="text-[11px] text-slate-500 font-mono">
                    Version {currentPortalVersion.version}
                    {currentPortalVersion.updatedBy ? ` · by ${currentPortalVersion.updatedBy}` : ''}
                  </div>
                </div>
                {onOpenUpdatePopup && (
                  <button
                    type="button"
                    onClick={onOpenUpdatePopup}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    Preview Popup
                  </button>
                )}
              </div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                {currentPortalVersion.updateMessage}
              </p>
              {currentPortalVersion.highlights.length > 0 && (
                <ul className="space-y-1.5">
                  {currentPortalVersion.highlights.map((item, idx) => {
                    const isHolidayItem = /holiday|calendar|yellow/i.test(item);
                    return (
                      <li
                        key={idx}
                        className={`p-2 rounded-lg border ${
                          isHolidayItem
                            ? 'bg-yellow-100 dark:bg-yellow-900/35 border-yellow-300 dark:border-yellow-700 text-yellow-950 dark:text-yellow-100 font-medium'
                            : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        • {item}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {isAdminUser && (
            <form
              onSubmit={handleBroadcastUpdate}
              className="p-5 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20 space-y-3"
            >
              <div>
                <h4 className="text-sm font-bold flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-blue-600" />
                  Broadcast New Update Popup to All Users (Admin Only)
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Publishes a new version number and shows the update popup once to every user who has automatic popups enabled.
                </p>
              </div>
              <div className="grid sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  required
                  value={updVersion}
                  onChange={(e) => setUpdVersion(e.target.value)}
                  placeholder="Version (e.g. v2.9.0)"
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
                <input
                  type="text"
                  value={updTitle}
                  onChange={(e) => setUpdTitle(e.target.value)}
                  placeholder="Update title"
                  className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <input
                type="text"
                value={updMessage}
                onChange={(e) => setUpdMessage(e.target.value)}
                placeholder="Short summary message shown in the popup"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <textarea
                rows={3}
                value={updHighlights}
                onChange={(e) => setUpdHighlights(e.target.value)}
                placeholder="What's new highlights (one line per bullet)"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={publishingUpdate}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {publishingUpdate ? 'Broadcasting...' : 'Publish Update & Show Popup'}
                </button>
              </div>
            </form>
          )}
        </motion.div>
      )}

      {/* Backup, Restore Defaults & Help / About */}
      {activeTab === 'backup_about' && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-5 text-xs"
        >
          <h3 className="text-base font-bold flex items-center gap-2">
            <Sliders className="w-4 h-4" />
            Settings Backup & About Portal
          </h3>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={exportBackup}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 flex items-center gap-1.5 font-medium"
            >
              <Download className="w-3.5 h-3.5" />
              Export Settings Backup (.json)
            </button>
            <label className="cursor-pointer px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 flex items-center gap-1.5 font-medium">
              <Upload className="w-3.5 h-3.5" />
              Import Settings Backup
              <input
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) importBackup(f);
                }}
              />
            </label>
            <button
              type="button"
              onClick={restoreDefaults}
              className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 text-white font-medium flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore Defaults
            </button>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-sm">Dharmendra Working Portal</div>
              {currentPortalVersion && (
                <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-yellow-100 dark:bg-yellow-900/50 border border-yellow-300 dark:border-yellow-700 text-yellow-900 dark:text-yellow-100">
                  {currentPortalVersion.version}
                </span>
              )}
            </div>
            <p className="text-slate-600 dark:text-slate-400">
              Complete operations management with GitHub Octokit Sync, Calendar &amp; Holidays
              (light yellow highlights), In-Built File Opener, IP Login Security, IST Maintenance
              Scheduler, App Lock Biometrics, and Smart Notifications.
            </p>
            <button
              type="button"
              onClick={() => setActiveTab('updates')}
              className="mt-2 inline-flex items-center gap-1.5 text-blue-600 dark:text-blue-400 font-semibold hover:underline cursor-pointer"
            >
              Manage Updates &amp; Popup Toggle →
            </button>
            {saving && <div className="text-blue-600">Syncing preferences...</div>}
          </div>
        </motion.div>
      )}
    </div>
  );
};
