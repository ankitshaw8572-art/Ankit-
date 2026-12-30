export type SoundEffectType =
  | 'click'
  | 'nav'
  | 'toggleOn'
  | 'toggleOff'
  | 'open'
  | 'close'
  | 'typing'
  | 'success'
  | 'error'
  | 'warning'
  | 'notification'
  | 'security'
  | 'send'
  | 'delete'
  | 'copy'
  | 'camera'
  | 'upload'
  | 'download'
  | 'login'
  | 'logout'
  | 'lock'
  | 'unlock'
  | 'callConnect'
  | 'callEnd'
  | 'alarm'
  | 'speedDone'
  | 'theme';

export interface SoundPreferences {
  enabled: boolean;
  volume: number; // 0..1
  uiClicks: boolean;
  notifications: boolean;
  callsAndAlarms: boolean;
  typingSound: boolean;
}

const STORAGE_KEY = 'dharma_sound_prefs_v1';

const DEFAULT_PREFS: SoundPreferences = {
  enabled: true,
  volume: 0.7,
  uiClicks: true,
  notifications: true,
  callsAndAlarms: true,
  typingSound: false,
};

let currentPrefs: SoundPreferences = loadPrefs();
const listeners = new Set<(prefs: SoundPreferences) => void>();

function loadPrefs(): SoundPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<SoundPreferences>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_PREFS.enabled,
      volume:
        typeof parsed.volume === 'number'
          ? Math.min(1, Math.max(0, parsed.volume))
          : DEFAULT_PREFS.volume,
      uiClicks: typeof parsed.uiClicks === 'boolean' ? parsed.uiClicks : DEFAULT_PREFS.uiClicks,
      notifications:
        typeof parsed.notifications === 'boolean'
          ? parsed.notifications
          : DEFAULT_PREFS.notifications,
      callsAndAlarms:
        typeof parsed.callsAndAlarms === 'boolean'
          ? parsed.callsAndAlarms
          : DEFAULT_PREFS.callsAndAlarms,
      typingSound:
        typeof parsed.typingSound === 'boolean' ? parsed.typingSound : DEFAULT_PREFS.typingSound,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function getSoundPrefs(): SoundPreferences {
  return { ...currentPrefs };
}

export function updateSoundPrefs(patch: Partial<SoundPreferences>): SoundPreferences {
  currentPrefs = {
    ...currentPrefs,
    ...patch,
    volume:
      patch.volume !== undefined
        ? Math.min(1, Math.max(0, patch.volume))
        : currentPrefs.volume,
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(currentPrefs));
  } catch {
    // ignore storage quota errors
  }
  listeners.forEach((cb) => cb({ ...currentPrefs }));
  return { ...currentPrefs };
}

export function subscribeSoundPrefs(cb: (prefs: SoundPreferences) => void): () => void {
  listeners.add(cb);
  cb({ ...currentPrefs });
  return () => {
    listeners.delete(cb);
  };
}

let sharedCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!sharedCtx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      sharedCtx = new AudioCtx();
    }
    if (sharedCtx.state === 'suspended') {
      sharedCtx.resume().catch(() => undefined);
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const len = Math.floor(ctx.sampleRate * 0.2);
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buffer;
  return buffer;
}

function tone(
  ctx: AudioContext,
  masterGain: number,
  opts: {
    freq: number;
    endFreq?: number;
    type?: OscillatorType;
    start?: number;
    duration?: number;
    gain?: number;
  }
) {
  const start = ctx.currentTime + (opts.start ?? 0);
  const duration = opts.duration ?? 0.08;
  const peak = Math.max(0.0001, (opts.gain ?? 0.12) * masterGain);

  const osc = ctx.createOscillator();
  const gainNode = ctx.createGain();
  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(opts.freq, start);
  if (opts.endFreq && opts.endFreq !== opts.freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), start + duration);
  }
  gainNode.gain.setValueAtTime(0.0001, start);
  gainNode.gain.linearRampToValueAtTime(peak, start + Math.min(0.012, duration * 0.25));
  gainNode.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(gainNode);
  gainNode.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

function noiseBurst(
  ctx: AudioContext,
  masterGain: number,
  opts: {
    start?: number;
    duration?: number;
    gain?: number;
    filterFreq?: number;
    filterType?: BiquadFilterType;
  }
) {
  const start = ctx.currentTime + (opts.start ?? 0);
  const duration = opts.duration ?? 0.04;
  const peak = Math.max(0.0001, (opts.gain ?? 0.15) * masterGain);

  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = opts.filterType ?? 'bandpass';
  filter.frequency.setValueAtTime(opts.filterFreq ?? 1800, start);
  filter.Q.setValueAtTime(1.2, start);

  const gainNode = ctx.createGain();
  gainNode.gain.setValueAtTime(peak, start);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  src.connect(filter);
  filter.connect(gainNode);
  gainNode.connect(ctx.destination);
  src.start(start);
  src.stop(start + duration + 0.01);
}

const UI_TYPES = new Set<SoundEffectType>([
  'click',
  'nav',
  'toggleOn',
  'toggleOff',
  'open',
  'close',
  'copy',
  'theme',
]);

const NOTIF_TYPES = new Set<SoundEffectType>([
  'notification',
  'security',
  'success',
  'error',
  'warning',
  'send',
  'delete',
  'camera',
  'upload',
  'download',
  'speedDone',
]);

const CALL_ALARM_TYPES = new Set<SoundEffectType>(['callConnect', 'callEnd', 'alarm']);

let lastPlayedAt: Partial<Record<SoundEffectType, number>> = {};

export function playSound(type: SoundEffectType, force = false): void {
  if (!force) {
    if (!currentPrefs.enabled || currentPrefs.volume <= 0.01) return;
    if (UI_TYPES.has(type) && !currentPrefs.uiClicks) return;
    if (NOTIF_TYPES.has(type) && !currentPrefs.notifications) return;
    if (CALL_ALARM_TYPES.has(type) && !currentPrefs.callsAndAlarms) return;
    if (type === 'typing' && !currentPrefs.typingSound) return;
  }

  // Throttle identical sound bursts slightly to keep audio crisp
  const now = performance.now();
  const prev = lastPlayedAt[type] ?? 0;
  const minGap = type === 'typing' ? 28 : type === 'click' ? 45 : 70;
  if (!force && now - prev < minGap) return;
  lastPlayedAt[type] = now;

  const ctx = getAudioContext();
  if (!ctx) return;
  const v = Math.max(0.15, currentPrefs.volume);

  try {
    switch (type) {
      case 'click':
        tone(ctx, v, { freq: 620, endFreq: 340, type: 'triangle', duration: 0.045, gain: 0.09 });
        break;
      case 'nav':
        tone(ctx, v, { freq: 420, endFreq: 560, type: 'sine', duration: 0.06, gain: 0.08 });
        break;
      case 'toggleOn':
        tone(ctx, v, { freq: 440, endFreq: 680, type: 'sine', duration: 0.075, gain: 0.1 });
        break;
      case 'toggleOff':
        tone(ctx, v, { freq: 580, endFreq: 360, type: 'sine', duration: 0.075, gain: 0.09 });
        break;
      case 'open':
        tone(ctx, v, { freq: 360, endFreq: 540, type: 'sine', duration: 0.11, gain: 0.09 });
        break;
      case 'close':
        tone(ctx, v, { freq: 480, endFreq: 300, type: 'sine', duration: 0.095, gain: 0.085 });
        break;
      case 'typing':
        noiseBurst(ctx, v, { duration: 0.018, gain: 0.05, filterFreq: 2600 });
        tone(ctx, v, { freq: 320, endFreq: 180, type: 'triangle', duration: 0.02, gain: 0.03 });
        break;
      case 'success':
        tone(ctx, v, { freq: 523.25, type: 'sine', start: 0, duration: 0.14, gain: 0.13 });
        tone(ctx, v, { freq: 659.25, type: 'sine', start: 0.08, duration: 0.16, gain: 0.13 });
        tone(ctx, v, { freq: 783.99, type: 'sine', start: 0.16, duration: 0.24, gain: 0.14 });
        break;
      case 'error':
        tone(ctx, v, { freq: 240, endFreq: 180, type: 'sawtooth', start: 0, duration: 0.13, gain: 0.1 });
        tone(ctx, v, { freq: 195, endFreq: 145, type: 'sawtooth', start: 0.15, duration: 0.18, gain: 0.11 });
        break;
      case 'warning':
        tone(ctx, v, { freq: 440, type: 'triangle', start: 0, duration: 0.12, gain: 0.12 });
        tone(ctx, v, { freq: 370, type: 'triangle', start: 0.13, duration: 0.16, gain: 0.12 });
        break;
      case 'notification':
        tone(ctx, v, { freq: 587.33, type: 'sine', start: 0, duration: 0.18, gain: 0.14 });
        tone(ctx, v, { freq: 880, type: 'sine', start: 0.09, duration: 0.28, gain: 0.13 });
        break;
      case 'security':
        tone(ctx, v, { freq: 740, type: 'square', start: 0, duration: 0.09, gain: 0.09 });
        tone(ctx, v, { freq: 554.37, type: 'square', start: 0.11, duration: 0.09, gain: 0.09 });
        tone(ctx, v, { freq: 740, type: 'square', start: 0.22, duration: 0.13, gain: 0.1 });
        break;
      case 'send':
        tone(ctx, v, { freq: 392, endFreq: 784, type: 'sine', start: 0, duration: 0.14, gain: 0.11 });
        tone(ctx, v, { freq: 1046.5, type: 'sine', start: 0.1, duration: 0.18, gain: 0.09 });
        break;
      case 'delete':
        tone(ctx, v, { freq: 300, endFreq: 120, type: 'triangle', start: 0, duration: 0.14, gain: 0.13 });
        noiseBurst(ctx, v, { start: 0.02, duration: 0.06, gain: 0.07, filterFreq: 900 });
        break;
      case 'copy':
        tone(ctx, v, { freq: 700, type: 'sine', start: 0, duration: 0.04, gain: 0.08 });
        tone(ctx, v, { freq: 920, type: 'sine', start: 0.05, duration: 0.06, gain: 0.09 });
        break;
      case 'camera':
        noiseBurst(ctx, v, { start: 0, duration: 0.03, gain: 0.22, filterFreq: 3200, filterType: 'highpass' });
        tone(ctx, v, { freq: 1200, endFreq: 280, type: 'triangle', start: 0.015, duration: 0.045, gain: 0.08 });
        noiseBurst(ctx, v, { start: 0.055, duration: 0.025, gain: 0.14, filterFreq: 2200, filterType: 'highpass' });
        break;
      case 'upload':
        tone(ctx, v, { freq: 340, endFreq: 680, type: 'sine', start: 0, duration: 0.12, gain: 0.1 });
        tone(ctx, v, { freq: 880, type: 'sine', start: 0.09, duration: 0.09, gain: 0.08 });
        break;
      case 'download':
        tone(ctx, v, { freq: 720, endFreq: 380, type: 'sine', start: 0, duration: 0.12, gain: 0.1 });
        tone(ctx, v, { freq: 523.25, type: 'sine', start: 0.1, duration: 0.12, gain: 0.08 });
        break;
      case 'login':
        tone(ctx, v, { freq: 392, type: 'sine', start: 0, duration: 0.14, gain: 0.12 });
        tone(ctx, v, { freq: 493.88, type: 'sine', start: 0.08, duration: 0.14, gain: 0.12 });
        tone(ctx, v, { freq: 587.33, type: 'sine', start: 0.16, duration: 0.18, gain: 0.13 });
        tone(ctx, v, { freq: 783.99, type: 'sine', start: 0.25, duration: 0.3, gain: 0.14 });
        break;
      case 'logout':
        tone(ctx, v, { freq: 587.33, type: 'sine', start: 0, duration: 0.14, gain: 0.1 });
        tone(ctx, v, { freq: 440, type: 'sine', start: 0.1, duration: 0.16, gain: 0.1 });
        tone(ctx, v, { freq: 329.63, type: 'sine', start: 0.2, duration: 0.24, gain: 0.09 });
        break;
      case 'lock':
        tone(ctx, v, { freq: 480, endFreq: 260, type: 'triangle', start: 0, duration: 0.08, gain: 0.11 });
        tone(ctx, v, { freq: 240, endFreq: 180, type: 'triangle', start: 0.07, duration: 0.09, gain: 0.1 });
        break;
      case 'unlock':
        tone(ctx, v, { freq: 360, endFreq: 540, type: 'triangle', start: 0, duration: 0.08, gain: 0.1 });
        tone(ctx, v, { freq: 659.25, type: 'sine', start: 0.08, duration: 0.16, gain: 0.11 });
        break;
      case 'callConnect':
        tone(ctx, v, { freq: 440, type: 'sine', start: 0, duration: 0.1, gain: 0.12 });
        tone(ctx, v, { freq: 659.25, type: 'sine', start: 0.09, duration: 0.18, gain: 0.13 });
        break;
      case 'callEnd':
        tone(ctx, v, { freq: 480, type: 'sine', start: 0, duration: 0.12, gain: 0.11 });
        tone(ctx, v, { freq: 320, type: 'sine', start: 0.12, duration: 0.22, gain: 0.11 });
        break;
      case 'alarm':
        tone(ctx, v, { freq: 880, type: 'square', start: 0, duration: 0.12, gain: 0.09 });
        tone(ctx, v, { freq: 880, type: 'square', start: 0.16, duration: 0.12, gain: 0.09 });
        tone(ctx, v, { freq: 1046.5, type: 'sine', start: 0.32, duration: 0.24, gain: 0.12 });
        break;
      case 'speedDone':
        tone(ctx, v, { freq: 880, endFreq: 1174.66, type: 'sine', start: 0, duration: 0.09, gain: 0.05 });
        break;
      case 'theme':
        tone(ctx, v, { freq: 520, endFreq: 760, type: 'sine', start: 0, duration: 0.08, gain: 0.08 });
        break;
    }
  } catch {
    // ignore browser audio restriction failures
  }
}

// Repeating ringtone & dialtone controllers
let incomingRingTimer: ReturnType<typeof setInterval> | null = null;
let outgoingDialTimer: ReturnType<typeof setInterval> | null = null;

function playSingleRingBurst() {
  if (!currentPrefs.enabled || !currentPrefs.callsAndAlarms || currentPrefs.volume <= 0.01) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  const v = Math.max(0.2, currentPrefs.volume);
  tone(ctx, v, { freq: 659.25, type: 'sine', start: 0, duration: 0.18, gain: 0.14 });
  tone(ctx, v, { freq: 783.99, type: 'sine', start: 0.18, duration: 0.18, gain: 0.14 });
  tone(ctx, v, { freq: 987.77, type: 'sine', start: 0.36, duration: 0.34, gain: 0.13 });
}

function playSingleDialPulse() {
  if (!currentPrefs.enabled || !currentPrefs.callsAndAlarms || currentPrefs.volume <= 0.01) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  const v = Math.max(0.15, currentPrefs.volume);
  tone(ctx, v, { freq: 425, type: 'sine', start: 0, duration: 0.55, gain: 0.07 });
  tone(ctx, v, { freq: 450, type: 'sine', start: 0, duration: 0.55, gain: 0.05 });
}

export function startIncomingRingtone(): void {
  stopIncomingRingtone();
  playSingleRingBurst();
  incomingRingTimer = setInterval(playSingleRingBurst, 1900);
}

export function stopIncomingRingtone(): void {
  if (incomingRingTimer) {
    clearInterval(incomingRingTimer);
    incomingRingTimer = null;
  }
}

export function startOutgoingDialtone(): void {
  stopOutgoingDialtone();
  playSingleDialPulse();
  outgoingDialTimer = setInterval(playSingleDialPulse, 2400);
}

export function stopOutgoingDialtone(): void {
  if (outgoingDialTimer) {
    clearInterval(outgoingDialTimer);
    outgoingDialTimer = null;
  }
}

function detectClickSound(target: HTMLElement): SoundEffectType | null {
  const explicit = target.closest('[data-sound]') as HTMLElement | null;
  if (explicit?.dataset.sound) {
    return explicit.dataset.sound as SoundEffectType;
  }

  // Handle checkbox / radio toggles
  if (target instanceof HTMLInputElement) {
    if (target.type === 'checkbox') {
      return target.checked ? 'toggleOn' : 'toggleOff';
    }
    if (target.type === 'radio') {
      return 'toggleOn';
    }
    if (target.type === 'file') {
      return 'open';
    }
    return null;
  }

  const interactive = target.closest('button, a, [role="button"], [role="tab"], select, summary') as HTMLElement | null;
  if (!interactive) return null;
  if ((interactive as HTMLButtonElement).disabled) return null;

  const label = `${interactive.getAttribute('aria-label') || ''} ${interactive.getAttribute('title') || ''} ${(interactive.textContent || '').trim()}`.toLowerCase();

  if (interactive.closest('nav') && interactive.tagName === 'BUTTON') {
    return 'nav';
  }
  if (/\b(delete|remove|wipe|trash|clear log|clear history|reset)\b/.test(label)) {
    return 'delete';
  }
  if (/\b(camera|snap|capture|take photo)\b/.test(label)) {
    return 'camera';
  }
  if (/\b(copy|copied)\b/.test(label)) {
    return 'copy';
  }
  if (/\b(download|export|print|backup)\b/.test(label)) {
    return 'download';
  }
  if (/\b(upload|attach|import|add photo)\b/.test(label)) {
    return 'upload';
  }
  if (/\b(send|dispatch|submit|publish|assign)\b/.test(label)) {
    return 'send';
  }
  if (/\b(save|confirm|approve|restore|verify|create|apply)\b/.test(label)) {
    return 'success';
  }
  if (/\b(sign out|logout|log out)\b/.test(label)) {
    return 'logout';
  }
  if (/\b(lock screen|lock now)\b/.test(label)) {
    return 'lock';
  }
  if (/\b(cancel|close|dismiss)\b/.test(label)) {
    return 'close';
  }
  if (/\b(toggle theme|dark mode|light mode)\b/.test(label)) {
    return 'theme';
  }
  if (interactive.getAttribute('role') === 'tab') {
    return 'nav';
  }
  return 'click';
}

let globalInstalled = false;

export function installGlobalSoundListeners(): () => void {
  if (typeof window === 'undefined' || globalInstalled) return () => undefined;
  globalInstalled = true;

  const unlockAudio = () => {
    getAudioContext();
  };

  const handleClick = (ev: MouseEvent) => {
    const target = ev.target;
    if (!(target instanceof HTMLElement)) return;
    unlockAudio();
    const sound = detectClickSound(target);
    if (sound) {
      playSound(sound);
    }
  };

  const handleChange = (ev: Event) => {
    const target = ev.target;
    if (!(target instanceof HTMLElement)) return;
    if (target instanceof HTMLInputElement && target.type === 'file') {
      if (target.files && target.files.length > 0) {
        playSound('upload');
      }
      return;
    }
    if (target instanceof HTMLSelectElement) {
      playSound('nav');
    }
  };

  const handleCopy = () => {
    playSound('copy');
  };

  const handleKeyDown = (ev: KeyboardEvent) => {
    unlockAudio();
    if (!currentPrefs.typingSound) return;
    const t = ev.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) {
      if (ev.key && typeof ev.key === 'string' && (ev.key.length === 1 || ev.key === 'Backspace' || ev.key === 'Enter')) {
        playSound('typing');
      }
    }
  };

  document.addEventListener('pointerdown', unlockAudio, { passive: true, once: false });
  document.addEventListener('click', handleClick, true);
  document.addEventListener('change', handleChange, true);
  document.addEventListener('copy', handleCopy, true);
  document.addEventListener('keydown', handleKeyDown, true);

  return () => {
    document.removeEventListener('pointerdown', unlockAudio);
    document.removeEventListener('click', handleClick, true);
    document.removeEventListener('change', handleChange, true);
    document.removeEventListener('copy', handleCopy, true);
    document.removeEventListener('keydown', handleKeyDown, true);
    globalInstalled = false;
  };
}
