export type UserRole = 'admin' | 'agent';

export type AccountStatus = 'active' | 'suspended' | 'deleted';

export const ALL_SUPPORTED_LANGUAGES = [
  'English',
  'Hindi',
  'Hinglish',
  'Bengali',
  'Assamese',
  'Nepali',
  'Urdu',
  'Tamil',
  'Telugu',
  'Marathi',
  'Gujarati',
  'Kannada',
  'Malayalam',
  'Odia',
  'Punjabi',
  'Sanskrit',
  'Maithili',
  'Santali',
  'Kashmiri',
  'Konkani',
  'Sindhi',
  'Dogri',
  'Manipuri',
  'Bodo',
  'Bhojpuri',
  'Rajasthani',
  'Haryanvi',
  'Chhattisgarhi',
  'Sinhala',
  'Dzongkha',
  'Tibetan',
  'Pashto',
  'Dari',
  'Spanish',
  'French',
  'German',
  'Italian',
  'Portuguese',
  'Russian',
  'Chinese (Simplified)',
  'Chinese (Traditional)',
  'Japanese',
  'Korean',
  'Arabic',
  'Persian',
  'Turkish',
  'Vietnamese',
  'Thai',
  'Indonesian',
  'Malay',
  'Filipino',
  'Javanese',
  'Sundanese',
  'Burmese',
  'Khmer',
  'Lao',
  'Mongolian',
  'Kazakh',
  'Uzbek',
  'Turkmen',
  'Kyrgyz',
  'Tajik',
  'Azerbaijani',
  'Armenian',
  'Georgian',
  'Ukrainian',
  'Polish',
  'Dutch',
  'Swedish',
  'Norwegian',
  'Danish',
  'Finnish',
  'Icelandic',
  'Greek',
  'Czech',
  'Slovak',
  'Hungarian',
  'Romanian',
  'Bulgarian',
  'Serbian',
  'Croatian',
  'Bosnian',
  'Slovenian',
  'Albanian',
  'Macedonian',
  'Lithuanian',
  'Latvian',
  'Estonian',
  'Belarusian',
  'Irish',
  'Scottish Gaelic',
  'Welsh',
  'Catalan',
  'Basque',
  'Galician',
  'Maltese',
  'Luxembourgish',
  'Hebrew',
  'Kurdish',
  'Swahili',
  'Amharic',
  'Tigrinya',
  'Oromo',
  'Somali',
  'Hausa',
  'Yoruba',
  'Igbo',
  'Zulu',
  'Xhosa',
  'Afrikaans',
  'Shona',
  'Kinyarwanda',
  'Chichewa',
  'Malagasy',
  'Sesotho',
  'Tswana',
  'Luganda',
  'Haitian Creole',
  'Esperanto',
  'Latin',
  'Maori',
  'Samoan',
  'Hawaiian',
  'Yiddish',
  'Cebuano',
] as const;

export type SupportedLanguage = (typeof ALL_SUPPORTED_LANGUAGES)[number];

export interface PasskeySummary {
  id: string;
  label: string;
  kind: 'webauthn' | 'portal_key';
  createdAt: string;
  lastUsedAt?: string;
}

export interface PublicUser {
  id: string;
  role: UserRole;
  name: string;
  email: string;
  mobile: string;
  language: SupportedLanguage;
  emailVerified: boolean;
  mobileVerified?: boolean;
  status: AccountStatus;
  suspensionReason?: string;
  canEditWorkStatus: boolean;
  firstLoginDone: boolean;
  seenPortalVersion?: string;
  seenPortalVersions?: string[];
  passwordChangedAt?: string;
  setupPasswordReplaced?: boolean;
  createdAt: string;
  deletedAt?: string;
  deletedBy?: string;
  preferences?: UserPreferences;
  passkeys?: PasskeySummary[];
}

export interface RegistrationRequest {
  id: string;
  name: string;
  email: string;
  mobile: string;
  language: SupportedLanguage;
  status: 'pending' | 'approved' | 'rejected';
  requestedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  assignedUserId?: string;
}

export type DevicePlatform = 'Windows' | 'iPhone' | 'Android' | 'Other';

export interface IpLoginRecord {
  id: string;
  userId: string;
  accountType: UserRole | 'unknown';
  emailAttempted: string;
  ipAddress: string;
  loginDate: string;
  loginTime: string;
  timestamp: string;
  deviceType: DevicePlatform;
  os: string;
  browser: string;
  success: boolean;
  failureReason?: string;
  location: string;
  sessionStatus: 'Active' | 'Ended' | 'Blocked' | 'Suspicious';
  suspicious: boolean;
  sessionId?: string;
}

export interface BlockedIp {
  id: string;
  ipAddress: string;
  reason: string;
  blockedBy: string;
  blockedAt: string;
  targetAccountContext: string;
  deviceContext: string;
  deviceType: DevicePlatform | 'All';
}

export interface DeviceConfigRecord {
  id: string;
  platform: DevicePlatform;
  configured: boolean;
  ipAddress: string;
  deviceLabel: string;
  assignedUserId: string;
  status: 'active' | 'blocked';
  updatedAt: string;
  updatedBy: string;
}

export interface SecurityAlert {
  id: string;
  severity: 'WARNING' | 'CRITICAL';
  title: string;
  message: string;
  ipAddress: string;
  targetAccount: string;
  device: string;
  status: string;
  actionRequired: string;
  source: 'login' | 'recovery' | 'manual';
  acknowledged: boolean;
  createdAt: string;
}

export interface RecoveryAttempt {
  id: string;
  email: string;
  mobile: string;
  ipAddress: string;
  matched: boolean;
  userId?: string;
  accountType?: UserRole;
  deviceInfo: string;
  used: boolean;
  createdAt: string;
}

export type WorkStatus =
  | 'Today'
  | 'Tomorrow'
  | 'Upcoming'
  | 'Pending'
  | 'Processing'
  | 'Verification Pending'
  | 'Rejected'
  | 'Re-submitted'
  | 'Completed';

export interface WorkDateHistoryEntry {
  date: string;
  changedAt: string;
  changedBy: string;
}

export interface WorkDetailPhoto {
  id: string;
  url: string;
  caption?: string;
  uploadedById: string;
  uploadedByName: string;
  uploadedAt: string;
}

export interface WorkVerificationHistoryEntry {
  note: string;
  decision: 'Rejected' | 'Processing' | 'Processed' | 'Note Saved' | 'Pending';
  byId: string;
  byName: string;
  at: string;
}

export type WorkServiceCategory = 'New' | 'Update' | 'Other';

export type WorkUpdateSubType = 'Biometric Update' | 'Name Update' | 'Date of Birth Update';

export interface WorkRecord {
  id: string;
  personName: string;
  personId: string;
  serviceCategory?: WorkServiceCategory;
  updateSubType?: WorkUpdateSubType;
  customServiceType?: string;
  newName?: string;
  newDob?: string;
  fatherName?: string;
  motherName?: string;
  address?: string;
  assignedAgentId: string;
  assignedAgentName: string;
  submittedById?: string;
  submittedByName?: string;
  submittedByRole?: UserRole;
  workDetails: string;
  assignedDate: string;
  workDate: string;
  expectedArrivalTime: string;
  status: WorkStatus;
  previousRecordId?: string;
  previousRejectedSummary?: string;
  rejectionReason?: string;
  verificationNote?: string;
  verificationUpdatedAt?: string;
  verificationHistory?: WorkVerificationHistoryEntry[];
  dateHistory: WorkDateHistoryEntry[];
  dailyConfirmations: number;
  lastConfirmedDate: string;
  unresolved: boolean;
  detailPhotos?: WorkDetailPhoto[];
  adminSelectedForWork?: boolean;
  adminSelectedAt?: string;
  adminSelectedByName?: string;
  eidNumber?: string;
  sidNumber?: string;
  slipDate?: string;
  slipTime?: string;
  slipPhotoUrl?: string;
  slipUploadedAt?: string;
  slipUploadedById?: string;
  slipUploadedByName?: string;
  slipMatchedVerified?: boolean;
  slipMatchedAt?: string;
  slipMatchedByName?: string;
  slipPhotoDeletedAfterMatch?: boolean;
  photoOriginalUrl?: string;
  photoBwUrl?: string;
  photoMatchResult?: 'Matched' | 'Not Matched' | 'Pending Review';
  photoMatchConfidence?: number;
  photoMatchNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CompletedArchivePhoto {
  id: string;
  url: string;
  caption?: string;
  sizeBytes: number;
}

export interface CompletedArchiveEntry {
  id: string;
  workId: string;
  personName: string;
  personId: string;
  assignedAgentId: string;
  assignedAgentName: string;
  workDate: string;
  workDetails: string;
  verificationNote?: string;
  completedAt: string;
  completedById: string;
  completedByName: string;
  eidNumber?: string;
  sidNumber?: string;
  slipDate?: string;
  slipTime?: string;
  slipPhotoUrl?: string;
  slipMatchedVerified?: boolean;
  slipMatchedAt?: string;
  slipMatchedByName?: string;
  slipPhotoDeletedAfterMatch?: boolean;
  compressedPhotos: CompletedArchivePhoto[];
}

export interface SlipStorageStats {
  activeSlipsCount: number;
  archivedSlipsCount: number;
  matchedDeletedCount: number;
  totalSlipBytes: number;
  quotaBytes: number;
  targetMinSlips: number;
  avgSlipBytes: number;
  estimatedRemainingSlips: number;
}

export type StorageCategoryKey =
  | 'slips'
  | 'work_photos'
  | 'completed_archive'
  | 'file_manager'
  | 'notices_tutorials'
  | 'database';

export interface StorageCategoryBreakdown {
  key: StorageCategoryKey;
  label: string;
  description: string;
  bytes: number;
  fileCount: number;
  percentOfUsed: number;
}

export interface MonthlyStorageBreakdown {
  monthKey: string;
  monthLabel: string;
  bytes: number;
  fileCount: number;
  slipsBytes: number;
  slipsCount: number;
  workPhotosBytes: number;
  archiveBytes: number;
  filesBytes: number;
  otherBytes: number;
  oldestAt?: string;
  newestAt?: string;
}

export interface SystemStorageReport {
  quotaBytes: number;
  usedBytes: number;
  remainingBytes: number;
  usedPercent: number;
  totalFilesCount: number;
  categories: StorageCategoryBreakdown[];
  monthlyBreakdown: MonthlyStorageBreakdown[];
  slipStats: SlipStorageStats;
  scannedAtIso: string;
  istDate: string;
  istTime: string;
  serverUptimeSeconds: number;
  oldestItemAt?: string;
  newestItemAt?: string;
  recordsSummary: {
    activeWorks: number;
    completedArchive: number;
    managedFiles: number;
    notices: number;
    tutorials: number;
    activeSlips: number;
    matchedDeletedSlips: number;
  };
}

export interface SlipWindowStatus {
  istTime: string;
  istDate: string;
  istHour: number;
  isAfter5Pm: boolean;
  manualOverrideOpen: boolean;
  isOpen: boolean;
  opensAtLabel: string;
}

export interface DetectedSlipCandidate {
  tempId: string;
  sourceImageIndex: number;
  detectedName: string;
  eidNumber: string;
  sidNumber: string;
  slipDate: string;
  slipTime: string;
  cropBox: {
    ymin: number;
    xmin: number;
    ymax: number;
    xmax: number;
  };
  rawSnippet: string;
  matchedWorkId: string;
  matchConfidence: number;
  matchReason: string;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorRole: UserRole | 'system';
  action: string;
  targetId: string;
  details: string;
  ipAddress: string;
  timestamp: string;
}

export interface Notice {
  id: string;
  title: string;
  content: string;
  priority: 'normal' | 'important' | 'urgent';
  targetType: 'all' | 'selected';
  targetAgentIds: string[];
  startDate: string;
  expiryDate: string;
  attachmentUrl?: string;
  attachmentName?: string;
  readBy: string[];
  createdBy: string;
  createdAt: string;
}

export interface AlarmReminder {
  id: string;
  userId: string;
  title: string;
  time: string;
  frequency: 'once' | 'daily' | 'weekly' | 'monthly';
  active: boolean;
  missed: boolean;
  lastTriggeredDate?: string;
  createdAt: string;
}

export interface CallRecord {
  id: string;
  callerId: string;
  callerName: string;
  receiverId: string;
  receiverName: string;
  callType: 'voice' | 'video';
  date: string;
  time: string;
  durationSeconds: number;
  status: 'ringing' | 'accepted' | 'rejected' | 'missed' | 'completed';
  startedAt: string;
}

export interface SuspensionAppeal {
  id: string;
  agentId: string;
  agentName: string;
  mobile: string;
  email: string;
  appealDetails: string;
  status: 'pending' | 'restored' | 'kept_suspended' | 'rejected';
  adminDecisionNote?: string;
  createdAt: string;
  reviewedAt?: string;
}

export interface CallSupportRequest {
  id: string;
  agentId: string;
  agentName: string;
  mobile: string;
  requestType: 'instant' | 'normal';
  status: 'Requested' | 'Calling' | 'Connected' | 'Completed';
  createdAt: string;
  updatedAt: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: 'info' | 'security' | 'work' | 'call' | 'appeal' | 'notice' | 'maintenance';
  outcome?: 'success' | 'failed';
  targetPage?: string;
  read: boolean;
  dismissedBy?: string[];
  createdAt: string;
}

export interface EmailDispatchLog {
  id: string;
  toEmail: string;
  subject: string;
  body: string;
  actionUrl: string;
  token: string;
  verificationCode?: string;
  type: 'verification' | 'recovery' | 'suspension_decision' | 'gmail_sent' | 'custom_email';
  sentVia?: 'gmail' | 'portal' | 'mailto';
  createdAt: string;
}

export type AppearanceMode = 'light' | 'dark' | 'auto';
export type ExperienceMode = 'lite' | 'standard' | 'animation' | 'heavy';
export type AutoLockTimer = 'never' | 'immediately' | '30s' | '1m' | '5m' | '15m' | 'on_close';

export interface NotificationCategoryToggles {
  all: boolean;
  newWorkAssigned: boolean;
  workStatusChanged: boolean;
  pendingReminder: boolean;
  dailyReminder: boolean;
  adminNotice: boolean;
  voiceCall: boolean;
  videoCall: boolean;
  missedCall: boolean;
  securityAlert: boolean;
  loginAlert: boolean;
  emailNotification: boolean;
  alarmNotification: boolean;
}

export interface UserPreferences {
  appearance: {
    mode: AppearanceMode;
    accentColor: 'slate' | 'blue' | 'indigo' | 'emerald' | 'amber';
    backgroundImageUrl: string;
    fontStyle: 'sans' | 'serif' | 'mono';
    fontSize: 'sm' | 'md' | 'lg';
    buttonShape: 'rounded' | 'soft' | 'sharp';
    layoutDensity: 'comfortable' | 'compact';
    animationsEnabled: boolean;
  };
  experience: {
    mode: ExperienceMode;
    alwaysUseSelected: boolean;
    autoMode: boolean;
    reduceAnimation: boolean;
  };
  notifications: {
    platformStyle: 'web' | 'mobile' | 'auto';
    mobilePreset: 'android' | 'iphone';
    transition: 'slide' | 'fade';
    position: 'top-right' | 'top-left';
    messageLength: 'short' | 'long';
    autoHide: boolean;
    stackNotifications: boolean;
    soundEnabled: boolean;
    vibrationEnabled: boolean;
    lockScreenPreview: boolean;
    quietHoursEnabled: boolean;
    quietHoursStart: string;
    quietHoursEnd: string;
    toggles: NotificationCategoryToggles;
  };
  appLock: {
    enabled: boolean;
    fingerprintEnabled: boolean;
    faceUnlockEnabled: boolean;
    biometricCredentialId?: string;
    pinConfigured: boolean;
    reauthOnBackground: boolean;
    autoLockTimer: AutoLockTimer;
  };
  privacyAndAccess: {
    highContrast: boolean;
    largeControls: boolean;
    confirmBeforeDelete: boolean;
    defaultFileView: 'grid' | 'list';
    tutorialNotifications: boolean;
    showUpdatePopups?: boolean;
  };
  quickNormalMode?: {
    enabled: boolean;
    lastActiveNav: string;
    lastAutoSavedAt: string;
    quickNoteDraft: string;
  };
}

export type ManagedFileCategory =
  | 'pdf'
  | 'word'
  | 'excel'
  | 'powerpoint'
  | 'image'
  | 'text'
  | 'archive';

export interface FileAnnotationItem {
  id: string;
  page: number;
  type: 'highlight' | 'comment' | 'drawing' | 'signature';
  text?: string;
  color?: string;
  authorId: string;
  createdAt: string;
}

export interface FileHistoryEntry {
  action: string;
  by: string;
  at: string;
}

export interface ManagedFileRecord {
  id: string;
  name: string;
  extension: string;
  category: ManagedFileCategory;
  mimeType: string;
  sizeBytes: number;
  fileUrl: string;
  ownerId: string;
  ownerName: string;
  favoriteBy: string[];
  passwordProtected?: boolean;
  annotations: FileAnnotationItem[];
  history: FileHistoryEntry[];
  lastOpenedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type MaintenanceType = 'immediate' | 'scheduled' | 'timer' | 'manual';
export type MaintenanceScope = 'full' | 'file_opener' | 'selected';

export interface MaintenanceState {
  active: boolean;
  scheduledPending: boolean;
  paused: boolean;
  type: MaintenanceType;
  scope: MaintenanceScope;
  selectedSections: string[];
  startDate: string;
  startTime: string;
  startTimeMs: number | null;
  durationMinutes: number | null;
  endTimeMs: number | null;
  pausedRemainingMs: number | null;
  expectedEndIst: string;
  reason: string;
  customMessage: string;
  startedBy: string;
  updatedAt: string;
}

export interface MaintenanceHistoryRecord {
  id: string;
  type: MaintenanceType;
  scope: MaintenanceScope;
  reason: string;
  customMessage: string;
  startedAt: string;
  endedAt: string;
  startedBy: string;
  stoppedBy: string;
  durationMinutes: number;
}

export interface TutorialPracticeStep {
  instruction: string;
  targetButtonLabel: string;
  hint: string;
}

export interface TutorialVersionRecord {
  version: string;
  notes: string;
  updatedAt: string;
  updatedBy: string;
}

export interface TutorialItem {
  id: string;
  category: string;
  buttonTarget: string;
  title: string;
  level: 'Beginner' | 'Intermediate' | 'Advanced';
  durationSeconds: number;
  important: boolean;
  required: boolean;
  published: boolean;
  isNew: boolean;
  videoUrl?: string;
  screenshotUrl: string;
  steps: string[];
  notes: string;
  commonErrors: Array<{ error: string; solution: string }>;
  relatedIds: string[];
  practiceDemoName: string;
  practiceSteps: TutorialPracticeStep[];
  translations: Partial<
    Record<
      SupportedLanguage,
      {
        title: string;
        steps: string[];
        notes: string;
      }
    >
  >;
  version: string;
  versionHistory: TutorialVersionRecord[];
  createdBy: string;
  updatedAt: string;
}

export interface UserTutorialProgress {
  userId: string;
  tutorialId: string;
  status: 'not_started' | 'in_progress' | 'completed';
  bookmarked: boolean;
  watchLater: boolean;
  lastWatchedAt?: string;
  completedAt?: string;
}

export interface PinOfficeRecord {
  name: string;
  description?: string;
  branchType: string;
  deliveryStatus: string;
  circle?: string;
  division?: string;
  region?: string;
  villageOrLocality: string;
  policeStation: string;
  block: string;
  district: string;
  state: string;
  country: string;
  pincode: string;
}

export interface PinLookupResponse {
  status: 'Success' | 'Error';
  message: string;
  source: 'api.postalpincode.in' | 'verified_directory';
  offices: PinOfficeRecord[];
}

export interface PoliceStationRecord {
  id: string;
  name: string;
  category: string;
  jurisdiction: string;
  address: string;
  district: string;
  state: string;
  helpline: string;
  coordinates: string;
  source: string;
}

export interface PoliceStationApiResponse {
  status: 'success';
  api_version: 'v1';
  pincode: string;
  district: string;
  state: string;
  filter_category: string;
  total_ps: number;
  post_offices_included: false;
  police_stations: PoliceStationRecord[];
}

export interface RandomAddressByPinResponse {
  status: 'success';
  api_version: 'v1';
  pincode: string;
  district: string;
  state: string;
  country: string;
  address: {
    full_address: string;
    house_or_plot: string;
    street_or_landmark: string;
    locality: string;
    post_office: string;
    police_station: string;
    district: string;
    state: string;
    country: string;
    pincode: string;
    coordinates?: string;
  };
  source: string;
  mapsUrl: string;
}

export type WalletTransactionType = 'credit' | 'debit';

export interface WalletAccount {
  userId: string;
  userName: string;
  role: UserRole;
  balance: number;
  totalCredited: number;
  totalDebited: number;
  updatedAt: string;
}

export interface WalletTransaction {
  id: string;
  userId: string;
  userName: string;
  type: WalletTransactionType;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  description: string;
  reference?: string;
  performedById: string;
  performedByName: string;
  createdAt: string;
}

export interface WalletRechargeRequest {
  id: string;
  userId: string;
  userName: string;
  amount: number;
  note: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  reviewedById?: string;
  reviewedByName?: string;
  createdAt: string;
  reviewedAt?: string;
}

export interface DigiPinBounds {
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

export interface DigiPinEncodeResult {
  digipin: string;
  displayFormat: string;
  latitude: string;
  longitude: string;
  cellCenter: {
    latitude: string;
    longitude: string;
  };
  bounds: DigiPinBounds;
  mapsUrl: string;
}

export interface DigiPinDecodeResult {
  digipin: string;
  displayFormat: string;
  latitude: string;
  longitude: string;
  bounds: DigiPinBounds;
  mapsUrl: string;
}

export function resolveRejectionReason(raw?: string): {
  text: string;
  isTechnicalReason: boolean;
} {
  const cleaned = (raw || '').trim();
  if (!cleaned) {
    return { text: '', isTechnicalReason: false };
  }
  const upper = cleaned.toUpperCase();
  if (
    upper === 'TR' ||
    upper === 'T.R.' ||
    upper === 'T.R' ||
    cleaned === 'टीआर' ||
    cleaned === 'टी.आर.'
  ) {
    return { text: 'Technical Reason', isTechnicalReason: true };
  }
  const trWithSuffix = cleaned.match(/^(?:t\.?r\.?|टी\.?आर\.?)\s*(?:[:\-–—]|\s)\s*(.+)$/i);
  if (trWithSuffix && trWithSuffix[1]?.trim()) {
    return {
      text: `Technical Reason: ${trWithSuffix[1].trim()}`,
      isTechnicalReason: true,
    };
  }
  return {
    text: cleaned,
    isTechnicalReason: upper.includes('TECHNICAL REASON'),
  };
}

export function resolveCompletedReason(raw?: string): string {
  const cleaned = (raw || '').trim();
  if (!cleaned || cleaned === 'Processed & Completed' || cleaned === 'Batch Processed') {
    return 'Completed';
  }
  return cleaned;
}

export type AppBuildPlatform = 'android' | 'windows' | 'apple';

export type AppBuildJobStatus =
  | 'validated'
  | 'awaiting_github'
  | 'queued'
  | 'in_progress'
  | 'completed'
  | 'failed';

export interface AppBuildJob {
  id: string;
  platform: AppBuildPlatform;
  fileName: string;
  sizeBytes: number;
  uploadedById: string;
  uploadedByName: string;
  uploadedByRole: UserRole;
  status: AppBuildJobStatus;
  workflowFile: string | null;
  detectedFiles: string[];
  validationChecks: Array<{ label: string; ok: boolean; detail: string }>;
  progressPercent: number;
  statusMessage: string;
  githubRepo?: string;
  githubRunId?: number;
  githubRunUrl?: string;
  githubArtifactUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface GitHubBuildPublicStatus {
  configured: boolean;
  repo: string | null;
  branch: string;
  hasToken: boolean;
  source: 'admin_settings' | 'env' | 'none';
}

export interface UserDeletePreviewItem {
  key: string;
  label: string;
  count: number;
  description: string;
  defaultSelected: boolean;
  reassigned?: boolean;
}

export interface UserDeletePreview {
  userId: string;
  name: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  items: UserDeletePreviewItem[];
}

export interface StorageItemSummary {
  fileName: string;
  category: StorageCategoryKey;
  sizeBytes: number;
  updatedAt: string;
  label: string;
  clearable: boolean;
}

export interface StorageCleanupResult {
  ok: boolean;
  deletedFiles: number;
  freedBytes: number;
  clearedCategories: StorageCategoryKey[];
  storageReport: SystemStorageReport;
}

export interface CalendarHoliday {
  id: string;
  date: string; // YYYY-MM-DD
  name: string;
  type: 'national' | 'festival' | 'custom';
  description?: string;
  isBuiltIn?: boolean;
  createdBy?: string;
  createdAt?: string;
}

export interface PortalUpdateInfo {
  version: string;
  title: string;
  updateMessage: string;
  highlights: string[];
  updatedAt: string;
  updatedBy?: string;
}


