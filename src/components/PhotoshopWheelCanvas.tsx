import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Aperture,
  Brush,
  Circle,
  Download,
  Eraser,
  FlipHorizontal,
  Image as ImageIcon,
  Minus,
  MousePointer,
  Pipette,
  Plus,
  Printer,
  Redo2,
  RotateCcw,
  RotateCw,
  Square,
  Type,
  Undo2,
  Upload,
} from 'lucide-react';

export interface StudioSamplePhoto {
  id: string;
  label: string;
  dataUrl: string;
}

type CanvasTool = 'pan' | 'brush' | 'eraser' | 'line' | 'rect' | 'circle' | 'text' | 'eyedropper';
type DialMetric = 'brightness' | 'contrast' | 'saturate' | 'hue' | 'blur' | 'vignette' | 'rotation';

interface Point {
  x: number;
  y: number;
}

type DrawAction =
  | {
      kind: 'stroke';
      tool: 'brush' | 'eraser';
      color: string;
      size: number;
      opacity: number;
      points: Point[];
    }
  | {
      kind: 'shape';
      shape: 'line' | 'rect' | 'circle';
      color: string;
      size: number;
      opacity: number;
      start: Point;
      end: Point;
    }
  | {
      kind: 'text';
      text: string;
      color: string;
      size: number;
      opacity: number;
      pos: Point;
    };

interface Adjustments {
  brightness: number;
  contrast: number;
  saturate: number;
  hue: number;
  blur: number;
  vignette: number;
  rotation: number;
  flipH: boolean;
  grayscale: boolean;
  sepia: boolean;
}

const DEFAULT_ADJUSTMENTS: Adjustments = {
  brightness: 100,
  contrast: 100,
  saturate: 100,
  hue: 0,
  blur: 0,
  vignette: 0,
  rotation: 0,
  flipH: false,
  grayscale: false,
  sepia: false,
};

const CANVAS_W = 860;
const CANVAS_H = 560;

function hslToHex(h: number, s: number, l: number): string {
  const sNorm = s / 100;
  const lNorm = l / 100;
  const a = sNorm * Math.min(lNorm, 1 - lNorm);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = lNorm - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

const WHEEL_TOOLS: Array<{
  id: CanvasTool;
  label: string;
  short: string;
  angleDeg: number;
}> = [
  { id: 'brush', label: 'Brush', short: 'BR', angleDeg: -90 },
  { id: 'eraser', label: 'Eraser', short: 'ER', angleDeg: -45 },
  { id: 'text', label: 'Text', short: 'TX', angleDeg: 0 },
  { id: 'rect', label: 'Box', short: 'BX', angleDeg: 45 },
  { id: 'circle', label: 'Circle', short: 'CR', angleDeg: 90 },
  { id: 'line', label: 'Line', short: 'LN', angleDeg: 135 },
  { id: 'eyedropper', label: 'Picker', short: 'PK', angleDeg: 180 },
  { id: 'pan', label: 'Pan', short: 'MV', angleDeg: -135 },
];

const DIAL_METRICS: Array<{
  key: DialMetric;
  label: string;
  min: number;
  max: number;
  unit: string;
}> = [
  { key: 'brightness', label: 'Brightness', min: 40, max: 180, unit: '%' },
  { key: 'contrast', label: 'Contrast', min: 40, max: 180, unit: '%' },
  { key: 'saturate', label: 'Saturation', min: 0, max: 200, unit: '%' },
  { key: 'hue', label: 'Hue Shift', min: -180, max: 180, unit: '°' },
  { key: 'blur', label: 'Soft Blur', min: 0, max: 12, unit: 'px' },
  { key: 'vignette', label: 'Vignette', min: 0, max: 85, unit: '%' },
  { key: 'rotation', label: 'Angle', min: -180, max: 180, unit: '°' },
];

export const PhotoshopWheelCanvas: React.FC<{
  samplePhotos: StudioSamplePhoto[];
}> = ({ samplePhotos }) => {
  const [customPhotos, setCustomPhotos] = useState<StudioSamplePhoto[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string>(
    samplePhotos[0]?.id || 'blank'
  );

  const [tool, setTool] = useState<CanvasTool>('brush');
  const [color, setColor] = useState<string>('#2563eb');
  const [wheelHue, setWheelHue] = useState<number>(217);
  const [wheelSat, setWheelSat] = useState<number>(85);
  const [wheelLight, setWheelLight] = useState<number>(53);

  const [brushSize, setBrushSize] = useState<number>(12);
  const [opacity, setOpacity] = useState<number>(95);
  const [textDraft, setTextDraft] = useState<string>('Studio Edit');
  const [zoom, setZoom] = useState<number>(100);
  const [panOffset, setPanOffset] = useState<Point>({ x: 0, y: 0 });

  const [adjustments, setAdjustments] = useState<Adjustments>(DEFAULT_ADJUSTMENTS);
  const [activeDialMetric, setActiveDialMetric] = useState<DialMetric>('brightness');

  // Floating On-Screen Radial Tool Wheel state
  const [wheelOpen, setWheelOpen] = useState<boolean>(true);
  const [wheelPos, setWheelPos] = useState<{ x: number; y: number }>({ x: 118, y: 124 });
  const [draggingWheelHud, setDraggingWheelHud] = useState<boolean>(false);
  const wheelHudDragOffset = useRef<Point>({ x: 0, y: 0 });

  // History stack for vector/stroke actions
  const [actions, setActions] = useState<DrawAction[]>([]);
  const [redoStack, setRedoStack] = useState<DrawAction[]>([]);
  const [draftAction, setDraftAction] = useState<DrawAction | null>(null);

  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const colorWheelRef = useRef<HTMLCanvasElement | null>(null);
  const dialRef = useRef<HTMLDivElement | null>(null);

  const loadedImgRef = useRef<HTMLImageElement | null>(null);
  const [imgVersion, setImgVersion] = useState<number>(0);

  const isPanningRef = useRef<boolean>(false);
  const panStartRef = useRef<Point>({ x: 0, y: 0 });
  const isDrawingRef = useRef<boolean>(false);
  const isDraggingColorRef = useRef<boolean>(false);
  const isDraggingDialRef = useRef<boolean>(false);

  const allPhotos = [...customPhotos, ...samplePhotos];
  const activePhoto =
    selectedSourceId === 'blank'
      ? null
      : allPhotos.find((p) => p.id === selectedSourceId) || allPhotos[0] || null;

  // Load selected photo into Image object
  useEffect(() => {
    if (!activePhoto) {
      loadedImgRef.current = null;
      setImgVersion((v) => v + 1);
      return;
    }
    const img = new Image();
    img.onload = () => {
      loadedImgRef.current = img;
      setImgVersion((v) => v + 1);
    };
    img.src = activePhoto.dataUrl;
  }, [activePhoto]);

  // Draw HSL Color Wheel on right inspector
  useEffect(() => {
    const canvas = colorWheelRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    const cx = size / 2;
    const cy = size / 2;
    const outerR = size / 2 - 6;
    const innerR = outerR - 22;

    ctx.clearRect(0, 0, size, size);

    // Outer Hue Ring
    for (let deg = 0; deg < 360; deg += 1) {
      const startRad = ((deg - 1.5) * Math.PI) / 180;
      const endRad = ((deg + 1.5) * Math.PI) / 180;
      ctx.beginPath();
      ctx.arc(cx, cy, (outerR + innerR) / 2, startRad, endRad);
      ctx.strokeStyle = `hsl(${deg}, 92%, 52%)`;
      ctx.lineWidth = outerR - innerR;
      ctx.stroke();
    }

    // Inner Saturation / Lightness disc
    const discR = innerR - 8;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, discR, 0, Math.PI * 2);
    ctx.clip();

    const gradX = ctx.createLinearGradient(cx - discR, cy, cx + discR, cy);
    gradX.addColorStop(0, '#ffffff');
    gradX.addColorStop(1, `hsl(${wheelHue}, 100%, 50%)`);
    ctx.fillStyle = gradX;
    ctx.fillRect(cx - discR, cy - discR, discR * 2, discR * 2);

    const gradY = ctx.createLinearGradient(cx, cy - discR, cx, cy + discR);
    gradY.addColorStop(0, 'rgba(0,0,0,0)');
    gradY.addColorStop(1, 'rgba(0,0,0,0.92)');
    ctx.fillStyle = gradY;
    ctx.fillRect(cx - discR, cy - discR, discR * 2, discR * 2);
    ctx.restore();

    // Disc ring border
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, discR, 0, Math.PI * 2);
    ctx.stroke();

    // Hue thumb indicator
    const hueRad = (wheelHue * Math.PI) / 180;
    const hueMidR = (outerR + innerR) / 2;
    const hx = cx + Math.cos(hueRad) * hueMidR;
    const hy = cy + Math.sin(hueRad) * hueMidR;
    ctx.beginPath();
    ctx.arc(hx, hy, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = `hsl(${wheelHue}, 92%, 52%)`;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
  }, [wheelHue]);

  // Composite main Photoshop Canvas
  useEffect(() => {
    const canvas = mainCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    // Base artboard
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Base Photo Layer with adjustments
    const img = loadedImgRef.current;
    if (img) {
      ctx.save();
      const filterStr = [
        `brightness(${adjustments.brightness}%)`,
        `contrast(${adjustments.contrast}%)`,
        `saturate(${adjustments.saturate}%)`,
        `hue-rotate(${adjustments.hue}deg)`,
        adjustments.blur > 0 ? `blur(${adjustments.blur}px)` : '',
        adjustments.grayscale ? 'grayscale(100%)' : '',
        adjustments.sepia ? 'sepia(80%)' : '',
      ]
        .filter(Boolean)
        .join(' ');
      ctx.filter = filterStr;

      const aspect = (img.width || 4) / (img.height || 3);
      let drawW = CANVAS_W - 48;
      let drawH = drawW / aspect;
      if (drawH > CANVAS_H - 48) {
        drawH = CANVAS_H - 48;
        drawW = drawH * aspect;
      }

      ctx.translate(CANVAS_W / 2, CANVAS_H / 2);
      ctx.rotate((adjustments.rotation * Math.PI) / 180);
      ctx.scale(adjustments.flipH ? -1 : 1, 1);
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    }

    // Vignette layer
    if (adjustments.vignette > 0) {
      const vg = ctx.createRadialGradient(
        CANVAS_W / 2,
        CANVAS_H / 2,
        CANVAS_H * 0.25,
        CANVAS_W / 2,
        CANVAS_H / 2,
        CANVAS_W * 0.65
      );
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, `rgba(0,0,0,${Math.min(0.88, adjustments.vignette / 100)})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    }

    // Vector / Stroke Overlays
    const allToRender = draftAction ? [...actions, draftAction] : actions;
    for (const act of allToRender) {
      ctx.save();
      ctx.globalAlpha = Math.max(0.05, Math.min(1, act.opacity / 100));
      if (act.kind === 'stroke') {
        if (act.points.length === 0) {
          ctx.restore();
          continue;
        }
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = act.size;
        ctx.strokeStyle = act.tool === 'eraser' ? '#ffffff' : act.color;
        ctx.beginPath();
        ctx.moveTo(act.points[0].x, act.points[0].y);
        for (let i = 1; i < act.points.length; i++) {
          ctx.lineTo(act.points[i].x, act.points[i].y);
        }
        if (act.points.length === 1) {
          ctx.lineTo(act.points[0].x + 0.1, act.points[0].y + 0.1);
        }
        ctx.stroke();
      } else if (act.kind === 'shape') {
        ctx.lineWidth = Math.max(2, act.size / 2);
        ctx.strokeStyle = act.color;
        ctx.beginPath();
        if (act.shape === 'line') {
          ctx.moveTo(act.start.x, act.start.y);
          ctx.lineTo(act.end.x, act.end.y);
        } else if (act.shape === 'rect') {
          ctx.rect(
            act.start.x,
            act.start.y,
            act.end.x - act.start.x,
            act.end.y - act.start.y
          );
        } else if (act.shape === 'circle') {
          const rx = Math.abs(act.end.x - act.start.x) / 2;
          const ry = Math.abs(act.end.y - act.start.y) / 2;
          const cx = (act.start.x + act.end.x) / 2;
          const cy = (act.start.y + act.end.y) / 2;
          ctx.ellipse(cx, cy, Math.max(2, rx), Math.max(2, ry), 0, 0, Math.PI * 2);
        }
        ctx.stroke();
      } else if (act.kind === 'text') {
        ctx.fillStyle = act.color;
        const fontPx = Math.max(16, act.size * 2);
        ctx.font = `700 ${fontPx}px "Plus Jakarta Sans", sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.fillText(act.text, act.pos.x, act.pos.y);
      }
      ctx.restore();
    }
  }, [actions, draftAction, adjustments, imgVersion]);

  const toCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const canvas = mainCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * CANVAS_W;
    const y = ((e.clientY - rect.top) / rect.height) * CANVAS_H;
    return { x, y };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = toCanvasPoint(e);

    if (tool === 'pan') {
      isPanningRef.current = true;
      panStartRef.current = { x: e.clientX - panOffset.x, y: e.clientY - panOffset.y };
      return;
    }

    if (tool === 'eyedropper') {
      const ctx = mainCanvasRef.current?.getContext('2d');
      if (ctx) {
        const px = Math.max(0, Math.min(CANVAS_W - 1, Math.round(pt.x)));
        const py = Math.max(0, Math.min(CANVAS_H - 1, Math.round(pt.y)));
        const d = ctx.getImageData(px, py, 1, 1).data;
        const hex = `#${[d[0], d[1], d[2]].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
        setColor(hex);
      }
      return;
    }

    if (tool === 'text') {
      const txt = textDraft.trim();
      if (!txt) return;
      const newAction: DrawAction = {
        kind: 'text',
        text: txt,
        color,
        size: brushSize,
        opacity,
        pos: pt,
      };
      setActions((prev) => [...prev, newAction]);
      setRedoStack([]);
      return;
    }

    isDrawingRef.current = true;
    if (tool === 'brush' || tool === 'eraser') {
      setDraftAction({
        kind: 'stroke',
        tool,
        color,
        size: brushSize,
        opacity,
        points: [pt],
      });
    } else {
      setDraftAction({
        kind: 'shape',
        shape: tool,
        color,
        size: brushSize,
        opacity,
        start: pt,
        end: pt,
      });
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isPanningRef.current) {
      setPanOffset({
        x: e.clientX - panStartRef.current.x,
        y: e.clientY - panStartRef.current.y,
      });
      return;
    }
    if (!isDrawingRef.current || !draftAction) return;
    const pt = toCanvasPoint(e);

    if (draftAction.kind === 'stroke') {
      setDraftAction({
        ...draftAction,
        points: [...draftAction.points, pt],
      });
    } else if (draftAction.kind === 'shape') {
      setDraftAction({
        ...draftAction,
        end: pt,
      });
    }
  };

  const handleCanvasPointerUp = () => {
    isPanningRef.current = false;
    if (!isDrawingRef.current || !draftAction) return;
    isDrawingRef.current = false;
    setActions((prev) => [...prev, draftAction]);
    setRedoStack([]);
    setDraftAction(null);
  };

  const handleUndo = useCallback(() => {
    setActions((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [last, ...r]);
      return prev.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const [first, ...rest] = prev;
      setActions((a) => [...a, first]);
      return rest;
    });
  }, []);

  // Keyboard shortcuts inside canvas mode (Ctrl+Z, Ctrl+Y, W to toggle Radial Wheel)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.key.toLowerCase() === 'w') {
        setWheelOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo, handleRedo]);

  // Color wheel pointer interaction
  const handleColorWheelInteraction = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = colorWheelRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const dx = e.clientX - rect.left - cx;
    const dy = e.clientY - rect.top - cy;
    const dist = Math.hypot(dx, dy);
    const outerR = rect.width / 2 - 6;
    const innerR = outerR - 22;

    if (dist >= innerR - 4) {
      let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (deg < 0) deg += 360;
      const roundedHue = Math.round(deg);
      setWheelHue(roundedHue);
      setColor(hslToHex(roundedHue, wheelSat, wheelLight));
    } else {
      const discR = Math.max(10, innerR - 8);
      const nx = Math.max(-1, Math.min(1, dx / discR));
      const ny = Math.max(-1, Math.min(1, dy / discR));
      const nextSat = Math.round(((nx + 1) / 2) * 100);
      const nextLight = Math.round(85 - ((ny + 1) / 2) * 70);
      setWheelSat(nextSat);
      setWheelLight(nextLight);
      setColor(hslToHex(wheelHue, nextSat, nextLight));
    }
  };

  // Rotary Adjustment Dial pointer interaction
  const activeMetricSpec =
    DIAL_METRICS.find((m) => m.key === activeDialMetric) || DIAL_METRICS[0];
  const currentMetricVal = adjustments[activeMetricSpec.key];
  const metricRatio =
    (currentMetricVal - activeMetricSpec.min) / (activeMetricSpec.max - activeMetricSpec.min);
  const dialNeedleDeg = -135 + metricRatio * 270;

  const updateDialFromPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = dialRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let deg = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI + 90;
    if (deg > 180) deg -= 360;
    const clampedDeg = Math.max(-135, Math.min(135, deg));
    const ratio = (clampedDeg + 135) / 270;
    const nextVal = Math.round(
      activeMetricSpec.min + ratio * (activeMetricSpec.max - activeMetricSpec.min)
    );
    setAdjustments((prev) => ({ ...prev, [activeMetricSpec.key]: nextVal }));
  };

  const handleDownloadPng = () => {
    const canvas = mainCanvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `canvas_edit_${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleResetAll = () => {
    setAdjustments(DEFAULT_ADJUSTMENTS);
    setActions([]);
    setRedoStack([]);
    setPanOffset({ x: 0, y: 0 });
    setZoom(100);
  };

  const toolRail: Array<{ id: CanvasTool; label: string; icon: React.ReactNode }> = [
    { id: 'pan', label: 'Move / Pan', icon: <MousePointer className="w-4 h-4" /> },
    { id: 'brush', label: 'Brush', icon: <Brush className="w-4 h-4" /> },
    { id: 'eraser', label: 'Eraser', icon: <Eraser className="w-4 h-4" /> },
    { id: 'rect', label: 'Rectangle', icon: <Square className="w-4 h-4" /> },
    { id: 'circle', label: 'Ellipse', icon: <Circle className="w-4 h-4" /> },
    { id: 'line', label: 'Line', icon: <Minus className="w-4 h-4 -rotate-45" /> },
    { id: 'text', label: 'Text', icon: <Type className="w-4 h-4" /> },
    { id: 'eyedropper', label: 'Eyedropper', icon: <Pipette className="w-4 h-4" /> },
  ];

  return (
    <div className="bg-zinc-900 text-zinc-100 rounded-xl border border-zinc-800 overflow-hidden shadow-lg">
      {/* Top Photoshop Options Strip */}
      <div className="bg-zinc-950 border-b border-zinc-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 pr-2 border-r border-zinc-800">
            {allPhotos.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedSourceId(p.id)}
                className={`px-2.5 py-1 rounded flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  selectedSourceId === p.id
                    ? 'bg-blue-600 text-white font-semibold'
                    : 'bg-zinc-800/80 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                <img
                  src={p.dataUrl}
                  alt={p.label}
                  className="w-5 h-4 object-cover rounded-sm"
                />
                <span>{p.label}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSelectedSourceId('blank')}
              className={`px-2.5 py-1 rounded whitespace-nowrap ${
                selectedSourceId === 'blank'
                  ? 'bg-blue-600 text-white font-semibold'
                  : 'bg-zinc-800/80 text-zinc-300 hover:bg-zinc-800'
              }`}
            >
              Blank Artboard
            </button>
            <label className="cursor-pointer px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 inline-flex items-center gap-1 whitespace-nowrap">
              <Upload className="w-3.5 h-3.5" />
              Open Image
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    const item: StudioSamplePhoto = {
                      id: `up_${Date.now()}`,
                      label: file.name.slice(0, 14),
                      dataUrl: String(reader.result),
                    };
                    setCustomPhotos((prev) => [item, ...prev.slice(0, 2)]);
                    setSelectedSourceId(item.id);
                  };
                  reader.readAsDataURL(file);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleUndo}
              disabled={actions.length === 0}
              title="Undo (Ctrl+Z)"
              className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 inline-flex items-center gap-1"
            >
              <Undo2 className="w-3.5 h-3.5" />
              Undo
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              title="Redo (Ctrl+Y)"
              className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 inline-flex items-center gap-1"
            >
              <Redo2 className="w-3.5 h-3.5" />
              Redo
            </button>
            <button
              type="button"
              onClick={() =>
                setAdjustments((prev) => ({ ...prev, rotation: ((prev.rotation + 90 + 180) % 360) - 180 }))
              }
              className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 inline-flex items-center gap-1"
            >
              <RotateCw className="w-3.5 h-3.5" />
              90°
            </button>
            <button
              type="button"
              onClick={() => setAdjustments((prev) => ({ ...prev, flipH: !prev.flipH }))}
              className={`px-2 py-1 rounded inline-flex items-center gap-1 ${
                adjustments.flipH ? 'bg-blue-600 text-white' : 'bg-zinc-800 hover:bg-zinc-700'
              }`}
            >
              <FlipHorizontal className="w-3.5 h-3.5" />
              Flip
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setWheelOpen((v) => !v)}
            className={`px-3 py-1.5 rounded font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${
              wheelOpen
                ? 'bg-blue-600 text-white'
                : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
            }`}
          >
            <Aperture className="w-3.5 h-3.5" />
            {wheelOpen ? 'Hide Wheel (W)' : 'Show Wheel (W)'}
          </button>

          <button
            type="button"
            onClick={handleResetAll}
            className="px-2.5 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 inline-flex items-center gap-1 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>

          <button
            type="button"
            onClick={handleDownloadPng}
            className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export PNG
          </button>

          {/* Inert Print button per user stealth workflow */}
          <button
            type="button"
            onClick={(e) => e.preventDefault()}
            className="px-3 py-1.5 rounded bg-zinc-800 text-zinc-200 hover:bg-zinc-700 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
        </div>
      </div>

      {/* Main 3-Zone Studio Grid: Left Tools · Center Canvas + Radial Wheel · Right Wheel Inspector */}
      <div className="grid lg:grid-cols-[52px_1fr_310px] min-h-[600px]">
        {/* Left Tool Rail */}
        <div className="bg-zinc-950 border-r border-zinc-800 p-1.5 flex lg:flex-col items-center gap-1.5 overflow-x-auto">
          {toolRail.map((item) => (
            <button
              key={item.id}
              type="button"
              title={item.label}
              onClick={() => setTool(item.id)}
              className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors shrink-0 ${
                tool === item.id
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
              }`}
            >
              {item.icon}
            </button>
          ))}

          <div className="lg:mt-auto pt-2 flex lg:flex-col items-center gap-1.5">
            <div
              title={`Active Color: ${color}`}
              className="w-7 h-7 rounded-md border-2 border-zinc-300 shrink-0"
              style={{ backgroundColor: color }}
            />
          </div>
        </div>

        {/* Center Canvas Pasteboard + Floating Draggable Radial Photoshop Wheel */}
        <div
          ref={stageWrapRef}
          onContextMenu={(e) => {
            e.preventDefault();
            const rect = e.currentTarget.getBoundingClientRect();
            setWheelPos({
              x: Math.max(95, Math.min(rect.width - 95, e.clientX - rect.left)),
              y: Math.max(95, Math.min(rect.height - 95, e.clientY - rect.top)),
            });
            setWheelOpen(true);
          }}
          onPointerMove={(e) => {
            if (!draggingWheelHud || !stageWrapRef.current) return;
            const rect = stageWrapRef.current.getBoundingClientRect();
            setWheelPos({
              x: Math.max(95, Math.min(rect.width - 95, e.clientX - rect.left - wheelHudDragOffset.current.x)),
              y: Math.max(95, Math.min(rect.height - 95, e.clientY - rect.top - wheelHudDragOffset.current.y)),
            });
          }}
          onPointerUp={() => setDraggingWheelHud(false)}
          className="relative bg-zinc-800/80 overflow-hidden flex items-center justify-center p-5 select-none"
        >
          {/* Zoom Toolbar Floating Bottom Left */}
          <div className="absolute bottom-3 left-3 z-20 flex items-center gap-1 bg-zinc-950/90 border border-zinc-700 rounded-lg px-2 py-1 text-[11px] font-mono tabular-nums">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(50, z - 15))}
              className="p-1 hover:text-white text-zinc-400"
            >
              <Minus className="w-3 h-3" />
            </button>
            <span className="px-1.5">{zoom}%</span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(180, z + 15))}
              className="p-1 hover:text-white text-zinc-400"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>

          <div className="absolute bottom-3 right-3 z-20 bg-zinc-950/85 border border-zinc-800 rounded-lg px-2.5 py-1 text-[11px] text-zinc-400">
            Right-click anywhere on canvas to summon Tool Wheel · Tool:{' '}
            <span className="text-zinc-100 font-semibold uppercase">{tool}</span>
          </div>

          {/* Artboard Canvas */}
          <div
            style={{
              transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoom / 100})`,
              transformOrigin: 'center center',
            }}
            className="shadow-2xl border border-zinc-700 bg-white rounded-sm overflow-hidden"
          >
            <canvas
              ref={mainCanvasRef}
              width={CANVAS_W}
              height={CANVAS_H}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              className={`block max-w-full h-auto ${
                tool === 'pan'
                  ? 'cursor-grab active:cursor-grabbing'
                  : tool === 'eyedropper'
                    ? 'cursor-crosshair'
                    : 'cursor-crosshair'
              }`}
            />
          </div>

          {/* Interactive On-Screen Radial Photoshop Tool Wheel */}
          {wheelOpen && (
            <div
              style={{ left: wheelPos.x, top: wheelPos.y }}
              className="absolute -translate-x-1/2 -translate-y-1/2 z-30 w-48 h-48 rounded-full bg-zinc-950/90 border border-zinc-700 shadow-2xl backdrop-blur-sm flex items-center justify-center"
            >
              {/* Outer Ring Tools */}
              {WHEEL_TOOLS.map((wTool) => {
                const rad = (wTool.angleDeg * Math.PI) / 180;
                const r = 67;
                const bx = 96 + Math.cos(rad) * r;
                const by = 96 + Math.sin(rad) * r;
                const active = tool === wTool.id;
                return (
                  <button
                    key={wTool.id}
                    type="button"
                    onClick={() => setTool(wTool.id)}
                    style={{ left: bx, top: by }}
                    title={wTool.label}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 w-11 h-11 rounded-full text-[10px] font-semibold flex flex-col items-center justify-center transition-transform ${
                      active
                        ? 'bg-blue-600 text-white scale-110 ring-2 ring-blue-300'
                        : 'bg-zinc-800/95 text-zinc-200 hover:bg-zinc-700 border border-zinc-700'
                    }`}
                  >
                    <span>{wTool.label}</span>
                  </button>
                );
              })}

              {/* Center Draggable Hub */}
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  if (!stageWrapRef.current) return;
                  const rect = stageWrapRef.current.getBoundingClientRect();
                  wheelHudDragOffset.current = {
                    x: e.clientX - rect.left - wheelPos.x,
                    y: e.clientY - rect.top - wheelPos.y,
                  };
                  setDraggingWheelHud(true);
                }}
                title="Drag to move Wheel"
                className="w-16 h-16 rounded-full bg-zinc-900 border-2 border-zinc-600 hover:border-blue-500 cursor-move flex flex-col items-center justify-center text-center px-1"
              >
                <span className="text-[9px] text-zinc-400">WHEEL</span>
                <span className="text-[11px] font-bold text-white uppercase truncate max-w-[54px]">
                  {tool}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Right Photoshop Studio Inspector: Color Wheel + Rotary Adjustment Wheel */}
        <div className="bg-zinc-950 border-l border-zinc-800 p-4 space-y-5 overflow-y-auto text-xs">
          {/* 1. Interactive Color Wheel */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-200">Color Wheel</span>
              <span className="font-mono text-[11px] text-zinc-400 uppercase tabular-nums flex items-center gap-1.5">
                <span
                  className="inline-block w-3.5 h-3.5 rounded-sm border border-zinc-600"
                  style={{ backgroundColor: color }}
                />
                {color}
              </span>
            </div>

            <div className="flex justify-center">
              <canvas
                ref={colorWheelRef}
                width={176}
                height={176}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  isDraggingColorRef.current = true;
                  handleColorWheelInteraction(e);
                }}
                onPointerMove={(e) => {
                  if (isDraggingColorRef.current) handleColorWheelInteraction(e);
                }}
                onPointerUp={() => {
                  isDraggingColorRef.current = false;
                }}
                className="cursor-crosshair rounded-full"
              />
            </div>

            <div className="flex flex-wrap gap-1.5 justify-center">
              {['#2563eb', '#dc2626', '#16a34a', '#f59e0b', '#0f172a', '#ffffff', '#ec4899', '#06b6d4'].map(
                (swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setColor(swatch)}
                    style={{ backgroundColor: swatch }}
                    className={`w-5 h-5 rounded border ${
                      color.toLowerCase() === swatch ? 'border-white scale-110' : 'border-zinc-700'
                    }`}
                    title={swatch}
                  />
                )
              )}
            </div>
          </div>

          {/* 2. Tool Options (Size, Opacity, Text Stamp) */}
          <div className="pt-3 border-t border-zinc-800 space-y-3">
            <div className="font-semibold text-zinc-200 flex items-center justify-between">
              <span>Tool Properties</span>
              <span className="font-mono text-zinc-400 uppercase">{tool}</span>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-zinc-400">
                <span>Stroke / Font Size</span>
                <span className="font-mono text-zinc-200 tabular-nums">{brushSize}px</span>
              </div>
              <input
                type="range"
                min={2}
                max={64}
                value={brushSize}
                onChange={(e) => setBrushSize(Number(e.target.value))}
                className="w-full accent-blue-500"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-zinc-400">
                <span>Opacity</span>
                <span className="font-mono text-zinc-200 tabular-nums">{opacity}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                value={opacity}
                onChange={(e) => setOpacity(Number(e.target.value))}
                className="w-full accent-blue-500"
              />
            </div>

            {tool === 'text' && (
              <div className="space-y-1">
                <label className="block text-zinc-400">Stamp Text (Click canvas to place)</label>
                <input
                  type="text"
                  value={textDraft}
                  onChange={(e) => setTextDraft(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-100"
                  placeholder="Enter text..."
                />
              </div>
            )}
          </div>

          {/* 3. Rotary Adjustment Wheel (Jog Dial) */}
          <div className="pt-3 border-t border-zinc-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-200">Adjustment Dial Wheel</span>
              <span className="font-mono text-blue-400 font-bold tabular-nums">
                {currentMetricVal}
                {activeMetricSpec.unit}
              </span>
            </div>

            <div className="flex flex-wrap gap-1">
              {DIAL_METRICS.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setActiveDialMetric(m.key)}
                  className={`px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                    activeDialMetric === m.key
                      ? 'bg-blue-600 text-white'
                      : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200 border border-zinc-800'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Interactive Rotary Jog Dial */}
            <div className="flex items-center gap-4">
              <div
                ref={dialRef}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  isDraggingDialRef.current = true;
                  updateDialFromPointer(e);
                }}
                onPointerMove={(e) => {
                  if (isDraggingDialRef.current) updateDialFromPointer(e);
                }}
                onPointerUp={() => {
                  isDraggingDialRef.current = false;
                }}
                className="relative w-24 h-24 rounded-full bg-zinc-900 border-2 border-zinc-700 hover:border-blue-500 cursor-grab active:cursor-grabbing flex items-center justify-center shrink-0 select-none"
              >
                <div
                  style={{ transform: `rotate(${dialNeedleDeg}deg)` }}
                  className="absolute inset-1.5 flex justify-center pointer-events-none"
                >
                  <div className="w-1.5 h-3.5 rounded-full bg-blue-500" />
                </div>
                <div className="text-center pointer-events-none">
                  <div className="text-[10px] text-zinc-400">{activeMetricSpec.label}</div>
                  <div className="font-mono font-bold text-zinc-100 tabular-nums">
                    {currentMetricVal}
                    {activeMetricSpec.unit}
                  </div>
                </div>
              </div>

              <div className="flex-1 space-y-2">
                <input
                  type="range"
                  min={activeMetricSpec.min}
                  max={activeMetricSpec.max}
                  value={currentMetricVal}
                  onChange={(e) =>
                    setAdjustments((prev) => ({
                      ...prev,
                      [activeMetricSpec.key]: Number(e.target.value),
                    }))
                  }
                  className="w-full accent-blue-500"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setAdjustments((prev) => ({ ...prev, grayscale: !prev.grayscale }))
                    }
                    className={`py-1 rounded border text-[11px] ${
                      adjustments.grayscale
                        ? 'bg-blue-600 border-blue-500 text-white'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                    }`}
                  >
                    B&amp;W
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjustments((prev) => ({ ...prev, sepia: !prev.sepia }))}
                    className={`py-1 rounded border text-[11px] ${
                      adjustments.sepia
                        ? 'bg-blue-600 border-blue-500 text-white'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                    }`}
                  >
                    Warm Sepia
                  </button>
                </div>
              </div>
            </div>

            {/* One-Click Color Look Presets */}
            <div className="grid grid-cols-4 gap-1 pt-1 text-[11px]">
              {[
                { name: 'Normal', patch: DEFAULT_ADJUSTMENTS },
                {
                  name: 'Vivid',
                  patch: { ...DEFAULT_ADJUSTMENTS, contrast: 118, saturate: 145, brightness: 106 },
                },
                {
                  name: 'Noir',
                  patch: { ...DEFAULT_ADJUSTMENTS, grayscale: true, contrast: 132, vignette: 45 },
                },
                {
                  name: 'Cinema',
                  patch: { ...DEFAULT_ADJUSTMENTS, sepia: true, contrast: 112, vignette: 35 },
                },
              ].map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() => setAdjustments(preset.patch)}
                  className="py-1 rounded bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-zinc-300"
                >
                  {preset.name}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-zinc-800 flex items-center justify-between text-[11px] text-zinc-500">
            <span className="inline-flex items-center gap-1">
              <ImageIcon className="w-3.5 h-3.5" />
              {actions.length} edit layer(s)
            </span>
            <span>Ctrl+Z Undo · W Wheel</span>
          </div>
        </div>
      </div>
    </div>
  );
};
