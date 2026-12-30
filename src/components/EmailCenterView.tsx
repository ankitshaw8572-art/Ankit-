import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  History,
  LogOut,
  Mail,
  Send,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import type { EmailDispatchLog, PublicUser, SupportedLanguage } from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';
import {
  connectGmailWithGoogle,
  disconnectGmail,
  sendEmailViaGmail,
  subscribeGmailAuth,
  type GmailConnectedAccount,
} from '../lib/gmailClient.ts';
import { playSound } from '../lib/soundEffects.ts';

interface EmailCenterViewProps {
  currentUser: PublicUser;
  users: Array<
    PublicUser | { id: string; name: string; role: string; status: string; language: SupportedLanguage; email?: string }
  >;
}

export const EmailCenterView: React.FC<EmailCenterViewProps> = ({ currentUser, users }) => {
  const [gmailAccount, setGmailAccount] = useState<GmailConnectedAccount | null>(null);
  const [hasSendToken, setHasSendToken] = useState(false);
  const [connecting, setConnecting] = useState(false);

  const [toEmail, setToEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [logs, setLogs] = useState<EmailDispatchLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const selectableRecipients = useMemo(() => {
    return users.filter(
      (u): u is PublicUser =>
        'email' in u && Boolean(u.email) && u.status !== 'deleted' && u.id !== currentUser.id
    );
  }, [users, currentUser.id]);

  const loadEmailLogs = async () => {
    setLoadingLogs(true);
    try {
      const res = await apiFetch<{ emails: EmailDispatchLog[] }>('/api/emails/logs');
      setLogs(res.emails || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load email logs.');
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    loadEmailLogs();
    const unsub = subscribeGmailAuth((acct, tokenReady) => {
      setGmailAccount(acct);
      setHasSendToken(tokenReady);
    });
    return unsub;
  }, []);

  const handleConnectGmail = async () => {
    setError('');
    setFeedback('');
    setConnecting(true);
    try {
      const res = await connectGmailWithGoogle();
      setGmailAccount({ email: res.email, name: res.name });
      setHasSendToken(true);
      playSound('success');
      setFeedback(`Connected Gmail (${res.email}) — ready to send emails directly from the portal.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Gmail sign-in failed.');
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnectGmail = async () => {
    await disconnectGmail();
    setGmailAccount(null);
    setHasSendToken(false);
    playSound('toggleOff');
    setFeedback('Disconnected Google Gmail session.');
  };

  const handlePrepareSend = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    const cleanTo = toEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTo)) {
      setError('Enter a valid recipient email address (e.g. name@example.com).');
      return;
    }
    if (!subject.trim()) {
      setError('Email subject is required.');
      return;
    }
    if (!body.trim()) {
      setError('Email message body cannot be empty.');
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmSendGmail = async () => {
    setError('');
    setFeedback('');
    setSending(true);
    try {
      const result = await sendEmailViaGmail({
        to: toEmail.trim(),
        subject: subject.trim(),
        body: body.trim(),
      });
      await apiFetch('/api/emails/log-sent', {
        method: 'POST',
        body: JSON.stringify({
          toEmail: toEmail.trim(),
          subject: subject.trim(),
          body: body.trim(),
          sentVia: 'gmail',
          messageId: result.messageId,
        }),
      }).catch(() => undefined);

      setConfirmOpen(false);
      playSound('send');
      setFeedback(`Email sent via Gmail to ${toEmail.trim()} (Message ID: ${result.messageId}).`);
      setSubject('');
      setBody('');
      await loadEmailLogs();
    } catch (err) {
      setConfirmOpen(false);
      setError(err instanceof Error ? err.message : 'Failed to send email via Gmail.');
    } finally {
      setSending(false);
    }
  };

  const applyTemplate = (kind: 'work_update' | 'slip_reminder' | 'account_welcome') => {
    if (kind === 'work_update') {
      setSubject('Work Status Update — Dharmendra Working Portal');
      setBody(
        `Hello,\n\nPlease check your Work Queue on Dharmendra Working Portal for updated task details and schedule.\n\nRegards,\n${currentUser.name} (${currentUser.id})`
      );
    } else if (kind === 'slip_reminder') {
      setSubject('Evening Slip Upload Reminder (IST 5:00 PM Hub)');
      setBody(
        `Hello,\n\nReminder to upload and verify today's EID / SID acknowledgement slips in the Evening Slip Hub.\n\nRegards,\n${currentUser.name} (${currentUser.id})`
      );
    } else {
      setSubject('Portal Access & Security Reminder');
      setBody(
        `Hello,\n\nYour Dharmendra Working Portal account is active. You can set up a Passkey inside Settings > App Lock & Passkeys for quick sign-in.\n\nRegards,\n${currentUser.name} (${currentUser.id})`
      );
    }
  };

  const mailtoHref = `mailto:${encodeURIComponent(toEmail.trim())}?subject=${encodeURIComponent(
    subject.trim()
  )}&body=${encodeURIComponent(body.trim())}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <Mail className="w-5 h-5 text-blue-600" />
            In-Built Email Center (Gmail Direct Sender)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Send real emails directly from your connected Google Gmail account without needing external API keys.
          </p>
        </div>

        {gmailAccount && hasSendToken ? (
          <div className="flex items-center gap-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-xl px-3.5 py-2 text-xs">
            <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <div>
              <div className="font-semibold text-emerald-900 dark:text-emerald-200">
                {gmailAccount.name}
              </div>
              <div className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                {gmailAccount.email}
              </div>
            </div>
            <button
              type="button"
              onClick={handleDisconnectGmail}
              className="ml-2 px-2.5 py-1 rounded-lg border border-emerald-300 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1"
            >
              <LogOut className="w-3 h-3" />
              Disconnect
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={connecting}
            onClick={handleConnectGmail}
            className="gsi-material-button inline-flex items-center gap-2.5 px-4 py-2 rounded-lg bg-white text-slate-800 border border-slate-300 shadow-sm hover:bg-slate-50 text-xs font-semibold disabled:opacity-60"
          >
            <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
            </svg>
            <span>{connecting ? 'Connecting Google...' : 'Sign in with Google to Send Emails'}</span>
          </button>
        )}
      </div>

      {!hasSendToken && (
        <div className="border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <div className="font-bold text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-blue-600" />
              Connect Google Gmail Once Per Session
            </div>
            <p className="text-blue-800/80 dark:text-blue-300/80">
              For security, Gmail permission stays only in temporary page memory and never saves to browser disk. Click "Sign in with Google" when ready to send directly, or compose and use "Open Mail App".
            </p>
          </div>
          <button
            type="button"
            disabled={connecting}
            onClick={handleConnectGmail}
            className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold shrink-0"
          >
            {connecting ? 'Connecting...' : 'Connect Gmail Now'}
          </button>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{feedback}</span>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Email Composer */}
        <form
          onSubmit={handlePrepareSend}
          className="lg:col-span-7 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold">Compose Email</h3>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => applyTemplate('work_update')}
                className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Template: Work Update
              </button>
              <button
                type="button"
                onClick={() => applyTemplate('slip_reminder')}
                className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Template: Slip Reminder
              </button>
              <button
                type="button"
                onClick={() => applyTemplate('account_welcome')}
                className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Template: Passkey Notice
              </button>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                Recipient Email (To)
              </label>
              <input
                type="email"
                required
                value={toEmail}
                onChange={(e) => setToEmail(e.target.value)}
                placeholder="recipient@example.com"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                Quick-Pick Portal Account (Optional)
              </label>
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) setToEmail(e.target.value);
                }}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">Select Admin / Agent...</option>
                {selectableRecipients.map((u) => (
                  <option key={u.id} value={u.email}>
                    {u.name} ({u.id} · {u.role.toUpperCase()}) — {u.email}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="text-xs">
            <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
              Subject
            </label>
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Enter email subject..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="text-xs">
            <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
              Message Body
            </label>
            <textarea
              required
              rows={8}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write your email message here..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <a
              href={mailtoHref}
              onClick={() => {
                if (toEmail.trim() && subject.trim()) {
                  apiFetch('/api/emails/log-sent', {
                    method: 'POST',
                    body: JSON.stringify({
                      toEmail: toEmail.trim(),
                      subject: subject.trim(),
                      body: body.trim(),
                      sentVia: 'mailto',
                    }),
                  })
                    .then(() => loadEmailLogs())
                    .catch(() => undefined);
                }
              }}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
            >
              <Mail className="w-3.5 h-3.5" />
              Open Device Mail App
            </a>

            <button
              type="submit"
              disabled={!hasSendToken}
              title={!hasSendToken ? 'Sign in with Google first to send directly via Gmail' : ''}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              Review & Send via Gmail
            </button>
          </div>
        </form>

        {/* Dispatch History */}
        <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 flex flex-col space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold flex items-center gap-1.5">
              <History className="w-4 h-4 text-slate-500" />
              Email Dispatch Log ({logs.length})
            </h3>
            <button
              type="button"
              onClick={loadEmailLogs}
              disabled={loadingLogs}
              className="px-2.5 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700"
            >
              {loadingLogs ? 'Loading...' : 'Refresh'}
            </button>
          </div>

          <div className="flex-1 max-h-[420px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {logs.length === 0 ? (
              <p className="py-6 text-slate-500 text-center">No emails logged yet.</p>
            ) : (
              logs.map((em) => (
                <div key={em.id} className="py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold truncate">{em.subject}</span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[10px] uppercase shrink-0">
                      {em.sentVia || em.type}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">To: {em.toEmail}</div>
                  <p className="text-slate-600 dark:text-slate-400 line-clamp-2 whitespace-pre-line">
                    {em.body}
                  </p>
                  <div className="font-mono text-[10px] text-slate-400">
                    {new Date(em.createdAt).toLocaleString()}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Mandatory Confirmation Modal Before Sending Email */}
      <AnimatePresence>
        {confirmOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold flex items-center gap-2">
                  <Send className="w-4 h-4 text-blue-600" />
                  Confirm Gmail Dispatch
                </h3>
                <button
                  type="button"
                  onClick={() => setConfirmOpen(false)}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                <div>
                  <span className="text-slate-500">From:</span>{' '}
                  <span className="font-mono font-semibold">{gmailAccount?.email || 'Connected Gmail'}</span>
                </div>
                <div>
                  <span className="text-slate-500">To:</span>{' '}
                  <span className="font-mono font-semibold">{toEmail.trim()}</span>
                </div>
                <div>
                  <span className="text-slate-500">Subject:</span>{' '}
                  <span className="font-semibold">{subject.trim()}</span>
                </div>
                <div className="pt-2 border-t border-slate-200 dark:border-slate-700 max-h-40 overflow-y-auto whitespace-pre-wrap text-slate-700 dark:text-slate-300">
                  {body.trim()}
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => setConfirmOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={sending}
                  onClick={handleConfirmSendGmail}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  {sending ? 'Sending...' : 'Confirm & Send Now'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
