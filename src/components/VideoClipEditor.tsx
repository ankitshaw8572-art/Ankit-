import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Contrast,
  Download,
  ExternalLink,
  Film,
  Link2,
  Loader2,
  Pause,
  Play,
  Scissors,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  Video,
  Volume2,
  VolumeX,
  Youtube,
} from 'lucide-react';
import { apiFetch, getAuthToken } from '../lib/api.ts';

interface ExtractedClip {
  id: string;
  title: string;
  url: string;
  mimeType: string;
  kind: 'webm' | 'youtube_bookmark';
  startSec: number;
  endSec: number;
  durationSec: number;
  sizeBytes: number;
  aspect: AspectPreset;
  createdAt: string;
}

interface YouTubeInfo {
  videoId: string;
  title: string;
  authorName: string;
  thumbnailUrl: string;
  watchUrl: string;
  embedUrl: string;
}

interface YTPlayerInstance {
  destroy: () => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  mute: () => void;
  unMute: () => void;
  setPlaybackRate: (rate: number) => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        options: {
          videoId: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: () => void;
            onStateChange?: (e: { data: number }) => void;
            onError?: () => void;
          };
        }
      ) => YTPlayerInstance;
    };
    onYouTubeIframeAPIReady?: () => void;
    CropTarget?: {
      fromElement: (el: Element) => Promise<unknown>;
    };
  }
}

type AspectPreset = 'original' | '16:9' | '9:16' | '1:1';

interface VideoClipEditorProps {
  externalVideoRequest?: { url: string; label: string; nonce: number } | null;
}

const MAX_SAVED_CLIPS = 12;

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00.0';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}:${rem < 10 ? '0' : ''}${rem.toFixed(1)}`;
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return 'Bookmark';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function extractYouTubeVideoId(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl.trim());
    const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.split('/').filter(Boolean)[0] || '';
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (u.pathname === '/watch') {
        const id = u.searchParams.get('v') || '';
        return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
      }
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts[0] && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
        const id = parts[1] || '';
        return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function pickSupportedRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined') return 'video/webm';
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';
}

let ytApiPromise: Promise<void> | null = null;
function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      resolve();
    };
    const existing = document.querySelector('script[src*="youtube.com/iframe_api"]');
    if (!existing) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      document.head.appendChild(tag);
    }
    // Fallback poll in case script already loaded
    const poll = window.setInterval(() => {
      if (window.YT?.Player) {
        window.clearInterval(poll);
        resolve();
      }
    }, 150);
  });
  return ytApiPromise;
}

export const VideoClipEditor: React.FC<VideoClipEditorProps> = ({ externalVideoRequest }) => {
  const [linkInput, setLinkInput] = useState<string>('');
  const [sourceLabel, setSourceLabel] = useState<string>('No video loaded');
  const [sourceKind, setSourceKind] = useState<'none' | 'blob' | 'youtube'>('none');
  const [videoUrl, setVideoUrl] = useState<string>('');
  const [youtubeInfo, setYoutubeInfo] = useState<YouTubeInfo | null>(null);
  const [loadingLink, setLoadingLink] = useState<boolean>(false);
  const [loadProgressText, setLoadProgressText] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  const [duration, setDuration] = useState<number>(0);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [loopTrim, setLoopTrim] = useState<boolean>(true);
  const [trimStart, setTrimStart] = useState<number>(0);
  const [trimEnd, setTrimEnd] = useState<number>(0);

  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [brightness, setBrightness] = useState<number>(100);
  const [contrast, setContrast] = useState<number>(100);
  const [saturate, setSaturate] = useState<number>(100);
  const [grayscale, setGrayscale] = useState<boolean>(false);
  const [muteAudio, setMuteAudio] = useState<boolean>(false);
  const [aspectPreset, setAspectPreset] = useState<AspectPreset>('original');
  const [overlayText, setOverlayText] = useState<string>('');

  const [extracting, setExtracting] = useState<boolean>(false);
  const [extractProgressPct, setExtractProgressPct] = useState<number>(0);
  const [clips, setClips] = useState<ExtractedClip[]>([]);
  const [previewClipId, setPreviewClipId] = useState<string | null>(null);

  const playerRef = useRef<HTMLVideoElement | null>(null);
  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const ytWrapRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);

  const activeVideoObjectUrlRef = useRef<string>('');
  const clipsRef = useRef<ExtractedClip[]>([]);
  const linkAbortRef = useRef<AbortController | null>(null);
  const extractAbortRef = useRef<{ cancel: () => void } | null>(null);

  useEffect(() => {
    clipsRef.current = clips;
  }, [clips]);

  // Revoke all object URLs cleanly on unmount to prevent memory leaks
  useEffect(() => {
    return () => {
      linkAbortRef.current?.abort();
      extractAbortRef.current?.cancel();
      ytPlayerRef.current?.destroy();
      if (activeVideoObjectUrlRef.current) {
        URL.revokeObjectURL(activeVideoObjectUrlRef.current);
      }
      for (const c of clipsRef.current) {
        if (c.kind === 'webm') URL.revokeObjectURL(c.url);
      }
    };
  }, []);

  const replaceActiveVideoUrl = (nextUrl: string, label: string) => {
    extractAbortRef.current?.cancel();
    ytPlayerRef.current?.destroy();
    ytPlayerRef.current = null;
    setYoutubeInfo(null);
    if (activeVideoObjectUrlRef.current && activeVideoObjectUrlRef.current !== nextUrl) {
      URL.revokeObjectURL(activeVideoObjectUrlRef.current);
    }
    activeVideoObjectUrlRef.current = nextUrl;
    setSourceKind('blob');
    setVideoUrl(nextUrl);
    setSourceLabel(label);
    setDuration(0);
    setCurrentTime(0);
    setTrimStart(0);
    setTrimEnd(0);
    setIsPlaying(false);
    setErrorMsg('');
  };

  // Accept video handed off from Prompt-to-Video Creator
  useEffect(() => {
    if (!externalVideoRequest?.url) return;
    replaceActiveVideoUrl(externalVideoRequest.url, externalVideoRequest.label);
    // Note: keep external URL managed safely inside activeVideoObjectUrlRef
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalVideoRequest?.nonce]);

  // Mount / Destroy YouTube IFrame Player when youtubeInfo changes
  useEffect(() => {
    if (sourceKind !== 'youtube' || !youtubeInfo?.videoId || !ytHostRef.current) return;

    let disposed = false;
    let pollId = 0;

    loadYouTubeIframeApi().then(() => {
      if (disposed || !ytHostRef.current || !window.YT?.Player) return;
      ytPlayerRef.current?.destroy();
      ytHostRef.current.innerHTML = '';
      const mountEl = document.createElement('div');
      mountEl.className = 'w-full h-full';
      ytHostRef.current.appendChild(mountEl);

      const player = new window.YT.Player(mountEl, {
        videoId: youtubeInfo.videoId,
        playerVars: {
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: () => {
            if (disposed) return;
            const dur = Number(player.getDuration?.() || 0);
            if (dur > 0) {
              setDuration(dur);
              setTrimStart(0);
              setTrimEnd(dur);
            }
          },
          onStateChange: (ev) => {
            if (disposed) return;
            // 1 = playing, 2 = paused, 0 = ended
            setIsPlaying(ev.data === 1);
            if (ev.data === 1) {
              const dur = Number(player.getDuration?.() || 0);
              if (dur > 0 && duration <= 0) {
                setDuration(dur);
                setTrimEnd((prev) => (prev > 0 ? prev : dur));
              }
            }
          },
          onError: () => {
            if (!disposed) {
              setErrorMsg(
                'The video owner disabled embedded playback for this YouTube video. Try another YouTube video or upload a local file.'
              );
            }
          },
        },
      });
      ytPlayerRef.current = player;

      pollId = window.setInterval(() => {
        if (disposed || !ytPlayerRef.current) return;
        try {
          const dur = Number(ytPlayerRef.current.getDuration?.() || 0);
          const now = Number(ytPlayerRef.current.getCurrentTime?.() || 0);
          if (dur > 0) {
            setDuration((prev) => (prev <= 0 ? dur : prev));
            setTrimEnd((prev) => (prev <= 0 ? dur : prev));
          }
          if (Number.isFinite(now)) {
            setCurrentTime(now);
            if (loopTrim && trimEnd > trimStart && now >= trimEnd && ytPlayerRef.current.getPlayerState?.() === 1) {
              ytPlayerRef.current.seekTo(trimStart, true);
            }
          }
        } catch {
          // ignore transient iframe poll error
        }
      }, 220);
    });

    return () => {
      disposed = true;
      if (pollId) window.clearInterval(pollId);
      ytPlayerRef.current?.destroy();
      ytPlayerRef.current = null;
    };
  }, [sourceKind, youtubeInfo?.videoId, loopTrim, trimStart, trimEnd, duration]);

  const handleLoadFromLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = linkInput.trim();
    if (!raw) {
      setErrorMsg('Please paste a YouTube URL or direct video URL (.mp4, .webm).');
      return;
    }

    const ytId = extractYouTubeVideoId(raw);
    if (ytId) {
      linkAbortRef.current?.abort();
      extractAbortRef.current?.cancel();
      if (activeVideoObjectUrlRef.current) {
        URL.revokeObjectURL(activeVideoObjectUrlRef.current);
        activeVideoObjectUrlRef.current = '';
      }
      setVideoUrl('');
      setLoadingLink(true);
      setLoadProgressText('Loading YouTube player...');
      setErrorMsg('');

      try {
        const info = await apiFetch<YouTubeInfo>(
          `/api/media/youtube-info?url=${encodeURIComponent(raw)}`
        );
        setYoutubeInfo(info);
        setSourceKind('youtube');
        setSourceLabel(`${info.title} (${info.authorName})`);
        setDuration(0);
        setCurrentTime(0);
        setTrimStart(0);
        setTrimEnd(0);
        setIsPlaying(false);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load YouTube link.');
      } finally {
        setLoadingLink(false);
        setLoadProgressText('');
      }
      return;
    }

    // Standard direct stream / webpage og:video proxy flow
    linkAbortRef.current?.abort();
    const controller = new AbortController();
    linkAbortRef.current = controller;

    setLoadingLink(true);
    setErrorMsg('');
    setLoadProgressText('Connecting to video link...');

    try {
      const headers: Record<string, string> = {};
      const token = getAuthToken();
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(`/api/media/video-proxy?url=${encodeURIComponent(raw)}`, {
        headers,
        credentials: 'include',
        signal: controller.signal,
      });

      if (!res.ok) {
        let errText = `Unable to load video (${res.status})`;
        try {
          const j = (await res.json()) as { error?: string };
          if (j.error) errText = j.error;
        } catch {
          // ignore
        }
        throw new Error(errText);
      }

      const contentType = res.headers.get('content-type') || 'video/mp4';
      const totalBytes = Number(res.headers.get('content-length') || 0);

      if (!res.body) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        replaceActiveVideoUrl(url, raw.split('/').pop()?.split('?')[0] || 'Linked Video');
        return;
      }

      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.byteLength;
          if (received > 150 * 1024 * 1024) {
            controller.abort();
            throw new Error('Video exceeds the 150 MB browser editing limit.');
          }
          if (totalBytes > 0) {
            const pct = Math.min(100, Math.round((received / totalBytes) * 100));
            setLoadProgressText(`Downloading ${pct}% (${formatBytes(received)})`);
          } else {
            setLoadProgressText(`Downloading ${formatBytes(received)}...`);
          }
        }
      }

      const blobParts: BlobPart[] = chunks.map((chunk) => new Uint8Array(chunk));
      const blob = new Blob(blobParts, { type: contentType });
      const objUrl = URL.createObjectURL(blob);
      const niceName = raw.split('/').pop()?.split('?')[0] || 'Linked Video';
      replaceActiveVideoUrl(objUrl, niceName.slice(0, 42));
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      setErrorMsg(err instanceof Error ? err.message : 'Failed to fetch video link.');
    } finally {
      setLoadingLink(false);
      setLoadProgressText('');
    }
  };

  const handleLocalFileUpload = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      setErrorMsg('Please select a valid video file (.mp4, .webm, .mov).');
      return;
    }
    if (file.size > 350 * 1024 * 1024) {
      setErrorMsg('Video file is too large (> 350 MB) for in-browser clipping.');
      return;
    }
    const objUrl = URL.createObjectURL(file);
    replaceActiveVideoUrl(objUrl, file.name);
  };

  const handleGenerateDemoVideo = async () => {
    if (typeof MediaRecorder === 'undefined') {
      setErrorMsg('MediaRecorder is not supported in this browser.');
      return;
    }
    setLoadingLink(true);
    setErrorMsg('');
    setLoadProgressText('Generating 6s studio sample clip...');

    try {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable.');

      const stream = canvas.captureStream(30);
      const mimeType = pickSupportedRecorderMime();
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      });

      recorder.start(100);
      const totalMs = 5500;
      const startTs = performance.now();

      await new Promise<void>((resolve) => {
        const drawFrame = (now: number) => {
          const elapsed = now - startTs;
          const t = Math.min(1, elapsed / totalMs);

          const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
          grad.addColorStop(0, '#0f172a');
          grad.addColorStop(0.55, '#1e3a8a');
          grad.addColorStop(1, '#0f766e');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          const cx = 110 + t * 420;
          const cy = 175 + Math.sin(t * Math.PI * 3) * 42;
          ctx.fillStyle = '#f59e0b';
          ctx.beginPath();
          ctx.arc(cx, cy, 34, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = 'rgba(255,255,255,0.28)';
          ctx.lineWidth = 3;
          ctx.beginPath();
          for (let x = 0; x <= canvas.width; x += 20) {
            const y = 265 + Math.sin(x * 0.02 + t * 10) * 18;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.font = '700 22px sans-serif';
          ctx.fillText('STUDIO SAMPLE REEL', 32, 52);
          ctx.fillStyle = '#cbd5e1';
          ctx.font = '600 15px monospace';
          ctx.fillText(`TIMECODE ${(elapsed / 1000).toFixed(2)}s / 5.50s`, 32, 80);

          if (elapsed < totalMs) {
            requestAnimationFrame(drawFrame);
          } else {
            resolve();
          }
        };
        requestAnimationFrame(drawFrame);
      });

      recorder.stop();
      stream.getTracks().forEach((tr) => tr.stop());
      const blob = await donePromise;
      const objUrl = URL.createObjectURL(blob);
      replaceActiveVideoUrl(objUrl, 'Demo Studio Reel (5.5s)');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate demo video.');
    } finally {
      setLoadingLink(false);
      setLoadProgressText('');
    }
  };

  useEffect(() => {
    if (sourceKind === 'blob' && playerRef.current) {
      playerRef.current.playbackRate = playbackRate;
    } else if (sourceKind === 'youtube' && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.setPlaybackRate?.(playbackRate);
      } catch {
        // ignore
      }
    }
  }, [playbackRate, videoUrl, sourceKind]);

  useEffect(() => {
    if (sourceKind === 'blob' && playerRef.current) {
      playerRef.current.muted = muteAudio;
    } else if (sourceKind === 'youtube' && ytPlayerRef.current) {
      try {
        if (muteAudio) ytPlayerRef.current.mute?.();
        else ytPlayerRef.current.unMute?.();
      } catch {
        // ignore
      }
    }
  }, [muteAudio, videoUrl, sourceKind]);

  const handleLoadedMetadata = () => {
    const vid = playerRef.current;
    if (!vid) return;
    const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
    setDuration(dur);
    setTrimStart(0);
    setTrimEnd(dur);
  };

  const handleTimeUpdate = () => {
    const vid = playerRef.current;
    if (!vid) return;
    const now = vid.currentTime;
    setCurrentTime(now);
    if (loopTrim && trimEnd > trimStart && now >= trimEnd) {
      vid.currentTime = trimStart;
      if (isPlaying) {
        vid.play().catch(() => undefined);
      }
    }
  };

  const seekTo = (sec: number) => {
    setCurrentTime(sec);
    if (sourceKind === 'blob' && playerRef.current) {
      playerRef.current.currentTime = sec;
    } else if (sourceKind === 'youtube' && ytPlayerRef.current) {
      ytPlayerRef.current.seekTo?.(sec, true);
    }
  };

  const togglePlayPause = () => {
    if (sourceKind === 'youtube' && ytPlayerRef.current) {
      const st = ytPlayerRef.current.getPlayerState?.();
      if (st === 1) {
        ytPlayerRef.current.pauseVideo?.();
        setIsPlaying(false);
      } else {
        if (currentTime < trimStart || (trimEnd > trimStart && currentTime >= trimEnd)) {
          ytPlayerRef.current.seekTo?.(trimStart, true);
        }
        ytPlayerRef.current.playVideo?.();
        setIsPlaying(true);
      }
      return;
    }

    const vid = playerRef.current;
    if (!vid || !videoUrl) return;
    if (vid.paused) {
      if (vid.currentTime < trimStart || (trimEnd > trimStart && vid.currentTime >= trimEnd)) {
        vid.currentTime = trimStart;
      }
      vid.play().catch(() => undefined);
      setIsPlaying(true);
    } else {
      vid.pause();
      setIsPlaying(false);
    }
  };

  const handlePlayTrim = () => {
    if (sourceKind === 'youtube' && ytPlayerRef.current) {
      ytPlayerRef.current.seekTo?.(trimStart, true);
      ytPlayerRef.current.playVideo?.();
      setIsPlaying(true);
      return;
    }
    if (playerRef.current) {
      playerRef.current.currentTime = trimStart;
      playerRef.current.play().catch(() => undefined);
      setIsPlaying(true);
    }
  };

  const handleSnapFrame = () => {
    if (sourceKind !== 'blob') return;
    const vid = playerRef.current;
    if (!vid || !vid.videoWidth || !vid.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = vid.videoWidth;
    canvas.height = vid.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%)${
      grayscale ? ' grayscale(100%)' : ''
    }`;
    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
    if (overlayText.trim()) {
      ctx.filter = 'none';
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.fillRect(24, canvas.height - 72, canvas.width - 48, 44);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(overlayText.trim(), canvas.width / 2, canvas.height - 42);
    }
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `frame_${Math.round(vid.currentTime * 10) / 10}s.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  };

  const pushSavedClip = (newClip: ExtractedClip) => {
    setClips((prev) => {
      const updated = [newClip, ...prev];
      while (updated.length > MAX_SAVED_CLIPS) {
        const removed = updated.pop();
        if (removed && removed.kind === 'webm') URL.revokeObjectURL(removed.url);
      }
      return updated;
    });
    if (newClip.kind === 'webm') setPreviewClipId(newClip.id);
  };

  const handleSaveYouTubeBookmark = () => {
    if (!youtubeInfo) return;
    const startSec = Math.max(0, Math.floor(trimStart));
    const endSec = Math.max(startSec + 1, Math.round(trimEnd || duration || startSec + 15));
    const url = `https://www.youtube.com/watch?v=${youtubeInfo.videoId}&t=${startSec}s`;
    pushSavedClip({
      id: `yt_${Date.now()}`,
      title: `YT Clip: ${youtubeInfo.title.slice(0, 26)} (${formatTime(startSec)} - ${formatTime(endSec)})`,
      url,
      mimeType: 'text/html',
      kind: 'youtube_bookmark',
      startSec,
      endSec,
      durationSec: Math.round((endSec - startSec) * 10) / 10,
      sizeBytes: 0,
      aspect: aspectPreset,
      createdAt: new Date().toLocaleTimeString(),
    });
  };

  const handleCaptureYouTubeClip = async () => {
    if (!youtubeInfo || !ytPlayerRef.current) return;
    if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg(
        'Live tab clip recording requires desktop Chrome/Edge screen capture. Use "Save Trim Bookmark" below on mobile.'
      );
      return;
    }

    const startSec = Math.max(0, trimStart);
    const endSec = Math.max(startSec + 1, trimEnd || Math.min(duration || 30, startSec + 15));
    const spanSec = Math.min(90, Math.max(1, (endSec - startSec) / playbackRate));

    setExtracting(true);
    setExtractProgressPct(0);
    setErrorMsg('');

    let displayStream: MediaStream | null = null;
    let timerId = 0;

    try {
      displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: !muteAudio,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        preferCurrentTab: true,
      } as DisplayMediaStreamOptions);

      // Crop specifically to the video player frame if Chrome Region Capture is supported
      const videoTrack = displayStream.getVideoTracks()[0];
      if (
        videoTrack &&
        ytWrapRef.current &&
        window.CropTarget?.fromElement &&
        'cropTo' in videoTrack
      ) {
        try {
          const cropTarget = await window.CropTarget.fromElement(ytWrapRef.current);
          await (videoTrack as MediaStreamTrack & { cropTo: (t: unknown) => Promise<void> }).cropTo(
            cropTarget
          );
        } catch {
          // Proceed with full tab stream if cropTo is unsupported
        }
      }

      const mimeType = pickSupportedRecorderMime();
      const recorder = new MediaRecorder(displayStream, { mimeType });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      });

      ytPlayerRef.current.seekTo(startSec, true);
      ytPlayerRef.current.playVideo();
      recorder.start(150);

      const startedAt = Date.now();
      await new Promise<void>((resolve) => {
        timerId = window.setInterval(() => {
          const elapsedSec = (Date.now() - startedAt) / 1000;
          setExtractProgressPct(Math.min(100, Math.round((elapsedSec / spanSec) * 100)));
          if (elapsedSec >= spanSec || displayStream?.getVideoTracks()[0]?.readyState === 'ended') {
            window.clearInterval(timerId);
            resolve();
          }
        }, 120);
      });

      if (recorder.state !== 'inactive') recorder.stop();
      ytPlayerRef.current.pauseVideo();
      const clipBlob = await donePromise;
      const clipUrl = URL.createObjectURL(clipBlob);

      pushSavedClip({
        id: `clip_${Date.now()}`,
        title: `YT Capture (${formatTime(startSec)} - ${formatTime(endSec)})`,
        url: clipUrl,
        mimeType,
        kind: 'webm',
        startSec,
        endSec,
        durationSec: Math.round(spanSec * 10) / 10,
        sizeBytes: clipBlob.size,
        aspect: aspectPreset,
        createdAt: new Date().toLocaleTimeString(),
      });
    } catch (err) {
      if ((err as Error)?.name !== 'NotAllowedError') {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to capture YouTube clip.');
      }
    } finally {
      if (timerId) window.clearInterval(timerId);
      displayStream?.getTracks().forEach((t) => t.stop());
      setExtracting(false);
      setExtractProgressPct(0);
    }
  };

  const handleExtractClip = async () => {
    if (sourceKind === 'youtube') {
      await handleCaptureYouTubeClip();
      return;
    }

    if (!videoUrl) {
      setErrorMsg('Load a video from a link or file first.');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      setErrorMsg('Clip extraction requires MediaRecorder support in your browser.');
      return;
    }
    const startSec = Math.max(0, trimStart);
    const endSec = Math.max(startSec + 0.3, Math.min(duration || trimEnd, trimEnd || duration));
    if (endSec - startSec < 0.3) {
      setErrorMsg('Select at least 0.3 seconds between Start and End points.');
      return;
    }

    setExtracting(true);
    setExtractProgressPct(0);
    setErrorMsg('');

    let cancelled = false;
    let hiddenVideo: HTMLVideoElement | null = null;
    let recorder: MediaRecorder | null = null;
    let audioCtx: AudioContext | null = null;
    let canvasStream: MediaStream | null = null;
    let rafId = 0;

    const cleanup = () => {
      if (rafId) cancelAnimationFrame(rafId);
      try {
        if (recorder && recorder.state !== 'inactive') recorder.stop();
      } catch {
        // ignore
      }
      canvasStream?.getTracks().forEach((t) => t.stop());
      if (hiddenVideo) {
        hiddenVideo.pause();
        hiddenVideo.removeAttribute('src');
        hiddenVideo.load();
      }
      audioCtx?.close().catch(() => undefined);
    };

    extractAbortRef.current = {
      cancel: () => {
        cancelled = true;
        cleanup();
      },
    };

    try {
      hiddenVideo = document.createElement('video');
      hiddenVideo.src = videoUrl;
      hiddenVideo.crossOrigin = 'anonymous';
      hiddenVideo.playsInline = true;
      hiddenVideo.playbackRate = playbackRate;
      hiddenVideo.muted = true;

      await new Promise<void>((resolve, reject) => {
        if (!hiddenVideo) return reject(new Error('Video element closed'));
        hiddenVideo.onloadedmetadata = () => resolve();
        hiddenVideo.onerror = () => reject(new Error('Could not decode video stream for clipping.'));
      });
      if (cancelled) return;

      const srcW = hiddenVideo.videoWidth || 640;
      const srcH = hiddenVideo.videoHeight || 360;

      let outW = srcW;
      let outH = srcH;
      if (aspectPreset === '16:9') {
        outW = 854;
        outH = 480;
      } else if (aspectPreset === '9:16') {
        outW = 480;
        outH = 854;
      } else if (aspectPreset === '1:1') {
        outW = 640;
        outH = 640;
      } else {
        const maxSide = 854;
        const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
        outW = Math.max(2, Math.round((srcW * scale) / 2) * 2);
        outH = Math.max(2, Math.round((srcH * scale) / 2) * 2);
      }

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Unable to initialize export canvas.');

      await new Promise<void>((resolve) => {
        if (!hiddenVideo) return resolve();
        hiddenVideo.onseeked = () => resolve();
        hiddenVideo.currentTime = startSec;
      });
      if (cancelled) return;

      canvasStream = canvas.captureStream(30);
      if (!muteAudio) {
        try {
          audioCtx = new AudioContext();
          const sourceNode = audioCtx.createMediaElementSource(hiddenVideo);
          const destNode = audioCtx.createMediaStreamDestination();
          sourceNode.connect(destNode);
          hiddenVideo.muted = false;
          for (const audioTrack of destNode.stream.getAudioTracks()) {
            canvasStream.addTrack(audioTrack);
          }
        } catch {
          hiddenVideo.muted = true;
        }
      }

      const mimeType = pickSupportedRecorderMime();
      recorder = new MediaRecorder(canvasStream, { mimeType, videoBitsPerSecond: 2_200_000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const finishPromise = new Promise<Blob>((resolve) => {
        recorder!.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      });

      const drawCropCover = () => {
        if (!hiddenVideo || cancelled) return;
        ctx.clearRect(0, 0, outW, outH);
        ctx.save();
        ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%)${
          grayscale ? ' grayscale(100%)' : ''
        }`;

        const srcAspect = srcW / srcH;
        const dstAspect = outW / outH;
        let sx = 0;
        let sy = 0;
        let sw = srcW;
        let sh = srcH;
        if (srcAspect > dstAspect) {
          sw = srcH * dstAspect;
          sx = (srcW - sw) / 2;
        } else if (srcAspect < dstAspect) {
          sh = srcW / dstAspect;
          sy = (srcH - sh) / 2;
        }
        ctx.drawImage(hiddenVideo, sx, sy, sw, sh, 0, 0, outW, outH);
        ctx.restore();

        if (overlayText.trim()) {
          ctx.save();
          ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
          const padY = Math.round(outH * 0.08);
          ctx.fillRect(16, outH - padY - 36, outW - 32, 36);
          ctx.fillStyle = '#ffffff';
          ctx.font = '700 18px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(overlayText.trim().slice(0, 60), outW / 2, outH - padY - 12);
          ctx.restore();
        }
      };

      recorder.start(150);
      await hiddenVideo.play();

      await new Promise<void>((resolve) => {
        const step = () => {
          if (cancelled || !hiddenVideo) {
            resolve();
            return;
          }
          drawCropCover();
          const span = Math.max(0.1, endSec - startSec);
          const pct = Math.min(100, Math.max(0, Math.round(((hiddenVideo.currentTime - startSec) / span) * 100)));
          setExtractProgressPct(pct);

          if (hiddenVideo.currentTime >= endSec || hiddenVideo.ended) {
            resolve();
            return;
          }
          rafId = requestAnimationFrame(step);
        };
        rafId = requestAnimationFrame(step);
      });

      if (!cancelled) {
        if (recorder.state !== 'inactive') recorder.stop();
        const clipBlob = await finishPromise;
        const clipUrl = URL.createObjectURL(clipBlob);
        pushSavedClip({
          id: `clip_${Date.now()}`,
          title: `Clip ${clipsRef.current.length + 1} (${formatTime(startSec)} - ${formatTime(endSec)})`,
          url: clipUrl,
          mimeType,
          kind: 'webm',
          startSec,
          endSec,
          durationSec: Math.round(((endSec - startSec) / playbackRate) * 10) / 10,
          sizeBytes: clipBlob.size,
          aspect: aspectPreset,
          createdAt: new Date().toLocaleTimeString(),
        });
      }
    } catch (err) {
      if (!cancelled) {
        setErrorMsg(err instanceof Error ? err.message : 'Clip extraction failed.');
      }
    } finally {
      cleanup();
      extractAbortRef.current = null;
      setExtracting(false);
      setExtractProgressPct(0);
    }
  };

  const removeClip = (clipId: string) => {
    setClips((prev) => {
      const target = prev.find((c) => c.id === clipId);
      if (target && target.kind === 'webm') URL.revokeObjectURL(target.url);
      return prev.filter((c) => c.id !== clipId);
    });
    if (previewClipId === clipId) setPreviewClipId(null);
  };

  const previewClip = clips.find((c) => c.id === previewClipId && c.kind === 'webm') || null;
  const videoFilterStyle = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%)${
    grayscale ? ' grayscale(100%)' : ''
  }`;

  const hasLoadedVideo = sourceKind === 'blob' || sourceKind === 'youtube';
  const trimStartPct = duration > 0 ? (trimStart / duration) * 100 : 0;
  const trimEndPct = duration > 0 ? (trimEnd / duration) * 100 : 100;

  return (
    <div className="space-y-5">
      {/* Source Bar: Paste YouTube or Video URL + Local File Upload + Generate Sample */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center">
              <Film className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Video &amp; Clip Extractor</h2>
              <p className="text-xs text-slate-500">
                Supports YouTube links, direct MP4/WebM links, or local video files with timeline trimming.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="cursor-pointer px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5" />
              Upload Video
              <input
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(e) => {
                  handleLocalFileUpload(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
            <button
              type="button"
              disabled={loadingLink || extracting}
              onClick={handleGenerateDemoVideo}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100 disabled:opacity-50 flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Sample Reel
            </button>
          </div>
        </div>

        <form onSubmit={handleLoadFromLink} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="url"
              value={linkInput}
              onChange={(e) => setLinkInput(e.target.value)}
              placeholder="Paste YouTube link (youtube.com / youtu.be / Shorts) or MP4/WebM URL..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <button
            type="submit"
            disabled={loadingLink || extracting}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            {loadingLink ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            {loadingLink ? loadProgressText || 'Loading...' : 'Load Link'}
          </button>
        </form>

        {sourceKind === 'youtube' && youtubeInfo && (
          <div className="px-3.5 py-2 rounded-lg bg-red-50/70 border border-red-200 text-xs text-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Youtube className="w-4 h-4 text-red-600 shrink-0" />
              <span>
                YouTube Player Mode active for <strong>{youtubeInfo.title}</strong> — set Start &amp; End points to loop, record clip, or save trim bookmarks.
              </span>
            </div>
            <a
              href={youtubeInfo.watchUrl}
              target="_blank"
              rel="noreferrer"
              className="text-red-700 font-semibold hover:underline inline-flex items-center gap-1"
            >
              Open on YouTube <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}

        {errorMsg && (
          <div className="px-3.5 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
            {errorMsg}
          </div>
        )}
      </div>

      {/* Main Studio Grid */}
      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Left: Video Player & Timeline Trim Controls */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-700 truncate max-w-[420px]">
              Source: <span className="text-slate-900">{sourceLabel}</span>
            </span>
            <span className="font-mono text-slate-600">
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>
          </div>

          <div
            ref={ytWrapRef}
            className="relative bg-slate-950 rounded-xl overflow-hidden aspect-video flex items-center justify-center border border-slate-800"
          >
            {sourceKind === 'youtube' ? (
              <>
                <div
                  ref={ytHostRef}
                  style={{ filter: videoFilterStyle }}
                  className="w-full h-full"
                />
                {overlayText.trim() && (
                  <div className="pointer-events-none absolute bottom-12 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded bg-slate-900/80 text-white text-xs sm:text-sm font-bold tracking-wide">
                    {overlayText.trim()}
                  </div>
                )}
              </>
            ) : sourceKind === 'blob' && videoUrl ? (
              <>
                <video
                  ref={playerRef}
                  src={videoUrl}
                  playsInline
                  onLoadedMetadata={handleLoadedMetadata}
                  onTimeUpdate={handleTimeUpdate}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onEnded={() => setIsPlaying(false)}
                  style={{ filter: videoFilterStyle }}
                  className="max-w-full max-h-full object-contain"
                />
                {overlayText.trim() && (
                  <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded bg-slate-900/75 text-white text-xs sm:text-sm font-bold tracking-wide">
                    {overlayText.trim()}
                  </div>
                )}
              </>
            ) : (
              <div className="text-center px-6 py-12 space-y-2">
                <Film className="w-10 h-10 text-slate-600 mx-auto" />
                <div className="text-sm font-semibold text-slate-200">
                  Paste a YouTube Link, Direct Video Link, or Upload a File
                </div>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  Load any YouTube video, MP4/WebM link, local file, or click Sample Reel to trim and
                  extract clips.
                </p>
              </div>
            )}
          </div>

          {/* Transport + Scrubber */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!hasLoadedVideo}
                  onClick={togglePlayPause}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 flex items-center gap-1.5"
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {isPlaying ? 'Pause' : 'Play'}
                </button>
                <button
                  type="button"
                  disabled={!hasLoadedVideo}
                  onClick={handlePlayTrim}
                  className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40"
                >
                  Play Trim
                </button>
                {sourceKind === 'blob' && (
                  <button
                    type="button"
                    disabled={!videoUrl}
                    onClick={handleSnapFrame}
                    className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 flex items-center gap-1.5"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Snap Frame
                  </button>
                )}
              </div>

              <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={loopTrim}
                  onChange={(e) => setLoopTrim(e.target.checked)}
                />
                Loop Selected Trim
              </label>
            </div>

            {/* Playhead Slider */}
            <div className="space-y-1">
              <div className="relative h-2 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="absolute top-0 bottom-0 bg-blue-600/30"
                  style={{
                    left: `${trimStartPct}%`,
                    width: `${Math.max(0, trimEndPct - trimStartPct)}%`,
                  }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={duration || 1}
                step={0.1}
                disabled={!hasLoadedVideo || duration <= 0}
                value={currentTime}
                onChange={(e) => seekTo(Number(e.target.value))}
                className="w-full"
              />
            </div>

            {/* Start / End Trim Range */}
            <div className="grid sm:grid-cols-2 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">Clip Start</span>
                  <span className="font-mono font-bold text-slate-900">{formatTime(trimStart)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, trimEnd - 0.3)}
                  step={0.1}
                  disabled={!hasLoadedVideo || duration <= 0}
                  value={trimStart}
                  onChange={(e) => {
                    const nextStart = Number(e.target.value);
                    setTrimStart(nextStart);
                    seekTo(nextStart);
                  }}
                  className="w-full"
                />
                <button
                  type="button"
                  disabled={!hasLoadedVideo}
                  onClick={() => setTrimStart(Math.min(currentTime, Math.max(0, trimEnd - 0.3)))}
                  className="text-[11px] font-semibold text-blue-700 hover:underline disabled:opacity-40"
                >
                  Set Start = Current ({formatTime(currentTime)})
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">Clip End</span>
                  <span className="font-mono font-bold text-slate-900">{formatTime(trimEnd)}</span>
                </div>
                <input
                  type="range"
                  min={Math.min(duration || 1, trimStart + 0.3)}
                  max={duration || 1}
                  step={0.1}
                  disabled={!hasLoadedVideo || duration <= 0}
                  value={trimEnd}
                  onChange={(e) => setTrimEnd(Number(e.target.value))}
                  className="w-full"
                />
                <button
                  type="button"
                  disabled={!hasLoadedVideo}
                  onClick={() =>
                    setTrimEnd(Math.max(currentTime, Math.min(duration || currentTime + 1, trimStart + 0.3)))
                  }
                  className="text-[11px] font-semibold text-blue-700 hover:underline disabled:opacity-40"
                >
                  Set End = Current ({formatTime(currentTime)})
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Color, Speed, Crop & Extract Clip Controls */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Clip Adjustments</h3>
              <span className="text-xs font-mono text-slate-600">
                Len: {formatTime(Math.max(0, trimEnd - trimStart))}
              </span>
            </div>

            {/* Aspect Ratio Crop */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Output Frame Aspect
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {(['original', '16:9', '9:16', '1:1'] as AspectPreset[]).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAspectPreset(preset)}
                    className={`py-1.5 text-xs font-semibold rounded-lg border ${
                      aspectPreset === preset
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {preset === 'original' ? 'Orig' : preset}
                  </button>
                ))}
              </div>
            </div>

            {/* Speed */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Clip Speed ({playbackRate}x)
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {[0.5, 0.75, 1, 1.5, 2].map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setPlaybackRate(spd)}
                    className={`py-1.5 text-xs font-mono font-semibold rounded-lg border ${
                      playbackRate === spd
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>

            {/* Filters */}
            <div className="space-y-2.5">
              <div>
                <div className="flex justify-between text-xs mb-0.5">
                  <span className="text-slate-600 flex items-center gap-1">
                    <Sun className="w-3.5 h-3.5" /> Brightness
                  </span>
                  <span className="font-mono">{brightness}%</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={160}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="w-full"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs mb-0.5">
                  <span className="text-slate-600 flex items-center gap-1">
                    <Contrast className="w-3.5 h-3.5" /> Contrast
                  </span>
                  <span className="font-mono">{contrast}%</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={160}
                  value={contrast}
                  onChange={(e) => setContrast(Number(e.target.value))}
                  className="w-full"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs mb-0.5">
                  <span className="text-slate-600">Color Saturation</span>
                  <span className="font-mono">{saturate}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={200}
                  value={saturate}
                  onChange={(e) => setSaturate(Number(e.target.value))}
                  className="w-full"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Overlay Title / Watermark
              </label>
              <input
                type="text"
                value={overlayText}
                onChange={(e) => setOverlayText(e.target.value)}
                maxLength={60}
                placeholder="Optional overlay caption..."
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setGrayscale((g) => !g)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border ${
                  grayscale
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                B&amp;W Look
              </button>
              <button
                type="button"
                onClick={() => setMuteAudio((m) => !m)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border flex items-center gap-1 ${
                  muteAudio
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {muteAudio ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                {muteAudio ? 'Audio Muted' : 'Keep Audio'}
              </button>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={!hasLoadedVideo || extracting || loadingLink}
                onClick={handleExtractClip}
                className="w-full py-2.5 px-4 text-xs font-bold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {extracting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {sourceKind === 'youtube' ? 'Recording Player' : 'Extracting Clip'} ({extractProgressPct}%)...
                  </>
                ) : sourceKind === 'youtube' ? (
                  <>
                    <Video className="w-4 h-4" />
                    Record YouTube Trim Clip
                  </>
                ) : (
                  <>
                    <Scissors className="w-4 h-4" />
                    Extract &amp; Save Clip
                  </>
                )}
              </button>

              {sourceKind === 'youtube' && (
                <button
                  type="button"
                  disabled={!youtubeInfo}
                  onClick={handleSaveYouTubeBookmark}
                  className="w-full py-2 px-4 text-xs font-semibold rounded-lg border border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100 flex items-center justify-center gap-1.5"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  Save YouTube Trim Bookmark ({formatTime(trimStart)} - {formatTime(trimEnd)})
                </button>
              )}
            </div>
          </div>

          {/* Extracted Clips List */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Extracted Clips ({clips.length})
              </h3>
              {clips.length > 0 && (
                <span className="text-[11px] text-slate-500">Ready to play &amp; export</span>
              )}
            </div>

            {previewClip && (
              <div className="rounded-lg overflow-hidden bg-slate-950 border border-slate-800 space-y-1 p-2">
                <div className="text-[11px] font-semibold text-emerald-300 flex items-center gap-1.5 px-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Playing {previewClip.title}
                </div>
                <video
                  key={previewClip.id}
                  src={previewClip.url}
                  controls
                  autoPlay
                  playsInline
                  className="w-full max-h-44 rounded bg-black"
                />
              </div>
            )}

            {clips.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">
                No clips extracted yet. Set Start and End points, then extract or save a clip.
              </p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {clips.map((clip) => (
                  <div
                    key={clip.id}
                    className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 ${
                      previewClipId === clip.id
                        ? 'border-blue-500 bg-blue-50/50'
                        : 'border-slate-200 bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {clip.title}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {clip.durationSec}s · {clip.aspect} · {formatBytes(clip.sizeBytes)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {clip.kind === 'webm' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setPreviewClipId(clip.id)}
                            className="px-2.5 py-1 text-[11px] font-semibold rounded bg-slate-900 text-white hover:bg-slate-800"
                          >
                            Play
                          </button>
                          <a
                            href={clip.url}
                            download={`${clip.title.replace(/[^a-z0-9_-]+/gi, '_')}.webm`}
                            className="p-1.5 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                            title="Download Clip"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setTrimStart(clip.startSec);
                              setTrimEnd(clip.endSec);
                              seekTo(clip.startSec);
                              ytPlayerRef.current?.playVideo?.();
                            }}
                            className="px-2.5 py-1 text-[11px] font-semibold rounded bg-red-600 text-white hover:bg-red-700"
                          >
                            Jump
                          </button>
                          <a
                            href={clip.url}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1.5 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                            title="Open on YouTube"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => removeClip(clip.id)}
                        className="p-1.5 rounded border border-slate-200 bg-white text-slate-500 hover:text-red-600 hover:bg-red-50"
                        title="Delete Clip"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
