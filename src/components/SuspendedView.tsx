import React, { useEffect, useState } from 'react';
import { AlertTriangle, LogOut, PhoneCall, Send } from 'lucide-react';
import type { CallSupportRequest, PublicUser, SuspensionAppeal } from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';

interface SuspendedViewProps {
  user: PublicUser;
  onLogout: () => void;
}

export const SuspendedView: React.FC<SuspendedViewProps> = ({ user, onLogout }) => {
  const [appeals, setAppeals] = useState<SuspensionAppeal[]>([]);
  const [supportRequests, setSupportRequests] = useState<CallSupportRequest[]>([]);
  const [mobile, setMobile] = useState(user.mobile);
  const [email, setEmail] = useState(user.email);
  const [appealDetails, setAppealDetails] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const loadData = async () => {
    try {
      const res = await apiFetch<{
        appeals: SuspensionAppeal[];
        supportRequests: CallSupportRequest[];
      }>('/api/appeals');
      setAppeals(res.appeals);
      setSupportRequests(res.supportRequests);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const submitAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      await apiFetch('/api/appeals', {
        method: 'POST',
        body: JSON.stringify({ mobile, email, appealDetails }),
      });
      setAppealDetails('');
      setFeedback('Appeal submitted to Administrator. Decision will be sent via Email and Notification.');
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Appeal submission failed.');
    }
  };

  const requestCallSupport = async (requestType: 'instant' | 'normal') => {
    setError('');
    setFeedback('');
    try {
      await apiFetch('/api/call-support', {
        method: 'POST',
        body: JSON.stringify({ requestType, mobile }),
      });
      setFeedback(
        requestType === 'instant'
          ? 'Instant Call Support request registered.'
          : 'Normal Callback request registered.'
      );
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Call support request failed.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-4 flex items-center justify-between">
        <div className="text-sm font-semibold">
          {user.name} <span className="font-mono text-slate-500 ml-2">{user.id}</span>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 flex items-center gap-1.5"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </header>

      <main className="max-w-4xl mx-auto p-6 space-y-6">
        <div className="border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 rounded-xl p-5 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <div>
            <h1 className="text-lg font-bold text-red-900 dark:text-red-200">
              Account Suspended
            </h1>
            <p className="text-sm text-red-800 dark:text-red-300 mt-1">
              Reason: {user.suspensionReason || 'Administrative suspension pending review.'}
            </p>
            <p className="text-xs text-red-700 dark:text-red-400 mt-1">
              Dashboard access is restricted. You may submit an appeal or request Call Support below.
            </p>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}
        {feedback && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
            {feedback}
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-6">
          <form
            onSubmit={submitAppeal}
            className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4"
          >
            <h2 className="text-base font-bold">Complaint / Appeal</h2>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">User ID</label>
              <input
                type="text"
                disabled
                value={user.id}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Mobile Number</label>
              <input
                type="tel"
                required
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Registered Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Appeal Details</label>
              <textarea
                required
                rows={4}
                value={appealDetails}
                onChange={(e) => setAppealDetails(e.target.value)}
                placeholder="Explain your case for account restoration..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 px-4 text-sm font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg flex items-center justify-center gap-2"
            >
              <Send className="w-4 h-4" />
              Submit Appeal
            </button>
          </form>

          <div className="space-y-6">
            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4">
              <h2 className="text-base font-bold">Call Support</h2>
              <p className="text-xs text-slate-500">
                Request an immediate support call or schedule a standard callback from the Admin team.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => requestCallSupport('instant')}
                  className="py-2.5 px-3 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg flex items-center justify-center gap-1.5"
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  Instant Call Request
                </button>
                <button
                  type="button"
                  onClick={() => requestCallSupport('normal')}
                  className="py-2.5 px-3 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Normal Callback
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {supportRequests.map((s) => (
                  <div key={s.id} className="py-2 flex items-center justify-between">
                    <span>
                      {s.requestType === 'instant' ? 'Instant Call' : 'Normal Callback'} ·{' '}
                      <span className="font-mono">{s.mobile}</span>
                    </span>
                    <span className="font-semibold">{s.status}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3">
              <h2 className="text-base font-bold">Submitted Appeals</h2>
              {appeals.length === 0 ? (
                <p className="text-xs text-slate-500">No appeals submitted yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {appeals.map((a) => (
                    <div key={a.id} className="py-2.5 space-y-1">
                      <div className="flex items-center justify-between font-medium">
                        <span className="font-mono">{a.id}</span>
                        <span className="uppercase">{a.status.replace('_', ' ')}</span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-400">{a.appealDetails}</p>
                      {a.adminDecisionNote && (
                        <p className="text-slate-500">Decision Note: {a.adminDecisionNote}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
