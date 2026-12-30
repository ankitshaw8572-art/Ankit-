import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Aperture,
  ArrowLeft,
  Contrast,
  Film,
  Gamepad2,
  Image as ImageIcon,
  Maximize2,
  Printer,
  RotateCw,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Upload,
  Wand2,
} from 'lucide-react';
import type { PublicUser } from '../../shared/types.ts';
import { CasualArcadeGames } from './CasualArcadeGames.tsx';
import { PhotoshopWheelCanvas } from './PhotoshopWheelCanvas.tsx';
import { PromptVideoCreator } from './PromptVideoCreator.tsx';
import { VideoClipEditor } from './VideoClipEditor.tsx';

interface QuickNormalModeViewProps {
  currentUser: PublicUser;
  previousSectionLabel: string;
  lastSavedAt: string;
  initialDraft: string;
  saving: boolean;
  errorMessage: string;
  onSaveDraft: (draft: string) => Promise<void>;
  onExitNormalMode: () => void;
  onLogout: () => void;
}

interface SamplePhoto {
  id: string;
  label: string;
  dataUrl: string;
}

function buildSamplePhotos(): SamplePhoto[] {
  if (typeof document === 'undefined') return [];

  const renderToUrl = (draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) => {
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = 360;
    const ctx = c.getContext('2d');
    if (ctx) draw(ctx, c.width, c.height);
    return c.toDataURL('image/png');
  };

  const landscape = renderToUrl((ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.65);
    sky.addColorStop(0, '#1d4ed8');
    sky.addColorStop(0.6, '#60a5fa');
    sky.addColorStop(1, '#fde68a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(360, 95, 42, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(0, 260);
    ctx.lineTo(130, 140);
    ctx.lineTo(255, 250);
    ctx.lineTo(370, 155);
    ctx.lineTo(w, 255);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#15803d';
    ctx.fillRect(0, 265, w, h - 265);
  });

  const portrait = renderToUrl((ctx, w, h) => {
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#e2e8f0');
    bg.addColorStop(1, '#cbd5e1');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(w / 2, 130, 56, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(w / 2, 134, 48, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(w / 2 - 15, 126, 4.5, 0, Math.PI * 2);
    ctx.arc(w / 2 + 15, 126, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(w / 2, 140, 16, 0.2, Math.PI - 0.2);
    ctx.stroke();

    ctx.fillStyle = '#1d4ed8';
    ctx.beginPath();
    ctx.moveTo(w / 2 - 110, h);
    ctx.quadraticCurveTo(w / 2, 195, w / 2 + 110, h);
    ctx.closePath();
    ctx.fill();
  });

  const botanical = renderToUrl((ctx, w, h) => {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 8;
    ctx.strokeRect(24, 24, w - 48, h - 48);

    ctx.strokeStyle = '#15803d';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(w / 2, h - 50);
    ctx.quadraticCurveTo(w / 2 + 10, 180, w / 2, 65);
    ctx.stroke();

    const leaves = [
      [w / 2, 130, -0.6],
      [w / 2, 155, 0.6],
      [w / 2, 200, -0.7],
      [w / 2, 225, 0.7],
    ];
    for (const [lx, ly, angle] of leaves) {
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(angle);
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.ellipse(38, 0, 42, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  });

  const geometric = renderToUrl((ctx, w, h) => {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.arc(165, 165, 90, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(210, 120, 175, 175);

    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(110, 295);
    ctx.lineTo(240, 85);
    ctx.lineTo(350, 295);
    ctx.closePath();
    ctx.fill();
  });

  return [
    { id: 'landscape', label: 'Mountain Sunset', dataUrl: landscape },
    { id: 'portrait', label: 'Passport Portrait', dataUrl: portrait },
    { id: 'botanical', label: 'Botanical Frame', dataUrl: botanical },
    { id: 'geometric', label: 'Color Poster', dataUrl: geometric },
  ];
}

function detectMobileOrTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const hasTouch = (navigator.maxTouchPoints || 0) > 0;
  const mobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent || ''
  );
  return mobileUa || (coarse && hasTouch) || window.innerWidth < 768;
}

export const QuickNormalModeView: React.FC<QuickNormalModeViewProps> = ({
  onExitNormalMode,
}) => {
  const [activeTab, setActiveTab] = useState<'wheel' | 'video' | 'ai_video' | 'print' | 'games'>(
    'wheel'
  );
  const [externalVideoReq, setExternalVideoReq] = useState<{
    url: string;
    label: string;
    nonce: number;
  } | null>(null);
  const [isMobileDevice, setIsMobileDevice] = useState<boolean>(() => detectMobileOrTouchDevice());

  const samplePhotos = useMemo(() => buildSamplePhotos(), []);
  const [selectedPhotoId, setSelectedPhotoId] = useState<string>('landscape');
  const [customPhoto, setCustomPhoto] = useState<SamplePhoto | null>(null);

  const [scalePct, setScalePct] = useState<number>(100);
  const [paperSize, setPaperSize] = useState<'a4_portrait' | 'a4_landscape' | '4x6' | 'passport_6'>(
    'a4_portrait'
  );
  const [rotationDeg, setRotationDeg] = useState<number>(0);
  const [brightness, setBrightness] = useState<number>(100);
  const [contrast, setContrast] = useState<number>(100);
  const [grayscale, setGrayscale] = useState<boolean>(false);
  const [showBorder, setShowBorder] = useState<boolean>(true);
  const [caption, setCaption] = useState<string>('Print Sheet — Layout Preview');
  const [copies, setCopies] = useState<number>(1);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const checkMobile = () => {
      setIsMobileDevice(detectMobileOrTouchDevice());
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  useEffect(() => {
    const prevTitle = document.title;
    document.title =
      activeTab === 'video'
        ? 'PixelWheel Studio — Video & Clip Editor'
        : 'PixelWheel Studio — Photo Canvas & Print';
    return () => {
      document.title = prevTitle;
    };
  }, [activeTab]);

  const activePhoto =
    customPhoto && selectedPhotoId === customPhoto.id
      ? customPhoto
      : samplePhotos.find((p) => p.id === selectedPhotoId) || samplePhotos[0];

  useEffect(() => {
    if (activeTab !== 'print' || !activePhoto || !previewCanvasRef.current) return;
    const canvas = previewCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const sheetDims =
      paperSize === 'a4_landscape'
        ? { w: 680, h: 480 }
        : paperSize === '4x6'
          ? { w: 540, h: 380 }
          : { w: 480, h: 640 };

    canvas.width = sheetDims.w;
    canvas.height = sheetDims.h;

    // White paper background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle print margin guides
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(18, 18, canvas.width - 36, canvas.height - 36);
    ctx.setLineDash([]);

    const img = new Image();
    img.onload = () => {
      ctx.save();
      ctx.filter = `brightness(${brightness}%) contrast(${contrast}%)${
        grayscale ? ' grayscale(100%)' : ''
      }`;

      if (paperSize === 'passport_6') {
        const cols = 2;
        const rows = 3;
        const cellW = 140 * (scalePct / 100);
        const cellH = 165 * (scalePct / 100);
        const gap = 22;
        const startX = (canvas.width - (cols * cellW + (cols - 1) * gap)) / 2;
        const startY = 48;

        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const x = startX + c * (cellW + gap);
            const y = startY + r * (cellH + gap);
            ctx.save();
            ctx.translate(x + cellW / 2, y + cellH / 2);
            ctx.rotate((rotationDeg * Math.PI) / 180);
            ctx.drawImage(img, -cellW / 2, -cellH / 2, cellW, cellH);
            if (showBorder) {
              ctx.strokeStyle = '#334155';
              ctx.lineWidth = 2;
              ctx.strokeRect(-cellW / 2, -cellH / 2, cellW, cellH);
            }
            ctx.restore();
          }
        }
      } else {
        const baseMaxW = canvas.width * 0.62;
        const baseMaxH = canvas.height * 0.56;
        const aspect = (img.width || 4) / (img.height || 3);
        let drawW = baseMaxW;
        let drawH = drawW / aspect;
        if (drawH > baseMaxH) {
          drawH = baseMaxH;
          drawW = drawH * aspect;
        }
        drawW *= scalePct / 100;
        drawH *= scalePct / 100;

        ctx.save();
        ctx.translate(canvas.width / 2, canvas.height / 2 - 14);
        ctx.rotate((rotationDeg * Math.PI) / 180);
        ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
        if (showBorder) {
          ctx.strokeStyle = '#1e293b';
          ctx.lineWidth = 3;
          ctx.strokeRect(-drawW / 2, -drawH / 2, drawW, drawH);
        }
        ctx.restore();
      }
      ctx.restore();

      if (caption.trim()) {
        ctx.fillStyle = '#334155';
        ctx.font = '600 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(caption.trim(), canvas.width / 2, canvas.height - 28);
      }
    };
    img.src = activePhoto.dataUrl;
  }, [
    activeTab,
    activePhoto,
    scalePct,
    paperSize,
    rotationDeg,
    brightness,
    contrast,
    grayscale,
    showBorder,
    caption,
  ]);

  const allChoices = customPhoto ? [customPhoto, ...samplePhotos] : samplePhotos;

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 font-sans flex flex-col">
      <header className="bg-white border-b border-slate-200 px-6 py-3.5">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center">
              <Printer className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900">PixelWheel Studio</div>
              <div className="text-[11px] text-slate-500">
                Photo Editor, Video Clip Studio, Print &amp; Games
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Toggle between Photo Editor, Video & Clip Editor, and AI Timed Video */}
            <div
              role="group"
              aria-label="Switch Editor Mode"
              className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200"
            >
              <button
                type="button"
                onClick={() => setActiveTab('wheel')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  activeTab === 'wheel'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                <Aperture className="w-3.5 h-3.5" />
                Photo Editor
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('video')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  activeTab === 'video'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                <Film className="w-3.5 h-3.5" />
                Video &amp; Clip Editor
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('ai_video')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  activeTab === 'ai_video'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                <Wand2 className="w-3.5 h-3.5" />
                AI Timed Video
              </button>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('print')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'print'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              Print Layout
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('games')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'games'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Gamepad2 className="w-3.5 h-3.5" />
              Games (4)
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1360px] w-full mx-auto p-5">
        {activeTab === 'wheel' ? (
          <PhotoshopWheelCanvas samplePhotos={samplePhotos} />
        ) : activeTab === 'video' ? (
          <VideoClipEditor externalVideoRequest={externalVideoReq} />
        ) : activeTab === 'ai_video' ? (
          <PromptVideoCreator
            onSendToClipEditor={(url, label) => {
              setExternalVideoReq({ url, label, nonce: Date.now() });
              setActiveTab('video');
            }}
          />
        ) : activeTab === 'print' ? (
          <div className="space-y-5">
            {/* Top Sample Photo Strip + Print Action */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-xs font-semibold text-slate-600 mr-1">Sample Photos:</span>
                {allChoices.map((photo) => (
                  <button
                    key={photo.id}
                    type="button"
                    onClick={() => setSelectedPhotoId(photo.id)}
                    className={`flex items-center gap-2 p-1.5 pr-3 rounded-lg border text-xs transition-colors ${
                      activePhoto?.id === photo.id
                        ? 'border-blue-600 bg-blue-50 text-blue-800 font-semibold'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <img
                      src={photo.dataUrl}
                      alt={photo.label}
                      className="w-9 h-7 object-cover rounded"
                    />
                    <span>{photo.label}</span>
                  </button>
                ))}
                <label className="cursor-pointer px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white hover:bg-slate-50 flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" />
                  Load Photo
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        const uploaded: SamplePhoto = {
                          id: 'custom_upload',
                          label: file.name.slice(0, 16),
                          dataUrl: String(reader.result),
                        };
                        setCustomPhoto(uploaded);
                        setSelectedPhotoId(uploaded.id);
                      };
                      reader.readAsDataURL(file);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {/* Intentionally inert Print button per user preference */}
              <button
                type="button"
                onClick={(e) => e.preventDefault()}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                Print ({copies} {copies === 1 ? 'Copy' : 'Copies'})
              </button>
            </div>

            <div className="grid lg:grid-cols-3 gap-6 items-start">
              {/* Photo Resize & Adjustment Controls */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <SlidersHorizontal className="w-4 h-4" />
                  Photo Size &amp; Page Setup
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-600 flex items-center gap-1">
                      <Maximize2 className="w-3.5 h-3.5" />
                      Photo Size (Small / Large)
                    </span>
                    <span className="font-mono font-bold">{scalePct}%</span>
                  </div>
                  <input
                    type="range"
                    min={25}
                    max={180}
                    value={scalePct}
                    onChange={(e) => setScalePct(Number(e.target.value))}
                    className="w-full"
                  />
                  <div className="grid grid-cols-4 gap-1.5 text-[11px]">
                    {[
                      { label: 'Small', val: 50 },
                      { label: 'Medium', val: 100 },
                      { label: 'Large', val: 140 },
                      { label: 'XL', val: 175 },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setScalePct(preset.val)}
                        className={`py-1 rounded border ${
                          scalePct === preset.val
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Paper Format
                    </label>
                    <select
                      value={paperSize}
                      onChange={(e) =>
                        setPaperSize(
                          e.target.value as 'a4_portrait' | 'a4_landscape' | '4x6' | 'passport_6'
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
                    >
                      <option value="a4_portrait">A4 Portrait</option>
                      <option value="a4_landscape">A4 Landscape</option>
                      <option value="4x6">4x6 Photo Sheet</option>
                      <option value="passport_6">Passport 6-Up Grid</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Copies
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={copies}
                      onChange={(e) => setCopies(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-600 flex items-center gap-1">
                      <Sun className="w-3.5 h-3.5" /> Brightness
                    </span>
                    <span className="font-mono">{brightness}%</span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={140}
                    value={brightness}
                    onChange={(e) => setBrightness(Number(e.target.value))}
                    className="w-full"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-600 flex items-center gap-1">
                      <Contrast className="w-3.5 h-3.5" /> Contrast
                    </span>
                    <span className="font-mono">{contrast}%</span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={140}
                    value={contrast}
                    onChange={(e) => setContrast(Number(e.target.value))}
                    className="w-full"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Sheet Footer Label
                  </label>
                  <input
                    type="text"
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    placeholder="Enter footer label..."
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
                  />
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setRotationDeg((r) => (r + 90) % 360)}
                    className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 hover:bg-slate-50 flex items-center gap-1"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    Rotate ({rotationDeg}°)
                  </button>
                  <button
                    type="button"
                    onClick={() => setGrayscale(!grayscale)}
                    className={`px-3 py-1.5 text-xs rounded-lg border ${
                      grayscale
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    B&amp;W Mode
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBorder(!showBorder)}
                    className={`px-3 py-1.5 text-xs rounded-lg border ${
                      showBorder
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    Frame Border
                  </button>
                </div>
              </div>

              {/* Live Print Sheet Preview */}
              <div className="lg:col-span-2 bg-slate-200/70 border border-slate-300 rounded-xl p-6 flex flex-col items-center justify-center min-h-[460px]">
                <canvas
                  ref={previewCanvasRef}
                  className="max-w-full h-auto rounded shadow-md bg-white"
                />
              </div>
            </div>
          </div>
        ) : (
          <CasualArcadeGames />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white px-6 py-2.5 text-[11px] text-slate-400 flex items-center justify-between">
        <span>PrintLayout Studio · Local Canvas Renderer</span>
        <span
          onDoubleClick={onExitNormalMode}
          className="select-none cursor-default"
        >
          Print Spooler v2.4 · Ready
        </span>
      </footer>

      {isMobileDevice && (
        <div className="bg-slate-900 border-t border-slate-800 px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <Smartphone className="w-4 h-4 text-blue-400 shrink-0" />
            <span>Mobile Mode</span>
          </div>
          <button
            type="button"
            onClick={onExitNormalMode}
            className="px-4 py-2 text-xs font-bold rounded-lg bg-blue-600 text-white hover:bg-blue-500 active:bg-blue-700 flex items-center gap-1.5 shadow-sm"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Switch Back to Main Portal
          </button>
        </div>
      )}
    </div>
  );
};
