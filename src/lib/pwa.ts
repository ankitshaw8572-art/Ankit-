import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { apiFetch } from './api.ts';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let swRegistered = false;

export function registerPortalServiceWorker(): void {
  if (swRegistered || typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  swRegistered = true;
  try {
    registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        if (registration) {
          // Check periodically for updates without forcing abrupt reloads
          setInterval(() => {
            registration.update().catch(() => {});
          }, 60 * 60 * 1000);
        }
      },
    });
  } catch {
    // Graceful fallback when running in restricted preview contexts
  }
}

let globalDeferredPrompt: BeforeInstallPromptEvent | null = null;
let globalIsInstalled = false;
let installListenerInitialized = false;
const installListeners = new Set<() => void>();

function detectIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function notifyInstallListeners() {
  installListeners.forEach((fn) => fn());
}

export function initPWAInstallListener(): void {
  if (installListenerInitialized || typeof window === 'undefined') return;
  installListenerInitialized = true;
  globalIsInstalled = detectIsStandalone();

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    globalDeferredPrompt = e as BeforeInstallPromptEvent;
    notifyInstallListeners();
  });

  window.addEventListener('appinstalled', () => {
    globalIsInstalled = true;
    globalDeferredPrompt = null;
    notifyInstallListeners();
  });

  const mql = window.matchMedia('(display-mode: standalone)');
  const onModeChange = () => {
    globalIsInstalled = detectIsStandalone();
    notifyInstallListeners();
  };
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', onModeChange);
  }
}

// Start capturing beforeinstallprompt immediately on module import
if (typeof window !== 'undefined') {
  initPWAInstallListener();
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => globalDeferredPrompt
  );
  const [isInstalled, setIsInstalled] = useState(() =>
    typeof window !== 'undefined' ? globalIsInstalled || detectIsStandalone() : false
  );
  const [platform, setPlatform] = useState<'android' | 'windows' | 'ios' | 'mac' | 'other'>('other');

  useEffect(() => {
    initPWAInstallListener();
    const sync = () => {
      setDeferredPrompt(globalDeferredPrompt);
      setIsInstalled(globalIsInstalled || detectIsStandalone());
    };
    sync();
    installListeners.add(sync);

    const ua = window.navigator.userAgent.toLowerCase();
    if (/iphone|ipad|ipod/.test(ua)) {
      setPlatform('ios');
    } else if (/android/.test(ua)) {
      setPlatform('android');
    } else if (/win/.test(ua)) {
      setPlatform('windows');
    } else if (/mac/.test(ua)) {
      setPlatform('mac');
    } else {
      setPlatform('other');
    }

    return () => {
      installListeners.delete(sync);
    };
  }, []);

  const install = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const promptEvent = globalDeferredPrompt || deferredPrompt;
    if (!promptEvent) return 'unavailable';
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === 'accepted') {
      globalIsInstalled = true;
      globalDeferredPrompt = null;
      notifyInstallListeners();
    } else {
      // Prompt can only be used once per browser emission
      globalDeferredPrompt = null;
      notifyInstallListeners();
    }
    return outcome;
  };

  return {
    isInstallable: Boolean(deferredPrompt || globalDeferredPrompt),
    isInstalled,
    platform,
    isIOS: platform === 'ios',
    isAndroid: platform === 'android',
    isWindows: platform === 'windows',
    isMac: platform === 'mac',
    install,
  };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

export type PortalNotificationPermission = NotificationPermission | 'unsupported';

export function getNotificationPermission(): PortalNotificationPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<PortalNotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function showPortalNotification(options: {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  requireInteraction?: boolean;
  renotify?: boolean;
  vibrate?: number[];
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }
  const notifOptions: NotificationOptions & { renotify?: boolean; vibrate?: number[] } = {
    body: options.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: options.tag || 'dwp-notification',
    requireInteraction: options.requireInteraction ?? false,
    renotify: options.renotify ?? false,
    ...(options.vibrate ? { vibrate: options.vibrate } : {}),
    data: { url: options.url || '/' },
  };
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.showNotification(options.title, notifOptions);
        return true;
      }
    }
  } catch {
    // Fall back to window Notification API below
  }
  try {
    const n = new Notification(options.title, notifOptions);
    n.onclick = () => {
      window.focus();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Installed Device';
  const ua = navigator.userAgent;
  if (/iphone/i.test(ua)) return 'iPhone App';
  if (/ipad/i.test(ua)) return 'iPad App';
  if (/android/i.test(ua)) return 'Android App';
  if (/windows/i.test(ua)) return 'Windows Desktop';
  if (/macintosh|mac os/i.test(ua)) return 'Mac Desktop';
  return 'Web / PWA Device';
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export async function getActivePushEndpoint(): Promise<string | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    return sub?.endpoint || null;
  } catch {
    return null;
  }
}

export async function subscribeToBackgroundCallPush(options?: {
  requestPermission?: boolean;
}): Promise<{ ok: boolean; reason?: string; count?: number }> {
  if (!isPushSupported()) {
    return { ok: false, reason: 'Background push notifications are not supported on this browser.' };
  }

  let perm: NotificationPermission = Notification.permission;
  if (perm !== 'granted') {
    if (!options?.requestPermission) {
      return { ok: false, reason: 'Notification permission not granted yet.' };
    }
    perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      return { ok: false, reason: 'Please allow notifications in browser/app settings to receive closed-app calls.' };
    }
  }

  try {
    registerPortalServiceWorker();
    const registration = await navigator.serviceWorker.ready;
    const vapid = await apiFetch<{ publicKey: string; enabled: boolean }>('/api/push/vapid-public-key');
    if (!vapid?.publicKey) {
      return { ok: false, reason: 'Server push key is unavailable.' };
    }

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapid.publicKey),
      });
    }

    const subJson = subscription.toJSON();
    const res = await apiFetch<{ ok: boolean; count: number }>('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({
        subscription: {
          endpoint: subJson.endpoint,
          keys: subJson.keys,
        },
        deviceLabel: detectDeviceLabel(),
      }),
    });
    return { ok: Boolean(res.ok), count: res.count };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'Failed to register background call push.',
    };
  }
}

export async function unsubscribeFromBackgroundCallPush(): Promise<string | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return null;
    const endpoint = sub.endpoint;
    await sub.unsubscribe().catch(() => {});
    await apiFetch('/api/push/unsubscribe', {
      method: 'POST',
      body: JSON.stringify({ endpoint }),
    }).catch(() => {});
    return endpoint;
  } catch {
    return null;
  }
}

export async function getBackgroundCallPushStatus(): Promise<{
  supported: boolean;
  permission: PortalNotificationPermission;
  localSubscribed: boolean;
  serverCount: number;
  devices: Array<{ id: string; deviceLabel: string; updatedAt: string }>;
}> {
  const supported = isPushSupported();
  const permission = getNotificationPermission();
  let localSubscribed = false;
  if (supported) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      localSubscribed = Boolean(sub);
    } catch {
      localSubscribed = false;
    }
  }
  try {
    const srv = await apiFetch<{
      enabled: boolean;
      count: number;
      devices: Array<{ id: string; deviceLabel: string; updatedAt: string }>;
    }>('/api/push/status');
    return {
      supported,
      permission,
      localSubscribed,
      serverCount: srv.count || 0,
      devices: srv.devices || [],
    };
  } catch {
    return {
      supported,
      permission,
      localSubscribed,
      serverCount: 0,
      devices: [],
    };
  }
}

export async function sendTestBackgroundCallRing(): Promise<{ ok: boolean; sent?: number; failed?: number }> {
  return apiFetch<{ ok: boolean; sent?: number; failed?: number }>('/api/push/test-call-ring', {
    method: 'POST',
  });
}
