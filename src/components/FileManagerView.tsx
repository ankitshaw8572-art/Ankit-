import React, { useEffect, useMemo, useRef, useState } from 'react';
import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { PDFDocument, degrees } from 'pdf-lib';
import { AnimatePresence, motion } from 'motion/react';
import {
  Archive,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Highlighter,
  History,
  Image as ImageIcon,
  Info,
  Layers,
  Maximize2,
  MessageSquarePlus,
  PenTool,
  Presentation,
  Printer,
  RotateCw,
  Save,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ManagedFileCategory,
  ManagedFileRecord,
  PublicUser,
  SupportedLanguage,
} from '../../shared/types.ts';
import { apiFetch, formatHttpFailureReason, getAuthToken } from '../lib/api.ts';
import { SUPPORTED_LANGUAGES } from '../lib/i18n.ts';
import {
  deleteFileBinaryFromVault,
  loadFileBinaryFromVault,
  saveFileBinaryToVault,
} from '../lib/localVault.ts';

interface FileManagerViewProps {
  currentUser: PublicUser;
}

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function CategoryIcon({ cat }: { cat: ManagedFileCategory }) {
  if (cat === 'pdf') return <FileText className="w-4 h-4 text-red-600" />;
  if (cat === 'word') return <BookOpen className="w-4 h-4 text-blue-600" />;
  if (cat === 'excel') return <FileSpreadsheet className="w-4 h-4 text-emerald-600" />;
  if (cat === 'powerpoint') return <Presentation className="w-4 h-4 text-amber-600" />;
  if (cat === 'image') return <ImageIcon className="w-4 h-4 text-indigo-600" />;
  if (cat === 'archive') return <Archive className="w-4 h-4 text-slate-600" />;
  return <FileCode2 className="w-4 h-4 text-slate-600" />;
}

export const FileManagerView: React.FC<FileManagerViewProps> = ({ currentUser }) => {
  const isAdmin = currentUser.role === 'admin';
  const [files, setFiles] = useState<ManagedFileRecord[]>([]);
  const [search, setSearch] = useState('');
  const [filterCat, setFilterCat] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'recent' | 'name' | 'size'>('recent');
  const [activeTab, setActiveTab] = useState<'manager' | 'pdf_tools'>('manager');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);

  // Viewer state
  const [openFile, setOpenFile] = useState<ManagedFileRecord | null>(null);
  const [rawBase64, setRawBase64] = useState<string>('');
  const [blobUrl, setBlobUrl] = useState<string>('');
  const [zoom, setZoom] = useState<number>(100);
  const [rotation, setRotation] = useState<number>(0);
  const [pdfPageCount, setPdfPageCount] = useState<number>(1);
  const [pdfCurrentPage, setPdfCurrentPage] = useState<number>(1);
  const [pdfPasswordInput, setPdfPasswordInput] = useState('');
  const [textContent, setTextContent] = useState<string>('');
  const [excelSheets, setExcelSheets] = useState<Array<{ name: string; rows: string[][] }>>([]);
  const [activeSheetIdx, setActiveSheetIdx] = useState<number>(0);
  const [pptSlides, setPptSlides] = useState<string[]>([]);
  const [activeSlideIdx, setActiveSlideIdx] = useState<number>(0);
  const [zipEntries, setZipEntries] = useState<Array<{ name: string; size: number; dir: boolean }>>([]);
  const [infoModalFile, setInfoModalFile] = useState<ManagedFileRecord | null>(null);
  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);

  // Document editing & Signature state
  const [commentText, setCommentText] = useState('');
  const [highlightText, setHighlightText] = useState('');
  const [showSignPad, setShowSignPad] = useState(false);
  const signCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  // PDF Tools state
  const [mergeSelectedIds, setMergeSelectedIds] = useState<string[]>([]);
  const [splitSourceId, setSplitSourceId] = useState<string>('');
  const [splitPageRange, setSplitPageRange] = useState<string>('1');
  const [deletePageNum, setDeletePageNum] = useState<string>('1');

  // AI File Assistant state
  const [aiQuery, setAiQuery] = useState('');
  const [aiLang, setAiLang] = useState<SupportedLanguage>(currentUser.language);
  const [aiOutput, setAiOutput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);

  const loadFiles = async () => {
    try {
      const res = await apiFetch<{ files: ManagedFileRecord[] }>('/api/files');
      setFiles(res.files);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load files.');
    }
  };

  useEffect(() => {
    loadFiles();
    return () => {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, []);

  const uploadBrowserFile = async (file: File) => {
    setError('');
    if (file.size > 40 * 1024 * 1024) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
      setError(
        `Upload blocked — Reason: "${file.name}" is ${sizeMb} MB, exceeding the 40 MB single-file upload limit.`
      );
      return;
    }
    setBusy(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read selected file from browser memory.'));
        reader.readAsDataURL(file);
      });
      const res = await apiFetch<{ file: ManagedFileRecord }>('/api/files/upload', {
        method: 'POST',
        body: JSON.stringify({
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          base64Data: dataUrl,
        }),
      });
      await saveFileBinaryToVault({
        id: res.file.id,
        name: res.file.name,
        mimeType: res.file.mimeType,
        base64: dataUrl,
        sizeBytes: res.file.sizeBytes,
      });
      setFeedback(`Uploaded ${res.file.name} & backed up to Device Vault.`);
      await loadFiles();
      await handleOpenFile(res.file);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setBusy(false);
    }
  };

  const loadFileRawWithVault = async (
    file: ManagedFileRecord
  ): Promise<{ base64: string; mimeType: string; name: string; extension: string; restoredFromVault?: boolean }> => {
    try {
      const raw = await apiFetch<{ base64: string; mimeType: string; name: string; extension: string }>(
        `/api/files/${file.id}/raw`
      );
      void saveFileBinaryToVault({
        id: file.id,
        name: raw.name || file.name,
        mimeType: raw.mimeType || file.mimeType,
        base64: raw.base64,
        sizeBytes: file.sizeBytes,
      });
      return raw;
    } catch (serverErr) {
      const vaultEntry = await loadFileBinaryFromVault(file.id);
      if (vaultEntry?.base64) {
        void apiFetch(`/api/files/${file.id}/restore-binary`, {
          method: 'POST',
          body: JSON.stringify({ base64Data: vaultEntry.base64 }),
        }).catch(() => {});
        return {
          base64: vaultEntry.base64,
          mimeType: vaultEntry.mimeType || file.mimeType,
          name: file.name,
          extension: file.extension,
          restoredFromVault: true,
        };
      }
      throw serverErr;
    }
  };

  const handleOpenFile = async (file: ManagedFileRecord) => {
    setError('');
    setFeedback('');
    setBusy(true);
    setZoom(100);
    setRotation(0);
    setAiOutput('');
    if (blobUrl) {
      URL.revokeObjectURL(blobUrl);
      setBlobUrl('');
    }
    try {
      const raw = await loadFileRawWithVault(file);
      if (raw.restoredFromVault) {
        setFeedback(`Restored "${file.name}" from your Local Device Vault.`);
      }
      await apiFetch(`/api/files/${file.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ markOpened: true }),
      }).catch(() => {});

      const bytes = base64ToUint8Array(raw.base64);
      setRawBase64(raw.base64);
      setOpenFile(file);

      const safeBlob = new Blob([bytes.buffer as ArrayBuffer], {
        type:
          file.category === 'pdf'
            ? 'application/pdf'
            : raw.mimeType || 'application/octet-stream',
      });
      const nextUrl = URL.createObjectURL(safeBlob);
      setBlobUrl(nextUrl);

      if (file.category === 'pdf') {
        try {
          const pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
          setPdfPageCount(pdfDoc.getPageCount());
          setPdfCurrentPage(1);
        } catch {
          setPdfPageCount(1);
        }
      } else if (file.category === 'text') {
        setTextContent(new TextDecoder('utf-8').decode(bytes));
      } else if (file.category === 'word') {
        if (file.extension === 'docx') {
          try {
            const res = await mammoth.extractRawText({ arrayBuffer: bytes.buffer as ArrayBuffer });
            setTextContent(res.value || '[Empty DOCX document]');
          } catch {
            setTextContent(new TextDecoder('utf-8', { fatal: false }).decode(bytes));
          }
        } else {
          setTextContent(new TextDecoder('utf-8', { fatal: false }).decode(bytes));
        }
      } else if (file.category === 'excel') {
        try {
          const wb = new ExcelJS.Workbook();
          await wb.xlsx.load(bytes.buffer as ArrayBuffer);
          const sheets: Array<{ name: string; rows: string[][] }> = [];
          wb.eachSheet((ws) => {
            const rows: string[][] = [];
            ws.eachRow((row) => {
              const vals = Array.isArray(row.values) ? row.values.slice(1) : [];
              rows.push(vals.map((v) => (v === null || v === undefined ? '' : String(v))));
            });
            sheets.push({ name: ws.name, rows });
          });
          setExcelSheets(sheets.length > 0 ? sheets : [{ name: 'Sheet1', rows: [['Empty Sheet']] }]);
          setActiveSheetIdx(0);
        } catch {
          setExcelSheets([{ name: 'Sheet1', rows: [['Unable to parse binary .xls natively; use Convert/Export or upload .xlsx']] }]);
        }
      } else if (file.category === 'powerpoint') {
        try {
          const zip = await JSZip.loadAsync(bytes);
          const slideFiles = Object.keys(zip.files)
            .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
            .sort((a, b) => {
              const na = Number(a.match(/\d+/)?.[0] || 0);
              const nb = Number(b.match(/\d+/)?.[0] || 0);
              return na - nb;
            });
          const slidesText: string[] = [];
          for (const sf of slideFiles) {
            const xml = await zip.files[sf].async('string');
            const matches = Array.from(xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)).map((m) => m[1]);
            slidesText.push(matches.join(' ').trim() || `Slide ${slidesText.length + 1}`);
          }
          setPptSlides(
            slidesText.length > 0
              ? slidesText
              : ['Presentation loaded. Use Fullscreen or Next Slide controls.']
          );
          setActiveSlideIdx(0);
        } catch {
          setPptSlides(['Legacy PPT preview loaded.']);
          setActiveSlideIdx(0);
        }
      } else if (file.category === 'archive') {
        try {
          const zip = await JSZip.loadAsync(bytes);
          const entries = Object.values(zip.files).map((entry) => ({
            name: entry.name,
            dir: entry.dir,
            size: (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize || 0,
          }));
          setZipEntries(entries);
        } catch {
          setZipEntries([]);
          setError('Unable to parse ZIP archive.');
        }
      }
      await loadFiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open file.');
    } finally {
      setBusy(false);
    }
  };

  const extractAndOpenZipEntry = async (entryName: string) => {
    if (!rawBase64) return;
    setBusy(true);
    try {
      const zip = await JSZip.loadAsync(base64ToUint8Array(rawBase64));
      const entry = zip.files[entryName];
      if (!entry || entry.dir) return;
      const u8 = await entry.async('uint8array');
      const shortName = entryName.split('/').pop() || 'extracted_file';
      const b64 = uint8ArrayToBase64(u8);
      const res = await apiFetch<{ file: ManagedFileRecord }>('/api/files/upload', {
        method: 'POST',
        body: JSON.stringify({
          name: shortName,
          mimeType: 'application/octet-stream',
          base64Data: b64,
        }),
      });
      await saveFileBinaryToVault({
        id: res.file.id,
        name: res.file.name,
        mimeType: res.file.mimeType,
        base64: b64,
        sizeBytes: res.file.sizeBytes,
      });
      await loadFiles();
      await handleOpenFile(res.file);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract nested ZIP entry.');
    } finally {
      setBusy(false);
    }
  };

  const downloadFile = async (file: ManagedFileRecord) => {
    setError('');
    const token = getAuthToken();
    const urlPath = `/api/files/${file.id}/download`;
    try {
      const res = await fetch(urlPath, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });
      if (!res.ok) {
        const vaultEntry = await loadFileBinaryFromVault(file.id);
        if (vaultEntry?.base64) {
          const bytes = base64ToUint8Array(vaultEntry.base64);
          const blob = new Blob([bytes.buffer as ArrayBuffer], {
            type: vaultEntry.mimeType || file.mimeType || 'application/octet-stream',
          });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = file.name;
          a.click();
          URL.revokeObjectURL(url);
          void apiFetch(`/api/files/${file.id}/restore-binary`, {
            method: 'POST',
            body: JSON.stringify({ base64Data: vaultEntry.base64 }),
          }).catch(() => {});
          return;
        }
        const rawText = await res.text().catch(() => '');
        setError(formatHttpFailureReason(res.status, rawText, res.headers.get('content-type'), urlPath));
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed due to network interruption.');
    }
  };

  const saveEditedText = async () => {
    if (!openFile) return;
    setBusy(true);
    try {
      const bytes = new TextEncoder().encode(textContent);
      const b64 = uint8ArrayToBase64(bytes);
      const res = await apiFetch<{ file: ManagedFileRecord }>(`/api/files/${openFile.id}/content`, {
        method: 'PUT',
        body: JSON.stringify({
          base64Data: b64,
          historyNote: `Edited ${openFile.extension.toUpperCase()} content`,
        }),
      });
      await saveFileBinaryToVault({
        id: res.file.id,
        name: res.file.name,
        mimeType: res.file.mimeType,
        base64: b64,
        sizeBytes: res.file.sizeBytes,
      });
      setOpenFile(res.file);
      setFeedback('Document changes saved & synced to Device Vault.');
      await loadFiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  };

  const saveEditedExcel = async () => {
    if (!openFile) return;
    setBusy(true);
    try {
      const wb = new ExcelJS.Workbook();
      excelSheets.forEach((sh) => {
        const ws = wb.addWorksheet(sh.name || 'Sheet');
        sh.rows.forEach((r) => ws.addRow(r));
      });
      const buf = await wb.xlsx.writeBuffer();
      const b64 = uint8ArrayToBase64(new Uint8Array(buf as ArrayBuffer));
      const res = await apiFetch<{ file: ManagedFileRecord }>(`/api/files/${openFile.id}/content`, {
        method: 'PUT',
        body: JSON.stringify({
          base64Data: b64,
          historyNote: 'Saved edited Excel workbook',
        }),
      });
      await saveFileBinaryToVault({
        id: res.file.id,
        name: res.file.name,
        mimeType: res.file.mimeType,
        base64: b64,
        sizeBytes: res.file.sizeBytes,
      });
      setOpenFile(res.file);
      setFeedback('Excel workbook saved & synced to Device Vault.');
      await loadFiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save Excel workbook.');
    } finally {
      setBusy(false);
    }
  };

  const addAnnotationToOpenFile = async (
    type: 'highlight' | 'comment' | 'drawing' | 'signature',
    text: string
  ) => {
    if (!openFile || !text.trim()) return;
    try {
      const res = await apiFetch<{ file: ManagedFileRecord }>(`/api/files/${openFile.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          addAnnotation: { page: pdfCurrentPage, type, text: text.trim() },
        }),
      });
      setOpenFile(res.file);
      setCommentText('');
      setHighlightText('');
      setFeedback(`Added ${type} on Page ${pdfCurrentPage}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add annotation.');
    }
  };

  // Real PDF Signature stamping using pdf-lib
  const stampSignatureOntoPdf = async () => {
    if (!openFile || openFile.category !== 'pdf' || !signCanvasRef.current) return;
    setBusy(true);
    try {
      const pngDataUrl = signCanvasRef.current.toDataURL('image/png');
      const pngBytes = base64ToUint8Array(pngDataUrl.split(',')[1]);
      const pdfDoc = await PDFDocument.load(base64ToUint8Array(rawBase64), {
        ignoreEncryption: true,
      });
      const pngImage = await pdfDoc.embedPng(pngBytes);
      const pages = pdfDoc.getPages();
      const page = pages[Math.min(pdfCurrentPage - 1, pages.length - 1)];
      page.drawImage(pngImage, { x: 40, y: 40, width: 140, height: 50 });
      const modified = await pdfDoc.save();
      const b64 = uint8ArrayToBase64(modified);
      const res = await apiFetch<{ file: ManagedFileRecord }>(`/api/files/${openFile.id}/content`, {
        method: 'PUT',
        body: JSON.stringify({
          base64Data: b64,
          historyNote: `Digital signature stamped on page ${pdfCurrentPage}`,
        }),
      });
      await saveFileBinaryToVault({
        id: res.file.id,
        name: res.file.name,
        mimeType: res.file.mimeType,
        base64: b64,
        sizeBytes: res.file.sizeBytes,
      });
      setShowSignPad(false);
      await handleOpenFile(res.file);
      setFeedback(`Digital signature stamped onto Page ${pdfCurrentPage} and saved.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to stamp signature onto PDF.');
    } finally {
      setBusy(false);
    }
  };

  // Advanced PDF Tools (pdf-lib)
  const mergeSelectedPdfs = async () => {
    if (mergeSelectedIds.length < 2) {
      setError('Select at least 2 PDF files to merge.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const merged = await PDFDocument.create();
      for (const id of mergeSelectedIds) {
        const meta = files.find((f) => f.id === id);
        const raw = meta
          ? await loadFileRawWithVault(meta)
          : await apiFetch<{ base64: string }>(`/api/files/${id}/raw`);
        const src = await PDFDocument.load(base64ToUint8Array(raw.base64), {
          ignoreEncryption: true,
        });
        const copied = await merged.copyPages(src, src.getPageIndices());
        copied.forEach((p) => merged.addPage(p));
      }
      const outBytes = await merged.save();
      const outB64 = uint8ArrayToBase64(outBytes);
      const res = await apiFetch<{ file: ManagedFileRecord }>('/api/files/upload', {
        method: 'POST',
        body: JSON.stringify({
          name: `Merged_${Date.now()}.pdf`,
          mimeType: 'application/pdf',
          base64Data: outB64,
        }),
      });
      await saveFileBinaryToVault({
        id: res.file.id,
        name: res.file.name,
        mimeType: res.file.mimeType,
        base64: outB64,
        sizeBytes: res.file.sizeBytes,
      });
      setFeedback('PDFs merged successfully & saved to Device Vault.');
      setMergeSelectedIds([]);
      await loadFiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF Merge failed.');
    } finally {
      setBusy(false);
    }
  };

  const splitOrExtractPdf = async () => {
    if (!splitSourceId) return;
    setBusy(true);
    setError('');
    try {
      const raw = await apiFetch<{ base64: string; name: string }>(
        `/api/files/${splitSourceId}/raw`
      );
      const src = await PDFDocument.load(base64ToUint8Array(raw.base64), {
        ignoreEncryption: true,
      });
      const total = src.getPageCount();
      const indices = splitPageRange
        .split(',')
        .map((n) => Number(n.trim()) - 1)
        .filter((i) => i >= 0 && i < total);
      if (indices.length === 0) {
        throw new Error(`Enter valid page numbers between 1 and ${total}.`);
      }
      const out = await PDFDocument.create();
      const copied = await out.copyPages(src, indices);
      copied.forEach((p) => out.addPage(p));
      const outBytes = await out.save();
      await apiFetch('/api/files/upload', {
        method: 'POST',
        body: JSON.stringify({
          name: `Extracted_${raw.name}`,
          mimeType: 'application/pdf',
          base64Data: uint8ArrayToBase64(outBytes),
        }),
      });
      setFeedback(`Extracted ${indices.length} page(s) into a new PDF.`);
      await loadFiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF split failed.');
    } finally {
      setBusy(false);
    }
  };

  const deletePageFromPdf = async () => {
    if (!splitSourceId) return;
    setBusy(true);
    setError('');
    try {
      const raw = await apiFetch<{ base64: string; name: string }>(
        `/api/files/${splitSourceId}/raw`
      );
      const doc = await PDFDocument.load(base64ToUint8Array(raw.base64), {
        ignoreEncryption: true,
      });
      const pageIdx = Number(deletePageNum) - 1;
      if (doc.getPageCount() <= 1 || pageIdx < 0 || pageIdx >= doc.getPageCount()) {
        throw new Error('Cannot delete the only page or invalid page number.');
      }
      doc.removePage(pageIdx);
      const outBytes = await doc.save();
      await apiFetch(`/api/files/${splitSourceId}/content`, {
        method: 'PUT',
        body: JSON.stringify({
          base64Data: uint8ArrayToBase64(outBytes),
          historyNote: `Deleted page ${deletePageNum}`,
        }),
      });
      setFeedback(`Deleted page ${deletePageNum} from ${raw.name}.`);
      await loadFiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Page delete failed.');
    } finally {
      setBusy(false);
    }
  };

  const rotateAndCompressPdf = async (mode: 'rotate' | 'compress') => {
    if (!splitSourceId) return;
    setBusy(true);
    setError('');
    try {
      const raw = await apiFetch<{ base64: string; name: string }>(
        `/api/files/${splitSourceId}/raw`
      );
      const doc = await PDFDocument.load(base64ToUint8Array(raw.base64), {
        ignoreEncryption: true,
      });
      if (mode === 'rotate') {
        doc.getPages().forEach((p) => {
          const cur = p.getRotation().angle;
          p.setRotation(degrees((cur + 90) % 360));
        });
      }
      const outBytes = await doc.save({ useObjectStreams: true });
      await apiFetch(`/api/files/${splitSourceId}/content`, {
        method: 'PUT',
        body: JSON.stringify({
          base64Data: uint8ArrayToBase64(outBytes),
          historyNote: mode === 'rotate' ? 'Rotated all pages 90°' : 'Compressed PDF streams',
        }),
      });
      setFeedback(
        mode === 'rotate' ? 'All PDF pages rotated 90° and saved.' : 'PDF compressed and saved.'
      );
      await loadFiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF operation failed.');
    } finally {
      setBusy(false);
    }
  };

  const convertToPdf = async (source: ManagedFileRecord) => {
    setBusy(true);
    setError('');
    try {
      const raw = await apiFetch<{ base64: string }>(`/api/files/${source.id}/raw`);
      const bytes = base64ToUint8Array(raw.base64);
      let outPdfBytes: Uint8Array;

      if (source.category === 'image') {
        const pdfDoc = await PDFDocument.create();
        const img =
          source.extension === 'png'
            ? await pdfDoc.embedPng(bytes)
            : await pdfDoc.embedJpg(bytes);
        const page = pdfDoc.addPage([img.width, img.height]);
        page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
        outPdfBytes = await pdfDoc.save();
      } else {
        const doc = new jsPDF();
        let bodyText = '';
        if (source.category === 'word' && source.extension === 'docx') {
          const res = await mammoth.extractRawText({ arrayBuffer: bytes.buffer as ArrayBuffer });
          bodyText = res.value;
        } else if (source.category === 'excel') {
          const wb = new ExcelJS.Workbook();
          await wb.xlsx.load(bytes.buffer as ArrayBuffer);
          const lines: string[] = [];
          wb.eachSheet((ws) => {
            lines.push(`=== Sheet: ${ws.name} ===`);
            ws.eachRow((r) => {
              const vals = Array.isArray(r.values) ? r.values.slice(1) : [];
              lines.push(vals.map((v) => String(v ?? '')).join(' | '));
            });
          });
          bodyText = lines.join('\n');
        } else {
          bodyText = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        }
        const wrapped = doc.splitTextToSize(bodyText || source.name, 180);
        doc.text(wrapped, 15, 20);
        outPdfBytes = new Uint8Array(doc.output('arraybuffer'));
      }

      const outB64 = uint8ArrayToBase64(outPdfBytes);
      const res = await apiFetch<{ file: ManagedFileRecord }>('/api/files/upload', {
        method: 'POST',
        body: JSON.stringify({
          name: `${source.name.replace(/\.[^.]+$/, '')}.pdf`,
          mimeType: 'application/pdf',
          base64Data: outB64,
        }),
      });
      await saveFileBinaryToVault({
        id: res.file.id,
        name: res.file.name,
        mimeType: res.file.mimeType,
        base64: outB64,
        sizeBytes: res.file.sizeBytes,
      });
      setFeedback(`Converted ${source.name} to PDF inside File Manager.`);
      await loadFiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF conversion failed.');
    } finally {
      setBusy(false);
    }
  };

  const runAiAssistant = async (
    task: 'summary' | 'qa' | 'highlight' | 'search' | 'translate' | 'missing_fields' | 'extract_info'
  ) => {
    if (!openFile) return;
    setAiBusy(true);
    setError('');
    try {
      let textPayload = textContent;
      let imagePayload: string | undefined;
      if (openFile.category === 'excel') {
        textPayload = excelSheets
          .map((s) => `Sheet ${s.name}:\n` + s.rows.map((r) => r.join(', ')).join('\n'))
          .join('\n\n');
      } else if (openFile.category === 'powerpoint') {
        textPayload = pptSlides.map((s, i) => `Slide ${i + 1}: ${s}`).join('\n');
      } else if (openFile.category === 'image') {
        imagePayload = `data:${openFile.mimeType || 'image/png'};base64,${rawBase64}`;
      } else if (openFile.category === 'pdf') {
        textPayload = `PDF file: ${openFile.name} (${pdfPageCount} pages). Annotations: ${openFile.annotations.map((a) => a.text).join('; ')}`;
      }

      const res = await apiFetch<{ output: string }>('/api/ai/file-assistant', {
        method: 'POST',
        body: JSON.stringify({
          task,
          fileName: openFile.name,
          textContent: textPayload,
          imageDataUrl: imagePayload,
          query: aiQuery,
          targetLanguage: aiLang,
        }),
      });
      setAiOutput(res.output);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI File Assistant failed.');
    } finally {
      setAiBusy(false);
    }
  };

  const runImageOcr = async () => {
    if (!openFile || openFile.category !== 'image') return;
    setAiBusy(true);
    try {
      const dataUrl = `data:${openFile.mimeType || 'image/png'};base64,${rawBase64}`;
      const res = await apiFetch<{ extractedText: string }>('/api/ai/ocr', {
        method: 'POST',
        body: JSON.stringify({ images: [dataUrl], mode: 'auto', languageHint: 'English, Hindi' }),
      });
      setAiOutput(res.extractedText || 'No text detected.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OCR failed.');
    } finally {
      setAiBusy(false);
    }
  };

  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = files.filter((f) => {
      if (filterCat === 'favorites' && !f.favoriteBy.includes(currentUser.id)) return false;
      if (filterCat === 'recent' && !f.lastOpenedAt) return false;
      if (
        filterCat !== 'all' &&
        filterCat !== 'favorites' &&
        filterCat !== 'recent' &&
        f.category !== filterCat
      ) {
        return false;
      }
      if (q && !f.name.toLowerCase().includes(q) && !f.extension.includes(q)) return false;
      return true;
    });
    if (sortBy === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    else if (sortBy === 'size') list = [...list].sort((a, b) => b.sizeBytes - a.sizeBytes);
    else list = [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return list;
  }, [files, search, filterCat, sortBy, currentUser.id]);

  // Built-in Viewer Screen
  if (openFile) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setOpenFile(null)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 flex items-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to File Manager
            </button>
            <CategoryIcon cat={openFile.category} />
            <div>
              <div className="text-sm font-bold">{openFile.name}</div>
              <div className="text-[11px] font-mono text-slate-500">
                {openFile.extension.toUpperCase()} · {formatBytes(openFile.sizeBytes)} · Owner:{' '}
                {openFile.ownerId}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {(openFile.category === 'pdf' || openFile.category === 'image') && (
              <>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(50, z - 15))}
                  className="p-1.5 rounded border border-slate-300 dark:border-slate-700"
                  title="Zoom Out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono w-12 text-center">{zoom}%</span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(220, z + 15))}
                  className="p-1.5 rounded border border-slate-300 dark:border-slate-700"
                  title="Zoom In"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 flex items-center gap-1"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  Rotate
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 flex items-center gap-1"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={() => downloadFile(openFile)}
              className="px-2.5 py-1.5 rounded bg-slate-900 dark:bg-blue-600 text-white flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" />
              Download
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        {feedback && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
            {feedback}
          </div>
        )}

        <div className="grid lg:grid-cols-12 gap-5">
          {/* Main Viewer Stage */}
          <div className="lg:col-span-8 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-4 space-y-4">
            {openFile.category === 'pdf' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800 text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPdfCurrentPage((p) => Math.max(1, p - 1))}
                      className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700"
                    >
                      Prev Page
                    </button>
                    <span className="font-mono">
                      Page {pdfCurrentPage} / {pdfPageCount}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPdfCurrentPage((p) => Math.min(pdfPageCount, p + 1))}
                      className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700"
                    >
                      Next Page
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowSignPad((v) => !v)}
                      className="px-2.5 py-1 rounded bg-blue-600 text-white flex items-center gap-1"
                    >
                      <PenTool className="w-3.5 h-3.5" />
                      Digital Signature
                    </button>
                  </div>
                </div>

                {openFile.passwordProtected && (
                  <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 text-xs flex items-center gap-2">
                    <span>Password-Protected PDF:</span>
                    <input
                      type="password"
                      value={pdfPasswordInput}
                      onChange={(e) => setPdfPasswordInput(e.target.value)}
                      placeholder="Enter PDF password if prompted by viewer"
                      className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                )}

                {showSignPad && (
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="text-xs font-bold">Draw Digital Signature (Stamps onto Page {pdfCurrentPage})</div>
                    <canvas
                      ref={signCanvasRef}
                      width={380}
                      height={120}
                      onMouseDown={(e) => {
                        drawingRef.current = true;
                        const ctx = signCanvasRef.current?.getContext('2d');
                        if (!ctx || !signCanvasRef.current) return;
                        const rect = signCanvasRef.current.getBoundingClientRect();
                        ctx.beginPath();
                        ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
                      }}
                      onMouseMove={(e) => {
                        if (!drawingRef.current) return;
                        const ctx = signCanvasRef.current?.getContext('2d');
                        if (!ctx || !signCanvasRef.current) return;
                        const rect = signCanvasRef.current.getBoundingClientRect();
                        ctx.lineWidth = 2;
                        ctx.strokeStyle = '#0f172a';
                        ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
                        ctx.stroke();
                      }}
                      onMouseUp={() => {
                        drawingRef.current = false;
                      }}
                      className="bg-white border border-slate-300 rounded-lg cursor-crosshair"
                    />
                    <div className="flex gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          const ctx = signCanvasRef.current?.getContext('2d');
                          if (ctx && signCanvasRef.current) {
                            ctx.clearRect(0, 0, signCanvasRef.current.width, signCanvasRef.current.height);
                          }
                        }}
                        className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700"
                      >
                        Clear
                      </button>
                      <button
                        type="button"
                        onClick={stampSignatureOntoPdf}
                        className="px-3 py-1.5 rounded bg-slate-900 dark:bg-blue-600 text-white font-medium"
                      >
                        Stamp & Save Signed PDF
                      </button>
                    </div>
                  </div>
                )}

                <div className="overflow-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 h-[480px] flex items-center justify-center">
                  {blobUrl && (
                    <iframe
                      title={openFile.name}
                      src={`${blobUrl}#page=${pdfCurrentPage}`}
                      style={{
                        transform: `scale(${zoom / 100}) rotate(${rotation}deg)`,
                        transformOrigin: 'center center',
                      }}
                      className="w-full h-full bg-white"
                    />
                  )}
                </div>

                {/* Document Editing Tools: Highlight & Comments */}
                <div className="grid sm:grid-cols-2 gap-3 pt-2 text-xs">
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={highlightText}
                      onChange={(e) => setHighlightText(e.target.value)}
                      placeholder="Highlight note / text excerpt..."
                      className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <button
                      type="button"
                      onClick={() => addAnnotationToOpenFile('highlight', highlightText)}
                      className="px-2.5 py-1.5 rounded bg-amber-500 text-white flex items-center gap-1"
                    >
                      <Highlighter className="w-3.5 h-3.5" />
                      Highlight
                    </button>
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="Add annotation or comment..."
                      className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <button
                      type="button"
                      onClick={() => addAnnotationToOpenFile('comment', commentText)}
                      className="px-2.5 py-1.5 rounded bg-slate-900 dark:bg-blue-600 text-white flex items-center gap-1"
                    >
                      <MessageSquarePlus className="w-3.5 h-3.5" />
                      Comment
                    </button>
                  </div>
                </div>
                {openFile.annotations.length > 0 && (
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 space-y-1 text-xs">
                    <div className="font-semibold text-slate-500">Annotations & Highlights</div>
                    {openFile.annotations.map((ann) => (
                      <div key={ann.id} className="flex justify-between">
                        <span>
                          <span className="font-mono uppercase text-[10px] mr-1.5">[{ann.type}]</span>
                          {ann.text}
                        </span>
                        <span className="font-mono text-slate-400">p.{ann.page}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {(openFile.category === 'text' || openFile.category === 'word') && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold">
                    {openFile.category === 'word'
                      ? 'Word Document Viewer & Editor'
                      : `${openFile.extension.toUpperCase()} Built-In Editor`}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => navigator.clipboard.writeText(textContent)}
                      className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      Copy Text
                    </button>
                    {openFile.category === 'word' && (
                      <button
                        type="button"
                        onClick={() => convertToPdf(openFile)}
                        className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700"
                      >
                        Word to PDF
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={saveEditedText}
                      disabled={busy}
                      className="px-3 py-1.5 rounded bg-slate-900 dark:bg-blue-600 text-white flex items-center gap-1"
                    >
                      <Save className="w-3.5 h-3.5" />
                      Save Changes
                    </button>
                  </div>
                </div>
                <textarea
                  rows={18}
                  value={textContent}
                  onChange={(e) => setTextContent(e.target.value)}
                  className="w-full p-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
            )}

            {openFile.category === 'excel' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex gap-1.5">
                    {excelSheets.map((s, idx) => (
                      <button
                        key={s.name + idx}
                        type="button"
                        onClick={() => setActiveSheetIdx(idx)}
                        className={`px-3 py-1 rounded border ${
                          activeSheetIdx === idx
                            ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600'
                            : 'border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {s.name}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => convertToPdf(openFile)}
                      className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700"
                    >
                      Excel to PDF
                    </button>
                    <button
                      type="button"
                      onClick={saveEditedExcel}
                      className="px-3 py-1.5 rounded bg-slate-900 dark:bg-blue-600 text-white flex items-center gap-1"
                    >
                      <Save className="w-3.5 h-3.5" />
                      Save .XLSX
                    </button>
                  </div>
                </div>
                <div className="overflow-auto max-h-[440px] border border-slate-200 dark:border-slate-800 rounded-lg">
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {(excelSheets[activeSheetIdx]?.rows || []).map((row, rIdx) => (
                        <tr key={rIdx}>
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className="border-r border-slate-100 dark:border-slate-800 p-1 min-w-[90px]"
                            >
                              <input
                                type="text"
                                value={cell}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setExcelSheets((prev) =>
                                    prev.map((sh, sIdx) =>
                                      sIdx !== activeSheetIdx
                                        ? sh
                                        : {
                                            ...sh,
                                            rows: sh.rows.map((r, ri) =>
                                              ri !== rIdx
                                                ? r
                                                : r.map((c, ci) => (ci === cIdx ? val : c))
                                            ),
                                          }
                                    )
                                  );
                                }}
                                className="w-full px-1.5 py-1 bg-transparent focus:bg-white dark:focus:bg-slate-950 rounded"
                              />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {openFile.category === 'powerpoint' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-semibold">
                    Slide {activeSlideIdx + 1} of {pptSlides.length}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveSlideIdx((i) => Math.max(0, i - 1))}
                      className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700"
                    >
                      Prev Slide
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setActiveSlideIdx((i) => Math.min(pptSlides.length - 1, i + 1))
                      }
                      className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700"
                    >
                      Next Slide
                    </button>
                    <button
                      type="button"
                      onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}
                      className="px-3 py-1 rounded bg-slate-900 dark:bg-blue-600 text-white flex items-center gap-1"
                    >
                      <Maximize2 className="w-3 h-3" />
                      Fullscreen
                    </button>
                  </div>
                </div>
                <div className="min-h-[300px] p-8 rounded-xl bg-slate-900 text-white flex items-center justify-center text-center">
                  <p className="text-base leading-relaxed max-w-xl">
                    {pptSlides[activeSlideIdx]}
                  </p>
                </div>
              </div>
            )}

            {openFile.category === 'image' && (
              <div className="space-y-3">
                <div className="flex justify-end gap-2 text-xs">
                  <button
                    type="button"
                    onClick={runImageOcr}
                    className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700"
                  >
                    Extract Text (OCR)
                  </button>
                  <button
                    type="button"
                    onClick={() => convertToPdf(openFile)}
                    className="px-3 py-1.5 rounded bg-slate-900 dark:bg-blue-600 text-white"
                  >
                    Image to PDF
                  </button>
                </div>
                <div className="overflow-auto h-[420px] flex items-center justify-center bg-slate-100 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800">
                  {blobUrl && (
                    <img
                      src={blobUrl}
                      alt={openFile.name}
                      style={{
                        transform: `scale(${zoom / 100}) rotate(${rotation}deg)`,
                      }}
                      className="max-h-full object-contain transition-transform"
                    />
                  )}
                </div>
              </div>
            )}

            {openFile.category === 'archive' && (
              <div className="space-y-3 text-xs">
                <div className="font-bold">ZIP Archive Contents ({zipEntries.length})</div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                  {zipEntries.map((ent) => (
                    <div key={ent.name} className="p-2.5 flex items-center justify-between">
                      <div>
                        <span className="font-mono font-medium">{ent.name}</span>
                        {!ent.dir && (
                          <span className="ml-2 text-slate-400">{formatBytes(ent.size)}</span>
                        )}
                      </div>
                      {!ent.dir && (
                        <button
                          type="button"
                          onClick={() => extractAndOpenZipEntry(ent.name)}
                          className="px-2.5 py-1 rounded bg-slate-900 dark:bg-blue-600 text-white"
                        >
                          Open File
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* AI File Assistant Sidebar */}
          <div className="lg:col-span-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-4 space-y-4">
            <div className="text-sm font-bold flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-blue-600" />
              AI File Assistant
            </div>

            <div className="grid grid-cols-2 gap-1.5 text-xs">
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => runAiAssistant('summary')}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-left font-medium"
              >
                Document Summary
              </button>
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => runAiAssistant('highlight')}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-left font-medium"
              >
                Important Highlights
              </button>
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => runAiAssistant('missing_fields')}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-left font-medium"
              >
                Missing Fields Check
              </button>
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => runAiAssistant('extract_info')}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-left font-medium"
              >
                Extract Information
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <input
                type="text"
                value={aiQuery}
                onChange={(e) => setAiQuery(e.target.value)}
                placeholder="Ask question or Search Name / Date / ID..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() => runAiAssistant('qa')}
                  className="flex-1 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white font-medium"
                >
                  Ask About File
                </button>
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() => runAiAssistant('search')}
                  className="flex-1 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium"
                >
                  Search ID / Name
                </button>
              </div>
            </div>

            <div className="flex gap-1.5 text-xs">
              <select
                value={aiLang}
                onChange={(e) => setAiLang(e.target.value as SupportedLanguage)}
                className="flex-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => runAiAssistant('translate')}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium"
              >
                Translate File
              </button>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 min-h-[180px] max-h-80 overflow-y-auto text-xs whitespace-pre-wrap leading-relaxed">
              {aiBusy
                ? 'Analyzing document...'
                : aiOutput || 'Choose an AI File Assistant action above to inspect this document.'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const pdfFiles = files.filter((f) => f.category === 'pdf');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight">
            In-Built File Manager & File Opener
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Open, view, edit, and convert PDF, Word, Excel, PowerPoint, Images, Text, and ZIP
            files inside the portal.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('manager')}
              className={`px-3 py-1.5 rounded-md font-medium ${
                activeTab === 'manager' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500'
              }`}
            >
              File Manager ({files.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pdf_tools')}
              className={`px-3 py-1.5 rounded-md font-medium ${
                activeTab === 'pdf_tools' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500'
              }`}
            >
              Advanced PDF Tools
            </button>
          </div>

          <label className="cursor-pointer px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg flex items-center gap-1.5">
            <Upload className="w-3.5 h-3.5" />
            {busy ? 'Uploading...' : 'Upload / Open File'}
            <input
              type="file"
              accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.webp,.gif,.txt,.csv,.json,.zip"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) uploadBrowserFile(f);
              }}
            />
          </label>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4" />
          {feedback}
        </div>
      )}

      {activeTab === 'manager' ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search files by name or format..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <select
              value={filterCat}
              onChange={(e) => setFilterCat(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="all">All Files</option>
              <option value="recent">Recent Files</option>
              <option value="favorites">Favorite Files</option>
              <option value="pdf">PDF</option>
              <option value="word">Word (DOC/DOCX)</option>
              <option value="excel">Excel (XLS/XLSX)</option>
              <option value="powerpoint">PowerPoint (PPT/PPTX)</option>
              <option value="image">Images</option>
              <option value="text">Text / CSV / JSON</option>
              <option value="archive">ZIP Archives</option>
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'recent' | 'name' | 'size')}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="recent">Sort: Modified Date</option>
              <option value="name">Sort: Name</option>
              <option value="size">Sort: Size</option>
            </select>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
            {filteredFiles.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No files match this filter. Upload a PDF, Word, Excel, PowerPoint, Image, Text, or
                ZIP file above.
              </div>
            ) : (
              filteredFiles.map((f) => {
                const isFav = f.favoriteBy.includes(currentUser.id);
                const canDelete = isAdmin;
                return (
                  <div
                    key={f.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <div
                      onClick={() => handleOpenFile(f)}
                      className="flex items-center gap-3 cursor-pointer min-w-0 flex-1"
                    >
                      <CategoryIcon cat={f.category} />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">{f.name}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {f.extension.toUpperCase()} · {formatBytes(f.sizeBytes)} · Modified{' '}
                          {new Date(f.updatedAt).toLocaleDateString()} · Owner {f.ownerId}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <button
                        type="button"
                        onClick={() => handleOpenFile(f)}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white font-medium"
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/files/${f.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ toggleFavorite: true }),
                          });
                          loadFiles();
                        }}
                        className={`p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 ${
                          isFav ? 'text-amber-500' : 'text-slate-400'
                        }`}
                        title="Favorite"
                      >
                        <Star className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenameTarget({ id: f.id, name: f.name })}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700"
                        title="Rename"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/files/${f.id}/duplicate`, { method: 'POST' });
                          loadFiles();
                        }}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700"
                        title="Duplicate"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadFile(f)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700"
                        title="Download"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setInfoModalFile(f)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700"
                        title="Metadata & History"
                      >
                        <Info className="w-3.5 h-3.5" />
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={async () => {
                            setError('');
                            try {
                              await apiFetch(`/api/files/${f.id}`, { method: 'DELETE' });
                              await deleteFileBinaryFromVault(f.id);
                              setFeedback(`Deleted ${f.name}`);
                              loadFiles();
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'Failed to delete file.');
                            }
                          }}
                          className="p-1.5 rounded-lg border border-red-300 text-red-600"
                          title="Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      ) : (
        /* Advanced PDF & Conversion Tools */
        <div className="grid md:grid-cols-2 gap-6 text-xs">
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold flex items-center gap-1.5">
              <Layers className="w-4 h-4" />
              Merge Multiple PDFs
            </h3>
            {pdfFiles.length < 2 ? (
              <p className="text-slate-500">Upload at least 2 PDF files to merge them.</p>
            ) : (
              <>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {pdfFiles.map((pf) => (
                    <label key={pf.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={mergeSelectedIds.includes(pf.id)}
                        onChange={(e) =>
                          setMergeSelectedIds((prev) =>
                            e.target.checked
                              ? [...prev, pf.id]
                              : prev.filter((id) => id !== pf.id)
                          )
                        }
                      />
                      <span>{pf.name}</span>
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={mergeSelectedPdfs}
                  className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 text-white font-medium"
                >
                  Merge Selected PDFs
                </button>
              </>
            )}
          </div>

          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold">Split / Extract / Rotate / Compress / Delete Pages</h3>
            <select
              value={splitSourceId}
              onChange={(e) => setSplitSourceId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">Select a PDF...</option>
              {pdfFiles.map((pf) => (
                <option key={pf.id} value={pf.id}>
                  {pf.name}
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <input
                type="text"
                value={splitPageRange}
                onChange={(e) => setSplitPageRange(e.target.value)}
                placeholder="Pages to extract/reorder (e.g. 1,2)"
                className="flex-1 px-3 py-1.5 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="button"
                onClick={splitOrExtractPdf}
                className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white"
              >
                Split / Extract
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => rotateAndCompressPdf('rotate')}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Rotate All Pages 90°
              </button>
              <button
                type="button"
                onClick={() => rotateAndCompressPdf('compress')}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Compress PDF
              </button>
              <div className="flex gap-1">
                <input
                  type="number"
                  min={1}
                  value={deletePageNum}
                  onChange={(e) => setDeletePageNum(e.target.value)}
                  className="w-14 px-2 py-1 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  type="button"
                  onClick={deletePageFromPdf}
                  className="px-2.5 py-1 rounded border border-red-300 text-red-600"
                >
                  Delete Page
                </button>
              </div>
            </div>
          </div>

          <div className="md:col-span-2 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold">Convert Image / Word / Excel / Text to PDF</h3>
            <div className="flex flex-wrap gap-2">
              {files
                .filter((f) => f.category !== 'pdf' && f.category !== 'archive')
                .map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => convertToPdf(f)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Convert {f.name} → PDF
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Rename Modal */}
      <AnimatePresence>
        {renameTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          >
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-sm w-full p-5 space-y-4">
              <h3 className="text-sm font-bold">Rename File</h3>
              <input
                type="text"
                value={renameTarget.name}
                onChange={(e) => setRenameTarget({ ...renameTarget, name: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <div className="flex justify-end gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setRenameTarget(null)}
                  className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/files/${renameTarget.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ rename: renameTarget.name }),
                    });
                    setRenameTarget(null);
                    loadFiles();
                  }}
                  className="px-3 py-1.5 rounded bg-slate-900 dark:bg-blue-600 text-white"
                >
                  Save Name
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Metadata & File History Modal */}
      <AnimatePresence>
        {infoModalFile && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          >
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold flex items-center gap-1.5">
                  <History className="w-4 h-4" />
                  File Metadata & History
                </h3>
                <button type="button" onClick={() => setInfoModalFile(null)}>
                  Close
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                <div>Name: {infoModalFile.name}</div>
                <div>Type: {infoModalFile.extension.toUpperCase()}</div>
                <div>Size: {formatBytes(infoModalFile.sizeBytes)}</div>
                <div>Owner: {infoModalFile.ownerId}</div>
                <div>Created: {new Date(infoModalFile.createdAt).toLocaleString()}</div>
                <div>Modified: {new Date(infoModalFile.updatedAt).toLocaleString()}</div>
              </div>
              <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {infoModalFile.history.map((h, i) => (
                  <div key={i} className="py-2 flex justify-between">
                    <span>{h.action}</span>
                    <span className="font-mono text-slate-400">{h.by}</span>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
