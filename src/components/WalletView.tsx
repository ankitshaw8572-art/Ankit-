import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  Send,
  Wallet,
  XCircle,
} from 'lucide-react';
import type {
  PublicUser,
  WalletAccount,
  WalletRechargeRequest,
  WalletTransaction,
  WalletTransactionType,
} from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';

interface WalletViewProps {
  currentUser: PublicUser;
  agents: Array<{ id: string; name: string; role: string }>;
}

function formatInr(amount: number): string {
  return `₹${Number(amount || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatIstTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return iso;
  }
}

export const WalletView: React.FC<WalletViewProps> = ({ currentUser, agents }) => {
  const isAdmin = currentUser.role === 'admin';

  const [loading, setLoading] = useState(true);
  const [wallet, setWallet] = useState<WalletAccount | null>(null);
  const [allWallets, setAllWallets] = useState<WalletAccount[]>([]);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [rechargeRequests, setRechargeRequests] = useState<WalletRechargeRequest[]>([]);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Agent / User Recharge Request Form
  const [reqAmount, setReqAmount] = useState('');
  const [reqNote, setReqNote] = useState('');
  const [reqBusy, setReqBusy] = useState(false);

  // Admin Direct Transaction Form
  const [txnUserId, setTxnUserId] = useState(currentUser.id);
  const [txnType, setTxnType] = useState<WalletTransactionType>('credit');
  const [txnAmount, setTxnAmount] = useState('');
  const [txnDesc, setTxnDesc] = useState('');
  const [txnRef, setTxnRef] = useState('');
  const [txnBusy, setTxnBusy] = useState(false);

  // Admin Review Remarks per request
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [decisionBusyId, setDecisionBusyId] = useState<string | null>(null);

  // Ledger Filtering
  const [txnSearch, setTxnSearch] = useState('');
  const [txnTypeFilter, setTxnTypeFilter] = useState<'all' | WalletTransactionType>('all');
  const [txnUserFilter, setTxnUserFilter] = useState<string>('ALL');

  const loadWalletData = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{
        wallet: WalletAccount;
        allWallets: WalletAccount[];
        transactions: WalletTransaction[];
        rechargeRequests: WalletRechargeRequest[];
      }>('/api/wallet');
      setWallet(res.wallet);
      setAllWallets(res.allWallets);
      setTransactions(res.transactions);
      setRechargeRequests(res.rechargeRequests);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load wallet data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWalletData();
  }, [currentUser.id]);

  const handleSubmitRechargeRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    const amt = Number(reqAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter a valid positive recharge amount.');
      return;
    }
    setReqBusy(true);
    try {
      const res = await apiFetch<{ request: WalletRechargeRequest }>('/api/wallet/recharge-request', {
        method: 'POST',
        body: JSON.stringify({ amount: amt, note: reqNote }),
      });
      setReqAmount('');
      setReqNote('');
      setFeedback(
        `Recharge request ${res.request.id} for ${formatInr(res.request.amount)} sent to Admin for approval.`
      );
      await loadWalletData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit recharge request.');
    } finally {
      setReqBusy(false);
    }
  };

  const handleRechargeDecision = async (id: string, decision: 'approve' | 'reject') => {
    setError('');
    setFeedback('');
    setDecisionBusyId(id);
    try {
      await apiFetch(`/api/wallet/recharge-requests/${id}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          adminNote: reviewNotes[id] || '',
        }),
      });
      setFeedback(
        decision === 'approve'
          ? `Recharge request ${id} approved and wallet credited.`
          : `Recharge request ${id} rejected.`
      );
      await loadWalletData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process recharge request.');
    } finally {
      setDecisionBusyId(null);
    }
  };

  const handleRecordDirectTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    const amt = Number(txnAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter a valid positive transaction amount.');
      return;
    }
    setTxnBusy(true);
    try {
      const res = await apiFetch<{ wallet: WalletAccount; transaction: WalletTransaction }>(
        '/api/wallet/transaction',
        {
          method: 'POST',
          body: JSON.stringify({
            userId: txnUserId,
            type: txnType,
            amount: amt,
            description: txnDesc,
            reference: txnRef,
          }),
        }
      );
      setTxnAmount('');
      setTxnDesc('');
      setTxnRef('');
      setFeedback(
        `Transaction ${res.transaction.id} recorded (${
          txnType === 'credit' ? '+' : '-'
        }${formatInr(res.transaction.amount)}). Updated balance: ${formatInr(res.wallet.balance)}.`
      );
      await loadWalletData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record transaction.');
    } finally {
      setTxnBusy(false);
    }
  };

  const pendingRequests = useMemo(
    () => rechargeRequests.filter((r) => r.status === 'pending'),
    [rechargeRequests]
  );

  const teamTotalBalance = useMemo(
    () => allWallets.reduce((sum, w) => sum + Number(w.balance || 0), 0),
    [allWallets]
  );

  const filteredTransactions = useMemo(() => {
    const q = txnSearch.trim().toLowerCase();
    return transactions.filter((txn) => {
      if (txnTypeFilter !== 'all' && txn.type !== txnTypeFilter) return false;
      if (isAdmin && txnUserFilter !== 'ALL' && txn.userId !== txnUserFilter) return false;
      if (q) {
        const hay =
          `${txn.id} ${txn.userId} ${txn.userName} ${txn.description} ${txn.reference || ''} ${txn.performedByName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, txnSearch, txnTypeFilter, txnUserFilter, isAdmin]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Wallet & Transactions</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isAdmin
              ? 'Manage portal wallet balances, approve agent recharge requests, and inspect every transaction.'
              : 'View your wallet balance, track every credit or debit amount, and request recharge from Admin.'}
          </p>
        </div>

        <button
          type="button"
          onClick={loadWalletData}
          disabled={loading}
          className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Wallet
        </button>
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

      {/* Balance KPI Summary */}
      <div className={`grid gap-4 ${isAdmin ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'}`}>
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Available Wallet Balance</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {loading && !wallet ? '---' : formatInr(wallet?.balance || 0)}
          </div>
          <div className="text-[11px] text-slate-500 font-mono">
            Account: {currentUser.id} · {currentUser.name}
          </div>
        </div>

        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Total Credited / Recharged</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            {loading && !wallet ? '---' : formatInr(wallet?.totalCredited || 0)}
          </div>
          <div className="text-[11px] text-slate-500">All incoming credits & recharges</div>
        </div>

        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Total Debited / Spent</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-red-600 dark:text-red-400">
            {loading && !wallet ? '---' : formatInr(wallet?.totalDebited || 0)}
          </div>
          <div className="text-[11px] text-slate-500">All recorded deductions & payouts</div>
        </div>

        {isAdmin && (
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-1">
            <div className="text-xs font-medium text-slate-500">Team Total & Pending Requests</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {formatInr(teamTotalBalance)}
            </div>
            <div className="text-[11px] text-slate-500 font-mono">
              {allWallets.length} Wallet(s) · {pendingRequests.length} Pending Request(s)
            </div>
          </div>
        )}
      </div>

      {/* Request Recharge Form (Available for Agents, or Admin self-request) + Requests Status */}
      {!isAdmin && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSubmitRechargeRequest}
            className="lg:col-span-5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4"
          >
            <div>
              <h3 className="text-base font-semibold flex items-center gap-2">
                <Wallet className="w-4 h-4" />
                Request Recharge from Admin
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Enter the recharge amount and reason. Admin will review and credit your wallet.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Recharge Amount (₹)
              </label>
              <input
                type="number"
                min="1"
                step="0.01"
                required
                value={reqAmount}
                onChange={(e) => setReqAmount(e.target.value)}
                placeholder="e.g. 500"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[100, 500, 1000, 5000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setReqAmount(String(preset))}
                    className="px-2.5 py-1 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    +₹{preset.toLocaleString('en-IN')}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Message / Reason for Admin
              </label>
              <input
                type="text"
                required
                value={reqNote}
                onChange={(e) => setReqNote(e.target.value)}
                placeholder="e.g. Need wallet recharge for today work expenses"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <button
              type="submit"
              disabled={reqBusy}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {reqBusy ? 'Sending Request...' : 'Send Recharge Request to Admin'}
            </button>
          </form>

          <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3">
            <h3 className="text-base font-semibold">
              My Recharge Requests ({rechargeRequests.length})
            </h3>
            {rechargeRequests.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">
                No recharge requests submitted yet. Use the form on the left to ask Admin for a wallet recharge.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto text-xs">
                {rechargeRequests.map((reqItem) => (
                  <div key={reqItem.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="font-mono font-semibold tabular-nums">
                        {reqItem.id} · {formatInr(reqItem.amount)}
                      </div>
                      <div className="text-slate-600 dark:text-slate-300">{reqItem.note}</div>
                      <div className="text-[11px] text-slate-500">
                        Requested: {formatIstTimestamp(reqItem.createdAt)}
                        {reqItem.adminNote ? ` · Admin Note: ${reqItem.adminNote}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 font-semibold">
                      {reqItem.status === 'pending' && (
                        <span className="text-amber-600 dark:text-amber-400 inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          Pending Admin
                        </span>
                      )}
                      {reqItem.status === 'approved' && (
                        <span className="text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approved & Credited
                        </span>
                      )}
                      {reqItem.status === 'rejected' && (
                        <span className="text-red-600 dark:text-red-400 inline-flex items-center gap-1">
                          <XCircle className="w-3.5 h-3.5" />
                          Rejected
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Admin Controls: Pending Recharge Approvals + Direct Credit/Debit + Team Wallets */}
      {isAdmin && (
        <div className="space-y-6">
          <div className="grid lg:grid-cols-12 gap-6">
            {/* Admin Direct Transaction / Recharge Form */}
            <form
              onSubmit={handleRecordDirectTransaction}
              className="lg:col-span-5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4"
            >
              <div>
                <h3 className="text-base font-semibold flex items-center gap-2">
                  <Wallet className="w-4 h-4" />
                  Recharge / Record Wallet Transaction
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Credit (recharge) or debit any account directly with instant balance calculation.
                </p>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Select Account
                  </label>
                  <select
                    value={txnUserId}
                    onChange={(e) => setTxnUserId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {agents.map((u) => {
                      const w = allWallets.find((item) => item.userId === u.id);
                      return (
                        <option key={u.id} value={u.id}>
                          {u.name} ({u.id}) · Bal: {formatInr(w?.balance || 0)}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Transaction Type
                    </label>
                    <select
                      value={txnType}
                      onChange={(e) => setTxnType(e.target.value as WalletTransactionType)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      <option value="credit">Credit (+ Recharge)</option>
                      <option value="debit">Debit (- Deduct)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Amount (₹)
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="0.01"
                      required
                      value={txnAmount}
                      onChange={(e) => setTxnAmount(e.target.value)}
                      placeholder="e.g. 1000"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {[100, 500, 1000, 5000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setTxnAmount(String(preset))}
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 font-mono hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      ₹{preset.toLocaleString('en-IN')}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Description / Purpose
                  </label>
                  <input
                    type="text"
                    required
                    value={txnDesc}
                    onChange={(e) => setTxnDesc(e.target.value)}
                    placeholder="e.g. Wallet Recharge / Work Settlement / Field Expense"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Reference (Optional — Work ID / UTR / Note)
                  </label>
                  <input
                    type="text"
                    value={txnRef}
                    onChange={(e) => setTxnRef(e.target.value)}
                    placeholder="e.g. WRK-1002 or UPI Ref"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={txnBusy}
                className={`px-4 py-2 text-xs font-semibold text-white rounded-lg whitespace-nowrap disabled:opacity-50 ${
                  txnType === 'credit'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {txnBusy
                  ? 'Recording...'
                  : txnType === 'credit'
                    ? 'Confirm Credit / Recharge'
                    : 'Confirm Debit / Deduction'}
              </button>
            </form>

            {/* Admin Agent Recharge Requests Approval Queue */}
            <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold">
                  Agent Recharge Requests ({pendingRequests.length} Pending · {rechargeRequests.length} Total)
                </h3>
              </div>

              {rechargeRequests.length === 0 ? (
                <p className="text-xs text-slate-500 py-6">
                  No agent recharge requests yet. When an agent asks for a wallet recharge, it will appear here for one-click approval.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[380px] overflow-y-auto text-xs">
                  {rechargeRequests.map((reqItem) => {
                    const targetBal =
                      allWallets.find((w) => w.userId === reqItem.userId)?.balance ?? 0;
                    const busy = decisionBusyId === reqItem.id;
                    return (
                      <div key={reqItem.id} className="py-3.5 space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-0.5">
                            <div className="font-semibold">
                              {reqItem.userName} ({reqItem.userId}) ·{' '}
                              <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                                {formatInr(reqItem.amount)}
                              </span>
                            </div>
                            <div className="text-slate-600 dark:text-slate-300">{reqItem.note}</div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                              {reqItem.id} · Current Bal: {formatInr(targetBal)} ·{' '}
                              {formatIstTimestamp(reqItem.createdAt)}
                            </div>
                          </div>

                          <div className="font-semibold shrink-0">
                            {reqItem.status === 'pending' && (
                              <span className="text-amber-600 dark:text-amber-400 inline-flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5" />
                                Pending
                              </span>
                            )}
                            {reqItem.status === 'approved' && (
                              <span className="text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Approved
                              </span>
                            )}
                            {reqItem.status === 'rejected' && (
                              <span className="text-red-600 dark:text-red-400 inline-flex items-center gap-1">
                                <XCircle className="w-3.5 h-3.5" />
                                Rejected
                              </span>
                            )}
                          </div>
                        </div>

                        {reqItem.status === 'pending' ? (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <input
                              type="text"
                              value={reviewNotes[reqItem.id] || ''}
                              onChange={(e) =>
                                setReviewNotes((prev) => ({
                                  ...prev,
                                  [reqItem.id]: e.target.value,
                                }))
                              }
                              placeholder="Optional remark / UTR..."
                              className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleRechargeDecision(reqItem.id, 'approve')}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold whitespace-nowrap disabled:opacity-50"
                            >
                              Approve & Credit {formatInr(reqItem.amount)}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleRechargeDecision(reqItem.id, 'reject')}
                              className="px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 font-semibold whitespace-nowrap disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          reqItem.adminNote && (
                            <div className="text-[11px] text-slate-500">
                              Admin Remark: {reqItem.adminNote}
                            </div>
                          )
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* All User & Agent Wallets Table */}
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold">All Account Wallets ({allWallets.length})</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Account</th>
                    <th className="py-2.5 px-4 font-medium">Role</th>
                    <th className="py-2.5 px-4 font-medium text-right">Current Balance</th>
                    <th className="py-2.5 px-4 font-medium text-right">Total Credited</th>
                    <th className="py-2.5 px-4 font-medium text-right">Total Debited</th>
                    <th className="py-2.5 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {allWallets.map((w) => (
                    <tr key={w.userId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-4">
                        <span className="font-semibold">{w.userName}</span>{' '}
                        <span className="font-mono text-slate-500">({w.userId})</span>
                      </td>
                      <td className="py-2.5 px-4 capitalize text-slate-500">{w.role}</td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold tabular-nums">
                        {formatInr(w.balance)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                        +{formatInr(w.totalCredited)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-red-600 dark:text-red-400">
                        -{formatInr(w.totalDebited)}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setTxnUserId(w.userId);
                            setTxnType('credit');
                          }}
                          className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium whitespace-nowrap"
                        >
                          Recharge / Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Full Transaction Ledger */}
      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-semibold">
            Transaction History ({filteredTransactions.length})
          </h3>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                type="text"
                value={txnSearch}
                onChange={(e) => setTxnSearch(e.target.value)}
                placeholder="Search txn ID, note, user..."
                className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            {isAdmin && (
              <select
                value={txnUserFilter}
                onChange={(e) => setTxnUserFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="ALL">All Accounts</option>
                {agents.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.id})
                  </option>
                ))}
              </select>
            )}

            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
              {(['all', 'credit', 'debit'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setTxnTypeFilter(mode)}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                    txnTypeFilter === mode
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {mode === 'all' ? 'All' : mode === 'credit' ? 'Credit (+)' : 'Debit (-)'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredTransactions.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            {transactions.length === 0
              ? 'No wallet transactions recorded yet. Any recharge or deduction will appear here with exact amounts.'
              : 'No transactions match your current filter.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Txn ID & IST Time</th>
                  <th className="py-2.5 px-4 font-medium">Account</th>
                  <th className="py-2.5 px-4 font-medium">Type</th>
                  <th className="py-2.5 px-4 font-medium">Details & Reference</th>
                  <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-4 font-medium text-right">Balance After</th>
                  <th className="py-2.5 px-4 font-medium">By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredTransactions.map((txn) => (
                  <tr key={txn.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4">
                      <div className="font-mono font-semibold">{txn.id}</div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {formatIstTimestamp(txn.createdAt)}
                      </div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold">{txn.userName}</div>
                      <div className="font-mono text-[11px] text-slate-500">{txn.userId}</div>
                    </td>
                    <td className="py-2.5 px-4">
                      {txn.type === 'credit' ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                          <ArrowDownLeft className="w-3.5 h-3.5" />
                          Credit
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-semibold text-red-600 dark:text-red-400">
                          <ArrowUpRight className="w-3.5 h-3.5" />
                          Debit
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4">
                      <div>{txn.description}</div>
                      {txn.reference && (
                        <div className="font-mono text-[11px] text-slate-500">
                          Ref: {txn.reference}
                        </div>
                      )}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono font-bold tabular-nums ${
                        txn.type === 'credit'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {txn.type === 'credit' ? '+' : '-'}
                      {formatInr(txn.amount)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      <div>{formatInr(txn.balanceAfter)}</div>
                      <div className="text-[10px] text-slate-400">
                        Prev: {formatInr(txn.balanceBefore)}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-500">
                      {txn.performedByName} ({txn.performedById})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
