import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Apple,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderArchive,
  FolderGit2,
  GitBranch,
  Loader2,
  Lock,
  Monitor,
  Play,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AppBuildJob,
  GitHubBuildPublicStatus,
  PublicUser,
} from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';
import { playSound } from '../lib/soundEffects.ts';
import { GitHubApiTesterView } from './GitHubApiTesterView.tsx';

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

interface AppInstallerViewProps {
  currentUser: PublicUser;
}

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

export const AppInstallerView: React.FC<AppInstallerViewProps> = ({ currentUser }) => {
  const isAdmin = currentUser.role === 'admin';
  const [subTab, setSubTab] = useState<'builder' | 'github_repos'>('builder');
  const [binaries, setBinaries] = useState<AllBinaryStatuses | null>(null);
  const [jobs, setJobs] = useState<AppBuildJob[]>([]);
  const [github, setGithub] = useState<GitHubBuildPublicStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploadingZip, setUploadingZip] = useState(false);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  // Admin GitHub Actions config
  const [ghRepo, setGhRepo] = useState('');
  const [ghBranch, setGhBranch] = useState('main');
  const [ghToken, setGhToken] = useState('');
  const [savingGh, setSavingGh] = useState(false);

  // Admin direct compiled binary upload
  const [binPlatform, setBinPlatform] = useState<'android' | 'windows' | 'appleIos' | 'appleMac'>('android');
  const [uploadingBin, setUploadingBin] = useState(false);

  const loadOverview = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{
        binaries: AllBinaryStatuses;
        jobs: AppBuildJob[];
        github: GitHubBuildPublicStatus;
      }>('/api/app-installer/overview');
      setBinaries(data.binaries);
      setJobs(data.jobs);
      setGithub(data.github);
      if (data.github.repo) setGhRepo(data.github.repo);
      if (data.github.branch) setGhBranch(data.github.branch);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load App Installer overview.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview();
  }, []);

  const triggerDownload = async (endpoint: string, fallbackName: string, includeOrigin = true) => {
    setDownloadingKey(fallbackName);
    setError('');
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
          // keep default
        }
        throw new Error(errText);
      }
      const disposition = res.headers.get('content-disposition') || '';
      const match = disposition.match(/filename="?([^";]+)"?/i);
      const fileName = match?.[1] || fallbackName;
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      setTimeout(() => {
        link.remove();
        URL.revokeObjectURL(blobUrl);
      }, 2000);
      playSound('download');
      setFeedback(`Download started: ${fileName}`);
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleUploadZip = async (file: File) => {
    setError('');
    setFeedback('');
    if (!file.name.toLowerCase().endsWith('.zip')) {
      setError('Please select a valid .zip app kit file.');
      return;
    }
    if (file.size > 40 * 1024 * 1024) {
      setError('ZIP file must be under 40 MB.');
      return;
    }
    setUploadingZip(true);
    try {
      const base64Data = await fileToDataUrl(file);
      const res = await apiFetch<{ job: AppBuildJob; github: GitHubBuildPublicStatus }>(
        '/api/app-installer/upload-zip',
        {
          method: 'POST',
          body: JSON.stringify({ fileName: file.name, base64Data }),
        }
      );
      setGithub(res.github);
      setJobs((prev) => [res.job, ...prev.filter((j) => j.id !== res.job.id)]);
      playSound('success');
      setFeedback(`Uploaded & validated ${res.job.fileName} (${res.job.id}).`);
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'ZIP validation failed.');
    } finally {
      setUploadingZip(false);
    }
  };

  const handleTriggerGithub = async (jobId: string) => {
    setBusyJobId(jobId);
    setError('');
    setFeedback('');
    try {
      const res = await apiFetch<{ job: AppBuildJob }>(
        `/api/app-installer/jobs/${jobId}/trigger-github`,
        { method: 'POST' }
      );
      setJobs((prev) => prev.map((j) => (j.id === jobId ? res.job : j)));
      playSound('success');
      setFeedback(res.job.statusMessage);
    } catch (err) {
      playSound('warning');
      setError(err instanceof Error ? err.message : 'Could not trigger GitHub Actions build.');
      await loadOverview();
    } finally {
      setBusyJobId(null);
    }
  };

  const handleSyncGithub = async (jobId: string) => {
    setBusyJobId(jobId);
    setError('');
    setFeedback('');
    try {
      const res = await apiFetch<{ job: AppBuildJob; message?: string }>(
        `/api/app-installer/jobs/${jobId}/sync-github`,
        { method: 'POST' }
      );
      setJobs((prev) => prev.map((j) => (j.id === jobId ? res.job : j)));
      setFeedback(res.message || res.job.statusMessage);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync GitHub Actions status.');
    } finally {
      setBusyJobId(null);
    }
  };

  const handleDeleteJob = async (jobId: string) => {
    if (!isAdmin) return;
    setBusyJobId(jobId);
    setError('');
    try {
      await apiFetch(`/api/app-installer/jobs/${jobId}`, { method: 'DELETE' });
      setJobs((prev) => prev.filter((j) => j.id !== jobId));
      setFeedback(`Removed build record ${jobId}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete build job.');
    } finally {
      setBusyJobId(null);
    }
  };

  const handleSaveGithubConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingGh(true);
    setError('');
    setFeedback('');
    try {
      const res = await apiFetch<{ ok: boolean; github: GitHubBuildPublicStatus }>(
        '/api/app-installer/github-config',
        {
          method: 'POST',
          body: JSON.stringify({
            repo: ghRepo.trim(),
            branch: ghBranch.trim() || 'main',
            ...(ghToken.trim() ? { token: ghToken.trim() } : {}),
          }),
        }
      );
      setGithub(res.github);
      setGhToken('');
      playSound('success');
      setFeedback(`GitHub Actions connected to ${res.github.repo} (${res.github.branch}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save GitHub Actions config.');
    } finally {
      setSavingGh(false);
    }
  };

  const handleUploadCompiledBinary = async (file: File) => {
    if (!isAdmin) return;
    setError('');
    setFeedback('');
    if (file.size > 45 * 1024 * 1024) {
      setError('Binary file must be under 45 MB.');
      return;
    }
    setUploadingBin(true);
    try {
      const base64Data = await fileToDataUrl(file);
      const res = await apiFetch<{ ok: boolean; binaries: AllBinaryStatuses }>(
        '/api/app-installer/upload-binary',
        {
          method: 'POST',
          body: JSON.stringify({ platform: binPlatform, base64Data }),
        }
      );
      setBinaries(res.binaries);
      playSound('success');
      setFeedback(`Uploaded compiled binary (${file.name}). Login page & Agents can now download it directly!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload compiled binary.');
    } finally {
      setUploadingBin(false);
    }
  };

  const platformCard = (
    key: 'android' | 'windows' | 'appleIos',
    title: string,
    ext: string,
    icon: React.ReactNode,
    kitEndpoint: string,
    kitFileName: string,
    accentClass: string
  ) => {
    const info = binaries?.[key];
    return (
      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 flex flex-col justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-sm">
              {icon}
              <span>{title}</span>
            </div>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                info?.available
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
              }`}
            >
              {info?.available ? 'Ready' : 'Build Needed'}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            {info?.available
              ? `Direct installer ready (${info.fileName || ext}${info.sizeBytes ? ` · ${formatBytes(info.sizeBytes)}` : ''}).`
              : `No compiled ${ext} uploaded yet. Download the ZIP kit below and build via GitHub Actions.`}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {info?.available && info.downloadUrl ? (
            <button
              type="button"
              onClick={() => void triggerDownload(info.downloadUrl!, info.fileName || `app${ext}`, false)}
              className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer ${accentClass}`}
            >
              <Download className="w-3.5 h-3.5" />
              Download {ext}
            </button>
          ) : null}
          <button
            type="button"
            disabled={downloadingKey === kitFileName}
            onClick={() => void triggerDownload(kitEndpoint, kitFileName, true)}
            className="flex-1 py-2 px-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <FolderArchive className="w-3.5 h-3.5" />
            {downloadingKey === kitFileName ? 'Preparing...' : `Get ${ext} Kit (.zip)`}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-emerald-600" />
            App Installer &amp; APK Builder (GitHub Actions ZIP Pipeline)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Available for both Admin and Agents — upload your app kit <code>.zip</code>, inspect workflow checks, trigger automatic GitHub Actions APK/EXE/IPA build, or download compiled installers directly.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Status
        </button>
      </div>

      {/* Section Tabs: APK Builder | GitHub Repos (Octokit) */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setSubTab('builder')}
          className={`px-3.5 py-2 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            subTab === 'builder'
              ? 'bg-slate-900 dark:bg-blue-600 text-white'
              : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Smartphone className="w-3.5 h-3.5" />
          APK / App Builder
        </button>
        <button
          type="button"
          onClick={() => setSubTab('github_repos')}
          className={`px-3.5 py-2 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            subTab === 'github_repos'
              ? 'bg-purple-600 text-white'
              : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <FolderGit2 className="w-3.5 h-3.5" />
          GitHub Repos (Octokit)
        </button>
      </div>

      {subTab === 'github_repos' ? (
        <GitHubApiTesterView
          currentUser={currentUser}
          githubStatus={github}
          onOpenBuilder={() => setSubTab('builder')}
          onGithubConfigUpdated={(next) => {
            setGithub(next);
            if (next.repo) setGhRepo(next.repo);
            if (next.branch) setGhBranch(next.branch);
          }}
        />
      ) : (
        <>
      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{feedback}</span>
        </div>
      )}

      {/* How It Works Banner */}
      <div className="border border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/20 rounded-xl p-4 text-xs text-blue-900 dark:text-blue-200 space-y-1.5">
        <div className="font-bold flex items-center gap-1.5">
          <GitBranch className="w-4 h-4 text-blue-600" />
          <span>How ZIP → APK Auto-Build Works (Admin &amp; Agent)</span>
        </div>
        <ol className="list-decimal list-inside space-y-1 text-[11px] leading-relaxed">
          <li>Download the ready-to-build <strong>.zip</strong> kit for Android, Windows, or Apple (from the Login page or cards below).</li>
          <li>Upload that <strong>.zip</strong> file in the box below — the portal checks every required file and GitHub Actions workflow automatically.</li>
          <li>
            Click <strong>Start Build on GitHub Actions</strong> to trigger compilation in the cloud (no Android Studio needed). Once ready, download the real <strong>.apk / .exe / .ipa</strong>!
          </li>
        </ol>
      </div>

      {/* Platform Direct Downloads & Kits */}
      <div className="grid md:grid-cols-3 gap-4">
        {platformCard(
          'android',
          'Android App',
          '.apk',
          <Smartphone className="w-4 h-4 text-emerald-600" />,
          '/api/download/kit/android',
          'Dharmendra-Portal-Android-APK-Kit.zip',
          'bg-emerald-600 hover:bg-emerald-700'
        )}
        {platformCard(
          'windows',
          'Windows Desktop',
          '.exe',
          <Monitor className="w-4 h-4 text-blue-600" />,
          '/api/download/kit/windows',
          'Dharmendra-Portal-Windows-EXE-Kit.zip',
          'bg-blue-600 hover:bg-blue-700'
        )}
        {platformCard(
          'appleIos',
          'Apple iOS / iPad',
          '.ipa',
          <Apple className="w-4 h-4 text-slate-900 dark:text-white" />,
          '/api/download/kit/apple',
          'Dharmendra-Portal-Apple-IPA-Kit.zip',
          'bg-slate-900 hover:bg-slate-800 dark:bg-slate-700'
        )}
      </div>

      {/* ZIP Upload Dropzone (Available to Both Admin and Agent) */}
      <div className="border-2 border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-xl p-6 text-center space-y-3">
        <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
          {uploadingZip ? <Loader2 className="w-5 h-5 animate-spin" /> : <Upload className="w-5 h-5" />}
        </div>
        <div className="space-y-1">
          <h3 className="text-sm font-bold">Upload App Kit ZIP to Start Build Pipeline</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Upload <code>Dharmendra-Portal-Android-APK-Kit.zip</code> (or Windows/Apple kit) to validate contents and queue the GitHub Actions build.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <label className="cursor-pointer px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-2">
            <FolderArchive className="w-4 h-4" />
            {uploadingZip ? 'Validating ZIP Archive...' : 'Select & Upload ZIP File'}
            <input
              type="file"
              accept=".zip"
              disabled={uploadingZip}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUploadZip(f);
                e.target.value = '';
              }}
            />
          </label>
          <span className="text-[11px] font-mono text-slate-500">
            GitHub Actions:{' '}
            <strong className={github?.configured ? 'text-emerald-600' : 'text-amber-600'}>
              {github?.configured ? `Connected (${github.repo})` : 'Not Connected'}
            </strong>
          </span>
        </div>
      </div>

      {/* Build Jobs List */}
      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold">App Build Pipeline History ({jobs.length})</h3>
          {!isAdmin && (
            <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
              <Lock className="w-3 h-3" />
              Agents cannot permanently delete build records
            </span>
          )}
        </div>

        {jobs.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
            No ZIP kits uploaded yet. Download a kit above and upload it to start the build pipeline.
          </div>
        ) : (
          <div className="space-y-4">
            {jobs.map((job) => {
              const isBusy = busyJobId === job.id;
              return (
                <div
                  key={job.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="font-bold text-sm flex flex-wrap items-center gap-2">
                        <span>{job.fileName}</span>
                        <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 uppercase">
                          {job.platform}
                        </span>
                        <span
                          className={`font-mono text-[10px] px-2 py-0.5 rounded uppercase font-semibold ${
                            job.status === 'completed'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : job.status === 'failed'
                                ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                                : job.status === 'queued' || job.status === 'in_progress'
                                  ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}
                        >
                          {job.status.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {job.id} · {formatBytes(job.sizeBytes)} · Uploaded by {job.uploadedByName} ({job.uploadedById}) ·{' '}
                        {new Date(job.createdAt).toLocaleString()}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleTriggerGithub(job.id)}
                        className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        Start Build on GitHub
                      </button>
                      {github?.configured && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSyncGithub(job.id)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw className={`w-3 h-3 ${isBusy ? 'animate-spin' : ''}`} />
                          Sync Status
                        </button>
                      )}
                      {job.githubRunUrl && (
                        <a
                          href={job.githubRunUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-lg border border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300 font-medium inline-flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3" />
                          GitHub Actions
                        </a>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteJob(job.id)}
                          className="p-1.5 rounded-lg border border-red-300 dark:border-red-800 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          title="Delete Build Job (Admin Only)"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="space-y-1">
                    <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          job.status === 'completed'
                            ? 'bg-emerald-600'
                            : job.status === 'failed'
                              ? 'bg-red-600'
                              : 'bg-blue-600'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(8, job.progressPercent))}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">{job.statusMessage}</p>
                  </div>

                  {/* Validation Checklist */}
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
                    {job.validationChecks.map((chk) => (
                      <div
                        key={chk.label}
                        className="p-2 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-start gap-2"
                      >
                        {chk.ok ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold text-[11px] truncate">{chk.label}</div>
                          <div className="text-[10px] text-slate-500 truncate">{chk.detail}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Admin Only: GitHub Actions Connection + Direct Compiled Binary Upload */}
      {isAdmin && (
        <div className="grid lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleSaveGithubConfig}
            className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-blue-600" />
                Connect GitHub Actions (Admin Only)
              </h3>
              <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                {github?.configured ? 'ACTIVE' : 'SETUP'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              Stored server-side only (Agents never see your token). Once connected, both Admin and Agents can click <strong>Start Build on GitHub</strong> to trigger <code>build-apk.yml</code> automatically.
            </p>
            <div className="grid sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                required
                value={ghRepo}
                onChange={(e) => setGhRepo(e.target.value)}
                placeholder="owner/repo-name"
                className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
              <input
                type="text"
                value={ghBranch}
                onChange={(e) => setGhBranch(e.target.value)}
                placeholder="main"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>
            <input
              type="password"
              value={ghToken}
              onChange={(e) => setGhToken(e.target.value)}
              placeholder={
                github?.hasToken
                  ? 'Token saved (leave blank to keep existing)'
                  : 'GitHub Fine-Grained Token (Actions: Read & Write)'
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingGh}
                className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 text-white font-semibold disabled:opacity-50 cursor-pointer"
              >
                {savingGh ? 'Saving...' : 'Save GitHub Build Settings'}
              </button>
            </div>
          </form>

          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              Publish Compiled Binary Directly (Admin Only)
            </h3>
            <p className="text-[11px] text-slate-500">
              After downloading your compiled <code>.apk</code>, <code>.exe</code>, <code>.ipa</code>, or <code>.dmg</code> from GitHub Actions, upload it here so Agents and the Login Page get instant 1-click downloads without touching GitHub.
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={binPlatform}
                onChange={(e) =>
                  setBinPlatform(e.target.value as 'android' | 'windows' | 'appleIos' | 'appleMac')
                }
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-medium"
              >
                <option value="android">Android (.apk)</option>
                <option value="windows">Windows (.exe)</option>
                <option value="appleIos">Apple iOS (.ipa)</option>
                <option value="appleMac">Apple Mac (.dmg)</option>
              </select>
              <label className="cursor-pointer flex-1 py-2 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center justify-center gap-2">
                <Upload className="w-3.5 h-3.5" />
                {uploadingBin ? 'Publishing Binary...' : 'Upload Compiled File'}
                <input
                  type="file"
                  accept=".apk,.exe,.ipa,.dmg"
                  disabled={uploadingBin}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadCompiledBinary(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            <div className="text-[11px] text-slate-500">
              Files are saved directly to <code>public/downloads/</code> and served on the Login Page and App Installer right away.
            </div>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
};
