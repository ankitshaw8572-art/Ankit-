import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Apple,
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FolderArchive,
  Monitor,
  Share,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import {
  getNotificationPermission,
  requestNotificationPermission,
  showPortalNotification,
  useOnlineStatus,
  usePWAInstall,
  type PortalNotificationPermission,
} from '../lib/pwa.ts';
import { playSound } from '../lib/soundEffects.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

type DownloadModalPlatform = 'android' | 'windows' | 'apple' | null;

interface BinaryStatus {
  available: boolean;
  mode: 'local' | 'external' | 'none';
  fileName: string | null;
  downloadUrl: string | null;
  sizeBytes: number | null;
}

interface AllBinaryStatuses {
  android: BinaryStatus;
  windows: BinaryStatus;
  appleIos: BinaryStatus;
  appleMac: BinaryStatus;
}

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const AppDownloadBar: React.FC = () => {
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const isOnline = useOnlineStatus();
  const [activeModal, setActiveModal] = useState<DownloadModalPlatform>(null);
  const [notifPermission, setNotifPermission] = useState<PortalNotificationPermission>(() =>
    getNotificationPermission()
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const [binaries, setBinaries] = useState<AllBinaryStatuses | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  useEffect(() => {
    setNotifPermission(getNotificationPermission());
    fetch('/api/download/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.binaries) setBinaries(data.binaries as AllBinaryStatuses);
      })
      .catch(() => {});
  }, []);

  const flashFeedback = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => {
      setFeedback((prev) => (prev === msg ? null : prev));
    }, 6000);
  };

  const triggerDownload = async (
    endpoint: string,
    label: string,
    fallbackFileName: string,
    includeOrigin = true
  ) => {
    setDownloadingKey(fallbackFileName);
    try {
      const origin = encodeURIComponent(window.location.origin);
      const url = includeOrigin ? `${endpoint}?origin=${origin}` : endpoint;
      const res = await fetch(url);
      if (!res.ok) {
        let errText = `Download failed (${res.status})`;
        try {
          const data = await res.json();
          if (data?.error) errText = data.error;
        } catch {
          // keep default message
        }
        playSound('error');
        flashFeedback(errText);
        return;
      }

      const disposition = res.headers.get('content-disposition') || '';
      const match = disposition.match(/filename="?([^";]+)"?/i);
      const fileName = match?.[1] || fallbackFileName;
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = fileName;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      setTimeout(() => {
        link.remove();
        URL.revokeObjectURL(blobUrl);
      }, 2000);

      playSound('download');
      flashFeedback(label);
    } catch (err) {
      playSound('error');
      flashFeedback(
        err instanceof Error
          ? `Download error: ${err.message}. Try opening the portal URL directly in Chrome/Edge.`
          : 'Download failed. Try opening the portal URL directly in Chrome/Edge.'
      );
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      playSound('copy');
      flashFeedback(`Portal URL copied: ${window.location.origin}`);
    } catch {
      flashFeedback(window.location.origin);
    }
  };

  const handlePlatformClick = (target: 'android' | 'windows' | 'apple') => {
    setActiveModal(target);
    if (target === 'android' && binaries?.android.available && binaries.android.downloadUrl) {
      void triggerDownload(
        binaries.android.downloadUrl,
        `Download started: ${binaries.android.fileName || 'DharmendraPortal.apk'}`,
        binaries.android.fileName || 'DharmendraPortal.apk',
        false
      );
      return;
    }
    if (target === 'windows' && binaries?.windows.available && binaries.windows.downloadUrl) {
      void triggerDownload(
        binaries.windows.downloadUrl,
        `Download started: ${binaries.windows.fileName || 'DharmendraPortal-Setup.exe'}`,
        binaries.windows.fileName || 'DharmendraPortal-Setup.exe',
        false
      );
      return;
    }
    if (target === 'apple' && binaries?.appleIos.available && binaries.appleIos.downloadUrl) {
      void triggerDownload(
        binaries.appleIos.downloadUrl,
        `Download started: ${binaries.appleIos.fileName || 'DharmendraPortal.ipa'}`,
        binaries.appleIos.fileName || 'DharmendraPortal.ipa',
        false
      );
    }
  };

  const handleToggleNotifications = async () => {
    const current = getNotificationPermission();
    if (current === 'unsupported') {
      flashFeedback('This browser does not support desktop/mobile OS notifications.');
      return;
    }
    if (current === 'granted') {
      const sent = await showPortalNotification({
        title: 'Dharmendra Working Portal',
        body: 'Notifications are active. You will receive work updates, notices, and security alerts here.',
        tag: 'dwp-test-alert',
      });
      playSound(sent ? 'notification' : 'warning');
      flashFeedback(sent ? 'Test notification sent!' : 'Enable site notifications in browser settings.');
      return;
    }
    if (current === 'denied') {
      playSound('warning');
      flashFeedback('Notifications are blocked. Allow them in your browser site settings (lock icon).');
      return;
    }
    const next = await requestNotificationPermission();
    setNotifPermission(next);
    if (next === 'granted') {
      playSound('success');
      await showPortalNotification({
        title: 'Dharmendra Working Portal',
        body: 'Alerts enabled! You will now receive real-time portal notifications.',
        tag: 'dwp-enabled',
      });
      flashFeedback('Notifications enabled and test alert sent.');
    } else {
      playSound('warning');
      flashFeedback('Notification permission was not granted.');
    }
  };

  return (
    <>
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 mt-auto">
        <div className="max-w-6xl mx-auto px-6 py-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-[200px]">
              <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Download className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Full App Downloads — Android (.apk) · Windows (.exe) · Apple (.ipa)</span>
                {isInstalled && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="w-3 h-3" />
                    Installed
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Same portal on every platform with notifications. Click any platform for direct binary or ready-to-build installer kit.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <PWAInstallButton />
              <button
                type="button"
                onClick={() => handlePlatformClick('android')}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-emerald-500 hover:bg-emerald-50/60 dark:hover:bg-emerald-950/30 text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Smartphone className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="whitespace-nowrap">Android (.apk) ↓</span>
              </button>

              <button
                type="button"
                onClick={() => handlePlatformClick('windows')}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-blue-500 hover:bg-blue-50/60 dark:hover:bg-blue-950/30 text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Monitor className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="whitespace-nowrap">Windows (.exe) ↓</span>
              </button>

              <button
                type="button"
                onClick={() => handlePlatformClick('apple')}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Apple className="w-4 h-4 text-slate-900 dark:text-white shrink-0" />
                <span className="whitespace-nowrap">Apple (.ipa / iOS) ↓</span>
              </button>

              <button
                type="button"
                onClick={handleToggleNotifications}
                className={`px-3 py-2 rounded-lg border text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer ${
                  notifPermission === 'granted'
                    ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/70'
                    : notifPermission === 'denied'
                      ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {notifPermission === 'granted' ? (
                  <BellRing className="w-4 h-4 shrink-0" />
                ) : notifPermission === 'denied' ? (
                  <BellOff className="w-4 h-4 shrink-0" />
                ) : (
                  <Bell className="w-4 h-4 shrink-0" />
                )}
                <span className="whitespace-nowrap">
                  {notifPermission === 'granted'
                    ? 'Alerts On (Test)'
                    : notifPermission === 'denied'
                      ? 'Alerts Blocked'
                      : 'Enable Alerts'}
                </span>
              </button>
            </div>
          </div>

          {feedback && (
            <div className="text-[11px] font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-lg px-3 py-1.5">
              {feedback}
            </div>
          )}
        </div>
      </footer>

      {!isOnline && (
        <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-medium text-white shadow-lg">
          <WifiOff className="w-3.5 h-3.5" />
          Offline Mode — Cached portal shell active.
        </div>
      )}

      <AnimatePresence>
        {activeModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setActiveModal(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 text-slate-900 dark:text-slate-100"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  {activeModal === 'android' && (
                    <Smartphone className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  )}
                  {activeModal === 'windows' && (
                    <Monitor className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  )}
                  {activeModal === 'apple' && <Apple className="w-5 h-5" />}
                  <div>
                    <h3 className="text-base font-bold leading-tight">
                      {activeModal === 'android' && 'Full Android APK Package (.apk)'}
                      {activeModal === 'windows' && 'Full Windows Installer (.exe)'}
                      {activeModal === 'apple' && 'Full Apple Package (.ipa / .dmg / iOS)'}
                    </h3>
                    <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                      Download started automatically — follow the steps below
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {activeModal === 'android' && (
                <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {!binaries?.android.available && (
                    <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-200 text-[11px]">
                      <strong>Why isn&apos;t the .apk compiled here?</strong> This Linux web server does not have Java 17 or Android SDK installed, so it cannot compile a real signed <code>.apk</code> directly (and we will never give you a fake/broken APK).
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={downloadingKey === 'Dharmendra-Portal-Android-APK-Kit.zip'}
                    onClick={() =>
                      void triggerDownload(
                        '/api/download/kit/android',
                        'Downloaded Dharmendra-Portal-Android-APK-Kit.zip (Capacitor + GitHub Actions auto-build).',
                        'Dharmendra-Portal-Android-APK-Kit.zip'
                      )
                    }
                    className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <FolderArchive className="w-4 h-4" />
                    {downloadingKey === 'Dharmendra-Portal-Android-APK-Kit.zip'
                      ? 'Preparing Android ZIP...'
                      : 'Download Full Android APK Build Kit (.zip)'}
                  </button>

                  <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 space-y-1 text-[11px] text-emerald-900 dark:text-emerald-200">
                    <div className="font-semibold">
                      ZIP File Download होने पर क्या करें (For Admin &amp; Agent):
                    </div>
                    <p>
                      <strong>Login → Go to &ldquo;App Installer (APK)&rdquo; section</strong> → वहाँ डाउनलोड की गई <code>.zip</code> फ़ाइल अपलोड करें → <strong>Start Build on GitHub</strong> दबाएँ। GitHub Actions अपने आप रियल <code>.apk</code> बना कर डाउनलोड के लिए तैयार कर देगा!
                    </p>
                  </div>

                  <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5 text-[11px]">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      How to provide your compiled Android .apk:
                    </div>
                    <ol className="list-decimal list-inside space-y-1">
                      <li>Build your signed <code>.apk</code> using GitHub Actions or Android Studio.</li>
                      <li>Upload it inside <strong>Admin → App Installer (APK) → Publish Compiled Binary</strong> (saves to <code>public/downloads/DharmendraPortal.apk</code>).</li>
                      <li>Once uploaded, clicking Android (.apk) on this login page downloads your real APK file directly.</li>
                    </ol>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void triggerDownload(
                          '/api/download/kit/android',
                          'Downloaded Dharmendra-Portal-Android-APK-Kit.zip',
                          'Dharmendra-Portal-Android-APK-Kit.zip'
                        )
                      }
                      className="flex-1 py-2 px-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <FolderArchive className="w-3.5 h-3.5" />
                      Download Android Project Kit (.zip)
                    </button>
                    {isInstallable && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await install();
                          if (res === 'accepted') setActiveModal(null);
                        }}
                        className="py-2 px-3 rounded-lg border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Quick Install
                      </button>
                    )}
                  </div>
                </div>
              )}

              {activeModal === 'windows' && (
                <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {!binaries?.windows.available && (
                    <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-200 text-[11px]">
                      <strong>Why isn&apos;t the .exe compiled here?</strong> This Linux container does not have a Windows NSIS / Electron builder toolchain. We never serve fake <code>.exe</code> files.
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={downloadingKey === 'Dharmendra-Portal-Windows-EXE-Kit.zip'}
                    onClick={() =>
                      void triggerDownload(
                        '/api/download/kit/windows',
                        'Downloaded Dharmendra-Portal-Windows-EXE-Kit.zip (Electron + NSIS + GitHub Actions).',
                        'Dharmendra-Portal-Windows-EXE-Kit.zip'
                      )
                    }
                    className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <FolderArchive className="w-4 h-4" />
                    {downloadingKey === 'Dharmendra-Portal-Windows-EXE-Kit.zip'
                      ? 'Preparing Windows ZIP...'
                      : 'Download Full Windows EXE Build Kit (.zip)'}
                  </button>

                  <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5 text-[11px]">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      Build real DharmendraPortal-Setup.exe:
                    </div>
                    <ol className="list-decimal list-inside space-y-1">
                      <li><strong>GitHub Auto-Build:</strong> Upload the ZIP to GitHub → <strong>Actions → Build Windows EXE Installer</strong> → download <code>DharmendraPortal-Setup.exe</code>.</li>
                      <li><strong>On Windows PC:</strong> Unzip → run <code>npm install &amp;&amp; npm run build:win</code>.</li>
                      <li><strong>Direct Button Here:</strong> Save at <code>public/downloads/DharmendraPortal-Setup.exe</code> (or set <code>WINDOWS_EXE_URL</code>) for 1-click download here!</li>
                    </ol>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={downloadingKey === 'Dharmendra-Portal-Windows.cmd'}
                      onClick={() =>
                        void triggerDownload(
                          '/api/download/windows-launcher',
                          'Downloaded Dharmendra-Portal-Windows.cmd desktop launcher.',
                          'Dharmendra-Portal-Windows.cmd'
                        )
                      }
                      className="flex-1 py-2 px-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Monitor className="w-3.5 h-3.5" />
                      {downloadingKey === 'Dharmendra-Portal-Windows.cmd'
                        ? 'Downloading...'
                        : 'Download Instant Launcher (.cmd)'}
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyUrl}
                      className="py-2 px-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Copy URL
                    </button>
                  </div>
                </div>
              )}

              {activeModal === 'apple' && (
                <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {(binaries?.appleIos.available || binaries?.appleMac.available) && (
                    <div className="flex flex-wrap gap-2">
                      {binaries.appleIos.available && binaries.appleIos.downloadUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            void triggerDownload(
                              binaries.appleIos.downloadUrl!,
                              `Downloading ${binaries.appleIos.fileName}...`,
                              binaries.appleIos.fileName || 'DharmendraPortal.ipa',
                              false
                            )
                          }
                          className="flex-1 py-2.5 px-4 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-semibold flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                          Download iOS (.ipa) {formatBytes(binaries.appleIos.sizeBytes)}
                        </button>
                      )}
                      {binaries.appleMac.available && binaries.appleMac.downloadUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            void triggerDownload(
                              binaries.appleMac.downloadUrl!,
                              `Downloading ${binaries.appleMac.fileName}...`,
                              binaries.appleMac.fileName || 'DharmendraPortal.dmg',
                              false
                            )
                          }
                          className="flex-1 py-2.5 px-4 rounded-lg bg-blue-600 text-white font-semibold flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                          Download Mac (.dmg) {formatBytes(binaries.appleMac.sizeBytes)}
                        </button>
                      )}
                    </div>
                  )}

                  {!binaries?.appleIos.available && !binaries?.appleMac.available && (
                    <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-200 text-[11px]">
                      <strong>Note:</strong> Building a real Apple <code>.ipa</code> requires macOS + Xcode. Download the ready-to-build Apple ZIP kit below (runs on GitHub&apos;s free macOS runner) or use the instant Apple <code>.mobileconfig</code> profile.
                    </div>
                  )}

                  <div className="grid sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={downloadingKey === 'Dharmendra-Portal-Apple-IPA-Kit.zip'}
                      onClick={() =>
                        void triggerDownload(
                          '/api/download/kit/apple',
                          'Downloaded Dharmendra-Portal-Apple-IPA-Kit.zip (Capacitor iOS + GitHub macOS workflow).',
                          'Dharmendra-Portal-Apple-IPA-Kit.zip'
                        )
                      }
                      className="py-2.5 px-3 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-60 text-white font-semibold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <FolderArchive className="w-4 h-4 shrink-0" />
                      {downloadingKey === 'Dharmendra-Portal-Apple-IPA-Kit.zip'
                        ? 'Preparing ZIP...'
                        : 'Full Apple IPA Kit (.zip)'}
                    </button>
                    <button
                      type="button"
                      disabled={downloadingKey === 'DW-Portal.mobileconfig'}
                      onClick={() =>
                        void triggerDownload(
                          '/api/download/apple-profile',
                          'Downloaded DW-Portal.mobileconfig profile for iPhone, iPad & Mac.',
                          'DW-Portal.mobileconfig'
                        )
                      }
                      className="py-2.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 font-semibold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Apple className="w-4 h-4 shrink-0" />
                      {downloadingKey === 'DW-Portal.mobileconfig'
                        ? 'Downloading...'
                        : 'Apple Profile (.mobileconfig)'}
                    </button>
                  </div>

                  <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5 text-[11px]">
                    <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Share className="w-3.5 h-3.5 text-blue-600" />
                      <span>Direct Binary Setup &amp; Safari Steps:</span>
                    </div>
                    <ol className="list-decimal list-inside space-y-1">
                      <li>For direct <code>.ipa</code> / <code>.dmg</code> download, place files at <code>public/downloads/DharmendraPortal.ipa</code> or set <code>APPLE_IPA_URL</code> / <code>APPLE_DMG_URL</code>.</li>
                      <li>On iPhone / iPad, install the <code>.mobileconfig</code> profile in <strong>Settings → Profile Downloaded</strong> (or Safari <strong>Share → Add to Home Screen</strong>) for full-screen mode &amp; notifications (iOS 16.4+).</li>
                    </ol>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={handleToggleNotifications}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1.5 cursor-pointer"
                >
                  <Bell className="w-3.5 h-3.5" />
                  {notifPermission === 'granted' ? 'Send Test Notification' : 'Enable Notifications'}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="px-4 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
