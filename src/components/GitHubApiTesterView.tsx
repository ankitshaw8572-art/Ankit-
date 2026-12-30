import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  FolderGit2,
  GitBranch,
  Key,
  Play,
  Search,
} from 'lucide-react';
import type { GitHubBuildPublicStatus, PublicUser } from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';
import { playSound } from '../lib/soundEffects.ts';

interface GitHubApiTesterViewProps {
  currentUser: PublicUser;
  githubStatus?: GitHubBuildPublicStatus | null;
  onOpenBuilder?: () => void;
  onGithubConfigUpdated?: (next: GitHubBuildPublicStatus) => void;
}

interface RepositoryItem {
  id: number;
  name: string;
  full_name: string;
  html_url: string;
  description?: string;
  private: boolean;
  default_branch?: string;
  stargazers_count?: number;
  language?: string;
}

const ORG_STORAGE_KEY = 'dwp_github_org';

export const GitHubApiTesterView: React.FC<GitHubApiTesterViewProps> = ({
  currentUser,
  githubStatus,
  onOpenBuilder,
  onGithubConfigUpdated,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const savedOwner =
    githubStatus?.repo && githubStatus.repo.includes('/')
      ? githubStatus.repo.split('/')[0].trim()
      : '';
  const [token, setToken] = useState('');
  const [org, setOrg] = useState(() => {
    if (savedOwner) return savedOwner;
    try {
      return window.localStorage.getItem(ORG_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [apiVersion, setApiVersion] = useState('2026-03-10');
  const [busy, setBusy] = useState(false);
  const [selectingRepo, setSelectingRepo] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [repos, setRepos] = useState<RepositoryItem[] | null>(null);
  const [rawResponse, setRawResponse] = useState<string>('');
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    if (!org && savedOwner) {
      setOrg(savedOwner);
    }
  }, [org, savedOwner]);

  const sampleSnippet = `// Octokit.js
// https://github.com/octokit/core.js#readme
const octokit = new Octokit({
  auth: '${token.trim() ? 'YOUR-TOKEN' : isAdmin ? 'SERVER-CONNECTED-TOKEN' : 'YOUR-TOKEN'}'
})

await octokit.request('GET /orgs/{org}/repos', {
  org: '${org.trim() || 'ORG'}',
  headers: {
    'X-GitHub-Api-Version': '${apiVersion.trim() || '2026-03-10'}'
  }
})`;

  const handleTestRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    const cleanOrg = org.trim() || savedOwner;
    if (!cleanOrg) {
      setError(
        'Enter a GitHub org/username once (or save owner/repo in APK / App Builder → Connect GitHub Actions).'
      );
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{
        org: string;
        targetKind?: 'org' | 'user';
        apiVersion: string;
        authenticated: boolean;
        usedServerToken?: boolean;
        repos: RepositoryItem[];
      }>('/api/github/org-repos', {
        method: 'POST',
        body: JSON.stringify({
          org: cleanOrg,
          token: token.trim() || undefined,
          apiVersion: apiVersion.trim() || '2026-03-10',
        }),
      });
      try {
        window.localStorage.setItem(ORG_STORAGE_KEY, res.org || cleanOrg);
      } catch {
        // ignore storage errors
      }
      if (res.org && res.org !== org) setOrg(res.org);
      setRepos(res.repos || []);
      setRawResponse(JSON.stringify(res, null, 2));
      playSound('success');
      setFeedback(
        `Fetched ${res.repos?.length || 0} ${res.targetKind === 'user' ? 'user' : 'organization'} repositories for "${res.org}"${
          res.usedServerToken
            ? ' using saved server GitHub token.'
            : res.authenticated
              ? ' (authenticated).'
              : ' (public access).'
        }`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GitHub API request failed.');
      setRepos(null);
      setRawResponse('');
      playSound('warning');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectRepoForBuilder = async (repo: RepositoryItem) => {
    if (!isAdmin) return;
    setSelectingRepo(repo.full_name);
    setError('');
    setFeedback('');
    try {
      const res = await apiFetch<{ ok: boolean; github: GitHubBuildPublicStatus }>(
        '/api/app-installer/github-config',
        {
          method: 'POST',
          body: JSON.stringify({
            repo: repo.full_name,
            branch: repo.default_branch || 'main',
          }),
        }
      );
      onGithubConfigUpdated?.(res.github);
      playSound('success');
      setFeedback(
        `Saved "${repo.full_name}" (${repo.default_branch || 'main'}) as your active APK Builder repository.`
      );
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'Failed to save selected repository.');
    } finally {
      setSelectingRepo(null);
    }
  };

  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(sampleSnippet);
      playSound('copy');
      setFeedback('Copied Octokit snippet to clipboard.');
    } catch {
      setFeedback('Unable to copy to clipboard.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <FolderGit2 className="w-5 h-5 text-purple-600" />
            GitHub Organization Repos (Octokit)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Run <code>GET /orgs/{'{org}'}/repos</code> (with automatic personal account fallback) and header <code>X-GitHub-Api-Version: 2026-03-10</code> securely through the server.
          </p>
        </div>
      </div>

      {/* Saved GitHub Repository Status */}
      {githubStatus?.repo ? (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              Saved GitHub repository: <strong className="font-mono">{githubStatus.repo}</strong>{' '}
              ({githubStatus.branch || 'main'}) —{' '}
              {githubStatus.hasToken
                ? 'token saved on server, no need to re-enter.'
                : 'no token saved yet (public access only).'}
            </span>
          </div>
          {isAdmin && onOpenBuilder && (
            <button
              type="button"
              onClick={onOpenBuilder}
              className="px-2.5 py-1 rounded-lg border border-emerald-300 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-[11px] font-semibold cursor-pointer"
            >
              Manage Connection
            </button>
          )}
        </div>
      ) : (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              No repository is saved inside the portal yet (workspace GitHub sync is separate from the app server). Save <code>owner/repo</code> once in <strong>Connect GitHub Actions</strong> so it auto-fills everywhere.
            </span>
          </div>
          {isAdmin && onOpenBuilder && (
            <button
              type="button"
              onClick={onOpenBuilder}
              className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold cursor-pointer"
            >
              Connect Once in APK Builder
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Request Config Form */}
        <form
          onSubmit={handleTestRequest}
          className="lg:col-span-6 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4 text-xs"
        >
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Play className="w-4 h-4 text-purple-600" />
            Octokit Request Parameters
          </h3>

          <div>
            <label className="block font-medium text-slate-500 mb-1">
              GitHub Personal Access Token (<code>auth</code>)
            </label>
            <div className="relative">
              <Key className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
              <input
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={
                  isAdmin
                    ? 'Optional (uses saved GitHub token if blank)'
                    : 'ghp_xxxxxxxxxxxx or leave blank for public orgs'
                }
                className="w-full pl-9 pr-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              {isAdmin
                ? 'Sent in POST body (never in URL). Leave blank to automatically use your connected Admin GitHub token.'
                : 'Optional for public organizations; sent in POST body and never logged in URLs.'}
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-500 mb-1">
                Organization or Username (<code>org</code>)
              </label>
              <input
                type="text"
                required={!savedOwner}
                value={org}
                onChange={(e) => setOrg(e.target.value)}
                placeholder={savedOwner || 'e.g. your-username or org-name'}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">
                API Version Header (<code>X-GitHub-Api-Version</code>)
              </label>
              <input
                type="text"
                required
                value={apiVersion}
                onChange={(e) => setApiVersion(e.target.value)}
                placeholder="e.g. 2026-03-10"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <Code2 className="w-3.5 h-3.5 text-purple-600" />
                Octokit JS Code Snippet
              </span>
              <button
                type="button"
                onClick={() => void copySnippet()}
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                Copy Code
              </button>
            </div>
            <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto leading-relaxed">
              {sampleSnippet}
            </pre>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full px-4 py-2.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 text-xs"
          >
            <Search className="w-4 h-4" />
            {busy ? 'Executing Octokit Request...' : 'Run octokit.request(GET /orgs/{org}/repos)'}
          </button>
        </form>

        {/* Response & Repositories Display */}
        <div className="lg:col-span-6 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4 text-xs flex flex-col">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <FolderGit2 className="w-4 h-4 text-purple-600" />
              Repositories Result ({repos ? repos.length : 0})
            </h3>
            {rawResponse && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(rawResponse);
                    playSound('copy');
                    setFeedback('Copied raw JSON response.');
                  } catch {
                    // ignore
                  }
                }}
                className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-medium cursor-pointer"
              >
                Copy Raw JSON
              </button>
            )}
          </div>

          {!repos ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
              <FolderGit2 className="w-8 h-8 text-slate-300 dark:text-slate-700 mb-2" />
              <p>Run the Octokit request to inspect organization repositories.</p>
            </div>
          ) : repos.length === 0 ? (
            <div className="p-6 text-center text-slate-500 border border-slate-200 dark:border-slate-800 rounded-lg">
              No repositories found for <strong>{org}</strong>.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto max-h-[520px] flex-1">
              {repos.map((repo) => {
                const isSelectedRepo =
                  githubStatus?.repo?.toLowerCase() === repo.full_name.toLowerCase();
                return (
                  <div key={repo.id} className="py-3 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <a
                        href={repo.html_url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-bold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1.5 truncate"
                      >
                        {repo.full_name}
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {repo.private ? 'Private' : 'Public'}
                        </span>
                        {isAdmin &&
                          (isSelectedRepo ? (
                            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" />
                              Active APK Repo
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={selectingRepo === repo.full_name}
                              onClick={() => void handleSelectRepoForBuilder(repo)}
                              className="px-2 py-0.5 rounded text-[10px] font-semibold bg-purple-600 hover:bg-purple-700 text-white disabled:opacity-50 cursor-pointer"
                            >
                              {selectingRepo === repo.full_name ? 'Saving...' : 'Use for APK Builder'}
                            </button>
                          ))}
                      </div>
                    </div>
                    {repo.description && (
                      <p className="text-slate-600 dark:text-slate-300 text-[11px] line-clamp-2">
                        {repo.description}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 pt-0.5">
                      {repo.default_branch && (
                        <span className="font-mono">{repo.default_branch}</span>
                      )}
                      {repo.language && <span>{repo.language}</span>}
                      {typeof repo.stargazers_count === 'number' && (
                        <span>★ {repo.stargazers_count} stars</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
