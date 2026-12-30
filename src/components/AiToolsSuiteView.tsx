import React, { useState } from 'react';
import { jsPDF } from 'jspdf';
import {
  BookOpen,
  Copy,
  FileText,
  Languages,
  Mic,
  Search,
  Send,
  Sparkles,
  Upload,
  Volume2,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { PublicUser, SupportedLanguage } from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';
import { SUPPORTED_LANGUAGES } from '../lib/i18n.ts';

interface AiToolsSuiteViewProps {
  activeTool: 'circle' | 'ocr' | 'translator' | 'tutorials';
  currentUser: PublicUser;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

const TUTORIAL_MODULES = [
  {
    id: 'login-security',
    title: '01. Common Login & IP Address Security',
    image: '/src/assets/images/tutorial_login_security_1796929583236.jpg',
    steps: [
      'Open the Common Login Page and enter your registered Email and Password (no OTP required).',
      'Agents complete the Registered Mobile Number database cross-check step before dashboard access.',
      'All sign-ins record IP Address, Device Type, OS, Browser, and IST timestamp for Admin security review.',
    ],
  },
  {
    id: 'work-lifecycle',
    title: '02. Work Lifecycle, Verification & Completed Storage',
    image: '/src/assets/images/tutorial_work_management_1796929584930.jpg',
    steps: [
      'Work enters Today’s Work automatically, rolls into Pending after its scheduled date, and moves to Verification Pending.',
      'In Verification Pending, write what is happening now and choose Rejected, Pending/Validation (Processing), or Processed.',
      'Processed / Completed clears raw work files while storing the person’s name & compressed photo(s) in Completed Work. Accounts are never deleted.',
    ],
  },
  {
    id: 'ai-photo-matching',
    title: '03. AI Photo Matching & Archival B&W Copy',
    image: '/src/assets/images/tutorial_ai_photo_match_1796929585101.jpg',
    steps: [
      'Open AI Photo Match on any work record and provide a reference photo plus camera capture or upload.',
      'The system preserves the original photo, generates a Black & White copy, and computes AI similarity.',
      'Low confidence or mismatched photos are flagged for Manual Review; AI matching alone is not final proof.',
    ],
  },
  {
    id: 'excel-analytics',
    title: '04. Analytics Pie Charts & Excel (.xlsx) Export',
    image: '/src/assets/images/tutorial_excel_analytics_1796929585422.jpg',
    steps: [
      'Open Work Reports & Analytics to inspect active workload distribution and Highest-to-Lowest rankings.',
      'Filter across Daily, Weekly, Monthly, or Yearly timeframes.',
      'Export Single Agent, Multiple Agent, or All Agents workbooks directly in .xlsx format.',
    ],
  },
];

export const AiToolsSuiteView: React.FC<AiToolsSuiteViewProps> = ({ activeTool, currentUser }) => {
  // Circle to Search state
  const [circleText, setCircleText] = useState('');
  const [circleImage, setCircleImage] = useState('');
  const [circleLang, setCircleLang] = useState<SupportedLanguage>(currentUser.language);
  const [circleResult, setCircleResult] = useState<{
    answer: string;
    sources: Array<{ title: string; uri: string }>;
  } | null>(null);
  const [circleBusy, setCircleBusy] = useState(false);

  // OCR state
  const [ocrImages, setOcrImages] = useState<string[]>([]);
  const [ocrMode, setOcrMode] = useState<'auto' | 'printed' | 'handwritten'>('auto');
  const [ocrLangHint, setOcrLangHint] = useState('English, Hindi, Bengali');
  const [ocrText, setOcrText] = useState('');
  const [ocrBusy, setOcrBusy] = useState(false);

  // Translator state
  const [trSourceLang, setTrSourceLang] = useState('Auto-detect');
  const [trTargetLang, setTrTargetLang] = useState<SupportedLanguage>(currentUser.language);
  const [trInput, setTrInput] = useState('');
  const [trOutput, setTrOutput] = useState('');
  const [trDetected, setTrDetected] = useState('');
  const [trBusy, setTrBusy] = useState(false);

  // Tutorials & Assistant state
  const [selectedTutorial, setSelectedTutorial] = useState(TUTORIAL_MODULES[0]);
  const [tutQuestion, setTutQuestion] = useState('');
  const [tutLang, setTutLang] = useState<SupportedLanguage>(currentUser.language);
  const [tutMessages, setTutMessages] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>(
    []
  );
  const [tutBusy, setTutBusy] = useState(false);
  const [error, setError] = useState('');

  const runCircleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setCircleBusy(true);
    try {
      const res = await apiFetch<{
        answer: string;
        sources: Array<{ title: string; uri: string }>;
      }>('/api/ai/circle-search', {
        method: 'POST',
        body: JSON.stringify({
          selectedText: circleText || undefined,
          imageDataUrl: circleImage || undefined,
          targetLanguage: circleLang,
        }),
      });
      setCircleResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Circle to Search failed.');
    } finally {
      setCircleBusy(false);
    }
  };

  const runOcr = async () => {
    if (ocrImages.length === 0) return;
    setError('');
    setOcrBusy(true);
    try {
      const res = await apiFetch<{ extractedText: string }>('/api/ai/ocr', {
        method: 'POST',
        body: JSON.stringify({
          images: ocrImages,
          mode: ocrMode,
          languageHint: ocrLangHint,
        }),
      });
      setOcrText(res.extractedText || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OCR failed.');
    } finally {
      setOcrBusy(false);
    }
  };

  const exportTxt = () => {
    const blob = new Blob([ocrText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'extracted_text.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportPdf = () => {
    const doc = new jsPDF();
    const lines = doc.splitTextToSize(ocrText || 'No text extracted.', 180);
    doc.text(lines, 15, 20);
    doc.save('extracted_text.pdf');
  };

  const runTranslate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setTrBusy(true);
    try {
      const res = await apiFetch<{ detectedLanguage: string; translatedText: string }>(
        '/api/ai/translate',
        {
          method: 'POST',
          body: JSON.stringify({
            text: trInput,
            sourceLang: trSourceLang === 'Auto-detect' ? 'auto' : trSourceLang,
            targetLang: trTargetLang,
          }),
        }
      );
      setTrDetected(res.detectedLanguage);
      setTrOutput(res.translatedText);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Translation failed.');
    } finally {
      setTrBusy(false);
    }
  };

  const startVoiceDictation = (onResult: (text: string) => void) => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        start: () => void;
      };
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      setError('Speech recognition is not supported in this browser.');
      return;
    }
    const recognition = new Rec();
    recognition.lang = 'en-IN';
    recognition.onresult = (ev) => {
      const transcript = ev.results[0]?.[0]?.transcript || '';
      if (transcript) onResult(transcript);
    };
    recognition.start();
  };

  const speakText = (text: string) => {
    if (!text || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    window.speechSynthesis.speak(utter);
  };

  const askAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tutQuestion.trim()) return;
    const q = tutQuestion.trim();
    setTutQuestion('');
    setTutMessages((prev) => [...prev, { role: 'user', text: q }]);
    setTutBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ reply: string }>('/api/ai/tutorial-assistant', {
        method: 'POST',
        body: JSON.stringify({ question: q, language: tutLang }),
      });
      setTutMessages((prev) => [...prev, { role: 'assistant', text: res.reply }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assistant request failed.');
    } finally {
      setTutBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {activeTool === 'circle' && (
        <div className="space-y-6">
          <div>
            <h2 className="text-xl font-bold tracking-tight">Circle to Search</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select or paste text, or upload an image/screenshot for instant object
              identification, translation, AI explanation, and search results.
            </p>
          </div>
          <form
            onSubmit={runCircleSearch}
            className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4"
          >
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  Selected Text or Query
                </label>
                <textarea
                  rows={4}
                  value={circleText}
                  onChange={(e) => setCircleText(e.target.value)}
                  placeholder="Paste or type selected text to identify, translate, or search..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-500">
                  Image / Region Selection (Optional)
                </label>
                <label className="block cursor-pointer px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-center">
                  <Upload className="w-3.5 h-3.5 inline mr-1.5" />
                  Upload Image or Screenshot
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) setCircleImage(await readFileAsDataUrl(f));
                    }}
                  />
                </label>
                {circleImage && (
                  <img
                    src={circleImage}
                    alt="Selected region"
                    className="w-full h-28 object-contain rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                  />
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500">Translate Output Into:</span>
                <select
                  value={circleLang}
                  onChange={(e) => setCircleLang(e.target.value as SupportedLanguage)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={circleBusy || (!circleText.trim() && !circleImage)}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg flex items-center gap-1.5 disabled:opacity-50"
              >
                <Search className="w-3.5 h-3.5" />
                {circleBusy ? 'Analyzing...' : 'Search & Identify'}
              </button>
            </div>
          </form>

          <AnimatePresence mode="wait">
            {circleResult && (
              <motion.div
                key={circleResult.answer.slice(0, 24)}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3"
              >
                <h3 className="text-sm font-bold">Identification, Translation & Explanation</h3>
                <div className="text-sm whitespace-pre-wrap leading-relaxed text-slate-700 dark:text-slate-300">
                  {circleResult.answer}
                </div>
                {circleResult.sources.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1">
                    <div className="text-xs font-semibold text-slate-500">Search Sources</div>
                    <div className="flex flex-wrap gap-3 text-xs">
                      {circleResult.sources.map((s) => (
                        <a
                          key={s.uri}
                          href={s.uri}
                          target="_blank"
                          rel="noreferrer"
                          className="text-blue-600 dark:text-blue-400 underline"
                        >
                          {s.title}
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {activeTool === 'ocr' && (
        <div className="space-y-6">
          <div>
            <h2 className="text-xl font-bold tracking-tight">Image to Text Converter (OCR)</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Extract printed or handwritten text from multiple JPG/PNG screenshots in Bengali,
              Hindi, English, and more. Export directly to TXT or PDF.
            </p>
          </div>
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4">
            <div className="grid sm:grid-cols-3 gap-3">
              <label className="cursor-pointer px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-center flex items-center justify-center gap-1.5">
                <Upload className="w-3.5 h-3.5" />
                Select Images ({ocrImages.length})
                <input
                  type="file"
                  multiple
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const files = Array.from(e.target.files || []);
                    const urls = await Promise.all(files.map(readFileAsDataUrl));
                    setOcrImages(urls);
                  }}
                />
              </label>
              <select
                value={ocrMode}
                onChange={(e) => setOcrMode(e.target.value as 'auto' | 'printed' | 'handwritten')}
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="auto">Auto (Printed + Handwritten)</option>
                <option value="printed">Printed Text OCR</option>
                <option value="handwritten">Handwritten Text OCR</option>
              </select>
              <input
                type="text"
                value={ocrLangHint}
                onChange={(e) => setOcrLangHint(e.target.value)}
                placeholder="Language hint (e.g. Bengali, Hindi, English)"
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            {ocrImages.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {ocrImages.map((src, i) => (
                  <img
                    key={i}
                    src={src}
                    alt={`OCR source ${i + 1}`}
                    className="w-20 h-20 object-cover rounded-lg border border-slate-200 dark:border-slate-800"
                  />
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={ocrBusy || ocrImages.length === 0}
              onClick={runOcr}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg disabled:opacity-50"
            >
              {ocrBusy ? 'Extracting Text...' : 'Extract Text from Image(s)'}
            </button>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-500">Editable Extracted Text</label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => navigator.clipboard.writeText(ocrText)}
                    className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" />
                    Copy
                  </button>
                  <button
                    type="button"
                    onClick={exportTxt}
                    className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 flex items-center gap-1"
                  >
                    <FileText className="w-3 h-3" />
                    TXT
                  </button>
                  <button
                    type="button"
                    onClick={exportPdf}
                    className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 flex items-center gap-1"
                  >
                    <FileText className="w-3 h-3" />
                    PDF
                  </button>
                </div>
              </div>
              <textarea
                rows={7}
                value={ocrText}
                onChange={(e) => setOcrText(e.target.value)}
                placeholder="Extracted text appears here and can be edited before export..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>
        </div>
      )}

      {activeTool === 'translator' && (
        <div className="space-y-6">
          <div>
            <h2 className="text-xl font-bold tracking-tight">Text Translator</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Automatic language detection, side-by-side original and translated text, voice input,
              and text-to-speech playback.
            </p>
          </div>
          <form
            onSubmit={runTranslate}
            className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4"
          >
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <select
                    value={trSourceLang}
                    onChange={(e) => setTrSourceLang(e.target.value)}
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="Auto-detect">Auto-detect Source</option>
                    {SUPPORTED_LANGUAGES.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => startVoiceDictation((txt) => setTrInput(txt))}
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 flex items-center gap-1"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    Voice Input
                  </button>
                </div>
                <textarea
                  rows={6}
                  required
                  value={trInput}
                  onChange={(e) => setTrInput(e.target.value)}
                  placeholder="Enter or dictate text to translate..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <select
                    value={trTargetLang}
                    onChange={(e) => setTrTargetLang(e.target.value as SupportedLanguage)}
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {SUPPORTED_LANGUAGES.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => speakText(trOutput)}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 flex items-center gap-1"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      Speak
                    </button>
                    <button
                      type="button"
                      onClick={() => navigator.clipboard.writeText(trOutput)}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 flex items-center gap-1"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Copy
                    </button>
                  </div>
                </div>
                <textarea
                  rows={6}
                  readOnly
                  value={trOutput}
                  placeholder="Translated output..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                />
                {trDetected && (
                  <div className="text-xs text-slate-500">Detected Source: {trDetected}</div>
                )}
              </div>
            </div>
            <button
              type="submit"
              disabled={trBusy}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg flex items-center gap-1.5"
            >
              <Languages className="w-3.5 h-3.5" />
              {trBusy ? 'Translating...' : 'Translate Text'}
            </button>
          </form>
        </div>
      )}

      {activeTool === 'tutorials' && (
        <div className="space-y-6">
          <div>
            <h2 className="text-xl font-bold tracking-tight">Tutorials & AI Tutorial Assistant</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Interactive operational walkthroughs plus step-by-step guidance in your selected
              language.
            </p>
          </div>

          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-4">
              <AnimatePresence mode="wait">
                <motion.div
                  key={selectedTutorial.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl overflow-hidden"
                >
                  <img
                    src={selectedTutorial.image}
                    alt={selectedTutorial.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-56 object-cover"
                  />
                  <div className="p-5 space-y-3">
                    <div className="text-xs font-medium text-slate-500">
                      What's New · IP Login Security & Device IP Configuration (Windows, iPhone, Android & Other)
                    </div>
                    <h3 className="text-base font-bold">{selectedTutorial.title}</h3>
                    <ol className="list-decimal list-inside space-y-1.5 text-sm text-slate-600 dark:text-slate-300">
                      {selectedTutorial.steps.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ol>
                  </div>
                </motion.div>
              </AnimatePresence>

              <div className="grid sm:grid-cols-2 gap-3">
                {TUTORIAL_MODULES.map((mod) => (
                  <motion.button
                    whileTap={{ scale: 0.98 }}
                    key={mod.id}
                    type="button"
                    onClick={() => setSelectedTutorial(mod)}
                    className={`text-left p-3 rounded-xl border transition-colors ${
                      selectedTutorial.id === mod.id
                        ? 'border-slate-900 dark:border-blue-500 bg-white dark:bg-slate-900'
                        : 'border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50'
                    }`}
                  >
                    <div className="text-xs font-semibold flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 shrink-0" />
                      <span>{mod.title}</span>
                    </div>
                  </motion.button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 flex flex-col h-[500px]">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="text-sm font-bold flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  Tutorial Assistant
                </div>
                <select
                  value={tutLang}
                  onChange={(e) => setTutLang(e.target.value as SupportedLanguage)}
                  className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex-1 overflow-y-auto py-3 space-y-3 text-xs">
                {tutMessages.length === 0 && (
                  <p className="text-slate-500">
                    Ask how to verify an email, block an IP address, confirm Processing with
                    PROCESS, or export Excel reports in {tutLang}.
                  </p>
                )}
                {tutMessages.map((m, i) => (
                  <motion.div
                    key={i}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    className={`p-3 rounded-lg whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'bg-slate-900 text-white ml-6'
                        : 'bg-slate-100 dark:bg-slate-800 mr-6'
                    }`}
                  >
                    {m.text}
                  </motion.div>
                ))}
              </div>

              <form onSubmit={askAssistant} className="pt-3 border-t border-slate-200 dark:border-slate-800 flex gap-2">
                <button
                  type="button"
                  onClick={() => startVoiceDictation((txt) => setTutQuestion(txt))}
                  aria-label="Voice Question"
                  className="p-2 rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  <Mic className="w-4 h-4" />
                </button>
                <input
                  type="text"
                  value={tutQuestion}
                  onChange={(e) => setTutQuestion(e.target.value)}
                  placeholder="Ask a step-by-step question..."
                  className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  type="submit"
                  disabled={tutBusy}
                  className="px-3 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 text-white"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
