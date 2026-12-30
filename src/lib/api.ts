import { playSound } from './soundEffects.ts';

// In-memory bearer token store (never written to localStorage/sessionStorage)
let authToken: string | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export function describeHttpStatusReason(status: number, urlPath?: string): string {
  switch (status) {
    case 400:
      return 'Invalid or missing input data sent to the server.';
    case 401:
      return 'Your session expired or login credentials are invalid. Please sign in again.';
    case 403:
      return 'Permission denied or this IP/account is restricted by Admin policy.';
    case 404:
      return urlPath?.includes('/files/')
        ? 'File or binary data was not found on server storage (server may have restarted).'
        : 'Requested endpoint or record was not found.';
    case 408:
      return 'The request took too long and timed out.';
    case 409:
      return 'Conflict with an existing record (for example, duplicate email or ID).';
    case 413:
      return 'Uploaded file or payload is too large for the server limit.';
    case 415:
      return 'Unsupported media or file format.';
    case 429:
      return 'Too many requests sent in a short time. Wait a few seconds and retry.';
    case 500:
      return 'Internal server error while processing your request.';
    case 502:
      return '502 Bad Gateway — The backend server was restarting, busy, or timed out before responding to the proxy. Wait 3–5 seconds and try again (or reduce large file sizes).';
    case 503:
      return '503 Service Unavailable — Server is temporarily overloaded or under Maintenance.';
    case 504:
      return '504 Gateway Timeout — The operation took longer than the proxy timeout limit.';
    default:
      return `HTTP ${status} error returned by server/proxy.`;
  }
}

export function formatHttpFailureReason(
  status: number,
  rawBody: string,
  contentType?: string | null,
  urlPath?: string
): string {
  const trimmed = (rawBody || '').trim();
  if (trimmed) {
    const looksJson =
      (contentType && contentType.includes('application/json')) ||
      trimmed.startsWith('{') ||
      trimmed.startsWith('[');
    if (looksJson) {
      try {
        const parsed = JSON.parse(trimmed) as {
          error?: string;
          message?: string;
          reason?: string;
          details?: string;
        };
        const primary = parsed.error || parsed.message || '';
        const extra = parsed.reason || parsed.details || '';
        if (primary && extra && !primary.includes(extra)) {
          return `${primary} (Reason: ${extra})`;
        }
        if (primary) {
          return status >= 500 && !primary.includes(String(status))
            ? `${primary} [${status}]`
            : primary;
        }
      } catch {
        // fall through to text inspection
      }
    }

    // If proxy/Cloud Run returned an HTML error page (e.g., 502 Bad Gateway HTML)
    if (/<html|<title|<body/i.test(trimmed)) {
      const titleMatch = /<title>([^<]+)<\/title>/i.exec(trimmed);
      const htmlTitle = titleMatch?.[1]?.trim();
      const baseReason = describeHttpStatusReason(status, urlPath);
      return htmlTitle
        ? `Request failed (${status}: ${htmlTitle}) — Reason: ${baseReason}`
        : `Request failed (${status}) — Reason: ${baseReason}`;
    }

    if (trimmed.length <= 240) {
      return `Request failed (${status}) — Reason: ${trimmed}`;
    }
  }

  return `Request failed (${status}) — Reason: ${describeHttpStatusReason(status, urlPath)}`;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  let res: Response;
  try {
    res = await fetch(path, { ...options, headers, credentials: 'include' });
  } catch (networkErr) {
    playSound('error');
    const detail = networkErr instanceof Error ? networkErr.message : 'Network connection interrupted';
    throw new Error(
      `Connection failed — Reason: Could not reach the portal server (${detail}). Check your internet connection or wait if the server is restarting.`
    );
  }

  if (!res.ok) {
    if (!path.startsWith('/api/auth/me')) {
      playSound('error');
    }
    const rawText = await res.text().catch(() => '');
    const msg = formatHttpFailureReason(
      res.status,
      rawText,
      res.headers.get('content-type'),
      path
    );
    throw new Error(msg);
  }

  return (await res.json()) as T;
}

export async function downloadExcelReport(
  timeframe: string,
  agents: string,
  months?: string[]
): Promise<void> {
  const headers: Record<string, string> = {};
  if (authToken) headers['Authorization'] = `Bearer ${authToken}`;
  const monthsQuery = months && months.length > 0 ? `&months=${encodeURIComponent(months.join(','))}` : '';
  const url = `/api/reports/export?timeframe=${encodeURIComponent(timeframe)}&agents=${encodeURIComponent(agents)}${monthsQuery}`;
  let res: Response;
  try {
    res = await fetch(url, { headers, credentials: 'include' });
  } catch (networkErr) {
    playSound('error');
    const detail = networkErr instanceof Error ? networkErr.message : 'Network error';
    throw new Error(`Excel download failed — Reason: Could not reach server (${detail}).`);
  }
  if (!res.ok) {
    playSound('error');
    const rawText = await res.text().catch(() => '');
    throw new Error(
      formatHttpFailureReason(res.status, rawText, res.headers.get('content-type'), url)
    );
  }
  playSound('download');
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = `dharma_processed_rejected_${timeframe}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objUrl);
}
