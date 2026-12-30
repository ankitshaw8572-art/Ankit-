import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Bookmark,
  BookOpen,
  CheckCircle2,
  Clock,
  Edit3,
  History,
  Languages,
  Maximize2,
  Mic,
  MousePointer2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Subtitles,
  Trash2,
  Upload,
  Users,
  Volume2,
} from 'lucide-react';
import type {
  PublicUser,
  SupportedLanguage,
  TutorialItem,
  UserTutorialProgress,
} from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';
import { SUPPORTED_LANGUAGES, getVoiceLocale } from '../lib/i18n.ts';

interface TutorialCenterViewProps {
  currentUser: PublicUser;
}

type LibraryFilter =
  | 'all'
  | 'important'
  | 'required'
  | 'bookmarked'
  | 'watch_later'
  | 'completed'
  | 'recent';

type MainTab = 'library' | 'assistant' | 'admin';

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const TutorialCenterView: React.FC<TutorialCenterViewProps> = ({ currentUser }) => {
  const isAdmin = currentUser.role === 'admin';
  const [activeTab, setActiveTab] = useState<MainTab>('library');
  const [tutorials, setTutorials] = useState<TutorialItem[]>([]);
  const [myProgress, setMyProgress] = useState<UserTutorialProgress[]>([]);
  const [allProgress, setAllProgress] = useState<UserTutorialProgress[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [listFilter, setListFilter] = useState<LibraryFilter>('all');
  const [viewLang, setViewLang] = useState<SupportedLanguage>(currentUser.language || 'English');
  const [dynamicTranslations, setDynamicTranslations] = useState<
    Record<string, { title: string; steps: string[]; notes: string }>
  >({});
  const [translatingGuide, setTranslatingGuide] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Video Player state
  const [playing, setPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [speed, setSpeed] = useState<number>(1);
  const [subtitlesOn, setSubtitlesOn] = useState(true);
  const [autoVoice, setAutoVoice] = useState(false);
  const [quality, setQuality] = useState<'720p' | '1080p'>('1080p');
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const htmlVideoRef = useRef<HTMLVideoElement | null>(null);
  const attemptedTranslationsRef = useRef<Set<string>>(new Set());

  // Interactive Practice Mode state
  const [practiceOpen, setPracticeOpen] = useState(false);
  const [practiceStepIdx, setPracticeStepIdx] = useState(0);
  const [practiceCompleted, setPracticeCompleted] = useState(false);

  // AI Tutorial Assistant state
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiReply, setAiReply] = useState<{
    answer: string;
    steps: string[];
    relatedSection: string;
  } | null>(null);
  const [listening, setListening] = useState(false);

  // Admin Create/Edit state
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('File Manager');
  const [newButtonTarget, setNewButtonTarget] = useState('Open Viewer');
  const [newLevel, setNewLevel] = useState<'Beginner' | 'Intermediate' | 'Advanced'>('Beginner');
  const [newDuration, setNewDuration] = useState(75);
  const [newStepsText, setNewStepsText] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newImportant, setNewImportant] = useState(false);
  const [newRequired, setNewRequired] = useState(false);
  const [newVideoB64, setNewVideoB64] = useState('');
  const [newVideoExt, setNewVideoExt] = useState('mp4');
  const [newVideoName, setNewVideoName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editVersion, setEditVersion] = useState('');

  const loadTutorials = async () => {
    try {
      const res = await apiFetch<{
        tutorials: TutorialItem[];
        myProgress: UserTutorialProgress[];
        allProgress: UserTutorialProgress[];
      }>('/api/tutorials');
      setTutorials(res.tutorials);
      setMyProgress(res.myProgress);
      setAllProgress(res.allProgress);
      if (!selectedId && res.tutorials.length > 0) {
        setSelectedId(res.tutorials[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tutorials.');
    }
  };

  useEffect(() => {
    loadTutorials();
  }, []);

  const progressMap = useMemo(() => {
    const m = new Map<string, UserTutorialProgress>();
    for (const p of myProgress) m.set(p.tutorialId, p);
    return m;
  }, [myProgress]);

  const categories = useMemo(() => {
    const set = new Set<string>(tutorials.map((t) => t.category));
    return ['All', ...Array.from(set)];
  }, [tutorials]);

  const filteredTutorials = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tutorials.filter((t) => {
      if (categoryFilter !== 'All' && t.category !== categoryFilter) return false;
      const p = progressMap.get(t.id);
      if (listFilter === 'important' && !t.important) return false;
      if (listFilter === 'required' && !t.required) return false;
      if (listFilter === 'bookmarked' && !p?.bookmarked) return false;
      if (listFilter === 'watch_later' && !p?.watchLater) return false;
      if (listFilter === 'completed' && p?.status !== 'completed') return false;
      if (listFilter === 'recent' && !p?.lastWatchedAt) return false;
      if (q) {
        const hay = `${t.title} ${t.category} ${t.buttonTarget} ${t.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tutorials, categoryFilter, listFilter, search, progressMap]);

  const selected = useMemo(
    () => tutorials.find((t) => t.id === selectedId) || filteredTutorials[0] || null,
    [tutorials, selectedId, filteredTutorials]
  );

  // Sync active default language from user profile whenever it updates
  useEffect(() => {
    if (currentUser.language) {
      setViewLang(currentUser.language);
    }
  }, [currentUser.language]);

  const selectTutorialAndPlay = (tutId: string) => {
    setSelectedId(tutId);
    setCurrentSec(0);
    setPracticeOpen(false);
    setPracticeStepIdx(0);
    setPracticeCompleted(false);
    setPlaying(true);
    updateProgress(tutId, { status: 'in_progress' });
    setTimeout(() => {
      playerContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  // Reset practice state when selected tutorial switches externally
  useEffect(() => {
    setPracticeOpen(false);
    setPracticeStepIdx(0);
    setPracticeCompleted(false);
  }, [selected?.id]);

  // Deterministic pre-generated video timer loop
  useEffect(() => {
    if (!playing || !selected || selected.videoUrl) return;
    const interval = setInterval(() => {
      setCurrentSec((prev) => {
        const next = prev + 0.5 * speed;
        if (next >= selected.durationSeconds) {
          setPlaying(false);
          updateProgress(selected.id, { status: 'completed' });
          return selected.durationSeconds;
        }
        return next;
      });
    }, 500);
    return () => clearInterval(interval);
  }, [playing, speed, selected?.id, selected?.durationSeconds, selected?.videoUrl]);

  const updateProgress = async (
    tutorialId: string,
    patch: { status?: 'not_started' | 'in_progress' | 'completed'; bookmarked?: boolean; watchLater?: boolean }
  ) => {
    try {
      const res = await apiFetch<{ progress: UserTutorialProgress }>(
        `/api/tutorials/${tutorialId}/progress`,
        {
          method: 'POST',
          body: JSON.stringify(patch),
        }
      );
      setMyProgress((prev) => {
        const idx = prev.findIndex((p) => p.tutorialId === tutorialId);
        if (idx === -1) return [...prev, res.progress];
        const copy = [...prev];
        copy[idx] = res.progress;
        return copy;
      });
    } catch {
      // ignore transient progress save errors
    }
  };

  const localizedContent = useMemo(() => {
    if (!selected) return null;
    const dynKey = `${selected.id}:${viewLang}`;
    if (dynamicTranslations[dynKey]) {
      return dynamicTranslations[dynKey];
    }
    if (viewLang !== 'English' && selected.translations?.[viewLang]) {
      const tr = selected.translations[viewLang]!;
      return {
        title: tr.title,
        steps: tr.steps.length ? tr.steps : selected.steps,
        notes: tr.notes || selected.notes,
      };
    }
    return {
      title: selected.title,
      steps: selected.steps,
      notes: selected.notes,
    };
  }, [selected, viewLang, dynamicTranslations]);

  const translateCurrentTutorial = async (silent = false) => {
    if (!selected || viewLang === 'English') return;
    const dynKey = `${selected.id}:${viewLang}`;
    setTranslatingGuide(true);
    if (!silent) setError('');
    try {
      const payload = [
        selected.title,
        selected.notes,
        ...selected.steps,
      ].join('\n---SPLIT---\n');
      const res = await apiFetch<{ translatedText: string }>('/api/ai/translate', {
        method: 'POST',
        body: JSON.stringify({ text: payload, sourceLang: 'English', targetLang: viewLang }),
      });
      const parts = res.translatedText.split(/\n?---SPLIT---\n?/);
      setDynamicTranslations((prev) => ({
        ...prev,
        [dynKey]: {
          title: parts[0]?.trim() || selected.title,
          notes: parts[1]?.trim() || selected.notes,
          steps:
            parts.slice(2).map((s) => s.trim()).filter(Boolean).length > 0
              ? parts.slice(2).map((s) => s.trim()).filter(Boolean)
              : selected.steps,
        },
      }));
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Tutorial translation failed.');
      }
    } finally {
      setTranslatingGuide(false);
    }
  };

  // Automatically translate into the user's active working language if native seed translation isn't present
  useEffect(() => {
    if (!selected || viewLang === 'English') return;
    const dynKey = `${selected.id}:${viewLang}`;
    if (selected.translations?.[viewLang] || dynamicTranslations[dynKey]) return;
    if (attemptedTranslationsRef.current.has(dynKey)) return;
    attemptedTranslationsRef.current.add(dynKey);
    void translateCurrentTutorial(true);
  }, [selected?.id, viewLang, dynamicTranslations]);

  const currentSlideIdx = useMemo(() => {
    if (!selected || !localizedContent) return 0;
    const count = Math.max(1, localizedContent.steps.length);
    const ratio = Math.min(0.999, currentSec / Math.max(1, selected.durationSeconds));
    return Math.floor(ratio * count);
  }, [currentSec, selected, localizedContent]);

  useEffect(() => {
    if (!playing) {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
      if (selected?.videoUrl && htmlVideoRef.current && !htmlVideoRef.current.paused) {
        htmlVideoRef.current.pause();
      }
      return;
    }
    if (selected?.videoUrl && htmlVideoRef.current) {
      htmlVideoRef.current.playbackRate = speed;
      htmlVideoRef.current.play().catch(() => {});
    }
  }, [playing, selected?.id, selected?.videoUrl]);

  useEffect(() => {
    if (!playing || !autoVoice || !localizedContent) return;
    const stepText = localizedContent.steps[currentSlideIdx];
    if (!stepText) return;
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(stepText);
    utt.lang = getVoiceLocale(viewLang);
    window.speechSynthesis.speak(utt);
  }, [playing, autoVoice, currentSlideIdx, viewLang, selected?.id]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const togglePlay = () => {
    if (!selected) return;
    if (selected.videoUrl && htmlVideoRef.current) {
      if (htmlVideoRef.current.paused) {
        htmlVideoRef.current.playbackRate = speed;
        htmlVideoRef.current.play();
        setPlaying(true);
        updateProgress(selected.id, { status: 'in_progress' });
      } else {
        htmlVideoRef.current.pause();
        setPlaying(false);
      }
      return;
    }
    if (!playing) {
      if (currentSec >= selected.durationSeconds) setCurrentSec(0);
      setPlaying(true);
      const existing = progressMap.get(selected.id);
      if (!existing || existing.status === 'not_started') {
        updateProgress(selected.id, { status: 'in_progress' });
      }
    } else {
      setPlaying(false);
    }
  };

  const replayVideo = () => {
    if (!selected) return;
    setCurrentSec(0);
    setPlaying(true);
    if (selected.videoUrl && htmlVideoRef.current) {
      htmlVideoRef.current.currentTime = 0;
      htmlVideoRef.current.play();
    }
    updateProgress(selected.id, { status: 'in_progress' });
  };

  const toggleFullscreen = () => {
    const el = playerContainerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen().catch(() => {});
    }
  };

  const handlePracticeAction = () => {
    if (!selected) return;
    const total = selected.practiceSteps.length;
    if (practiceStepIdx + 1 >= total) {
      setPracticeCompleted(true);
      updateProgress(selected.id, { status: 'completed' });
      setFeedback(`Interactive practice completed for "${selected.title}".`);
    } else {
      setPracticeStepIdx((i) => i + 1);
    }
  };

  const askAssistant = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!aiQuestion.trim()) return;
    setAiLoading(true);
    setError('');
    try {
      const res = await apiFetch<{
        answer: string;
        steps: string[];
        relatedSection: string;
      }>('/api/ai/tutorial-assistant', {
        method: 'POST',
        body: JSON.stringify({ question: aiQuestion, language: viewLang }),
      });
      setAiReply(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assistant request failed.');
    } finally {
      setAiLoading(false);
    }
  };

  const startVoicePrompt = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      setError('Browser voice recognition unavailable here. Type your question in the box.');
      return;
    }
    const rec = new Rec();
    rec.lang = getVoiceLocale(viewLang);
    setListening(true);
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript || '';
      setAiQuestion(transcript);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  const speakText = (txt: string) => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(txt);
    utt.lang = getVoiceLocale(viewLang);
    window.speechSynthesis.speak(utt);
  };

  const createAdminTutorial = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      const steps = newStepsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      await apiFetch('/api/tutorials', {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle,
          category: newCategory,
          buttonTarget: newButtonTarget,
          level: newLevel,
          durationSeconds: newDuration,
          steps: steps.length ? steps : ['Open target screen.', 'Click the highlighted control.'],
          notes: newNotes || 'Added via Admin Tutorial Manager.',
          important: newImportant,
          required: newRequired,
          videoBase64: newVideoB64 || undefined,
          videoExt: newVideoExt,
        }),
      });
      setNewTitle('');
      setNewStepsText('');
      setNewNotes('');
      setNewVideoB64('');
      setNewVideoName('');
      setFeedback('New tutorial published to the instant video library.');
      await loadTutorials();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create tutorial.');
    }
  };

  const saveEditTutorial = async (id: string) => {
    setError('');
    try {
      await apiFetch(`/api/tutorials/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editTitle,
          notes: editNotes,
          version: editVersion,
          versionNote: `Updated by ${currentUser.id}`,
        }),
      });
      setEditingId(null);
      setFeedback('Tutorial updated and new version logged.');
      await loadTutorials();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update tutorial.');
    }
  };

  const completedCount = myProgress.filter((p) => p.status === 'completed').length;
  const requiredList = tutorials.filter((t) => t.required);
  const requiredCompleted = requiredList.filter(
    (t) => progressMap.get(t.id)?.status === 'completed'
  ).length;

  const selectedProgress = selected ? progressMap.get(selected.id) : undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight">
            Tutorial Center – Pre-Generated Video Library
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Instant ready-to-watch operational video guides across all modules, interactive practice
            mode, and 9-language assistant.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-mono">
            Completed: <span className="font-bold">{completedCount}/{tutorials.length}</span> ·
            Required: <span className="font-bold">{requiredCompleted}/{requiredList.length}</span>
          </div>

          <div className="flex items-center gap-1.5">
            <Languages className="w-4 h-4 text-slate-500" />
            <select
              value={viewLang}
              onChange={(e) => setViewLang(e.target.value as SupportedLanguage)}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {l === currentUser.language ? `${l} (Default)` : l}
                </option>
              ))}
            </select>
            {viewLang !== 'English' &&
              selected &&
              !selected.translations?.[viewLang] &&
              !dynamicTranslations[`${selected.id}:${viewLang}`] && (
                <button
                  type="button"
                  disabled={translatingGuide}
                  onClick={() => translateCurrentTutorial(false)}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 text-white"
                >
                  {translatingGuide ? 'Translating...' : `Translate to ${viewLang}`}
                </button>
              )}
          </div>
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

      {/* Primary Section Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('library')}
          className={`px-3.5 py-2 text-xs font-medium rounded-lg flex items-center gap-1.5 ${
            activeTab === 'library'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          Video Library & Practice ({tutorials.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('assistant')}
          className={`px-3.5 py-2 text-xs font-medium rounded-lg flex items-center gap-1.5 ${
            activeTab === 'assistant'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          AI Tutorial Assistant (Voice & Text)
        </button>
        {isAdmin && (
          <button
            type="button"
            onClick={() => setActiveTab('admin')}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg flex items-center gap-1.5 ${
              activeTab === 'admin'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Admin Tutorial Management
          </button>
        )}
      </div>

      {/* TAB 1: PRE-GENERATED VIDEO LIBRARY + PLAYER */}
      {activeTab === 'library' && (
        <div className="grid lg:grid-cols-12 gap-6">
          {/* Left Library Filter & Tutorial Index */}
          <div className="lg:col-span-4 space-y-3">
            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-3 space-y-3">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search tutorials or buttons..."
                  className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c === 'All' ? 'All Categories' : c}
                    </option>
                  ))}
                </select>
                <select
                  value={listFilter}
                  onChange={(e) => setListFilter(e.target.value as LibraryFilter)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="all">All Tutorials</option>
                  <option value="important">Important Only</option>
                  <option value="required">Required Training</option>
                  <option value="bookmarked">Bookmarked</option>
                  <option value="watch_later">Watch Later</option>
                  <option value="completed">Completed</option>
                  <option value="recent">Recently Watched</option>
                </select>
              </div>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 max-h-[680px] overflow-y-auto">
              {filteredTutorials.length === 0 ? (
                <p className="p-5 text-xs text-slate-500">No tutorials match this filter.</p>
              ) : (
                filteredTutorials.map((tut) => {
                  const prog = progressMap.get(tut.id);
                  const active = selected?.id === tut.id;
                  const trTitle =
                    viewLang !== 'English' && tut.translations?.[viewLang]?.title
                      ? tut.translations[viewLang]!.title
                      : tut.title;
                  return (
                    <button
                      key={tut.id}
                      type="button"
                      onClick={() => selectTutorialAndPlay(tut.id)}
                      className={`w-full text-left p-3.5 space-y-1 transition-colors ${
                        active
                          ? 'bg-slate-900 text-white dark:bg-blue-600'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                        <span className={active ? 'text-slate-200' : 'text-slate-500'}>
                          {tut.category} · {formatSec(tut.durationSeconds)}
                        </span>
                        <span className="flex items-center gap-1">
                          {tut.required && <span className="text-amber-500 font-bold">REQ</span>}
                          {tut.important && <Star className="w-3 h-3 text-amber-400 fill-amber-400" />}
                          {prog?.status === 'completed' && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                          )}
                        </span>
                      </div>
                      <div className="text-xs font-semibold leading-snug">{trTitle}</div>
                      <div
                        className={`text-[11px] ${
                          active ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        Button Target: {tut.buttonTarget} · {tut.level}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Player, Guide, Interactive Practice & Metadata */}
          <div className="lg:col-span-8 space-y-5">
            {selected && localizedContent ? (
              <>
                <div
                  ref={playerContainerRef}
                  className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl overflow-hidden shadow-sm"
                >
                  {/* Video Stage (Animated Interactive Walkthrough) */}
                  <div className="relative aspect-video bg-slate-950 text-white overflow-hidden">
                    {selected.videoUrl ? (
                      <video
                        ref={htmlVideoRef}
                        src={selected.videoUrl}
                        controls={false}
                        onTimeUpdate={() =>
                          setCurrentSec(htmlVideoRef.current?.currentTime || 0)
                        }
                        onEnded={() => {
                          setPlaying(false);
                          updateProgress(selected.id, { status: 'completed' });
                        }}
                        className="w-full h-full object-contain bg-black"
                      />
                    ) : (
                      <>
                        {/* Ken Burns Animated Background */}
                        <motion.img
                          key={`${selected.id}-bg`}
                          src={selected.screenshotUrl}
                          alt={localizedContent.title}
                          initial={{ scale: 1.02, x: 0, y: 0 }}
                          animate={
                            playing
                              ? {
                                  scale: [1.03, 1.12, 1.06],
                                  x: [0, -14, 10, 0],
                                  y: [0, -8, 6, 0],
                                }
                              : { scale: 1.02, x: 0, y: 0 }
                          }
                          transition={
                            playing
                              ? { duration: 14, repeat: Infinity, ease: 'easeInOut' }
                              : { duration: 0.4 }
                          }
                          className="w-full h-full object-cover opacity-30"
                        />

                        {/* Animated Ambient Spotlight Sweep */}
                        <motion.div
                          aria-hidden="true"
                          animate={
                            playing
                              ? { x: ['-40%', '120%'], opacity: [0.15, 0.35, 0.15] }
                              : { x: '10%', opacity: 0.12 }
                          }
                          transition={
                            playing
                              ? { duration: 5.5, repeat: Infinity, ease: 'linear' }
                              : { duration: 0.3 }
                          }
                          className="pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-blue-500/25 to-transparent blur-xl"
                        />

                        <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/60 to-slate-950/35 p-4 sm:p-6 flex flex-col justify-between">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="px-2.5 py-1 rounded bg-white/10 backdrop-blur-sm font-mono flex items-center gap-2">
                              {playing && (
                                <span className="inline-flex items-end gap-0.5 h-3">
                                  {[0, 1, 2].map((bar) => (
                                    <motion.span
                                      key={bar}
                                      animate={{ height: ['4px', '12px', '5px'] }}
                                      transition={{
                                        duration: 0.7,
                                        repeat: Infinity,
                                        delay: bar * 0.16,
                                      }}
                                      className="w-0.5 bg-emerald-400 rounded-full"
                                    />
                                  ))}
                                </span>
                              )}
                              {selected.category} · {quality} · {viewLang}
                            </span>
                            <motion.span
                              animate={
                                playing
                                  ? {
                                      boxShadow: [
                                        '0 0 0 0 rgba(59,130,246,0.55)',
                                        '0 0 0 8px rgba(59,130,246,0)',
                                      ],
                                    }
                                  : {}
                              }
                              transition={{ duration: 1.4, repeat: Infinity }}
                              className="px-2.5 py-1 rounded bg-blue-600/95 font-semibold"
                            >
                              Focus: {selected.buttonTarget}
                            </motion.span>
                          </div>

                          {/* Simulated Animated Workspace Card + Moving Cursor */}
                          <div className="max-w-2xl mx-auto w-full relative">
                            <AnimatePresence mode="wait">
                              <motion.div
                                key={`${selected.id}-${currentSlideIdx}-${viewLang}`}
                                initial={{ opacity: 0, x: 24, scale: 0.98 }}
                                animate={{ opacity: 1, x: 0, scale: 1 }}
                                exit={{ opacity: 0, x: -24, scale: 0.98 }}
                                transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                                className="bg-slate-900/92 backdrop-blur-md border border-white/15 rounded-xl p-4 sm:p-5 space-y-3 shadow-2xl relative overflow-hidden"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="text-[11px] font-mono text-blue-300 uppercase tracking-wider">
                                    Step {currentSlideIdx + 1} / {localizedContent.steps.length} ·{' '}
                                    {selected.level}
                                  </div>
                                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-500/20 text-blue-200 border border-blue-400/30">
                                    {viewLang}
                                  </span>
                                </div>

                                <div className="text-sm sm:text-lg font-bold leading-snug text-white">
                                  {localizedContent.steps[currentSlideIdx]}
                                </div>

                                {/* Animated Target Action Preview Strip + Cursor Click */}
                                <div className="pt-1 flex items-center justify-between gap-3">
                                  <div className="relative inline-flex items-center">
                                    <motion.div
                                      animate={
                                        playing
                                          ? { scale: [1, 1.05, 0.97, 1] }
                                          : { scale: 1 }
                                      }
                                      transition={{ duration: 2.2, repeat: Infinity }}
                                      className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold shadow-md border border-blue-400/50"
                                    >
                                      {selected.buttonTarget}
                                    </motion.div>
                                    {playing && (
                                      <>
                                        <motion.span
                                          animate={{ scale: [0.8, 1.9], opacity: [0.75, 0] }}
                                          transition={{ duration: 1.8, repeat: Infinity }}
                                          className="pointer-events-none absolute -right-1 -bottom-1 w-5 h-5 rounded-full border-2 border-amber-300"
                                        />
                                        <motion.div
                                          animate={{
                                            x: [28, 4, 4, 24],
                                            y: [22, 6, 8, 22],
                                            scale: [1, 0.88, 1, 1],
                                          }}
                                          transition={{
                                            duration: 2.2,
                                            repeat: Infinity,
                                            ease: 'easeInOut',
                                          }}
                                          className="pointer-events-none absolute -right-3 -bottom-3 text-amber-300 drop-shadow"
                                        >
                                          <MousePointer2 className="w-4 h-4 fill-amber-300 text-slate-950" />
                                        </motion.div>
                                      </>
                                    )}
                                  </div>

                                  <div className="text-[11px] text-slate-300 truncate max-w-xs">
                                    {localizedContent.notes}
                                  </div>
                                </div>
                              </motion.div>
                            </AnimatePresence>
                          </div>

                          {/* Step Progress Dots */}
                          <div className="flex items-center justify-center gap-1.5">
                            {localizedContent.steps.map((_, idx) => (
                              <motion.div
                                key={idx}
                                animate={{
                                  width: idx === currentSlideIdx ? 28 : 8,
                                  opacity: idx <= currentSlideIdx ? 1 : 0.35,
                                }}
                                transition={{ duration: 0.25 }}
                                className={`h-1.5 rounded-full ${
                                  idx === currentSlideIdx ? 'bg-blue-400' : 'bg-white/60'
                                }`}
                              />
                            ))}
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Dedicated Caption Strip Below Video Frame */}
                  {subtitlesOn && (
                    <div className="px-4 py-3 bg-slate-950 border-t border-slate-800 text-white space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="inline-flex items-center gap-1.5 font-mono text-amber-300 font-semibold">
                          <Subtitles className="w-3.5 h-3.5" />
                          CAPTION ({viewLang}) · Step {currentSlideIdx + 1}/
                          {localizedContent.steps.length}
                        </span>
                        {translatingGuide && (
                          <span className="text-blue-300 font-mono">
                            Translating to {viewLang}...
                          </span>
                        )}
                      </div>
                      <AnimatePresence mode="wait">
                        <motion.p
                          key={`cap-${selected.id}-${currentSlideIdx}-${viewLang}`}
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={{ duration: 0.18 }}
                          className="text-xs sm:text-sm font-medium text-amber-50 leading-relaxed"
                        >
                          {localizedContent.steps[currentSlideIdx]}
                        </motion.p>
                      </AnimatePresence>
                      <p className="text-[11px] text-slate-400">{localizedContent.notes}</p>
                    </div>
                  )}

                  {/* Video Player Controls Bar */}
                  <div className="p-3.5 bg-slate-900 text-white space-y-2.5 border-t border-slate-800">
                    <input
                      type="range"
                      min={0}
                      max={selected.durationSeconds}
                      step={0.5}
                      value={Math.min(currentSec, selected.durationSeconds)}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setCurrentSec(val);
                        if (htmlVideoRef.current) htmlVideoRef.current.currentTime = val;
                      }}
                      className="w-full accent-blue-500 cursor-pointer"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={togglePlay}
                          className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 font-semibold flex items-center gap-1"
                        >
                          {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          {playing ? 'Pause' : selectedProgress?.status === 'completed' ? 'Watch Again' : 'Play'}
                        </button>
                        <button
                          type="button"
                          onClick={replayVideo}
                          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700"
                          title="Replay"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                        <span className="font-mono text-slate-300 tabular-nums">
                          {formatSec(currentSec)} / {formatSec(selected.durationSeconds)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          value={speed}
                          onChange={(e) => {
                            const s = Number(e.target.value);
                            setSpeed(s);
                            if (htmlVideoRef.current) htmlVideoRef.current.playbackRate = s;
                          }}
                          className="px-2 py-1 rounded bg-slate-800 text-xs font-mono"
                        >
                          <option value={0.75}>0.75x</option>
                          <option value={1}>1x</option>
                          <option value={1.25}>1.25x</option>
                          <option value={1.5}>1.5x</option>
                          <option value={2}>2x</option>
                        </select>
                        <select
                          value={quality}
                          onChange={(e) => setQuality(e.target.value as '720p' | '1080p')}
                          className="px-2 py-1 rounded bg-slate-800 text-xs font-mono"
                        >
                          <option value="1080p">1080p</option>
                          <option value="720p">720p</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => setSubtitlesOn((s) => !s)}
                          className={`px-2 py-1 rounded text-xs flex items-center gap-1 ${
                            subtitlesOn ? 'bg-blue-600' : 'bg-slate-800'
                          }`}
                        >
                          <Subtitles className="w-3.5 h-3.5" />
                          CC
                        </button>
                        <button
                          type="button"
                          onClick={() => setAutoVoice((v) => !v)}
                          className={`px-2 py-1 rounded text-xs flex items-center gap-1 ${
                            autoVoice ? 'bg-emerald-600 text-white' : 'bg-slate-800 hover:bg-slate-700'
                          }`}
                          title={`Auto-speak captions in ${viewLang}`}
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          {autoVoice ? `Auto (${viewLang})` : 'Auto Voice'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            speakText(
                              `${localizedContent.title}. ${localizedContent.steps.join('. ')}`
                            )
                          }
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 flex items-center gap-1"
                          title={`Read full tutorial aloud in ${viewLang}`}
                        >
                          Read All
                        </button>
                        <button
                          type="button"
                          onClick={toggleFullscreen}
                          className="p-1.5 rounded bg-slate-800 hover:bg-slate-700"
                          title="Fullscreen"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Action Bar: Bookmark, Watch Later, Practice Mode, Complete */}
                <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-mono text-slate-500">
                      Status:{' '}
                      <span className="font-bold uppercase text-slate-900 dark:text-white">
                        {(selectedProgress?.status || 'not_started').replace('_', ' ')}
                      </span>
                      {' · '}Target Button: {selected.buttonTarget}
                    </div>
                    <h3 className="text-base font-bold mt-0.5">{localizedContent.title}</h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        updateProgress(selected.id, { bookmarked: !selectedProgress?.bookmarked })
                      }
                      className={`px-3 py-1.5 rounded-lg border flex items-center gap-1 ${
                        selectedProgress?.bookmarked
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-400 text-amber-700 dark:text-amber-300'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      <Bookmark className="w-3.5 h-3.5" />
                      {selectedProgress?.bookmarked ? 'Bookmarked' : 'Bookmark'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateProgress(selected.id, { watchLater: !selectedProgress?.watchLater })
                      }
                      className={`px-3 py-1.5 rounded-lg border flex items-center gap-1 ${
                        selectedProgress?.watchLater
                          ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-400 text-blue-700 dark:text-blue-300'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      Watch Later
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPracticeOpen((p) => !p);
                        setPracticeStepIdx(0);
                        setPracticeCompleted(false);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-blue-600 text-blue-600 dark:text-blue-400 font-semibold"
                    >
                      {practiceOpen ? 'Hide Practice Mode' : 'Interactive Practice Mode'}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateProgress(selected.id, { status: 'completed' })}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Mark Completed
                    </button>
                  </div>
                </div>

                {/* Interactive Practice Mode Sandbox */}
                {practiceOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="border-2 border-blue-500 bg-blue-50/70 dark:bg-blue-950/30 rounded-xl p-5 space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-mono text-blue-700 dark:text-blue-300">
                          INTERACTIVE PRACTICE MODE · DEMO: {selected.practiceDemoName}
                        </div>
                        <h4 className="text-sm font-bold">
                          Follow the guided demo steps below ({Math.min(practiceStepIdx + 1, selected.practiceSteps.length)}/
                          {selected.practiceSteps.length})
                        </h4>
                      </div>
                      {practiceCompleted && (
                        <span className="px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-semibold">
                          Completed
                        </span>
                      )}
                    </div>

                    {practiceCompleted ? (
                      <p className="text-xs text-emerald-700 dark:text-emerald-300 font-medium">
                        Practice demo finished! Progress for this tutorial is marked Completed.
                      </p>
                    ) : (
                      selected.practiceSteps[practiceStepIdx] && (
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
                          <div className="space-y-1 text-xs">
                            <div className="font-bold">
                              {selected.practiceSteps[practiceStepIdx].instruction}
                            </div>
                            <div className="text-slate-500">
                              Hint: {selected.practiceSteps[practiceStepIdx].hint}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={handlePracticeAction}
                            className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg ring-2 ring-blue-300"
                          >
                            {selected.practiceSteps[practiceStepIdx].targetButtonLabel}
                          </button>
                        </div>
                      )
                    )}
                  </motion.div>
                )}

                {/* Written Guide, Screenshot, Common Errors, Version History & Related Tutorials */}
                <div className="grid md:grid-cols-2 gap-5 text-xs">
                  <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3">
                    <h4 className="text-sm font-bold">Written Step-by-Step Guide ({viewLang})</h4>
                    <ol className="space-y-2 list-decimal pl-4 text-slate-700 dark:text-slate-300">
                      {localizedContent.steps.map((s, idx) => (
                        <li
                          key={idx}
                          className={
                            currentSlideIdx === idx && playing ? 'font-bold text-blue-600' : ''
                          }
                        >
                          {s}
                        </li>
                      ))}
                    </ol>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                      <span className="font-bold">Important Note: </span>
                      {localizedContent.notes}
                    </div>
                  </div>

                  <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4">
                    <div>
                      <h4 className="text-sm font-bold mb-2">Common Errors & Solutions</h4>
                      {selected.commonErrors.length === 0 ? (
                        <p className="text-slate-500">No common errors recorded.</p>
                      ) : (
                        <div className="space-y-2">
                          {selected.commonErrors.map((ce, i) => (
                            <div
                              key={i}
                              className="p-2.5 rounded-lg bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900 space-y-0.5"
                            >
                              <div className="font-semibold text-red-700 dark:text-red-300 flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                {ce.error}
                              </div>
                              <div className="text-slate-700 dark:text-slate-300">
                                Fix: {ce.solution}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <h4 className="text-sm font-bold flex items-center gap-1.5 mb-1.5">
                        <History className="w-3.5 h-3.5" />
                        Version History ({selected.version})
                      </h4>
                      <div className="space-y-1 text-[11px] font-mono text-slate-500">
                        {selected.versionHistory.slice(0, 4).map((vh, i) => (
                          <div key={i}>
                            {vh.version} · {vh.notes} ({vh.updatedBy})
                          </div>
                        ))}
                      </div>
                    </div>

                    {selected.relatedIds.length > 0 && (
                      <div>
                        <h4 className="text-sm font-bold mb-1.5">Related Tutorials</h4>
                        <div className="flex flex-wrap gap-1.5">
                          {selected.relatedIds.map((rid) => {
                            const rel = tutorials.find((t) => t.id === rid);
                            if (!rel) return null;
                            return (
                              <button
                                key={rid}
                                type="button"
                                onClick={() => selectTutorialAndPlay(rel.id)}
                                className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                {viewLang !== 'English' && rel.translations?.[viewLang]?.title
                                  ? rel.translations[viewLang]!.title
                                  : rel.title}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div className="p-8 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl text-xs text-slate-500">
                Select any tutorial from the library to begin watching.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: AI TUTORIAL ASSISTANT (VOICE + TEXT) */}
      {activeTab === 'assistant' && (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-5">
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-600" />
              AI Tutorial Assistant (Voice & Text · {viewLang})
            </h3>
            <p className="text-xs text-slate-500">
              Ask any question about File Opener, PDF tools, App Lock, Maintenance countdown, or
              Work management.
            </p>
          </div>

          <form onSubmit={askAssistant} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={aiQuestion}
              onChange={(e) => setAiQuestion(e.target.value)}
              placeholder={`Ask a question in ${viewLang}...`}
              className="flex-1 min-w-60 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <button
              type="button"
              onClick={startVoicePrompt}
              className={`px-3 py-2 text-xs rounded-lg border flex items-center gap-1 ${
                listening
                  ? 'border-red-500 text-red-600'
                  : 'border-slate-300 dark:border-slate-700'
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
              {listening ? 'Listening...' : 'Voice Ask'}
            </button>
            <button
              type="submit"
              disabled={aiLoading}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
            >
              {aiLoading ? 'Thinking...' : 'Get Answer'}
            </button>
          </form>

          {aiReply && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <div className="font-bold text-sm">{aiReply.relatedSection}</div>
                <button
                  type="button"
                  onClick={() => speakText(`${aiReply.answer}. ${aiReply.steps.join('. ')}`)}
                  className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 flex items-center gap-1"
                >
                  <Volume2 className="w-3.5 h-3.5" /> Listen
                </button>
              </div>
              <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                {aiReply.answer}
              </p>
              {aiReply.steps?.length > 0 && (
                <ol className="list-decimal pl-4 space-y-1 text-slate-700 dark:text-slate-300">
                  {aiReply.steps.map((s, idx) => (
                    <li key={idx}>{s}</li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: ADMIN TUTORIAL MANAGEMENT & AGENT PROGRESS */}
      {activeTab === 'admin' && isAdmin && (
        <div className="space-y-6">
          <form
            onSubmit={createAdminTutorial}
            className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4 text-xs"
          >
            <h3 className="text-base font-bold flex items-center gap-1.5">
              <Plus className="w-4 h-4" />
              Add New Pre-Generated Tutorial / Upload Video
            </h3>
            <div className="grid sm:grid-cols-4 gap-3">
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Tutorial Title"
                className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="text"
                required
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                placeholder="Category (e.g. PDF Tools)"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="text"
                value={newButtonTarget}
                onChange={(e) => setNewButtonTarget(e.target.value)}
                placeholder="Target Button Label"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="grid sm:grid-cols-4 gap-3 items-center">
              <select
                value={newLevel}
                onChange={(e) =>
                  setNewLevel(e.target.value as 'Beginner' | 'Intermediate' | 'Advanced')
                }
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="Beginner">Beginner</option>
                <option value="Intermediate">Intermediate</option>
                <option value="Advanced">Advanced</option>
              </select>
              <input
                type="number"
                min={10}
                max={3600}
                value={newDuration}
                onChange={(e) => setNewDuration(Number(e.target.value))}
                placeholder="Duration (sec)"
                className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <label className="cursor-pointer px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-center truncate flex items-center justify-center gap-1.5">
                <Upload className="w-3.5 h-3.5" />
                {newVideoName || 'Upload MP4 / WebM (Optional)'}
                <input
                  type="file"
                  accept="video/mp4,video/webm"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setNewVideoName(f.name);
                    setNewVideoExt(f.name.split('.').pop() || 'mp4');
                    const r = new FileReader();
                    r.onload = () => setNewVideoB64(String(r.result));
                    r.readAsDataURL(f);
                  }}
                />
              </label>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={newImportant}
                    onChange={(e) => setNewImportant(e.target.checked)}
                  />
                  Important
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={newRequired}
                    onChange={(e) => setNewRequired(e.target.checked)}
                  />
                  Required
                </label>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <textarea
                rows={3}
                value={newStepsText}
                onChange={(e) => setNewStepsText(e.target.value)}
                placeholder="Written steps (one step per line)..."
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <textarea
                rows={3}
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="Important operational notes..."
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
            >
              Publish Tutorial
            </button>
          </form>

          {/* Manage Existing Tutorials & Agent Progress */}
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="py-2.5 px-4">Title / Category</th>
                  <th className="py-2.5 px-4">Version</th>
                  <th className="py-2.5 px-4">Flags</th>
                  <th className="py-2.5 px-4">Agent Completions</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {tutorials.map((t) => {
                  const completions = allProgress.filter(
                    (p) => p.tutorialId === t.id && p.status === 'completed'
                  ).length;
                  return (
                    <tr key={t.id}>
                      <td className="py-2.5 px-4">
                        {editingId === t.id ? (
                          <div className="space-y-1.5">
                            <input
                              type="text"
                              value={editTitle}
                              onChange={(e) => setEditTitle(e.target.value)}
                              className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                            <input
                              type="text"
                              value={editNotes}
                              onChange={(e) => setEditNotes(e.target.value)}
                              className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </div>
                        ) : (
                          <>
                            <div className="font-semibold">{t.title}</div>
                            <div className="text-slate-500">
                              {t.category} · {t.buttonTarget}
                            </div>
                          </>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono">
                        {editingId === t.id ? (
                          <input
                            type="text"
                            value={editVersion}
                            onChange={(e) => setEditVersion(e.target.value)}
                            className="w-20 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        ) : (
                          t.version
                        )}
                      </td>
                      <td className="py-2.5 px-4 space-x-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/tutorials/${t.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ published: !t.published }),
                            });
                            loadTutorials();
                          }}
                          className={`px-2 py-0.5 rounded border ${
                            t.published
                              ? 'border-emerald-300 text-emerald-700'
                              : 'border-slate-300 text-slate-500'
                          }`}
                        >
                          {t.published ? 'Published' : 'Hidden'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/tutorials/${t.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ important: !t.important }),
                            });
                            loadTutorials();
                          }}
                          className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700"
                        >
                          {t.important ? 'Important' : 'Standard'}
                        </button>
                      </td>
                      <td className="py-2.5 px-4 font-mono">{completions} user(s)</td>
                      <td className="py-2.5 px-4 text-right space-x-1.5">
                        {editingId === t.id ? (
                          <button
                            type="button"
                            onClick={() => saveEditTutorial(t.id)}
                            className="px-2.5 py-1 rounded bg-emerald-600 text-white"
                          >
                            Save
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(t.id);
                              setEditTitle(t.title);
                              setEditNotes(t.notes);
                              setEditVersion(t.version);
                            }}
                            className="p-1.5 rounded border border-slate-300 dark:border-slate-700"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/tutorials/${t.id}`, { method: 'DELETE' });
                            loadTutorials();
                          }}
                          className="p-1.5 rounded border border-red-300 text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
