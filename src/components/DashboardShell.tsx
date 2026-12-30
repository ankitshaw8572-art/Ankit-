import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  BadgeCheck,
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileSearch,
  FileText,
  FolderOpen,
  Gauge,
  History,
  Hourglass,
  Laptop,
  Languages,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Megaphone,
  Menu,
  MessageSquare,
  Moon,
  Phone,
  RefreshCw,
  ScanText,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  UserCog,
  Users,
  Video,
  Wallet,
  WifiOff,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CallRecord,
  CompletedArchiveEntry,
  NotificationItem,
  PortalUpdateInfo,
  PublicUser,
  RegistrationRequest,
  SecurityAlert,
  SupportedLanguage,
  UserPreferences,
  WorkRecord,
  WorkStatus,
} from '../../shared/types.ts';
import { apiFetch, getAuthToken } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { loadVaultSnapshot, saveVaultSnapshot } from '../lib/localVault.ts';
import { showPortalNotification, subscribeToBackgroundCallPush, useOnlineStatus } from '../lib/pwa.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { PinCodeFinderView } from './PinCodeFinderView.tsx';
import {
  formatMbps,
  runNetworkSpeedTest,
  subscribeBrowserConnection,
  type NetworkSpeedResult,
} from '../lib/networkSpeed.ts';
import { SignalBars, NetworkSpeedView } from './NetworkSpeedView.tsx';
import { SoundControlMenu } from './SoundControlMenu.tsx';
import { playSound } from '../lib/soundEffects.ts';
import { AiToolsSuiteView } from './AiToolsSuiteView.tsx';
import { AppInstallerView } from './AppInstallerView.tsx';
import { AppLockOverlay } from './AppLockOverlay.tsx';
import { CalendarHolidaysView } from './CalendarHolidaysView.tsx';
import { CallingSystemView } from './CallingSystemView.tsx';
import { EmailCenterView } from './EmailCenterView.tsx';
import { SmsCenterView } from './SmsCenterView.tsx';
import { FileManagerView } from './FileManagerView.tsx';
import {
  FullMaintenanceBlocker,
  MaintenanceCenterView,
  type PublicMaintenanceStatus,
  formatCompactCountdownMs,
} from './MaintenanceCenterView.tsx';
import { EveningSlipHubView } from './EveningSlipHubView.tsx';
import { QuickNormalModeView } from './QuickNormalModeView.tsx';
import { ReportsAnalyticsView } from './ReportsAnalyticsView.tsx';
import { SecurityCenterView } from './SecurityCenterView.tsx';
import { SettingsCenterView, type SettingsTab } from './SettingsCenterView.tsx';
import {
  SmartNotificationOverlay,
  WebsiteAvailableBanner,
  playSoftAvailabilityChime,
} from './SmartNotificationOverlay.tsx';
import { TutorialCenterView } from './TutorialCenterView.tsx';
import { UtilitiesAndAdminView } from './UtilitiesAndAdminView.tsx';
import { WalletView } from './WalletView.tsx';
import { WebRtcCallOverlay, type CallSignalMessage } from './WebRtcCallOverlay.tsx';
import { WorkManagementView } from './WorkManagementView.tsx';

type NavKey =
  | 'all_work'
  | 'today'
  | 'tomorrow'
  | 'upcoming'
  | 'pending'
  | 'processing'
  | 'verification_pending'
  | 'rejected'
  | 'resubmitted'
  | 'completed'
  | 'eid_slips'
  | 'voice_caller'
  | 'video_caller'
  | 'call_history'
  | 'email_center'
  | 'sms_center'
  | 'notifications'
  | 'ip_history'
  | 'security_alerts'
  | 'security_center'
  | 'device_config'
  | 'reports'
  | 'file_manager'
  | 'maintenance'
  | 'notices'
  | 'clock'
  | 'pincode'
  | 'network_speed'
  | 'circle_search'
  | 'ocr'
  | 'translator'
  | 'tutorials'
  | 'wallet'
  | 'app_installer'
  | 'calendar'
  | 'admin_users'
  | 'settings';

interface DashboardShellProps {
  currentUser: PublicUser;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onUpdateUser: (u: PublicUser) => void;
  onLogout: () => void;
}

const FALLBACK_PREFS: UserPreferences = {
  appearance: {
    mode: 'light',
    accentColor: 'slate',
    backgroundImageUrl: '',
    fontStyle: 'sans',
    fontSize: 'md',
    buttonShape: 'rounded',
    layoutDensity: 'comfortable',
    animationsEnabled: true,
  },
  experience: {
    mode: 'standard',
    alwaysUseSelected: true,
    autoMode: false,
    reduceAnimation: false,
  },
  notifications: {
    platformStyle: 'auto',
    mobilePreset: 'android',
    transition: 'slide',
    position: 'top-right',
    messageLength: 'long',
    autoHide: true,
    stackNotifications: true,
    soundEnabled: true,
    vibrationEnabled: true,
    lockScreenPreview: true,
    quietHoursEnabled: false,
    quietHoursStart: '22:00',
    quietHoursEnd: '07:00',
    toggles: {
      all: true,
      newWorkAssigned: true,
      workStatusChanged: true,
      pendingReminder: true,
      dailyReminder: true,
      adminNotice: true,
      voiceCall: true,
      videoCall: true,
      missedCall: true,
      securityAlert: true,
      loginAlert: true,
      emailNotification: true,
      alarmNotification: true,
    },
  },
  appLock: {
    enabled: false,
    fingerprintEnabled: false,
    faceUnlockEnabled: false,
    pinConfigured: false,
    reauthOnBackground: false,
    autoLockTimer: '5m',
  },
  privacyAndAccess: {
    highContrast: false,
    largeControls: false,
    confirmBeforeDelete: true,
    defaultFileView: 'list',
    tutorialNotifications: true,
  },
};

function isInsideQuietHours(start: string, end: string): boolean {
  const hhmm = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date());
  if (start <= end) {
    return hhmm >= start && hhmm <= end;
  }
  return hhmm >= start || hhmm <= end;
}

function isNavLockedByMaintenance(
  nav: NavKey,
  m: PublicMaintenanceStatus | null
): boolean {
  if (!m || !m.active) return false;
  if (m.scope === 'file_opener') return nav === 'file_manager';
  if (m.scope !== 'selected') return false;
  const s = new Set(m.selectedSections || []);
  if (s.has('file_opener') && nav === 'file_manager') return true;
  if (
    s.has('work_queue') &&
    [
      'all_work',
      'today',
      'tomorrow',
      'upcoming',
      'pending',
      'processing',
      'verification_pending',
      'rejected',
      'resubmitted',
      'completed',
      'eid_slips',
    ].includes(nav)
  ) {
    return true;
  }
  if (s.has('ai_tools') && ['circle_search', 'ocr', 'translator'].includes(nav)) return true;
  if (s.has('pincode') && nav === 'pincode') return true;
  if (s.has('calling') && ['voice_caller', 'video_caller', 'call_history'].includes(nav)) return true;
  if (s.has('tutorials') && nav === 'tutorials') return true;
  return false;
}

export const DashboardShell: React.FC<DashboardShellProps> = ({
  currentUser,
  darkMode,
  onToggleDarkMode,
  onUpdateUser,
  onLogout,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const prefs = currentUser.preferences || FALLBACK_PREFS;
  const [activeNav, setActiveNav] = useState<NavKey>('today');
  const [normalModeEnabled, setNormalModeEnabled] = useState<boolean>(
    Boolean(prefs.quickNormalMode?.enabled)
  );
  const [normalModeSaving, setNormalModeSaving] = useState(false);
  const [normalModeError, setNormalModeError] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [settingsTabRequest, setSettingsTabRequest] = useState<{
    tab: SettingsTab;
    nonce: number;
  } | null>(null);

  const [works, setWorks] = useState<WorkRecord[]>([]);
  const [completedArchive, setCompletedArchive] = useState<CompletedArchiveEntry[]>([]);
  const [users, setUsers] = useState<
    Array<PublicUser | { id: string; name: string; role: string; status: string; language: SupportedLanguage }>
  >([]);
  const [regRequests, setRegRequests] = useState<RegistrationRequest[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [toastQueue, setToastQueue] = useState<NotificationItem[]>([]);
  const [showAvailableBanner, setShowAvailableBanner] = useState(false);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [realtimeAlertToast, setRealtimeAlertToast] = useState<SecurityAlert | null>(null);
  const [showFirstLoginModal, setShowFirstLoginModal] = useState(!currentUser.firstLoginDone);
  const [portalUpdateInfo, setPortalUpdateInfo] = useState<PortalUpdateInfo | null>(null);
  const [showUpdatePopup, setShowUpdatePopup] = useState(false);
  const dismissedVersionsRef = useRef<Set<string>>(new Set());
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const [calendarRefreshNonce, setCalendarRefreshNonce] = useState(0);
  const isOnline = useOnlineStatus();

  // Maintenance & IST countdown
  const [maintenanceStatus, setMaintenanceStatus] = useState<PublicMaintenanceStatus | null>(null);
  const [maintTick, setMaintTick] = useState(Date.now());

  // App Lock state
  const [isAppLocked, setIsAppLocked] = useState(false);
  const wasHiddenRef = useRef(false);
  const lastActivityRef = useRef(Date.now());

  // Live Continuous Network Speed & Quality Rating (reloads and syncs continuously)
  const [networkSpeed, setNetworkSpeed] = useState<NetworkSpeedResult | null>(null);
  const [checkingNetworkSpeed, setCheckingNetworkSpeed] = useState(false);

  const measureQuickNetworkSpeed = useCallback(async () => {
    setCheckingNetworkSpeed(true);
    try {
      const res = await runNetworkSpeedTest({ mode: 'quick' });
      setNetworkSpeed(res);
    } finally {
      setCheckingNetworkSpeed(false);
    }
  }, []);

  useEffect(() => {
    measureQuickNetworkSpeed();
    const timer = setInterval(measureQuickNetworkSpeed, 30000); // polls & updates continuously every 30s
    const unsub = subscribeBrowserConnection(() => {
      measureQuickNetworkSpeed();
    });
    return () => {
      clearInterval(timer);
      unsub();
    };
  }, [measureQuickNetworkSpeed]);

  const persistNormalModeState = useCallback(
    async (nextEnabled: boolean, draftOverride?: string) => {
      setNormalModeEnabled(nextEnabled);
      setNormalModeSaving(true);
      setNormalModeError('');
      try {
        const res = await apiFetch<{ user: PublicUser; savedAt: string }>(
          '/api/profile/quick-normal-mode',
          {
            method: 'POST',
            body: JSON.stringify({
              enabled: nextEnabled,
              lastActiveNav: activeNav,
              ...(typeof draftOverride === 'string' ? { quickNoteDraft: draftOverride } : {}),
            }),
          }
        );
        onUpdateUser(res.user);
        setNormalModeEnabled(Boolean(res.user.preferences?.quickNormalMode?.enabled));
      } catch (err) {
        const msg =
          err instanceof Error
            ? `Database Auto-Save failed: ${err.message}`
            : 'Database Auto-Save failed. Your previous workspace data was kept safe.';
        setNormalModeError(msg);
      } finally {
        setNormalModeSaving(false);
      }
    },
    [activeNav, onUpdateUser]
  );

  useEffect(() => {
    setNormalModeEnabled(Boolean(currentUser.preferences?.quickNormalMode?.enabled));
  }, [currentUser.preferences?.quickNormalMode?.enabled]);

  // Global CTRL + B shortcut for Quick Normal Mode across all sections
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        e.stopPropagation();
        persistNormalModeState(!normalModeEnabled);
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [normalModeEnabled, persistNormalModeState]);

  // WebSocket & WebRTC Call state
  const wsRef = useRef<WebSocket | null>(null);
  const incomingSignalRef = useRef<((msg: CallSignalMessage) => void) | null>(null);
  const pendingAutoAcceptCallIdRef = useRef<string | null>(null);
  const [activeCall, setActiveCall] = useState<{
    call: CallRecord;
    direction: 'incoming' | 'outgoing';
    state: 'ringing' | 'connected';
  } | null>(null);

  const triggerToastNotification = useCallback(
    (item: NotificationItem, forcePreview = false) => {
      const nPrefs = prefs.notifications;
      if (!forcePreview) {
        if (!nPrefs.toggles.all && item.type !== 'security') return;
        if (item.type === 'work' && !nPrefs.toggles.newWorkAssigned && !nPrefs.toggles.workStatusChanged)
          return;
        if (item.type === 'notice' && !nPrefs.toggles.adminNotice) return;
        if (item.type === 'call' && !nPrefs.toggles.voiceCall && !nPrefs.toggles.videoCall) return;
        if (
          nPrefs.quietHoursEnabled &&
          item.type !== 'security' &&
          item.type !== 'maintenance' &&
          isInsideQuietHours(nPrefs.quietHoursStart, nPrefs.quietHoursEnd)
        ) {
          return;
        }
      }
      if (nPrefs.soundEnabled) {
        if (item.type === 'security') playSound('security');
        else if (item.outcome === 'failed') playSound('error');
        else if (item.outcome === 'success') playSound('success');
        else playSound('notification');
      }
      if (nPrefs.vibrationEnabled && typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(120);
      }
      showPortalNotification({
        title: item.title || 'Dharmendra Working Portal',
        body: item.message || 'New portal notification.',
        tag: `dwp-${item.id}`,
      }).catch(() => {});
      setToastQueue((prev) => [item, ...prev.slice(0, 7)]);
    },
    [prefs.notifications]
  );

  const refreshMaintenance = useCallback(async () => {
    try {
      const m = await apiFetch<PublicMaintenanceStatus>('/api/maintenance/public');
      setMaintenanceStatus(m);
    } catch {
      // ignore transient error
    }
  }, []);

  const isVersionDismissed = useCallback((version: string): boolean => {
    if (!version) return true;
    if (dismissedVersionsRef.current.has(version)) return true;
    const u = currentUserRef.current;
    if (u.seenPortalVersion === version) return true;
    if (Array.isArray(u.seenPortalVersions) && u.seenPortalVersions.includes(version)) {
      return true;
    }
    try {
      if (window.localStorage.getItem('dwp_seen_version') === version) return true;
      const rawList = window.localStorage.getItem('dwp_seen_versions');
      if (rawList) {
        const parsed = JSON.parse(rawList) as unknown;
        if (Array.isArray(parsed) && parsed.includes(version)) return true;
      }
    } catch {
      // ignore storage errors
    }
    return false;
  }, []);

  const fetchPortalVersion = useCallback(async () => {
    try {
      const info = await apiFetch<PortalUpdateInfo>('/api/portal/version');
      if (info?.version) {
        setPortalUpdateInfo(info);
        const popupsEnabled = currentUserRef.current.preferences?.privacyAndAccess?.showUpdatePopups !== false;
        if (popupsEnabled && !isVersionDismissed(info.version)) {
          setShowUpdatePopup(true);
        } else if (isVersionDismissed(info.version)) {
          setShowUpdatePopup(false);
        }
      }
    } catch {
      // ignore transient error
    }
  }, [isVersionDismissed]);

  const dismissUpdatePopup = useCallback(() => {
    setShowUpdatePopup(false);
    const version = portalUpdateInfo?.version;
    if (!version) return;

    dismissedVersionsRef.current.add(version);
    try {
      window.localStorage.setItem('dwp_seen_version', version);
      const rawList = window.localStorage.getItem('dwp_seen_versions');
      const existing = rawList ? (JSON.parse(rawList) as unknown) : [];
      const list = Array.isArray(existing) ? existing.map(String) : [];
      if (!list.includes(version)) {
        list.push(version);
        window.localStorage.setItem('dwp_seen_versions', JSON.stringify(list.slice(-50)));
      }
    } catch {
      // ignore storage errors
    }

    const updatedSeenList = Array.isArray(currentUser.seenPortalVersions)
      ? currentUser.seenPortalVersions.includes(version)
        ? currentUser.seenPortalVersions
        : [...currentUser.seenPortalVersions, version]
      : [version];
    onUpdateUser({
      ...currentUser,
      seenPortalVersion: version,
      seenPortalVersions: updatedSeenList,
    });

    apiFetch<{ ok: boolean; user: PublicUser }>('/api/portal/version/ack', {
      method: 'POST',
      body: JSON.stringify({ version }),
    })
      .then((res) => {
        if (res?.user) onUpdateUser(res.user);
      })
      .catch(() => {
        // localStorage + in-memory ref still prevent repeat popup forever on this device
      });
  }, [portalUpdateInfo, currentUser, onUpdateUser]);

  const vaultRestoreAttemptedRef = useRef(false);

  const refreshAll = useCallback(async () => {
    try {
      const [wRes, caRes, uRes, nRes, cRes] = await Promise.all([
        apiFetch<{ works: WorkRecord[] }>('/api/works'),
        apiFetch<{ completedArchive: CompletedArchiveEntry[] }>('/api/works/completed-archive'),
        apiFetch<{
          users: Array<
            PublicUser | { id: string; name: string; role: string; status: string; language: SupportedLanguage; email?: string }
          >;
          registrationRequests: RegistrationRequest[];
        }>('/api/users'),
        apiFetch<{ notifications: NotificationItem[] }>('/api/notifications'),
        apiFetch<{ calls: CallRecord[] }>('/api/calls'),
      ]);

      // Auto-sync & auto-restore Admin Device Vault (IndexedDB) so accounts/works/files persist across server restarts without an external DB
      if (isAdmin) {
        if (!vaultRestoreAttemptedRef.current) {
          vaultRestoreAttemptedRef.current = true;
          const localSnap = await loadVaultSnapshot<{ users?: unknown[]; works?: unknown[]; files?: unknown[] }>();
          const snapData = localSnap?.data;
          const serverNeedsRestore =
            uRes.users.length <= 1 &&
            wRes.works.length === 0 &&
            snapData &&
            ((snapData.users?.length || 0) > 1 || (snapData.works?.length || 0) > 0 || (snapData.files?.length || 0) > 0);
          if (serverNeedsRestore) {
            try {
              const restored = await apiFetch<{
                ok: boolean;
                restoredUsers: number;
                restoredWorks: number;
                restoredFiles: number;
              }>('/api/admin/vault-restore', {
                method: 'POST',
                body: JSON.stringify({ snapshot: snapData }),
              });
              if (restored.restoredUsers > 0 || restored.restoredWorks > 0 || restored.restoredFiles > 0) {
                await refreshAll();
                return;
              }
            } catch {
              // ignore silent auto-restore failure
            }
          }
        }

        // Mirror current server state into local IndexedDB Device Vault
        apiFetch<{ snapshot: unknown }>('/api/admin/vault-snapshot')
          .then((snapRes) => saveVaultSnapshot(snapRes.snapshot))
          .catch(() => undefined);
      }

      setWorks(wRes.works);
      setCompletedArchive(caRes.completedArchive);
      setUsers(uRes.users);
      setRegRequests(uRes.registrationRequests);
      setNotifications(nRes.notifications);
      setCalls(cRes.calls);
    } catch (err) {
      if (err instanceof Error && err.message.includes('Your account is no longer')) {
        onLogout();
      }
    }
  }, [isAdmin, onLogout]);

  useEffect(() => {
    refreshAll();
    refreshMaintenance();
    fetchPortalVersion();
    const mPoll = setInterval(refreshMaintenance, 10000);

    const token = getAuthToken();
    if (!token) return () => clearInterval(mPoll);
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(
      `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`
    );
    wsRef.current = ws;

    ws.onopen = () => {
      const autoCallId = pendingAutoAcceptCallIdRef.current;
      if (autoCallId) {
        pendingAutoAcceptCallIdRef.current = null;
        ws.send(JSON.stringify({ type: 'call:accept', callId: autoCallId }));
      }
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'presence:update') {
          setOnlineUserIds(msg.onlineUserIds || []);
        } else if (msg.type === 'security:alert') {
          playSound('security');
          setRealtimeAlertToast(msg.alert);
          showPortalNotification({
            title: 'Security Alert — Dharmendra Working Portal',
            body: msg.alert?.message || msg.alert?.reason || 'New security alert detected.',
            tag: `dwp-sec-${msg.alert?.id || Date.now()}`,
          }).catch(() => {});
          refreshAll();
        } else if (msg.type === 'notification:new') {
          const item = msg.notification as NotificationItem;
          setNotifications((prev) => [item, ...prev]);
          triggerToastNotification(item);
          if (item.type === 'work') {
            refreshAll();
          }
        } else if (msg.type === 'maintenance:update') {
          refreshMaintenance();
          if (msg.restored) {
            setShowAvailableBanner(true);
            setTimeout(() => setShowAvailableBanner(false), 12000);
          }
        } else if (msg.type === 'call:created') {
          setActiveCall({ call: msg.call, direction: 'outgoing', state: 'ringing' });
        } else if (msg.type === 'call:incoming') {
          setActiveCall({ call: msg.call, direction: 'incoming', state: 'ringing' });
          const callerLabel = msg.call?.callerName || msg.call?.callerId || 'Portal User';
          showPortalNotification({
            title: `Incoming ${msg.call?.callType === 'video' ? 'Video' : 'Voice'} Call`,
            body: `Call from ${callerLabel}`,
            tag: `dwp-call-${msg.call?.id || 'incoming'}`,
            url: `/?incomingCall=${encodeURIComponent(msg.call?.id || '')}`,
            requireInteraction: true,
            renotify: true,
            vibrate: [500, 250, 500, 250, 500, 250, 500],
          }).catch(() => {});
        } else if (msg.type === 'call:accepted') {
          setActiveCall((prev) => (prev ? { ...prev, state: 'connected', call: msg.call } : prev));
        } else if (msg.type === 'call:rejected' || msg.type === 'call:ended') {
          setActiveCall(null);
          refreshAll();
        } else if (msg.type === 'work_refresh') {
          refreshAll();
        } else if (msg.type === 'calendar:update') {
          setCalendarRefreshNonce((n) => n + 1);
        } else if (msg.type === 'portal:update') {
          const info: PortalUpdateInfo = {
            version: msg.version,
            title: msg.title || `Portal Updated to ${msg.version}`,
            updateMessage: msg.updateMessage || 'New features and improvements have been added.',
            highlights: Array.isArray(msg.highlights) ? msg.highlights : [],
            updatedAt: msg.updatedAt || new Date().toISOString(),
            updatedBy: msg.updatedBy,
          };
          setPortalUpdateInfo(info);
          const popupsEnabled = currentUserRef.current.preferences?.privacyAndAccess?.showUpdatePopups !== false;
          if (popupsEnabled && !isVersionDismissed(info.version)) {
            setShowUpdatePopup(true);
            playSound('notification');
            showPortalNotification({
              title: `Portal Update (${info.version})`,
              body: info.updateMessage,
              tag: `dwp-update-${info.version}`,
            }).catch(() => {});
          }
        } else if (
          msg.type === 'call:offer' ||
          msg.type === 'call:answer' ||
          msg.type === 'call:ice-candidate' ||
          msg.type === 'call:chat' ||
          msg.type === 'call:chat-audio' ||
          msg.type === 'call:mic-status'
        ) {
          incomingSignalRef.current?.(msg);
        }
      } catch {
        // ignore
      }
    };

    return () => {
      clearInterval(mPoll);
      ws.close();
      wsRef.current = null;
    };
  }, [currentUser.id, refreshAll, refreshMaintenance, fetchPortalVersion, triggerToastNotification]);

  // Auto-register background Web Push when logged in & permission granted, and handle closed-app call taps
  useEffect(() => {
    const syncActiveIncomingCall = async (callId?: string | null, autoAccept = false) => {
      try {
        const query = callId ? `?callId=${encodeURIComponent(callId)}` : '';
        const res = await apiFetch<{ call: CallRecord | null }>(`/api/calls/active-incoming${query}`);
        if (res?.call) {
          if (autoAccept) {
            if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
              wsRef.current.send(JSON.stringify({ type: 'call:accept', callId: res.call.id }));
            } else {
              pendingAutoAcceptCallIdRef.current = res.call.id;
            }
            setActiveCall({ call: res.call, direction: 'incoming', state: 'connected' });
          } else {
            setActiveCall({ call: res.call, direction: 'incoming', state: 'ringing' });
          }
        }
      } catch {
        // ignore transient errors
      }
    };

    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      subscribeToBackgroundCallPush({ requestPermission: false }).catch(() => {});
    }

    // Check if app was launched from a closed-app incoming call notification
    const params = new URLSearchParams(window.location.search);
    const launchCallId = params.get('incomingCall');
    const launchAction = params.get('action');
    if (launchCallId) {
      void syncActiveIncomingCall(launchCallId, launchAction === 'answer');
      params.delete('incomingCall');
      params.delete('action');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }

    // Listen for Service Worker postMessage events when notification arrives or Answer is clicked
    const onSwMessage = (ev: MessageEvent) => {
      const data = ev.data as { type?: string; action?: string; callId?: string; isTest?: boolean } | null;
      if (!data || data.isTest) return;
      if (data.type === 'sw:call-incoming' && data.callId) {
        void syncActiveIncomingCall(data.callId, false);
      } else if (data.type === 'sw:call-action' && data.callId) {
        void syncActiveIncomingCall(data.callId, data.action === 'answer');
      }
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
      return () => {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      };
    }
    return undefined;
  }, [currentUser.id]);

  // Handle native app icon shortcut deep-links (/?nav=today|calls|calendar|settings)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const navParam = params.get('nav');
    const allowed: NavKey[] = ['today', 'voice_caller', 'video_caller', 'calendar', 'settings', 'all_work', 'notifications'];
    let changed = false;
    if (navParam && allowed.includes(navParam as NavKey)) {
      setActiveNav(navParam as NavKey);
      params.delete('nav');
      changed = true;
    }
    if (params.has('source')) {
      params.delete('source');
      changed = true;
    }
    if (changed) {
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

  // Native-app hardware/browser Back button navigates within the app instead of closing immediately
  const navHistoryRef = useRef<NavKey[]>(['today']);
  const handlingPopStateRef = useRef(false);
  useEffect(() => {
    if (handlingPopStateRef.current) {
      handlingPopStateRef.current = false;
      return;
    }
    const stack = navHistoryRef.current;
    if (stack[stack.length - 1] !== activeNav) {
      stack.push(activeNav);
      if (stack.length > 25) stack.shift();
      try {
        window.history.pushState({ dwpNav: activeNav }, '');
      } catch {
        // ignore history API errors in restricted preview iframes
      }
    }
  }, [activeNav]);

  useEffect(() => {
    const onPopState = () => {
      if (mobileMenuOpen) {
        setMobileMenuOpen(false);
        return;
      }
      if (showUpdatePopup) {
        dismissUpdatePopup();
        return;
      }
      const stack = navHistoryRef.current;
      if (stack.length > 1) {
        stack.pop();
        const prev = stack[stack.length - 1];
        if (prev) {
          handlingPopStateRef.current = true;
          setActiveNav(prev);
        }
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [mobileMenuOpen, showUpdatePopup, dismissUpdatePopup]);

  // Sync unread notifications count to OS App Icon Badge (installed PWA)
  useEffect(() => {
    const nav = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    const unread = notifications.filter((n) => !n.read).length;
    if (typeof nav.setAppBadge === 'function' && unread > 0) {
      nav.setAppBadge(unread).catch(() => {});
    } else if (typeof nav.clearAppBadge === 'function') {
      nav.clearAppBadge().catch(() => {});
    }
  }, [notifications]);

  // 1-second local countdown tick for active maintenance
  useEffect(() => {
    if (!maintenanceStatus?.active) return;
    const id = setInterval(() => setMaintTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [maintenanceStatus?.active]);

  // App Lock background & auto-lock watcher
  useEffect(() => {
    if (!prefs.appLock.enabled) {
      setIsAppLocked(false);
      return;
    }

    const markActivity = () => {
      lastActivityRef.current = Date.now();
    };
    window.addEventListener('pointerdown', markActivity);
    window.addEventListener('keydown', markActivity);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        wasHiddenRef.current = true;
      } else if (
        document.visibilityState === 'visible' &&
        wasHiddenRef.current &&
        prefs.appLock.reauthOnBackground
      ) {
        wasHiddenRef.current = false;
        setIsAppLocked(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const timerMap: Record<string, number> = {
      '30s': 30000,
      '1m': 60000,
      '5m': 300000,
      '15m': 900000,
    };
    const limitMs = timerMap[prefs.appLock.autoLockTimer];
    const idleCheck = limitMs
      ? setInterval(() => {
          if (Date.now() - lastActivityRef.current >= limitMs) {
            setIsAppLocked(true);
          }
        }, 5000)
      : null;

    return () => {
      window.removeEventListener('pointerdown', markActivity);
      window.removeEventListener('keydown', markActivity);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (idleCheck) clearInterval(idleCheck);
    };
  }, [
    prefs.appLock.enabled,
    prefs.appLock.reauthOnBackground,
    prefs.appLock.autoLockTimer,
  ]);

  const remainingMaintMs = useMemo(() => {
    if (!maintenanceStatus?.active) return null;
    if (maintenanceStatus.paused) return maintenanceStatus.remainingMs;
    if (!maintenanceStatus.endTimeMs) return null;
    return Math.max(0, maintenanceStatus.endTimeMs - maintTick);
  }, [maintenanceStatus, maintTick]);

  const startCall = (targetUserId: string, callType: 'voice' | 'video') => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(
      JSON.stringify({ type: 'call:initiate', targetUserId, callType })
    );
  };

  const acceptIncomingCall = (call: CallRecord) => {
    wsRef.current?.send(JSON.stringify({ type: 'call:accept', callId: call.id }));
    setActiveCall({ call, direction: 'incoming', state: 'connected' });
  };

  const rejectIncomingCall = (call: CallRecord) => {
    wsRef.current?.send(JSON.stringify({ type: 'call:reject', callId: call.id }));
    setActiveCall(null);
    refreshAll();
  };

  const endActiveCall = (call: CallRecord) => {
    wsRef.current?.send(JSON.stringify({ type: 'call:end', callId: call.id }));
    setActiveCall(null);
    refreshAll();
  };

  const dismissWelcomeTutorial = async () => {
    setShowFirstLoginModal(false);
    try {
      const res = await apiFetch<{ user: PublicUser }>('/api/profile/settings', {
        method: 'PATCH',
        body: JSON.stringify({ firstLoginDone: true }),
      });
      onUpdateUser(res.user);
    } catch {
      // ignore
    }
  };

  // Full website maintenance blocks logged-in Agents while preserving Admin access
  if (!isAdmin && maintenanceStatus?.active && maintenanceStatus.scope === 'full') {
    return (
      <>
        <FullMaintenanceBlocker
          status={maintenanceStatus}
          remainingMs={remainingMaintMs}
          onLogout={onLogout}
        />
        <WebsiteAvailableBanner
          visible={showAvailableBanner}
          onClose={() => setShowAvailableBanner(false)}
        />
      </>
    );
  }

  if (normalModeEnabled) {
    return (
      <>
        <QuickNormalModeView
          currentUser={currentUser}
          previousSectionLabel={activeNav.replace(/_/g, ' ').toUpperCase()}
          lastSavedAt={prefs.quickNormalMode?.lastAutoSavedAt || ''}
          initialDraft={prefs.quickNormalMode?.quickNoteDraft || ''}
          saving={normalModeSaving}
          errorMessage={normalModeError}
          onSaveDraft={(draft) => persistNormalModeState(true, draft)}
          onExitNormalMode={() => persistNormalModeState(false)}
          onLogout={onLogout}
        />
        <WebsiteAvailableBanner
          visible={showAvailableBanner}
          onClose={() => setShowAvailableBanner(false)}
        />
        {isAppLocked && (
          <AppLockOverlay
            user={currentUser}
            appLock={prefs.appLock}
            onUnlocked={() => {
              lastActivityRef.current = Date.now();
              setIsAppLocked(false);
            }}
            onLogout={onLogout}
          />
        )}
      </>
    );
  }

  const unreadNotificationsCount = notifications.filter((n) => !n.read).length;

  const lang = currentUser.language || 'English';

  const navGroups: Array<{
    heading: string;
    items: Array<{ key: NavKey; label: string; icon: React.ReactNode; badge?: number | string }>;
  }> = [
    {
      heading: t('workQueueGroup', lang),
      items: [
        { key: 'all_work', label: t('allWork', lang), icon: <CalendarClock className="w-4 h-4" /> },
        { key: 'today', label: t('todaysWork', lang), icon: <Calendar className="w-4 h-4" /> },
        { key: 'tomorrow', label: t('tomorrowsWork', lang), icon: <CalendarClock className="w-4 h-4" /> },
        { key: 'upcoming', label: t('upcomingWork', lang), icon: <Hourglass className="w-4 h-4" /> },
        { key: 'pending', label: t('pendingWork', lang), icon: <Clock className="w-4 h-4" /> },
        { key: 'processing', label: t('processingWork', lang), icon: <RefreshCw className="w-4 h-4" /> },
        { key: 'verification_pending', label: t('verificationPending', lang), icon: <ShieldCheck className="w-4 h-4" /> },
        { key: 'rejected', label: t('rejectedWork', lang), icon: <XCircle className="w-4 h-4 text-red-500" /> },
        { key: 'resubmitted', label: t('resubmittedWork', lang), icon: <RefreshCw className="w-4 h-4" /> },
        { key: 'completed', label: t('completedWork', lang), icon: <CheckCircle2 className="w-4 h-4" /> },
        { key: 'eid_slips', label: t('eidSlips', lang), icon: <ScanText className="w-4 h-4" /> },
      ],
    },
    {
      heading: t('commsGroup', lang),
      items: [
        { key: 'voice_caller', label: t('voiceCaller', lang), icon: <Phone className="w-4 h-4" /> },
        { key: 'video_caller', label: t('videoCaller', lang), icon: <Video className="w-4 h-4" /> },
        { key: 'call_history', label: t('callHistory', lang), icon: <History className="w-4 h-4" /> },
        { key: 'email_center', label: t('emailCenter', lang), icon: <Mail className="w-4 h-4" /> },
        { key: 'sms_center', label: 'SMS Center', icon: <MessageSquare className="w-4 h-4" /> },
        {
          key: 'notifications',
          label: t('notifications', lang),
          icon: <Bell className="w-4 h-4" />,
          badge: unreadNotificationsCount || undefined,
        },
      ],
    },
    {
      heading: t('securityGroup', lang),
      items: [
        { key: 'ip_history', label: t('ipHistory', lang), icon: <Shield className="w-4 h-4" /> },
        { key: 'security_alerts', label: t('securityAlerts', lang), icon: <ShieldAlert className="w-4 h-4" /> },
        { key: 'device_config', label: t('deviceConfig', lang), icon: <Laptop className="w-4 h-4" /> },
        ...(isAdmin
          ? [
              {
                key: 'security_center' as NavKey,
                label: t('securityCenter', lang),
                icon: <ShieldCheck className="w-4 h-4" />,
              },
              {
                key: 'maintenance' as NavKey,
                label: t('maintenanceIst', lang),
                icon: <Wrench className="w-4 h-4" />,
              },
            ]
          : []),
      ],
    },
    {
      heading: t('opsToolsGroup', lang),
      items: [
        { key: 'file_manager', label: t('fileManager', lang), icon: <FolderOpen className="w-4 h-4" /> },
        ...(isAdmin
          ? [
              {
                key: 'reports' as NavKey,
                label: t('reportsPrint', lang),
                icon: <BarChart3 className="w-4 h-4" />,
              },
              {
                key: 'admin_users' as NavKey,
                label: t('adminUsers', lang),
                icon: <Users className="w-4 h-4" />,
              },
            ]
          : []),
        { key: 'notices', label: t('noticeBoard', lang), icon: <Megaphone className="w-4 h-4" /> },
        { key: 'clock', label: t('istClock', lang), icon: <Clock className="w-4 h-4" /> },
        { key: 'pincode', label: t('pinFinder', lang), icon: <MapPin className="w-4 h-4" /> },
        {
          key: 'network_speed',
          label: 'Network Speed',
          icon: <Gauge className="w-4 h-4" />,
          badge: networkSpeed?.ratingMeta.rating,
        },
        { key: 'circle_search', label: t('circleSearch', lang), icon: <FileSearch className="w-4 h-4" /> },
        { key: 'ocr', label: t('ocrTool', lang), icon: <FileText className="w-4 h-4" /> },
        { key: 'translator', label: t('translatorTool', lang), icon: <Languages className="w-4 h-4" /> },
        { key: 'tutorials', label: t('tutorialCenter', lang), icon: <BookOpen className="w-4 h-4" /> },
        { key: 'wallet', label: t('walletRecharge', lang), icon: <Wallet className="w-4 h-4" /> },
        { key: 'app_installer', label: 'App Installer (APK)', icon: <Smartphone className="w-4 h-4" /> },
        { key: 'calendar', label: 'Calendar & Holidays', icon: <Calendar className="w-4 h-4" /> },
        { key: 'settings', label: t('settingsCenter', lang), icon: <Settings className="w-4 h-4" /> },
      ],
    },
  ];

  const workStatusMap: Partial<Record<NavKey, { status: WorkStatus | 'ALL'; title: string }>> = {
    all_work: { status: 'ALL', title: t('allWork', lang) },
    today: { status: 'Today', title: t('todaysWork', lang) },
    tomorrow: { status: 'Tomorrow', title: t('tomorrowsWork', lang) },
    upcoming: { status: 'Upcoming', title: t('upcomingWork', lang) },
    pending: { status: 'Pending', title: t('pendingWork', lang) },
    processing: { status: 'Processing', title: t('processingWork', lang) },
    verification_pending: { status: 'Verification Pending', title: t('verificationPending', lang) },
    rejected: { status: 'Rejected', title: t('rejectedWork', lang) },
    resubmitted: { status: 'Re-submitted', title: t('resubmittedWork', lang) },
    completed: { status: 'Completed', title: t('completedWork', lang) },
  };

  const workViewConfig = workStatusMap[activeNav];
  const sectionMaintBlocked = !isAdmin && isNavLockedByMaintenance(activeNav, maintenanceStatus);

  const fontClass =
    prefs.appearance.fontStyle === 'serif'
      ? 'font-serif'
      : prefs.appearance.fontStyle === 'mono'
        ? 'font-mono'
        : 'font-sans';

  const sizeClass =
    prefs.appearance.fontSize === 'sm'
      ? 'text-[13px]'
      : prefs.appearance.fontSize === 'lg'
        ? 'text-[15px]'
        : '';

  const accentBg =
    prefs.appearance.accentColor === 'blue'
      ? 'bg-blue-600'
      : prefs.appearance.accentColor === 'indigo'
        ? 'bg-indigo-600'
        : prefs.appearance.accentColor === 'emerald'
          ? 'bg-emerald-600'
          : prefs.appearance.accentColor === 'amber'
            ? 'bg-amber-600'
            : 'bg-slate-900 dark:bg-blue-600';

  return (
    <div
      className={`min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex ${fontClass} ${sizeClass} ${
        prefs.privacyAndAccess.highContrast ? 'contrast-125' : ''
      }`}
    >
      {/* Sidebar */}
      <aside
        className={`no-print print:hidden fixed lg:static inset-y-0 left-0 z-40 w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-transform duration-150 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span data-i18n-native="true" className="text-sm font-bold tracking-tight whitespace-nowrap truncate">
            {t('portalTitle', lang)}
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {navGroups.map((group) => (
            <div key={group.heading} className="space-y-1">
              <div className="px-3 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                {group.heading}
              </div>
              {group.items.map((item) => {
                const active = activeNav === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setActiveNav(item.key);
                      setMobileMenuOpen(false);
                    }}
                    className={`relative w-full flex items-center justify-between px-3 py-2 text-xs font-medium rounded-lg transition-colors ${
                      active
                        ? 'text-white'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="activeSidebarNav"
                        transition={{ type: 'spring', stiffness: 450, damping: 36 }}
                        className={`absolute inset-0 rounded-lg ${accentBg}`}
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-2.5 truncate">
                      {item.icon}
                      <span data-i18n-native="true" className="truncate">{item.label}</span>
                    </span>
                    {item.badge !== undefined && (
                      <span className="relative z-10 font-mono tabular-nums text-[11px] opacity-80">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="px-3 py-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <PWAInstallButton className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold px-3 py-2 text-xs shadow-xs transition-colors cursor-pointer" />
          {portalUpdateInfo && (
            <button
              type="button"
              onClick={() => setShowUpdatePopup(true)}
              className="w-full px-3 py-2 rounded-lg bg-yellow-100/80 dark:bg-yellow-900/30 border border-yellow-300/80 dark:border-yellow-700/70 hover:bg-yellow-200/80 dark:hover:bg-yellow-900/50 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer"
              title="View latest update notes"
            >
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-yellow-950 dark:text-yellow-100">
                <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-yellow-300" />
                Portal Version
              </span>
              <span className="font-mono text-[11px] font-bold text-yellow-900 dark:text-yellow-100">
                {portalUpdateInfo.version}
              </span>
            </button>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar: Logged-in User Name Only (No Welcome Message) */}
        <header className="no-print print:hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-lg border border-slate-200 dark:border-slate-700"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="truncate">
              <span className="text-base font-bold text-slate-900 dark:text-white">
                {currentUser.name}
              </span>
              <span className="ml-2.5 text-xs font-mono text-slate-500">
                {currentUser.id} · {currentUser.role.toUpperCase()}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveNav('network_speed')}
              title={
                networkSpeed
                  ? `Network Speed: ${formatMbps(networkSpeed.downloadMbps)} · Ping ${networkSpeed.pingMs} ms (${networkSpeed.ratingMeta.rating}) — Click to view speed test`
                  : 'Measuring network speed continuously...'
              }
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border flex items-center gap-2 whitespace-nowrap transition-colors ${
                networkSpeed
                  ? networkSpeed.ratingMeta.badgeClass
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <SignalBars
                size="sm"
                bars={networkSpeed?.ratingMeta.bars ?? 0}
                activeClass={networkSpeed?.ratingMeta.barActiveClass || 'bg-slate-400'}
              />
              <span className="font-mono tabular-nums text-[11px] font-semibold hidden md:inline">
                {checkingNetworkSpeed && !networkSpeed
                  ? 'Syncing...'
                  : networkSpeed
                    ? formatMbps(networkSpeed.downloadMbps)
                    : '—'}
              </span>
              <span className="font-semibold text-[11px]">
                {networkSpeed ? networkSpeed.ratingMeta.rating : 'Speed'}
              </span>
            </button>
            <button
              type="button"
              disabled={normalModeSaving}
              onClick={() => persistNormalModeState(true)}
              title="Switch to Quick Normal Mode (CTRL + B)"
              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <span data-i18n-native="true">
                {normalModeSaving ? 'Saving...' : t('normalMode', lang)}
              </span>
            </button>
            {prefs.appLock.enabled && (
              <button
                type="button"
                data-sound="lock"
                onClick={() => {
                  playSound('lock');
                  setIsAppLocked(true);
                }}
                aria-label="Lock screen"
                title="Lock Screen"
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Lock className="w-4 h-4" />
              </button>
            )}
            <PWAInstallButton compact className="hidden sm:inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold px-2.5 py-1.5 text-[11px] shadow-xs transition-colors cursor-pointer whitespace-nowrap" />
            <SoundControlMenu />
            <button
              type="button"
              data-sound="theme"
              onClick={onToggleDarkMode}
              aria-label="Toggle theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span data-i18n-native="true">{t('signOut', lang)}</span>
            </button>
          </div>
        </header>

        <main
          className={`flex-1 max-w-7xl w-full mx-auto space-y-6 pb-24 lg:pb-6 ${
            prefs.appearance.layoutDensity === 'compact' ? 'p-4' : 'p-6'
          }`}
        >
          {normalModeError && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {normalModeError}
            </div>
          )}
          <AnimatePresence>
            {realtimeAlertToast && (
              <motion.div
                initial={{ opacity: 0, y: -10, scale: 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.99 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-900 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 text-xs text-red-800 dark:text-red-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <div>
                    <div className="font-bold">{realtimeAlertToast.title}</div>
                    <div>
                      IP: <span className="font-mono">{realtimeAlertToast.ipAddress}</span> · Target:{' '}
                      {realtimeAlertToast.targetAccount} · Device: {realtimeAlertToast.device}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveNav('security_center');
                        setRealtimeAlertToast(null);
                      }}
                      className="px-3 py-1.5 text-xs font-medium bg-red-600 text-white rounded-lg"
                    >
                      Review in Security Center
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setRealtimeAlertToast(null)}
                    className="p-1 text-red-700 dark:text-red-300"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {sectionMaintBlocked && maintenanceStatus ? (
            <div className="border border-red-300 dark:border-red-900 bg-white dark:bg-slate-900 rounded-xl p-8 text-center max-w-xl mx-auto space-y-4">
              <div className="w-10 h-10 mx-auto rounded-lg bg-red-600 text-white flex items-center justify-center">
                <Wrench className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold">Section Under Maintenance</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {maintenanceStatus.customMessage}
              </p>
              <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800 inline-block font-mono">
                <div className="text-2xl font-bold tabular-nums">
                  {formatCompactCountdownMs(remainingMaintMs)}
                </div>
                <div className="text-[11px] text-slate-500">
                  Expected End: {maintenanceStatus.expectedEndIst}
                </div>
              </div>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={activeNav}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              >
                {workViewConfig && (
                  <WorkManagementView
                    sectionStatusFilter={workViewConfig.status}
                    sectionTitle={workViewConfig.title}
                    currentUser={currentUser}
                    works={works}
                    completedArchive={completedArchive}
                    agents={users}
                    onRefresh={refreshAll}
                  />
                )}

                {activeNav === 'eid_slips' && (
                  <EveningSlipHubView
                    currentUser={currentUser}
                    works={works}
                    completedArchive={completedArchive}
                    onRefresh={refreshAll}
                  />
                )}

                {activeNav === 'file_manager' && <FileManagerView currentUser={currentUser} />}

                {activeNav === 'maintenance' && isAdmin && (
                  <MaintenanceCenterView onStatusChanged={refreshMaintenance} />
                )}

                {activeNav === 'voice_caller' && (
                  <CallingSystemView
                    mode="voice"
                    currentUser={currentUser}
                    directory={users}
                    onlineUserIds={onlineUserIds}
                    calls={calls}
                    onStartCall={startCall}
                  />
                )}

                {activeNav === 'video_caller' && (
                  <CallingSystemView
                    mode="video"
                    currentUser={currentUser}
                    directory={users}
                    onlineUserIds={onlineUserIds}
                    calls={calls}
                    onStartCall={startCall}
                  />
                )}

                {activeNav === 'call_history' && (
                  <CallingSystemView
                    mode="history"
                    currentUser={currentUser}
                    directory={users}
                    onlineUserIds={onlineUserIds}
                    calls={calls}
                    onStartCall={startCall}
                  />
                )}

                {activeNav === 'email_center' && (
                  <EmailCenterView currentUser={currentUser} users={users} />
                )}

                {activeNav === 'sms_center' && (
                  <SmsCenterView currentUser={currentUser} users={users} />
                )}

                {activeNav === 'ip_history' && (
                  <SecurityCenterView mode="history" currentUser={currentUser} agents={users} />
                )}

                {activeNav === 'security_alerts' && (
                  <SecurityCenterView mode="alerts" currentUser={currentUser} agents={users} />
                )}

                {activeNav === 'device_config' && (
                  <SecurityCenterView mode="devices" currentUser={currentUser} agents={users} />
                )}

                {activeNav === 'security_center' && isAdmin && (
                  <SecurityCenterView mode="center" currentUser={currentUser} agents={users} />
                )}

                {activeNav === 'reports' && isAdmin && (
                  <ReportsAnalyticsView
                    works={works}
                    completedArchive={completedArchive}
                    agents={users}
                  />
                )}

                {activeNav === 'pincode' && <PinCodeFinderView />}

                {activeNav === 'network_speed' && (
                  <NetworkSpeedView
                    latestResult={networkSpeed}
                    onResultUpdated={setNetworkSpeed}
                  />
                )}

                {activeNav === 'circle_search' && (
                  <AiToolsSuiteView activeTool="circle" currentUser={currentUser} />
                )}
                {activeNav === 'ocr' && (
                  <AiToolsSuiteView activeTool="ocr" currentUser={currentUser} />
                )}
                {activeNav === 'translator' && (
                  <AiToolsSuiteView activeTool="translator" currentUser={currentUser} />
                )}

                {activeNav === 'tutorials' && <TutorialCenterView currentUser={currentUser} />}

                {activeNav === 'wallet' && (
                  <WalletView currentUser={currentUser} agents={users} />
                )}

                {activeNav === 'app_installer' && (
                  <AppInstallerView currentUser={currentUser} />
                )}

                {activeNav === 'calendar' && (
                  <CalendarHolidaysView
                    currentUser={currentUser}
                    refreshNonce={calendarRefreshNonce}
                  />
                )}

                {activeNav === 'settings' && (
                  <SettingsCenterView
                    currentUser={currentUser}
                    onUpdateCurrentUser={onUpdateUser}
                    requestedTab={settingsTabRequest}
                    onLockNow={() => setIsAppLocked(true)}
                    onPreviewAvailabilityNotice={() => setShowAvailableBanner(true)}
                    onOpenUpdatePopup={() => setShowUpdatePopup(true)}
                    onPreviewSmartNotification={() =>
                      triggerToastNotification(
                        {
                          id: `PREVIEW-${Date.now()}`,
                          userId: currentUser.id,
                          title: 'Smart Notification Preview',
                          message:
                            'DHARMA INFOTECH notification preview with IST timestamp, sound/vibration, and open action.',
                          type: 'info',
                          targetPage: 'settings',
                          read: false,
                          createdAt: new Date().toISOString(),
                        },
                        true
                      )
                    }
                  />
                )}

                {(activeNav === 'notices' ||
                  activeNav === 'clock' ||
                  activeNav === 'notifications' ||
                  activeNav === 'admin_users') && (
                  <UtilitiesAndAdminView
                    activeSection={activeNav}
                    currentUser={currentUser}
                    users={users}
                    registrationRequests={regRequests}
                    notifications={notifications}
                    onRefreshAll={refreshAll}
                    onUpdateCurrentUser={onUpdateUser}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </main>
      </div>

      {/* First-Login Tutorial & What's New Modal */}
      <AnimatePresence>
        {showFirstLoginModal && (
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
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-4"
            >
              <h3 className="text-lg font-bold">Quick Operational Guide & What's New</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                This portal includes the In-Built File Opener &amp; PDF Tools, Settings &amp; App Lock
                Biometrics, Smart Notifications, IST Maintenance Scheduler, Pre-Generated Video
                Tutorial Center, IP Login Security, and WebRTC Voice &amp; Video Calling.
              </p>
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-900 dark:text-emerald-200 leading-relaxed">
                <strong>Downloading the App (.zip / .apk)?</strong> Open{' '}
                <strong>App Installer (APK)</strong> from the sidebar, upload the downloaded{' '}
                <code>.zip</code> kit file, and click <strong>Start Build on GitHub</strong> to
                build and download your real app automatically.
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    dismissWelcomeTutorial();
                    setActiveNav('app_installer');
                  }}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                >
                  Open App Installer (APK)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    dismissWelcomeTutorial();
                    setActiveNav('tutorials');
                  }}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Open Tutorial Center
                </button>
                <button
                  type="button"
                  onClick={dismissWelcomeTutorial}
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
                >
                  Continue to Dashboard
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Static Website Availability Notice (No Animation, Light Mode, Sound) */}
      <WebsiteAvailableBanner
        visible={showAvailableBanner}
        onClose={() => setShowAvailableBanner(false)}
      />

      {/* Live Portal Update & Version Popup */}
      <AnimatePresence>
        {showUpdatePopup && portalUpdateInfo && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold font-mono bg-blue-600 text-white">
                      <Sparkles className="w-3 h-3" />
                      {portalUpdateInfo.version}
                    </span>
                    <span className="text-[11px] text-slate-500">New Update Available</span>
                  </div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                    {portalUpdateInfo.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={dismissUpdatePopup}
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                  aria-label="Close update popup"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {portalUpdateInfo.updateMessage}
              </p>

              {portalUpdateInfo.highlights.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    What&apos;s New in {portalUpdateInfo.version}
                  </div>
                  <ul className="space-y-1.5 text-xs">
                    {portalUpdateInfo.highlights.map((item, idx) => {
                      const isHolidayItem = /holiday|calendar|yellow/i.test(item);
                      return (
                        <li
                          key={idx}
                          className={`p-2.5 rounded-lg border flex items-start gap-2 ${
                            isHolidayItem
                              ? 'bg-yellow-100 dark:bg-yellow-900/35 border-yellow-300 dark:border-yellow-700 text-yellow-950 dark:text-yellow-100 font-medium'
                              : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <CheckCircle2
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              isHolidayItem ? 'text-amber-600 dark:text-yellow-300' : 'text-emerald-600'
                            }`}
                          />
                          <span>{item}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              <div className="text-[11px] text-slate-400 font-mono">
                Updated:{' '}
                {new Intl.DateTimeFormat('en-IN', {
                  timeZone: 'Asia/Kolkata',
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }).format(new Date(portalUpdateInfo.updatedAt))}
                {portalUpdateInfo.updatedBy ? ` · by ${portalUpdateInfo.updatedBy}` : ''}
              </div>

              <div className="flex flex-wrap justify-between items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    dismissUpdatePopup();
                    setSettingsTabRequest({ tab: 'updates', nonce: Date.now() });
                    setActiveNav('settings');
                  }}
                  className="text-[11px] font-medium text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 underline cursor-pointer"
                >
                  Settings → Updates Toggle
                </button>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      dismissUpdatePopup();
                      setActiveNav('app_installer');
                    }}
                    className="px-3 py-2 text-xs font-semibold rounded-lg bg-purple-600 hover:bg-purple-700 text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    GitHub / APK
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      dismissUpdatePopup();
                      setActiveNav('calendar');
                    }}
                    className="px-3 py-2 text-xs font-semibold rounded-lg bg-yellow-100 hover:bg-yellow-200 dark:bg-yellow-900/50 dark:hover:bg-yellow-900/70 border border-yellow-300 dark:border-yellow-700 text-yellow-950 dark:text-yellow-100 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    Calendar
                  </button>
                  <button
                    type="button"
                    onClick={dismissUpdatePopup}
                    className="px-5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg cursor-pointer"
                  >
                    OK
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Smart Slide/Fade Notifications */}
      <SmartNotificationOverlay
        toasts={toastQueue}
        prefs={prefs.notifications}
        onDismiss={(id) => setToastQueue((prev) => prev.filter((item) => item.id !== id))}
        onOpenPage={(target) => {
          if (target) setActiveNav(target as NavKey);
        }}
      />

      {/* App Lock & Biometric Overlay */}
      {isAppLocked && (
        <AppLockOverlay
          user={currentUser}
          appLock={prefs.appLock}
          onUnlocked={() => {
            playSound('unlock');
            lastActivityRef.current = Date.now();
            setIsAppLocked(false);
          }}
          onLogout={onLogout}
        />
      )}

      {/* Floating WebRTC Voice/Video Call Overlay */}
      <WebRtcCallOverlay
        ws={wsRef.current}
        currentUserId={currentUser.id}
        activeCall={activeCall}
        onAcceptIncoming={acceptIncomingCall}
        onRejectIncoming={rejectIncomingCall}
        onEndCall={endActiveCall}
        incomingSignalRef={incomingSignalRef}
      />
      {/* Offline Mode Indicator for Installed App */}
      {!isOnline && (
        <div className="no-print print:hidden fixed bottom-20 lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-medium text-white shadow-lg">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          Offline — Cached app shell active
        </div>
      )}

      {/* Native-Style Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile app navigation"
        className="no-print print:hidden lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 px-1 pt-1.5 pb-[max(0.4rem,env(safe-area-inset-bottom))]"
      >
        {(
          [
            { key: 'today' as NavKey, label: 'Today', icon: <Clock className="w-4 h-4" /> },
            { key: 'voice_caller' as NavKey, label: 'Calls', icon: <Phone className="w-4 h-4" /> },
            { key: 'calendar' as NavKey, label: 'Calendar', icon: <Calendar className="w-4 h-4" /> },
            {
              key: 'notifications' as NavKey,
              label: 'Alerts',
              icon: <Bell className="w-4 h-4" />,
              badge: unreadNotificationsCount,
            },
          ] as Array<{ key: NavKey; label: string; icon: React.ReactNode; badge?: number }>
        ).map((tab) => {
          const isActive = activeNav === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setActiveNav(tab.key);
                setMobileMenuOpen(false);
              }}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg text-[10px] font-medium transition-colors cursor-pointer ${
                isActive
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <span className="relative">
                {tab.icon}
                {Boolean(tab.badge && tab.badge > 0) && (
                  <span className="absolute -top-1 -right-1.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-red-600 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                    {tab.badge && tab.badge > 9 ? '9+' : tab.badge}
                  </span>
                )}
              </span>
              <span>{tab.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg text-[10px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
        >
          <Menu className="w-4 h-4" />
          <span>Menu</span>
        </button>
      </nav>
    </div>
  );
};
