import React, { useState } from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, Fingerprint, KeyRound, Lock, ScanFace, ShieldCheck } from 'lucide-react';
import type { PublicUser, UserPreferences } from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';

interface AppLockOverlayProps {
  user: PublicUser;
  appLock: UserPreferences['appLock'];
  onUnlocked: () => void;
  onLogout: () => void;
}

export const AppLockOverlay: React.FC<AppLockOverlayProps> = ({
  user,
  appLock,
  onUnlocked,
  onLogout,
}) => {
  const [pin, setPin] = useState('');
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const verifyPin = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!pin.trim()) return;
    setError('');
    setBusy(true);
    try {
      await apiFetch<{ verified: boolean }>('/api/profile/applock/verify-pin', {
        method: 'POST',
        body: JSON.stringify({ pin: pin.trim(), failedAttempts }),
      });
      setPin('');
      setFailedAttempts(0);
      onUnlocked();
    } catch (err) {
      const nextFails = failedAttempts + 1;
      setFailedAttempts(nextFails);
      setError(
        nextFails >= 3
          ? 'Multiple wrong App PIN attempts detected. Security alert logged for Admin.'
          : err instanceof Error
            ? err.message
            : 'Incorrect App PIN.'
      );
    } finally {
      setBusy(false);
    }
  };

  const triggerBiometricUnlock = async (method: 'Fingerprint' | 'Face Unlock') => {
    setError('');
    if (
      typeof window === 'undefined' ||
      !window.PublicKeyCredential ||
      !navigator.credentials?.get
    ) {
      setError(`${method} hardware prompt unavailable in this browser. Enter your App PIN below.`);
      return;
    }

    try {
      const challenge = new Uint8Array(32);
      crypto.getRandomValues(challenge);
      if (appLock.biometricCredentialId) {
        await navigator.credentials.get({
          publicKey: {
            challenge,
            timeout: 30000,
            userVerification: 'required',
            allowCredentials: [
              {
                type: 'public-key',
                id: Uint8Array.from(atob(appLock.biometricCredentialId), (c) => c.charCodeAt(0)),
              },
            ],
          },
        });
        onUnlocked();
      } else {
        // Attempt platform authenticator check or fall back cleanly
        const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
        if (!available) {
          setError(`${method} is not enrolled on this device. Use App PIN fallback.`);
          return;
        }
        setError(`Enroll ${method} in Settings -> App Lock first, or unlock with App PIN.`);
      }
    } catch {
      setError(`${method} verification cancelled or unavailable. Use App PIN fallback.`);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] bg-slate-900/90 backdrop-blur-sm flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-6 space-y-5 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 dark:bg-blue-600 text-white flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs font-mono text-slate-500">Screen Lock Active</div>
              <h2 className="text-base font-bold">{user.name}</h2>
            </div>
          </div>
          <span className="text-xs font-mono text-slate-500">{user.id}</span>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <button
            type="button"
            disabled={!appLock.fingerprintEnabled}
            onClick={() => triggerBiometricUnlock('Fingerprint')}
            className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 flex flex-col items-center gap-1.5 disabled:opacity-40"
          >
            <Fingerprint className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <span className="font-semibold">Fingerprint</span>
          </button>
          <button
            type="button"
            disabled={!appLock.faceUnlockEnabled}
            onClick={() => triggerBiometricUnlock('Face Unlock')}
            className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 flex flex-col items-center gap-1.5 disabled:opacity-40"
          >
            <ScanFace className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <span className="font-semibold">Face Unlock</span>
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {appLock.pinConfigured ? (
          <form onSubmit={verifyPin} className="space-y-3">
            <label className="block text-xs font-medium text-slate-500">
              Enter Separate App PIN (4–6 digits)
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                required
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                placeholder="Enter App PIN"
                className="w-full pl-9 pr-3 py-2 text-sm font-mono tracking-widest rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg flex items-center justify-center gap-1.5"
            >
              <ShieldCheck className="w-4 h-4" />
              {busy ? 'Unlocking...' : 'Unlock with App PIN'}
            </button>
          </form>
        ) : (
          <div className="space-y-3 text-xs text-slate-600 dark:text-slate-400">
            <p>App PIN is not yet set. Unlock using your active session or configure PIN in Settings.</p>
            <button
              type="button"
              onClick={onUnlocked}
              className="w-full py-2.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
            >
              Continue Session
            </button>
          </div>
        )}

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
          <span>Auto Lock: {appLock.autoLockTimer}</span>
          <button
            type="button"
            onClick={onLogout}
            className="text-red-600 hover:underline font-medium"
          >
            Sign Out Account
          </button>
        </div>
      </motion.div>
    </div>
  );
};
