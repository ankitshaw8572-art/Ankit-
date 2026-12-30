import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Download,
  Film,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';

type VideoSceneVisualType =
  | 'diagram'
  | 'steps'
  | 'comparison'
  | 'stat_highlight'
  | 'summary';

interface GeneratedScene {
  index: number;
  heading: string;
  narration: string;
  visualType: VideoSceneVisualType;
  keyPoints: string[];
  highlightStat: string;
  durationSec: number;
  startSec: number;
  endSec: number;
  audioWavBase64?: string;
}

interface GeneratedPlan {
  title: string;
  subtitle: string;
  language: string;
  totalSeconds: number;
  scenes: GeneratedScene[];
  ttsReadyCount: number;
  ttsNotice?: string;
}

type ThemeKey = 'midnight' | 'whiteboard' | 'emerald' | 'sunset';
type AspectKey = '16:9' | '9:16' | '1:1';

interface PromptVideoCreatorProps {
  onSendToClipEditor?: (url: string, label: string) => void;
}

const THEMES: Record<
  ThemeKey,
  {
    label: string;
    bgTop: string;
    bgBottom: string;
    cardBg: string;
    cardBorder: string;
    titleColor: string;
    textColor: string;
    mutedColor: string;
    accent: string;
    accentSoft: string;
  }
> = {
  midnight: {
    label: 'Midnight Studio',
    bgTop: '#0f172a',
    bgBottom: '#1e1b4b',
    cardBg: 'rgba(15, 23, 42, 0.72)',
    cardBorder: 'rgba(148, 163, 184, 0.25)',
    titleColor: '#f8fafc',
    textColor: '#e2e8f0',
    mutedColor: '#94a3b8',
    accent: '#38bdf8',
    accentSoft: 'rgba(56, 189, 248, 0.18)',
  },
  whiteboard: {
    label: 'Clean Whiteboard',
    bgTop: '#f8fafc',
    bgBottom: '#e2e8f0',
    cardBg: '#ffffff',
    cardBorder: '#cbd5e1',
    titleColor: '#0f172a',
    textColor: '#1e293b',
    mutedColor: '#64748b',
    accent: '#2563eb',
    accentSoft: 'rgba(37, 99, 235, 0.12)',
  },
  emerald: {
    label: 'Emerald Board',
    bgTop: '#052e2b',
    bgBottom: '#0f3f3a',
    cardBg: 'rgba(6, 78, 59, 0.55)',
    cardBorder: 'rgba(52, 211, 153, 0.28)',
    titleColor: '#ecfdf5',
    textColor: '#d1fae5',
    mutedColor: '#6ee7b7',
    accent: '#34d399',
    accentSoft: 'rgba(52, 211, 153, 0.18)',
  },
  sunset: {
    label: 'Warm Editorial',
    bgTop: '#291528',
    bgBottom: '#431407',
    cardBg: 'rgba(41, 21, 40, 0.7)',
    cardBorder: 'rgba(251, 146, 60, 0.3)',
    titleColor: '#fff7ed',
    textColor: '#ffedd5',
    mutedColor: '#fdba74',
    accent: '#fb923c',
    accentSoft: 'rgba(251, 146, 60, 0.2)',
  },
};

function formatClock(sec: number): string {
  const clean = Math.max(0, sec);
  const mins = Math.floor(clean / 60);
  const secs = Math.floor(clean % 60);
  const tenths = Math.floor((clean * 10) % 10);
  return `${mins > 0 ? `${String(mins).padStart(2, '0')}:` : '00:'}${String(secs).padStart(2, '0')}.${tenths}`;
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function renderPlanFrameToCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  plan: GeneratedPlan,
  elapsedSec: number,
  themeKey: ThemeKey,
  showTimerOverlay: boolean
) {
  const theme = THEMES[themeKey];
  const totalSec = Math.max(1, plan.totalSeconds);
  const clamped = Math.max(0, Math.min(totalSec, elapsedSec));
  const scene =
    plan.scenes.find((s) => clamped >= s.startSec && clamped < s.endSec) ||
    plan.scenes[plan.scenes.length - 1];
  const sceneLocalSec = Math.max(0, clamped - scene.startSec);
  const sceneProgress = Math.min(1, sceneLocalSec / Math.max(0.5, scene.durationSec));
  const remainingSec = Math.max(0, totalSec - clamped);

  // Background gradient
  const bgGrad = ctx.createLinearGradient(0, 0, w, h);
  bgGrad.addColorStop(0, theme.bgTop);
  bgGrad.addColorStop(1, theme.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle ambient motion orbs
  ctx.save();
  ctx.fillStyle = theme.accentSoft;
  const orbX = w * (0.78 + Math.sin(clamped * 0.7) * 0.06);
  const orbY = h * (0.24 + Math.cos(clamped * 0.5) * 0.05);
  ctx.beginPath();
  ctx.arc(orbX, orbY, Math.min(w, h) * 0.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(w * 0.15, h * 0.8, Math.min(w, h) * 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const pad = Math.round(w * 0.045);

  // Header bar: Video Title + Scene Counter + Countdown Timer
  ctx.save();
  ctx.fillStyle = theme.mutedColor;
  ctx.font = `700 ${Math.max(12, Math.round(w * 0.015))}px sans-serif`;
  ctx.textAlign = 'left';
  ctx.fillText(
    `${plan.title.toUpperCase()}  ·  SCENE ${scene.index + 1} / ${plan.scenes.length}`,
    pad,
    pad + 14
  );

  if (showTimerOverlay) {
    const timerStr = `${remainingSec.toFixed(1)}s left  (${clamped.toFixed(1)}s / ${totalSec}s)`;
    ctx.font = `700 ${Math.max(13, Math.round(w * 0.016))}px monospace`;
    const tw = ctx.measureText(timerStr).width + 24;
    const tx = w - pad - tw;
    const ty = pad - 4;
    drawRoundedRect(ctx, tx, ty, tw, 28, 8);
    ctx.fillStyle = theme.cardBg;
    ctx.fill();
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = theme.accent;
    ctx.textAlign = 'center';
    ctx.fillText(timerStr, tx + tw / 2, ty + 19);
  }
  ctx.restore();

  // Scene Heading
  const headingY = pad + Math.round(h * 0.095);
  ctx.save();
  ctx.fillStyle = theme.titleColor;
  const headingSize = Math.max(20, Math.round(Math.min(w, h) * 0.048));
  ctx.font = `800 ${headingSize}px sans-serif`;
  ctx.textAlign = 'left';
  const headingLines = wrapLines(ctx, scene.heading, w - pad * 2, 2);
  headingLines.forEach((line, idx) => {
    ctx.fillText(line, pad, headingY + idx * (headingSize + 6));
  });
  ctx.restore();

  // Main Content Area
  const contentTop = headingY + headingLines.length * (headingSize + 6) + 16;
  const subtitleReserve = Math.round(h * 0.19);
  const contentH = Math.max(140, h - contentTop - subtitleReserve - 20);
  const contentW = w - pad * 2;
  const isPortrait = h > w;

  // Visual Card / Diagram Area
  const leftW = isPortrait ? contentW : Math.round(contentW * 0.6);
  const rightW = isPortrait ? contentW : contentW - leftW - 20;

  // Draw key points cards with staggered kinetic reveal
  const points = scene.keyPoints.length > 0 ? scene.keyPoints : [scene.narration];
  const cardGap = 12;
  const pointAreaH = isPortrait ? Math.round(contentH * 0.62) : contentH;
  const eachH = Math.max(44, Math.floor((pointAreaH - cardGap * (points.length - 1)) / points.length));

  points.forEach((pt, idx) => {
    const revealAt = (idx * 0.55) / Math.max(1, points.length);
    const localAlpha = Math.max(0, Math.min(1, (sceneProgress - revealAt) / 0.18));
    const slideX = (1 - localAlpha) * 24;
    const y = contentTop + idx * (eachH + cardGap);

    ctx.save();
    ctx.globalAlpha = 0.25 + localAlpha * 0.75;
    drawRoundedRect(ctx, pad + slideX, y, leftW, eachH, 12);
    ctx.fillStyle = theme.cardBg;
    ctx.fill();
    ctx.strokeStyle = localAlpha > 0.7 ? theme.accent : theme.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Number badge
    const badgeR = Math.min(16, eachH * 0.3);
    const bx = pad + slideX + 24;
    const by = y + eachH / 2;
    ctx.fillStyle = theme.accent;
    ctx.beginPath();
    ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = themeKey === 'whiteboard' ? '#ffffff' : '#0f172a';
    ctx.font = '800 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(idx + 1), bx, by + 4.5);

    // Bullet text
    ctx.fillStyle = theme.textColor;
    const ptSize = Math.max(14, Math.round(Math.min(w, h) * 0.026));
    ctx.font = `600 ${ptSize}px sans-serif`;
    ctx.textAlign = 'left';
    const ptLines = wrapLines(ctx, pt, leftW - 64, 2);
    const lineH = ptSize + 4;
    const startTextY = y + eachH / 2 - ((ptLines.length - 1) * lineH) / 2 + ptSize * 0.34;
    ptLines.forEach((line, li) => {
      ctx.fillText(line, pad + slideX + 52, startTextY + li * lineH);
    });
    ctx.restore();
  });

  // Right / Bottom Visual Diagram & Highlight Stat Panel
  const panelX = isPortrait ? pad : pad + leftW + 20;
  const panelY = isPortrait ? contentTop + pointAreaH + 14 : contentTop;
  const panelW = rightW;
  const panelH = isPortrait ? Math.max(90, contentH - pointAreaH - 14) : contentH;

  ctx.save();
  drawRoundedRect(ctx, panelX, panelY, panelW, panelH, 16);
  ctx.fillStyle = theme.cardBg;
  ctx.fill();
  ctx.strokeStyle = theme.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const cx = panelX + panelW / 2;
  const cy = panelY + panelH * 0.44;
  const radius = Math.min(panelW, panelH) * 0.27;

  // Progress Ring around highlight graphic
  ctx.strokeStyle = theme.cardBorder;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * sceneProgress);
  ctx.stroke();

  // Animated inner visual node / bars depending on visualType
  if (scene.visualType === 'diagram') {
    const angle = clamped * 1.1;
    for (let k = 0; k < 3; k += 1) {
      const a = angle + (k * Math.PI * 2) / 3;
      const nx = cx + Math.cos(a) * (radius * 0.56);
      const ny = cy + Math.sin(a) * (radius * 0.56);
      ctx.strokeStyle = theme.accentSoft;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(nx, ny);
      ctx.stroke();
      ctx.fillStyle = theme.accent;
      ctx.beginPath();
      ctx.arc(nx, ny, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Highlight Stat text
  ctx.fillStyle = theme.titleColor;
  ctx.font = `800 ${Math.max(15, Math.round(radius * 0.34))}px sans-serif`;
  ctx.textAlign = 'center';
  const statLines = wrapLines(ctx, scene.highlightStat || `${scene.durationSec}s`, panelW - 28, 2);
  statLines.forEach((sl, idx) => {
    ctx.fillText(sl, cx, panelY + panelH * 0.82 + idx * 18);
  });
  ctx.restore();

  // Bottom Narration Caption Bar + Segmented Timeline Progress
  const capY = h - subtitleReserve;
  ctx.save();
  drawRoundedRect(ctx, pad, capY, contentW, subtitleReserve - 24, 12);
  ctx.fillStyle = theme.cardBg;
  ctx.fill();
  ctx.strokeStyle = theme.cardBorder;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = theme.textColor;
  const capFontSize = Math.max(13, Math.round(Math.min(w, h) * 0.023));
  ctx.font = `500 ${capFontSize}px sans-serif`;
  ctx.textAlign = 'center';
  const capLines = wrapLines(ctx, scene.narration, contentW - 36, 2);
  capLines.forEach((line, idx) => {
    ctx.fillText(line, w / 2, capY + 26 + idx * (capFontSize + 5));
  });

  // Segmented timeline bar at very bottom
  const barY = h - 14;
  ctx.fillStyle = theme.cardBorder;
  ctx.fillRect(pad, barY, contentW, 5);
  ctx.fillStyle = theme.accent;
  ctx.fillRect(pad, barY, contentW * (clamped / totalSec), 5);
  ctx.restore();
}

export const PromptVideoCreator: React.FC<PromptVideoCreatorProps> = ({ onSendToClipEditor }) => {
  const [prompt, setPrompt] = useState<string>('');
  const [durationValue, setDurationValue] = useState<string>('30');
  const [durationUnit, setDurationUnit] = useState<'seconds' | 'minutes'>('seconds');
  const [language, setLanguage] = useState<string>('Auto');
  const [voiceName, setVoiceName] = useState<string>('Kore');
  const [themeKey, setThemeKey] = useState<ThemeKey>('midnight');
  const [aspect, setAspect] = useState<AspectKey>('16:9');
  const [showTimerOverlay, setShowTimerOverlay] = useState<boolean>(true);
  const [mutePreview, setMutePreview] = useState<boolean>(false);

  const [listeningVoice, setListeningVoice] = useState<boolean>(false);
  const [generatingPlan, setGeneratingPlan] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [plan, setPlan] = useState<GeneratedPlan | null>(null);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [elapsedSec, setElapsedSec] = useState<number>(0);

  const [renderingWebm, setRenderingWebm] = useState<boolean>(false);
  const [renderPct, setRenderPct] = useState<number>(0);
  const [exportedVideo, setExportedVideo] = useState<{
    url: string;
    title: string;
    sizeBytes: number;
    durationSec: number;
  } | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const playbackRef = useRef<{
    rafId: number;
    audioCtx: AudioContext | null;
    sources: AudioBufferSourceNode[];
    startPerf: number;
    offsetSec: number;
  }>({
    rafId: 0,
    audioCtx: null,
    sources: [],
    startPerf: 0,
    offsetSec: 0,
  });
  const exportedUrlRef = useRef<string>('');

  const computedTargetSeconds = (() => {
    const rawNum = Number(durationValue);
    if (!Number.isFinite(rawNum) || rawNum <= 0) return 30;
    const secs = durationUnit === 'minutes' ? Math.round(rawNum * 60) : Math.round(rawNum);
    return Math.max(5, Math.min(300, secs));
  })();

  const stopPlayback = () => {
    if (playbackRef.current.rafId) {
      cancelAnimationFrame(playbackRef.current.rafId);
      playbackRef.current.rafId = 0;
    }
    for (const s of playbackRef.current.sources) {
      try {
        s.stop();
      } catch {
        // ignore
      }
    }
    playbackRef.current.sources = [];
    if (playbackRef.current.audioCtx) {
      playbackRef.current.audioCtx.close().catch(() => undefined);
      playbackRef.current.audioCtx = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsPlaying(false);
  };

  useEffect(() => {
    return () => {
      stopPlayback();
      recognitionRef.current?.stop();
      if (exportedUrlRef.current) {
        URL.revokeObjectURL(exportedUrlRef.current);
      }
    };
  }, []);

  // Draw current frame whenever plan, elapsedSec, theme, aspect, or timer toggle changes
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const dims =
      aspect === '9:16'
        ? { w: 480, h: 854 }
        : aspect === '1:1'
          ? { w: 640, h: 640 }
          : { w: 854, h: 480 };
    if (canvas.width !== dims.w || canvas.height !== dims.h) {
      canvas.width = dims.w;
      canvas.height = dims.h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (plan) {
      renderPlanFrameToCanvas(ctx, dims.w, dims.h, plan, elapsedSec, themeKey, showTimerOverlay);
    } else {
      const theme = THEMES[themeKey];
      const bg = ctx.createLinearGradient(0, 0, dims.w, dims.h);
      bg.addColorStop(0, theme.bgTop);
      bg.addColorStop(1, theme.bgBottom);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, dims.w, dims.h);
      ctx.fillStyle = theme.titleColor;
      ctx.font = '700 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('AI Timed Video Studio', dims.w / 2, dims.h / 2 - 12);
      ctx.fillStyle = theme.mutedColor;
      ctx.font = '500 14px sans-serif';
      ctx.fillText(
        `Enter anything you want explained & set ${computedTargetSeconds}s timer`,
        dims.w / 2,
        dims.h / 2 + 18
      );
    }
  }, [plan, elapsedSec, themeKey, aspect, showTimerOverlay, computedTargetSeconds]);

  const handleToggleUnit = (nextUnit: 'seconds' | 'minutes') => {
    if (nextUnit === durationUnit) return;
    const cur = Number(durationValue) || 30;
    if (nextUnit === 'minutes') {
      const mins = Math.max(0.1, Math.round((cur / 60) * 10) / 10);
      setDurationValue(String(Math.min(5, mins)));
    } else {
      const secs = Math.max(5, Math.min(300, Math.round(cur * 60)));
      setDurationValue(String(secs));
    }
    setDurationUnit(nextUnit);
  };

  const handleVoicePromptToggle = () => {
    if (listeningVoice) {
      recognitionRef.current?.stop();
      setListeningVoice(false);
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const win = window as any;
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setErrorMsg('Voice microphone dictation is not available in this browser. Type your prompt below.');
      return;
    }

    const rec = new SpeechRec();
    rec.lang = language === 'Hindi' ? 'hi-IN' : 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => {
      const spoken = event.results?.[0]?.[0]?.transcript || '';
      if (spoken.trim()) {
        setPrompt((prev) => (prev.trim() ? `${prev.trim()} ${spoken.trim()}` : spoken.trim()));
      }
    };
    rec.onerror = () => setListeningVoice(false);
    rec.onend = () => setListeningVoice(false);
    recognitionRef.current = rec;
    setErrorMsg('');
    setListeningVoice(true);
    rec.start();
  };

  const startPlayback = async (targetPlan: GeneratedPlan, fromSec = 0) => {
    stopPlayback();
    const startOffset = fromSec >= targetPlan.totalSeconds ? 0 : Math.max(0, fromSec);
    setElapsedSec(startOffset);
    setIsPlaying(true);

    let audioCtx: AudioContext | null = null;
    const scheduledSources: AudioBufferSourceNode[] = [];

    if (!mutePreview) {
      try {
        audioCtx = new AudioContext();
        const nowAudio = audioCtx.currentTime;

        for (const scene of targetPlan.scenes) {
          if (scene.endSec <= startOffset || !scene.audioWavBase64) continue;
          const decoded = await audioCtx.decodeAudioData(base64ToArrayBuffer(scene.audioWavBase64));
          const source = audioCtx.createBufferSource();
          source.buffer = decoded;

          // Keep speech synced inside its exact scene duration window
          const avail = Math.max(0.5, scene.durationSec - 0.15);
          if (decoded.duration > avail) {
            source.playbackRate.value = Math.min(1.32, decoded.duration / avail);
          }

          source.connect(audioCtx.destination);

          if (startOffset <= scene.startSec) {
            const delay = scene.startSec - startOffset;
            source.start(nowAudio + delay);
          } else {
            const audioSkip = (startOffset - scene.startSec) * source.playbackRate.value;
            if (audioSkip < decoded.duration) {
              source.start(nowAudio, audioSkip);
            }
          }
          scheduledSources.push(source);
        }
      } catch {
        // Fallback smoothly if audio decode fails
      }
    }

    playbackRef.current = {
      rafId: 0,
      audioCtx,
      sources: scheduledSources,
      startPerf: performance.now(),
      offsetSec: startOffset,
    };

    const tick = (nowPerf: number) => {
      const nextElapsed =
        playbackRef.current.offsetSec + (nowPerf - playbackRef.current.startPerf) / 1000;
      if (nextElapsed >= targetPlan.totalSeconds) {
        setElapsedSec(targetPlan.totalSeconds);
        stopPlayback();
        return;
      }
      setElapsedSec(nextElapsed);
      playbackRef.current.rafId = requestAnimationFrame(tick);
    };
    playbackRef.current.rafId = requestAnimationFrame(tick);
  };

  const handleGenerateVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) {
      setErrorMsg('Please type or speak what you want the video to explain or show.');
      return;
    }

    stopPlayback();
    setGeneratingPlan(true);
    setErrorMsg('');

    try {
      const result = await apiFetch<GeneratedPlan>('/api/studio/generate-video', {
        method: 'POST',
        body: JSON.stringify({
          prompt: prompt.trim(),
          targetSeconds: computedTargetSeconds,
          language,
          voiceName,
        }),
      });
      setPlan(result);
      setElapsedSec(0);
      await startPlayback(result, 0);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create timed video.');
    } finally {
      setGeneratingPlan(false);
    }
  };

  const handleRenderAndDownloadWebm = async () => {
    if (!plan || !previewCanvasRef.current) return;
    if (typeof MediaRecorder === 'undefined') {
      setErrorMsg('Video download recording requires MediaRecorder support.');
      return;
    }

    stopPlayback();
    setRenderingWebm(true);
    setRenderPct(0);
    setErrorMsg('');

    const canvas = previewCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setRenderingWebm(false);
      return;
    }

    let audioCtx: AudioContext | null = null;
    const sources: AudioBufferSourceNode[] = [];
    let rafId = 0;

    try {
      const stream = canvas.captureStream(30);
      audioCtx = new AudioContext();
      const dest = audioCtx.createMediaStreamDestination();
      const nowAudio = audioCtx.currentTime;

      for (const scene of plan.scenes) {
        if (!scene.audioWavBase64) continue;
        const decoded = await audioCtx.decodeAudioData(base64ToArrayBuffer(scene.audioWavBase64));
        const src = audioCtx.createBufferSource();
        src.buffer = decoded;
        const avail = Math.max(0.5, scene.durationSec - 0.15);
        if (decoded.duration > avail) {
          src.playbackRate.value = Math.min(1.32, decoded.duration / avail);
        }
        src.connect(dest);
        src.start(nowAudio + scene.startSec);
        sources.push(src);
      }

      for (const track of dest.stream.getAudioTracks()) {
        stream.addTrack(track);
      }

      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_400_000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      });

      recorder.start(150);
      const startPerf = performance.now();

      await new Promise<void>((resolve) => {
        const step = (nowPerf: number) => {
          const cur = (nowPerf - startPerf) / 1000;
          const clamped = Math.min(plan.totalSeconds, cur);
          renderPlanFrameToCanvas(
            ctx,
            canvas.width,
            canvas.height,
            plan,
            clamped,
            themeKey,
            showTimerOverlay
          );
          setElapsedSec(clamped);
          setRenderPct(Math.min(100, Math.round((clamped / plan.totalSeconds) * 100)));

          if (cur >= plan.totalSeconds) {
            resolve();
            return;
          }
          rafId = requestAnimationFrame(step);
        };
        rafId = requestAnimationFrame(step);
      });

      if (recorder.state !== 'inactive') recorder.stop();
      stream.getTracks().forEach((t) => t.stop());
      const blob = await donePromise;

      if (exportedUrlRef.current) URL.revokeObjectURL(exportedUrlRef.current);
      const url = URL.createObjectURL(blob);
      exportedUrlRef.current = url;

      setExportedVideo({
        url,
        title: `${plan.title.slice(0, 32)} (${plan.totalSeconds}s)`,
        sizeBytes: blob.size,
        durationSec: plan.totalSeconds,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to export video file.');
    } finally {
      if (rafId) cancelAnimationFrame(rafId);
      for (const s of sources) {
        try {
          s.stop();
        } catch {
          // ignore
        }
      }
      audioCtx?.close().catch(() => undefined);
      setRenderingWebm(false);
      setRenderPct(0);
    }
  };

  const activeScene = plan
    ? plan.scenes.find((s) => elapsedSec >= s.startSec && elapsedSec < s.endSec) ||
      plan.scenes[plan.scenes.length - 1]
    : null;

  const remainingTotalSec = plan ? Math.max(0, plan.totalSeconds - elapsedSec) : computedTargetSeconds;

  return (
    <div className="space-y-5">
      {/* Top Prompt + Timer Controls Card */}
      <form
        onSubmit={handleGenerateVideo}
        className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center">
              <Wand2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                AI Prompt-to-Video Studio (Exact Timer)
              </h2>
              <p className="text-xs text-slate-500">
                Type or speak any topic, set exact Seconds or Minutes, and generate a timed narrated explainer video.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs font-mono bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-lg">
            <Clock className="w-3.5 h-3.5 text-blue-600" />
            <span className="font-semibold text-slate-800">
              Target: {computedTargetSeconds}s ({formatClock(computedTargetSeconds)})
            </span>
          </div>
        </div>

        {/* Prompt Input + Mic Button */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-semibold text-slate-700">
              What should this video explain or show?
            </label>
            <button
              type="button"
              onClick={handleVoicePromptToggle}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border flex items-center gap-1.5 ${
                listeningVoice
                  ? 'bg-red-600 text-white border-red-600'
                  : 'bg-slate-50 text-slate-800 border-slate-300 hover:bg-slate-100'
              }`}
            >
              {listeningVoice ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              {listeningVoice ? 'Stop Listening' : 'Speak Prompt (Mic)'}
            </button>
          </div>
          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Example: मुझे सोलर सिस्टम के बारे में आसान हिंदी में समझाओ — या — Explain how UPI payments work in 30 seconds..."
            className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-lg border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <div className="flex flex-wrap gap-1.5">
            {[
              'मुझे इंटरनेट कैसे काम करता है आसान भाषा में समझाओ',
              'Explain photosynthesis step by step clearly',
              '5 morning habits for sharp focus and productivity',
            ].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => setPrompt(sample)}
                className="px-2.5 py-1 text-[11px] rounded border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>

        {/* Duration Input + Seconds/Minutes Toggle + Style & Language */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">Exact Time</span>
              {/* Seconds <-> Minutes Toggle */}
              <div
                role="group"
                aria-label="Duration Unit"
                className="inline-flex rounded-md bg-white border border-slate-300 p-0.5"
              >
                <button
                  type="button"
                  onClick={() => handleToggleUnit('seconds')}
                  className={`px-2 py-0.5 text-[11px] font-bold rounded ${
                    durationUnit === 'seconds'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Seconds
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleUnit('minutes')}
                  className={`px-2 py-0.5 text-[11px] font-bold rounded ${
                    durationUnit === 'minutes'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Minutes
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="number"
                min={durationUnit === 'minutes' ? 0.1 : 5}
                max={durationUnit === 'minutes' ? 5 : 300}
                step={durationUnit === 'minutes' ? 0.5 : 1}
                value={durationValue}
                onChange={(e) => setDurationValue(e.target.value)}
                className="w-full px-2.5 py-1.5 text-sm font-mono font-bold rounded-lg border border-slate-300 bg-white"
              />
              <span className="text-xs font-semibold text-slate-600 shrink-0">
                {durationUnit === 'minutes' ? 'min' : 'sec'}
              </span>
            </div>

            <div className="flex flex-wrap gap-1">
              {(durationUnit === 'seconds' ? ['15', '30', '45', '60'] : ['0.5', '1', '2', '3']).map(
                (preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setDurationValue(preset)}
                    className={`px-2 py-0.5 text-[11px] font-mono rounded border ${
                      durationValue === preset
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {preset}
                    {durationUnit === 'minutes' ? 'm' : 's'}
                  </button>
                )
              )}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Explanation Language &amp; Voice
            </label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
            >
              <option value="Auto">Auto (Match My Prompt)</option>
              <option value="Hindi">Hindi (हिन्दी)</option>
              <option value="Hinglish">Hinglish</option>
              <option value="English">English</option>
            </select>
            <select
              value={voiceName}
              onChange={(e) => setVoiceName(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
            >
              <option value="Kore">Voice: Kore (Clear)</option>
              <option value="Puck">Voice: Puck (Upbeat)</option>
              <option value="Charon">Voice: Charon (Deep)</option>
              <option value="Fenrir">Voice: Fenrir (Bold)</option>
              <option value="Zephyr">Voice: Zephyr (Warm)</option>
            </select>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Visual Theme &amp; Aspect
            </label>
            <select
              value={themeKey}
              onChange={(e) => setThemeKey(e.target.value as ThemeKey)}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
            >
              {Object.entries(THEMES).map(([k, th]) => (
                <option key={k} value={k}>
                  {th.label}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-3 gap-1">
              {(['16:9', '9:16', '1:1'] as AspectKey[]).map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => setAspect(a)}
                  className={`py-1 text-[11px] font-semibold rounded border ${
                    aspect === a
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  {a}
                </button>
              ))}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-col justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showTimerOverlay}
                onChange={(e) => setShowTimerOverlay(e.target.checked)}
              />
              Show Countdown Timer inside Video
            </label>

            <button
              type="submit"
              disabled={generatingPlan || renderingWebm}
              className="w-full py-2.5 px-4 text-xs font-bold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-1.5"
            >
              {generatingPlan ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Creating {computedTargetSeconds}s Video...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  Generate {computedTargetSeconds}s Video
                </>
              )}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="px-3.5 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
            {errorMsg}
          </div>
        )}
      </form>

      {/* Live Video Player + Seconds Countdown Timer + Scene Breakdown */}
      <div className="grid lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-bold text-slate-900">
                {plan ? plan.title : 'Live Video Canvas'}
              </div>
              <div className="text-xs text-slate-500">
                {plan ? plan.subtitle : 'Your generated timed explanation will play here.'}
              </div>
            </div>

            {/* Live Seconds Countdown Timer */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-900 text-white font-mono text-xs">
              <Clock className="w-3.5 h-3.5 text-sky-400" />
              <span>
                {formatClock(elapsedSec)} / {formatClock(plan ? plan.totalSeconds : computedTargetSeconds)}
              </span>
              <span className="text-sky-300">
                ({remainingTotalSec.toFixed(1)}s left)
              </span>
            </div>
          </div>

          <div className="bg-slate-950 rounded-xl overflow-hidden flex items-center justify-center border border-slate-800 p-2">
            <canvas
              ref={previewCanvasRef}
              className="max-w-full max-h-[460px] w-auto h-auto rounded-lg"
            />
          </div>

          {/* Transport + Render Download */}
          <div className="space-y-3">
            <input
              type="range"
              min={0}
              max={plan ? plan.totalSeconds : computedTargetSeconds}
              step={0.1}
              disabled={!plan || renderingWebm}
              value={elapsedSec}
              onChange={(e) => {
                const next = Number(e.target.value);
                stopPlayback();
                setElapsedSec(next);
              }}
              className="w-full"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!plan || renderingWebm}
                  onClick={() => {
                    if (!plan) return;
                    if (isPlaying) stopPlayback();
                    else startPlayback(plan, elapsedSec);
                  }}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 flex items-center gap-1.5"
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {isPlaying ? 'Pause' : 'Play Video'}
                </button>

                <button
                  type="button"
                  disabled={!plan || renderingWebm}
                  onClick={() => plan && startPlayback(plan, 0)}
                  className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restart
                </button>

                <button
                  type="button"
                  onClick={() => setMutePreview((m) => !m)}
                  className={`px-3 py-2 text-xs font-medium rounded-lg border flex items-center gap-1.5 ${
                    mutePreview
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {mutePreview ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  {mutePreview ? 'Muted' : 'Audio On'}
                </button>
              </div>

              <button
                type="button"
                disabled={!plan || renderingWebm}
                onClick={handleRenderAndDownloadWebm}
                className="px-4 py-2 text-xs font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40 flex items-center gap-1.5"
              >
                {renderingWebm ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Exporting Video ({renderPct}%)...
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    Render &amp; Download Video (.webm)
                  </>
                )}
              </button>
            </div>

            {exportedVideo && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-emerald-900">
                  <strong>Video Ready:</strong> {exportedVideo.title} ({exportedVideo.durationSec}s ·{' '}
                  {(exportedVideo.sizeBytes / (1024 * 1024)).toFixed(2)} MB)
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={exportedVideo.url}
                    download={`${exportedVideo.title.replace(/[^a-z0-9_-]+/gi, '_')}.webm`}
                    className="px-3 py-1.5 text-xs font-bold rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Save File
                  </a>
                  {onSendToClipEditor && (
                    <button
                      type="button"
                      onClick={() => {
                        // Clone blob URL cleanly so Clip Editor owns its own independent copy
                        fetch(exportedVideo.url)
                          .then((r) => r.blob())
                          .then((b) => {
                            const clonedUrl = URL.createObjectURL(b);
                            onSendToClipEditor(clonedUrl, exportedVideo.title);
                          })
                          .catch(() => undefined);
                      }}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 inline-flex items-center gap-1.5"
                    >
                      <Film className="w-3.5 h-3.5" />
                      Open in Clip Editor
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Timed Storyboard / Script Scenes */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Timed Scenes ({plan?.scenes.length || 0})
            </h3>
            {plan && (
              <span className="text-[11px] font-mono text-slate-600">
                Total: {plan.totalSeconds}s
              </span>
            )}
          </div>

          {plan?.ttsNotice && (
            <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              {plan.ttsNotice}
            </div>
          )}

          {!plan ? (
            <p className="text-xs text-slate-500 py-4">
              Describe what you want explained, pick Seconds or Minutes, and click Generate. Each scene
              will be timed automatically so the entire explanation fits your exact timer.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-[500px] overflow-y-auto pr-1">
              {plan.scenes.map((scene) => {
                const isActive = activeScene?.index === scene.index;
                return (
                  <button
                    key={scene.index}
                    type="button"
                    onClick={() => {
                      if (!renderingWebm) startPlayback(plan, scene.startSec);
                    }}
                    className={`w-full text-left p-3 rounded-lg border transition-colors ${
                      isActive
                        ? 'border-blue-600 bg-blue-50/70'
                        : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-bold text-slate-900">
                        {scene.index + 1}. {scene.heading}
                      </span>
                      <span className="text-[11px] font-mono font-semibold text-blue-700 shrink-0">
                        {scene.startSec}s–{scene.endSec}s ({scene.durationSec}s)
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{scene.narration}</p>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
