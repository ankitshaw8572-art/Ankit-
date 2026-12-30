import crypto from 'crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { Readable } from 'node:stream';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import JSZip from 'jszip';
import { createServer as createViteServer } from 'vite';
import {
  buildAndroidKitZip,
  buildAppleKitZip,
  buildWindowsKitZip,
  findLocalBinaryPath,
  getAllNativeBinaryStatuses,
  getBinarySpec,
  isValidBinaryKey,
} from './server/nativeKits.ts';
import { BUILT_IN_HOLIDAYS } from './server/holidays.ts';
import {
  getVapidPublicKey,
  isValidPushSubscription,
  sendCallCancelPush,
  sendPushToUser,
} from './server/pushService.ts';
import {
  ALL_SUPPORTED_LANGUAGES,
  resolveCompletedReason,
  resolveRejectionReason,
} from './shared/types.ts';
import type {
  AlarmReminder,
  AppBuildJob,
  AppBuildPlatform,
  BlockedIp,
  CalendarHoliday,
  DetectedSlipCandidate,
  DevicePlatform,
  GitHubBuildPublicStatus,
  MaintenanceScope,
  MaintenanceType,
  ManagedFileCategory,
  ManagedFileRecord,
  Notice,
  PortalUpdateInfo,
  SlipWindowStatus,
  StorageCategoryKey,
  SupportedLanguage,
  TutorialItem,
  UserPreferences,
  UserRole,
  WalletRechargeRequest,
  WalletTransactionType,
  WorkRecord,
  WorkServiceCategory,
  WorkStatus,
  WorkUpdateSubType,
} from './shared/types.ts';
import {
  UPLOADS_DIR,
  createChallengeToken,
  createDefaultMaintenanceState,
  createDefaultPreferences,
  createSessionToken,
  db,
  hashPassword,
  inferNotificationOutcome,
  verifyChallengeToken,
  verifyPassword,
  verifySessionToken,
  type StoredUser,
} from './server/db.ts';
import { buildWorkReportWorkbook } from './server/excel.ts';
import {
  analyzeDocumentWithAi,
  analyzePhotoMatch,
  askTutorialAssistant,
  circleToSearch,
  extractTextOcr,
  generateTimedVideoPlanAndAudio,
  parseAcknowledgementSlipsWithAi,
  translateText,
  translateUiBatch,
} from './server/gemini.ts';
import {
  createRecoverySecurityAlert,
  detectSuspiciousLoginAndAlert,
  extractClientIp,
  getISTDateAndTime,
  isIpBlocked,
  parseUserAgent,
  recordIpLoginAttempt,
} from './server/ipSecurity.ts';
import {
  INDIA_STATES_DISTRICTS,
  generateRandomValidAddressByPincode,
  getRandomRealPin,
  searchByPinDetailed,
  searchByPostOfficeName,
  searchByStateAndDistrict,
} from './server/pincode.ts';
import {
  DIGIPIN_BOUNDS,
  getDigiPin,
  getLatLngFromDigiPin,
} from './server/digipin.ts';
import { lookupPoliceStationsByPincode } from './server/policeStation.ts';
import {
  broadcastAll,
  pushNotificationRealtime,
  pushSecurityAlertRealtime,
  sendToUser,
  setupWebSocketServer,
} from './server/ws.ts';

dotenv.config();

interface AuthedRequest extends Request {
  user?: StoredUser;
  sessionId?: string;
  sessionScope?: 'full' | 'suspended_only';
  sessionToken?: string;
}

function parseCookieValue(cookieHeader: string | undefined, name: string): string {
  if (!cookieHeader) return '';
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return '';
}

function setSessionCookie(req: Request, res: Response, token: string) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.cookie('dharmendra_session', token, {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
    maxAge: 24 * 60 * 60 * 1000,
    path: '/',
  });
}

function clearSessionCookie(req: Request, res: Response) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.clearCookie('dharmendra_session', {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
    path: '/',
  });
}

function normalizeMobile(raw: string): string {
  return raw.replace(/\D/g, '').slice(-10);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isSafeCookieMutation(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return true;
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') return true;
  const origin = req.headers.origin;
  const expectedHost = (req.headers['x-forwarded-host'] as string) || req.get('host') || '';
  if (origin && expectedHost) {
    try {
      return new URL(origin).host === expectedHost;
    } catch {
      return false;
    }
  }
  return false;
}

function getAppBaseUrl(req: Request): string {
  if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
    return process.env.APP_URL.replace(/\/$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

function buildAgentVerificationInviteEmail(params: {
  name: string;
  agentId: string;
  email: string;
  code: string;
  portalUrl: string;
  verifyUrl?: string;
}) {
  const subject = `Dharmendra Working Portal - Account Created (${params.agentId}) & Email Verification Code`;
  const lines = [
    `Hello ${params.name},`,
    ``,
    `Your Agent account (${params.agentId}) has been created on Dharmendra Working Portal.`,
    `Your registered mobile number is already verified by the Administrator.`,
    ``,
    `Login Email: ${params.email}`,
    `Email Verification Code: ${params.code}`,
    `Portal Link: ${params.portalUrl}`,
  ];
  if (params.verifyUrl) {
    lines.push(`Direct Verification Link: ${params.verifyUrl}`);
  }
  lines.push(
    ``,
    `How to activate & sign in automatically:`,
    `1. Open the portal link above and sign in with your Email and Password.`,
    `2. Enter Email Verification Code: ${params.code}`,
    `3. Once matched, your email will be verified and your account will log in automatically.`
  );
  const body = lines.join('\n');
  return {
    agentId: params.agentId,
    name: params.name,
    email: params.email,
    code: params.code,
    portalUrl: params.portalUrl,
    subject,
    body,
  };
}

function requireAuth(allowSuspended = false) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const token = bearer || parseCookieValue(req.headers.cookie, 'dharmendra_session');
    if (!token) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!bearer && !isSafeCookieMutation(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const payload = verifySessionToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Invalid or expired session.' });
      return;
    }
    const user = db.data.users.find((u) => u.id === payload.userId);
    if (!user || user.status === 'deleted') {
      clearSessionCookie(req, res);
      res.status(401).json({ error: 'Your account is no longer available.' });
      return;
    }
    if (payload.scope === 'suspended_only' && !allowSuspended) {
      res.status(403).json({ error: 'Account suspended. Only appeal and call support available.' });
      return;
    }
    req.user = user;
    req.sessionId = payload.sessionId;
    req.sessionScope = payload.scope;
    req.sessionToken = token;
    next();
  };
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator permission required.' });
    return;
  }
  next();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '60mb' }));

  // Serve uploaded photos strictly inside UPLOADS_DIR (authenticated or direct image fetch with token query)
  app.get('/api/uploads/:filename', (req, res) => {
    const filename = path.basename(req.params.filename);
    const targetPath = path.resolve(UPLOADS_DIR, filename);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'File not found or permanently deleted.' });
      return;
    }
    res.sendFile(targetPath);
  });

  // ------------------------------------------------------------------
  // 1. AUTHENTICATION, BOOTSTRAP, EMAIL VERIFICATION & RECOVERY
  // ------------------------------------------------------------------
  app.get('/api/auth/status', (req, res) => {
    const clientIp = extractClientIp(req);
    const deviceInfo = parseUserAgent(req.headers['user-agent']);
    const blockStatus = isIpBlocked(clientIp);
    res.json({
      needsAdminBootstrap: db.needsAdminBootstrap(),
      detectedIp: clientIp,
      deviceInfo,
      ipBlocked: blockStatus.blocked,
      blockReason: blockStatus.reason || null,
    });
  });

  app.post('/api/auth/bootstrap-admin', (req, res) => {
    if (!db.needsAdminBootstrap()) {
      res.status(403).json({ error: 'Primary Admin ADM00001 has already been initialized.' });
      return;
    }
    const { name, email, mobile, password } = req.body as {
      name?: string;
      email?: string;
      mobile?: string;
      password?: string;
    };
    if (!name?.trim() || !email?.trim() || !mobile?.trim() || !password || password.length < 6) {
      res.status(400).json({ error: 'All fields and a password of at least 6 characters are required.' });
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    const cleanMobile = normalizeMobile(mobile);
    if (cleanMobile.length < 10) {
      res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
      return;
    }

    const adminUser: StoredUser = {
      id: 'ADM00001',
      role: 'admin',
      name: name.trim(),
      email: cleanEmail,
      mobile: cleanMobile,
      passwordHash: hashPassword(password),
      setupPasswordReplaced: false,
      language: 'English',
      emailVerified: true,
      status: 'active',
      canEditWorkStatus: true,
      firstLoginDone: false,
      createdAt: new Date().toISOString(),
      suspensionHistory: [],
    };
    db.data.users.unshift(adminUser);
    db.save();

    const sessionId = crypto.randomUUID();
    const clientIp = extractClientIp(req);
    recordIpLoginAttempt({
      userId: adminUser.id,
      accountType: 'admin',
      emailAttempted: cleanEmail,
      ipAddress: clientIp,
      ua: req.headers['user-agent'],
      success: true,
      sessionStatus: 'Active',
      suspicious: false,
      sessionId,
    });
    db.addAuditLog({
      actorId: adminUser.id,
      actorRole: 'admin',
      action: 'ADMIN_BOOTSTRAP',
      targetId: adminUser.id,
      details: 'Primary Admin ADM00001 initialized.',
      ipAddress: clientIp,
    });

    const token = createSessionToken({ userId: adminUser.id, role: 'admin', sessionId });
    setSessionCookie(req, res, token);
    res.json({ status: 'authenticated', token, user: db.sanitizeUser(adminUser) });
  });

  app.post('/api/auth/login', (req, res) => {
    const clientIp = extractClientIp(req);
    const ua = req.headers['user-agent'];
    const { deviceType } = parseUserAgent(ua);
    const { email, password } = req.body as { email?: string; password?: string };

    const blockCheck = isIpBlocked(clientIp);
    if (blockCheck.blocked) {
      recordIpLoginAttempt({
        userId: 'BLOCKED',
        accountType: 'unknown',
        emailAttempted: email || '',
        ipAddress: clientIp,
        ua,
        success: false,
        failureReason: `IP Blocked: ${blockCheck.reason || 'Admin Block'}`,
        sessionStatus: 'Blocked',
        suspicious: true,
      });
      res.status(403).json({
        error: `ACCESS BLOCKED – Your IP address (${clientIp}) is blocked by the Administrator.`,
      });
      return;
    }

    if (!email?.trim() || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const user = db.data.users.find((u) => u.email.toLowerCase() === cleanEmail);

    if ((user && user.status === 'deleted') || (!user && db.isEmailDeleted(cleanEmail))) {
      recordIpLoginAttempt({
        userId: user ? user.id : 'DELETED',
        accountType: user ? user.role : 'agent',
        emailAttempted: cleanEmail,
        ipAddress: clientIp,
        ua,
        success: false,
        failureReason: 'Account deleted (no longer available)',
        sessionStatus: 'Blocked',
        suspicious: false,
      });
      res.status(403).json({
        error: 'Your account is no longer available.',
      });
      return;
    }

    if (!user || !verifyPassword(password, user.passwordHash)) {
      recordIpLoginAttempt({
        userId: user ? user.id : 'UNKNOWN',
        accountType: user ? user.role : 'unknown',
        emailAttempted: cleanEmail,
        ipAddress: clientIp,
        ua,
        success: false,
        failureReason: 'Invalid email or password',
        sessionStatus: 'Suspicious',
        suspicious: true,
      });
      const alert = detectSuspiciousLoginAndAlert({
        ipAddress: clientIp,
        targetUserId: user ? user.id : cleanEmail,
        emailAttempted: cleanEmail,
        deviceType,
        success: false,
      });
      if (alert) pushSecurityAlertRealtime(alert);

      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (!user.emailVerified) {
      const codeMissingOrExpired =
        !user.verificationCode ||
        (user.verificationExpiresAt && Date.now() > new Date(user.verificationExpiresAt).getTime());
      if (codeMissingOrExpired) {
        user.verificationCode = String(crypto.randomInt(100000, 999999));
        user.verificationToken = user.verificationToken || crypto.randomBytes(24).toString('hex');
        user.verificationExpiresAt = new Date(Date.now() + 1000 * 60 * 60 * 48).toISOString();
        user.verificationFailedAttempts = 0;
        const portalUrl = getAppBaseUrl(req);
        const verifyUrl = `${portalUrl}/?verifyEmail=${user.verificationToken}`;
        const invite = buildAgentVerificationInviteEmail({
          name: user.name,
          agentId: user.id,
          email: user.email,
          code: user.verificationCode,
          portalUrl,
          verifyUrl,
        });
        db.addEmailLog({
          toEmail: user.email,
          subject: invite.subject,
          body: invite.body,
          actionUrl: verifyUrl,
          token: user.verificationToken,
          verificationCode: user.verificationCode,
          type: 'verification',
        });
        db.addNotification({
          userId: 'ADM00001',
          title: `Verification Code Issued (${user.id})`,
          message: `Verification code ${user.verificationCode} generated for ${user.name} (${user.email}).`,
          type: 'info',
          targetPage: 'admin_users',
        });
        db.save();
      }
      const emailChallengeToken = createChallengeToken(user.id, 'email_code_verify');
      res.json({
        status: 'email_verification_required',
        emailChallengeToken,
        userId: user.id,
        name: user.name,
        email: user.email,
        mobileVerified: Boolean(user.mobileVerified),
      });
      return;
    }

    // Check cross-account IP activity even on valid credentials
    const alert = detectSuspiciousLoginAndAlert({
      ipAddress: clientIp,
      targetUserId: user.id,
      emailAttempted: cleanEmail,
      deviceType,
      success: true,
    });
    if (alert) pushSecurityAlertRealtime(alert);

    if (user.status === 'suspended') {
      const sessionId = crypto.randomUUID();
      recordIpLoginAttempt({
        userId: user.id,
        accountType: user.role,
        emailAttempted: cleanEmail,
        ipAddress: clientIp,
        ua,
        success: true,
        failureReason: 'Account Suspended (Limited Appeal Session)',
        sessionStatus: 'Active',
        suspicious: Boolean(alert),
        sessionId,
      });
      const token = createSessionToken({
        userId: user.id,
        role: user.role,
        sessionId,
        scope: 'suspended_only',
      });
      setSessionCookie(req, res, token);
      res.json({
        status: 'suspended',
        token,
        user: db.sanitizeUser(user),
      });
      return;
    }

    // During Full Website Maintenance, Agent login is blocked while Admin keeps secure access
    if (
      user.role === 'agent' &&
      db.data.maintenance.active &&
      db.data.maintenance.scope === 'full'
    ) {
      res.status(503).json({
        error: `Website Under Maintenance: ${db.data.maintenance.customMessage || 'Please wait until scheduled restoration time.'}`,
      });
      return;
    }

    // Agents created by Admin already have mobileVerified=true; self-registered agents verify mobile on login
    if (user.role === 'agent' && !user.mobileVerified) {
      const challengeToken = createChallengeToken(user.id, 'mobile_crosscheck');
      res.json({
        status: 'mobile_crosscheck_required',
        challengeToken,
        userId: user.id,
        name: user.name,
      });
      return;
    }

    const sessionId = crypto.randomUUID();
    recordIpLoginAttempt({
      userId: user.id,
      accountType: user.role,
      emailAttempted: cleanEmail,
      ipAddress: clientIp,
      ua,
      success: true,
      sessionStatus: 'Active',
      suspicious: Boolean(alert),
      sessionId,
    });

    const token = createSessionToken({ userId: user.id, role: user.role, sessionId });
    setSessionCookie(req, res, token);
    res.json({
      status: 'authenticated',
      token,
      user: db.sanitizeUser(user),
    });
  });

  app.post('/api/auth/verify-mobile', (req, res) => {
    const clientIp = extractClientIp(req);
    const ua = req.headers['user-agent'];
    const { deviceType } = parseUserAgent(ua);
    const blockCheck = isIpBlocked(clientIp);
    if (blockCheck.blocked) {
      res.status(403).json({
        error: `ACCESS BLOCKED – Your IP address (${clientIp}) is blocked by the Administrator.`,
      });
      return;
    }

    const { challengeToken, mobile } = req.body as { challengeToken?: string; mobile?: string };
    const verified = challengeToken ? verifyChallengeToken(challengeToken) : null;
    if (!verified) {
      res.status(401).json({ error: 'Verification session expired. Please login again.' });
      return;
    }

    const user = db.data.users.find((u) => u.id === verified.userId);
    if (!user || user.status === 'deleted') {
      res.status(403).json({ error: 'Your account is no longer available.' });
      return;
    }
    if (
      user.role === 'agent' &&
      db.data.maintenance.active &&
      db.data.maintenance.scope === 'full'
    ) {
      res.status(503).json({
        error: 'Website Under Maintenance: Please wait until scheduled restoration time.',
      });
      return;
    }

    const inputMobile = normalizeMobile(mobile || '');
    if (!inputMobile || inputMobile !== normalizeMobile(user.mobile)) {
      recordIpLoginAttempt({
        userId: user.id,
        accountType: user.role,
        emailAttempted: user.email,
        ipAddress: clientIp,
        ua,
        success: false,
        failureReason: 'Mobile number cross-check mismatch',
        sessionStatus: 'Suspicious',
        suspicious: true,
      });
      const alert = detectSuspiciousLoginAndAlert({
        ipAddress: clientIp,
        targetUserId: user.id,
        emailAttempted: user.email,
        deviceType,
        success: false,
      });
      if (alert) pushSecurityAlertRealtime(alert);
      res.status(401).json({ error: 'Registered Mobile Number does not match our database.' });
      return;
    }

    const sessionId = crypto.randomUUID();
    recordIpLoginAttempt({
      userId: user.id,
      accountType: user.role,
      emailAttempted: user.email,
      ipAddress: clientIp,
      ua,
      success: true,
      sessionStatus: 'Active',
      suspicious: false,
      sessionId,
    });
    const token = createSessionToken({ userId: user.id, role: user.role, sessionId });
    setSessionCookie(req, res, token);
    res.json({
      status: 'authenticated',
      token,
      user: db.sanitizeUser(user),
    });
  });

  app.post('/api/auth/verify-email-code', (req, res) => {
    const clientIp = extractClientIp(req);
    const ua = req.headers['user-agent'];
    const { deviceType } = parseUserAgent(ua);
    const blockCheck = isIpBlocked(clientIp);
    if (blockCheck.blocked) {
      res.status(403).json({
        error: `ACCESS BLOCKED – Your IP address (${clientIp}) is blocked by the Administrator.`,
      });
      return;
    }

    const { emailChallengeToken, email, password, code } = req.body as {
      emailChallengeToken?: string;
      email?: string;
      password?: string;
      code?: string;
    };
    const cleanCode = (code || '').trim();
    if (!cleanCode) {
      res.status(400).json({ error: 'Verification code is required.' });
      return;
    }

    let user: StoredUser | undefined;
    if (emailChallengeToken) {
      const verifiedToken = verifyChallengeToken(emailChallengeToken, 'email_code_verify');
      if (!verifiedToken) {
        res.status(401).json({ error: 'Verification session expired. Please sign in again.' });
        return;
      }
      user = db.data.users.find((u) => u.id === verifiedToken.userId);
    } else if (email?.trim() && password) {
      const cleanEmail = email.trim().toLowerCase();
      const matched = db.data.users.find((u) => u.email.toLowerCase() === cleanEmail);
      if (!matched || matched.status === 'deleted') {
        res.status(403).json({ error: 'Your account is no longer available.' });
        return;
      }
      if (!verifyPassword(password, matched.passwordHash)) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
      user = matched;
    } else {
      res.status(400).json({ error: 'Sign in with email and password first, then enter your verification code.' });
      return;
    }

    if (!user || user.status === 'deleted') {
      res.status(403).json({ error: 'Your account is no longer available.' });
      return;
    }

    if (user.verificationExpiresAt && Date.now() > new Date(user.verificationExpiresAt).getTime()) {
      res.status(410).json({ error: 'Verification code has expired. Ask Admin to generate a new code.' });
      return;
    }

    const expectedCode = (user.verificationCode || '').trim();
    const expectedBuf = Buffer.from(expectedCode, 'utf8');
    const actualBuf = Buffer.from(cleanCode, 'utf8');
    const codeMatches =
      expectedCode.length > 0 &&
      expectedBuf.length === actualBuf.length &&
      crypto.timingSafeEqual(expectedBuf, actualBuf);

    if (!codeMatches) {
      user.verificationFailedAttempts = (user.verificationFailedAttempts || 0) + 1;
      recordIpLoginAttempt({
        userId: user.id,
        accountType: user.role,
        emailAttempted: user.email,
        ipAddress: clientIp,
        ua,
        success: false,
        failureReason: 'Email verification code mismatch',
        sessionStatus: 'Suspicious',
        suspicious: true,
      });
      if (user.verificationFailedAttempts >= 5) {
        // Rotate code after 5 failed guesses to block brute-force attempts
        user.verificationCode = String(crypto.randomInt(100000, 999999));
        user.verificationFailedAttempts = 0;
        const alert = detectSuspiciousLoginAndAlert({
          ipAddress: clientIp,
          targetUserId: user.id,
          emailAttempted: user.email,
          deviceType,
          success: false,
        });
        if (alert) pushSecurityAlertRealtime(alert);
        db.save();
        res.status(401).json({ error: 'Too many invalid attempts. Admin must provide the refreshed verification code.' });
        return;
      }
      db.save();
      res.status(401).json({ error: 'Verification code does not match. Check the code sent by your Admin.' });
      return;
    }

    user.emailVerified = true;
    user.verificationCode = undefined;
    user.verificationToken = undefined;
    user.verificationExpiresAt = undefined;
    user.verificationFailedAttempts = 0;
    user.firstLoginDone = true;

    db.addAuditLog({
      actorId: user.id,
      actorRole: user.role,
      action: 'EMAIL_VERIFIED_WITH_CODE',
      targetId: user.id,
      details: `${user.id} (${user.email}) verified email with code and logged in`,
      ipAddress: clientIp,
    });
    const adminNotif = db.addNotification({
      userId: 'ADM00001',
      title: 'Agent Email Verified & Activated',
      message: `${user.name} (${user.id}) verified their email code and logged in.`,
      type: 'info',
      outcome: 'success',
      targetPage: 'admin_users',
    });
    pushNotificationRealtime(adminNotif);

    if (user.status === 'suspended') {
      const sessionId = crypto.randomUUID();
      const token = createSessionToken({
        userId: user.id,
        role: user.role,
        sessionId,
        scope: 'suspended_only',
      });
      setSessionCookie(req, res, token);
      db.save();
      res.json({ status: 'suspended', token, user: db.sanitizeUser(user) });
      return;
    }

    if (user.role === 'agent' && !user.mobileVerified) {
      db.save();
      const challengeToken = createChallengeToken(user.id, 'mobile_crosscheck');
      res.json({
        status: 'mobile_crosscheck_required',
        challengeToken,
        userId: user.id,
        name: user.name,
      });
      return;
    }

    const sessionId = crypto.randomUUID();
    recordIpLoginAttempt({
      userId: user.id,
      accountType: user.role,
      emailAttempted: user.email,
      ipAddress: clientIp,
      ua,
      success: true,
      sessionStatus: 'Active',
      suspicious: false,
      sessionId,
    });
    const token = createSessionToken({ userId: user.id, role: user.role, sessionId });
    setSessionCookie(req, res, token);
    db.save();
    res.json({
      status: 'authenticated',
      token,
      user: db.sanitizeUser(user),
    });
  });

  app.post('/api/auth/logout', requireAuth(true), (req: AuthedRequest, res) => {
    const rec = db.data.ipLoginRecords.find((r) => r.sessionId === req.sessionId);
    if (rec) {
      rec.sessionStatus = 'Ended';
    }
    const pushEndpoint =
      typeof (req.body as { pushEndpoint?: unknown })?.pushEndpoint === 'string'
        ? (req.body as { pushEndpoint: string }).pushEndpoint.trim()
        : '';
    if (pushEndpoint) {
      db.removePushSubscription(pushEndpoint, req.user!.id);
    }
    db.save();
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth(true), (req: AuthedRequest, res) => {
    res.json({
      user: db.sanitizeUser(req.user!),
      scope: req.sessionScope,
      token: req.sessionToken,
    });
  });

  app.post('/api/auth/register-request', (req, res) => {
    if (db.needsAdminBootstrap()) {
      res.status(403).json({
        error: 'No Administrator account is set up yet. Registration is locked until the Admin adds their account.',
      });
      return;
    }

    const clientIp = extractClientIp(req);
    const blockCheck = isIpBlocked(clientIp);
    if (blockCheck.blocked) {
      res.status(403).json({ error: 'Registration blocked from your current IP address.' });
      return;
    }

    const { name, email, mobile, language, password } = req.body as {
      name?: string;
      email?: string;
      mobile?: string;
      language?: SupportedLanguage;
      password?: string;
    };
    if (!name?.trim() || !email?.trim() || !mobile?.trim() || !password || password.length < 6) {
      res.status(400).json({ error: 'Name, email, mobile, and password (min 6 chars) are required.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanMobile = normalizeMobile(mobile);
    if (cleanMobile.length < 10) {
      res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
      return;
    }

    if (
      db.data.users.some((u) => u.email.toLowerCase() === cleanEmail && u.status !== 'deleted') ||
      db.data.registrationRequests.some(
        (r) => r.email.toLowerCase() === cleanEmail && r.status === 'pending'
      )
    ) {
      res.status(409).json({ error: 'An account or pending request with this email already exists.' });
      return;
    }

    const reqItem = {
      id: `REQ-${crypto.randomUUID().slice(0, 8)}`,
      name: name.trim(),
      email: cleanEmail,
      mobile: cleanMobile,
      language: language || 'English',
      passwordHash: hashPassword(password),
      status: 'pending' as const,
      requestedAt: new Date().toISOString(),
    };
    db.data.registrationRequests.unshift(reqItem);
    const notif = db.addNotification({
      userId: 'ADM00001',
      title: 'New Agent Registration Request (Approval Needed)',
      message: `${reqItem.name} (${reqItem.email} · ${reqItem.mobile}) requested an Agent account. Review and click Confirm in Agents & Appeals.`,
      type: 'info',
      outcome: 'success',
      targetPage: 'admin_users',
    });
    pushNotificationRealtime(notif);
    db.save();

    res.json({
      ok: true,
      request: {
        id: reqItem.id,
        name: reqItem.name,
        email: reqItem.email,
        mobile: reqItem.mobile,
        language: reqItem.language,
        status: reqItem.status,
        requestedAt: reqItem.requestedAt,
      },
    });
  });

  app.get('/api/auth/verify-email/:token', (req, res) => {
    const token = req.params.token;
    const user = db.data.users.find((u) => u.verificationToken === token);
    if (!user) {
      res.status(404).json({ error: 'Invalid or already used verification link.' });
      return;
    }
    if (user.verificationExpiresAt && Date.now() > new Date(user.verificationExpiresAt).getTime()) {
      res.status(410).json({ error: 'Verification link has expired. Contact Admin.' });
      return;
    }
    user.emailVerified = true;
    user.verificationCode = undefined;
    user.verificationToken = undefined;
    user.verificationExpiresAt = undefined;
    user.verificationFailedAttempts = 0;
    db.save();
    res.json({ verified: true, userId: user.id, email: user.email, name: user.name });
  });

  // Email + Mobile Cross-Check Recovery
  app.post('/api/auth/recovery-check', (req, res) => {
    const clientIp = extractClientIp(req);
    const ua = req.headers['user-agent'];
    const { deviceType, os, browser } = parseUserAgent(ua);

    const blockCheck = isIpBlocked(clientIp);
    if (blockCheck.blocked) {
      res.status(403).json({
        error: `ACCESS BLOCKED – Your IP address (${clientIp}) has been blocked by the Administrator.`,
      });
      return;
    }

    const { email, mobile } = req.body as { email?: string; mobile?: string };
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanMobile = normalizeMobile(mobile || '');

    const user = db.data.users.find(
      (u) => u.email.toLowerCase() === cleanEmail && normalizeMobile(u.mobile) === cleanMobile
    );

    if ((user && user.status === 'deleted') || (!user && db.isEmailDeleted(cleanEmail))) {
      res.status(403).json({ error: 'Your account is no longer available.' });
      return;
    }

    if (!user) {
      db.data.recoveryAttempts.unshift({
        id: `RCV-${crypto.randomUUID().slice(0, 8)}`,
        email: cleanEmail,
        mobile: cleanMobile,
        ipAddress: clientIp,
        matched: false,
        deviceInfo: `${deviceType} (${os} / ${browser})`,
        used: false,
        createdAt: new Date().toISOString(),
      });

      const recentFailedFromIp = db.data.recoveryAttempts.filter(
        (r) => r.ipAddress === clientIp && !r.matched
      ).length;

      if (recentFailedFromIp >= 2) {
        const alert = createRecoverySecurityAlert({
          ipAddress: clientIp,
          email: cleanEmail,
          mobile: cleanMobile,
          deviceType,
        });
        pushSecurityAlertRealtime(alert);
      }

      db.save();
      res.status(404).json({
        error: 'NOT FOUND – Email and Mobile Number do not match any registered account.',
      });
      return;
    }

    const token = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 1000 * 60 * 30).toISOString();
    db.data.recoveryAttempts.unshift({
      id: `RCV-${crypto.randomUUID().slice(0, 8)}`,
      email: cleanEmail,
      mobile: cleanMobile,
      ipAddress: clientIp,
      matched: true,
      userId: user.id,
      accountType: user.role,
      token,
      tokenExpiresAt: expiresAt,
      deviceInfo: `${deviceType} (${os} / ${browser})`,
      used: false,
      createdAt: new Date().toISOString(),
    });

    const recoveryUrl = `${getAppBaseUrl(req)}/?recoverToken=${token}`;
    const emailLog = db.addEmailLog({
      toEmail: user.email,
      subject: 'Account Recovery Verification Link',
      body: `Email and Mobile Number matched for ${user.id}. Open the secure link below to verify your User ID and set a new password (valid for 30 minutes).`,
      actionUrl: recoveryUrl,
      token,
      type: 'recovery',
    });
    db.save();

    res.json({
      matched: true,
      message: 'Secure recovery link sent to your registered email address.',
      recoveryToken: token,
      recoveryEmailId: emailLog.id,
      actionUrl: `/?recoverToken=${token}`,
    });
  });

  app.get('/api/auth/recovery-verify/:token', (req, res) => {
    const attempt = db.data.recoveryAttempts.find((r) => r.token === req.params.token && r.matched);
    if (!attempt || attempt.used) {
      res.status(404).json({ error: 'Recovery link is invalid or has already been used.' });
      return;
    }
    if (attempt.tokenExpiresAt && Date.now() > new Date(attempt.tokenExpiresAt).getTime()) {
      res.status(410).json({ error: 'Recovery link has expired.' });
      return;
    }
    const user = db.data.users.find((u) => u.id === attempt.userId);
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    // Never return old password
    res.json({
      valid: true,
      userId: user.id,
      accountType: user.role,
      name: user.name,
    });
  });

  app.post('/api/auth/recovery-reset', (req, res) => {
    const { token, newPassword } = req.body as { token?: string; newPassword?: string };
    if (!token || !newPassword || newPassword.length < 6) {
      res.status(400).json({ error: 'Valid recovery token and new password (min 6 chars) required.' });
      return;
    }
    const attempt = db.data.recoveryAttempts.find((r) => r.token === token && r.matched);
    if (!attempt || attempt.used) {
      res.status(404).json({ error: 'Recovery link is invalid or already used.' });
      return;
    }
    if (attempt.tokenExpiresAt && Date.now() > new Date(attempt.tokenExpiresAt).getTime()) {
      res.status(410).json({ error: 'Recovery link has expired.' });
      return;
    }
    const user = db.data.users.find((u) => u.id === attempt.userId);
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    // Overwrite password hash completely — previous setup password is deleted and never retained.
    user.passwordHash = hashPassword(newPassword);
    user.passwordChangedAt = new Date().toISOString();
    user.setupPasswordReplaced = true;
    attempt.used = true;
    attempt.token = undefined;
    attempt.tokenExpiresAt = undefined;
    db.invalidatePendingRecoveryTokens(user.id);
    db.addAuditLog({
      actorId: user.id,
      actorRole: user.role,
      action: 'PASSWORD_RECOVERY_RESET',
      targetId: user.id,
      details: 'Password reset completed via Email + Mobile cross-check link; previous password permanently deleted and invalidated.',
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({ ok: true, setupPasswordReplaced: true, userId: user.id, accountType: user.role });
  });

  // Public email dispatch viewer for verification/recovery testing inside portal
  app.get('/api/emails/dispatch-preview', (_req, res) => {
    res.json({ emails: db.data.emailLogs.slice(0, 20) });
  });

  app.get('/api/emails/logs', requireAuth(), (_req: AuthedRequest, res) => {
    res.json({ emails: db.data.emailLogs.slice(0, 100) });
  });

  app.post('/api/emails/log-sent', requireAuth(), (req: AuthedRequest, res) => {
    const { toEmail, subject, body, sentVia, messageId } = req.body as {
      toEmail?: string;
      subject?: string;
      body?: string;
      sentVia?: 'gmail' | 'portal' | 'mailto';
      messageId?: string;
    };
    if (!toEmail?.trim() || !isValidEmail(toEmail.trim())) {
      res.status(400).json({ error: 'Valid recipient email address is required.' });
      return;
    }
    const cleanSubject = (subject || '').trim() || '(No Subject)';
    const cleanBody = (body || '').trim();
    const log = db.addEmailLog({
      toEmail: toEmail.trim().toLowerCase(),
      subject: cleanSubject,
      body: cleanBody,
      actionUrl: '',
      token: messageId || `MSG-${crypto.randomUUID().slice(0, 8)}`,
      type: sentVia === 'gmail' ? 'gmail_sent' : 'custom_email',
      sentVia: sentVia || 'gmail',
    });
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'EMAIL_SENT',
      targetId: log.id,
      details: `Sent email via ${log.sentVia} to ${log.toEmail} (${cleanSubject})`,
      ipAddress: extractClientIp(req),
    });
    res.json({ ok: true, email: log });
  });

  // Passkey registration, listing, removal & passkey sign-in
  app.post('/api/auth/passkey/register', requireAuth(), (req: AuthedRequest, res) => {
    const user = req.user!;
    const { credentialId, label, kind, proofSecret } = req.body as {
      credentialId?: string;
      label?: string;
      kind?: 'webauthn' | 'portal_key';
      proofSecret?: string;
    };
    const passkeyKind: 'webauthn' | 'portal_key' = kind === 'webauthn' ? 'webauthn' : 'portal_key';
    const existing = user.passkeys || [];
    if (existing.length >= 10) {
      res.status(400).json({ error: 'Maximum 10 passkeys allowed per account. Remove an old passkey first.' });
      return;
    }

    let finalCredId = (credentialId || '').trim();
    let finalSecret = (proofSecret || '').trim();
    let issuedCode: string | undefined;

    if (passkeyKind === 'portal_key') {
      const partA = crypto.randomBytes(2).toString('hex').toUpperCase();
      const partB = crypto.randomBytes(2).toString('hex').toUpperCase();
      const partC = crypto.randomBytes(2).toString('hex').toUpperCase();
      issuedCode = `PK-${user.id}-${partA}-${partB}-${partC}`;
      finalCredId = `pk_${crypto.randomUUID().slice(0, 12)}`;
      finalSecret = issuedCode;
    } else if (!finalCredId || !finalSecret) {
      res.status(400).json({ error: 'Passkey credential ID and proof are required.' });
      return;
    }

    const cleanLabel =
      (label || '').trim().slice(0, 60) ||
      (passkeyKind === 'webauthn' ? 'Device Passkey' : 'Portal Passkey Code');

    const nextPasskeys = [
      ...existing,
      {
        id: finalCredId,
        label: cleanLabel,
        kind: passkeyKind,
        secretHash: hashPassword(finalSecret),
        createdAt: new Date().toISOString(),
      },
    ];
    user.passkeys = nextPasskeys;
    db.addAuditLog({
      actorId: user.id,
      actorRole: user.role,
      action: 'PASSKEY_ADDED',
      targetId: user.id,
      details: `Added ${passkeyKind} passkey (${cleanLabel})`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({
      ok: true,
      user: db.sanitizeUser(user),
      issuedPortalKey: issuedCode,
      credentialId: finalCredId,
    });
  });

  app.delete('/api/auth/passkey/:id', requireAuth(), (req: AuthedRequest, res) => {
    const user = req.user!;
    const before = (user.passkeys || []).length;
    user.passkeys = (user.passkeys || []).filter((pk) => pk.id !== req.params.id);
    if (user.passkeys.length === before) {
      res.status(404).json({ error: 'Passkey not found on your account.' });
      return;
    }
    db.addAuditLog({
      actorId: user.id,
      actorRole: user.role,
      action: 'PASSKEY_REMOVED',
      targetId: user.id,
      details: `Removed passkey ${req.params.id}`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({ ok: true, user: db.sanitizeUser(user) });
  });

  app.post('/api/auth/passkey/login', (req, res) => {
    const clientIp = extractClientIp(req);
    const ua = req.headers['user-agent'];
    const { deviceType } = parseUserAgent(ua);

    const blockCheck = isIpBlocked(clientIp);
    if (blockCheck.blocked) {
      res.status(403).json({
        error: `ACCESS BLOCKED – Your IP address (${clientIp}) is blocked by the Administrator.`,
      });
      return;
    }

    const { email, credentialId, passkeySecret } = req.body as {
      email?: string;
      credentialId?: string;
      passkeySecret?: string;
    };

    const cleanSecret = (passkeySecret || '').trim();
    if (!cleanSecret) {
      res.status(400).json({ error: 'Passkey secret or device assertion is required.' });
      return;
    }

    const cleanEmail = (email || '').trim().toLowerCase();
    const candidateUsers = cleanEmail
      ? db.data.users.filter((u) => u.email.toLowerCase() === cleanEmail)
      : db.data.users;

    let matchedUser: StoredUser | undefined;
    for (const u of candidateUsers) {
      const pks = u.passkeys || [];
      for (const pk of pks) {
        if (credentialId && pk.id !== credentialId) continue;
        if (verifyPassword(cleanSecret, pk.secretHash)) {
          pk.lastUsedAt = new Date().toISOString();
          matchedUser = u;
          break;
        }
      }
      if (matchedUser) break;
    }

    if (!matchedUser) {
      recordIpLoginAttempt({
        userId: 'UNKNOWN',
        accountType: 'unknown',
        emailAttempted: cleanEmail || 'PASSKEY_LOGIN',
        ipAddress: clientIp,
        ua,
        success: false,
        failureReason: 'Invalid or unrecognized Passkey',
        sessionStatus: 'Suspicious',
        suspicious: true,
      });
      res.status(401).json({
        error: 'Passkey not recognized for an active account — Reason: Check your passkey code or sign in with password if the server was recently reset.',
      });
      return;
    }

    if (matchedUser.status === 'deleted') {
      res.status(403).json({ error: 'Your account is no longer available.' });
      return;
    }

    if (
      matchedUser.role === 'agent' &&
      db.data.maintenance.active &&
      db.data.maintenance.scope === 'full'
    ) {
      res.status(503).json({
        error: `Website Under Maintenance: ${db.data.maintenance.customMessage || 'Please wait until scheduled restoration time.'}`,
      });
      return;
    }

    const alert = detectSuspiciousLoginAndAlert({
      ipAddress: clientIp,
      targetUserId: matchedUser.id,
      emailAttempted: matchedUser.email,
      deviceType,
      success: true,
    });
    if (alert) pushSecurityAlertRealtime(alert);

    const sessionId = crypto.randomUUID();
    const scope = matchedUser.status === 'suspended' ? 'suspended_only' : 'full';
    recordIpLoginAttempt({
      userId: matchedUser.id,
      accountType: matchedUser.role,
      emailAttempted: matchedUser.email,
      ipAddress: clientIp,
      ua,
      success: true,
      sessionStatus: 'Active',
      suspicious: Boolean(alert),
      sessionId,
    });

    const token = createSessionToken({
      userId: matchedUser.id,
      role: matchedUser.role,
      sessionId,
      scope,
    });
    setSessionCookie(req, res, token);
    db.save();
    res.json({
      status: matchedUser.status === 'suspended' ? 'suspended' : 'authenticated',
      token,
      user: db.sanitizeUser(matchedUser),
    });
  });

  // ------------------------------------------------------------------
  // 2. USER & ADMIN MANAGEMENT
  // ------------------------------------------------------------------
  app.get('/api/users', requireAuth(), (req: AuthedRequest, res) => {
    if (req.user!.role === 'admin') {
      res.json({
        users: db.data.users.map((u) => db.sanitizeUser(u)),
        registrationRequests: db.data.registrationRequests.map(({ passwordHash: _p, ...rest }) => rest),
      });
      return;
    }
    // Agent gets active directory for calling, email recipient selection & work attribution
    res.json({
      users: db.data.users
        .filter((u) => u.status !== 'deleted')
        .map((u) => ({
          id: u.id,
          role: u.role,
          name: u.name,
          email: u.email,
          status: u.status,
          language: u.language,
        })),
      registrationRequests: [],
    });
  });

  app.post('/api/admin/registrations/:id/decision', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const reqItem = db.data.registrationRequests.find((r) => r.id === req.params.id);
    if (!reqItem || reqItem.status !== 'pending') {
      res.status(404).json({ error: 'Pending registration request not found.' });
      return;
    }
    const { decision } = req.body as { decision: 'approve' | 'reject' };
    reqItem.reviewedAt = new Date().toISOString();
    reqItem.reviewedBy = req.user!.id;

    if (decision === 'reject') {
      reqItem.status = 'rejected';
      db.addAuditLog({
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'REGISTRATION_REJECTED',
        targetId: reqItem.id,
        details: `Rejected agent registration for ${reqItem.email}`,
        ipAddress: extractClientIp(req),
      });
      db.save();
      res.json({ ok: true, status: 'rejected' });
      return;
    }

    const verificationCode = String(crypto.randomInt(100000, 999999));
    const verificationToken = crypto.randomBytes(24).toString('hex');
    const verificationExpiresAt = new Date(Date.now() + 1000 * 60 * 60 * 48).toISOString();
    const cleanReqEmail = reqItem.email.trim().toLowerCase();
    const existingDeleted = db.data.users.find(
      (u) => u.email.toLowerCase() === cleanReqEmail && u.status === 'deleted'
    );

    let agentRecord: StoredUser;
    if (existingDeleted) {
      existingDeleted.name = reqItem.name;
      existingDeleted.mobile = reqItem.mobile;
      existingDeleted.language = reqItem.language;
      existingDeleted.passwordHash = reqItem.passwordHash;
      existingDeleted.emailVerified = false;
      existingDeleted.verificationCode = verificationCode;
      existingDeleted.verificationToken = verificationToken;
      existingDeleted.verificationExpiresAt = verificationExpiresAt;
      existingDeleted.verificationFailedAttempts = 0;
      existingDeleted.status = 'active';
      existingDeleted.deletedAt = undefined;
      existingDeleted.deletedBy = undefined;
      existingDeleted.suspensionReason = undefined;
      existingDeleted.suspensionHistory.unshift({
        action: 'restored',
        reason: 'Re-approved by Admin after previous deletion',
        by: req.user!.id,
        at: new Date().toISOString(),
      });
      agentRecord = existingDeleted;
    } else {
      const agentId = db.nextAgentId();
      agentRecord = {
        id: agentId,
        role: 'agent',
        name: reqItem.name,
        email: cleanReqEmail,
        mobile: reqItem.mobile,
        passwordHash: reqItem.passwordHash,
        language: reqItem.language,
        emailVerified: false,
        verificationCode,
        verificationToken,
        verificationExpiresAt,
        verificationFailedAttempts: 0,
        status: 'active',
        canEditWorkStatus: false,
        firstLoginDone: false,
        createdAt: new Date().toISOString(),
        suspensionHistory: [],
      };
      db.data.users.push(agentRecord);
    }

    db.unmarkEmailDeleted(agentRecord.email);
    reqItem.status = 'approved';
    reqItem.assignedUserId = agentRecord.id;

    const portalUrl = getAppBaseUrl(req);
    const verifyUrl = `${portalUrl}/?verifyEmail=${verificationToken}`;
    const verificationInvite = buildAgentVerificationInviteEmail({
      name: agentRecord.name,
      agentId: agentRecord.id,
      email: agentRecord.email,
      code: verificationCode,
      portalUrl,
      verifyUrl,
    });
    db.addEmailLog({
      toEmail: agentRecord.email,
      subject: verificationInvite.subject,
      body: verificationInvite.body,
      actionUrl: verifyUrl,
      token: verificationToken,
      verificationCode,
      type: 'verification',
    });

    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: existingDeleted ? 'AGENT_RESTORED_BY_APPROVAL' : 'REGISTRATION_APPROVED',
      targetId: agentRecord.id,
      details: `${existingDeleted ? 'Restored & approved' : 'Approved'} ${agentRecord.name} (${agentRecord.email}) as ${agentRecord.id} with verification code`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({
      ok: true,
      agent: db.sanitizeUser(agentRecord),
      verificationLink: `/?verifyEmail=${verificationToken}`,
      verificationInvite,
    });
  });

  app.post('/api/admin/agents', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const { name, email, mobile, language, password, role } = req.body as {
      name?: string;
      email?: string;
      mobile?: string;
      language?: SupportedLanguage;
      password?: string;
      role?: UserRole;
    };
    const requestedRole: UserRole = role === 'admin' ? 'admin' : 'agent';
    if (!name?.trim() || !email?.trim() || !mobile?.trim() || !password || password.length < 6) {
      res.status(400).json({ error: 'All fields and a password (min 6 chars) are required.' });
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    const cleanMobile = normalizeMobile(mobile);
    if (cleanMobile.length < 10) {
      res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
      return;
    }

    const existingUser = db.data.users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (existingUser && existingUser.status !== 'deleted') {
      res.status(409).json({ error: 'Email already registered.' });
      return;
    }

    // Admin-added Secondary Admins are ready immediately without needing OTP/code delay
    if (requestedRole === 'admin') {
      const adminId = db.nextAdminId();
      const newAdmin: StoredUser = {
        id: adminId,
        role: 'admin',
        name: name.trim(),
        email: cleanEmail,
        mobile: cleanMobile,
        passwordHash: hashPassword(password),
        language: language || 'English',
        emailVerified: true,
        mobileVerified: true,
        status: 'active',
        canEditWorkStatus: true,
        firstLoginDone: false,
        createdAt: new Date().toISOString(),
        suspensionHistory: [],
      };
      db.unmarkEmailDeleted(cleanEmail);
      db.data.users.push(newAdmin);
      db.addAuditLog({
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'SECONDARY_ADMIN_CREATED',
        targetId: adminId,
        details: `Created Secondary Admin ${adminId} (${cleanEmail})`,
        ipAddress: extractClientIp(req),
      });
      db.save();
      res.json({
        agent: db.sanitizeUser(newAdmin),
        restoredFromDeleted: false,
        verificationInvite: null,
      });
      return;
    }

    // Admin-added agents have Mobile Verified immediately, and require Email Verification via random 6-digit code
    const verificationCode = String(crypto.randomInt(100000, 999999));
    const verificationToken = crypto.randomBytes(24).toString('hex');
    const verificationExpiresAt = new Date(Date.now() + 1000 * 60 * 60 * 48).toISOString();
    const portalUrl = getAppBaseUrl(req);

    if (existingUser && existingUser.status === 'deleted') {
      existingUser.name = name.trim();
      existingUser.mobile = cleanMobile;
      existingUser.language = language || 'English';
      existingUser.passwordHash = hashPassword(password);
      existingUser.emailVerified = false;
      existingUser.mobileVerified = true;
      existingUser.verificationCode = verificationCode;
      existingUser.verificationToken = verificationToken;
      existingUser.verificationExpiresAt = verificationExpiresAt;
      existingUser.verificationFailedAttempts = 0;
      existingUser.status = 'active';
      existingUser.deletedAt = undefined;
      existingUser.deletedBy = undefined;
      existingUser.suspensionReason = undefined;
      existingUser.suspensionHistory.unshift({
        action: 'restored',
        reason: 'Manually re-added by Admin',
        by: req.user!.id,
        at: new Date().toISOString(),
      });
      db.unmarkEmailDeleted(cleanEmail);

      db.addAuditLog({
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'AGENT_RESTORED_MANUALLY',
        targetId: existingUser.id,
        details: `Manually re-added deleted Agent ${existingUser.id} (${existingUser.email}); mobile verified, email verification code generated`,
        ipAddress: extractClientIp(req),
      });
      const verifyUrl = `${portalUrl}/?verifyEmail=${verificationToken}`;
      const verificationInvite = buildAgentVerificationInviteEmail({
        name: existingUser.name,
        agentId: existingUser.id,
        email: existingUser.email,
        code: verificationCode,
        portalUrl,
        verifyUrl,
      });
      db.addEmailLog({
        toEmail: existingUser.email,
        subject: verificationInvite.subject,
        body: verificationInvite.body,
        actionUrl: verifyUrl,
        token: verificationToken,
        verificationCode,
        type: 'verification',
      });
      db.save();
      res.json({
        agent: db.sanitizeUser(existingUser),
        restoredFromDeleted: true,
        verificationInvite,
      });
      return;
    }

    const wasDeleted = db.isEmailDeleted(cleanEmail);
    const agentId = db.nextAgentId();
    const newAgent: StoredUser = {
      id: agentId,
      role: 'agent',
      name: name.trim(),
      email: cleanEmail,
      mobile: cleanMobile,
      passwordHash: hashPassword(password),
      language: language || 'English',
      emailVerified: false,
      mobileVerified: true,
      verificationCode,
      verificationToken,
      verificationExpiresAt,
      verificationFailedAttempts: 0,
      status: 'active',
      canEditWorkStatus: false,
      firstLoginDone: false,
      createdAt: new Date().toISOString(),
      suspensionHistory: [],
    };
    db.unmarkEmailDeleted(newAgent.email);
    db.data.users.push(newAgent);
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'AGENT_CREATED',
      targetId: agentId,
      details: wasDeleted
        ? `Manually created Agent ${agentId} (${newAgent.email}), removed deleted login block, mobile verified, verification code issued`
        : `Created Agent ${agentId} (${newAgent.email}), mobile verified, verification code issued`,
      ipAddress: extractClientIp(req),
    });
    const verifyUrl = `${portalUrl}/?verifyEmail=${verificationToken}`;
    const verificationInvite = buildAgentVerificationInviteEmail({
      name: newAgent.name,
      agentId: newAgent.id,
      email: newAgent.email,
      code: verificationCode,
      portalUrl,
      verifyUrl,
    });
    db.addEmailLog({
      toEmail: newAgent.email,
      subject: verificationInvite.subject,
      body: verificationInvite.body,
      actionUrl: verifyUrl,
      token: verificationToken,
      verificationCode,
      type: 'verification',
    });
    db.save();
    res.json({
      agent: db.sanitizeUser(newAgent),
      restoredFromDeleted: wasDeleted,
      verificationInvite,
    });
  });

  app.get('/api/admin/agents/:id/verification-invite', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const target = db.data.users.find((u) => u.id === req.params.id && u.role === 'agent');
    if (!target || target.status === 'deleted') {
      res.status(404).json({ error: 'Agent not found.' });
      return;
    }
    if (target.emailVerified) {
      res.json({ emailVerified: true, mobileVerified: Boolean(target.mobileVerified), verificationInvite: null });
      return;
    }
    const portalUrl = getAppBaseUrl(req);
    const regenerated =
      !target.verificationCode ||
      (target.verificationExpiresAt && Date.now() > new Date(target.verificationExpiresAt).getTime());
    if (regenerated) {
      target.verificationCode = String(crypto.randomInt(100000, 999999));
      target.verificationToken = target.verificationToken || crypto.randomBytes(24).toString('hex');
      target.verificationExpiresAt = new Date(Date.now() + 1000 * 60 * 60 * 48).toISOString();
      target.verificationFailedAttempts = 0;
    }
    const verifyUrl = target.verificationToken
      ? `${portalUrl}/?verifyEmail=${target.verificationToken}`
      : undefined;
    const verificationInvite = buildAgentVerificationInviteEmail({
      name: target.name,
      agentId: target.id,
      email: target.email,
      code: target.verificationCode!,
      portalUrl,
      verifyUrl,
    });
    if (regenerated) {
      db.addEmailLog({
        toEmail: target.email,
        subject: verificationInvite.subject,
        body: verificationInvite.body,
        actionUrl: verifyUrl || portalUrl,
        token: target.verificationToken || target.verificationCode!,
        verificationCode: target.verificationCode,
        type: 'verification',
      });
      db.save();
    }
    res.json({
      emailVerified: false,
      mobileVerified: Boolean(target.mobileVerified),
      verificationInvite,
    });
  });

  app.post('/api/admin/agents/:id/regenerate-code', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const target = db.data.users.find((u) => u.id === req.params.id && u.role === 'agent');
    if (!target || target.status === 'deleted') {
      res.status(404).json({ error: 'Agent not found.' });
      return;
    }
    target.verificationCode = String(crypto.randomInt(100000, 999999));
    target.verificationToken = crypto.randomBytes(24).toString('hex');
    target.verificationExpiresAt = new Date(Date.now() + 1000 * 60 * 60 * 48).toISOString();
    target.verificationFailedAttempts = 0;
    target.emailVerified = false;
    const portalUrl = getAppBaseUrl(req);
    const verifyUrl = `${portalUrl}/?verifyEmail=${target.verificationToken}`;
    const verificationInvite = buildAgentVerificationInviteEmail({
      name: target.name,
      agentId: target.id,
      email: target.email,
      code: target.verificationCode,
      portalUrl,
      verifyUrl,
    });
    db.addEmailLog({
      toEmail: target.email,
      subject: verificationInvite.subject,
      body: verificationInvite.body,
      actionUrl: verifyUrl,
      token: target.verificationToken,
      verificationCode: target.verificationCode,
      type: 'verification',
    });
    db.save();
    res.json({ verificationInvite });
  });

  app.post('/api/admin/agents/:id/verify-code', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const target = db.data.users.find((u) => u.id === req.params.id && u.role === 'agent');
    if (!target || target.status === 'deleted') {
      res.status(404).json({ error: 'Agent not found.' });
      return;
    }
    const { code } = req.body as { code?: string };
    const cleanCode = (code || '').trim();
    if (!cleanCode) {
      res.status(400).json({ error: 'Enter the verification code sent to the user.' });
      return;
    }
    if (target.emailVerified) {
      res.json({ ok: true, agent: db.sanitizeUser(target) });
      return;
    }
    if (!target.verificationCode) {
      res.status(400).json({ error: 'No active verification code found. Regenerate a code first.' });
      return;
    }
    if (target.verificationExpiresAt && Date.now() > new Date(target.verificationExpiresAt).getTime()) {
      res.status(410).json({ error: 'Verification code expired. Generate a new code first.' });
      return;
    }
    const expectedBuf = Buffer.from(target.verificationCode.trim(), 'utf8');
    const actualBuf = Buffer.from(cleanCode, 'utf8');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      res.status(400).json({ error: 'Code does not match the verification code generated for this agent.' });
      return;
    }
    target.emailVerified = true;
    target.mobileVerified = true;
    target.verificationCode = undefined;
    target.verificationToken = undefined;
    target.verificationExpiresAt = undefined;
    target.verificationFailedAttempts = 0;
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'AGENT_VERIFIED_BY_ADMIN_CODE',
      targetId: target.id,
      details: `Admin confirmed email verification code for ${target.id} (${target.email})`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({ ok: true, agent: db.sanitizeUser(target) });
  });

  app.patch('/api/admin/users/:id', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const target = db.data.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    // Agent can NEVER be promoted to Admin
    const { canEditWorkStatus, status, suspensionReason } = req.body as {
      canEditWorkStatus?: boolean;
      status?: 'active' | 'suspended';
      suspensionReason?: string;
    };
    if (typeof canEditWorkStatus === 'boolean') {
      target.canEditWorkStatus = canEditWorkStatus;
    }
    if (status && target.role === 'agent') {
      target.status = status;
      if (status === 'suspended') {
        target.suspensionReason = suspensionReason || 'Suspended by Administrator';
        target.suspensionHistory.unshift({
          action: 'suspended',
          reason: target.suspensionReason,
          by: req.user!.id,
          at: new Date().toISOString(),
        });
      } else {
        target.suspensionReason = undefined;
        target.deletedAt = undefined;
        target.deletedBy = undefined;
        db.unmarkEmailDeleted(target.email);
        target.suspensionHistory.unshift({
          action: 'restored',
          reason: suspensionReason || 'Restored by Administrator',
          by: req.user!.id,
          at: new Date().toISOString(),
        });
      }
    }
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'USER_UPDATED',
      targetId: target.id,
      details: `Updated permissions/status for ${target.id}`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({ user: db.sanitizeUser(target) });
  });

  app.get('/api/admin/users/:id/delete-preview', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const preview = db.getUserDeletePreview(req.params.id);
    if (!preview) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ preview });
  });

  app.delete('/api/admin/users/:id', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const targetIdx = db.data.users.findIndex((u) => u.id === req.params.id);
    if (targetIdx === -1) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const target = db.data.users[targetIdx];
    if (target.id === 'ADM00001') {
      res.status(403).json({ error: 'Primary Admin Panel account (ADM00001) cannot be deleted.' });
      return;
    }
    if (target.id === req.user!.id) {
      res.status(403).json({ error: 'You cannot delete the account you are currently logged in with.' });
      return;
    }

    const modeRaw = String(req.query.mode || (req.body as { mode?: string } | undefined)?.mode || 'delete');
    const mode: 'delete' | 'permanent' = modeRaw === 'permanent' ? 'permanent' : 'delete';
    const selectedCategoriesRaw = (req.body as { selectedCategories?: string[] } | undefined)?.selectedCategories;
    const hasCustomSelection = Array.isArray(selectedCategoriesRaw);
    const selectedSet = new Set<string>(
      hasCustomSelection
        ? selectedCategoriesRaw
        : [
            'registrationRequests',
            'appeals',
            'callSupportRequests',
            'alarms',
            'notifications',
            'tutorialProgress',
            'deviceConfigs',
            'wallets',
          ]
    );
    const clientIp = extractClientIp(req);

    // End any active logged-in session records for this agent
    for (const rec of db.data.ipLoginRecords) {
      if (rec.userId === target.id && rec.sessionStatus === 'Active') {
        rec.sessionStatus = 'Ended';
      }
    }

    db.markEmailDeleted(target.email);

    if (mode === 'delete') {
      target.status = 'deleted';
      target.deletedAt = new Date().toISOString();
      target.deletedBy = req.user!.id;
      target.canEditWorkStatus = false;
      db.addAuditLog({
        actorId: req.user!.id,
        actorRole: 'admin',
        action: target.role === 'admin' ? 'SECONDARY_ADMIN_DELETED' : 'AGENT_DELETED',
        targetId: target.id,
        details: `Deleted ${target.role} ${target.id} (${target.email}) – login disabled with 'Your account is no longer available.'`,
        ipAddress: clientIp,
      });
      db.save();
      res.json({ ok: true, mode: 'delete', user: db.sanitizeUser(target) });
      return;
    }

    // Permanent delete: remove account + selectively delete ONLY chosen data categories
    const targetEmail = target.email.toLowerCase();
    const targetId = target.id;
    const deletedCategories: string[] = ['account'];
    db.data.users.splice(targetIdx, 1);

    if (selectedSet.has('registrationRequests')) {
      db.data.registrationRequests = db.data.registrationRequests.filter(
        (r) => r.assignedUserId !== targetId && r.email.toLowerCase() !== targetEmail
      );
      deletedCategories.push('registrationRequests');
    }
    if (selectedSet.has('appeals')) {
      db.data.appeals = db.data.appeals.filter((a) => a.agentId !== targetId);
      deletedCategories.push('appeals');
    }
    if (selectedSet.has('callSupportRequests')) {
      db.data.callSupportRequests = db.data.callSupportRequests.filter((s) => s.agentId !== targetId);
      deletedCategories.push('callSupportRequests');
    }
    if (selectedSet.has('alarms')) {
      db.data.alarms = db.data.alarms.filter((a) => a.userId !== targetId);
      deletedCategories.push('alarms');
    }
    if (selectedSet.has('notifications')) {
      db.data.notifications = db.data.notifications.filter((n) => n.userId !== targetId);
      deletedCategories.push('notifications');
    }
    if (selectedSet.has('tutorialProgress')) {
      db.data.tutorialProgress = db.data.tutorialProgress.filter((p) => p.userId !== targetId);
      deletedCategories.push('tutorialProgress');
    }
    if (selectedSet.has('deviceConfigs')) {
      db.data.deviceConfigs = db.data.deviceConfigs.filter((d) => d.assignedUserId !== targetId);
      deletedCategories.push('deviceConfigs');
    }
    if (selectedSet.has('wallets')) {
      db.data.wallets = db.data.wallets.filter((w) => w.userId !== targetId);
      db.data.walletTransactions = db.data.walletTransactions.filter((t) => t.userId !== targetId);
      db.data.walletRechargeRequests = db.data.walletRechargeRequests.filter((r) => r.userId !== targetId);
      deletedCategories.push('wallets');
    }
    if (selectedSet.has('files')) {
      const toRemove = db.data.files.filter((f) => f.ownerId === targetId);
      for (const f of toRemove) db.deleteUploadedFile(f.fileUrl);
      db.data.files = db.data.files.filter((f) => f.ownerId !== targetId);
      deletedCategories.push('files');
    }
    if (selectedSet.has('works')) {
      const removedWorks = db.data.works.filter((w) => w.assignedAgentId === targetId);
      for (const w of removedWorks) {
        db.deleteUploadedFile(w.slipPhotoUrl);
        db.deleteUploadedFile(w.photoOriginalUrl);
        db.deleteUploadedFile(w.photoBwUrl);
        for (const dp of w.detailPhotos || []) db.deleteUploadedFile(dp.url);
      }
      db.data.works = db.data.works.filter((w) => w.assignedAgentId !== targetId);
      deletedCategories.push('works');
    } else {
      for (const w of db.data.works) {
        if (w.assignedAgentId === targetId) {
          w.assignedAgentId = req.user!.id;
          w.assignedAgentName = req.user!.name;
        }
      }
    }

    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: target.role === 'admin' ? 'SECONDARY_ADMIN_DELETED_PERMANENTLY' : 'AGENT_DELETED_PERMANENTLY',
      targetId,
      details: `Permanently deleted ${target.role} ${targetId} (${deletedCategories.join(', ')}) and freed ID for reuse`,
      ipAddress: clientIp,
    });
    db.save();
    res.json({ ok: true, mode: 'permanent', deletedUserId: targetId, deletedCategories });
  });

  // Bulk delete ALL portal data while strictly preserving Primary Admin ADM00001
  app.post('/api/admin/bulk-wipe', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const { confirmText } = req.body as { confirmText?: string };
    if ((confirmText || '').trim().toUpperCase() !== 'DELETE ALL') {
      res.status(400).json({ error: 'Type DELETE ALL to confirm bulk portal data wipe.' });
      return;
    }
    const counts = db.bulkWipeKeepPrimaryAdmin(req.user!.id);
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'BULK_PORTAL_WIPE',
      targetId: 'ADM00001',
      details: `Bulk wiped ${counts.removedUsers} user(s), ${counts.removedWorks} work(s)/archive(s), ${counts.removedFiles} file(s); Primary Admin Panel ADM00001 kept safe.`,
      ipAddress: extractClientIp(req),
    });
    res.json({ ok: true, ...counts });
  });

  // Local Device Vault Snapshot & Restore (keeps accounts/works/files persistent across restarts without external servers)
  app.get('/api/admin/vault-snapshot', requireAuth(), requireAdmin, (_req: AuthedRequest, res) => {
    res.json({
      version: 1,
      exportedAt: new Date().toISOString(),
      snapshot: db.data,
    });
  });

  app.post('/api/admin/vault-restore', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const body = req.body as { snapshot?: Record<string, unknown> };
    const snap = body?.snapshot;
    if (!snap || typeof snap !== 'object') {
      res.status(400).json({ error: 'Valid vault snapshot object is required.' });
      return;
    }

    let restoredUsers = 0;
    let restoredWorks = 0;
    let restoredFiles = 0;

    if (Array.isArray(snap.users)) {
      for (const incoming of snap.users as StoredUser[]) {
        if (!incoming?.id || !incoming?.email || incoming.id === 'ADM00001') continue;
        const exists = db.data.users.some(
          (u) => u.id === incoming.id || u.email.toLowerCase() === incoming.email.toLowerCase()
        );
        if (!exists) {
          db.data.users.push(incoming);
          db.unmarkEmailDeleted(incoming.email);
          restoredUsers += 1;
        }
      }
    }

    if (Array.isArray(snap.works)) {
      const existingIds = new Set(db.data.works.map((w) => w.id));
      for (const w of snap.works as WorkRecord[]) {
        if (w?.id && !existingIds.has(w.id)) {
          db.data.works.push(w);
          restoredWorks += 1;
        }
      }
    }

    if (Array.isArray(snap.completedArchive)) {
      const existingArch = new Set(db.data.completedArchive.map((c) => c.id));
      for (const c of snap.completedArchive) {
        if (c?.id && !existingArch.has(c.id)) {
          db.data.completedArchive.push(c);
        }
      }
    }

    if (Array.isArray(snap.notices)) {
      const existingNt = new Set(db.data.notices.map((n) => n.id));
      for (const n of snap.notices as Notice[]) {
        if (n?.id && !existingNt.has(n.id)) db.data.notices.push(n);
      }
    }

    if (Array.isArray(snap.files)) {
      const existingFiles = new Set(db.data.files.map((f) => f.id));
      for (const f of snap.files as ManagedFileRecord[]) {
        if (f?.id && !existingFiles.has(f.id)) {
          db.data.files.push(f);
          restoredFiles += 1;
        }
      }
    }

    if (Array.isArray(snap.emailLogs)) {
      const existingEm = new Set(db.data.emailLogs.map((e) => e.id));
      for (const e of snap.emailLogs) {
        if (e?.id && !existingEm.has(e.id)) db.data.emailLogs.push(e);
      }
    }

    if (Array.isArray(snap.wallets)) {
      const existingWal = new Set(db.data.wallets.map((w) => w.userId));
      for (const w of snap.wallets) {
        if (w?.userId && !existingWal.has(w.userId)) db.data.wallets.push(w);
      }
    }

    if (typeof snap.nextAgentSeq === 'number') {
      db.data.nextAgentSeq = Math.max(db.data.nextAgentSeq, snap.nextAgentSeq);
    }
    if (typeof snap.nextWorkSeq === 'number') {
      db.data.nextWorkSeq = Math.max(db.data.nextWorkSeq, snap.nextWorkSeq);
    }

    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'VAULT_RESTORED',
      targetId: req.user!.id,
      details: `Restored from Device Vault: ${restoredUsers} account(s), ${restoredWorks} work(s), ${restoredFiles} file record(s).`,
      ipAddress: extractClientIp(req),
    });
    db.save();

    res.json({
      ok: true,
      restoredUsers,
      restoredWorks,
      restoredFiles,
    });
  });

  app.patch('/api/profile/settings', requireAuth(), (req: AuthedRequest, res) => {
    const { language, firstLoginDone } = req.body as {
      language?: SupportedLanguage;
      firstLoginDone?: boolean;
    };
    if (language && ALL_SUPPORTED_LANGUAGES.includes(language)) req.user!.language = language;
    if (typeof firstLoginDone === 'boolean') req.user!.firstLoginDone = firstLoginDone;
    db.save();
    res.json({ user: db.sanitizeUser(req.user!) });
  });

  app.patch('/api/profile/details', requireAuth(), (req: AuthedRequest, res) => {
    const { name, email, mobile, language, currentPassword } = req.body as {
      name?: string;
      email?: string;
      mobile?: string;
      language?: SupportedLanguage;
      currentPassword?: string;
    };

    const user = req.user!;
    const changedFields: string[] = [];

    const nextName = typeof name === 'string' ? name.trim() : user.name;
    if (nextName.length < 2 || nextName.length > 100) {
      res.status(400).json({ error: 'Full Name must be between 2 and 100 characters.' });
      return;
    }

    const nextEmail = typeof email === 'string' ? email.trim().toLowerCase() : user.email.toLowerCase();
    if (!isValidEmail(nextEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    const nextMobile = typeof mobile === 'string' ? normalizeMobile(mobile) : normalizeMobile(user.mobile);
    if (!/^\d{10}$/.test(nextMobile)) {
      res.status(400).json({ error: 'Mobile number must be a valid 10-digit number.' });
      return;
    }

    const nextLanguage = language ?? user.language;
    if (!ALL_SUPPORTED_LANGUAGES.includes(nextLanguage)) {
      res.status(400).json({ error: 'Unsupported language selection.' });
      return;
    }

    const emailChanged = nextEmail !== user.email.toLowerCase();
    const mobileChanged = nextMobile !== normalizeMobile(user.mobile);
    const nameChanged = nextName !== user.name;
    const languageChanged = nextLanguage !== user.language;

    if (emailChanged || mobileChanged) {
      if (!currentPassword || !verifyPassword(currentPassword, user.passwordHash)) {
        res.status(401).json({
          error: 'Current password is required and must match to change Email or Mobile Number.',
        });
        return;
      }
    }

    if (emailChanged) {
      const emailTaken =
        db.data.users.some((u) => u.id !== user.id && u.email.toLowerCase() === nextEmail) ||
        db.data.registrationRequests.some(
          (r) => r.status === 'pending' && r.email.toLowerCase() === nextEmail
        );
      if (emailTaken) {
        res.status(409).json({ error: 'This email address is already registered to another account.' });
        return;
      }
    }

    if (mobileChanged) {
      const mobileTaken = db.data.users.some(
        (u) => u.id !== user.id && normalizeMobile(u.mobile) === nextMobile
      );
      if (mobileTaken) {
        res.status(409).json({ error: 'This mobile number is already linked to another account.' });
        return;
      }
    }

    if (nameChanged) {
      user.name = nextName;
      for (const work of db.data.works) {
        if (work.assignedAgentId === user.id) {
          work.assignedAgentName = nextName;
        }
      }
      changedFields.push('Name');
    }

    if (emailChanged) {
      const previousEmail = user.email;
      user.email = nextEmail;
      user.emailVerified = true;
      user.verificationToken = undefined;
      user.verificationExpiresAt = undefined;
      db.addEmailLog({
        toEmail: nextEmail,
        subject: `Login Email Updated (${user.id}) – Dharmendra Working Portal`,
        body: `Your login email was updated from ${previousEmail} to ${nextEmail}.`,
        actionUrl: getAppBaseUrl(req),
        token: crypto.randomUUID(),
        type: 'verification',
      });
      changedFields.push('Email');
    }

    if (mobileChanged) {
      user.mobile = nextMobile;
      changedFields.push('Mobile');
    }

    if (languageChanged) {
      user.language = nextLanguage;
      changedFields.push('Language');
    }

    if (changedFields.length > 0) {
      const clientIp = extractClientIp(req);
      db.addAuditLog({
        actorId: user.id,
        actorRole: user.role,
        action: 'PROFILE_DETAILS_UPDATED',
        targetId: user.id,
        details: `Updated account details: ${changedFields.join(', ')}`,
        ipAddress: clientIp,
      });
      const notif = db.addNotification({
        userId: user.id,
        title: 'Account Details Updated',
        message: `Updated ${changedFields.join(', ')} for ${user.id}.`,
        type: 'security',
        targetPage: 'settings',
      });
      pushNotificationRealtime(notif);
      db.save();
    }

    res.json({ user: db.sanitizeUser(user), changedFields });
  });

  app.post('/api/profile/change-password', requireAuth(), (req: AuthedRequest, res) => {
    const { currentPassword, newPassword, confirmPassword } = req.body as {
      currentPassword?: string;
      newPassword?: string;
      confirmPassword?: string;
    };

    const user = req.user!;
    if (!currentPassword || !newPassword || !confirmPassword) {
      res.status(400).json({ error: 'Current password, new password, and confirmation are required.' });
      return;
    }
    if (!verifyPassword(currentPassword, user.passwordHash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      res.status(400).json({ error: 'New password must be between 6 and 128 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      res.status(400).json({ error: 'New password and confirmation do not match.' });
      return;
    }
    if (verifyPassword(newPassword, user.passwordHash)) {
      res.status(400).json({ error: 'New password must be different from your current password.' });
      return;
    }

    // Overwrite password hash completely — previous/setup password is permanently deleted and stops working immediately.
    user.passwordHash = hashPassword(newPassword);
    user.passwordChangedAt = new Date().toISOString();
    user.setupPasswordReplaced = true;
    db.invalidatePendingRecoveryTokens(user.id);
    const clientIp = extractClientIp(req);
    db.addAuditLog({
      actorId: user.id,
      actorRole: user.role,
      action: 'PASSWORD_CHANGED',
      targetId: user.id,
      details: `Account password updated by ${user.id}; previous setup password permanently deleted and invalidated.`,
      ipAddress: clientIp,
    });
    const notif = db.addNotification({
      userId: user.id,
      title: 'Password Changed',
      message: `Your login password for ${user.id} was updated. The previous password has been permanently deleted and invalidated.`,
      type: 'security',
      targetPage: 'settings',
    });
    pushNotificationRealtime(notif);
    db.save();

    res.json({ ok: true, setupPasswordReplaced: true, user: db.sanitizeUser(user) });
  });

  app.patch('/api/profile/preferences', requireAuth(), (req: AuthedRequest, res) => {
    const patch = req.body as Partial<UserPreferences>;
    const current = req.user!.preferences || createDefaultPreferences();
    req.user!.preferences = {
      appearance: { ...current.appearance, ...(patch.appearance || {}) },
      experience: { ...current.experience, ...(patch.experience || {}) },
      notifications: {
        ...current.notifications,
        ...(patch.notifications || {}),
        toggles: {
          ...current.notifications.toggles,
          ...(patch.notifications?.toggles || {}),
        },
      },
      appLock: {
        ...current.appLock,
        ...(patch.appLock || {}),
        pinConfigured: Boolean(req.user!.appLockPinHash),
      },
      privacyAndAccess: {
        ...current.privacyAndAccess,
        ...(patch.privacyAndAccess || {}),
      },
      quickNormalMode: {
        ...(current.quickNormalMode || {
          enabled: false,
          lastActiveNav: 'today',
          lastAutoSavedAt: '',
          quickNoteDraft: '',
        }),
        ...(patch.quickNormalMode || {}),
      },
    };
    db.save();
    res.json({ user: db.sanitizeUser(req.user!) });
  });

  app.post('/api/profile/quick-normal-mode', requireAuth(), (req: AuthedRequest, res) => {
    const { enabled, lastActiveNav, quickNoteDraft } = req.body as {
      enabled?: boolean;
      lastActiveNav?: string;
      quickNoteDraft?: string;
    };
    const current = req.user!.preferences || createDefaultPreferences();
    const prevQnm = current.quickNormalMode || {
      enabled: false,
      lastActiveNav: 'today',
      lastAutoSavedAt: '',
      quickNoteDraft: '',
    };
    const savedAt = new Date().toISOString();
    const nextQnm = {
      enabled: typeof enabled === 'boolean' ? enabled : prevQnm.enabled,
      lastActiveNav: lastActiveNav || prevQnm.lastActiveNav || 'today',
      lastAutoSavedAt: savedAt,
      quickNoteDraft:
        typeof quickNoteDraft === 'string' ? quickNoteDraft : prevQnm.quickNoteDraft,
    };
    req.user!.preferences = {
      ...current,
      quickNormalMode: nextQnm,
    };
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: nextQnm.enabled ? 'QUICK_NORMAL_MODE_ON' : 'QUICK_NORMAL_MODE_OFF',
      targetId: req.user!.id,
      details: `Database auto-saved (${nextQnm.lastActiveNav}) at ${savedAt}`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({
      user: db.sanitizeUser(req.user!),
      savedAt,
      quickNormalMode: nextQnm,
    });
  });

  app.post('/api/profile/preferences/reset', requireAuth(), (req: AuthedRequest, res) => {
    const defaults = createDefaultPreferences();
    defaults.appLock.pinConfigured = Boolean(req.user!.appLockPinHash);
    req.user!.preferences = defaults;
    req.user!.language = 'English';
    db.save();
    res.json({ user: db.sanitizeUser(req.user!) });
  });

  app.post('/api/profile/applock/set-pin', requireAuth(), (req: AuthedRequest, res) => {
    const { pin } = req.body as { pin?: string };
    const cleanPin = (pin || '').trim();
    if (!/^\d{4,6}$/.test(cleanPin)) {
      res.status(400).json({ error: 'App PIN must be 4 to 6 numeric digits.' });
      return;
    }
    req.user!.appLockPinHash = hashPassword(cleanPin);
    if (!req.user!.preferences) req.user!.preferences = createDefaultPreferences();
    req.user!.preferences.appLock.pinConfigured = true;
    req.user!.preferences.appLock.enabled = true;
    db.save();
    res.json({ user: db.sanitizeUser(req.user!) });
  });

  app.post('/api/profile/applock/verify-pin', requireAuth(), (req: AuthedRequest, res) => {
    const { pin, failedAttempts } = req.body as { pin?: string; failedAttempts?: number };
    const cleanPin = (pin || '').trim();
    if (!req.user!.appLockPinHash) {
      res.status(400).json({ error: 'App PIN is not configured.' });
      return;
    }
    const ok = verifyPassword(cleanPin, req.user!.appLockPinHash);
    if (!ok) {
      if ((failedAttempts || 0) >= 2) {
        const alert = {
          id: `ALT-${crypto.randomUUID().slice(0, 8)}`,
          severity: 'WARNING' as const,
          title: 'WARNING – Wrong App Lock PIN Attempts',
          message: `Multiple wrong App PIN attempts detected for ${req.user!.id} (${req.user!.name}).`,
          ipAddress: extractClientIp(req),
          targetAccount: req.user!.id,
          device: parseUserAgent(req.headers['user-agent']).deviceType,
          status: 'App Lock Alert',
          actionRequired: 'Review session security',
          source: 'manual' as const,
          acknowledged: false,
          createdAt: new Date().toISOString(),
        };
        db.data.securityAlerts.unshift(alert);
        pushSecurityAlertRealtime(alert);
        db.save();
      }
      res.status(401).json({ verified: false, error: 'Incorrect App PIN.' });
      return;
    }
    res.json({ verified: true });
  });

  // ------------------------------------------------------------------
  // 3. IP SECURITY CENTER & WINDOWS / IPHONE DEVICE CONFIGURATION
  // ------------------------------------------------------------------
  app.get('/api/security/my-ip-history', requireAuth(), (req: AuthedRequest, res) => {
    const records = db.data.ipLoginRecords.filter((r) => r.userId === req.user!.id);
    const alerts = db.data.securityAlerts.filter((a) => a.targetAccount === req.user!.id);
    res.json({
      records,
      alerts,
      deviceConfigs: db.data.deviceConfigs.map((d) => ({
        ...d,
        // Mask other agents' assigned IPs for privacy
        ipAddress:
          d.assignedUserId === req.user!.id || !d.assignedUserId ? d.ipAddress : 'Configured (Restricted)',
      })),
    });
  });

  app.get('/api/security/overview', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    res.json({
      currentIp: extractClientIp(req),
      ipLoginRecords: db.data.ipLoginRecords,
      blockedIps: db.data.blockedIps,
      deviceConfigs: db.data.deviceConfigs,
      securityAlerts: db.data.securityAlerts,
      recoveryAttempts: db.data.recoveryAttempts.map(({ token: _t, ...rest }) => rest),
      auditLogs: db.data.auditLogs.slice(0, 200),
    });
  });

  app.post('/api/security/block-ip', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const { ipAddress, reason, targetAccountContext, deviceContext, deviceType } = req.body as {
      ipAddress?: string;
      reason?: string;
      targetAccountContext?: string;
      deviceContext?: string;
      deviceType?: DevicePlatform | 'All';
    };
    const cleanIp = (ipAddress || '').trim();
    if (!cleanIp) {
      res.status(400).json({ error: 'IP address is required.' });
      return;
    }
    if (db.data.blockedIps.some((b) => b.ipAddress === cleanIp)) {
      res.status(409).json({ error: 'This IP address is already blocked.' });
      return;
    }

    const allowedBlockDevices = new Set<DevicePlatform | 'All'>([
      'All',
      'Windows',
      'iPhone',
      'Android',
      'Other',
    ]);
    const safeDeviceType: DevicePlatform | 'All' =
      deviceType && allowedBlockDevices.has(deviceType) ? deviceType : 'All';

    const blocked: BlockedIp = {
      id: `BLK-${crypto.randomUUID().slice(0, 8)}`,
      ipAddress: cleanIp,
      reason: reason?.trim() || 'Blocked via Admin Security Center',
      blockedBy: req.user!.id,
      blockedAt: new Date().toISOString(),
      targetAccountContext: targetAccountContext?.trim() || 'Manual / Network Review',
      deviceContext: deviceContext?.trim() || 'All Devices',
      deviceType: safeDeviceType,
    };
    db.data.blockedIps.unshift(blocked);
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'IP_BLOCKED',
      targetId: cleanIp,
      details: `Blocked IP ${cleanIp} (${blocked.reason})`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({ blocked });
  });

  app.delete('/api/security/block-ip/:id', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const idx = db.data.blockedIps.findIndex((b) => b.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Blocked IP entry not found.' });
      return;
    }
    const [removed] = db.data.blockedIps.splice(idx, 1);
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'IP_UNBLOCKED',
      targetId: removed.ipAddress,
      details: `Unblocked IP ${removed.ipAddress}`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({ ok: true });
  });

  app.post('/api/security/alerts/:id/acknowledge', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const alert = db.data.securityAlerts.find((a) => a.id === req.params.id);
    if (!alert) {
      res.status(404).json({ error: 'Alert not found.' });
      return;
    }
    alert.acknowledged = true;
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'ALERT_ACKNOWLEDGED',
      targetId: alert.id,
      details: `Acknowledged alert for IP ${alert.ipAddress}`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({ alert });
  });

  app.delete('/api/security/ip-records', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const scopeRaw = String(req.query.scope || 'all');
    const scope: 'all' | 'success' | 'failed' =
      scopeRaw === 'success' ? 'success' : scopeRaw === 'failed' ? 'failed' : 'all';
    const beforeCount = db.data.ipLoginRecords.length;
    if (scope === 'all') {
      db.data.ipLoginRecords = [];
    } else if (scope === 'success') {
      db.data.ipLoginRecords = db.data.ipLoginRecords.filter((r) => !r.success);
    } else {
      db.data.ipLoginRecords = db.data.ipLoginRecords.filter((r) => r.success);
    }
    const cleared = beforeCount - db.data.ipLoginRecords.length;
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'IP_RECORDS_CLEARED',
      targetId: scope.toUpperCase(),
      details: `Admin cleared ${cleared} IP login record(s) (scope: ${scope})`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({ ok: true, cleared, remaining: db.data.ipLoginRecords.length });
  });

  app.delete('/api/security/alerts', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const cleared = db.data.securityAlerts.length;
    db.data.securityAlerts = [];
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'SECURITY_ALERTS_CLEARED',
      targetId: 'ALL',
      details: `Admin cleared ${cleared} security alert(s)`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({ ok: true, cleared });
  });

  // Device IP Configurations (Windows, iPhone, Android, Other)
  app.post('/api/security/device-config', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const { id, platform, ipAddress, deviceLabel, assignedUserId, status, configured } = req.body as {
      id?: string;
      platform: DevicePlatform;
      ipAddress: string;
      deviceLabel: string;
      assignedUserId?: string;
      status?: 'active' | 'blocked';
      configured?: boolean;
    };

    const allowedPlatforms: DevicePlatform[] = ['Windows', 'iPhone', 'Android', 'Other'];
    if (!allowedPlatforms.includes(platform)) {
      res.status(400).json({ error: 'Platform must be Windows, iPhone, Android, or Other.' });
      return;
    }

    let existing = id
      ? db.data.deviceConfigs.find((d) => d.id === id)
      : db.data.deviceConfigs.find((d) => d.platform === platform && !d.configured);

    if (!existing) {
      existing = {
        id: `dev_${platform.toLowerCase()}_${crypto.randomUUID().slice(0, 6)}`,
        platform,
        configured: true,
        ipAddress: (ipAddress || '').trim(),
        deviceLabel: (deviceLabel || '').trim(),
        assignedUserId: assignedUserId || '',
        status: status || 'active',
        updatedAt: new Date().toISOString(),
        updatedBy: req.user!.id,
      };
      db.data.deviceConfigs.push(existing);
    } else {
      existing.configured = configured !== undefined ? configured : Boolean(ipAddress?.trim());
      existing.ipAddress = (ipAddress || '').trim();
      existing.deviceLabel = (deviceLabel || '').trim();
      existing.assignedUserId = assignedUserId || '';
      existing.status = status || 'active';
      existing.updatedAt = new Date().toISOString();
      existing.updatedBy = req.user!.id;
    }

    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'DEVICE_IP_CONFIG_UPDATED',
      targetId: existing.id,
      details: `${platform} device config updated (${existing.ipAddress || 'COMING SOON'}) [${existing.status}]`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({ deviceConfig: existing });
  });

  app.patch('/api/security/device-config/:id/toggle', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const cfg = db.data.deviceConfigs.find((d) => d.id === req.params.id);
    if (!cfg) {
      res.status(404).json({ error: 'Device configuration not found.' });
      return;
    }
    cfg.status = cfg.status === 'active' ? 'blocked' : 'active';
    cfg.updatedAt = new Date().toISOString();
    cfg.updatedBy = req.user!.id;
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: cfg.status === 'blocked' ? 'DEVICE_IP_BLOCKED' : 'DEVICE_IP_UNBLOCKED',
      targetId: cfg.id,
      details: `${cfg.platform} IP ${cfg.ipAddress} marked ${cfg.status}`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({ deviceConfig: cfg });
  });

  app.delete('/api/security/device-config/:id', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const idx = db.data.deviceConfigs.findIndex((d) => d.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Device configuration not found.' });
      return;
    }
    const target = db.data.deviceConfigs[idx];
    if (target.id.endsWith('_default')) {
      target.configured = false;
      target.ipAddress = '';
      target.deviceLabel = '';
      target.assignedUserId = '';
      target.status = 'active';
      target.updatedAt = new Date().toISOString();
      target.updatedBy = req.user!.id;
    } else {
      db.data.deviceConfigs.splice(idx, 1);
    }
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'DEVICE_IP_CONFIG_REMOVED',
      targetId: target.id,
      details: `${target.platform} device IP configuration cleared`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------
  // 4. WORK MANAGEMENT, DAILY CONFIRMATION, PROCESS POPUP & PERMANENT DELETION
  // ------------------------------------------------------------------
  function sortWorksBySchedule(list: WorkRecord[]): WorkRecord[] {
    return [...list].sort((a, b) => {
      const aKey = `${a.workDate || '9999-12-31'}T${a.expectedArrivalTime || '23:59'}`;
      const bKey = `${b.workDate || '9999-12-31'}T${b.expectedArrivalTime || '23:59'}`;
      if (aKey !== bKey) return aKey.localeCompare(bKey);
      return b.createdAt.localeCompare(a.createdAt);
    });
  }

  function deriveWorkStatusFromDate(workDate: string, requested?: WorkStatus | 'AUTO'): WorkStatus {
    if (requested && requested !== 'AUTO' && requested !== 'Completed' && requested !== 'Processing') {
      return requested;
    }
    const { loginDate: today } = getISTDateAndTime();
    const { loginDate: tomorrow } = getISTDateAndTime(new Date(Date.now() + 86400000));
    if (workDate <= today) return 'Today';
    if (workDate === tomorrow) return 'Tomorrow';
    return 'Upcoming';
  }

  function workStatusToTargetPage(status: WorkStatus): string {
    switch (status) {
      case 'Today':
        return 'today';
      case 'Tomorrow':
        return 'tomorrow';
      case 'Upcoming':
        return 'upcoming';
      case 'Processing':
        return 'processing';
      case 'Verification Pending':
        return 'verification_pending';
      case 'Re-submitted':
        return 'resubmitted';
      case 'Rejected':
        return 'rejected';
      case 'Completed':
        return 'completed';
      default:
        return 'pending';
    }
  }

  function syncWorkScheduleStates(): void {
    const { loginDate: today } = getISTDateAndTime();
    const nowIso = new Date().toISOString();
    let changed = false;

    for (const work of db.data.works) {
      if ((work.status === 'Tomorrow' || work.status === 'Upcoming') && work.workDate === today) {
        work.status = 'Today';
        work.updatedAt = nowIso;
        changed = true;
      } else if (
        (work.status === 'Today' || work.status === 'Tomorrow' || work.status === 'Upcoming') &&
        work.workDate < today
      ) {
        work.status = 'Pending';
        work.updatedAt = nowIso;
        db.addAuditLog({
          actorId: 'system',
          actorRole: 'system',
          action: 'WORK_AUTO_ROLLED_TO_PENDING',
          targetId: work.id,
          details: `Work ${work.id} (${work.personName}) scheduled ${work.workDate} automatically moved to Pending.`,
          ipAddress: '127.0.0.1',
        });
        changed = true;
      }
    }

    if (changed) {
      db.save();
    }
  }

  app.get('/api/works', requireAuth(), (req: AuthedRequest, res) => {
    syncWorkScheduleStates();
    const base =
      req.user!.role === 'admin'
        ? db.data.works
        : db.data.works.filter((w) => w.assignedAgentId === req.user!.id);
    res.json({ works: sortWorksBySchedule(base) });
  });

  app.get('/api/works/completed-archive', requireAuth(), (req: AuthedRequest, res) => {
    const entries =
      req.user!.role === 'admin'
        ? db.data.completedArchive
        : db.data.completedArchive.filter(
            (c) => c.assignedAgentId === req.user!.id || c.completedById === req.user!.id
          );
    const sorted = [...entries].sort((a, b) => b.completedAt.localeCompare(a.completedAt));
    res.json({ completedArchive: sorted });
  });

  app.delete('/api/works/completed-archive/:id', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const target = db.data.completedArchive.find((c) => c.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Completed archive record not found.' });
      return;
    }
    db.deleteCompletedArchiveEntry(target.id);
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'COMPLETED_ARCHIVE_ENTRY_REMOVED',
      targetId: target.id,
      details: `Removed completed archive entry ${target.id} (${target.personName}) and compressed photos. User accounts unaffected.`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({ ok: true, removedId: target.id });
  });

  app.post('/api/works', requireAuth(), (req: AuthedRequest, res) => {
    const {
      personName,
      personId,
      workDetails,
      workDate,
      expectedArrivalTime,
      status,
      targetMode,
      agentIds,
      previousRecordId,
      previousRejectedSummary,
      photos,
      serviceCategory,
      updateSubType,
      customServiceType,
      newName,
      newDob,
      fatherName,
      motherName,
      address,
    } = req.body as {
      personName: string;
      personId?: string;
      workDetails?: string;
      workDate: string;
      expectedArrivalTime: string;
      status?: WorkStatus | 'AUTO';
      targetMode?: 'single' | 'multiple' | 'all';
      agentIds?: string[];
      previousRecordId?: string;
      previousRejectedSummary?: string;
      photos?: Array<{ dataUrl: string; caption?: string }>;
      serviceCategory?: WorkServiceCategory;
      updateSubType?: WorkUpdateSubType;
      customServiceType?: string;
      newName?: string;
      newDob?: string;
      fatherName?: string;
      motherName?: string;
      address?: string;
    };

    const validCategories: WorkServiceCategory[] = ['New', 'Update', 'Other'];
    const validUpdateSubTypes: WorkUpdateSubType[] = [
      'Biometric Update',
      'Name Update',
      'Date of Birth Update',
    ];

    const resolvedCategory =
      serviceCategory && validCategories.includes(serviceCategory) ? serviceCategory : undefined;
    const resolvedSubType =
      resolvedCategory === 'Update' && updateSubType && validUpdateSubTypes.includes(updateSubType)
        ? updateSubType
        : undefined;

    if (resolvedCategory === 'Other' && !customServiceType?.trim()) {
      res.status(400).json({
        error: 'Custom service type is required when Other is selected — Reason: Please enter the work/service name manually.',
      });
      return;
    }

    if (resolvedCategory === 'Update' && !resolvedSubType) {
      res.status(400).json({
        error: 'Update sub-type is required — Reason: Select Biometric Update, Name Update, or Date of Birth Update.',
      });
      return;
    }

    const cleanNewName = newName?.trim() || '';
    const cleanNewDob = newDob?.trim() || '';
    const cleanFather = fatherName?.trim() || '';
    const cleanMother = motherName?.trim() || '';
    const cleanAddress = address?.trim() || '';
    const cleanCustomType = customServiceType?.trim() || '';

    if (resolvedCategory === 'New') {
      if (!personName?.trim() || !cleanFather || !cleanMother || !cleanNewDob || !cleanAddress) {
        res.status(400).json({
          error:
            'For New application: Applicant Name, Father Name, Mother Name, Date of Birth, and Address are all required.',
        });
        return;
      }
    }

    if (resolvedCategory === 'Update' && resolvedSubType === 'Date of Birth Update' && !cleanNewDob) {
      res.status(400).json({
        error: 'New Date of Birth is required — Reason: Enter the New Date of Birth for a Date of Birth Update.',
      });
      return;
    }

    const effectivePersonName =
      resolvedCategory === 'Update' && resolvedSubType === 'Name Update'
        ? cleanNewName || personName?.trim() || ''
        : personName?.trim() || '';

    if (!effectivePersonName || !workDate) {
      res.status(400).json({
        error: `${resolvedCategory === 'Update' && resolvedSubType === 'Name Update' ? 'New Name' : 'Applicant Name'} and Work Date are required.`,
      });
      return;
    }

    const summaryLines: string[] = [];
    if (resolvedCategory === 'New') {
      summaryLines.push('Category: New');
    } else if (resolvedCategory === 'Update') {
      summaryLines.push(`Category: Update (${resolvedSubType})`);
    } else if (resolvedCategory === 'Other') {
      summaryLines.push(`Category: Other (${cleanCustomType})`);
    }
    if (cleanNewName) summaryLines.push(`New Name: ${cleanNewName}`);
    if (cleanNewDob) summaryLines.push(`New Date of Birth: ${cleanNewDob}`);
    if (cleanFather) summaryLines.push(`Father Name: ${cleanFather}`);
    if (cleanMother) summaryLines.push(`Mother Name: ${cleanMother}`);
    if (cleanAddress) summaryLines.push(`Address: ${cleanAddress}`);
    if (workDetails?.trim()) summaryLines.push(`Notes: ${workDetails.trim()}`);

    const effectiveWorkDetails =
      workDetails?.trim() || resolvedCategory
        ? summaryLines.join(' | ')
        : '';

    if (!effectiveWorkDetails) {
      res.status(400).json({ error: 'Work Details or Service Category fields are required.' });
      return;
    }

    const effectivePersonId =
      personId?.trim() || `REF-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

    const photoInputs = Array.isArray(photos) ? photos.slice(0, 6) : [];
    const savedPhotoDrafts: Array<{ url: string; caption?: string }> = [];
    try {
      for (const item of photoInputs) {
        if (item?.dataUrl && typeof item.dataUrl === 'string') {
          const url = db.saveUploadedPhoto(item.dataUrl, 'work_detail');
          savedPhotoDrafts.push({
            url,
            caption: item.caption ? String(item.caption).trim().slice(0, 140) : undefined,
          });
        }
      }
    } catch (err) {
      for (const s of savedPhotoDrafts) db.deleteUploadedFile(s.url);
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid photo upload.',
      });
      return;
    }

    if ((req.user!.role === 'agent' || resolvedCategory) && savedPhotoDrafts.length === 0) {
      res.status(400).json({
        error:
          'Photo upload is required — Reason: Please upload or capture at least 1 photo before submitting.',
      });
      return;
    }

    const isAgentCaller = req.user!.role === 'agent';
    const activeAgents = db.data.users.filter((u) => u.role === 'agent' && u.status === 'active');
    const activeAdmins = db.data.users.filter((u) => u.role === 'admin' && u.status === 'active');
    let targets: StoredUser[] = [];
    if (isAgentCaller) {
      targets = [req.user!];
    } else if (targetMode === 'all') {
      targets = activeAgents;
    } else if (Array.isArray(agentIds) && agentIds.length > 0) {
      const assignablePool = [...activeAgents, ...activeAdmins];
      targets = assignablePool.filter((a) => agentIds.includes(a.id));
    }

    if (targets.length === 0) {
      for (const s of savedPhotoDrafts) db.deleteUploadedFile(s.url);
      res.status(400).json({
        error:
          'Select at least one active Agent (or assign to Admin) — unassigned work items are disabled.',
      });
      return;
    }

    const resolvedStatus = isAgentCaller
      ? deriveWorkStatusFromDate(
          workDate,
          status && ['AUTO', 'Today', 'Tomorrow', 'Upcoming', 'Pending', 'Verification Pending'].includes(status)
            ? status
            : 'AUTO'
        )
      : deriveWorkStatusFromDate(workDate, status);

    const { loginDate: today } = getISTDateAndTime();
    const nowIso = new Date().toISOString();
    const created: WorkRecord[] = [];

    const buildDetailPhotos = (workId: string) =>
      savedPhotoDrafts.map((p, idx) => ({
        id: `WPH-${workId}-${idx + 1}-${crypto.randomUUID().slice(0, 4)}`,
        url: p.url,
        caption: p.caption,
        uploadedById: req.user!.id,
        uploadedByName: req.user!.name,
        uploadedAt: nowIso,
      }));

    for (const agent of targets) {
      const id = db.nextWorkId();
      const work: WorkRecord = {
        id,
        personName: effectivePersonName,
        personId: effectivePersonId,
        serviceCategory: resolvedCategory,
        updateSubType: resolvedSubType,
        customServiceType: cleanCustomType || undefined,
        newName: cleanNewName || undefined,
        newDob: cleanNewDob || undefined,
        fatherName: cleanFather || undefined,
        motherName: cleanMother || undefined,
        address: cleanAddress || undefined,
        assignedAgentId: agent.id,
        assignedAgentName: agent.name,
        submittedById: req.user!.id,
        submittedByName: req.user!.name,
        submittedByRole: req.user!.role,
        workDetails: effectiveWorkDetails,
        assignedDate: today,
        workDate,
        expectedArrivalTime: expectedArrivalTime || '10:30',
        status: resolvedStatus,
        previousRecordId: previousRecordId?.trim() || undefined,
        previousRejectedSummary: previousRejectedSummary?.trim() || undefined,
        dateHistory: [{ date: workDate, changedAt: nowIso, changedBy: req.user!.id }],
        dailyConfirmations: 0,
        lastConfirmedDate: '',
        unresolved: false,
        detailPhotos: buildDetailPhotos(id),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.data.works.unshift(work);
      created.push(work);

      if (isAgentCaller) {
        const admins = db.data.users.filter((u) => u.role === 'admin');
        for (const admin of admins) {
          const notif = db.addNotification({
            userId: admin.id,
            title: `Agent Sent Work Details (${work.id})`,
            message: `${req.user!.name} (${req.user!.id}) sent work for ${work.personName} · Scheduled ${work.workDate} ${work.expectedArrivalTime}`,
            type: 'work',
            targetPage: workStatusToTargetPage(work.status),
          });
          pushNotificationRealtime(notif);
        }
      } else if (agent.id !== req.user!.id) {
        const notif = db.addNotification({
          userId: agent.id,
          title: `New Work Assigned (${work.id})`,
          message: `${work.personName} · ${work.workDate} ${work.expectedArrivalTime}`,
          type: 'work',
          targetPage: workStatusToTargetPage(work.status),
        });
        pushNotificationRealtime(notif);
      }
    }

    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: isAgentCaller ? 'AGENT_WORK_SUBMITTED' : 'WORK_ASSIGNED',
      targetId: created.map((c) => c.id).join(', '),
      details: `${isAgentCaller ? 'Agent submitted' : 'Admin assigned'} ${created.length} work item(s) for ${personName} (${workDate} ${expectedArrivalTime || '10:00'}, ${savedPhotoDrafts.length} photo(s))`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({ works: created });
  });

  app.post('/api/works/:id/photos', requireAuth(), (req: AuthedRequest, res) => {
    const work = db.data.works.find((w) => w.id === req.params.id);
    if (!work) {
      res.status(404).json({ error: 'Work record not found.' });
      return;
    }
    if (req.user!.role === 'agent' && work.assignedAgentId !== req.user!.id) {
      res.status(403).json({ error: 'Access denied to this work record.' });
      return;
    }

    const { photos } = req.body as {
      photos?: Array<{ dataUrl: string; caption?: string }>;
    };
    if (!Array.isArray(photos) || photos.length === 0) {
      res.status(400).json({ error: 'Select at least one photo to attach.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const added: NonNullable<WorkRecord['detailPhotos']> = [];
    try {
      for (const item of photos.slice(0, 6)) {
        if (!item?.dataUrl) continue;
        const url = db.saveUploadedPhoto(item.dataUrl, `detail_${work.id}`);
        added.push({
          id: `WPH-${work.id}-${crypto.randomUUID().slice(0, 6)}`,
          url,
          caption: item.caption ? String(item.caption).trim().slice(0, 140) : undefined,
          uploadedById: req.user!.id,
          uploadedByName: req.user!.name,
          uploadedAt: nowIso,
        });
      }
    } catch (err) {
      for (const p of added) db.deleteUploadedFile(p.url);
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid photo format.',
      });
      return;
    }

    if (added.length === 0) {
      res.status(400).json({ error: 'No valid photo data provided.' });
      return;
    }

    work.detailPhotos = [...(work.detailPhotos || []), ...added];
    work.updatedAt = nowIso;

    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'WORK_PHOTO_ATTACHED',
      targetId: work.id,
      details: `Attached ${added.length} detail photo(s) to ${work.id}`,
      ipAddress: extractClientIp(req),
    });

    if (req.user!.role === 'agent') {
      const admins = db.data.users.filter((u) => u.role === 'admin');
      for (const admin of admins) {
        const notif = db.addNotification({
          userId: admin.id,
          title: `Work Photo Added (${work.id})`,
          message: `${req.user!.name} attached ${added.length} photo(s) to ${work.personName}`,
          type: 'work',
          targetPage: workStatusToTargetPage(work.status),
        });
        pushNotificationRealtime(notif);
      }
    }

    db.save();
    res.json({ work });
  });

  app.post('/api/works/:id/verification-decision', requireAuth(), (req: AuthedRequest, res) => {
    const work = db.data.works.find((w) => w.id === req.params.id);
    if (!work) {
      res.status(404).json({ error: 'Work record not found.' });
      return;
    }

    if (req.user!.role === 'agent' && work.assignedAgentId !== req.user!.id) {
      res.status(403).json({ error: 'Access denied to this work record.' });
      return;
    }

    const { decision, note, compressedPhotos, deleteSlipAfterMatch } = req.body as {
      decision?: 'Rejected' | 'Processing' | 'Processed' | 'NOTE_ONLY';
      note?: string;
      compressedPhotos?: Array<{ dataUrl: string; caption?: string }>;
      deleteSlipAfterMatch?: boolean;
    };

    if (!decision || !['Rejected', 'Processing', 'Processed', 'NOTE_ONLY'].includes(decision)) {
      res.status(400).json({ error: 'Invalid verification decision option.' });
      return;
    }

    const rawNote = (note || '').trim().slice(0, 600);
    if (decision !== 'Processed' && !rawNote) {
      res.status(400).json({
        error:
          decision === 'Rejected'
            ? 'Please write a Rejection Reason (type TR for Technical Reason).'
            : 'Please write what is currently happening before submitting this decision.',
      });
      return;
    }

    const cleanNote =
      decision === 'Rejected'
        ? resolveRejectionReason(rawNote).text
        : decision === 'Processed'
          ? resolveCompletedReason(rawNote)
          : rawNote;

    if (decision !== 'NOTE_ONLY' && req.user!.role === 'agent' && !req.user!.canEditWorkStatus) {
      res.status(403).json({ error: 'Administrator permission required to change work status.' });
      return;
    }

    const nowIso = new Date().toISOString();
    if (!Array.isArray(work.verificationHistory)) {
      work.verificationHistory = [];
    }

    if (decision === 'NOTE_ONLY') {
      work.verificationNote = cleanNote;
      work.verificationUpdatedAt = nowIso;
      work.verificationHistory.unshift({
        note: cleanNote,
        decision: 'Note Saved',
        byId: req.user!.id,
        byName: req.user!.name,
        at: nowIso,
      });
      work.updatedAt = nowIso;
      db.addAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'WORK_VERIFICATION_NOTE_SAVED',
        targetId: work.id,
        details: `Updated current progress note on ${work.id}: ${cleanNote}`,
        ipAddress: extractClientIp(req),
      });
      db.save();
      res.json({ work });
      return;
    }

    if (decision === 'Processed') {
      const workId = work.id;
      const personName = work.personName;
      const assignedAgentId = work.assignedAgentId;
      work.verificationNote = cleanNote;
      work.verificationUpdatedAt = nowIso;
      work.verificationHistory.unshift({
        note: cleanNote,
        decision: 'Processed',
        byId: req.user!.id,
        byName: req.user!.name,
        at: nowIso,
      });

      const { entry } = db.archiveAndCompleteWork({
        work,
        completedById: req.user!.id,
        completedByName: req.user!.name,
        verificationNote: cleanNote,
        compressedPhotos,
        deleteSlipAfterMatch: Boolean(deleteSlipAfterMatch),
      });

      db.addAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'WORK_COMPLETED_ARCHIVED_COMPRESSED',
        targetId: workId,
        details: `Completed ${workId} (${personName}). Stored name & ${entry.compressedPhotos.length} compressed photo(s) in Completed Archive (${entry.id}); removed raw work files. User accounts untouched.`,
        ipAddress: extractClientIp(req),
      });

      if (assignedAgentId && assignedAgentId !== 'UNASSIGNED' && assignedAgentId !== req.user!.id) {
        const notif = db.addNotification({
          userId: assignedAgentId,
          title: `Work Completed (${workId})`,
          message: `${personName} stored in Completed Archive with compressed photo(s). Reason: ${cleanNote}`,
          type: 'work',
          targetPage: 'completed',
        });
        pushNotificationRealtime(notif);
      }

      res.json({
        completedAndArchived: true,
        deletedWorkId: workId,
        archiveEntry: entry,
      });
      return;
    }

    // 'Rejected' or 'Processing' (Validation hold)
    work.verificationNote = cleanNote;
    if (decision === 'Rejected') {
      work.rejectionReason = cleanNote;
    }
    work.verificationUpdatedAt = nowIso;
    work.verificationHistory.unshift({
      note: cleanNote,
      decision,
      byId: req.user!.id,
      byName: req.user!.name,
      at: nowIso,
    });
    work.status = decision;
    work.updatedAt = nowIso;

    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: decision === 'Rejected' ? 'WORK_VERIFICATION_REJECTED' : 'WORK_VERIFICATION_PROCESSING',
      targetId: work.id,
      details: `${work.id} (${work.personName}) moved to ${decision}. Reason: ${cleanNote}`,
      ipAddress: extractClientIp(req),
    });

    if (work.assignedAgentId && work.assignedAgentId !== 'UNASSIGNED' && work.assignedAgentId !== req.user!.id) {
      const notif = db.addNotification({
        userId: work.assignedAgentId,
        title: `Verification Update: ${decision} (${work.id})`,
        message: `${work.personName} moved to ${decision} — ${cleanNote}`,
        type: 'work',
        targetPage: workStatusToTargetPage(decision),
      });
      pushNotificationRealtime(notif);
    }

    db.save();
    res.json({ work });
  });

  app.patch('/api/works/:id', requireAuth(), (req: AuthedRequest, res) => {
    const work = db.data.works.find((w) => w.id === req.params.id);
    if (!work) {
      res.status(404).json({ error: 'Work record not found.' });
      return;
    }

    if (req.user!.role === 'agent') {
      if (work.assignedAgentId !== req.user!.id) {
        res.status(403).json({ error: 'Access denied to this work record.' });
        return;
      }
      if (!req.user!.canEditWorkStatus) {
        res.status(403).json({ error: 'Administrator permission required to change work status.' });
        return;
      }
    }

    const {
      status,
      workDate,
      expectedArrivalTime,
      workDetails,
      confirmWord,
      verificationNote,
      rejectionReason,
      compressedPhotos,
      deleteSlipAfterMatch,
    } = req.body as {
      status?: WorkStatus;
      workDate?: string;
      expectedArrivalTime?: string;
      workDetails?: string;
      confirmWord?: string;
      verificationNote?: string;
      rejectionReason?: string;
      compressedPhotos?: Array<{ dataUrl: string; caption?: string }>;
      deleteSlipAfterMatch?: boolean;
    };

    // Processing requires exact word PROCESS (§10) when invoked from status selector
    if (status === 'Processing' && confirmWord !== 'PROCESS') {
      res.status(400).json({
        error: 'Confirmation failed: Type the exact word PROCESS to switch status to Processing.',
      });
      return;
    }

    // Rejected requires a written reason (type TR for Technical Reason)
    const incomingRejectRaw = (rejectionReason || verificationNote || '').trim();
    if (status === 'Rejected') {
      const candidateReason = incomingRejectRaw || (work.rejectionReason || work.verificationNote || '').trim();
      if (!candidateReason) {
        res.status(400).json({
          error: 'Rejection reason is required when marking work as Rejected (type TR for Technical Reason).',
        });
        return;
      }
    }

    // Completed Work stores Person Name + Compressed Photos into Completed Archive and clears active work & heavy raw files (NEVER deletes user accounts)
    if (status === 'Completed') {
      const deletedId = work.id;
      const personName = work.personName;
      const completedNote = resolveCompletedReason(verificationNote || work.verificationNote);
      const { entry } = db.archiveAndCompleteWork({
        work,
        completedById: req.user!.id,
        completedByName: req.user!.name,
        verificationNote: completedNote,
        compressedPhotos,
        deleteSlipAfterMatch: Boolean(deleteSlipAfterMatch),
      });
      db.addAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'WORK_COMPLETED_ARCHIVED_COMPRESSED',
        targetId: deletedId,
        details: `Completed ${deletedId} (${personName}): stored name & ${entry.compressedPhotos.length} compressed photo(s) in ${entry.id}, cleared heavy raw files. Accounts unaffected.`,
        ipAddress: extractClientIp(req),
      });
      res.json({
        permanentlyDeleted: true,
        completedAndArchived: true,
        deletedId,
        archiveEntry: entry,
      });
      return;
    }

    if (workDate && workDate !== work.workDate) {
      work.dateHistory.push({
        date: workDate,
        changedAt: new Date().toISOString(),
        changedBy: req.user!.id,
      });
      work.workDate = workDate;
    }
    if (expectedArrivalTime) work.expectedArrivalTime = expectedArrivalTime;
    if (workDetails) work.workDetails = workDetails;
    if (status === 'Rejected' || (typeof rejectionReason === 'string' && rejectionReason.trim())) {
      const rawReason = incomingRejectRaw || (work.rejectionReason || work.verificationNote || '').trim();
      const resolved = resolveRejectionReason(rawReason.slice(0, 600));
      work.rejectionReason = resolved.text;
      work.verificationNote = resolved.text;
      work.verificationUpdatedAt = new Date().toISOString();
      if (!Array.isArray(work.verificationHistory)) {
        work.verificationHistory = [];
      }
      work.verificationHistory.unshift({
        note: resolved.text,
        decision: 'Rejected',
        byId: req.user!.id,
        byName: req.user!.name,
        at: work.verificationUpdatedAt,
      });
    } else if (typeof verificationNote === 'string' && verificationNote.trim()) {
      work.verificationNote = verificationNote.trim().slice(0, 600);
      work.verificationUpdatedAt = new Date().toISOString();
    }
    if (status) work.status = status;
    work.updatedAt = new Date().toISOString();

    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'WORK_STATUS_UPDATED',
      targetId: work.id,
      details: `Updated ${work.id} -> ${work.status}${work.rejectionReason ? ` (Reason: ${work.rejectionReason})` : ''}`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({ work });
  });

  app.post('/api/works/:id/daily-confirm', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const work = db.data.works.find((w) => w.id === req.params.id);
    if (!work) {
      res.status(404).json({ error: 'Work record not found.' });
      return;
    }
    const { status, confirmWord, compressedPhotos, verificationNote } = req.body as {
      status: WorkStatus;
      confirmWord?: string;
      compressedPhotos?: Array<{ dataUrl: string; caption?: string }>;
      verificationNote?: string;
    };
    if (status === 'Processing' && confirmWord !== 'PROCESS') {
      res.status(400).json({ error: 'Type exact word PROCESS to confirm Processing status.' });
      return;
    }
    if (status === 'Completed') {
      const workId = work.id;
      const personName = work.personName;
      const { entry } = db.archiveAndCompleteWork({
        work,
        completedById: req.user!.id,
        completedByName: req.user!.name,
        verificationNote,
        compressedPhotos,
      });
      db.addAuditLog({
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'WORK_COMPLETED_ARCHIVED_COMPRESSED',
        targetId: workId,
        details: `Daily confirmation Completed ${workId} (${personName}) -> stored name & ${entry.compressedPhotos.length} compressed photo(s) in ${entry.id}. Accounts unaffected.`,
        ipAddress: extractClientIp(req),
      });
      res.json({
        permanentlyDeleted: true,
        completedAndArchived: true,
        deletedId: workId,
        archiveEntry: entry,
      });
      return;
    }

    const { loginDate: today } = getISTDateAndTime();
    work.status = status;
    work.dailyConfirmations += 1;
    work.lastConfirmedDate = today;
    if (work.dailyConfirmations >= 7) {
      work.unresolved = true;
    }
    work.updatedAt = new Date().toISOString();
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'DAILY_STATUS_CONFIRMED',
      targetId: work.id,
      details: `Day ${work.dailyConfirmations}/7 confirmed as ${work.status}${work.unresolved ? ' (UNRESOLVED)' : ''}`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({ work });
  });

  app.post('/api/works/:id/photo-match', requireAuth(), async (req: AuthedRequest, res) => {
    const work = db.data.works.find((w) => w.id === req.params.id);
    if (!work) {
      res.status(404).json({ error: 'Work record not found.' });
      return;
    }
    if (req.user!.role === 'agent' && work.assignedAgentId !== req.user!.id) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const { referenceImage, capturedImage, bwImage } = req.body as {
      referenceImage?: string;
      capturedImage?: string;
      bwImage?: string;
    };
    if (!referenceImage || !capturedImage) {
      res.status(400).json({ error: 'Both reference and captured images are required.' });
      return;
    }
    try {
      const result = await analyzePhotoMatch(referenceImage, capturedImage);
      const originalUrl = db.saveUploadedPhoto(capturedImage, `orig_${work.id}`);
      const bwUrl = bwImage ? db.saveUploadedPhoto(bwImage, `bw_${work.id}`) : originalUrl;

      // Delete old attached photos if replacing
      db.deleteUploadedFile(work.photoOriginalUrl);
      db.deleteUploadedFile(work.photoBwUrl);

      work.photoOriginalUrl = originalUrl;
      work.photoBwUrl = bwUrl;
      work.photoMatchResult = result.manualReviewRequired
        ? 'Pending Review'
        : result.matched
          ? 'Matched'
          : 'Not Matched';
      work.photoMatchConfidence = result.confidence;
      work.photoMatchNotes = `${result.analysis} (Note: AI matching alone is not final identity proof.)`;
      work.updatedAt = new Date().toISOString();
      db.save();
      res.json({ work, match: result });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'AI photo matching failed.',
      });
    }
  });

  // ------------------------------------------------------------------
  // 5B. ADMIN WORK SELECTION + 5:00 PM IST EID/SID SLIP WINDOW & OCR AUTO-MATCH
  // ------------------------------------------------------------------
  const getSlipWindowStatus = (): SlipWindowStatus => {
    const now = new Date();
    const { loginDate, loginTime } = getISTDateAndTime(now);
    const istHourStr = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      hour12: false,
    }).format(now);
    const istHour = Number(istHourStr) || 0;
    const isAfter5Pm = istHour >= 17;
    const manualOverrideOpen = Boolean(db.data.slipWindowManualOpen);
    return {
      istTime: loginTime,
      istDate: loginDate,
      istHour,
      isAfter5Pm,
      manualOverrideOpen,
      isOpen: isAfter5Pm || manualOverrideOpen,
      opensAtLabel: '5:00 PM IST',
    };
  };

  const normalizePersonName = (raw: string): string => {
    return raw
      .toLowerCase()
      .replace(/\b(mr|mrs|ms|shri|smt|kumari|km|dr|late|s\/o|d\/o|w\/o|c\/o)\b\.?/gi, ' ')
      .replace(/[^a-z0-9\u0900-\u097f\u0980-\u09ff\s]/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const levenshteinDist = (a: string, b: string): number => {
    const m = a.length;
    const n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;
    const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      let prev = dp[0];
      dp[0] = i;
      for (let j = 1; j <= n; j++) {
        const temp = dp[j];
        dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
        prev = temp;
      }
    }
    return dp[n];
  };

  const matchSlipToWork = (
    detectedName: string,
    eidNumber: string,
    sidNumber: string,
    worksPool: WorkRecord[]
  ): { workId: string; confidence: number; reason: string } => {
    if (worksPool.length === 0) {
      return { workId: '', confidence: 0, reason: 'No active work records' };
    }

    const cleanEid = eidNumber.replace(/\D/g, '');
    const cleanSid = sidNumber.trim().toLowerCase();
    const normDetected = normalizePersonName(detectedName);
    const detectedTokens = normDetected ? normDetected.split(' ').filter(Boolean) : [];

    let bestWork: WorkRecord | null = null;
    let bestScore = 0;
    let bestReason = 'No strong name match found';

    for (const w of worksPool) {
      let score = 0;
      let reason = '';

      if (cleanEid && w.eidNumber && w.eidNumber.replace(/\D/g, '') === cleanEid) {
        score = 99;
        reason = 'Exact EID number match';
      } else if (cleanSid && w.sidNumber && w.sidNumber.trim().toLowerCase() === cleanSid) {
        score = 99;
        reason = 'Exact SID number match';
      } else if (normDetected) {
        const normTarget = normalizePersonName(w.personName);
        if (!normTarget) continue;

        if (normTarget === normDetected) {
          score = 98;
          reason = 'Exact name match';
        } else if (normTarget.includes(normDetected) || normDetected.includes(normTarget)) {
          const ratio = Math.min(normDetected.length, normTarget.length) / Math.max(normDetected.length, normTarget.length);
          score = Math.round(78 + ratio * 18);
          reason = 'Full substring name match';
        } else {
          const targetTokens = normTarget.split(' ').filter(Boolean);
          let tokenHits = 0;
          for (const dt of detectedTokens) {
            if (
              targetTokens.some(
                (tt) =>
                  tt === dt ||
                  (tt.length >= 3 && dt.length >= 3 && (tt.startsWith(dt) || dt.startsWith(tt) || levenshteinDist(dt, tt) <= 1))
              )
            ) {
              tokenHits++;
            }
          }
          const maxTokens = Math.max(detectedTokens.length, targetTokens.length, 1);
          const tokenScore = (tokenHits / maxTokens) * 85;
          const dist = levenshteinDist(normDetected, normTarget);
          const editRatio = 1 - dist / Math.max(normDetected.length, normTarget.length, 1);
          const editScore = Math.max(0, editRatio * 82);
          score = Math.round(Math.max(tokenScore, editScore));
          if (tokenHits > 0) {
            reason = `Matched ${tokenHits}/${maxTokens} name word(s)`;
          } else if (score >= 45) {
            reason = 'Fuzzy spelling similarity';
          }
        }
      }

      // Tie-breaker bonus for Admin-selected / Processing work
      if (score >= 45 && (w.adminSelectedForWork || w.status === 'Processing' || w.status === 'Verification Pending')) {
        score = Math.min(99, score + 3);
      }

      if (score > bestScore) {
        bestScore = score;
        bestWork = w;
        bestReason = reason || 'Matched work record';
      }
    }

    if (!bestWork || bestScore < 40) {
      return { workId: '', confidence: bestScore, reason: 'Low confidence — please pick person manually' };
    }
    return { workId: bestWork.id, confidence: bestScore, reason: bestReason };
  };

  app.get('/api/works/slip-window/status', requireAuth(), (_req: AuthedRequest, res) => {
    res.json(getSlipWindowStatus());
  });

  app.post('/api/works/slip-window/toggle', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const { manualOverrideOpen } = req.body as { manualOverrideOpen?: boolean };
    db.data.slipWindowManualOpen =
      typeof manualOverrideOpen === 'boolean' ? manualOverrideOpen : !db.data.slipWindowManualOpen;
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'SLIP_WINDOW_TOGGLED',
      targetId: 'SLIP_WINDOW_5PM',
      details: `Admin set 5:00 PM EID/SID Slip Window manual override to ${db.data.slipWindowManualOpen ? 'OPEN' : 'AUTO (5:00 PM IST)'}`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    broadcastAll({ type: 'work_refresh' });
    res.json(getSlipWindowStatus());
  });

  app.post('/api/works/:id/select-for-work', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const work = db.data.works.find((w) => w.id === req.params.id);
    if (!work) {
      res.status(404).json({ error: 'Work record not found.' });
      return;
    }
    const { selected, moveToProcessing } = req.body as {
      selected?: boolean;
      moveToProcessing?: boolean;
    };
    const nextSelected = typeof selected === 'boolean' ? selected : !work.adminSelectedForWork;
    const nowIso = new Date().toISOString();
    work.adminSelectedForWork = nextSelected;
    work.adminSelectedAt = nextSelected ? nowIso : undefined;
    work.adminSelectedByName = nextSelected ? req.user!.name : undefined;
    if (nextSelected && moveToProcessing && work.status !== 'Completed') {
      work.status = 'Processing';
    }
    work.updatedAt = nowIso;

    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: nextSelected ? 'WORK_SELECTED_FOR_5PM_PROCESSING' : 'WORK_UNSELECTED_FOR_5PM_PROCESSING',
      targetId: work.id,
      details: `${nextSelected ? 'Selected' : 'Unselected'} ${work.personName} (${work.id}) for Admin work & 5:00 PM EID/SID slip queue`,
      ipAddress: extractClientIp(req),
    });

    if (nextSelected && work.assignedAgentId && work.assignedAgentId !== req.user!.id) {
      const notif = db.addNotification({
        userId: work.assignedAgentId,
        title: `Admin Selected Work (${work.id})`,
        message: `${work.personName} is selected for processing. EID/SID & slip photo will be available after 5:00 PM IST.`,
        type: 'work',
        targetPage: 'eid_slips',
      });
      pushNotificationRealtime(notif);
    }

    db.save();
    res.json({ work });
  });

  app.post('/api/works/:id/slip', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const windowStatus = getSlipWindowStatus();
    if (!windowStatus.isOpen) {
      res.status(403).json({
        error: `5:00 PM IST EID/SID Slip Window is currently locked (IST time: ${windowStatus.istTime}). Open it manually or return at 5:00 PM IST.`,
      });
      return;
    }

    const work = db.data.works.find((w) => w.id === req.params.id);
    if (!work) {
      res.status(404).json({ error: 'Work record not found.' });
      return;
    }

    const { eidNumber, sidNumber, slipDate, slipTime, slipPhotoDataUrl } = req.body as {
      eidNumber?: string;
      sidNumber?: string;
      slipDate?: string;
      slipTime?: string;
      slipPhotoDataUrl?: string;
    };

    const cleanEid = String(eidNumber || '').trim().slice(0, 64);
    const cleanSid = String(sidNumber || '').trim().slice(0, 64);
    const cleanDate = String(slipDate || windowStatus.istDate).trim().slice(0, 32);
    const cleanTime = String(slipTime || windowStatus.istTime.slice(0, 5)).trim().slice(0, 32);

    if (!cleanEid && !cleanSid) {
      res.status(400).json({ error: 'Enter EID Number or SID Number.' });
      return;
    }

    if (slipPhotoDataUrl && typeof slipPhotoDataUrl === 'string' && slipPhotoDataUrl.startsWith('data:')) {
      try {
        const newUrl = db.saveUploadedPhoto(slipPhotoDataUrl, `slip_${work.id}`);
        db.deleteUploadedFile(work.slipPhotoUrl);
        work.slipPhotoUrl = newUrl;
        work.slipPhotoDeletedAfterMatch = false;
        work.slipMatchedVerified = false;
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Invalid slip photo format.',
        });
        return;
      }
    }

    const nowIso = new Date().toISOString();
    work.eidNumber = cleanEid || work.eidNumber;
    work.sidNumber = cleanSid || work.sidNumber;
    work.slipDate = cleanDate;
    work.slipTime = cleanTime;
    work.slipUploadedAt = nowIso;
    work.slipUploadedById = req.user!.id;
    work.slipUploadedByName = req.user!.name;
    work.adminSelectedForWork = true;
    work.updatedAt = nowIso;

    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'WORK_EID_SID_SLIP_UPLOADED',
      targetId: work.id,
      details: `Saved EID/SID (${work.eidNumber || '-'} / ${work.sidNumber || '-'}) · ${cleanDate} ${cleanTime} for ${work.personName}`,
      ipAddress: extractClientIp(req),
    });

    if (work.assignedAgentId && work.assignedAgentId !== req.user!.id) {
      const notif = db.addNotification({
        userId: work.assignedAgentId,
        title: `EID/SID & Slip Ready (${work.id})`,
        message: `${work.personName} · EID: ${work.eidNumber || '—'} · SID: ${work.sidNumber || '—'} (${cleanDate} ${cleanTime})`,
        type: 'work',
        targetPage: 'eid_slips',
      });
      pushNotificationRealtime(notif);
    }

    db.save();
    broadcastAll({ type: 'work_refresh' });
    res.json({ work, storageStats: db.getSlipStorageStats() });
  });

  app.get('/api/works/slips/storage-stats', requireAuth(), (_req: AuthedRequest, res) => {
    res.json(db.getSlipStorageStats());
  });

  app.get('/api/settings/storage', requireAuth(), (_req: AuthedRequest, res) => {
    res.json(db.getDetailedStorageReport());
  });

  app.get('/api/admin/storage/items', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const rawCat = String(req.query.category || '').trim() as StorageCategoryKey;
    const validCats: StorageCategoryKey[] = [
      'slips',
      'work_photos',
      'completed_archive',
      'file_manager',
      'notices_tutorials',
      'database',
    ];
    const filterCat = validCats.includes(rawCat) ? rawCat : undefined;
    res.json({ items: db.getStorageCategoryItems(filterCat) });
  });

  app.post('/api/admin/storage/cleanup', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const { mode, categories, fileNames } = req.body as {
      mode?: 'clear_all' | 'selected_categories' | 'selected_files';
      categories?: StorageCategoryKey[];
      fileNames?: string[];
    };
    if (mode !== 'clear_all' && mode !== 'selected_categories' && mode !== 'selected_files') {
      res.status(400).json({ error: 'Invalid cleanup mode.' });
      return;
    }
    const result = db.cleanupStorage({ mode, categories, fileNames });
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'STORAGE_CLEANUP',
      targetId: mode,
      details: `Storage cleanup (${mode}): removed ${result.deletedFiles} file(s), freed ${result.freedBytes} bytes.`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    broadcastAll({ type: 'work_refresh' });
    res.json(result);
  });

  app.post('/api/works/:id/slip/match-and-delete', requireAuth(), (req: AuthedRequest, res) => {
    if (req.user!.role !== 'admin') {
      res.status(403).json({
        error: 'Agents cannot permanently delete slip photos. Only Admin can delete permanently.',
      });
      return;
    }

    const work = db.data.works.find((w) => w.id === req.params.id);
    if (!work) {
      res.status(404).json({ error: 'Work record not found.' });
      return;
    }

    const nowIso = new Date().toISOString();
    if (work.slipPhotoUrl) {
      db.deleteUploadedFile(work.slipPhotoUrl);
      work.slipPhotoUrl = undefined;
    }
    work.slipMatchedVerified = true;
    work.slipMatchedAt = nowIso;
    work.slipMatchedByName = req.user!.name;
    work.slipPhotoDeletedAfterMatch = true;
    work.updatedAt = nowIso;

    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'SLIP_MATCHED_AND_DELETED',
      targetId: work.id,
      details: `Matched slip for ${work.personName} (${work.id}) [EID: ${work.eidNumber || '-'} / SID: ${work.sidNumber || '-'}] and deleted slip photo file to free storage.`,
      ipAddress: extractClientIp(req),
    });

    if (work.assignedAgentId && work.assignedAgentId !== req.user!.id) {
      const notif = db.addNotification({
        userId: work.assignedAgentId,
        title: `Slip Matched & Cleared (${work.id})`,
        message: `${work.personName} · EID/SID verified by ${req.user!.name} and slip image removed to save storage.`,
        type: 'work',
        targetPage: 'eid_slips',
      });
      pushNotificationRealtime(notif);
    }

    db.save();
    broadcastAll({ type: 'work_refresh' });
    res.json({ work, storageStats: db.getSlipStorageStats() });
  });

  app.post('/api/works/slips/match-delete-bulk', requireAuth(), (req: AuthedRequest, res) => {
    if (req.user!.role !== 'admin') {
      res.status(403).json({
        error: 'Agents cannot permanently delete slip photos. Only Admin can delete permanently.',
      });
      return;
    }
    const { workIds } = req.body as { workIds?: string[] };
    const targetIds = Array.isArray(workIds) && workIds.length > 0 ? new Set(workIds) : null;
    const nowIso = new Date().toISOString();
    let deletedCount = 0;

    for (const work of db.data.works) {
      if (!work.slipPhotoUrl) continue;
      if (targetIds && !targetIds.has(work.id)) continue;

      db.deleteUploadedFile(work.slipPhotoUrl);
      work.slipPhotoUrl = undefined;
      work.slipMatchedVerified = true;
      work.slipMatchedAt = nowIso;
      work.slipMatchedByName = req.user!.name;
      work.slipPhotoDeletedAfterMatch = true;
      work.updatedAt = nowIso;
      deletedCount += 1;
    }

    if (deletedCount > 0) {
      db.addAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'SLIPS_BULK_MATCHED_AND_DELETED',
        targetId: 'BULK_SLIPS',
        details: `Processor ${req.user!.name} matched & deleted ${deletedCount} slip photo file(s) while preserving EID/SID records.`,
        ipAddress: extractClientIp(req),
      });
      db.save();
      broadcastAll({ type: 'work_refresh' });
    }

    res.json({ deletedCount, storageStats: db.getSlipStorageStats() });
  });

  app.post('/api/works/slips/ocr-analyze', requireAuth(), requireAdmin, async (req: AuthedRequest, res) => {
    const { images } = req.body as { images?: string[] };
    if (!Array.isArray(images) || images.length === 0) {
      res.status(400).json({ error: 'Upload at least 1 acknowledgement slip image.' });
      return;
    }

    try {
      const parsedResults = await parseAcknowledgementSlipsWithAi(images);
      const { loginDate: defaultDate, loginTime: defaultTime } = getISTDateAndTime();
      const candidates: DetectedSlipCandidate[] = [];

      for (const imgResult of parsedResults) {
        for (let i = 0; i < imgResult.slips.length; i++) {
          const slip = imgResult.slips[i];
          const match = matchSlipToWork(
            slip.detectedName,
            slip.eidNumber,
            slip.sidNumber,
            db.data.works
          );
          candidates.push({
            tempId: `SLP-${imgResult.sourceImageIndex}-${i}-${crypto.randomUUID().slice(0, 6)}`,
            sourceImageIndex: imgResult.sourceImageIndex,
            detectedName: slip.detectedName,
            eidNumber: slip.eidNumber,
            sidNumber: slip.sidNumber,
            slipDate: slip.slipDate || defaultDate,
            slipTime: slip.slipTime || defaultTime.slice(0, 5),
            cropBox: slip.cropBox,
            rawSnippet: slip.rawSnippet,
            matchedWorkId: match.workId,
            matchConfidence: match.confidence,
            matchReason: match.reason,
          });
        }
      }

      res.json({ candidates });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Multi-slip OCR analysis failed.',
      });
    }
  });

  app.post('/api/works/slips/batch-assign', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const windowStatus = getSlipWindowStatus();
    if (!windowStatus.isOpen) {
      res.status(403).json({
        error: `5:00 PM IST EID/SID Slip Window is currently locked (IST time: ${windowStatus.istTime}). Open it manually or return at 5:00 PM IST.`,
      });
      return;
    }

    const { items } = req.body as {
      items?: Array<{
        workId: string;
        eidNumber?: string;
        sidNumber?: string;
        slipDate?: string;
        slipTime?: string;
        croppedPhotoDataUrl?: string;
      }>;
    };

    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'No matched slip items provided to upload.' });
      return;
    }

    const updatedWorks: WorkRecord[] = [];
    const skipped: Array<{ workId: string; reason: string }> = [];
    const nowIso = new Date().toISOString();

    for (const item of items) {
      const work = db.data.works.find((w) => w.id === item.workId);
      if (!work) {
        skipped.push({ workId: item.workId || 'UNKNOWN', reason: 'Work record not found' });
        continue;
      }

      const cleanEid = String(item.eidNumber || '').trim().slice(0, 64);
      const cleanSid = String(item.sidNumber || '').trim().slice(0, 64);
      const cleanDate = String(item.slipDate || windowStatus.istDate).trim().slice(0, 32);
      const cleanTime = String(item.slipTime || windowStatus.istTime.slice(0, 5)).trim().slice(0, 32);

      if (item.croppedPhotoDataUrl && item.croppedPhotoDataUrl.startsWith('data:')) {
        try {
          const newUrl = db.saveUploadedPhoto(item.croppedPhotoDataUrl, `slip_${work.id}`);
          db.deleteUploadedFile(work.slipPhotoUrl);
          work.slipPhotoUrl = newUrl;
          work.slipPhotoDeletedAfterMatch = false;
          work.slipMatchedVerified = false;
        } catch (err) {
          skipped.push({
            workId: work.id,
            reason: err instanceof Error ? err.message : 'Invalid slip image',
          });
          continue;
        }
      }

      if (cleanEid) work.eidNumber = cleanEid;
      if (cleanSid) work.sidNumber = cleanSid;
      work.slipDate = cleanDate;
      work.slipTime = cleanTime;
      work.slipUploadedAt = nowIso;
      work.slipUploadedById = req.user!.id;
      work.slipUploadedByName = req.user!.name;
      work.adminSelectedForWork = true;
      work.updatedAt = nowIso;
      updatedWorks.push(work);

      if (work.assignedAgentId && work.assignedAgentId !== req.user!.id) {
        const notif = db.addNotification({
          userId: work.assignedAgentId,
          title: `Slip Auto-Matched & Uploaded (${work.id})`,
          message: `${work.personName} · EID: ${work.eidNumber || '—'} · SID: ${work.sidNumber || '—'} (${cleanDate} ${cleanTime})`,
          type: 'work',
          targetPage: 'eid_slips',
        });
        pushNotificationRealtime(notif);
      }
    }

    if (updatedWorks.length > 0) {
      db.addAuditLog({
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'WORK_SLIPS_BATCH_OCR_ASSIGNED',
        targetId: updatedWorks.map((w) => w.id).join(', '),
        details: `Auto-cropped & matched ${updatedWorks.length} slip(s) via OCR to: ${updatedWorks.map((w) => `${w.personName} (${w.id})`).join('; ')}`,
        ipAddress: extractClientIp(req),
      });
      db.save();
      broadcastAll({ type: 'work_refresh' });
    }

    res.json({
      updatedCount: updatedWorks.length,
      updatedWorks,
      skipped,
      storageStats: db.getSlipStorageStats(),
    });
  });

  // Excel .xlsx export (includes Processed & Rejected List + Active Operations)
  app.get('/api/reports/export', requireAuth(), requireAdmin, async (req: AuthedRequest, res) => {
    const timeframe = String(req.query.timeframe || '1m');
    const agentFilter = String(req.query.agents || 'all');
    const monthsParam = String(req.query.months || '').trim();
    const selectedMonthSet = new Set(
      monthsParam
        ? monthsParam
            .split(',')
            .map((m) => m.trim())
            .filter(Boolean)
            .slice(0, 12)
        : []
    );

    const matchesPeriod = (dateStr: string, isoTimestamp: string): boolean => {
      if (selectedMonthSet.size > 0) {
        const ym = (dateStr || isoTimestamp || '').slice(0, 7);
        return selectedMonthSet.has(ym);
      }
      const refTime = new Date(dateStr || isoTimestamp).getTime() || Date.now();
      const diff = Date.now() - refTime;
      if (timeframe === 'weekly' || timeframe === '1w') return diff <= 7 * 86400000;
      if (timeframe === 'monthly' || timeframe === '1m') return diff <= 31 * 86400000;
      if (timeframe === 'yearly' || timeframe === '1y') return diff <= 366 * 86400000;
      if (timeframe === '2y') return diff <= 731 * 86400000;
      return true;
    };

    const agentIds =
      agentFilter !== 'all' ? agentFilter.split(',').map((s) => s.trim()) : null;

    const filteredWorks = db.data.works.filter((w) => {
      if (agentIds && !agentIds.includes(w.assignedAgentId)) return false;
      return matchesPeriod(w.workDate, w.createdAt);
    });

    const filteredProcessed = db.data.completedArchive.filter((c) => {
      if (agentIds && !agentIds.includes(c.assignedAgentId)) return false;
      return matchesPeriod(c.workDate, c.completedAt);
    });

    const filteredRejected = db.data.works.filter((w) => {
      if (w.status !== 'Rejected') return false;
      if (agentIds && !agentIds.includes(w.assignedAgentId)) return false;
      return matchesPeriod(w.workDate, w.updatedAt);
    });

    const buf = await buildWorkReportWorkbook({
      works: filteredWorks,
      processedEntries: filteredProcessed,
      rejectedWorks: filteredRejected,
      timeframe: selectedMonthSet.size > 0 ? `${selectedMonthSet.size} Month(s)` : timeframe,
      scopeLabel: agentFilter === 'all' ? 'All Agents' : agentFilter,
    });
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="dharma_processed_rejected_${timeframe}.xlsx"`
    );
    res.send(buf);
  });

  // ------------------------------------------------------------------
  // 5. NOTICES, ALARMS, CALLS, NOTIFICATIONS & APPEALS
  // ------------------------------------------------------------------
  app.get('/api/notices', requireAuth(), (req: AuthedRequest, res) => {
    const list =
      req.user!.role === 'admin'
        ? db.data.notices
        : db.data.notices.filter(
            (n) => n.targetType === 'all' || n.targetAgentIds.includes(req.user!.id)
          );
    res.json({ notices: list });
  });

  app.post('/api/notices', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const { title, content, priority, targetType, targetAgentIds, startDate, expiryDate, attachmentDataUrl, attachmentName } =
      req.body as {
        title: string;
        content: string;
        priority: 'normal' | 'important' | 'urgent';
        targetType: 'all' | 'selected';
        targetAgentIds?: string[];
        startDate: string;
        expiryDate: string;
        attachmentDataUrl?: string;
        attachmentName?: string;
      };
    if (!title?.trim() || !content?.trim()) {
      res.status(400).json({ error: 'Notice title and content are required.' });
      return;
    }
    let attachmentUrl: string | undefined;
    if (attachmentDataUrl && attachmentDataUrl.startsWith('data:image/')) {
      attachmentUrl = db.saveUploadedPhoto(attachmentDataUrl, 'notice');
    }
    const notice: Notice = {
      id: `NTC-${crypto.randomUUID().slice(0, 6)}`,
      title: title.trim(),
      content: content.trim(),
      priority: priority || 'normal',
      targetType: targetType || 'all',
      targetAgentIds: targetAgentIds || [],
      startDate: startDate || getISTDateAndTime().loginDate,
      expiryDate: expiryDate || getISTDateAndTime(new Date(Date.now() + 86400000 * 7)).loginDate,
      attachmentUrl,
      attachmentName,
      readBy: [],
      createdBy: req.user!.id,
      createdAt: new Date().toISOString(),
    };
    db.data.notices.unshift(notice);
    const notif = db.addNotification({
      userId: 'ALL',
      title: `Notice (${notice.priority.toUpperCase()}): ${notice.title}`,
      message: notice.content.slice(0, 120),
      type: 'notice',
    });
    pushNotificationRealtime(notif);
    db.save();
    res.json({ notice });
  });

  app.patch('/api/notices/:id', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const notice = db.data.notices.find((n) => n.id === req.params.id);
    if (!notice) {
      res.status(404).json({ error: 'Notice not found.' });
      return;
    }
    const { title, content, priority, startDate, expiryDate } = req.body as Partial<Notice>;
    if (title) notice.title = title;
    if (content) notice.content = content;
    if (priority) notice.priority = priority;
    if (startDate) notice.startDate = startDate;
    if (expiryDate) notice.expiryDate = expiryDate;
    db.save();
    res.json({ notice });
  });

  app.delete('/api/notices/:id', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const idx = db.data.notices.findIndex((n) => n.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Notice not found.' });
      return;
    }
    const [removed] = db.data.notices.splice(idx, 1);
    db.deleteUploadedFile(removed.attachmentUrl);
    db.save();
    res.json({ ok: true });
  });

  app.post('/api/notices/:id/read', requireAuth(), (req: AuthedRequest, res) => {
    const notice = db.data.notices.find((n) => n.id === req.params.id);
    if (!notice) {
      res.status(404).json({ error: 'Notice not found.' });
      return;
    }
    if (!notice.readBy.includes(req.user!.id)) {
      notice.readBy.push(req.user!.id);
      db.save();
    }
    res.json({ notice });
  });

  // Alarms
  app.get('/api/alarms', requireAuth(), (req: AuthedRequest, res) => {
    const alarms = db.data.alarms.filter((a) => a.userId === req.user!.id);
    res.json({ alarms });
  });

  app.post('/api/alarms', requireAuth(), (req: AuthedRequest, res) => {
    const { title, time, frequency } = req.body as {
      title: string;
      time: string;
      frequency: AlarmReminder['frequency'];
    };
    if (!title?.trim() || !time) {
      res.status(400).json({ error: 'Alarm title and time required.' });
      return;
    }
    const alarm: AlarmReminder = {
      id: `ALM-${crypto.randomUUID().slice(0, 6)}`,
      userId: req.user!.id,
      title: title.trim(),
      time,
      frequency: frequency || 'daily',
      active: true,
      missed: false,
      createdAt: new Date().toISOString(),
    };
    db.data.alarms.unshift(alarm);
    db.save();
    res.json({ alarm });
  });

  app.patch('/api/alarms/:id', requireAuth(), (req: AuthedRequest, res) => {
    const alarm = db.data.alarms.find((a) => a.id === req.params.id && a.userId === req.user!.id);
    if (!alarm) {
      res.status(404).json({ error: 'Alarm not found.' });
      return;
    }
    const { active, missed, lastTriggeredDate } = req.body as Partial<AlarmReminder>;
    if (typeof active === 'boolean') alarm.active = active;
    if (typeof missed === 'boolean') alarm.missed = missed;
    if (lastTriggeredDate) alarm.lastTriggeredDate = lastTriggeredDate;
    db.save();
    res.json({ alarm });
  });

  app.delete('/api/alarms/:id', requireAuth(), (req: AuthedRequest, res) => {
    const idx = db.data.alarms.findIndex(
      (a) => a.id === req.params.id && a.userId === req.user!.id
    );
    if (idx === -1) {
      res.status(404).json({ error: 'Alarm not found.' });
      return;
    }
    db.data.alarms.splice(idx, 1);
    db.save();
    res.json({ ok: true });
  });

  // Calls & Notifications
  app.get('/api/calls', requireAuth(), (req: AuthedRequest, res) => {
    const calls =
      req.user!.role === 'admin'
        ? db.data.callRecords
        : db.data.callRecords.filter(
            (c) => c.callerId === req.user!.id || c.receiverId === req.user!.id
          );
    res.json({ calls });
  });

  app.get('/api/calls/active-incoming', requireAuth(), (req: AuthedRequest, res) => {
    const requestedCallId = typeof req.query.callId === 'string' ? req.query.callId.trim() : '';
    const maxAgeMs = 2 * 60 * 1000;
    const now = Date.now();
    const call = db.data.callRecords.find((c) => {
      if (c.receiverId !== req.user!.id) return false;
      if (c.status !== 'ringing') return false;
      if (requestedCallId && c.id !== requestedCallId) return false;
      const started = Date.parse(c.startedAt);
      return Number.isFinite(started) ? now - started <= maxAgeMs : true;
    });
    res.json({ call: call || null });
  });

  app.post('/api/calls/:callId/decline', requireAuth(), (req: AuthedRequest, res) => {
    const callId = String(req.params.callId || '').trim();
    const rec = db.data.callRecords.find((c) => c.id === callId);
    if (!rec || rec.receiverId !== req.user!.id) {
      res.status(404).json({ error: 'Incoming call not found.' });
      return;
    }
    if (rec.status === 'ringing') {
      rec.status = 'rejected';
      db.save();
      sendToUser(rec.callerId, { type: 'call:rejected', callId: rec.id });
      sendToUser(rec.receiverId, { type: 'call:ended', callId: rec.id, status: 'rejected' });
      void sendCallCancelPush(rec.receiverId, rec.id, 'rejected', rec.callerName).catch(() => {});
    }
    res.json({ ok: true, call: rec });
  });

  // Web Push endpoints for closed-app incoming call & ring notifications
  app.get('/api/push/vapid-public-key', requireAuth(), (_req: AuthedRequest, res) => {
    res.json({ publicKey: getVapidPublicKey(), enabled: true });
  });

  app.get('/api/push/status', requireAuth(), (req: AuthedRequest, res) => {
    const subs = db.getUserPushSubscriptions(req.user!.id);
    res.json({
      enabled: true,
      count: subs.length,
      devices: subs.map((s) => ({
        id: s.id,
        deviceLabel: s.deviceLabel || 'Installed Device',
        updatedAt: s.updatedAt,
      })),
    });
  });

  app.post('/api/push/subscribe', requireAuth(), (req: AuthedRequest, res) => {
    const { subscription, deviceLabel } = req.body as {
      subscription?: unknown;
      deviceLabel?: string;
    };
    if (!isValidPushSubscription(subscription)) {
      res.status(400).json({ error: 'Valid HTTPS Web Push subscription with encryption keys is required.' });
      return;
    }
    const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 220) : undefined;
    const saved = db.upsertPushSubscription({
      userId: req.user!.id,
      endpoint: subscription.endpoint,
      keys: {
        p256dh: subscription.keys.p256dh,
        auth: subscription.keys.auth,
      },
      userAgent: ua,
      deviceLabel: typeof deviceLabel === 'string' ? deviceLabel.trim().slice(0, 80) : undefined,
    });
    db.save();
    res.json({
      ok: true,
      subscriptionId: saved.id,
      count: db.getUserPushSubscriptions(req.user!.id).length,
    });
  });

  app.post('/api/push/unsubscribe', requireAuth(), (req: AuthedRequest, res) => {
    const endpoint = typeof (req.body as { endpoint?: unknown })?.endpoint === 'string'
      ? (req.body as { endpoint: string }).endpoint.trim()
      : '';
    if (!endpoint) {
      res.status(400).json({ error: 'Subscription endpoint is required.' });
      return;
    }
    const removed = db.removePushSubscription(endpoint, req.user!.id);
    if (removed) db.save();
    res.json({ ok: true, removed, count: db.getUserPushSubscriptions(req.user!.id).length });
  });

  app.post('/api/push/test-call-ring', requireAuth(), async (req: AuthedRequest, res) => {
    const subs = db.getUserPushSubscriptions(req.user!.id);
    if (subs.length === 0) {
      res.status(400).json({ error: 'No background push device registered yet. Enable Background Call Alerts first.' });
      return;
    }
    const testCallId = `TEST-${crypto.randomUUID().slice(0, 6)}`;
    const result = await sendPushToUser(
      req.user!.id,
      {
        type: 'call:incoming',
        callId: testCallId,
        callType: 'voice',
        callerId: req.user!.id,
        callerName: 'Test Call Ring',
        title: 'Test Incoming Call (Background Ring)',
        body: 'Background calls are active! Your device will ring & vibrate even when the app is closed.',
        tag: `dwp-call-${testCallId}`,
        url: '/',
        isTest: true,
        timestamp: Date.now(),
      },
      { TTL: 30, urgency: 'high' }
    );
    res.json({ ok: result.sent > 0, ...result });
  });

  app.get('/api/notifications', requireAuth(true), (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const list = db.data.notifications
      .filter((n) => {
        if (Array.isArray(n.dismissedBy) && n.dismissedBy.includes(uid)) return false;
        return req.user!.role === 'admin'
          ? n.userId === 'ADM00001' || n.userId === 'ALL'
          : n.userId === uid || n.userId === 'ALL';
      })
      .map((n) => ({
        ...n,
        outcome: inferNotificationOutcome(n),
      }));
    res.json({ notifications: list });
  });

  app.post('/api/notifications/:id/read', requireAuth(true), (req: AuthedRequest, res) => {
    const n = db.data.notifications.find((item) => item.id === req.params.id);
    if (n) {
      n.read = true;
      db.save();
    }
    res.json({ ok: true });
  });

  app.post('/api/notifications/mark-all-read', requireAuth(true), (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    let updated = 0;
    for (const n of db.data.notifications) {
      const belongs =
        req.user!.role === 'admin'
          ? n.userId === 'ADM00001' || n.userId === 'ALL'
          : n.userId === uid || n.userId === 'ALL';
      if (belongs && !n.read) {
        n.read = true;
        updated += 1;
      }
    }
    if (updated > 0) db.save();
    res.json({ ok: true, updated });
  });

  app.delete('/api/notifications', requireAuth(true), (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const scopeRaw = String(req.query.scope || 'all');
    const scope: 'all' | 'success' | 'failed' =
      scopeRaw === 'success' ? 'success' : scopeRaw === 'failed' ? 'failed' : 'all';

    let cleared = 0;
    const kept: typeof db.data.notifications = [];
    for (const n of db.data.notifications) {
      const outcome = inferNotificationOutcome(n);
      const matchesScope = scope === 'all' || outcome === scope;
      const isDirect =
        req.user!.role === 'admin' ? n.userId === 'ADM00001' || n.userId === 'ALL' : n.userId === uid;
      if (isDirect && matchesScope) {
        cleared += 1;
        continue;
      }
      if (n.userId === 'ALL' && matchesScope && req.user!.role !== 'admin') {
        n.dismissedBy = Array.from(new Set([...(n.dismissedBy || []), uid]));
        cleared += 1;
      }
      kept.push(n);
    }
    db.data.notifications = kept;
    db.save();
    res.json({ ok: true, cleared });
  });

  // Suspension Appeals & Call Support
  app.get('/api/appeals', requireAuth(true), (req: AuthedRequest, res) => {
    const appeals =
      req.user!.role === 'admin'
        ? db.data.appeals
        : db.data.appeals.filter((a) => a.agentId === req.user!.id);
    const supportRequests =
      req.user!.role === 'admin'
        ? db.data.callSupportRequests
        : db.data.callSupportRequests.filter((s) => s.agentId === req.user!.id);
    res.json({
      appeals,
      supportRequests,
      suspensionHistory: req.user!.suspensionHistory,
    });
  });

  app.post('/api/appeals', requireAuth(true), (req: AuthedRequest, res) => {
    const { mobile, email, appealDetails } = req.body as {
      mobile?: string;
      email?: string;
      appealDetails?: string;
    };
    if (!appealDetails?.trim()) {
      res.status(400).json({ error: 'Appeal details are required.' });
      return;
    }
    const appeal = {
      id: `APL-${crypto.randomUUID().slice(0, 6)}`,
      agentId: req.user!.id,
      agentName: req.user!.name,
      mobile: mobile?.trim() || req.user!.mobile,
      email: email?.trim() || req.user!.email,
      appealDetails: appealDetails.trim(),
      status: 'pending' as const,
      createdAt: new Date().toISOString(),
    };
    db.data.appeals.unshift(appeal);
    const notif = db.addNotification({
      userId: 'ADM00001',
      title: `Suspension Appeal from ${req.user!.id}`,
      message: appeal.appealDetails.slice(0, 120),
      type: 'appeal',
    });
    pushNotificationRealtime(notif);
    db.save();
    res.json({ appeal });
  });

  app.post('/api/appeals/:id/decision', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const appeal = db.data.appeals.find((a) => a.id === req.params.id);
    if (!appeal) {
      res.status(404).json({ error: 'Appeal not found.' });
      return;
    }
    const { decision, note } = req.body as {
      decision: 'restored' | 'kept_suspended' | 'rejected';
      note?: string;
    };
    appeal.status = decision;
    appeal.adminDecisionNote = note?.trim() || '';
    appeal.reviewedAt = new Date().toISOString();

    const agent = db.data.users.find((u) => u.id === appeal.agentId);
    if (agent) {
      if (decision === 'restored') {
        agent.status = 'active';
        agent.suspensionReason = undefined;
        agent.suspensionHistory.unshift({
          action: 'restored',
          reason: appeal.adminDecisionNote || 'Restored after appeal review',
          by: req.user!.id,
          at: new Date().toISOString(),
        });
      } else {
        agent.suspensionHistory.unshift({
          action: 'appeal_rejected',
          reason: appeal.adminDecisionNote || `Appeal marked ${decision}`,
          by: req.user!.id,
          at: new Date().toISOString(),
        });
      }
      db.addEmailLog({
        toEmail: agent.email,
        subject: `Account Suspension Appeal Decision (${agent.id})`,
        body: `Your appeal status is now: ${decision.toUpperCase()}. ${appeal.adminDecisionNote}`,
        actionUrl: `${getAppBaseUrl(req)}/`,
        token: appeal.id,
        type: 'suspension_decision',
      });
      const notif = db.addNotification({
        userId: agent.id,
        title: `Appeal Decision: ${decision.replace('_', ' ').toUpperCase()}`,
        message: appeal.adminDecisionNote || 'Administrator reviewed your account appeal.',
        type: 'appeal',
      });
      pushNotificationRealtime(notif);
    }
    db.save();
    res.json({ appeal });
  });

  app.post('/api/call-support', requireAuth(true), (req: AuthedRequest, res) => {
    const { requestType, mobile } = req.body as {
      requestType: 'instant' | 'normal';
      mobile?: string;
    };
    const item = {
      id: `SUP-${crypto.randomUUID().slice(0, 6)}`,
      agentId: req.user!.id,
      agentName: req.user!.name,
      mobile: mobile?.trim() || req.user!.mobile,
      requestType: requestType || 'normal',
      status: 'Requested' as const,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    db.data.callSupportRequests.unshift(item);
    const notif = db.addNotification({
      userId: 'ADM00001',
      title: `Call Support (${item.requestType.toUpperCase()}) – ${req.user!.id}`,
      message: `${req.user!.name} requested ${item.requestType} callback (${item.mobile}).`,
      type: 'call',
    });
    pushNotificationRealtime(notif);
    db.save();
    res.json({ supportRequest: item });
  });

  app.patch('/api/call-support/:id', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const item = db.data.callSupportRequests.find((s) => s.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Support request not found.' });
      return;
    }
    const { status } = req.body as {
      status: 'Requested' | 'Calling' | 'Connected' | 'Completed';
    };
    item.status = status;
    item.updatedAt = new Date().toISOString();
    db.save();
    res.json({ supportRequest: item });
  });

  // ------------------------------------------------------------------
  // 6. GEMINI AI UTILITIES (SERVER-SIDE ONLY)
  // ------------------------------------------------------------------
  app.post('/api/ai/ocr', requireAuth(), async (req: AuthedRequest, res) => {
    try {
      const { images, mode, languageHint } = req.body as {
        images: string[];
        mode: 'printed' | 'handwritten' | 'auto';
        languageHint?: string;
      };
      if (!Array.isArray(images) || images.length === 0) {
        res.status(400).json({ error: 'At least one image is required.' });
        return;
      }
      const data = await extractTextOcr(images, mode || 'auto', languageHint || '');
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'OCR failed.' });
    }
  });

  app.post('/api/ai/translate', requireAuth(), async (req: AuthedRequest, res) => {
    try {
      const { text, sourceLang, targetLang } = req.body as {
        text: string;
        sourceLang?: string;
        targetLang: string;
      };
      if (!text?.trim() || !targetLang) {
        res.status(400).json({ error: 'Text and target language are required.' });
        return;
      }
      const data = await translateText(text, sourceLang || 'auto', targetLang);
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Translation failed.' });
    }
  });

  app.post('/api/i18n/translate-batch', requireAuth(), async (req: AuthedRequest, res) => {
    try {
      const { texts, targetLang } = req.body as {
        texts?: string[];
        targetLang?: string;
      };
      if (!Array.isArray(texts) || texts.length === 0) {
        res.json({ translations: {} });
        return;
      }
      const cleanLang = (targetLang || req.user!.language || 'English').trim();
      const translations = await translateUiBatch(texts.slice(0, 60), cleanLang);
      res.json({ translations });
    } catch {
      res.json({ translations: {} });
    }
  });

  app.post('/api/ai/circle-search', requireAuth(), async (req: AuthedRequest, res) => {
    try {
      const { selectedText, imageDataUrl, targetLanguage } = req.body as {
        selectedText?: string;
        imageDataUrl?: string;
        targetLanguage?: string;
      };
      if (!selectedText && !imageDataUrl) {
        res.status(400).json({ error: 'Provide selected text or a circled image region.' });
        return;
      }
      const data = await circleToSearch({
        selectedText,
        imageDataUrl,
        targetLanguage: targetLanguage || req.user!.language || 'English',
      });
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Circle to Search failed.' });
    }
  });

  app.post('/api/ai/tutorial-assistant', requireAuth(), async (req: AuthedRequest, res) => {
    try {
      const { question, language } = req.body as { question: string; language?: string };
      if (!question?.trim()) {
        res.status(400).json({ error: 'Question is required.' });
        return;
      }
      const data = await askTutorialAssistant({
        question,
        language: language || req.user!.language || 'English',
        role: req.user!.role,
      });
      res.json(data);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Tutorial Assistant failed.',
      });
    }
  });

  // ------------------------------------------------------------------
  // 7. PIN CODE FINDER (PIN CODE, POST OFFICE BRANCH, DISTRICT, RANDOM)
  // ------------------------------------------------------------------
  app.get('/api/pincode/meta', requireAuth(), (_req, res) => {
    res.json({ states: INDIA_STATES_DISTRICTS });
  });

  app.get('/api/pincode/search/:pin', requireAuth(), async (req, res) => {
    try {
      const result = await searchByPinDetailed(String(req.params.pin));
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'PIN lookup failed.' });
    }
  });

  app.get('/api/pincode/postoffice', requireAuth(), async (req, res) => {
    const branchName = String(req.query.name || '');
    try {
      const result = await searchByPostOfficeName(branchName);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Post Office branch lookup failed.',
      });
    }
  });

  app.get('/api/pincode/postoffice/:branchName', requireAuth(), async (req, res) => {
    try {
      const result = await searchByPostOfficeName(String(req.params.branchName || ''));
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Post Office branch lookup failed.',
      });
    }
  });

  app.get('/api/pincode/district', requireAuth(), async (req, res) => {
    const state = String(req.query.state || '');
    const district = String(req.query.district || '');
    if (!state || !district) {
      res.status(400).json({ error: 'State and District are required.' });
      return;
    }
    const offices = await searchByStateAndDistrict(state, district);
    res.json({
      status: offices.length > 0 ? 'Success' : 'Error',
      message:
        offices.length > 0
          ? `Number of Post office(s) found: ${offices.length}`
          : 'No records found',
      offices,
    });
  });

  app.get('/api/pincode/random', requireAuth(), async (req, res) => {
    const state = String(req.query.state || '');
    const district = String(req.query.district || '');
    if (!state || !district) {
      res.status(400).json({ error: 'State and District are required.' });
      return;
    }
    const result = await getRandomRealPin(state, district);
    if (!result) {
      res.status(404).json({ error: 'No verified PIN code found for this State/District.' });
      return;
    }
    res.json(result);
  });

  // ------------------------------------------------------------------
  // 7A-2. NETWORK SPEED & LATENCY TEST ENDPOINTS
  // ------------------------------------------------------------------
  app.get('/api/network/ping', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.json({ ok: true, serverTime: Date.now() });
  });

  app.get('/api/network/download', (req, res) => {
    const rawKb = Number(req.query.sizeKb) || 512;
    const clampedKb = Math.min(Math.max(Math.round(rawKb), 64), 4096);
    const byteLength = clampedKb * 1024;
    const payload = Buffer.alloc(byteLength, 0x61);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', String(byteLength));
    res.send(payload);
  });

  app.post(
    '/api/network/upload',
    express.raw({ type: '*/*', limit: '4mb' }),
    (req, res) => {
      const receivedBytes = Buffer.isBuffer(req.body)
        ? req.body.length
        : Number(req.headers['content-length'] || 0);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.json({ ok: true, receivedBytes, serverTime: Date.now() });
    }
  );

  // ------------------------------------------------------------------
  // 7B. INDIA POST DIGIPIN REST API (ENCODE / DECODE / OPENAPI DOCS)
  // ------------------------------------------------------------------
  app.get('/api/digipin/encode', (req, res) => {
    const latitude = req.query.latitude ?? req.query.lat;
    const longitude = req.query.longitude ?? req.query.lon ?? req.query.lng;
    if (latitude === undefined || longitude === undefined || latitude === '' || longitude === '') {
      res.status(400).json({
        error: 'Both latitude and longitude query parameters are required.',
      });
      return;
    }
    try {
      const result = getDigiPin(String(latitude), String(longitude));
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to encode coordinates to DIGIPIN.',
      });
    }
  });

  app.post('/api/digipin/encode', (req, res) => {
    const latitude = req.body?.latitude ?? req.body?.lat;
    const longitude = req.body?.longitude ?? req.body?.lon ?? req.body?.lng;
    if (latitude === undefined || longitude === undefined || latitude === '' || longitude === '') {
      res.status(400).json({
        error: 'Both latitude and longitude fields are required.',
      });
      return;
    }
    try {
      const result = getDigiPin(String(latitude), String(longitude));
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to encode coordinates to DIGIPIN.',
      });
    }
  });

  app.get('/api/digipin/decode', (req, res) => {
    const digipin = req.query.digipin ?? req.query.code ?? req.query.pin;
    if (!digipin || typeof digipin !== 'string') {
      res.status(400).json({
        error: 'A 10-character digipin query parameter is required.',
      });
      return;
    }
    try {
      const result = getLatLngFromDigiPin(digipin);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to decode DIGIPIN.',
      });
    }
  });

  app.post('/api/digipin/decode', (req, res) => {
    const digipin = req.body?.digipin ?? req.body?.code ?? req.body?.pin;
    if (!digipin || typeof digipin !== 'string') {
      res.status(400).json({
        error: 'A 10-character digipin field is required.',
      });
      return;
    }
    try {
      const result = getLatLngFromDigiPin(digipin);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to decode DIGIPIN.',
      });
    }
  });

  app.get('/api/digipin/docs', (_req, res) => {
    res.json({
      title: 'India Post DIGIPIN REST API',
      standard: 'Department of Posts / IIT Hyderabad / NRSC-ISRO 4x4 Hierarchical Grid',
      bounds: DIGIPIN_BOUNDS,
      validCharacters: ['2', '3', '4', '5', '6', '7', '8', '9', 'C', 'F', 'J', 'K', 'L', 'M', 'P', 'T'],
      rules: {
        apiFormat: 'Continuous 10-character alphanumeric identifier without spaces or hyphens (e.g. 4T396F42L7)',
        displayFormat: 'Optional 3-4-3 space grouping with DIGIPIN symbol (e.g. C4P 8K63 M4M)',
        hyphensPermitted: false,
      },
      endpoints: [
        {
          method: 'GET',
          path: '/api/digipin/encode',
          query: { latitude: '13.11179621', longitude: '80.20264269' },
          example: '/api/digipin/encode?latitude=13.11179621&longitude=80.20264269',
          sampleResponse: { digipin: '4T396F42L7' },
        },
        {
          method: 'GET',
          path: '/api/digipin/decode',
          query: { digipin: '4P3JK852C9' },
          example: '/api/digipin/decode?digipin=4P3JK852C9',
          sampleResponse: { latitude: '12.971601', longitude: '77.594584' },
        },
      ],
    });
  });

  // ------------------------------------------------------------------
  // 7C. POLICE STATION BY PINCODE REST API v1 (POLICE STATIONS ONLY)
  // ------------------------------------------------------------------
  app.get('/api/v1/police-station', async (req, res) => {
    const pincode = String(req.query.pincode ?? req.query.pin ?? '').trim();
    const category = String(req.query.category ?? req.query.filter_category ?? 'all').trim() || 'all';
    if (!pincode) {
      res.status(400).json({
        status: 'error',
        api_version: 'v1',
        error: 'Query parameter "pincode" (6-digit Indian PIN code) is required. Example: /api/v1/police-station?pincode=700001',
      });
      return;
    }
    try {
      const payload = await lookupPoliceStationsByPincode(pincode, category);
      res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Police station lookup failed.';
      res.status(msg.includes('not found') ? 404 : 400).json({
        status: 'error',
        api_version: 'v1',
        pincode,
        error: msg,
      });
    }
  });

  app.get('/api/v1/police-station/:pincode', async (req, res) => {
    const pincode = String(req.params.pincode || '').trim();
    const category = String(req.query.category ?? req.query.filter_category ?? 'all').trim() || 'all';
    try {
      const payload = await lookupPoliceStationsByPincode(pincode, category);
      res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Police station lookup failed.';
      res.status(msg.includes('not found') ? 404 : 400).json({
        status: 'error',
        api_version: 'v1',
        pincode,
        error: msg,
      });
    }
  });

  app.get('/api/v1/police-station-docs', (_req, res) => {
    res.json({
      title: 'Police Station from PIN Code API (v1)',
      api_version: 'v1',
      post_offices_included: false,
      endpoints: [
        {
          method: 'GET',
          path: '/api/v1/police-station',
          query: { pincode: '700001', category: 'all' },
          example: '/api/v1/police-station?pincode=700001',
        },
        {
          method: 'GET',
          path: '/api/v1/police-station/:pincode',
          example: '/api/v1/police-station/700001?category=Local%20Thana',
        },
      ],
      categories: ['all', 'Local Thana', 'Outpost', 'Traffic Guard', 'Cyber Cell', 'Women Police Station'],
    });
  });

  // ------------------------------------------------------------------
  // 7D. RANDOM VALID ADDRESS BY PIN CODE REST API v1
  // ------------------------------------------------------------------
  app.get('/api/v1/random-address', async (req, res) => {
    const pincode = String(req.query.pincode ?? req.query.pin ?? '').trim();
    try {
      const result = await generateRandomValidAddressByPincode(pincode || undefined);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate address for this PIN.';
      res.status(msg.includes('does not match') ? 404 : 400).json({
        status: 'error',
        api_version: 'v1',
        pincode: pincode || undefined,
        error: msg,
      });
    }
  });

  app.get('/api/v1/random-address/:pincode', async (req, res) => {
    const pincode = String(req.params.pincode || '').trim();
    try {
      const result = await generateRandomValidAddressByPincode(pincode);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate address for this PIN.';
      res.status(msg.includes('does not match') ? 404 : 400).json({
        status: 'error',
        api_version: 'v1',
        pincode,
        error: msg,
      });
    }
  });

  // ------------------------------------------------------------------
  // 8. ADMIN MAINTENANCE & IST SCHEDULER + AGENT LOGIN RED BAR API
  // ------------------------------------------------------------------
  const formatIstEndLabel = (ms: number | null): string => {
    if (!ms) return 'Until Admin Ends';
    const d = new Date(ms);
    return `${new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d)} IST`;
  };

  const parseIstDateTimeToMs = (dateStr: string, timeStr: string): number => {
    // IST is fixed UTC+05:30
    const iso = `${dateStr}T${timeStr.length === 5 ? timeStr : '00:00'}:00+05:30`;
    const parsed = Date.parse(iso);
    return Number.isNaN(parsed) ? Date.now() : parsed;
  };

  let endingSoonNotifiedForEndMs: number | null = null;

  const stopMaintenanceInternal = (stoppedBy: string) => {
    const m = db.data.maintenance;
    if (!m.active && !m.scheduledPending) return;
    const nowMs = Date.now();
    const durationMin = m.startTimeMs
      ? Math.max(1, Math.round((nowMs - m.startTimeMs) / 60000))
      : m.durationMinutes || 0;

    db.data.maintenanceHistory.unshift({
      id: `MNT-${crypto.randomUUID().slice(0, 6)}`,
      type: m.type,
      scope: m.scope,
      reason: m.reason || 'Scheduled Maintenance',
      customMessage: m.customMessage,
      startedAt: m.startTimeMs ? new Date(m.startTimeMs).toISOString() : new Date().toISOString(),
      endedAt: new Date(nowMs).toISOString(),
      startedBy: m.startedBy || 'ADM00001',
      stoppedBy,
      durationMinutes: durationMin,
    });
    if (db.data.maintenanceHistory.length > 100) db.data.maintenanceHistory.length = 100;

    db.data.maintenance = createDefaultMaintenanceState();
    endingSoonNotifiedForEndMs = null;
    const notif = db.addNotification({
      userId: 'ALL',
      title: 'Website Restored',
      message: 'DHARMA INFOTECH: Website is available now.',
      type: 'maintenance',
    });
    pushNotificationRealtime(notif);
    db.save();
    broadcastAll({
      type: 'maintenance:update',
      maintenance: db.data.maintenance,
      restored: true,
    });
  };

  setInterval(() => {
    const m = db.data.maintenance;
    const now = Date.now();
    if (m.scheduledPending && !m.active && m.startTimeMs && now >= m.startTimeMs) {
      m.scheduledPending = false;
      m.active = true;
      m.updatedAt = new Date().toISOString();
      const notif = db.addNotification({
        userId: 'ALL',
        title: 'Maintenance Started',
        message: `${m.reason || 'Scheduled maintenance'} started. Expected end: ${m.expectedEndIst || 'Until Admin ends'}.`,
        type: 'maintenance',
      });
      pushNotificationRealtime(notif);
      db.save();
      broadcastAll({ type: 'maintenance:update', maintenance: m });
    } else if (m.active && !m.paused && m.endTimeMs) {
      const rem = m.endTimeMs - now;
      if (rem <= 0) {
        stopMaintenanceInternal('IST Auto-Complete');
      } else if (rem <= 120000 && endingSoonNotifiedForEndMs !== m.endTimeMs) {
        endingSoonNotifiedForEndMs = m.endTimeMs;
        const notif = db.addNotification({
          userId: 'ALL',
          title: 'Maintenance Ending Soon',
          message: `Website maintenance will complete in under 2 minutes (${m.expectedEndIst}).`,
          type: 'maintenance',
        });
        pushNotificationRealtime(notif);
      }
    }
  }, 1000);

  app.get('/api/maintenance/public', (_req, res) => {
    const m = db.data.maintenance;
    const now = Date.now();
    const remainingMs = m.active
      ? m.paused
        ? m.pausedRemainingMs || 0
        : m.endTimeMs
          ? Math.max(0, m.endTimeMs - now)
          : null
      : null;
    res.json({
      active: m.active,
      scheduledPending: m.scheduledPending,
      paused: m.paused,
      type: m.type,
      scope: m.scope,
      selectedSections: m.selectedSections,
      reason: m.reason,
      customMessage: m.customMessage,
      expectedEndIst: m.expectedEndIst,
      endTimeMs: m.endTimeMs,
      remainingMs,
      serverNowMs: now,
    });
  });

  app.get('/api/maintenance/admin', requireAuth(), requireAdmin, (_req, res) => {
    res.json({
      maintenance: db.data.maintenance,
      history: db.data.maintenanceHistory,
    });
  });

  app.post('/api/maintenance/start', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const {
      type,
      scope,
      selectedSections,
      startDate,
      startTime,
      durationMinutes,
      reason,
      customMessage,
    } = req.body as {
      type: MaintenanceType;
      scope: MaintenanceScope;
      selectedSections?: string[];
      startDate?: string;
      startTime?: string;
      durationMinutes?: number | null;
      reason?: string;
      customMessage?: string;
    };

    const nowMs = Date.now();
    const { loginDate: todayIst, loginTime: timeIst } = getISTDateAndTime();
    let startMs = nowMs;
    let scheduledPending = false;

    if (type === 'scheduled' && startDate && startTime) {
      startMs = parseIstDateTimeToMs(startDate, startTime);
      if (startMs > nowMs + 5000) {
        scheduledPending = true;
      }
    }

    const durMin = durationMinutes && durationMinutes > 0 ? Number(durationMinutes) : null;
    const endMs = durMin ? startMs + durMin * 60000 : null;
    const expectedEndIst = formatIstEndLabel(endMs);

    db.data.maintenance = {
      active: !scheduledPending,
      scheduledPending,
      paused: false,
      type: type || 'immediate',
      scope: scope || 'full',
      selectedSections: Array.isArray(selectedSections) ? selectedSections : [],
      startDate: startDate || todayIst,
      startTime: startTime || timeIst.slice(0, 5),
      startTimeMs: startMs,
      durationMinutes: durMin,
      endTimeMs: endMs,
      pausedRemainingMs: null,
      expectedEndIst,
      reason: reason?.trim() || 'System & Security Maintenance',
      customMessage:
        customMessage?.trim() ||
        'The website is currently under maintenance. Please wait until the scheduled restoration time.',
      startedBy: req.user!.id,
      updatedAt: new Date().toISOString(),
    };
    endingSoonNotifiedForEndMs = null;

    const notif = db.addNotification({
      userId: 'ALL',
      title: scheduledPending ? 'Upcoming Maintenance Alert' : 'Maintenance Started',
      message: `${db.data.maintenance.reason} (${expectedEndIst})`,
      type: 'maintenance',
    });
    pushNotificationRealtime(notif);
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: scheduledPending ? 'MAINTENANCE_SCHEDULED' : 'MAINTENANCE_STARTED',
      targetId: db.data.maintenance.scope,
      details: `${db.data.maintenance.type} (${expectedEndIst})`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    broadcastAll({ type: 'maintenance:update', maintenance: db.data.maintenance });
    res.json({ maintenance: db.data.maintenance });
  });

  app.post('/api/maintenance/extend', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const { additionalMinutes, newEndDate, newEndTime } = req.body as {
      additionalMinutes?: number;
      newEndDate?: string;
      newEndTime?: string;
    };
    const m = db.data.maintenance;
    if (!m.active && !m.scheduledPending) {
      res.status(400).json({ error: 'No active or scheduled maintenance to extend.' });
      return;
    }

    if (newEndDate && newEndTime) {
      m.endTimeMs = parseIstDateTimeToMs(newEndDate, newEndTime);
    } else if (additionalMinutes && additionalMinutes > 0) {
      const base = m.paused
        ? Date.now() + (m.pausedRemainingMs || 0)
        : m.endTimeMs || Date.now();
      m.endTimeMs = base + additionalMinutes * 60000;
      if (m.paused && m.pausedRemainingMs !== null) {
        m.pausedRemainingMs += additionalMinutes * 60000;
      }
    }
    m.expectedEndIst = formatIstEndLabel(m.endTimeMs);
    m.updatedAt = new Date().toISOString();
    endingSoonNotifiedForEndMs = null;

    const notif = db.addNotification({
      userId: 'ALL',
      title: 'Maintenance Extended',
      message: `Expected restoration updated to ${m.expectedEndIst}.`,
      type: 'maintenance',
    });
    pushNotificationRealtime(notif);
    db.save();
    broadcastAll({ type: 'maintenance:update', maintenance: m });
    res.json({ maintenance: m });
  });

  app.post('/api/maintenance/pause-toggle', requireAuth(), requireAdmin, (_req, res) => {
    const m = db.data.maintenance;
    if (!m.active) {
      res.status(400).json({ error: 'Maintenance is not currently active.' });
      return;
    }
    if (!m.paused) {
      m.paused = true;
      m.pausedRemainingMs = m.endTimeMs ? Math.max(0, m.endTimeMs - Date.now()) : null;
    } else {
      m.paused = false;
      if (m.pausedRemainingMs !== null) {
        m.endTimeMs = Date.now() + m.pausedRemainingMs;
        m.expectedEndIst = formatIstEndLabel(m.endTimeMs);
      }
      m.pausedRemainingMs = null;
    }
    m.updatedAt = new Date().toISOString();
    db.save();
    broadcastAll({ type: 'maintenance:update', maintenance: m });
    res.json({ maintenance: m });
  });

  app.post('/api/maintenance/stop', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    stopMaintenanceInternal(req.user!.id);
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'MAINTENANCE_STOPPED',
      targetId: 'system',
      details: 'Maintenance stopped manually by Admin.',
      ipAddress: extractClientIp(req),
    });
    res.json({ maintenance: db.data.maintenance, history: db.data.maintenanceHistory });
  });

  // ------------------------------------------------------------------
  // 9. IN-BUILT FILE MANAGER & FILE OPENER + AI FILE ASSISTANT
  // ------------------------------------------------------------------
  const detectFileCategory = (ext: string): ManagedFileCategory => {
    const e = ext.toLowerCase();
    if (e === 'pdf') return 'pdf';
    if (e === 'doc' || e === 'docx') return 'word';
    if (e === 'xls' || e === 'xlsx') return 'excel';
    if (e === 'ppt' || e === 'pptx') return 'powerpoint';
    if (['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(e)) return 'image';
    if (e === 'zip') return 'archive';
    return 'text';
  };

  app.get('/api/files', requireAuth(), (_req, res) => {
    res.json({ files: db.data.files });
  });

  app.post('/api/files/upload', requireAuth(), (req: AuthedRequest, res) => {
    const { name, mimeType, base64Data, passwordProtected } = req.body as {
      name?: string;
      mimeType?: string;
      base64Data?: string;
      passwordProtected?: boolean;
    };
    if (!name?.trim() || !base64Data) {
      res.status(400).json({ error: 'File name and content are required.' });
      return;
    }
    const cleanName = path.basename(name.trim());
    const ext = (cleanName.split('.').pop() || 'txt').toLowerCase();
    const rawBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
    const buffer = Buffer.from(rawBase64, 'base64');
    if (buffer.length > 40 * 1024 * 1024) {
      const sizeMb = (buffer.length / (1024 * 1024)).toFixed(2);
      res.status(413).json({
        error: `Upload blocked — Reason: "${cleanName}" is ${sizeMb} MB which exceeds the 40 MB single-file upload limit.`,
      });
      return;
    }
    const fileUrl = db.saveBufferUpload(buffer, ext, 'fm');
    const now = new Date().toISOString();
    const record: ManagedFileRecord = {
      id: `FIL-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
      name: cleanName,
      extension: ext,
      category: detectFileCategory(ext),
      mimeType: mimeType || 'application/octet-stream',
      sizeBytes: buffer.length,
      fileUrl,
      ownerId: req.user!.id,
      ownerName: req.user!.name,
      favoriteBy: [],
      passwordProtected: Boolean(passwordProtected),
      annotations: [],
      history: [{ action: 'Uploaded file', by: req.user!.id, at: now }],
      lastOpenedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    db.data.files.unshift(record);
    db.save();
    res.json({ file: record });
  });

  app.get('/api/files/:id/raw', requireAuth(), (req, res) => {
    const file = db.data.files.find((f) => f.id === req.params.id);
    if (!file) {
      res.status(404).json({ error: 'File record not found.' });
      return;
    }
    try {
      const buf = db.readUploadedBuffer(file.fileUrl);
      res.json({
        base64: buf.toString('base64'),
        mimeType: file.mimeType,
        name: file.name,
        extension: file.extension,
      });
    } catch {
      res.status(404).json({
        error: 'File binary not found on server disk (Reason: Temporary container storage resets on restart).',
      });
    }
  });

  app.post('/api/files/:id/restore-binary', requireAuth(), (req: AuthedRequest, res) => {
    const file = db.data.files.find((f) => f.id === req.params.id);
    if (!file) {
      res.status(404).json({ error: 'File record not found.' });
      return;
    }
    const { base64Data } = req.body as { base64Data?: string };
    if (!base64Data) {
      res.status(400).json({ error: 'Binary data is required to restore file.' });
      return;
    }
    const raw = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
    const buffer = Buffer.from(raw, 'base64');
    file.fileUrl = db.saveBufferUpload(buffer, file.extension, 'fm_restored');
    file.sizeBytes = buffer.length;
    file.updatedAt = new Date().toISOString();
    file.history.unshift({
      action: 'Auto-restored binary from Local Device Vault',
      by: req.user!.id,
      at: file.updatedAt,
    });
    db.save();
    res.json({ file });
  });

  app.get('/api/files/:id/download', requireAuth(), (req, res) => {
    const file = db.data.files.find((f) => f.id === req.params.id);
    if (!file) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    try {
      const buf = db.readUploadedBuffer(file.fileUrl);
      res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${file.name.replace(/"/g, '')}"`
      );
      res.send(buf);
    } catch {
      res.status(404).json({ error: 'File not found.' });
    }
  });

  app.put('/api/files/:id/content', requireAuth(), (req: AuthedRequest, res) => {
    const file = db.data.files.find((f) => f.id === req.params.id);
    if (!file) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const { base64Data, historyNote } = req.body as { base64Data?: string; historyNote?: string };
    if (!base64Data) {
      res.status(400).json({ error: 'Updated file data is required.' });
      return;
    }
    const raw = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
    const buffer = Buffer.from(raw, 'base64');
    db.overwriteUploadedBuffer(file.fileUrl, buffer);
    file.sizeBytes = buffer.length;
    file.updatedAt = new Date().toISOString();
    file.history.unshift({
      action: historyNote || 'Edited content inside built-in viewer',
      by: req.user!.id,
      at: file.updatedAt,
    });
    db.save();
    res.json({ file });
  });

  app.patch('/api/files/:id', requireAuth(), (req: AuthedRequest, res) => {
    const file = db.data.files.find((f) => f.id === req.params.id);
    if (!file) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const { rename, toggleFavorite, addAnnotation, markOpened } = req.body as {
      rename?: string;
      toggleFavorite?: boolean;
      addAnnotation?: { page: number; type: 'highlight' | 'comment' | 'drawing' | 'signature'; text?: string; color?: string };
      markOpened?: boolean;
    };
    const now = new Date().toISOString();
    if (rename?.trim()) {
      const old = file.name;
      file.name = path.basename(rename.trim());
      file.history.unshift({ action: `Renamed from ${old}`, by: req.user!.id, at: now });
      file.updatedAt = now;
    }
    if (toggleFavorite) {
      const idx = file.favoriteBy.indexOf(req.user!.id);
      if (idx === -1) file.favoriteBy.push(req.user!.id);
      else file.favoriteBy.splice(idx, 1);
    }
    if (addAnnotation) {
      file.annotations.unshift({
        id: `ANN-${crypto.randomUUID().slice(0, 6)}`,
        page: addAnnotation.page || 1,
        type: addAnnotation.type,
        text: addAnnotation.text,
        color: addAnnotation.color,
        authorId: req.user!.id,
        createdAt: now,
      });
      file.history.unshift({ action: `Added ${addAnnotation.type}`, by: req.user!.id, at: now });
      file.updatedAt = now;
    }
    if (markOpened) {
      file.lastOpenedAt = now;
    }
    db.save();
    res.json({ file });
  });

  app.post('/api/files/:id/duplicate', requireAuth(), (req: AuthedRequest, res) => {
    const src = db.data.files.find((f) => f.id === req.params.id);
    if (!src) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const buf = db.readUploadedBuffer(src.fileUrl);
    const newUrl = db.saveBufferUpload(buf, src.extension, 'fm_copy');
    const now = new Date().toISOString();
    const copy: ManagedFileRecord = {
      ...src,
      id: `FIL-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
      name: `Copy_of_${src.name}`,
      fileUrl: newUrl,
      ownerId: req.user!.id,
      ownerName: req.user!.name,
      favoriteBy: [],
      annotations: [...src.annotations],
      history: [{ action: `Duplicated from ${src.name}`, by: req.user!.id, at: now }],
      createdAt: now,
      updatedAt: now,
    };
    db.data.files.unshift(copy);
    db.save();
    res.json({ file: copy });
  });

  app.delete('/api/files/:id', requireAuth(), (req: AuthedRequest, res) => {
    if (req.user!.role !== 'admin') {
      res.status(403).json({
        error: 'Agents cannot permanently delete files. Only Admin has permanent delete permission.',
      });
      return;
    }
    const idx = db.data.files.findIndex((f) => f.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const target = db.data.files[idx];
    db.data.files.splice(idx, 1);
    db.deleteUploadedFile(target.fileUrl);
    db.save();
    res.json({ ok: true });
  });

  app.post('/api/ai/file-assistant', requireAuth(), async (req: AuthedRequest, res) => {
    try {
      const { task, fileName, textContent, imageDataUrl, query, targetLanguage } = req.body as {
        task: 'summary' | 'qa' | 'highlight' | 'search' | 'translate' | 'missing_fields' | 'extract_info';
        fileName: string;
        textContent?: string;
        imageDataUrl?: string;
        query?: string;
        targetLanguage?: string;
      };
      const result = await analyzeDocumentWithAi({
        task,
        fileName: fileName || 'Document',
        textContent,
        imageDataUrl,
        query,
        targetLanguage: targetLanguage || req.user!.language || 'English',
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'AI File Assistant failed.',
      });
    }
  });

  // ------------------------------------------------------------------
  // 10. COMPLETE TUTORIAL CENTER (PRE-GENERATED LIBRARY & PROGRESS)
  // ------------------------------------------------------------------
  app.get('/api/tutorials', requireAuth(), (req: AuthedRequest, res) => {
    const tutorials =
      req.user!.role === 'admin'
        ? db.data.tutorials
        : db.data.tutorials.filter((t) => t.published);
    const myProgress = db.data.tutorialProgress.filter((p) => p.userId === req.user!.id);
    const allProgress = req.user!.role === 'admin' ? db.data.tutorialProgress : [];
    res.json({ tutorials, myProgress, allProgress });
  });

  app.post('/api/tutorials', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const body = req.body as Partial<TutorialItem> & { videoBase64?: string; videoExt?: string };
    if (!body.title?.trim() || !body.category?.trim()) {
      res.status(400).json({ error: 'Title and category are required.' });
      return;
    }
    let videoUrl = body.videoUrl;
    if (body.videoBase64) {
      const raw = body.videoBase64.includes(',') ? body.videoBase64.split(',')[1] : body.videoBase64;
      videoUrl = db.saveBufferUpload(Buffer.from(raw, 'base64'), body.videoExt || 'mp4', 'tutvid');
    }
    const now = new Date().toISOString();
    const item: TutorialItem = {
      id: `tut-${crypto.randomUUID().slice(0, 6)}`,
      category: body.category.trim(),
      buttonTarget: body.buttonTarget?.trim() || 'Feature Guide',
      title: body.title.trim(),
      level: body.level || 'Beginner',
      durationSeconds: Number(body.durationSeconds || 60),
      important: Boolean(body.important),
      required: Boolean(body.required),
      published: body.published !== undefined ? Boolean(body.published) : true,
      isNew: true,
      videoUrl,
      screenshotUrl:
        body.screenshotUrl || '/src/assets/images/tutorial_work_management_1796929584930.jpg',
      steps: Array.isArray(body.steps) && body.steps.length > 0 ? body.steps : ['Open the target feature.', 'Follow on-screen prompts.'],
      notes: body.notes || 'Pre-generated interactive tutorial.',
      commonErrors: body.commonErrors || [],
      relatedIds: body.relatedIds || [],
      practiceDemoName: body.practiceDemoName || 'Interactive Demo',
      practiceSteps: body.practiceSteps || [
        { instruction: 'Complete walkthrough', targetButtonLabel: 'Complete', hint: 'Practice button' },
      ],
      translations: body.translations || {},
      version: 'v1.0',
      versionHistory: [{ version: 'v1.0', notes: 'Published by Admin', updatedAt: now, updatedBy: req.user!.id }],
      createdBy: req.user!.id,
      updatedAt: now,
    };
    db.data.tutorials.unshift(item);
    db.save();
    res.json({ tutorial: item });
  });

  app.patch('/api/tutorials/:id', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const tut = db.data.tutorials.find((t) => t.id === req.params.id);
    if (!tut) {
      res.status(404).json({ error: 'Tutorial not found.' });
      return;
    }
    const patch = req.body as Partial<TutorialItem> & { versionNote?: string };
    const now = new Date().toISOString();
    if (patch.title !== undefined) tut.title = patch.title;
    if (patch.category !== undefined) tut.category = patch.category;
    if (patch.buttonTarget !== undefined) tut.buttonTarget = patch.buttonTarget;
    if (patch.notes !== undefined) tut.notes = patch.notes;
    if (patch.steps !== undefined) tut.steps = patch.steps;
    if (typeof patch.important === 'boolean') tut.important = patch.important;
    if (typeof patch.required === 'boolean') tut.required = patch.required;
    if (typeof patch.published === 'boolean') tut.published = patch.published;
    if (patch.version && patch.version !== tut.version) {
      tut.version = patch.version;
      tut.versionHistory.unshift({
        version: patch.version,
        notes: patch.versionNote || 'Updated tutorial version',
        updatedAt: now,
        updatedBy: req.user!.id,
      });
    }
    tut.updatedAt = now;
    db.save();
    res.json({ tutorial: tut });
  });

  app.delete('/api/tutorials/:id', requireAuth(), requireAdmin, (req, res) => {
    const idx = db.data.tutorials.findIndex((t) => t.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Tutorial not found.' });
      return;
    }
    const [removed] = db.data.tutorials.splice(idx, 1);
    db.deleteUploadedFile(removed.videoUrl);
    db.save();
    res.json({ ok: true });
  });

  app.post('/api/tutorials/:id/progress', requireAuth(), (req: AuthedRequest, res) => {
    const { status, bookmarked, watchLater } = req.body as {
      status?: 'not_started' | 'in_progress' | 'completed';
      bookmarked?: boolean;
      watchLater?: boolean;
    };
    let prog = db.data.tutorialProgress.find(
      (p) => p.userId === req.user!.id && p.tutorialId === req.params.id
    );
    const now = new Date().toISOString();
    if (!prog) {
      prog = {
        userId: req.user!.id,
        tutorialId: req.params.id,
        status: status || 'in_progress',
        bookmarked: Boolean(bookmarked),
        watchLater: Boolean(watchLater),
        lastWatchedAt: now,
        completedAt: status === 'completed' ? now : undefined,
      };
      db.data.tutorialProgress.push(prog);
    } else {
      if (status) prog.status = status;
      if (typeof bookmarked === 'boolean') prog.bookmarked = bookmarked;
      if (typeof watchLater === 'boolean') prog.watchLater = watchLater;
      prog.lastWatchedAt = now;
      if (status === 'completed') prog.completedAt = now;
    }
    db.save();
    res.json({ progress: prog });
  });

  // ------------------------------------------------------------------
  // 11. WALLET, TRANSACTIONS & ADMIN-APPROVED RECHARGE SYSTEM
  // ------------------------------------------------------------------
  app.get('/api/wallet', requireAuth(), (req: AuthedRequest, res) => {
    const myWallet = db.getOrCreateWallet({
      id: req.user!.id,
      name: req.user!.name,
      role: req.user!.role,
    });

    if (req.user!.role === 'admin') {
      const activeUsers = db.data.users.filter((u) => u.status !== 'deleted');
      for (const u of activeUsers) {
        db.getOrCreateWallet({ id: u.id, name: u.name, role: u.role });
      }
      db.save();
      res.json({
        wallet: myWallet,
        allWallets: db.data.wallets.filter((w) =>
          activeUsers.some((u) => u.id === w.userId)
        ),
        transactions: db.data.walletTransactions.slice(0, 500),
        rechargeRequests: db.data.walletRechargeRequests.slice(0, 200),
      });
      return;
    }

    db.save();
    res.json({
      wallet: myWallet,
      allWallets: [],
      transactions: db.data.walletTransactions
        .filter((t) => t.userId === req.user!.id)
        .slice(0, 300),
      rechargeRequests: db.data.walletRechargeRequests
        .filter((r) => r.userId === req.user!.id)
        .slice(0, 100),
    });
  });

  app.post('/api/wallet/recharge-request', requireAuth(), (req: AuthedRequest, res) => {
    const { amount, note } = req.body as { amount?: number; note?: string };
    const cleanAmount = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0 || cleanAmount > 10_000_000) {
      res.status(400).json({ error: 'Enter a valid recharge amount between ₹1 and ₹1,00,00,000.' });
      return;
    }
    const cleanNote = (note || '').trim().slice(0, 300) || 'Wallet recharge requested from Admin';

    db.getOrCreateWallet({ id: req.user!.id, name: req.user!.name, role: req.user!.role });
    const reqItem: WalletRechargeRequest = {
      id: db.nextRechargeId(),
      userId: req.user!.id,
      userName: req.user!.name,
      amount: cleanAmount,
      note: cleanNote,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    db.data.walletRechargeRequests.unshift(reqItem);

    db.addNotification({
      userId: 'ADM00001',
      title: `Wallet Recharge Request (${reqItem.id})`,
      message: `${req.user!.name} (${req.user!.id}) requested ₹${cleanAmount.toLocaleString('en-IN')} recharge: ${cleanNote}`,
      type: 'info',
      targetPage: 'wallet',
    });
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'WALLET_RECHARGE_REQUESTED',
      targetId: reqItem.id,
      details: `${req.user!.id} requested ₹${cleanAmount.toFixed(2)} recharge (${cleanNote})`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({ request: reqItem });
  });

  app.post('/api/wallet/recharge-requests/:id/decision', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const reqItem = db.data.walletRechargeRequests.find((r) => r.id === req.params.id);
    if (!reqItem || reqItem.status !== 'pending') {
      res.status(404).json({ error: 'Pending recharge request not found.' });
      return;
    }
    const { decision, adminNote } = req.body as {
      decision?: 'approve' | 'reject';
      adminNote?: string;
    };
    if (decision !== 'approve' && decision !== 'reject') {
      res.status(400).json({ error: 'Decision must be approve or reject.' });
      return;
    }

    const cleanNote = adminNote?.trim().slice(0, 240) || undefined;
    reqItem.reviewedAt = new Date().toISOString();
    reqItem.reviewedById = req.user!.id;
    reqItem.reviewedByName = req.user!.name;
    reqItem.adminNote = cleanNote;

    if (decision === 'reject') {
      reqItem.status = 'rejected';
      db.addNotification({
        userId: reqItem.userId,
        title: `Wallet Recharge Rejected (${reqItem.id})`,
        message: `Admin rejected ₹${reqItem.amount.toLocaleString('en-IN')} recharge request${cleanNote ? `: ${cleanNote}` : '.'}`,
        type: 'notice',
        targetPage: 'wallet',
      });
      db.addAuditLog({
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'WALLET_RECHARGE_REJECTED',
        targetId: reqItem.id,
        details: `Rejected recharge request ${reqItem.id} for ${reqItem.userId} (₹${reqItem.amount.toFixed(2)})`,
        ipAddress: extractClientIp(req),
      });
      db.save();
      res.json({ request: reqItem });
      return;
    }

    const targetUser = db.data.users.find((u) => u.id === reqItem.userId && u.status !== 'deleted');
    if (!targetUser) {
      res.status(404).json({ error: 'Target account no longer exists.' });
      return;
    }

    const { wallet, transaction } = db.recordWalletTransaction({
      user: { id: targetUser.id, name: targetUser.name, role: targetUser.role },
      type: 'credit',
      amount: reqItem.amount,
      description: `Wallet Recharge Approved${cleanNote ? ` (${cleanNote})` : ''}`,
      reference: reqItem.id,
      performedById: req.user!.id,
      performedByName: req.user!.name,
    });
    reqItem.status = 'approved';

    db.addNotification({
      userId: targetUser.id,
      title: `Wallet Recharged (+₹${reqItem.amount.toLocaleString('en-IN')})`,
      message: `Admin approved recharge ${reqItem.id}. Updated balance: ₹${wallet.balance.toLocaleString('en-IN')}.`,
      type: 'info',
      targetPage: 'wallet',
    });
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'WALLET_RECHARGE_APPROVED',
      targetId: reqItem.id,
      details: `Approved ${reqItem.id} and credited ₹${reqItem.amount.toFixed(2)} to ${targetUser.id}`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({ request: reqItem, wallet, transaction });
  });

  app.post('/api/wallet/transaction', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const { userId, type, amount, description, reference } = req.body as {
      userId?: string;
      type?: WalletTransactionType;
      amount?: number;
      description?: string;
      reference?: string;
    };
    const targetId = (userId || '').trim() || req.user!.id;
    const targetUser = db.data.users.find((u) => u.id === targetId && u.status !== 'deleted');
    if (!targetUser) {
      res.status(404).json({ error: 'Target user account not found.' });
      return;
    }
    if (type !== 'credit' && type !== 'debit') {
      res.status(400).json({ error: 'Transaction type must be credit or debit.' });
      return;
    }
    const cleanAmount = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0 || cleanAmount > 10_000_000) {
      res.status(400).json({ error: 'Enter a valid amount between ₹1 and ₹1,00,00,000.' });
      return;
    }
    const cleanDesc = (description || '').trim();
    if (!cleanDesc) {
      res.status(400).json({ error: 'Transaction description is required.' });
      return;
    }

    try {
      const { wallet, transaction } = db.recordWalletTransaction({
        user: { id: targetUser.id, name: targetUser.name, role: targetUser.role },
        type,
        amount: cleanAmount,
        description: cleanDesc,
        reference,
        performedById: req.user!.id,
        performedByName: req.user!.name,
      });

      if (targetUser.id !== req.user!.id) {
        db.addNotification({
          userId: targetUser.id,
          title:
            type === 'credit'
              ? `Wallet Credited (+₹${cleanAmount.toLocaleString('en-IN')})`
              : `Wallet Debited (-₹${cleanAmount.toLocaleString('en-IN')})`,
          message: `${cleanDesc}. Balance: ₹${wallet.balance.toLocaleString('en-IN')}`,
          type: type === 'credit' ? 'info' : 'notice',
          targetPage: 'wallet',
        });
      }

      db.addAuditLog({
        actorId: req.user!.id,
        actorRole: 'admin',
        action: type === 'credit' ? 'WALLET_CREDITED' : 'WALLET_DEBITED',
        targetId: targetUser.id,
        details: `${type.toUpperCase()} ₹${cleanAmount.toFixed(2)} on ${targetUser.id} (${cleanDesc})`,
        ipAddress: extractClientIp(req),
      });
      db.save();
      res.json({ wallet, transaction });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Transaction failed.' });
    }
  });

  // ------------------------------------------------------------------
  // STUDIO MEDIA PROXY (SSRF-SAFE STREAMING FOR VIDEO CLIP EDITOR)
  // ------------------------------------------------------------------
  const isPrivateOrRestrictedIp = (ipRaw: string): boolean => {
    const ip = ipRaw.trim().toLowerCase();
    if (!net.isIP(ip)) return true;

    if (net.isIPv4(ip)) {
      const octets = ip.split('.').map(Number);
      if (octets.length !== 4 || octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) return true;
      const [a, b] = octets;
      if (a === 0) return true; // 0.0.0.0/8
      if (a === 10) return true; // 10.0.0.0/8
      if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
      if (a === 127) return true; // 127.0.0.0/8 loopback
      if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
      if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
      if (a === 192 && b === 0 && octets[2] === 0) return true; // 192.0.0.0/24
      if (a === 192 && b === 168) return true; // 192.168.0.0/16
      if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
      if (a >= 224) return true; // multicast & reserved
      return false;
    }

    // IPv6 checks
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('::ffff:')) {
      return isPrivateOrRestrictedIp(ip.slice(7));
    }
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // ULA fc00::/7
    if (ip.startsWith('fe80') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
      return true; // fe80::/10 link-local
    }
    if (ip.startsWith('ff')) return true; // multicast
    return false;
  };

  const validateSafeRemoteVideoUrl = async (raw: string): Promise<URL> => {
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      throw new Error('Please enter a valid http or https video URL.');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Only http:// and https:// video links are supported.');
    }
    if (parsed.username || parsed.password) {
      throw new Error('URLs with embedded credentials are not allowed.');
    }
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      throw new Error('Private or local network video links are blocked.');
    }
    if (net.isIP(host)) {
      if (isPrivateOrRestrictedIp(host)) {
        throw new Error('Private or loopback IP video links are blocked.');
      }
      return parsed;
    }
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!records.length || records.some((rec) => isPrivateOrRestrictedIp(rec.address))) {
      throw new Error('Resolved video host is not a public internet address.');
    }
    return parsed;
  };

  app.get('/api/media/video-proxy', requireAuth(), async (req: AuthedRequest, res) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl) {
      res.status(400).json({ error: 'Video URL query parameter is required.' });
      return;
    }

    const MAX_VIDEO_BYTES = 150 * 1024 * 1024;
    const abortController = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      let currentUrl = await validateSafeRemoteVideoUrl(rawUrl);
      let upstream: globalThis.Response | null = null;
      const reqHeaders: Record<string, string> = {
        'User-Agent': 'PixelWheelStudio/1.0',
        Accept: 'video/*,application/octet-stream;q=0.9,*/*;q=0.5',
      };
      if (typeof req.headers.range === 'string' && req.headers.range.trim()) {
        reqHeaders.Range = req.headers.range.trim();
      }

      for (let hop = 0; hop < 4; hop += 1) {
        const timeoutSignal = AbortSignal.timeout(30_000);
        const combinedSignal = AbortSignal.any([abortController.signal, timeoutSignal]);
        const response = await fetch(currentUrl.toString(), {
          method: 'GET',
          headers: reqHeaders,
          redirect: 'manual',
          signal: combinedSignal,
        });

        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('location');
          await response.body?.cancel().catch(() => undefined);
          if (!location) {
            res.status(502).json({ error: 'Video URL returned an invalid redirect.' });
            return;
          }
          const resolvedRedirect = new URL(location, currentUrl).toString();
          currentUrl = await validateSafeRemoteVideoUrl(resolvedRedirect);
          continue;
        }
        upstream = response;
        break;
      }

      if (!upstream) {
        res.status(502).json({ error: 'Too many redirects from remote video link.' });
        return;
      }

      if (!upstream.ok && upstream.status !== 206) {
        await upstream.body?.cancel().catch(() => undefined);
        res.status(502).json({ error: `Remote video server responded with HTTP ${upstream.status}.` });
        return;
      }

      let contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html')) {
        // Attempt safe extraction of direct video stream from og:video or <video>/<source> tags
        const rawHtml = (await upstream.text()).slice(0, 220_000);
        const patterns = [
          /<meta[^>]+property=["']og:video(?::secure_url|:url)?["'][^>]+content=["']([^"']+)["']/i,
          /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video(?::secure_url|:url)?["']/i,
          /<(?:video|source)[^>]+src=["']([^"']+\.(?:mp4|webm|mov)(?:\?[^"']*)?)["']/i,
        ];
        let extractedMediaUrl = '';
        for (const pat of patterns) {
          const m = pat.exec(rawHtml);
          if (m?.[1]) {
            const candidate = m[1].replace(/&amp;/g, '&').trim();
            if (/\.(mp4|webm|mov)(\?|$)/i.test(candidate) || !candidate.includes('youtube.com/embed')) {
              extractedMediaUrl = candidate;
              break;
            }
          }
        }
        if (!extractedMediaUrl) {
          res.status(415).json({
            error:
              'This webpage link does not expose a direct MP4/WebM video stream. For YouTube links use YouTube mode, or upload a video file.',
          });
          return;
        }
        const resolvedMediaUrl = await validateSafeRemoteVideoUrl(
          new URL(extractedMediaUrl, currentUrl).toString()
        );
        const mediaResp = await fetch(resolvedMediaUrl.toString(), {
          method: 'GET',
          headers: reqHeaders,
          redirect: 'manual',
          signal: AbortSignal.any([abortController.signal, AbortSignal.timeout(30_000)]),
        });
        if (!mediaResp.ok && mediaResp.status !== 206) {
          await mediaResp.body?.cancel().catch(() => undefined);
          res.status(502).json({ error: `Extracted video URL responded with HTTP ${mediaResp.status}.` });
          return;
        }
        upstream = mediaResp;
        contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      }

      if (
        contentType &&
        !contentType.startsWith('video/') &&
        !contentType.includes('octet-stream') &&
        !contentType.includes('application/mp4')
      ) {
        await upstream.body?.cancel().catch(() => undefined);
        res.status(415).json({
          error:
            'This link does not return a direct video stream (.mp4, .webm, .mov). Paste a direct video link or upload a file.',
        });
        return;
      }

      const contentLengthHeader = upstream.headers.get('content-length');
      const declaredSize = contentLengthHeader ? Number(contentLengthHeader) : 0;
      if (Number.isFinite(declaredSize) && declaredSize > MAX_VIDEO_BYTES) {
        await upstream.body?.cancel().catch(() => undefined);
        res.status(413).json({ error: 'Remote video exceeds the 150 MB studio stream limit.' });
        return;
      }

      if (!upstream.body) {
        res.status(502).json({ error: 'Remote video stream returned an empty response.' });
        return;
      }

      res.status(upstream.status);
      res.setHeader('Content-Type', contentType || 'video/mp4');
      res.setHeader('Cache-Control', 'no-store');
      if (contentLengthHeader) res.setHeader('Content-Length', contentLengthHeader);
      const acceptRanges = upstream.headers.get('accept-ranges');
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);

      const nodeStream = Readable.fromWeb(upstream.body as unknown as import('node:stream/web').ReadableStream);
      let streamedBytes = 0;

      nodeStream.on('data', (chunk: Buffer) => {
        streamedBytes += chunk.length;
        if (streamedBytes > MAX_VIDEO_BYTES) {
          nodeStream.destroy(new Error('Stream exceeded 150 MB limit'));
        }
      });

      nodeStream.on('error', () => {
        if (!res.headersSent) {
          res.status(502).json({ error: 'Interrupted while streaming remote video.' });
        } else if (!res.writableEnded) {
          res.end();
        }
      });

      nodeStream.pipe(res);
    } catch (err) {
      if (abortController.signal.aborted) return;
      const msg = err instanceof Error ? err.message : 'Unable to load remote video URL.';
      const statusCode =
        msg.includes('blocked') || msg.includes('not a public') || msg.includes('Only http') || msg.includes('valid')
          ? 400
          : 502;
      if (!res.headersSent) {
        res.status(statusCode).json({ error: msg });
      }
    }
  });

  app.get('/api/media/youtube-info', requireAuth(), async (req: AuthedRequest, res) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl) {
      res.status(400).json({ error: 'YouTube URL is required.' });
      return;
    }

    let videoId = '';
    try {
      const parsed = new URL(rawUrl);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
      if (host === 'youtu.be') {
        videoId = parsed.pathname.split('/').filter(Boolean)[0] || '';
      } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
        if (parsed.pathname === '/watch') {
          videoId = parsed.searchParams.get('v') || '';
        } else {
          const parts = parsed.pathname.split('/').filter(Boolean);
          if (parts[0] && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
            videoId = parts[1] || '';
          }
        }
      }
    } catch {
      res.status(400).json({ error: 'Invalid YouTube URL.' });
      return;
    }

    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      res.status(400).json({ error: 'Could not find a valid 11-character YouTube video ID.' });
      return;
    }

    const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
    let title = `YouTube Video (${videoId})`;
    let authorName = 'YouTube';
    let thumbnailUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    try {
      const oeResp = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (oeResp.ok) {
        const oe = (await oeResp.json()) as {
          title?: string;
          author_name?: string;
          thumbnail_url?: string;
        };
        if (oe.title) title = oe.title;
        if (oe.author_name) authorName = oe.author_name;
        if (oe.thumbnail_url) thumbnailUrl = oe.thumbnail_url;
      }
    } catch {
      // Fallback to default YouTube thumbnail and watch info
    }

    res.json({
      videoId,
      title,
      authorName,
      thumbnailUrl,
      watchUrl,
      embedUrl: `https://www.youtube.com/embed/${videoId}?enablejsapi=1&rel=0`,
    });
  });

  app.post('/api/studio/generate-video', requireAuth(), async (req: AuthedRequest, res) => {
    const { prompt, targetSeconds, language, voiceName } = req.body as {
      prompt?: string;
      targetSeconds?: number;
      language?: string;
      voiceName?: string;
    };

    const cleanPrompt = String(prompt || '').trim();
    if (!cleanPrompt) {
      res.status(400).json({ error: 'Please describe what video you want to create.' });
      return;
    }

    const seconds = Number(targetSeconds);
    if (!Number.isFinite(seconds) || seconds < 5 || seconds > 300) {
      res.status(400).json({ error: 'Video duration must be between 5 seconds and 5 minutes (300 seconds).' });
      return;
    }

    try {
      const plan = await generateTimedVideoPlanAndAudio({
        prompt: cleanPrompt,
        targetSeconds: seconds,
        language: language || 'Auto',
        voiceName: voiceName || 'Kore',
      });
      res.json(plan);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate video plan.';
      if (/429|RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(msg)) {
        res.status(429).json({
          error:
            'Daily AI free-tier quota is currently exhausted. We switched background translation off automatic loops and moved requests to gemini-helium. Please retry shortly or upgrade the API key billing plan in Settings > Secrets.',
        });
        return;
      }
      const statusCode = msg.includes('GEMINI_API_KEY') ? 500 : 502;
      res.status(statusCode).json({ error: msg });
    }
  });

  // ------------------------------------------------------------------
  // CROSS-PLATFORM APP INSTALLER DOWNLOADS (Apple .mobileconfig & Windows .cmd)
  // ------------------------------------------------------------------
  const resolveSafePortalOrigin = (req: Request): string => {
    const rawCandidate =
      typeof req.query.origin === 'string' && req.query.origin.trim()
        ? req.query.origin.trim()
        : `${req.protocol}://${req.get('host') || 'localhost:3000'}`;
    try {
      const parsed = new URL(rawCandidate);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Unsupported protocol');
      }
      return parsed.origin;
    } catch {
      const fallbackHost = (req.get('host') || 'localhost:3000').replace(/[^a-zA-Z0-9.:-]/g, '');
      return `https://${fallbackHost}`;
    }
  };

  const escapeXml = (val: string): string =>
    val
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');

  app.get('/api/download/apple-profile', (req: Request, res: Response) => {
    const origin = resolveSafePortalOrigin(req);
    const appUrl = escapeXml(`${origin}/`);
    let iconBase64 = '';
    const iconCandidates = [
      path.resolve(process.cwd(), 'public', 'apple-touch-icon.png'),
      path.resolve(process.cwd(), 'dist', 'apple-touch-icon.png'),
    ];
    for (const candidate of iconCandidates) {
      if (fs.existsSync(candidate)) {
        iconBase64 = fs.readFileSync(candidate).toString('base64');
        break;
      }
    }

    const iconXml = iconBase64
      ? `\n        <key>Icon</key>\n        <data>${iconBase64}</data>`
      : '';

    const mobileConfig = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>PayloadContent</key>
    <array>
      <dict>
        <key>FullScreen</key>
        <true/>${iconXml}
        <key>IgnoreManifestScope</key>
        <false/>
        <key>IsRemovable</key>
        <true/>
        <key>Label</key>
        <string>DW Portal</string>
        <key>PayloadDescription</key>
        <string>Adds Dharmendra Working Portal as a full-screen web app icon on iPhone, iPad, and Mac.</string>
        <key>PayloadDisplayName</key>
        <string>Dharmendra Working Portal Web Clip</string>
        <key>PayloadIdentifier</key>
        <string>com.dharmendra.workingportal.webclip</string>
        <key>PayloadType</key>
        <string>com.apple.webClip.managed</string>
        <key>PayloadUUID</key>
        <string>9B37F51A-7C42-4D9E-9A15-4E6D2F8B1C30</string>
        <key>PayloadVersion</key>
        <integer>1</integer>
        <key>Precomposed</key>
        <true/>
        <key>URL</key>
        <string>${appUrl}</string>
      </dict>
    </array>
    <key>PayloadDescription</key>
    <string>Install Dharmendra Working Portal on Apple ecosystem devices (iOS, iPadOS, macOS).</string>
    <key>PayloadDisplayName</key>
    <string>Dharmendra Working Portal</string>
    <key>PayloadIdentifier</key>
    <string>com.dharmendra.workingportal.profile</string>
    <key>PayloadOrganization</key>
    <string>Dharmendra Working Portal</string>
    <key>PayloadRemovalDisallowed</key>
    <false/>
    <key>PayloadType</key>
    <string>Configuration</string>
    <key>PayloadUUID</key>
    <string>4A29D8C3-6E11-4B58-B741-8C0F3E9A2D61</string>
    <key>PayloadVersion</key>
    <integer>1</integer>
  </dict>
</plist>
`;
    res.setHeader('Content-Type', 'application/x-apple-aspen-config; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="DW-Portal.mobileconfig"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(mobileConfig);
  });

  app.get('/api/download/windows-launcher', (req: Request, res: Response) => {
    const origin = resolveSafePortalOrigin(req);
    // Reject any characters that could break Windows cmd quoting
    const safeUrl = `${origin}/`.replace(/["'&|<>^%\r\n]/g, '');
    const cmdScript = [
      '@echo off',
      'setlocal',
      `set "APP_URL=${safeUrl}"`,
      'if exist "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" (',
      '  start "" "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" --app="%APP_URL%"',
      '  exit /b 0',
      ')',
      'if exist "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" (',
      '  start "" "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" --app="%APP_URL%"',
      '  exit /b 0',
      ')',
      'if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" (',
      '  start "" "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" --app="%APP_URL%"',
      '  exit /b 0',
      ')',
      'if exist "%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe" (',
      '  start "" "%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe" --app="%APP_URL%"',
      '  exit /b 0',
      ')',
      'start "" "%APP_URL%"',
      'exit /b 0',
      '',
    ].join('\r\n');

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="Dharmendra-Portal-Windows.cmd"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(cmdScript);
  });

  app.get('/api/download/status', (_req: Request, res: Response) => {
    res.json({ binaries: getAllNativeBinaryStatuses() });
  });

  app.get('/api/download/binary/:platform', (req: Request, res: Response) => {
    const key = String(req.params.platform || '');
    if (!isValidBinaryKey(key)) {
      res.status(400).json({ error: 'Invalid platform identifier.' });
      return;
    }
    const spec = getBinarySpec(key);
    const localPath = findLocalBinaryPath(key);
    if (localPath) {
      res.setHeader('Content-Type', spec.mime);
      res.setHeader('Content-Disposition', `attachment; filename="${spec.fileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.sendFile(localPath);
      return;
    }
    const rawExternal = process.env[spec.envKey];
    if (rawExternal && rawExternal.trim()) {
      try {
        const parsed = new URL(rawExternal.trim());
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          res.redirect(302, parsed.toString());
          return;
        }
      } catch {
        // invalid URL treated as unavailable
      }
    }
    res.status(404).json({
      error: `Compiled ${spec.fileName} is not uploaded on this server yet. Place it in public/downloads/${spec.fileName} or set ${spec.envKey}, or download the ready-to-build ZIP kit.`,
    });
  });

  app.get('/api/download/kit/:platform', async (req: Request, res: Response) => {
    const platform = String(req.params.platform || '').toLowerCase();
    const origin = resolveSafePortalOrigin(req);
    try {
      if (platform === 'android') {
        const buf = await buildAndroidKitZip(origin);
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="Dharmendra-Portal-Android-APK-Kit.zip"'
        );
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.send(buf);
        return;
      }
      if (platform === 'windows') {
        const buf = await buildWindowsKitZip(origin);
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="Dharmendra-Portal-Windows-EXE-Kit.zip"'
        );
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.send(buf);
        return;
      }
      if (platform === 'apple') {
        const buf = await buildAppleKitZip(origin);
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="Dharmendra-Portal-Apple-IPA-Kit.zip"'
        );
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.send(buf);
        return;
      }
      res.status(400).json({ error: 'Unsupported kit platform. Use android, windows, or apple.' });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to build native kit ZIP.',
      });
    }
  });

  // ------------------------------------------------------------------
  // 12. APP INSTALLER / APK BUILDER (ZIP -> GITHUB ACTIONS AUTO-BUILD)
  // Accessible to BOTH Admin and Agent!
  // ------------------------------------------------------------------
  const resolveGitHubBuildConfig = (): {
    repo: string | null;
    branch: string;
    token: string | null;
    source: 'admin_settings' | 'env' | 'none';
  } => {
    const saved = db.data.githubBuildConfig;
    if (saved?.repo && saved.repo.includes('/')) {
      return {
        repo: saved.repo.trim(),
        branch: (saved.branch || 'main').trim(),
        token: saved.token?.trim() || process.env.GITHUB_TOKEN?.trim() || null,
        source: 'admin_settings',
      };
    }
    const envRepo = process.env.GITHUB_REPO?.trim() || null;
    const envToken = process.env.GITHUB_TOKEN?.trim() || null;
    if (envRepo && envRepo.includes('/')) {
      return {
        repo: envRepo,
        branch: (process.env.GITHUB_BRANCH || 'main').trim(),
        token: envToken,
        source: 'env',
      };
    }
    return { repo: null, branch: 'main', token: null, source: 'none' };
  };

  const getPublicGitHubConfig = (): GitHubBuildPublicStatus => {
    const cfg = resolveGitHubBuildConfig();
    return {
      configured: Boolean(cfg.repo && cfg.token),
      repo: cfg.repo,
      branch: cfg.branch,
      hasToken: Boolean(cfg.token),
      source: cfg.source,
    };
  };

  app.get('/api/app-installer/overview', requireAuth(), (_req: AuthedRequest, res) => {
    res.json({
      binaries: getAllNativeBinaryStatuses(),
      jobs: db.data.appBuildJobs.slice(0, 30),
      github: getPublicGitHubConfig(),
    });
  });

  app.post('/api/app-installer/github-config', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const { repo, branch, token, clearToken } = req.body as {
      repo?: string;
      branch?: string;
      token?: string;
      clearToken?: boolean;
    };
    const cleanRepo = String(repo || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
    if (!cleanRepo || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(cleanRepo)) {
      res.status(400).json({ error: 'Enter a valid GitHub repository in format owner/repo.' });
      return;
    }
    const existingToken = db.data.githubBuildConfig?.token;
    const nextToken = clearToken
      ? undefined
      : token && token.trim()
        ? token.trim()
        : existingToken;
    db.data.githubBuildConfig = {
      repo: cleanRepo,
      branch: String(branch || 'main').trim() || 'main',
      ...(nextToken ? { token: nextToken } : {}),
    };
    db.save();
    res.json({ ok: true, github: getPublicGitHubConfig() });
  });

  app.post('/api/app-installer/upload-zip', requireAuth(), async (req: AuthedRequest, res) => {
    try {
      const { fileName, base64Data } = req.body as { fileName?: string; base64Data?: string };
      if (!fileName || !base64Data) {
        res.status(400).json({ error: 'ZIP fileName and base64Data are required.' });
        return;
      }
      const cleanName = path.basename(String(fileName)).replace(/[^A-Za-z0-9._-]/g, '_');
      if (!cleanName.toLowerCase().endsWith('.zip')) {
        res.status(400).json({ error: 'Please upload a valid .zip app kit file.' });
        return;
      }
      const commaIdx = base64Data.indexOf(',');
      const pureB64 = commaIdx >= 0 ? base64Data.slice(commaIdx + 1) : base64Data;
      const buf = Buffer.from(pureB64, 'base64');
      if (buf.length === 0 || buf.length > 40 * 1024 * 1024) {
        res.status(400).json({ error: 'ZIP file must be between 1 byte and 40 MB.' });
        return;
      }

      const zip = await JSZip.loadAsync(buf);
      const entryNames = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
      const lowerSet = new Set(entryNames.map((n) => n.toLowerCase()));

      const workflowFile =
        entryNames.find((n) => /\.github\/workflows\/.*\.(ya?ml)$/i.test(n)) || null;
      const hasPackageJson = Array.from(lowerSet).some((n) => n === 'package.json' || n.endsWith('/package.json'));
      const hasCapConfig = Array.from(lowerSet).some((n) => n.endsWith('capacitor.config.json'));
      const hasMainJs = Array.from(lowerSet).some((n) => n === 'main.js' || n.endsWith('/main.js'));
      const hasIcon = Array.from(lowerSet).some((n) => /icon\.(png|ico|icns)$/i.test(n));

      let platform: AppBuildPlatform = 'android';
      const hint = `${cleanName} ${workflowFile || ''}`.toLowerCase();
      if (hint.includes('win') || hint.includes('exe') || (hasMainJs && !hasCapConfig)) {
        platform = 'windows';
      } else if (hint.includes('apple') || hint.includes('ios') || hint.includes('ipa') || hint.includes('mac')) {
        platform = 'apple';
      }

      const validationChecks = [
        { label: 'ZIP Archive Validated', ok: entryNames.length > 0, detail: `${entryNames.length} file(s) found inside archive.` },
        { label: 'package.json Found', ok: hasPackageJson, detail: hasPackageJson ? 'App dependencies manifest detected.' : 'Missing package.json.' },
        {
          label: platform === 'windows' ? 'Electron Entry (main.js)' : 'Capacitor Config (capacitor.config.json)',
          ok: platform === 'windows' ? hasMainJs : hasCapConfig,
          detail:
            platform === 'windows'
              ? hasMainJs
                ? 'Desktop wrapper script detected.'
                : 'Missing main.js.'
              : hasCapConfig
                ? 'Mobile app wrapper config detected.'
                : 'Missing capacitor.config.json.',
        },
        {
          label: 'GitHub Actions Workflow',
          ok: Boolean(workflowFile),
          detail: workflowFile ? `Detected ${workflowFile}` : 'No .github/workflows/*.yml found (use portal kit ZIP).',
        },
        { label: 'App Icon Asset', ok: hasIcon, detail: hasIcon ? 'Launcher icon included.' : 'Optional icon not found.' },
      ];

      const now = new Date().toISOString();
      const gh = resolveGitHubBuildConfig();
      const job: AppBuildJob = {
        id: `BLD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        platform,
        fileName: cleanName,
        sizeBytes: buf.length,
        uploadedById: req.user!.id,
        uploadedByName: req.user!.name,
        uploadedByRole: req.user!.role,
        status: gh.repo && gh.token && workflowFile ? 'validated' : 'awaiting_github',
        workflowFile,
        detectedFiles: entryNames.slice(0, 40),
        validationChecks,
        progressPercent: workflowFile ? 40 : 25,
        statusMessage:
          gh.repo && gh.token && workflowFile
            ? `ZIP validated (${platform.toUpperCase()}). Ready to trigger automatic GitHub Actions build on ${gh.repo}.`
            : `ZIP validated (${platform.toUpperCase()}). Connect GitHub Actions (Admin) or upload this ZIP to GitHub Actions to compile the real ${platform === 'android' ? '.apk' : platform === 'windows' ? '.exe' : '.ipa'}.`,
        ...(gh.repo ? { githubRepo: gh.repo } : {}),
        createdAt: now,
        updatedAt: now,
      };

      // Persist uploaded ZIP kit copy on disk under data/uploads/kits safely
      const kitsDir = path.resolve(process.cwd(), 'data', 'kits');
      if (!fs.existsSync(kitsDir)) fs.mkdirSync(kitsDir, { recursive: true });
      fs.writeFileSync(path.resolve(kitsDir, `${job.id}.zip`), buf);

      db.data.appBuildJobs.unshift(job);
      if (db.data.appBuildJobs.length > 50) db.data.appBuildJobs.length = 50;
      db.addAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'APP_KIT_ZIP_UPLOADED',
        targetId: job.id,
        details: `${req.user!.name} uploaded ${cleanName} (${platform}) for app build.`,
        ipAddress: extractClientIp(req),
      });
      db.save();

      res.json({ job, github: getPublicGitHubConfig() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? `Invalid ZIP file: ${err.message}` : 'Failed to parse ZIP file.',
      });
    }
  });

  app.post('/api/app-installer/jobs/:id/trigger-github', requireAuth(), async (req: AuthedRequest, res) => {
    const job = db.data.appBuildJobs.find((j) => j.id === req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Build job not found.' });
      return;
    }
    const gh = resolveGitHubBuildConfig();
    if (!gh.repo || !gh.token) {
      job.status = 'awaiting_github';
      job.progressPercent = 45;
      job.statusMessage =
        'GitHub Actions repo/token is not connected yet. Admin can connect it above, or download/upload the ZIP to GitHub → Actions tab to compile the real binary.';
      job.updatedAt = new Date().toISOString();
      db.save();
      res.status(400).json({
        error: job.statusMessage,
        job,
        github: getPublicGitHubConfig(),
      });
      return;
    }
    if (!job.workflowFile) {
      res.status(400).json({ error: 'This ZIP does not contain a .github/workflows/*.yml workflow file.' });
      return;
    }

    const wfName = path.basename(job.workflowFile);
    try {
      const dispatchRes = await fetch(
        `https://api.github.com/repos/${gh.repo}/actions/workflows/${encodeURIComponent(wfName)}/dispatches`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${gh.token}`,
            'Content-Type': 'application/json',
            'X-GitHub-Api-Version': '2022-11-28',
          },
          body: JSON.stringify({ ref: gh.branch }),
        }
      );

      if (!dispatchRes.ok) {
        const errText = await dispatchRes.text().catch(() => '');
        job.status = 'failed';
        job.progressPercent = 50;
        job.statusMessage = `GitHub Actions returned ${dispatchRes.status}: ${errText.slice(0, 180) || 'Check repo name, branch, workflow file, and token (repo + workflow scope).'}`;
        job.updatedAt = new Date().toISOString();
        db.save();
        res.status(502).json({ error: job.statusMessage, job });
        return;
      }

      job.status = 'queued';
      job.githubRepo = gh.repo;
      job.githubRunUrl = `https://github.com/${gh.repo}/actions`;
      job.progressPercent = 65;
      job.statusMessage = `GitHub Actions build triggered on ${gh.repo} (${wfName}). Click "Sync Build Status" in ~30–180 seconds to check completion & download artifact.`;
      job.updatedAt = new Date().toISOString();
      db.save();
      res.json({ job });
    } catch (err) {
      job.status = 'failed';
      job.statusMessage = err instanceof Error ? err.message : 'Network error triggering GitHub Actions.';
      job.updatedAt = new Date().toISOString();
      db.save();
      res.status(502).json({ error: job.statusMessage, job });
    }
  });

  app.post('/api/app-installer/jobs/:id/sync-github', requireAuth(), async (req: AuthedRequest, res) => {
    const job = db.data.appBuildJobs.find((j) => j.id === req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Build job not found.' });
      return;
    }
    const gh = resolveGitHubBuildConfig();
    if (!gh.repo || !gh.token || !job.workflowFile) {
      res.status(400).json({ error: 'GitHub Actions is not configured for live status sync.' });
      return;
    }
    const wfName = path.basename(job.workflowFile);
    try {
      const runsRes = await fetch(
        `https://api.github.com/repos/${gh.repo}/actions/workflows/${encodeURIComponent(wfName)}/runs?per_page=1`,
        {
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${gh.token}`,
            'X-GitHub-Api-Version': '2022-11-28',
          },
        }
      );
      if (!runsRes.ok) {
        res.status(502).json({ error: `GitHub API returned ${runsRes.status}.` });
        return;
      }
      const data = (await runsRes.json()) as {
        workflow_runs?: Array<{
          id: number;
          status: string;
          conclusion: string | null;
          html_url: string;
        }>;
      };
      const latest = data.workflow_runs?.[0];
      if (!latest) {
        res.json({ job, message: 'No runs found yet on GitHub Actions.' });
        return;
      }
      job.githubRunId = latest.id;
      job.githubRunUrl = latest.html_url;
      if (latest.status === 'completed') {
        if (latest.conclusion === 'success') {
          job.status = 'completed';
          job.progressPercent = 100;
          job.githubArtifactUrl = latest.html_url;
          job.statusMessage = 'Build succeeded on GitHub Actions! Open the run link to download the compiled artifact.';
        } else {
          job.status = 'failed';
          job.progressPercent = 90;
          job.statusMessage = `GitHub Actions run finished with status: ${latest.conclusion || 'failed'}.`;
        }
      } else {
        job.status = 'in_progress';
        job.progressPercent = 80;
        job.statusMessage = `GitHub Actions build is currently ${latest.status}...`;
      }
      job.updatedAt = new Date().toISOString();
      db.save();
      res.json({ job });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to sync GitHub status.' });
    }
  });

  app.post('/api/app-installer/upload-binary', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const { platform, base64Data } = req.body as { platform?: string; base64Data?: string };
    if (!platform || !isValidBinaryKey(platform) || !base64Data) {
      res.status(400).json({ error: 'Valid platform (android, windows, appleIos, appleMac) and binary file are required.' });
      return;
    }
    const spec = getBinarySpec(platform);
    const commaIdx = base64Data.indexOf(',');
    const pureB64 = commaIdx >= 0 ? base64Data.slice(commaIdx + 1) : base64Data;
    const buf = Buffer.from(pureB64, 'base64');
    if (buf.length === 0 || buf.length > 45 * 1024 * 1024) {
      res.status(400).json({ error: 'Compiled binary must be between 1 byte and 45 MB.' });
      return;
    }
    const dlDir = path.resolve(process.cwd(), 'public', 'downloads');
    if (!fs.existsSync(dlDir)) fs.mkdirSync(dlDir, { recursive: true });
    fs.writeFileSync(path.resolve(dlDir, spec.fileName), buf);
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'APP_BINARY_UPLOADED',
      targetId: spec.fileName,
      details: `Uploaded compiled binary ${spec.fileName} (${buf.length} bytes) for direct 1-click download.`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    res.json({ ok: true, binaries: getAllNativeBinaryStatuses() });
  });

  app.delete('/api/app-installer/jobs/:id', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const idx = db.data.appBuildJobs.findIndex((j) => j.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Build job not found.' });
      return;
    }
    const [removed] = db.data.appBuildJobs.splice(idx, 1);
    const kitPath = path.resolve(process.cwd(), 'data', 'kits', `${removed.id}.zip`);
    if (fs.existsSync(kitPath)) {
      try {
        fs.unlinkSync(kitPath);
      } catch {
        // ignore
      }
    }
    db.save();
    res.json({ ok: true });
  });

  // GitHub Octokit Org Repos Proxy (POST body so tokens never appear in URL logs)
  app.post('/api/github/org-repos', requireAuth(), async (req: AuthedRequest, res) => {
    const body = (req.body || {}) as {
      org?: string;
      token?: string;
      apiVersion?: string;
    };
    const gh = resolveGitHubBuildConfig();
    const rawOrg = String(body.org || '')
      .trim()
      .replace(/^https?:\/\/github\.com\//i, '')
      .replace(/\.git$/i, '')
      .split('/')[0]
      .trim();
    const savedOwner = gh.repo && gh.repo.includes('/') ? gh.repo.split('/')[0].trim() : '';
    const org = rawOrg || (req.user!.role === 'admin' ? savedOwner : '');
    if (!org || !/^[a-zA-Z0-9._-]+$/.test(org)) {
      res.status(400).json({
        error:
          'Enter a valid GitHub org/username (or save owner/repo once in APK / App Builder → Connect GitHub Actions).',
      });
      return;
    }
    const providedToken = String(body.token || '').trim();
    const useServerToken = !providedToken && req.user!.role === 'admin' && Boolean(gh.token);
    const effectiveToken = providedToken || (useServerToken ? gh.token! : '');
    const requestedVersion = String(body.apiVersion || '2026-03-10').trim();
    const apiVersion = /^\d{4}-\d{2}-\d{2}$/.test(requestedVersion)
      ? requestedVersion
      : '2026-03-10';

    try {
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': apiVersion,
        'User-Agent': 'Dharmendra-Working-Portal',
      };
      if (effectiveToken) {
        headers.Authorization = `Bearer ${effectiveToken}`;
      }
      let targetKind: 'org' | 'user' = 'org';
      let ghRes = await fetch(
        `https://api.github.com/orgs/${encodeURIComponent(org)}/repos?per_page=30&sort=updated`,
        { headers }
      );
      if (ghRes.status === 404) {
        targetKind = 'user';
        ghRes = await fetch(
          `https://api.github.com/users/${encodeURIComponent(org)}/repos?per_page=30&sort=updated`,
          { headers }
        );
      }
      const data = await ghRes.json().catch(() => null);
      if (!ghRes.ok) {
        const ghMsg =
          data && typeof data === 'object' && 'message' in data
            ? String((data as { message?: string }).message)
            : `GitHub API returned ${ghRes.status}`;
        res.status(ghRes.status).json({
          error: `GitHub API (${ghRes.status}): ${ghMsg}`,
          details: data,
        });
        return;
      }
      res.json({
        org,
        targetKind,
        apiVersion,
        authenticated: Boolean(effectiveToken),
        usedServerToken: useServerToken,
        savedRepo: req.user!.role === 'admin' ? gh.repo : null,
        repos: Array.isArray(data) ? data : [],
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to reach GitHub API.',
      });
    }
  });

  // ------------------------------------------------------------------
  // 13. CALENDAR & HOLIDAYS (BUILT-IN + ADMIN CUSTOM HOLIDAYS)
  // ------------------------------------------------------------------
  const getAllMergedHolidays = (): CalendarHoliday[] => {
    const custom = Array.isArray(db.data.customHolidays) ? db.data.customHolidays : [];
    return [...BUILT_IN_HOLIDAYS, ...custom].sort((a, b) => a.date.localeCompare(b.date));
  };

  app.get('/api/calendar/holidays', requireAuth(), (_req: AuthedRequest, res) => {
    const todayIst = getISTDateAndTime().loginDate;
    const holidays = getAllMergedHolidays();
    res.json({
      holidays,
      builtInCount: BUILT_IN_HOLIDAYS.length,
      customCount: (db.data.customHolidays || []).length,
      todayIst,
    });
  });

  app.post('/api/calendar/holidays', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const { date, name, type, description } = req.body as {
      date?: string;
      name?: string;
      type?: string;
      description?: string;
    };
    const cleanDate = String(date || '').trim();
    const cleanName = String(name || '').trim().slice(0, 100);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      res.status(400).json({ error: 'Valid date (YYYY-MM-DD) is required.' });
      return;
    }
    if (!cleanName) {
      res.status(400).json({ error: 'Holiday name is required.' });
      return;
    }
    const cleanType: CalendarHoliday['type'] =
      type === 'national' || type === 'festival' || type === 'custom' ? type : 'custom';
    const holiday: CalendarHoliday = {
      id: `hol-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      date: cleanDate,
      name: cleanName,
      type: cleanType,
      description: description ? String(description).trim().slice(0, 240) : undefined,
      isBuiltIn: false,
      createdBy: req.user!.name,
      createdAt: new Date().toISOString(),
    };
    if (!Array.isArray(db.data.customHolidays)) db.data.customHolidays = [];
    db.data.customHolidays.push(holiday);
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'CALENDAR_HOLIDAY_ADDED',
      targetId: holiday.id,
      details: `Added holiday "${holiday.name}" on ${holiday.date}`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    broadcastAll({ type: 'calendar:update', holiday });
    res.json({ ok: true, holiday, holidays: getAllMergedHolidays() });
  });

  app.delete('/api/calendar/holidays/:id', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const id = String(req.params.id || '').trim();
    if (!Array.isArray(db.data.customHolidays)) db.data.customHolidays = [];
    const idx = db.data.customHolidays.findIndex((h) => h.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Custom holiday not found (built-in holidays cannot be deleted).' });
      return;
    }
    const [removed] = db.data.customHolidays.splice(idx, 1);
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'CALENDAR_HOLIDAY_DELETED',
      targetId: id,
      details: `Removed holiday "${removed.name}" (${removed.date})`,
      ipAddress: extractClientIp(req),
    });
    db.save();
    broadcastAll({ type: 'calendar:update' });
    res.json({ ok: true, holidays: getAllMergedHolidays() });
  });

  // ------------------------------------------------------------------
  // 14. PORTAL VERSION & LIVE UPDATE BROADCAST
  // ------------------------------------------------------------------
  const buildCurrentUpdateInfo = (): PortalUpdateInfo => {
    if (db.data.portalUpdateInfo) {
      return db.data.portalUpdateInfo;
    }
    return {
      version: db.data.portalVersion || 'v2.9.0',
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
  };

  app.get('/api/portal/version', requireAuth(), (_req: AuthedRequest, res) => {
    res.json(buildCurrentUpdateInfo());
  });

  app.post('/api/portal/version/ack', requireAuth(), (req: AuthedRequest, res) => {
    const version = String((req.body as { version?: string })?.version || '').trim().slice(0, 32);
    if (!version) {
      res.status(400).json({ error: 'Version is required.' });
      return;
    }
    req.user!.seenPortalVersion = version;
    const prev = Array.isArray(req.user!.seenPortalVersions) ? req.user!.seenPortalVersions : [];
    if (!prev.includes(version)) {
      req.user!.seenPortalVersions = [...prev, version].slice(-50);
    }
    db.save();
    res.json({ ok: true, user: db.sanitizeUser(req.user!) });
  });

  app.post('/api/admin/portal/version-bump', requireAuth(), requireAdmin, (req: AuthedRequest, res) => {
    const { version, title, updateMessage, highlights } = req.body as {
      version?: string;
      title?: string;
      updateMessage?: string;
      highlights?: string[] | string;
    };
    const cleanVersion = String(version || '').trim().slice(0, 32);
    if (!cleanVersion) {
      res.status(400).json({ error: 'Version string is required (e.g. v2.7.1).' });
      return;
    }
    const cleanTitle =
      String(title || '').trim().slice(0, 120) || `Portal Updated to ${cleanVersion}`;
    const cleanMsg =
      String(updateMessage || '').trim().slice(0, 600) ||
      `Portal updated to version ${cleanVersion} with new features and improvements.`;
    const parsedHighlights = Array.isArray(highlights)
      ? highlights.map((h) => String(h || '').trim()).filter(Boolean).slice(0, 12)
      : typeof highlights === 'string'
        ? highlights
            .split('\n')
            .map((h) => h.trim())
            .filter(Boolean)
            .slice(0, 12)
        : [];

    const updateInfo: PortalUpdateInfo = {
      version: cleanVersion,
      title: cleanTitle,
      updateMessage: cleanMsg,
      highlights: parsedHighlights,
      updatedAt: new Date().toISOString(),
      updatedBy: req.user!.name,
    };

    db.data.portalVersion = cleanVersion;
    db.data.portalUpdateInfo = updateInfo;
    db.addAuditLog({
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'PORTAL_VERSION_BROADCAST',
      targetId: cleanVersion,
      details: `Broadcast update ${cleanVersion}: ${cleanTitle}`,
      ipAddress: extractClientIp(req),
    });
    db.save();

    const notif = db.addNotification({
      userId: 'ALL',
      title: `Portal Update (${cleanVersion})`,
      message: cleanMsg,
      type: 'notice',
      targetPage: 'calendar',
    });
    pushNotificationRealtime(notif);

    broadcastAll({
      type: 'portal:update',
      ...updateInfo,
    });

    res.json({
      ok: true,
      ...updateInfo,
    });
  });

  // Structured JSON error handler for API requests (never leak raw HTML error traces)
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api/')) {
      next(err);
      return;
    }
    if (res.headersSent) return;
    const errObj = err as { type?: string; status?: number; statusCode?: number; message?: string };
    if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
      res.status(413).json({
        error: 'Upload payload too large (413) — Reason: Request exceeds the 60 MB JSON body limit. Try uploading a smaller file (< 40 MB).',
      });
      return;
    }
    const status = Number(errObj?.status || errObj?.statusCode || 500);
    const reason = errObj?.message || 'Unexpected backend error';
    res.status(status).json({
      error: `Request failed (${status}) — Reason: ${reason}`,
    });
  });

  // ------------------------------------------------------------------
  // HTTP SERVER, WEBSOCKET & VITE / STATIC SERVING
  // ------------------------------------------------------------------
  const server = http.createServer(app);
  setupWebSocketServer(server);

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*path}', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server, path: '/__vite_hmr' },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = Number(process.env.PORT || 3000);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Dharmendra Working Portal server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
