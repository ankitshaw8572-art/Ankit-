import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AlarmReminder,
  AppBuildJob,
  AuditLog,
  BlockedIp,
  CallRecord,
  CalendarHoliday,
  CallSupportRequest,
  CompletedArchiveEntry,
  CompletedArchivePhoto,
  DeviceConfigRecord,
  EmailDispatchLog,
  IpLoginRecord,
  MaintenanceHistoryRecord,
  MaintenanceState,
  ManagedFileRecord,
  MonthlyStorageBreakdown,
  Notice,
  NotificationItem,
  PortalUpdateInfo,
  PublicUser,
  RecoveryAttempt,
  RegistrationRequest,
  SecurityAlert,
  SlipStorageStats,
  StorageCategoryBreakdown,
  StorageCategoryKey,
  StorageCleanupResult,
  StorageItemSummary,
  SupportedLanguage,
  SuspensionAppeal,
  SystemStorageReport,
  TutorialItem,
  UserDeletePreview,
  UserPreferences,
  UserRole,
  UserTutorialProgress,
  WalletAccount,
  WalletRechargeRequest,
  WalletTransaction,
  WalletTransactionType,
  WorkRecord,
} from '../shared/types.ts';
import { getInitialTutorials } from './seedTutorials.ts';

export interface StoredPasskey {
  id: string;
  label: string;
  kind: 'webauthn' | 'portal_key';
  secretHash: string;
  createdAt: string;
  lastUsedAt?: string;
}

export interface StoredUser extends PublicUser {
  passwordHash: string;
  appLockPinHash?: string;
  passkeys?: StoredPasskey[];
  verificationToken?: string;
  verificationCode?: string;
  verificationExpiresAt?: string;
  verificationFailedAttempts?: number;
  suspensionHistory: Array<{
    action: 'suspended' | 'restored' | 'appeal_rejected';
    reason: string;
    by: string;
    at: string;
  }>;
}

export interface StoredRegistrationRequest extends RegistrationRequest {
  passwordHash: string;
}

export interface StoredRecoveryAttempt extends RecoveryAttempt {
  token?: string;
  tokenExpiresAt?: string;
}

export interface DatabaseState {
  users: StoredUser[];
  registrationRequests: StoredRegistrationRequest[];
  ipLoginRecords: IpLoginRecord[];
  blockedIps: BlockedIp[];
  deviceConfigs: DeviceConfigRecord[];
  securityAlerts: SecurityAlert[];
  recoveryAttempts: StoredRecoveryAttempt[];
  works: WorkRecord[];
  completedArchive: CompletedArchiveEntry[];
  auditLogs: AuditLog[];
  notices: Notice[];
  alarms: AlarmReminder[];
  callRecords: CallRecord[];
  appeals: SuspensionAppeal[];
  callSupportRequests: CallSupportRequest[];
  notifications: NotificationItem[];
  emailLogs: EmailDispatchLog[];
  files: ManagedFileRecord[];
  maintenance: MaintenanceState;
  maintenanceHistory: MaintenanceHistoryRecord[];
  tutorials: TutorialItem[];
  tutorialProgress: UserTutorialProgress[];
  wallets: WalletAccount[];
  walletTransactions: WalletTransaction[];
  walletRechargeRequests: WalletRechargeRequest[];
  appBuildJobs: AppBuildJob[];
  githubBuildConfig?: {
    repo: string;
    branch: string;
    token?: string;
  };

  portalVersion: string;
  portalUpdateInfo?: PortalUpdateInfo;
  customHolidays: CalendarHoliday[];
  deletedEmailHashes: string[];
  slipWindowManualOpen?: boolean;
  nextAgentSeq: number;
  nextWorkSeq: number;
  nextCompletedSeq: number;
  nextWalletTxnSeq: number;
  nextRechargeSeq: number;
  pushSubscriptions: StoredPushSubscription[];
}

export interface StoredPushSubscription {
  id: string;
  userId: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  deviceLabel?: string;
  userAgent?: string;
  createdAt: string;
  updatedAt: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const DB_FILE = path.resolve(DATA_DIR, 'database.json');
const SECRET_FILE = path.resolve(DATA_DIR, '.session_secret');

function loadOrCreateSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  ensureDirs();
  if (fs.existsSync(SECRET_FILE)) {
    const existing = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    if (existing.length >= 32) return existing;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SECRET_FILE, generated, { mode: 0o600 });
  return generated;
}

const SESSION_SECRET = loadOrCreateSessionSecret();

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

export function createSessionToken(payload: {
  userId: string;
  role: UserRole;
  sessionId: string;
  scope?: 'full' | 'suspended_only';
  exp?: number;
}): string {
  const data = {
    ...payload,
    scope: payload.scope ?? 'full',
    exp: payload.exp ?? Date.now() + 1000 * 60 * 60 * 24,
  };
  const encoded = Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): {
  userId: string;
  role: UserRole;
  sessionId: string;
  scope: 'full' | 'suspended_only';
  exp: number;
} | null {
  try {
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return null;
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function createChallengeToken(
  userId: string,
  kind: 'mobile_crosscheck' | 'email_code_verify' = 'mobile_crosscheck'
): string {
  const data = { userId, kind, exp: Date.now() + 1000 * 60 * 15 };
  const encoded = Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyChallengeToken(
  token: string,
  expectedKind: 'mobile_crosscheck' | 'email_code_verify' = 'mobile_crosscheck'
): { userId: string } | null {
  try {
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return null;
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (parsed.kind !== expectedKind || !parsed.exp || Date.now() > parsed.exp) return null;
    return { userId: parsed.userId };
  } catch {
    return null;
  }
}

export function inferNotificationOutcome(item: {
  type: NotificationItem['type'];
  title: string;
  message: string;
  outcome?: 'success' | 'failed';
}): 'success' | 'failed' {
  if (item.outcome) return item.outcome;
  if (item.type === 'security') return 'failed';
  if (/failed|blocked|suspicious|rejected|mismatch|unauthorized|missed|denied|warning/i.test(`${item.title} ${item.message}`)) {
    return 'failed';
  }
  return 'success';
}

export function createDefaultPreferences(): UserPreferences {
  return {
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
      reauthOnBackground: true,
      autoLockTimer: '5m',
    },
    privacyAndAccess: {
      highContrast: false,
      largeControls: false,
      confirmBeforeDelete: true,
      defaultFileView: 'list',
      tutorialNotifications: true,
      showUpdatePopups: true,
    },
    quickNormalMode: {
      enabled: false,
      lastActiveNav: 'today',
      lastAutoSavedAt: '',
      quickNoteDraft: '',
    },
  };
}

export function createDefaultMaintenanceState(): MaintenanceState {
  return {
    active: false,
    scheduledPending: false,
    paused: false,
    type: 'manual',
    scope: 'full',
    selectedSections: [],
    startDate: getISTDateString(),
    startTime: '00:00',
    startTimeMs: null,
    durationMinutes: null,
    endTimeMs: null,
    pausedRemainingMs: null,
    expectedEndIst: '',
    reason: '',
    customMessage: 'We are currently improving our website. Please come back later.',
    startedBy: '',
    updatedAt: new Date().toISOString(),
  };
}

function getISTDateString(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function createInitialState(): DatabaseState {
  const today = getISTDateString();
  const tomorrow = getISTDateString(new Date(Date.now() + 86400000));
  const nextWeek = getISTDateString(new Date(Date.now() + 86400000 * 4));

  const state: DatabaseState = {
    users: [],
    registrationRequests: [],
    ipLoginRecords: [],
    blockedIps: [],
    deviceConfigs: [
      {
        id: 'dev_windows_default',
        platform: 'Windows',
        configured: false,
        ipAddress: '',
        deviceLabel: '',
        assignedUserId: '',
        status: 'active',
        updatedAt: new Date().toISOString(),
        updatedBy: 'system',
      },
      {
        id: 'dev_iphone_default',
        platform: 'iPhone',
        configured: false,
        ipAddress: '',
        deviceLabel: '',
        assignedUserId: '',
        status: 'active',
        updatedAt: new Date().toISOString(),
        updatedBy: 'system',
      },
      {
        id: 'dev_android_default',
        platform: 'Android',
        configured: false,
        ipAddress: '',
        deviceLabel: '',
        assignedUserId: '',
        status: 'active',
        updatedAt: new Date().toISOString(),
        updatedBy: 'system',
      },
      {
        id: 'dev_other_default',
        platform: 'Other',
        configured: false,
        ipAddress: '',
        deviceLabel: '',
        assignedUserId: '',
        status: 'active',
        updatedAt: new Date().toISOString(),
        updatedBy: 'system',
      },
    ],
    securityAlerts: [],
    recoveryAttempts: [],
    works: [],
    completedArchive: [],
    auditLogs: [],
    notices: [],
    alarms: [],
    callRecords: [],
    appeals: [],
    callSupportRequests: [],
    notifications: [],
    emailLogs: [],
    files: [],
    maintenance: createDefaultMaintenanceState(),
    maintenanceHistory: [],
    tutorials: getInitialTutorials(),
    tutorialProgress: [],
    wallets: [],
    walletTransactions: [],
    walletRechargeRequests: [],
    appBuildJobs: [],

    portalVersion: 'v2.9.0',
    portalUpdateInfo: {
      version: 'v2.9.0',
      title: 'Closed-App Call Ring & AI Voice Reply (Mic Stays ON)',
      updateMessage:
        'Calls now ring even when the app is closed, and during any live call you can type messages that play in AI voice while keeping your microphone ON. Click OK once to close this popup permanently.',
      highlights: [
        'Closed-App Incoming Call & Ring: Receive call alerts and ring even when the installed app or tab is closed (if logged in)',
        'Type-to-AI-Voice During Calls (Mic Stays ON): Send typed replies anytime without muting your mic — heard in AI voice (Kore, Puck, Charon, Fenrir, Zephyr) with browser fallback',
        'Calendar & Holidays: Holiday dates highlighted in light yellow inside the Calendar view',
        'GitHub Repos (Octokit) & Settings Updates Toggle: Turn auto-popups on/off anytime in Settings → Updates',
        'One-Time Popup: Click OK once and this update popup will never show again on reopen',
      ],
      updatedAt: new Date().toISOString(),
      updatedBy: 'System',
    },
    customHolidays: [],
    deletedEmailHashes: [],
    pushSubscriptions: [],
    slipWindowManualOpen: false,
    nextAgentSeq: 1,
    nextWorkSeq: 1001,
    nextCompletedSeq: 1001,
    nextWalletTxnSeq: 1001,
    nextRechargeSeq: 1001,
  };

  return state;
}

class Store {
  private state: DatabaseState;

  constructor() {
    ensureDirs();
    if (fs.existsSync(DB_FILE)) {
      try {
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        this.state = JSON.parse(raw) as DatabaseState;
      } catch {
        this.state = createInitialState();
      }
    } else {
      this.state = createInitialState();
    }

    // Only seed initial ADM00001 from env when ADM00001 does not exist yet.
    // Once created (and especially after any password change), ADMIN_INITIAL_PASSWORD is never used or allowed to override it.
    const envAdminEmail = process.env.ADMIN_INITIAL_EMAIL?.trim().toLowerCase();
    const envAdminMobile = process.env.ADMIN_INITIAL_MOBILE?.replace(/\D/g, '').slice(-10);
    const envAdminPwd = process.env.ADMIN_INITIAL_PASSWORD?.trim();
    const existingAdmin = this.state.users.find((u) => u.id === 'ADM00001');
    if (!existingAdmin && envAdminEmail && envAdminMobile && envAdminMobile.length >= 10 && envAdminPwd && envAdminPwd.length >= 6) {
      this.state.users.unshift({
        id: 'ADM00001',
        role: 'admin',
        name: process.env.ADMIN_INITIAL_NAME?.trim() || 'Operations Admin',
        email: envAdminEmail,
        mobile: envAdminMobile,
        passwordHash: hashPassword(envAdminPwd),
        setupPasswordReplaced: false,
        language: 'English',
        emailVerified: true,
        status: 'active',
        canEditWorkStatus: true,
        firstLoginDone: false,
        createdAt: new Date().toISOString(),
        suspensionHistory: [],
      });
    }

    if (!Array.isArray(this.state.deviceConfigs)) this.state.deviceConfigs = [];
    const defaultPlatforms: Array<{ id: string; platform: 'Windows' | 'iPhone' | 'Android' | 'Other' }> = [
      { id: 'dev_windows_default', platform: 'Windows' },
      { id: 'dev_iphone_default', platform: 'iPhone' },
      { id: 'dev_android_default', platform: 'Android' },
      { id: 'dev_other_default', platform: 'Other' },
    ];
    for (const def of defaultPlatforms) {
      if (!this.state.deviceConfigs.some((d) => d.platform === def.platform)) {
        this.state.deviceConfigs.push({
          id: def.id,
          platform: def.platform,
          configured: false,
          ipAddress: '',
          deviceLabel: '',
          assignedUserId: '',
          status: 'active',
          updatedAt: new Date().toISOString(),
          updatedBy: 'system',
        });
      }
    }

    if (Array.isArray(this.state.ipLoginRecords)) {
      this.state.ipLoginRecords.forEach((rec) => {
        if (rec.deviceType !== 'Windows' && rec.deviceType !== 'iPhone' && rec.deviceType !== 'Android' && rec.deviceType !== 'Other') {
          if (/ios|ipad|iphone/i.test(rec.os || '')) rec.deviceType = 'iPhone';
          else if (/android/i.test(rec.os || '')) rec.deviceType = 'Android';
          else if (/win/i.test(rec.os || '')) rec.deviceType = 'Windows';
          else rec.deviceType = 'Other';
        }
      });
    } else {
      this.state.ipLoginRecords = [];
    }

    if (!Array.isArray(this.state.completedArchive)) this.state.completedArchive = [];
    if (typeof this.state.nextCompletedSeq !== 'number') this.state.nextCompletedSeq = 1001;
    if (!Array.isArray(this.state.files)) this.state.files = [];
    if (!this.state.maintenance) this.state.maintenance = createDefaultMaintenanceState();
    if (!Array.isArray(this.state.maintenanceHistory)) this.state.maintenanceHistory = [];
    if (!Array.isArray(this.state.tutorials) || this.state.tutorials.length === 0) {
      this.state.tutorials = getInitialTutorials();
    } else {
      const latestSeeds = getInitialTutorials();
      const seedMap = new Map(latestSeeds.map((s) => [s.id, s]));
      for (const tut of this.state.tutorials) {
        const seed = seedMap.get(tut.id);
        if (seed) {
          tut.translations = seed.translations;
          if (tut.id === 'tut-security') {
            tut.title = seed.title;
            tut.steps = seed.steps;
            tut.practiceSteps = seed.practiceSteps;
          }
        }
      }
    }
    if (!Array.isArray(this.state.tutorialProgress)) this.state.tutorialProgress = [];
    if (!Array.isArray(this.state.wallets)) this.state.wallets = [];
    if (!Array.isArray(this.state.walletTransactions)) this.state.walletTransactions = [];
    if (!Array.isArray(this.state.walletRechargeRequests)) this.state.walletRechargeRequests = [];
    if (typeof this.state.nextWalletTxnSeq !== 'number') this.state.nextWalletTxnSeq = 1001;
    if (typeof this.state.nextRechargeSeq !== 'number') this.state.nextRechargeSeq = 1001;
    if (!Array.isArray(this.state.appBuildJobs)) this.state.appBuildJobs = [];
    if (!this.state.githubBuildConfig?.repo) {
      this.state.githubBuildConfig = {
        repo: 'ankitshaw8572-art/Ankit-',
        branch: 'main',
      };
    }

    if (!this.state.portalVersion || typeof this.state.portalVersion !== 'string') {
      this.state.portalVersion = 'v2.9.0';
    }
    if (
      !this.state.portalUpdateInfo ||
      this.state.portalUpdateInfo.version === 'v2.7.0' ||
      this.state.portalUpdateInfo.version === 'v2.8.0'
    ) {
      this.state.portalVersion = 'v2.9.0';
      this.state.portalUpdateInfo = {
        version: 'v2.9.0',
        title: 'Closed-App Call Ring & AI Voice Reply (Mic Stays ON)',
        updateMessage:
          'Calls now ring even when the app is closed, and during any live call you can type messages that play in AI voice while keeping your microphone ON. Click OK once to close this popup permanently.',
        highlights: [
          'Closed-App Incoming Call & Ring: Receive call alerts and ring even when the installed app or tab is closed (if logged in)',
          'Type-to-AI-Voice During Calls (Mic Stays ON): Send typed replies anytime without muting your mic — heard in AI voice (Kore, Puck, Charon, Fenrir, Zephyr) with browser fallback',
          'Calendar & Holidays: Holiday dates highlighted in light yellow inside the Calendar view',
          'GitHub Repos (Octokit) & Settings Updates Toggle: Turn auto-popups on/off anytime in Settings → Updates',
          'One-Time Popup: Click OK once and this update popup will never show again on reopen',
        ],
        updatedAt: new Date().toISOString(),
        updatedBy: 'System',
      };
    }
    if (!Array.isArray(this.state.customHolidays)) this.state.customHolidays = [];
    if (!Array.isArray(this.state.deletedEmailHashes)) this.state.deletedEmailHashes = [];
    if (!Array.isArray(this.state.pushSubscriptions)) this.state.pushSubscriptions = [];
    if (typeof this.state.slipWindowManualOpen !== 'boolean') this.state.slipWindowManualOpen = false;

    // Ensure every stored user has preferences initialized cleanly
    this.state.users.forEach((u) => {
      if (!u.preferences) {
        u.preferences = createDefaultPreferences();
      }
      if (!u.preferences.quickNormalMode) {
        u.preferences.quickNormalMode = {
          enabled: false,
          lastActiveNav: 'today',
          lastAutoSavedAt: '',
          quickNoteDraft: '',
        };
      }
      u.preferences.appLock.pinConfigured = Boolean(u.appLockPinHash);
    });

    // Remove any unassigned works and clean up their attached photo files
    if (Array.isArray(this.state.works)) {
      const unassigned = this.state.works.filter(
        (w) => !w.assignedAgentId || w.assignedAgentId === 'UNASSIGNED'
      );
      for (const uw of unassigned) {
        this.deleteUploadedFile(uw.photoOriginalUrl);
        this.deleteUploadedFile(uw.photoBwUrl);
        if (Array.isArray(uw.detailPhotos)) {
          for (const p of uw.detailPhotos) this.deleteUploadedFile(p.url);
        }
      }
      this.state.works = this.state.works.filter(
        (w) => w.assignedAgentId && w.assignedAgentId !== 'UNASSIGNED'
      );
    } else {
      this.state.works = [];
    }

    this.save();
  }

  get data(): DatabaseState {
    return this.state;
  }

  save(): void {
    ensureDirs();
    const tmpFile = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmpFile, DB_FILE);
  }

  needsAdminBootstrap(): boolean {
    return !this.state.users.some((u) => u.role === 'admin' && u.id === 'ADM00001');
  }

  sanitizeUser(u: StoredUser): PublicUser {
    const prefs = u.preferences ? JSON.parse(JSON.stringify(u.preferences)) as UserPreferences : createDefaultPreferences();
    prefs.appLock.pinConfigured = Boolean(u.appLockPinHash);
    return {
      id: u.id,
      role: u.role,
      name: u.name,
      email: u.email,
      mobile: u.mobile,
      language: u.language,
      emailVerified: u.emailVerified,
      mobileVerified: u.mobileVerified ?? (u.role === 'admin'),
      status: u.status,
      suspensionReason: u.suspensionReason,
      canEditWorkStatus: u.canEditWorkStatus,
      firstLoginDone: u.firstLoginDone,
      seenPortalVersion: u.seenPortalVersion,
      seenPortalVersions: Array.isArray(u.seenPortalVersions)
        ? u.seenPortalVersions
        : u.seenPortalVersion
          ? [u.seenPortalVersion]
          : [],
      passwordChangedAt: u.passwordChangedAt,
      setupPasswordReplaced: u.setupPasswordReplaced,
      createdAt: u.createdAt,
      deletedAt: u.deletedAt,
      deletedBy: u.deletedBy,
      preferences: prefs,
      passkeys: (u.passkeys || []).map((pk) => ({
        id: pk.id,
        label: pk.label,
        kind: pk.kind,
        createdAt: pk.createdAt,
        lastUsedAt: pk.lastUsedAt,
      })),
    };
  }

  invalidatePendingRecoveryTokens(userId: string): number {
    let invalidated = 0;
    for (const attempt of this.state.recoveryAttempts) {
      if (attempt.userId === userId && (!attempt.used || attempt.token)) {
        attempt.used = true;
        attempt.token = undefined;
        attempt.tokenExpiresAt = undefined;
        invalidated += 1;
      }
    }
    return invalidated;
  }

  getUserPushSubscriptions(userId: string): StoredPushSubscription[] {
    if (!Array.isArray(this.state.pushSubscriptions)) this.state.pushSubscriptions = [];
    return this.state.pushSubscriptions.filter((s) => s.userId === userId);
  }

  upsertPushSubscription(input: {
    userId: string;
    endpoint: string;
    keys: { p256dh: string; auth: string };
    userAgent?: string;
    deviceLabel?: string;
  }): StoredPushSubscription {
    if (!Array.isArray(this.state.pushSubscriptions)) this.state.pushSubscriptions = [];
    const now = new Date().toISOString();
    const existing = this.state.pushSubscriptions.find((s) => s.endpoint === input.endpoint);
    if (existing) {
      existing.userId = input.userId;
      existing.keys = input.keys;
      existing.userAgent = input.userAgent || existing.userAgent;
      existing.deviceLabel = input.deviceLabel || existing.deviceLabel;
      existing.updatedAt = now;
      return existing;
    }
    const created: StoredPushSubscription = {
      id: `PUSH-${crypto.randomUUID().slice(0, 8)}`,
      userId: input.userId,
      endpoint: input.endpoint,
      keys: input.keys,
      userAgent: input.userAgent,
      deviceLabel: input.deviceLabel,
      createdAt: now,
      updatedAt: now,
    };
    this.state.pushSubscriptions.unshift(created);
    return created;
  }

  removePushSubscription(endpoint: string, userId?: string): boolean {
    if (!Array.isArray(this.state.pushSubscriptions)) return false;
    const before = this.state.pushSubscriptions.length;
    this.state.pushSubscriptions = this.state.pushSubscriptions.filter((s) => {
      if (s.endpoint !== endpoint) return true;
      if (userId && s.userId !== userId) return true;
      return false;
    });
    return this.state.pushSubscriptions.length !== before;
  }

  hashEmail(email: string): string {
    return crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
  }

  markEmailDeleted(email: string): void {
    const h = this.hashEmail(email);
    if (!this.state.deletedEmailHashes.includes(h)) {
      this.state.deletedEmailHashes.push(h);
    }
  }

  unmarkEmailDeleted(email: string): void {
    const h = this.hashEmail(email);
    this.state.deletedEmailHashes = this.state.deletedEmailHashes.filter((x) => x !== h);
  }

  isEmailDeleted(email: string): boolean {
    const h = this.hashEmail(email);
    return this.state.deletedEmailHashes.includes(h);
  }

  addAuditLog(entry: Omit<AuditLog, 'id' | 'timestamp'>): AuditLog {
    const log: AuditLog = {
      id: `AUD-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    this.state.auditLogs.unshift(log);
    if (this.state.auditLogs.length > 1000) {
      this.state.auditLogs.length = 1000;
    }
    this.save();
    return log;
  }

  saveUploadedPhoto(base64DataUrl: string, prefix = 'photo'): string {
    const match = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i.exec(base64DataUrl);
    if (!match) {
      throw new Error('Invalid image format. Only PNG, JPEG, or WebP supported.');
    }
    const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
    const buffer = Buffer.from(match[2], 'base64');
    const filename = `${prefix}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${ext}`;
    const targetPath = path.resolve(UPLOADS_DIR, filename);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
      throw new Error('Invalid upload path.');
    }
    fs.writeFileSync(targetPath, buffer);
    return `/api/uploads/${filename}`;
  }

  saveBufferUpload(buffer: Buffer, ext: string, prefix = 'file'): string {
    ensureDirs();
    const safeExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
    const filename = `${prefix}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${safeExt}`;
    const targetPath = path.resolve(UPLOADS_DIR, filename);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
      throw new Error('Invalid upload path.');
    }
    fs.writeFileSync(targetPath, buffer);
    return `/api/uploads/${filename}`;
  }

  overwriteUploadedBuffer(fileUrl: string, buffer: Buffer): void {
    if (!fileUrl.startsWith('/api/uploads/')) throw new Error('Invalid file path.');
    const filename = path.basename(fileUrl);
    const targetPath = path.resolve(UPLOADS_DIR, filename);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
      throw new Error('Invalid file path.');
    }
    fs.writeFileSync(targetPath, buffer);
  }

  readUploadedBuffer(fileUrl: string): Buffer {
    if (!fileUrl.startsWith('/api/uploads/')) throw new Error('Invalid file path.');
    const filename = path.basename(fileUrl);
    const targetPath = path.resolve(UPLOADS_DIR, filename);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(targetPath)) {
      throw new Error('File not found on disk.');
    }
    return fs.readFileSync(targetPath);
  }

  deleteUploadedFile(fileUrl?: string): void {
    if (!fileUrl || !fileUrl.startsWith('/api/uploads/')) return;
    const filename = path.basename(fileUrl);
    const targetPath = path.resolve(UPLOADS_DIR, filename);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) return;
    if (fs.existsSync(targetPath)) {
      try {
        fs.unlinkSync(targetPath);
      } catch {
        // Ignore cleanup errors if already removed
      }
    }
  }

  permanentlyDeleteWork(workId: string): { deleted: boolean; work?: WorkRecord } {
    const idx = this.state.works.findIndex((w) => w.id === workId);
    if (idx === -1) return { deleted: false };
    const [removed] = this.state.works.splice(idx, 1);
    this.deleteUploadedFile(removed.photoOriginalUrl);
    this.deleteUploadedFile(removed.photoBwUrl);
    this.deleteUploadedFile(removed.slipPhotoUrl);
    if (Array.isArray(removed.detailPhotos)) {
      for (const photo of removed.detailPhotos) {
        this.deleteUploadedFile(photo.url);
      }
    }
    this.save();
    return { deleted: true, work: removed };
  }

  nextCompletedId(): string {
    const num = this.state.nextCompletedSeq++;
    return `CMP-${num}`;
  }

  getSlipStorageStats(): SlipStorageStats {
    ensureDirs();
    let totalSlipBytes = 0;
    let fileCount = 0;
    try {
      const entries = fs.readdirSync(UPLOADS_DIR);
      for (const name of entries) {
        if (name.startsWith('slip_') || name.startsWith('cmp_slip_')) {
          const fullPath = path.resolve(UPLOADS_DIR, name);
          if (fullPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(fullPath)) {
            totalSlipBytes += fs.statSync(fullPath).size;
            fileCount += 1;
          }
        }
      }
    } catch {
      // Ignore directory stat errors safely
    }

    const activeSlipsCount = this.state.works.filter((w) => Boolean(w.slipPhotoUrl)).length;
    const archivedSlipsCount = this.state.completedArchive.filter((c) => Boolean(c.slipPhotoUrl)).length;
    const matchedDeletedCount =
      this.state.works.filter((w) => Boolean(w.slipPhotoDeletedAfterMatch)).length +
      this.state.completedArchive.filter((c) => Boolean(c.slipPhotoDeletedAfterMatch)).length;

    const quotaBytes = 1024 * 1024 * 1024 * 1024; // 1024 GB (1 TB) storage quota
    const avgSlipBytes = fileCount > 0 ? Math.max(1024, Math.round(totalSlipBytes / fileCount)) : 65 * 1024;
    const remainingBytes = Math.max(0, quotaBytes - totalSlipBytes);
    const estimatedRemainingSlips = Math.floor(remainingBytes / avgSlipBytes);

    return {
      activeSlipsCount,
      archivedSlipsCount,
      matchedDeletedCount,
      totalSlipBytes,
      quotaBytes,
      targetMinSlips: 1000,
      avgSlipBytes,
      estimatedRemainingSlips,
    };
  }

  getDetailedStorageReport(): SystemStorageReport {
    ensureDirs();
    const quotaBytes = 1024 * 1024 * 1024 * 1024; // 1024 GB (1 TB) portal storage quota

    const categoryDefs: Array<{
      key: StorageCategoryKey;
      label: string;
      description: string;
    }> = [
      {
        key: 'slips',
        label: 'EID / SID Acknowledgement Slips',
        description: 'Rounded cropped slip images saved during Evening Slip Hub & OCR',
      },
      {
        key: 'work_photos',
        label: 'Work & Verification Photos',
        description: 'Person verification photos, B&W scans, and work detail attachments',
      },
      {
        key: 'completed_archive',
        label: 'Completed Archive Photos',
        description: 'Compressed archive proof images from completed works',
      },
      {
        key: 'file_manager',
        label: 'In-Built File Manager',
        description: 'PDFs, documents, spreadsheets, and copies uploaded in File Manager',
      },
      {
        key: 'notices_tutorials',
        label: 'Notices & Tutorials Media',
        description: 'Admin notice attachments and tutorial videos/assets',
      },
      {
        key: 'database',
        label: 'Portal Database & Records',
        description: 'All works, agents, logs, wallet ledger, EID/SID numbers, and settings JSON',
      },
    ];

    const categoryTotals = new Map<StorageCategoryKey, { bytes: number; fileCount: number }>();
    for (const def of categoryDefs) {
      categoryTotals.set(def.key, { bytes: 0, fileCount: 0 });
    }

    // Build known file attribution map from DB records so month matches business timestamps
    const knownFileMeta = new Map<string, { category: StorageCategoryKey; timestampIso?: string }>();
    const registerUrl = (
      url: string | undefined,
      category: StorageCategoryKey,
      timestampIso?: string
    ) => {
      if (!url || !url.startsWith('/api/uploads/')) return;
      const base = path.basename(url);
      if (base) {
        knownFileMeta.set(base, { category, timestampIso });
      }
    };

    for (const w of this.state.works) {
      registerUrl(w.slipPhotoUrl, 'slips', w.slipUploadedAt || w.updatedAt || w.createdAt);
      registerUrl(w.photoOriginalUrl, 'work_photos', w.updatedAt || w.createdAt);
      registerUrl(w.photoBwUrl, 'work_photos', w.updatedAt || w.createdAt);
      for (const dp of w.detailPhotos || []) {
        registerUrl(dp.url, 'work_photos', dp.uploadedAt || w.createdAt);
      }
    }
    for (const c of this.state.completedArchive) {
      registerUrl(c.slipPhotoUrl, 'slips', c.slipMatchedAt || c.completedAt);
      for (const cp of c.compressedPhotos || []) {
        registerUrl(cp.url, 'completed_archive', c.completedAt);
      }
    }
    for (const f of this.state.files) {
      registerUrl(f.fileUrl, 'file_manager', f.updatedAt || f.createdAt);
    }
    for (const n of this.state.notices) {
      registerUrl(n.attachmentUrl, 'notices_tutorials', n.createdAt);
    }
    for (const t of this.state.tutorials) {
      registerUrl(t.videoUrl, 'notices_tutorials', t.updatedAt);
      registerUrl(t.screenshotUrl, 'notices_tutorials', t.updatedAt);
    }

    const inferCategoryByFilename = (name: string): StorageCategoryKey => {
      if (name.startsWith('slip_') || name.startsWith('cmp_slip_')) return 'slips';
      if (
        name.startsWith('work_detail') ||
        name.startsWith('detail_') ||
        name.startsWith('orig_') ||
        name.startsWith('bw_')
      ) {
        return 'work_photos';
      }
      if (name.startsWith('cmp_')) return 'completed_archive';
      if (name.startsWith('fm_') || name.startsWith('fm_copy_')) return 'file_manager';
      if (name.startsWith('notice_') || name.startsWith('tutvid_')) return 'notices_tutorials';
      return 'work_photos';
    };

    const toIstMonthKey = (date: Date): { monthKey: string; monthLabel: string } => {
      const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
      const monthKey = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
      }).format(safeDate);
      const monthLabel = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        month: 'short',
        year: 'numeric',
      }).format(safeDate);
      return { monthKey, monthLabel };
    };

    const monthlyMap = new Map<string, MonthlyStorageBreakdown>();
    let usedBytes = 0;
    let totalFilesCount = 0;
    let oldestMs: number | null = null;
    let newestMs: number | null = null;

    const addFileStat = (
      category: StorageCategoryKey,
      sizeBytes: number,
      timestampDate: Date
    ) => {
      const cleanSize = Math.max(0, sizeBytes);
      usedBytes += cleanSize;
      totalFilesCount += 1;

      const catEntry = categoryTotals.get(category)!;
      catEntry.bytes += cleanSize;
      catEntry.fileCount += 1;

      const tsMs = Number.isNaN(timestampDate.getTime()) ? Date.now() : timestampDate.getTime();
      const tsIso = new Date(tsMs).toISOString();
      if (oldestMs === null || tsMs < oldestMs) oldestMs = tsMs;
      if (newestMs === null || tsMs > newestMs) newestMs = tsMs;

      const { monthKey, monthLabel } = toIstMonthKey(new Date(tsMs));
      let m = monthlyMap.get(monthKey);
      if (!m) {
        m = {
          monthKey,
          monthLabel,
          bytes: 0,
          fileCount: 0,
          slipsBytes: 0,
          slipsCount: 0,
          workPhotosBytes: 0,
          archiveBytes: 0,
          filesBytes: 0,
          otherBytes: 0,
          oldestAt: tsIso,
          newestAt: tsIso,
        };
        monthlyMap.set(monthKey, m);
      }

      m.bytes += cleanSize;
      m.fileCount += 1;
      if (category === 'slips') {
        m.slipsBytes += cleanSize;
        m.slipsCount += 1;
      } else if (category === 'work_photos') {
        m.workPhotosBytes += cleanSize;
      } else if (category === 'completed_archive') {
        m.archiveBytes += cleanSize;
      } else if (category === 'file_manager') {
        m.filesBytes += cleanSize;
      } else {
        m.otherBytes += cleanSize;
      }

      if (!m.oldestAt || tsIso < m.oldestAt) m.oldestAt = tsIso;
      if (!m.newestAt || tsIso > m.newestAt) m.newestAt = tsIso;
    };

    try {
      const entries = fs.readdirSync(UPLOADS_DIR);
      for (const name of entries) {
        const fullPath = path.resolve(UPLOADS_DIR, name);
        if (!fullPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(fullPath)) continue;
        const stat = fs.statSync(fullPath);
        if (!stat.isFile()) continue;
        const meta = knownFileMeta.get(name);
        const category = meta?.category || inferCategoryByFilename(name);
        const parsedTime = meta?.timestampIso ? new Date(meta.timestampIso) : stat.mtime;
        const effectiveDate = Number.isNaN(parsedTime.getTime()) ? stat.mtime : parsedTime;
        addFileStat(category, stat.size, effectiveDate);
      }
    } catch {
      // Ignore directory read failure safely
    }

    // Include database JSON & session secret storage
    try {
      if (fs.existsSync(DB_FILE)) {
        const dbStat = fs.statSync(DB_FILE);
        addFileStat('database', dbStat.size, dbStat.mtime);
      }
      if (fs.existsSync(SECRET_FILE)) {
        const secStat = fs.statSync(SECRET_FILE);
        addFileStat('database', secStat.size, secStat.mtime);
      }
    } catch {
      // Ignore DB stat errors safely
    }

    const remainingBytes = Math.max(0, quotaBytes - usedBytes);
    const usedPercent =
      quotaBytes > 0 ? Math.min(100, Math.round((usedBytes / quotaBytes) * 10000) / 100) : 0;

    const categories: StorageCategoryBreakdown[] = categoryDefs.map((def) => {
      const t = categoryTotals.get(def.key) || { bytes: 0, fileCount: 0 };
      const percentOfUsed =
        usedBytes > 0 ? Math.round((t.bytes / usedBytes) * 1000) / 10 : 0;
      return {
        key: def.key,
        label: def.label,
        description: def.description,
        bytes: t.bytes,
        fileCount: t.fileCount,
        percentOfUsed,
      };
    });

    const monthlyBreakdown = Array.from(monthlyMap.values()).sort((a, b) =>
      b.monthKey.localeCompare(a.monthKey)
    );

    const now = new Date();
    const istDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    const istTime = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(now);

    const slipStats = this.getSlipStorageStats();

    return {
      quotaBytes,
      usedBytes,
      remainingBytes,
      usedPercent,
      totalFilesCount,
      categories,
      monthlyBreakdown,
      slipStats,
      scannedAtIso: now.toISOString(),
      istDate,
      istTime,
      serverUptimeSeconds: Math.max(0, Math.round(process.uptime())),
      oldestItemAt: oldestMs !== null ? new Date(oldestMs).toISOString() : undefined,
      newestItemAt: newestMs !== null ? new Date(newestMs).toISOString() : undefined,
      recordsSummary: {
        activeWorks: this.state.works.length,
        completedArchive: this.state.completedArchive.length,
        managedFiles: this.state.files.length,
        notices: this.state.notices.length,
        tutorials: this.state.tutorials.length,
        activeSlips: slipStats.activeSlipsCount + slipStats.archivedSlipsCount,
        matchedDeletedSlips: slipStats.matchedDeletedCount,
      },
    };
  }

  archiveAndCompleteWork(params: {
    work: WorkRecord;
    completedById: string;
    completedByName: string;
    verificationNote?: string;
    compressedPhotos?: Array<{ dataUrl: string; caption?: string }>;
    deleteSlipAfterMatch?: boolean;
  }): { entry: CompletedArchiveEntry; deleted: boolean } {
    const {
      work,
      completedById,
      completedByName,
      verificationNote,
      compressedPhotos,
      deleteSlipAfterMatch,
    } = params;
    const savedCompressed: CompletedArchivePhoto[] = [];
    const inputs = Array.isArray(compressedPhotos) ? compressedPhotos.slice(0, 6) : [];

    for (let i = 0; i < inputs.length; i++) {
      const item = inputs[i];
      if (!item?.dataUrl || typeof item.dataUrl !== 'string') continue;
      // Enforce lightweight compressed payload (<= 550 KB encoded)
      if (item.dataUrl.length > 750_000) continue;
      try {
        const savedUrl = this.saveUploadedPhoto(item.dataUrl, `cmp_${work.id}_${i + 1}`);
        const filename = path.basename(savedUrl);
        const fullPath = path.resolve(UPLOADS_DIR, filename);
        const sizeBytes = fs.existsSync(fullPath) ? fs.statSync(fullPath).size : 0;
        savedCompressed.push({
          id: `CPH-${work.id}-${i + 1}-${crypto.randomUUID().slice(0, 4)}`,
          url: savedUrl,
          caption: item.caption ? String(item.caption).trim().slice(0, 140) : undefined,
          sizeBytes,
        });
      } catch {
        // Ignore malformed photo draft safely
      }
    }

    let archivedSlipPhotoUrl: string | undefined;
    if (!deleteSlipAfterMatch && work.slipPhotoUrl && work.slipPhotoUrl.startsWith('/api/uploads/')) {
      try {
        const slipBuf = this.readUploadedBuffer(work.slipPhotoUrl);
        const ext = path.extname(work.slipPhotoUrl).toLowerCase() === '.png' ? 'png' : 'jpg';
        const dataUrl = `data:image/${ext === 'png' ? 'png' : 'jpeg'};base64,${slipBuf.toString('base64')}`;
        archivedSlipPhotoUrl = this.saveUploadedPhoto(dataUrl, `cmp_slip_${work.id}`);
      } catch {
        // Ignore if slip file missing on disk
      }
    }

    const entry: CompletedArchiveEntry = {
      id: this.nextCompletedId(),
      workId: work.id,
      personName: work.personName,
      personId: work.personId,
      assignedAgentId: work.assignedAgentId,
      assignedAgentName: work.assignedAgentName,
      workDate: work.workDate,
      workDetails: work.workDetails,
      verificationNote: verificationNote?.trim() || work.verificationNote || undefined,
      completedAt: new Date().toISOString(),
      completedById,
      completedByName,
      eidNumber: work.eidNumber,
      sidNumber: work.sidNumber,
      slipDate: work.slipDate,
      slipTime: work.slipTime,
      slipPhotoUrl: archivedSlipPhotoUrl,
      slipMatchedVerified: Boolean(deleteSlipAfterMatch || work.slipMatchedVerified),
      slipMatchedAt: deleteSlipAfterMatch
        ? new Date().toISOString()
        : work.slipMatchedAt,
      slipMatchedByName: deleteSlipAfterMatch ? completedByName : work.slipMatchedByName,
      slipPhotoDeletedAfterMatch: Boolean(deleteSlipAfterMatch || work.slipPhotoDeletedAfterMatch),
      compressedPhotos: savedCompressed,
    };

    this.state.completedArchive.unshift(entry);
    // Remove ONLY the active work item & its full-size raw photos; NEVER delete any user/agent account
    const { deleted } = this.permanentlyDeleteWork(work.id);
    this.save();
    return { entry, deleted };
  }

  deleteCompletedArchiveEntry(entryId: string): boolean {
    const idx = this.state.completedArchive.findIndex((c) => c.id === entryId);
    if (idx === -1) return false;
    const [removed] = this.state.completedArchive.splice(idx, 1);
    this.deleteUploadedFile(removed.slipPhotoUrl);
    for (const p of removed.compressedPhotos || []) {
      this.deleteUploadedFile(p.url);
    }
    this.save();
    return true;
  }

  nextAgentId(): string {
    const usedNumbers = new Set<number>();
    for (const u of this.state.users) {
      const m = /^AGT0*(\d+)$/i.exec(u.id);
      if (m) {
        usedNumbers.add(Number(m[1]));
      }
    }
    let candidate = 1;
    while (usedNumbers.has(candidate)) {
      candidate++;
    }
    this.state.nextAgentSeq = Math.max(this.state.nextAgentSeq || 1, candidate + 1);
    return `AGT${String(candidate).padStart(5, '0')}`;
  }

  nextAdminId(): string {
    const usedIds = new Set(this.state.users.map((u) => u.id));
    let candidate = 2;
    while (usedIds.has(`ADM${String(candidate).padStart(5, '0')}`)) {
      candidate += 1;
    }
    return `ADM${String(candidate).padStart(5, '0')}`;
  }

  bulkWipeKeepPrimaryAdmin(actorId: string): { removedUsers: number; removedWorks: number; removedFiles: number } {
    const primaryAdmin =
      this.state.users.find((u) => u.id === 'ADM00001') ||
      this.state.users.find((u) => u.id === actorId && u.role === 'admin') ||
      this.state.users.find((u) => u.role === 'admin');

    const removedUsers = this.state.users.filter((u) => u.id !== primaryAdmin?.id).length;
    const removedWorks = this.state.works.length + this.state.completedArchive.length;
    const removedFiles = this.state.files.length;

    // Remove uploaded files safely from UPLOADS_DIR
    try {
      if (fs.existsSync(UPLOADS_DIR)) {
        for (const f of fs.readdirSync(UPLOADS_DIR)) {
          const full = path.resolve(UPLOADS_DIR, f);
          if (full.startsWith(UPLOADS_DIR + path.sep)) {
            fs.unlinkSync(full);
          }
        }
      }
    } catch {
      // ignore disk cleanup error
    }

    this.state.users = primaryAdmin ? [primaryAdmin] : [];
    this.state.registrationRequests = [];
    this.state.works = [];
    this.state.completedArchive = [];
    this.state.notices = [];
    this.state.alarms = [];
    this.state.callRecords = [];
    this.state.appeals = [];
    this.state.callSupportRequests = [];
    this.state.notifications = [];
    this.state.emailLogs = [];
    this.state.files = [];
    this.state.wallets = primaryAdmin ? this.state.wallets.filter((w) => w.userId === primaryAdmin.id) : [];
    this.state.walletTransactions = [];
    this.state.walletRechargeRequests = [];
    this.state.deletedEmailHashes = [];
    this.state.securityAlerts = [];
    this.state.recoveryAttempts = [];
    this.state.ipLoginRecords = primaryAdmin
      ? this.state.ipLoginRecords.filter((r) => r.userId === primaryAdmin.id).slice(0, 20)
      : [];
    this.state.nextAgentSeq = 1;
    this.state.nextWorkSeq = 1001;
    this.state.nextCompletedSeq = 1;
    this.state.nextWalletTxnSeq = 1001;
    this.state.nextRechargeSeq = 101;
    this.save();

    return { removedUsers, removedWorks, removedFiles };
  }

  nextWorkId(): string {
    const num = this.state.nextWorkSeq++;
    return `WRK-${num}`;
  }

  addNotification(item: Omit<NotificationItem, 'id' | 'createdAt' | 'read'>): NotificationItem {
    const notif: NotificationItem = {
      id: `NTF-${crypto.randomUUID().slice(0, 8)}`,
      read: false,
      createdAt: new Date().toISOString(),
      ...item,
      outcome: inferNotificationOutcome(item),
    };
    this.state.notifications.unshift(notif);
    if (this.state.notifications.length > 500) {
      this.state.notifications.length = 500;
    }
    this.save();
    return notif;
  }

  addEmailLog(entry: Omit<EmailDispatchLog, 'id' | 'createdAt'>): EmailDispatchLog {
    const email: EmailDispatchLog = {
      id: `EML-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: new Date().toISOString(),
      ...entry,
    };
    this.state.emailLogs.unshift(email);
    if (this.state.emailLogs.length > 200) {
      this.state.emailLogs.length = 200;
    }
    this.save();
    return email;
  }

  getOrCreateWallet(user: { id: string; name: string; role: UserRole }): WalletAccount {
    let wallet = this.state.wallets.find((w) => w.userId === user.id);
    if (!wallet) {
      wallet = {
        userId: user.id,
        userName: user.name,
        role: user.role,
        balance: 0,
        totalCredited: 0,
        totalDebited: 0,
        updatedAt: new Date().toISOString(),
      };
      this.state.wallets.push(wallet);
    } else if (wallet.userName !== user.name || wallet.role !== user.role) {
      wallet.userName = user.name;
      wallet.role = user.role;
    }
    return wallet;
  }

  recordWalletTransaction(params: {
    user: { id: string; name: string; role: UserRole };
    type: WalletTransactionType;
    amount: number;
    description: string;
    reference?: string;
    performedById: string;
    performedByName: string;
  }): { wallet: WalletAccount; transaction: WalletTransaction } {
    const cleanAmount = Math.round(Number(params.amount) * 100) / 100;
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      throw new Error('Transaction amount must be greater than zero.');
    }
    const wallet = this.getOrCreateWallet(params.user);
    const balanceBefore = Math.round(wallet.balance * 100) / 100;
    if (params.type === 'debit' && balanceBefore < cleanAmount) {
      throw new Error(
        `Insufficient wallet balance for ${wallet.userName} (${wallet.userId}). Available: ₹${balanceBefore.toFixed(2)}`
      );
    }
    const balanceAfter =
      params.type === 'credit'
        ? Math.round((balanceBefore + cleanAmount) * 100) / 100
        : Math.round((balanceBefore - cleanAmount) * 100) / 100;

    wallet.balance = balanceAfter;
    if (params.type === 'credit') {
      wallet.totalCredited = Math.round((wallet.totalCredited + cleanAmount) * 100) / 100;
    } else {
      wallet.totalDebited = Math.round((wallet.totalDebited + cleanAmount) * 100) / 100;
    }
    wallet.updatedAt = new Date().toISOString();

    const txn: WalletTransaction = {
      id: `TXN-${this.state.nextWalletTxnSeq++}`,
      userId: wallet.userId,
      userName: wallet.userName,
      type: params.type,
      amount: cleanAmount,
      balanceBefore,
      balanceAfter,
      description: params.description.trim(),
      reference: params.reference?.trim() || undefined,
      performedById: params.performedById,
      performedByName: params.performedByName,
      createdAt: new Date().toISOString(),
    };

    this.state.walletTransactions.unshift(txn);
    if (this.state.walletTransactions.length > 2000) {
      this.state.walletTransactions.length = 2000;
    }
    return { wallet, transaction: txn };
  }

  nextRechargeId(): string {
    return `RCH-${this.state.nextRechargeSeq++}`;
  }

  getUserDeletePreview(userId: string): UserDeletePreview | null {
    const target = this.state.users.find((u) => u.id === userId);
    if (!target) return null;
    const emailLower = target.email.toLowerCase();
    return {
      userId: target.id,
      name: target.name,
      email: target.email,
      role: target.role,
      status: target.status,
      items: [
        {
          key: 'registrationRequests',
          label: 'Registration Requests',
          count: this.state.registrationRequests.filter(
            (r) => r.assignedUserId === userId || r.email.toLowerCase() === emailLower
          ).length,
          description: 'Signup request records tied to this user or email.',
          defaultSelected: true,
        },
        {
          key: 'appeals',
          label: 'Suspension Appeals',
          count: this.state.appeals.filter((a) => a.agentId === userId).length,
          description: 'Submitted suspension appeals and review history.',
          defaultSelected: true,
        },
        {
          key: 'callSupportRequests',
          label: 'Call Support Requests',
          count: this.state.callSupportRequests.filter((s) => s.agentId === userId).length,
          description: 'Pending or past callback support requests.',
          defaultSelected: true,
        },
        {
          key: 'alarms',
          label: 'Alarms & Reminders',
          count: this.state.alarms.filter((a) => a.userId === userId).length,
          description: 'Custom IST clock alarms created by this user.',
          defaultSelected: true,
        },
        {
          key: 'notifications',
          label: 'Notifications',
          count: this.state.notifications.filter((n) => n.userId === userId).length,
          description: 'In-portal notification history for this account.',
          defaultSelected: true,
        },
        {
          key: 'tutorialProgress',
          label: 'Tutorial Progress',
          count: this.state.tutorialProgress.filter((p) => p.userId === userId).length,
          description: 'Completed tutorials and quiz records.',
          defaultSelected: true,
        },
        {
          key: 'deviceConfigs',
          label: 'Device Bindings',
          count: this.state.deviceConfigs.filter((d) => d.assignedUserId === userId).length,
          description: 'Registered Windows / Android / iPhone device locks.',
          defaultSelected: true,
        },
        {
          key: 'wallets',
          label: 'Wallet & Transactions',
          count:
            this.state.wallets.filter((w) => w.userId === userId).length +
            this.state.walletTransactions.filter((t) => t.userId === userId).length +
            this.state.walletRechargeRequests.filter((r) => r.userId === userId).length,
          description: 'Wallet balance, ledger entries, and recharge requests.',
          defaultSelected: false,
        },
        {
          key: 'files',
          label: 'Uploaded File Manager Files',
          count: this.state.files.filter((f) => f.ownerId === userId).length,
          description: 'Documents uploaded by this user (unchecked keeps them for Admin).',
          defaultSelected: false,
        },
        {
          key: 'works',
          label: 'Assigned Work Records',
          count: this.state.works.filter((w) => w.assignedAgentId === userId).length,
          description: 'Unchecked reassigns works safely to Admin; checked deletes them.',
          defaultSelected: false,
          reassigned: true,
        },
      ],
    };
  }

  getStorageCategoryItems(filterCategory?: StorageCategoryKey): StorageItemSummary[] {
    ensureDirs();
    const labelMap = new Map<string, { category: StorageCategoryKey; label: string; updatedAt?: string }>();
    const reg = (url: string | undefined, category: StorageCategoryKey, label: string, updatedAt?: string) => {
      if (!url || !url.startsWith('/api/uploads/')) return;
      const base = path.basename(url);
      if (base) labelMap.set(base, { category, label, updatedAt });
    };

    for (const w of this.state.works) {
      reg(w.slipPhotoUrl, 'slips', `Slip: ${w.personName} (${w.id})`, w.slipUploadedAt || w.updatedAt);
      reg(w.photoOriginalUrl, 'work_photos', `Photo: ${w.personName} (${w.id})`, w.updatedAt);
      reg(w.photoBwUrl, 'work_photos', `B&W Photo: ${w.personName} (${w.id})`, w.updatedAt);
      for (const dp of w.detailPhotos || []) {
        reg(dp.url, 'work_photos', `Detail Photo: ${w.personName} (${w.id})`, dp.uploadedAt || w.updatedAt);
      }
    }
    for (const c of this.state.completedArchive) {
      reg(c.slipPhotoUrl, 'slips', `Archived Slip: ${c.personName} (${c.id})`, c.slipMatchedAt || c.completedAt);
      for (const cp of c.compressedPhotos || []) {
        reg(cp.url, 'completed_archive', `Archive Photo: ${c.personName} (${c.id})`, c.completedAt);
      }
    }
    for (const f of this.state.files) {
      reg(f.fileUrl, 'file_manager', `File: ${f.name} (${f.ownerId})`, f.updatedAt || f.createdAt);
    }
    for (const n of this.state.notices) {
      reg(n.attachmentUrl, 'notices_tutorials', `Notice: ${n.title}`, n.createdAt);
    }
    for (const t of this.state.tutorials) {
      reg(t.videoUrl, 'notices_tutorials', `Tutorial Video: ${t.title}`, t.updatedAt);
      reg(t.screenshotUrl, 'notices_tutorials', `Tutorial Image: ${t.title}`, t.updatedAt);
    }

    const inferCategory = (name: string): StorageCategoryKey => {
      if (name.startsWith('slip_') || name.startsWith('cmp_slip_')) return 'slips';
      if (name.startsWith('work_detail') || name.startsWith('detail_') || name.startsWith('orig_') || name.startsWith('bw_')) {
        return 'work_photos';
      }
      if (name.startsWith('cmp_')) return 'completed_archive';
      if (name.startsWith('fm_') || name.startsWith('fm_copy_')) return 'file_manager';
      if (name.startsWith('notice_') || name.startsWith('tutvid_')) return 'notices_tutorials';
      return 'work_photos';
    };

    const items: StorageItemSummary[] = [];
    try {
      const entries = fs.readdirSync(UPLOADS_DIR);
      for (const name of entries) {
        const fullPath = path.resolve(UPLOADS_DIR, name);
        if (!fullPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(fullPath)) continue;
        const stat = fs.statSync(fullPath);
        if (!stat.isFile()) continue;
        const meta = labelMap.get(name);
        const category = meta?.category || inferCategory(name);
        if (filterCategory && category !== filterCategory) continue;
        items.push({
          fileName: name,
          category,
          sizeBytes: stat.size,
          updatedAt: meta?.updatedAt || stat.mtime.toISOString(),
          label: meta?.label || name,
          clearable: true,
        });
      }
    } catch {
      // safe fallback
    }

    if (!filterCategory || filterCategory === 'database') {
      try {
        if (fs.existsSync(DB_FILE)) {
          const stat = fs.statSync(DB_FILE);
          items.push({
            fileName: 'database.json',
            category: 'database',
            sizeBytes: stat.size,
            updatedAt: stat.mtime.toISOString(),
            label: 'Core Portal Database (Protected — cannot be deleted)',
            clearable: false,
          });
        }
      } catch {
        // ignore
      }
    }

    return items.sort((a, b) => b.sizeBytes - a.sizeBytes);
  }

  cleanupStorage(options: {
    mode: 'clear_all' | 'selected_categories' | 'selected_files';
    categories?: StorageCategoryKey[];
    fileNames?: string[];
  }): StorageCleanupResult {
    ensureDirs();
    const clearableCategories: StorageCategoryKey[] = [
      'slips',
      'work_photos',
      'completed_archive',
      'file_manager',
      'notices_tutorials',
    ];

    const allItems = this.getStorageCategoryItems();
    const targetFiles = new Set<string>();
    const clearedCats = new Set<StorageCategoryKey>();

    if (options.mode === 'clear_all') {
      for (const cat of clearableCategories) clearedCats.add(cat);
      for (const item of allItems) {
        if (item.clearable && clearedCats.has(item.category)) {
          targetFiles.add(item.fileName);
        }
      }
    } else if (options.mode === 'selected_categories') {
      const requested = Array.isArray(options.categories) ? options.categories : [];
      for (const c of requested) {
        if (clearableCategories.includes(c)) clearedCats.add(c);
      }
      for (const item of allItems) {
        if (item.clearable && clearedCats.has(item.category)) {
          targetFiles.add(item.fileName);
        }
      }
    } else if (options.mode === 'selected_files') {
      const requested = new Set(
        (Array.isArray(options.fileNames) ? options.fileNames : [])
          .map((n) => path.basename(String(n)))
          .filter((n) => n && n !== 'database.json' && n !== '.session_secret')
      );
      for (const item of allItems) {
        if (item.clearable && requested.has(item.fileName)) {
          targetFiles.add(item.fileName);
          clearedCats.add(item.category);
        }
      }
    }

    let deletedFiles = 0;
    let freedBytes = 0;

    for (const fileName of targetFiles) {
      const fullPath = path.resolve(UPLOADS_DIR, path.basename(fileName));
      if (!fullPath.startsWith(UPLOADS_DIR + path.sep)) continue;
      if (!fs.existsSync(fullPath)) continue;
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isFile()) {
          fs.unlinkSync(fullPath);
          deletedFiles += 1;
          freedBytes += stat.size;
        }
      } catch {
        // ignore single file unlink errors
      }
    }

    const urlRemoved = (url?: string): boolean => {
      if (!url || !url.startsWith('/api/uploads/')) return false;
      return targetFiles.has(path.basename(url));
    };

    // Keep DB references consistent for any deleted uploaded files
    for (const w of this.state.works) {
      if (urlRemoved(w.slipPhotoUrl)) {
        w.slipPhotoUrl = undefined;
        w.slipPhotoDeletedAfterMatch = true;
      }
      if (urlRemoved(w.photoOriginalUrl)) w.photoOriginalUrl = undefined;
      if (urlRemoved(w.photoBwUrl)) w.photoBwUrl = undefined;
      if (Array.isArray(w.detailPhotos)) {
        w.detailPhotos = w.detailPhotos.filter((dp) => !urlRemoved(dp.url));
      }
    }

    for (const c of this.state.completedArchive) {
      if (urlRemoved(c.slipPhotoUrl)) c.slipPhotoUrl = undefined;
      if (Array.isArray(c.compressedPhotos)) {
        c.compressedPhotos = c.compressedPhotos.filter((cp) => !urlRemoved(cp.url));
      }
    }

    if (targetFiles.size > 0) {
      this.state.files = this.state.files.filter((f) => !urlRemoved(f.fileUrl));
      for (const n of this.state.notices) {
        if (urlRemoved(n.attachmentUrl)) n.attachmentUrl = undefined;
      }
      for (const t of this.state.tutorials) {
        if (urlRemoved(t.videoUrl)) t.videoUrl = undefined;
        if (urlRemoved(t.screenshotUrl)) t.screenshotUrl = '';
      }
    }

    // If notices_tutorials or file_manager or completed_archive were cleared completely by category, also clear empty metadata rows cleanly
    if (options.mode === 'clear_all' || clearedCats.has('completed_archive')) {
      if (options.mode === 'clear_all' || (options.mode === 'selected_categories' && clearedCats.has('completed_archive'))) {
        this.state.completedArchive = [];
      }
    }
    if (options.mode === 'clear_all' || (options.mode === 'selected_categories' && clearedCats.has('file_manager'))) {
      this.state.files = [];
    }

    this.save();
    return {
      ok: true,
      deletedFiles,
      freedBytes,
      clearedCategories: Array.from(clearedCats),
      storageReport: this.getDetailedStorageReport(),
    };
  }

  createDefaultLanguage(): SupportedLanguage {
    return 'English';
  }
}

export const db = new Store();
