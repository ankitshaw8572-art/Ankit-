/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { PublicUser } from '../shared/types.ts';
import { apiFetch, setAuthToken } from './lib/api.ts';
import { AuthPortal } from './components/AuthPortal.tsx';
import { DashboardShell } from './components/DashboardShell.tsx';
import { SuspendedView } from './components/SuspendedView.tsx';
import { UiLanguageTranslator } from './components/UiLanguageTranslator.tsx';
import { installGlobalSoundListeners, playSound } from './lib/soundEffects.ts';
import {
  initPWAInstallListener,
  registerPortalServiceWorker,
  unsubscribeFromBackgroundCallPush,
} from './lib/pwa.ts';

export default function App() {
  const [currentUser, setCurrentUser] = useState<PublicUser | null>(null);
  const [scope, setScope] = useState<'full' | 'suspended_only'>('full');
  const [restoringSession, setRestoringSession] = useState(true);
  const [darkMode, setDarkMode] = useState(false);
  const [systemPrefersDark, setSystemPrefersDark] = useState(false);

  useEffect(() => {
    initPWAInstallListener();
    registerPortalServiceWorker();
    return installGlobalSoundListeners();
  }, []);

  useEffect(() => {
    let active = true;
    apiFetch<{ user: PublicUser; scope: 'full' | 'suspended_only'; token?: string }>('/api/auth/me')
      .then((res) => {
        if (!active) return;
        if (res.token) setAuthToken(res.token);
        setCurrentUser(res.user);
        setScope(res.scope || 'full');
      })
      .catch(() => {
        // not signed in yet
      })
      .finally(() => {
        if (active) setRestoringSession(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setSystemPrefersDark(mq.matches);
    const handler = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const normalModeActive = Boolean(currentUser?.preferences?.quickNormalMode?.enabled);
  const appearanceMode = currentUser?.preferences?.appearance?.mode;
  const effectiveDarkMode = normalModeActive
    ? false
    : appearanceMode === 'dark'
      ? true
      : appearanceMode === 'light'
        ? false
        : appearanceMode === 'auto'
          ? systemPrefersDark
          : darkMode;

  useEffect(() => {
    const root = document.documentElement;
    if (effectiveDarkMode) root.classList.add('dark');
    else root.classList.remove('dark');

    const themeColor = effectiveDarkMode ? '#0f172a' : '#f8fafc';
    let meta = document.querySelector('meta[name="theme-color"]:not([media])') as HTMLMetaElement | null;
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', themeColor);
  }, [effectiveDarkMode]);

  const prefAnimations = currentUser?.preferences?.appearance?.animationsEnabled ?? true;
  const prefReduce = currentUser?.preferences?.experience?.reduceAnimation ?? false;
  const prefMode = currentUser?.preferences?.experience?.mode ?? 'standard';
  const motionSetting =
    normalModeActive || !prefAnimations || prefReduce || prefMode === 'lite' ? 'always' : 'user';

  const handleToggleDarkMode = async () => {
    playSound('theme');
    const nextDark = !effectiveDarkMode;
    setDarkMode(nextDark);
    if (currentUser?.preferences) {
      const nextPrefs = {
        ...currentUser.preferences,
        appearance: {
          ...currentUser.preferences.appearance,
          mode: nextDark ? ('dark' as const) : ('light' as const),
        },
      };
      setCurrentUser({ ...currentUser, preferences: nextPrefs });
      try {
        const res = await apiFetch<{ user: PublicUser }>('/api/profile/preferences', {
          method: 'PATCH',
          body: JSON.stringify(nextPrefs),
        });
        setCurrentUser(res.user);
      } catch {
        // keep optimistic theme state
      }
    }
  };

  const handleLogout = async () => {
    playSound('logout');
    let pushEndpoint: string | null = null;
    try {
      pushEndpoint = await unsubscribeFromBackgroundCallPush();
    } catch {
      // ignore
    }
    try {
      await apiFetch('/api/auth/logout', {
        method: 'POST',
        body: JSON.stringify(pushEndpoint ? { pushEndpoint } : {}),
      });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setCurrentUser(null);
    setScope('full');
    setDarkMode(false);
  };

  if (restoringSession) {
    return (
      <div className="min-h-dvh bg-slate-950 text-white flex flex-col items-center justify-center gap-4 px-6 select-none">
        <img
          src="/pwa-192x192.png"
          alt="Dharmendra Working Portal"
          className="w-16 h-16 rounded-2xl shadow-xl ring-1 ring-white/15"
        />
        <div className="text-center space-y-1">
          <div className="text-base font-bold tracking-tight">Dharmendra Working Portal</div>
          <div className="text-[11px] text-slate-400">Starting workspace...</div>
        </div>
        <div className="w-28 h-1 rounded-full bg-slate-800 overflow-hidden">
          <div className="w-1/2 h-full rounded-full bg-blue-500 animate-pulse" />
        </div>
      </div>
    );
  }

  const viewKey = !currentUser
    ? 'auth'
    : scope === 'suspended_only' || currentUser.status === 'suspended'
      ? 'suspended'
      : 'dashboard';

  return (
    <MotionConfig reducedMotion={motionSetting}>
      <UiLanguageTranslator language={currentUser?.language || 'English'} />
      <AnimatePresence mode="wait">
        {viewKey === 'auth' && (
          <motion.div
            key="auth"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <AuthPortal
              onAuthenticated={(user, userScope) => {
                playSound('login');
                setCurrentUser(user);
                setScope(userScope);
              }}
            />
          </motion.div>
        )}

        {viewKey === 'suspended' && currentUser && (
          <motion.div
            key="suspended"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <SuspendedView user={currentUser} onLogout={handleLogout} />
          </motion.div>
        )}

        {viewKey === 'dashboard' && currentUser && (
          <motion.div
            key="dashboard"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <DashboardShell
              currentUser={currentUser}
              darkMode={effectiveDarkMode}
              onToggleDarkMode={handleToggleDarkMode}
              onUpdateUser={setCurrentUser}
              onLogout={handleLogout}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}
