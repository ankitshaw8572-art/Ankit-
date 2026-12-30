import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Fingerprint,
  KeyRound,
  Lock,
  Mail,
  Phone,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import type { EmailDispatchLog, PublicUser, SupportedLanguage } from '../../shared/types.ts';
import { apiFetch, setAuthToken } from '../lib/api.ts';
import { SUPPORTED_LANGUAGES } from '../lib/i18n.ts';
import {
  loadLocalPasskeyHints,
  verifyDevicePasskeyAssertion,
  type SavedLocalPasskeyHint,
} from '../lib/passkey.ts';
import { formatCountdownMs, type PublicMaintenanceStatus } from './MaintenanceCenterView.tsx';
import { WebsiteAvailableBanner } from './SmartNotificationOverlay.tsx';
import { AppDownloadBar } from './AppDownloadBar.tsx';

interface AuthStatusResponse {
  needsAdminBootstrap: boolean;
  detectedIp: string;
  deviceInfo: { deviceType: string; os: string; browser: string };
  ipBlocked: boolean;
  blockReason: string | null;
}

interface AuthPortalProps {
  onAuthenticated: (user: PublicUser, scope: 'full' | 'suspended_only') => void;
}

type AuthTab = 'login' | 'register' | 'recover';

export const AuthPortal: React.FC<AuthPortalProps> = ({ onAuthenticated }) => {
  const [tab, setTab] = useState<AuthTab>('login');
  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  // First-run ADM00001 bootstrap state
  const [bootName, setBootName] = useState('');
  const [bootEmail, setBootEmail] = useState('');
  const [bootMobile, setBootMobile] = useState('');
  const [bootPassword, setBootPassword] = useState('');

  // Login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailChallenge, setEmailChallenge] = useState<{
    emailChallengeToken: string;
    userId: string;
    name: string;
    email: string;
    mobileVerified: boolean;
  } | null>(null);
  const [emailCodeInput, setEmailCodeInput] = useState('');
  const [mobileChallenge, setMobileChallenge] = useState<{
    challengeToken: string;
    userId: string;
    name: string;
  } | null>(null);
  const [mobileVerifyInput, setMobileVerifyInput] = useState('');

  // Passkey Sign-In state
  const [showPasskeyLogin, setShowPasskeyLogin] = useState(false);
  const [passkeyEmail, setPasskeyEmail] = useState('');
  const [passkeyCode, setPasskeyCode] = useState('');
  const [savedDevicePasskeys] = useState<SavedLocalPasskeyHint[]>(() =>
    loadLocalPasskeyHints().filter((h) => h.kind === 'webauthn')
  );

  // Registration Request state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regMobile, setRegMobile] = useState('');
  const [regLanguage, setRegLanguage] = useState<SupportedLanguage>('English');
  const [regPassword, setRegPassword] = useState('');

  // Recovery Cross-Check state
  const [recEmail, setRecEmail] = useState('');
  const [recMobile, setRecMobile] = useState('');
  const [recToken, setRecToken] = useState<string | null>(null);
  const [recVerifiedInfo, setRecVerifiedInfo] = useState<{
    userId: string;
    accountType: string;
    name: string;
  } | null>(null);
  const [newPassword, setNewPassword] = useState('');

  // Email Dispatch Preview Inbox (so verification & recovery links can be tested immediately)
  const [showInbox, setShowInbox] = useState(false);
  const [inboxEmails, setInboxEmails] = useState<EmailDispatchLog[]>([]);

  // Agent Login Maintenance Red Bar state
  const [maintenance, setMaintenance] = useState<PublicMaintenanceStatus | null>(null);
  const [maintTickMs, setMaintTickMs] = useState<number>(Date.now());
  const [showAvailableBanner, setShowAvailableBanner] = useState(false);
  const wasMaintenanceActiveRef = React.useRef(false);

  const loadMaintenance = async () => {
    try {
      const m = await apiFetch<PublicMaintenanceStatus>('/api/maintenance/public');
      if (wasMaintenanceActiveRef.current && !m.active) {
        setShowAvailableBanner(true);
      }
      wasMaintenanceActiveRef.current = Boolean(m.active);
      setMaintenance(m);
    } catch {
      // ignore
    }
  };

  const loadStatus = async () => {
    try {
      const s = await apiFetch<AuthStatusResponse>('/api/auth/status');
      setStatus(s);
    } catch {
      // ignore
    }
  };

  const loadInbox = async () => {
    try {
      const res = await apiFetch<{ emails: EmailDispatchLog[] }>('/api/emails/dispatch-preview');
      setInboxEmails(res.emails);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadStatus();
    loadInbox();
    loadMaintenance();
    const pollTimer = setInterval(loadMaintenance, 4000);
    const secTimer = setInterval(() => setMaintTickMs(Date.now()), 1000);

    const params = new URLSearchParams(window.location.search);
    const verifyEmailToken = params.get('verifyEmail');
    const recoverTokenParam = params.get('recoverToken');

    if (verifyEmailToken) {
      apiFetch<{ verified: boolean; userId: string; email: string }>(
        `/api/auth/verify-email/${encodeURIComponent(verifyEmailToken)}`
      )
        .then((res) => {
          setInfo(
            `Email verified for ${res.userId} (${res.email}). You may now log in with Email and Password.`
          );
          window.history.replaceState({}, '', '/');
        })
        .catch((err) => setError(err instanceof Error ? err.message : 'Verification failed.'));
    }

    if (recoverTokenParam) {
      setTab('recover');
      setRecToken(recoverTokenParam);
      apiFetch<{ valid: boolean; userId: string; accountType: string; name: string }>(
        `/api/auth/recovery-verify/${encodeURIComponent(recoverTokenParam)}`
      )
        .then((res) => {
          setRecVerifiedInfo({
            userId: res.userId,
            accountType: res.accountType,
            name: res.name,
          });
        })
        .catch((err) => setError(err instanceof Error ? err.message : 'Recovery link invalid.'));
    }

    return () => {
      clearInterval(pollTimer);
      clearInterval(secTimer);
    };
  }, []);

  const handleBootstrapAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/bootstrap-admin', {
        method: 'POST',
        body: JSON.stringify({
          name: bootName,
          email: bootEmail,
          mobile: bootMobile,
          password: bootPassword,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, 'full');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin setup failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const res = await apiFetch<{
        status: 'authenticated' | 'mobile_crosscheck_required' | 'email_verification_required' | 'suspended';
        token?: string;
        user?: PublicUser;
        challengeToken?: string;
        emailChallengeToken?: string;
        userId?: string;
        name?: string;
        email?: string;
        mobileVerified?: boolean;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });

      if (res.status === 'email_verification_required' && res.emailChallengeToken) {
        setEmailChallenge({
          emailChallengeToken: res.emailChallengeToken,
          userId: res.userId || '',
          name: res.name || '',
          email: res.email || email,
          mobileVerified: Boolean(res.mobileVerified),
        });
        loadInbox();
        setInfo(
          'Password accepted. Enter the 6-digit Email Verification Code sent by your Administrator (or check Verification Inbox).'
        );
      } else if (res.status === 'mobile_crosscheck_required' && res.challengeToken) {
        setMobileChallenge({
          challengeToken: res.challengeToken,
          userId: res.userId || '',
          name: res.name || '',
        });
        setInfo('Password accepted. Complete Registered Mobile Number cross-check to enter.');
      } else if (res.token && res.user) {
        setAuthToken(res.token);
        onAuthenticated(res.user, res.status === 'suspended' ? 'suspended_only' : 'full');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed.');
      loadStatus();
    } finally {
      setLoading(false);
    }
  };

  const handleDevicePasskeySignIn = async (hint?: SavedLocalPasskeyHint) => {
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const ids = hint ? [hint.credentialId] : savedDevicePasskeys.map((h) => h.credentialId);
      const assertion = await verifyDevicePasskeyAssertion(ids);
      if (!assertion.ok) {
        setError(
          `${assertion.reason} — Tip: Use your PK-... Portal Passkey Code below or Sign In with Password.`
        );
        return;
      }
      const res = await apiFetch<{
        status: 'authenticated' | 'suspended';
        token: string;
        user: PublicUser;
      }>('/api/auth/passkey/login', {
        method: 'POST',
        body: JSON.stringify({
          email: hint?.email || passkeyEmail.trim() || undefined,
          credentialId: assertion.credentialId,
          passkeySecret: assertion.proofSecret,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, res.status === 'suspended' ? 'suspended_only' : 'full');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Passkey sign-in failed.');
      loadStatus();
    } finally {
      setLoading(false);
    }
  };

  const handlePortalPasskeyCodeSignIn = async () => {
    if (!passkeyCode.trim()) {
      setError('Enter your PK-... Portal Passkey Code.');
      return;
    }
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const res = await apiFetch<{
        status: 'authenticated' | 'suspended';
        token: string;
        user: PublicUser;
      }>('/api/auth/passkey/login', {
        method: 'POST',
        body: JSON.stringify({
          email: passkeyEmail.trim() || undefined,
          passkeySecret: passkeyCode.trim(),
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, res.status === 'suspended' ? 'suspended_only' : 'full');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Passkey sign-in failed.');
      loadStatus();
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmailCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailChallenge) return;
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{
        status: 'authenticated' | 'mobile_crosscheck_required' | 'suspended';
        token?: string;
        user?: PublicUser;
        challengeToken?: string;
        userId?: string;
        name?: string;
      }>('/api/auth/verify-email-code', {
        method: 'POST',
        body: JSON.stringify({
          emailChallengeToken: emailChallenge.emailChallengeToken,
          code: emailCodeInput,
        }),
      });
      if (res.status === 'mobile_crosscheck_required' && res.challengeToken) {
        setEmailChallenge(null);
        setEmailCodeInput('');
        setMobileChallenge({
          challengeToken: res.challengeToken,
          userId: res.userId || '',
          name: res.name || '',
        });
        setInfo('Email verified! Complete Registered Mobile Number cross-check to enter.');
      } else if (res.token && res.user) {
        setAuthToken(res.token);
        onAuthenticated(res.user, res.status === 'suspended' ? 'suspended_only' : 'full');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Email code verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleMobileCrossCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mobileChallenge) return;
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/verify-mobile', {
        method: 'POST',
        body: JSON.stringify({
          challengeToken: mobileChallenge.challengeToken,
          mobile: mobileVerifyInput,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, 'full');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mobile verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      await apiFetch('/api/auth/register-request', {
        method: 'POST',
        body: JSON.stringify({
          name: regName,
          email: regEmail,
          mobile: regMobile,
          language: regLanguage,
          password: regPassword,
        }),
      });
      setInfo(
        'Registration request submitted. Once the Administrator approves it, a secure Email Verification Link will be issued.'
      );
      setRegName('');
      setRegEmail('');
      setRegMobile('');
      setRegPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration request failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRecoveryCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const res = await apiFetch<{
        matched: boolean;
        message: string;
        recoveryToken: string;
      }>('/api/auth/recovery-check', {
        method: 'POST',
        body: JSON.stringify({ email: recEmail, mobile: recMobile }),
      });
      setInfo(
        `${res.message} Open the Verification & Recovery Inbox below to activate your link.`
      );
      await loadInbox();
      setShowInbox(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Recovery check failed.');
    } finally {
      setLoading(false);
    }
  };

  const openTokenDirectly = async (token: string, type: EmailDispatchLog['type']) => {
    setError('');
    setInfo('');
    if (type === 'verification') {
      try {
        const res = await apiFetch<{ verified: boolean; userId: string; email: string }>(
          `/api/auth/verify-email/${encodeURIComponent(token)}`
        );
        setInfo(`Email verified for ${res.userId} (${res.email}). You can now sign in.`);
        setEmailChallenge(null);
        setEmailCodeInput('');
        setTab('login');
        setShowInbox(false);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Verification failed.');
      }
    } else if (type === 'recovery') {
      try {
        const res = await apiFetch<{ valid: boolean; userId: string; accountType: string; name: string }>(
          `/api/auth/recovery-verify/${encodeURIComponent(token)}`
        );
        setRecToken(token);
        setRecVerifiedInfo({
          userId: res.userId,
          accountType: res.accountType,
          name: res.name,
        });
        setTab('recover');
        setShowInbox(false);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Recovery link invalid.');
      }
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recToken) return;
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ ok: boolean; userId: string }>('/api/auth/recovery-reset', {
        method: 'POST',
        body: JSON.stringify({ token: recToken, newPassword }),
      });
      setInfo(`New password saved for ${res.userId}. Sign in using your Email and new Password.`);
      setRecToken(null);
      setRecVerifiedInfo(null);
      setNewPassword('');
      setTab('login');
      window.history.replaceState({}, '', '/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <span className="text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
            Dharmendra Working Portal
          </span>
          <div className="hidden md:flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            <span>IP: {status?.detectedIp || 'Detecting...'}</span>
            <span aria-hidden="true">·</span>
            <span>
              {status?.deviceInfo
                ? `${status.deviceInfo.deviceType} / ${status.deviceInfo.browser}`
                : 'Client Verified'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              loadInbox();
              setShowInbox((v) => !v);
            }}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            Verification Inbox ({inboxEmails.length})
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-10 grid lg:grid-cols-12 gap-8 items-start">
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-5 space-y-6"
        >
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
              Admin (ADM00001) · Verified Field Agents
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight [text-wrap:balance]">
              Operations, IP Login Security, and Cross-Check Access Control
            </h1>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Every sign-in is inspected against registered device IP records, suspicious
              cross-account activity detection, and Email + Mobile Number database verification.
              No OTPs are required—verification uses secure expiring links.
            </p>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>Network Inspection</span>
              <span className="font-mono tabular-nums">
                {status?.ipBlocked ? 'BLOCKED' : 'PERMITTED'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-4 text-sm pt-2 border-t border-slate-100 dark:border-slate-800">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Detected IP</div>
                <div className="font-mono font-medium tabular-nums mt-0.5">
                  {status?.detectedIp || '---'}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Platform & Mode</div>
                <div className="font-medium mt-0.5">
                  {status?.deviceInfo.deviceType || 'Detecting'} ({status?.deviceInfo.os || '---'}) ·{' '}
                  {typeof window !== 'undefined' &&
                  (window.matchMedia('(display-mode: standalone)').matches ||
                    (window.navigator as unknown as { standalone?: boolean }).standalone === true)
                    ? 'App'
                    : 'Website'}
                </div>
              </div>
            </div>
            {status?.ipBlocked && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  ACCESS BLOCKED: {status.blockReason || 'This IP address is blocked by Admin.'}
                </span>
              </div>
            )}
          </div>

          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl overflow-hidden">
            <img
              src="/src/assets/images/tutorial_login_security_1796929583236.jpg"
              alt="Operations control workstation displaying IP security verification"
              referrerPolicy="no-referrer"
              className="w-full h-44 object-cover"
            />
            <div className="p-4 text-xs text-slate-600 dark:text-slate-400 flex items-center justify-between">
              <span>Zero-retention completed work policy active</span>
              <span className="font-mono">IST · Asia/Kolkata</span>
            </div>
          </div>
        </motion.section>

        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, delay: 0.04, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-7"
        >
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 sm:p-8">
            {status?.needsAdminBootstrap ? (
              <form onSubmit={handleBootstrapAdmin} className="space-y-5">
                <div>
                  <h2 className="text-xl font-bold">Initialize Primary Admin (ADM00001)</h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    First-run setup: create the primary Administrator account (ADM00001) with your own Email, Password, and Mobile Number. No other user can register until this Admin account is created.
                  </p>
                </div>

                {error && (
                  <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                    {error}
                  </div>
                )}

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                      Admin Full Name
                    </label>
                    <input
                      type="text"
                      required
                      value={bootName}
                      onChange={(e) => setBootName(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      placeholder="Enter Admin full name"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                      Admin ID (Fixed)
                    </label>
                    <input
                      type="text"
                      disabled
                      value="ADM00001"
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 text-slate-500"
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                      Registered Email Address
                    </label>
                    <input
                      type="email"
                      required
                      value={bootEmail}
                      onChange={(e) => setBootEmail(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      placeholder="Enter Admin email address"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                      Registered Mobile Number (10 digits)
                    </label>
                    <input
                      type="tel"
                      required
                      value={bootMobile}
                      onChange={(e) => setBootMobile(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      placeholder="Enter 10-digit mobile number"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Admin Password (minimum 6 characters)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={bootPassword}
                    onChange={(e) => setBootPassword(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    placeholder="Create a secure password"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 text-sm font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors flex items-center justify-center gap-2"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {loading ? 'Initializing ADM00001...' : 'Create ADM00001 & Enter Dashboard'}
                </button>
              </form>
            ) : (
              <>
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg mb-6">
                  <button
                    type="button"
                    onClick={() => {
                      setTab('login');
                      setError('');
                    }}
                    className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      tab === 'login'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                    }`}
                  >
                    Common Login
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('register');
                      setError('');
                    }}
                    className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      tab === 'register'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                    }`}
                  >
                    Agent Registration
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('recover');
                      setError('');
                    }}
                    className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      tab === 'recover'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                    }`}
                  >
                    Email + Mobile Recovery
                  </button>
                </div>

                <AnimatePresence mode="wait">
                  {error && (
                    <motion.div
                      key="err"
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.16 }}
                      className="mb-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2"
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </motion.div>
                  )}
                </AnimatePresence>

                <AnimatePresence mode="wait">
                  {info && (
                    <motion.div
                      key="info"
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.16 }}
                      className="mb-4 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{info}</span>
                    </motion.div>
                  )}
                </AnimatePresence>

                <AnimatePresence mode="wait">
                  {tab === 'login' && !mobileChallenge && !emailChallenge && (
                    <motion.form
                      key="tab-login"
                      initial={{ opacity: 0, x: 8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -8 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      onSubmit={handleLogin}
                      className="space-y-4"
                    >
                    <div>
                      <h2 className="text-lg font-bold">Sign In (Admin or Agent)</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Use your registered Email and Password. If Admin added you with an Email Verification Code, signing in will prompt for that code and log you in automatically.
                      </p>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                        Email Address
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                        <input
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          placeholder="Enter your registered email"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                        Password
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                        <input
                          type="password"
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          placeholder="Enter your password"
                        />
                      </div>
                    </div>
                    <motion.button
                      whileTap={{ scale: 0.985 }}
                      type="submit"
                      disabled={loading || Boolean(status?.ipBlocked)}
                      className="w-full py-2.5 px-4 text-sm font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
                    >
                      <span>{loading ? 'Verifying Credentials...' : 'Sign In'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </motion.button>

                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
                      <button
                        type="button"
                        onClick={() => {
                          setShowPasskeyLogin((v) => !v);
                          setError('');
                        }}
                        className="w-full py-2 px-3 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center gap-2"
                      >
                        <Fingerprint className="w-4 h-4 text-blue-600" />
                        {showPasskeyLogin ? 'Hide Passkey Sign-In' : 'Sign in with Passkey'}
                      </button>

                      {showPasskeyLogin && (
                        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3 text-xs">
                          {savedDevicePasskeys.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="font-semibold text-slate-600 dark:text-slate-300">
                                Saved Device Passkeys
                              </div>
                              {savedDevicePasskeys.map((hint) => (
                                <button
                                  key={hint.credentialId}
                                  type="button"
                                  disabled={loading || Boolean(status?.ipBlocked)}
                                  onClick={() => handleDevicePasskeySignIn(hint)}
                                  className="w-full p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-blue-500 flex items-center justify-between text-left"
                                >
                                  <span>
                                    <span className="font-semibold block">{hint.label}</span>
                                    <span className="text-[11px] font-mono text-slate-500">{hint.email}</span>
                                  </span>
                                  <Fingerprint className="w-4 h-4 text-blue-600 shrink-0" />
                                </button>
                              ))}
                            </div>
                          )}

                          <div className="space-y-2">
                            <input
                              type="email"
                              value={passkeyEmail}
                              onChange={(e) => setPasskeyEmail(e.target.value)}
                              placeholder="Email (optional for Passkey)"
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                            <input
                              type="text"
                              value={passkeyCode}
                              onChange={(e) => setPasskeyCode(e.target.value)}
                              placeholder="Enter Portal Passkey Code (PK-...)"
                              className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={loading || Boolean(status?.ipBlocked)}
                                onClick={handlePortalPasskeyCodeSignIn}
                                className="flex-1 py-2 px-3 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-500 disabled:opacity-50"
                              >
                                Unlock with Passkey Code
                              </button>
                              <button
                                type="button"
                                disabled={loading || Boolean(status?.ipBlocked)}
                                onClick={() => handleDevicePasskeySignIn()}
                                className="py-2 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-medium"
                              >
                                Device Biometric
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                    </motion.form>
                  )}

                  {tab === 'login' && emailChallenge && (
                    <motion.form
                      key="tab-email-code"
                      initial={{ opacity: 0, x: 8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -8 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      onSubmit={handleVerifyEmailCode}
                      className="space-y-4"
                    >
                    <div>
                      <h2 className="text-lg font-bold">Verify Email Code & Auto-Login</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        Account <span className="font-mono font-semibold">{emailChallenge.userId}</span> ({emailChallenge.name}) · {emailChallenge.email}.
                        {emailChallenge.mobileVerified && (
                          <span className="ml-1.5 text-emerald-600 font-semibold">
                            Mobile already verified by Admin.
                          </span>
                        )}
                      </p>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                        Email Verification Code
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                        <input
                          type="text"
                          required
                          value={emailCodeInput}
                          onChange={(e) => setEmailCodeInput(e.target.value)}
                          className="w-full pl-9 pr-3 py-2 text-sm font-mono tracking-widest rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          placeholder="Enter 6-digit code sent by Admin"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setEmailChallenge(null);
                          setEmailCodeInput('');
                          setError('');
                        }}
                        className="px-4 py-2.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                      >
                        Back
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          loadInbox();
                          setShowInbox(true);
                        }}
                        className="px-3.5 py-2.5 text-xs font-medium rounded-lg border border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                      >
                        Check Verification Inbox
                      </button>
                      <button
                        type="submit"
                        disabled={loading}
                        className="flex-1 py-2.5 px-4 text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg flex items-center justify-center gap-2"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        {loading ? 'Verifying Code...' : 'Verify Code & Enter Dashboard'}
                      </button>
                    </div>
                    </motion.form>
                  )}

                  {tab === 'login' && mobileChallenge && (
                    <motion.form
                      key="tab-mobile"
                      initial={{ opacity: 0, x: 8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -8 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      onSubmit={handleMobileCrossCheck}
                      className="space-y-4"
                    >
                    <div>
                      <h2 className="text-lg font-bold">Registered Mobile Number Cross-Check</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        Account <span className="font-mono font-semibold">{mobileChallenge.userId}</span> ({mobileChallenge.name}) requires database cross-check of your registered mobile number before opening the dashboard.
                      </p>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                        Registered Mobile Number
                      </label>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                        <input
                          type="tel"
                          required
                          value={mobileVerifyInput}
                          onChange={(e) => setMobileVerifyInput(e.target.value)}
                          className="w-full pl-9 pr-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          placeholder="Enter 10-digit registered mobile"
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setMobileChallenge(null);
                          setMobileVerifyInput('');
                        }}
                        className="px-4 py-2.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                      >
                        Back
                      </button>
                      <button
                        type="submit"
                        disabled={loading}
                        className="flex-1 py-2.5 px-4 text-sm font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-slate-800 flex items-center justify-center gap-2"
                      >
                        <UserCheck className="w-4 h-4" />
                        {loading ? 'Checking Database...' : 'Verify & Open Dashboard'}
                      </button>
                    </div>
                      </motion.form>
                    )}

                  {tab === 'register' && (
                    <motion.form
                      key="tab-register"
                      initial={{ opacity: 0, x: 8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -8 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      onSubmit={handleRegisterRequest}
                      className="space-y-4"
                    >
                    <div>
                      <h2 className="text-lg font-bold">Request Agent Account</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Requests require Admin approval, followed by secure Email Link verification.
                      </p>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Full Name
                        </label>
                        <input
                          type="text"
                          required
                          value={regName}
                          onChange={(e) => setRegName(e.target.value)}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Preferred Language
                        </label>
                        <select
                          value={regLanguage}
                          onChange={(e) => setRegLanguage(e.target.value as SupportedLanguage)}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          {SUPPORTED_LANGUAGES.map((lang) => (
                            <option key={lang} value={lang}>
                              {lang}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Email Address
                        </label>
                        <input
                          type="email"
                          required
                          value={regEmail}
                          onChange={(e) => setRegEmail(e.target.value)}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Mobile Number (10 digits)
                        </label>
                        <input
                          type="tel"
                          required
                          value={regMobile}
                          onChange={(e) => setRegMobile(e.target.value)}
                          className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Password
                      </label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-2.5 px-4 text-sm font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-slate-800 flex items-center justify-center gap-2"
                    >
                      <UserPlus className="w-4 h-4" />
                      {loading ? 'Submitting Request...' : 'Submit Registration Request'}
                    </button>
                      </motion.form>
                    )}

                  {tab === 'recover' && !recVerifiedInfo && (
                    <motion.form
                      key="tab-recover"
                      initial={{ opacity: 0, x: 8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -8 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      onSubmit={handleRecoveryCheck}
                      className="space-y-4"
                    >
                    <div>
                      <h2 className="text-lg font-bold">Email + Mobile Number Cross-Check</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Both Registered Email and Registered Mobile Number must match the same
                        account. Repeated mismatches alert the Administrator.
                      </p>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Registered Email Address
                      </label>
                      <input
                        type="email"
                        required
                        value={recEmail}
                        onChange={(e) => setRecEmail(e.target.value)}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Registered Mobile Number
                      </label>
                      <input
                        type="tel"
                        required
                        value={recMobile}
                        onChange={(e) => setRecMobile(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-2.5 px-4 text-sm font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-slate-800 flex items-center justify-center gap-2"
                    >
                      <KeyRound className="w-4 h-4" />
                      {loading ? 'Cross-Checking Database...' : 'Verify & Send Recovery Link'}
                    </button>
                      </motion.form>
                    )}

                  {tab === 'recover' && recVerifiedInfo && (
                    <motion.form
                      key="tab-reset"
                      initial={{ opacity: 0, x: 8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -8 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      onSubmit={handleResetPassword}
                      className="space-y-4"
                    >
                    <div className="p-4 rounded-lg bg-slate-100 dark:bg-slate-800 space-y-1">
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Verified Account Details
                      </div>
                      <div className="text-sm font-semibold">
                        {recVerifiedInfo.name} ·{' '}
                        <span className="font-mono">{recVerifiedInfo.userId}</span> ·{' '}
                        <span className="capitalize">{recVerifiedInfo.accountType}</span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Old and setup passwords are permanently deleted and never displayed or
                        restored. Set a new password below.
                      </p>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        New Password (minimum 6 characters)
                      </label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-2.5 px-4 text-sm font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-slate-800"
                    >
                      {loading ? 'Updating Password...' : 'Save New Password'}
                    </button>
                      </motion.form>
                    )}
                </AnimatePresence>
              </>
            )}
          </div>

          <AnimatePresence>
            {showInbox && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="mt-6 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Dispatched Verification & Recovery Links</h3>
                  <button
                    type="button"
                    onClick={() => setShowInbox(false)}
                    className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  >
                    Close
                  </button>
                </div>
                {inboxEmails.length === 0 ? (
                  <p className="text-xs text-slate-500">No verification or recovery emails dispatched yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
                    {inboxEmails.map((em) => {
                      const codeMatch =
                        em.verificationCode ||
                        em.body.match(/Email Verification Code:\s*(\d{6})/i)?.[1];
                      return (
                        <div key={em.id} className="py-3 flex flex-wrap items-start justify-between gap-4 text-xs">
                          <div className="space-y-1 flex-1 min-w-[200px]">
                            <div className="font-semibold">{em.subject}</div>
                            <div className="text-slate-500 font-mono">To: {em.toEmail}</div>
                            {codeMatch && (
                              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-300 font-mono font-bold tracking-widest">
                                Code: {codeMatch}
                              </div>
                            )}
                            <p className="text-slate-600 dark:text-slate-400 whitespace-pre-line">{em.body}</p>
                          </div>
                          <div className="flex flex-col gap-1.5 shrink-0">
                            {codeMatch && emailChallenge && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEmailCodeInput(codeMatch);
                                  setShowInbox(false);
                                }}
                                className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-medium whitespace-nowrap"
                              >
                                Use Code ({codeMatch})
                              </button>
                            )}
                            {(em.type === 'verification' || em.type === 'recovery') && (
                              <button
                                type="button"
                                onClick={() => openTokenDirectly(em.token, em.type)}
                                className="px-3 py-1.5 rounded-md bg-slate-900 dark:bg-blue-600 text-white font-medium whitespace-nowrap"
                              >
                                Open Secure Link
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* 7A. Agent Login Maintenance Red Bar (shown ONLY during active maintenance) */}
          <AnimatePresence>
            {maintenance?.active && (
              <motion.div
                key="agent-maintenance-red-bar"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="mt-6 rounded-xl bg-red-600 text-white border border-red-700 p-5 shadow-lg space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold">
                    <ShieldAlert className="w-5 h-5 shrink-0" />
                    <span>Website Under Maintenance</span>
                    <span className="font-mono text-xs opacity-90">(Maintenance)</span>
                  </div>
                  <span className="text-[11px] font-mono bg-red-700/70 px-2.5 py-0.5 rounded">
                    Scope: {maintenance.scope === 'full' ? 'Full Website' : maintenance.scope}
                  </span>
                </div>

                <p className="text-xs text-red-50 leading-relaxed">
                  {maintenance.customMessage ||
                    'The website is currently under maintenance. Please wait until the scheduled restoration time.'}
                </p>

                <div className="pt-3 border-t border-red-500 flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <div className="text-[11px] font-semibold tracking-wider uppercase text-red-100">
                      COUNTDOWN TILL WEBSITE AVAILABLE
                    </div>
                    <div className="text-3xl font-mono font-bold tabular-nums mt-0.5">
                      {maintenance.paused
                        ? formatCountdownMs(maintenance.remainingMs)
                        : maintenance.endTimeMs
                          ? formatCountdownMs(Math.max(0, maintenance.endTimeMs - maintTickMs))
                          : 'UNTIL ADMIN ENDS'}
                    </div>
                  </div>
                  <div className="text-right text-xs font-mono">
                    <div className="text-red-100">Expected End Time:</div>
                    <div className="font-bold text-white">
                      {maintenance.expectedEndIst || 'Until Admin Ends'}
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.section>
      </main>

      <AppDownloadBar />

      <WebsiteAvailableBanner
        visible={showAvailableBanner}
        onClose={() => setShowAvailableBanner(false)}
      />
    </div>
  );
};
