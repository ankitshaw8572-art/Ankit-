import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Globe,
  Laptop,
  Shield,
  ShieldAlert,
  Smartphone,
  Trash2,
  Unlock,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  AuditLog,
  BlockedIp,
  DeviceConfigRecord,
  DevicePlatform,
  IpLoginRecord,
  PublicUser,
  RecoveryAttempt,
  SecurityAlert,
} from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';

interface SecurityCenterViewProps {
  mode: 'history' | 'alerts' | 'center' | 'devices';
  currentUser: PublicUser;
  agents: Array<{ id: string; name: string; role: string }>;
}

export const SecurityCenterView: React.FC<SecurityCenterViewProps> = ({
  mode,
  currentUser,
  agents,
}) => {
  const isAdmin = currentUser.role === 'admin';

  const [currentIp, setCurrentIp] = useState('');
  const [ipRecords, setIpRecords] = useState<IpLoginRecord[]>([]);
  const [blockedIps, setBlockedIps] = useState<BlockedIp[]>([]);
  const [deviceConfigs, setDeviceConfigs] = useState<DeviceConfigRecord[]>([]);
  const [alerts, setAlerts] = useState<SecurityAlert[]>([]);
  const [recoveryAttempts, setRecoveryAttempts] = useState<RecoveryAttempt[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Manual IP Block Form
  const [blockIpInput, setBlockIpInput] = useState('');
  const [blockReason, setBlockReason] = useState('');
  const [blockTargetCtx, setBlockTargetCtx] = useState('');
  const [blockDeviceType, setBlockDeviceType] = useState<'All' | DevicePlatform>('All');

  // Device IP Config Form (Windows, iPhone, Android, Other)
  const [cfgPlatform, setCfgPlatform] = useState<DevicePlatform>('Windows');
  const [cfgIp, setCfgIp] = useState('');
  const [cfgLabel, setCfgLabel] = useState('');
  const [cfgAgentId, setCfgAgentId] = useState('');
  const [recordView, setRecordView] = useState<'separated' | 'success' | 'failed'>('separated');
  const [deviceFilter, setDeviceFilter] = useState<'All' | DevicePlatform>('All');
  const [clearingBusy, setClearingBusy] = useState(false);

  const loadSecurityData = async () => {
    try {
      if (isAdmin) {
        const res = await apiFetch<{
          currentIp: string;
          ipLoginRecords: IpLoginRecord[];
          blockedIps: BlockedIp[];
          deviceConfigs: DeviceConfigRecord[];
          securityAlerts: SecurityAlert[];
          recoveryAttempts: RecoveryAttempt[];
          auditLogs: AuditLog[];
        }>('/api/security/overview');
        setCurrentIp(res.currentIp);
        setIpRecords(res.ipLoginRecords);
        setBlockedIps(res.blockedIps);
        setDeviceConfigs(res.deviceConfigs);
        setAlerts(res.securityAlerts);
        setRecoveryAttempts(res.recoveryAttempts);
        setAuditLogs(res.auditLogs);
      } else {
        const res = await apiFetch<{
          records: IpLoginRecord[];
          alerts: SecurityAlert[];
          deviceConfigs: DeviceConfigRecord[];
        }>('/api/security/my-ip-history');
        setIpRecords(res.records);
        setAlerts(res.alerts);
        setDeviceConfigs(res.deviceConfigs);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load security data.');
    }
  };

  useEffect(() => {
    loadSecurityData();
  }, [currentUser.id, mode]);

  const handleBlockIp = async (
    ip: string,
    reason = 'Blocked by Administrator',
    targetCtx = 'Manual Security Review',
    deviceCtx = 'All'
  ) => {
    setError('');
    setFeedback('');
    try {
      await apiFetch('/api/security/block-ip', {
        method: 'POST',
        body: JSON.stringify({
          ipAddress: ip,
          reason,
          targetAccountContext: targetCtx,
          deviceContext: deviceCtx,
          deviceType: blockDeviceType,
        }),
      });
      setBlockIpInput('');
      setBlockReason('');
      setBlockTargetCtx('');
      setFeedback(`IP ${ip} added to Block List. Login attempts from this IP are now blocked.`);
      await loadSecurityData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to block IP.');
    }
  };

  const handleUnblockIp = async (id: string) => {
    setError('');
    try {
      await apiFetch(`/api/security/block-ip/${id}`, { method: 'DELETE' });
      setFeedback('IP address unblocked.');
      await loadSecurityData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to unblock IP.');
    }
  };

  const handleAcknowledgeAlert = async (id: string) => {
    try {
      await apiFetch(`/api/security/alerts/${id}/acknowledge`, { method: 'POST' });
      await loadSecurityData();
    } catch {
      // ignore
    }
  };

  const handleSaveDeviceConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      await apiFetch('/api/security/device-config', {
        method: 'POST',
        body: JSON.stringify({
          platform: cfgPlatform,
          ipAddress: cfgIp,
          deviceLabel: cfgLabel,
          assignedUserId: cfgAgentId,
          status: 'active',
          configured: true,
        }),
      });
      setCfgIp('');
      setCfgLabel('');
      setFeedback(`${cfgPlatform} IP configuration saved.`);
      await loadSecurityData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save device configuration.');
    }
  };

  const handleToggleDeviceStatus = async (id: string) => {
    try {
      await apiFetch(`/api/security/device-config/${id}/toggle`, { method: 'PATCH' });
      await loadSecurityData();
    } catch {
      // ignore
    }
  };

  const handleDeleteDeviceConfig = async (id: string) => {
    setError('');
    setFeedback('');
    try {
      await apiFetch(`/api/security/device-config/${id}`, { method: 'DELETE' });
      setFeedback('Device IP configuration cleared.');
      await loadSecurityData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear device configuration.');
    }
  };

  const handleClearIpRecords = async (scope: 'all' | 'success' | 'failed') => {
    setError('');
    setFeedback('');
    setClearingBusy(true);
    try {
      const res = await apiFetch<{ cleared: number }>(`/api/security/ip-records?scope=${scope}`, {
        method: 'DELETE',
      });
      setFeedback(
        scope === 'all'
          ? `Cleared all ${res.cleared} IP login record(s).`
          : `Cleared ${res.cleared} ${scope} IP login record(s).`
      );
      await loadSecurityData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear IP records.');
    } finally {
      setClearingBusy(false);
    }
  };

  const handleClearAlerts = async () => {
    setError('');
    setFeedback('');
    setClearingBusy(true);
    try {
      const res = await apiFetch<{ cleared: number }>('/api/security/alerts', { method: 'DELETE' });
      setFeedback(`Cleared ${res.cleared} security alert(s).`);
      await loadSecurityData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear alerts.');
    } finally {
      setClearingBusy(false);
    }
  };

  const deviceSections: Array<{
    platform: DevicePlatform;
    title: string;
    subtitle: string;
    emptyPlaceholder: string;
    icon: React.ReactNode;
  }> = [
    {
      platform: 'Windows',
      title: 'Windows Device Section',
      subtitle: 'Desktop & laptop Windows endpoints',
      emptyPlaceholder: 'Windows',
      icon: <Laptop className="w-4 h-4" />,
    },
    {
      platform: 'iPhone',
      title: 'iPhone Device Section (iOS)',
      subtitle: 'iPhone & iOS tablet (iPad) endpoints',
      emptyPlaceholder: 'iPhone / iOS',
      icon: <Smartphone className="w-4 h-4" />,
    },
    {
      platform: 'Android',
      title: 'Android Device Section',
      subtitle: 'Android phone & Android tablet endpoints',
      emptyPlaceholder: 'Android',
      icon: <Smartphone className="w-4 h-4" />,
    },
    {
      platform: 'Other',
      title: 'Other Device Section',
      subtitle: 'macOS, Linux & other network endpoints',
      emptyPlaceholder: 'Other',
      icon: <Globe className="w-4 h-4" />,
    },
  ];
  const deviceFilteredIpRecords =
    deviceFilter === 'All'
      ? ipRecords
      : ipRecords.filter((r) => r.deviceType === deviceFilter);
  const successIpRecords = deviceFilteredIpRecords.filter((r) => r.success);
  const failedIpRecords = deviceFilteredIpRecords.filter((r) => !r.success);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight">
            {mode === 'history'
              ? 'IP Login History'
              : mode === 'alerts'
                ? 'Security Alerts'
                : mode === 'devices'
                  ? 'Device IP Configuration (Windows, iPhone, Android & Other)'
                  : 'Security Control Center'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isAdmin
              ? `Full network oversight · Current Admin IP: ${currentIp || 'Detecting...'}`
              : 'Showing your personal login history and security notices only.'}
          </p>
        </div>
      </div>

      <AnimatePresence mode="wait">
        {error && (
          <motion.div
            key="sec-error"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300"
          >
            {error}
          </motion.div>
        )}
        {feedback && (
          <motion.div
            key="sec-feedback"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300"
          >
            {feedback}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Alerts Section */}
      {(mode === 'alerts' || mode === 'center') && (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-semibold flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-red-600" />
              Suspicious IP & Unauthorized Login Alerts ({alerts.length})
            </h3>
            {isAdmin && alerts.length > 0 && (
              <button
                type="button"
                disabled={clearingBusy}
                onClick={handleClearAlerts}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear All Alerts
              </button>
            )}
          </div>
          {alerts.length === 0 ? (
            <p className="text-xs text-slate-500">No suspicious login or recovery alerts recorded.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {alerts.map((al, idx) => (
                <motion.div
                  key={al.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18, delay: Math.min(idx * 0.03, 0.18), ease: [0.16, 1, 0.3, 1] }}
                  className="py-3 flex flex-wrap items-start justify-between gap-4"
                >
                  <div className="space-y-1 text-xs">
                    <div className="font-bold text-red-600 dark:text-red-400 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {al.title}
                    </div>
                    <p className="text-slate-700 dark:text-slate-300">{al.message}</p>
                    <div className="font-mono text-slate-500 tabular-nums">
                      IP Address: {al.ipAddress} · Target Account: {al.targetAccount} · Device:{' '}
                      {al.device} · Status: {al.status} · Action: {al.actionRequired}
                    </div>
                  </div>
                  {isAdmin && (
                    <div className="flex items-center gap-2">
                      {!al.acknowledged && (
                        <button
                          type="button"
                          onClick={() => handleAcknowledgeAlert(al.id)}
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                        >
                          Acknowledge
                        </button>
                      )}
                      {al.ipAddress !== currentIp && (
                        <button
                          type="button"
                          onClick={() =>
                            handleBlockIp(
                              al.ipAddress,
                              al.title,
                              al.targetAccount,
                              al.device
                            )
                          }
                          className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-red-600 text-white hover:bg-red-700"
                        >
                          Block IP
                        </button>
                      )}
                    </div>
                  )}
                </motion.div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Device IP Configuration Section (Windows, iPhone, Android, Other — No Separate Tablet Category) */}
      {(mode === 'devices' || mode === 'center') && (
        <div className="space-y-4">
          <div className="grid md:grid-cols-2 gap-6">
            {deviceSections.map((sec) => {
              const sectionConfigs = deviceConfigs.filter((d) => d.platform === sec.platform);
              const configuredList = sectionConfigs.filter((c) => c.configured);
              const loginCount = ipRecords.filter((r) => r.deviceType === sec.platform).length;
              return (
                <div
                  key={sec.platform}
                  className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold flex items-center gap-2">
                        {sec.icon}
                        {sec.title}
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">{sec.subtitle}</p>
                    </div>
                    <span className="text-xs font-mono text-slate-500 shrink-0">
                      {configuredList.length > 0 ? 'Configured' : 'COMING SOON'}
                    </span>
                  </div>

                  {configuredList.length === 0 ? (
                    <div className="p-6 rounded-lg bg-slate-50 dark:bg-slate-800/60 text-center space-y-1">
                      <div className="text-lg font-mono font-bold tracking-wider">COMING SOON</div>
                      <p className="text-xs text-slate-500">
                        Waiting for Administrator to add {sec.emptyPlaceholder} IP / device configuration details.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {configuredList.map((cfg) => (
                        <div key={cfg.id} className="py-3 flex items-center justify-between gap-3">
                          <div className="space-y-0.5">
                            <div className="font-semibold">{cfg.deviceLabel || `${sec.platform} Endpoint`}</div>
                            <div className="font-mono tabular-nums text-slate-500">
                              IP: {cfg.ipAddress} · Assigned: {cfg.assignedUserId || 'All'}
                            </div>
                            <div
                              className={`font-semibold ${
                                cfg.status === 'blocked' ? 'text-red-600' : 'text-emerald-600'
                              }`}
                            >
                              Status: {cfg.status.toUpperCase()}
                            </div>
                          </div>
                          {isAdmin && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleToggleDeviceStatus(cfg.id)}
                                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium"
                              >
                                {cfg.status === 'blocked' ? 'Unblock' : 'Block'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteDeviceConfig(cfg.id)}
                                title="Remove device IP config"
                                className="p-1.5 rounded-lg border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="text-xs font-semibold mb-1">{sec.platform} Login History</div>
                    <div className="text-xs text-slate-500 font-mono">
                      {loginCount} {sec.platform} login event(s) recorded.
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {isAdmin && (
            <form
              onSubmit={handleSaveDeviceConfig}
              className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4"
            >
              <div>
                <h3 className="text-base font-semibold">
                  Add / Manage Device IP Configuration (Windows, iPhone, Android, Other)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Android tablets count under Android and iOS tablets (iPad) count under iPhone.
                </p>
              </div>
              <div className="grid sm:grid-cols-4 gap-3">
                <select
                  value={cfgPlatform}
                  onChange={(e) => setCfgPlatform(e.target.value as DevicePlatform)}
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="Windows">Windows</option>
                  <option value="iPhone">iPhone (iOS)</option>
                  <option value="Android">Android</option>
                  <option value="Other">Other</option>
                </select>
                <input
                  type="text"
                  required
                  value={cfgIp}
                  onChange={(e) => setCfgIp(e.target.value)}
                  placeholder="IP Address (e.g. 103.42.19.8)"
                  className="px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  type="text"
                  required
                  value={cfgLabel}
                  onChange={(e) => setCfgLabel(e.target.value)}
                  placeholder={
                    cfgPlatform === 'Windows'
                      ? 'Device Label (e.g. Desk-Win-01)'
                      : cfgPlatform === 'iPhone'
                        ? 'Device Label (e.g. Admin-iPhone-01)'
                        : cfgPlatform === 'Android'
                          ? 'Device Label (e.g. Field-Android-01)'
                          : 'Device Label (e.g. Other-Device-01)'
                  }
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <select
                  value={cfgAgentId}
                  onChange={(e) => setCfgAgentId(e.target.value)}
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Any / Shared Device</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.id})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
              >
                Save Device Configuration
              </button>
            </form>
          )}
        </div>
      )}

      {/* Admin IP Blocking Controls */}
      {isAdmin && mode === 'center' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleBlockIp(blockIpInput, blockReason, blockTargetCtx, blockDeviceType);
            }}
            className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3"
          >
            <h3 className="text-base font-semibold flex items-center gap-2">
              <Ban className="w-4 h-4 text-red-600" />
              Block IP Address Manually
            </h3>
            <p className="text-xs text-slate-500">
              Note: Blocking an IP stops all login and recovery attempts from that network address.
              Your current session IP is <span className="font-mono">{currentIp}</span>.
            </p>
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={blockIpInput}
                onChange={(e) => setBlockIpInput(e.target.value)}
                placeholder="IP Address (e.g. 203.0.113.45)"
                className="px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <select
                value={blockDeviceType}
                onChange={(e) =>
                  setBlockDeviceType(e.target.value as 'All' | DevicePlatform)
                }
                className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="All">All Devices</option>
                <option value="Windows">Windows</option>
                <option value="iPhone">iPhone (iOS)</option>
                <option value="Android">Android</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <input
              type="text"
              value={blockTargetCtx}
              onChange={(e) => setBlockTargetCtx(e.target.value)}
              placeholder="Account / Context (e.g. Unauthorized AGT00001 attempt)"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="text"
              value={blockReason}
              onChange={(e) => setBlockReason(e.target.value)}
              placeholder="Reason for blocking"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-red-600 rounded-lg hover:bg-red-700"
            >
              Add to Blocked IP List
            </button>
          </form>

          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3">
            <h3 className="text-base font-semibold">Blocked IP List ({blockedIps.length})</h3>
            {blockedIps.length === 0 ? (
              <p className="text-xs text-slate-500">No IP addresses currently blocked.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto text-xs">
                {blockedIps.map((b) => (
                  <div key={b.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-mono font-bold">{b.ipAddress}</div>
                      <div className="text-slate-500">
                        {b.reason} · Context: {b.targetAccountContext} · {b.deviceType}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleUnblockIp(b.id)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 flex items-center gap-1"
                    >
                      <Unlock className="w-3 h-3" />
                      Unblock
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* IP Login Records (Separated Success & Failed + Device Section Filter) */}
      {(mode === 'history' || mode === 'center') && (
        <div className="space-y-4">
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl px-5 py-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4" />
                <h3 className="text-base font-semibold">
                  IP Login Records ({deviceFilteredIpRecords.length}
                  {deviceFilter !== 'All' ? ` · ${deviceFilter}` : ''})
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setRecordView('separated')}
                    className={`px-3 py-1 rounded-md font-medium ${
                      recordView === 'separated'
                        ? 'bg-white dark:bg-slate-900 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Separated ({deviceFilteredIpRecords.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecordView('success')}
                    className={`px-3 py-1 rounded-md font-medium ${
                      recordView === 'success'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    Success ({successIpRecords.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecordView('failed')}
                    className={`px-3 py-1 rounded-md font-medium ${
                      recordView === 'failed'
                        ? 'bg-red-600 text-white shadow-sm'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    Failed ({failedIpRecords.length})
                  </button>
                </div>
                {isAdmin && ipRecords.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {successIpRecords.length > 0 && (
                      <button
                        type="button"
                        disabled={clearingBusy}
                        onClick={() => handleClearIpRecords('success')}
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                      >
                        Clear Success
                      </button>
                    )}
                    {failedIpRecords.length > 0 && (
                      <button
                        type="button"
                        disabled={clearingBusy}
                        onClick={() => handleClearIpRecords('failed')}
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
                      >
                        Clear Failed
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={clearingBusy}
                      onClick={() => handleClearIpRecords('all')}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg bg-red-600 hover:bg-red-700 text-white inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear All
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <span className="text-slate-500 font-medium mr-1">Device Section:</span>
              {(['All', 'Windows', 'iPhone', 'Android', 'Other'] as const).map((plat) => {
                const count =
                  plat === 'All'
                    ? ipRecords.length
                    : ipRecords.filter((r) => r.deviceType === plat).length;
                const active = deviceFilter === plat;
                return (
                  <button
                    key={plat}
                    type="button"
                    onClick={() => setDeviceFilter(plat)}
                    className={`px-2.5 py-1 rounded-md border font-medium transition-colors ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {plat === 'All'
                      ? `All Devices (${count})`
                      : plat === 'Other'
                        ? `Other Devices (${count})`
                        : `${plat} (${count})`}
                  </button>
                );
              })}
            </div>
          </div>

          {(recordView === 'separated' || recordView === 'success') && (
            <div className="border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-slate-900 rounded-xl overflow-hidden">
              <div className="px-5 py-3 border-b border-emerald-100 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/20 flex items-center justify-between">
                <h4 className="text-sm font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" />
                  Successful Logins ({successIpRecords.length})
                </h4>
              </div>
              {successIpRecords.length === 0 ? (
                <p className="p-5 text-xs text-slate-500">No successful IP login records.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">User ID / Type</th>
                        <th className="py-2.5 px-4 font-medium">IP Address</th>
                        <th className="py-2.5 px-4 font-medium">IST Date & Time</th>
                        <th className="py-2.5 px-4 font-medium">Device / OS / Browser</th>
                        <th className="py-2.5 px-4 font-medium">Location</th>
                        <th className="py-2.5 px-4 font-medium">Session</th>
                        {isAdmin && <th className="py-2.5 px-4 font-medium text-right">Action</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {successIpRecords.slice(0, 50).map((r) => (
                        <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-4">
                            <div className="font-mono font-semibold">{r.userId}</div>
                            <div className="text-slate-500 capitalize">
                              {r.accountType} · {r.emailAttempted}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums">{r.ipAddress}</td>
                          <td className="py-2.5 px-4 font-mono tabular-nums">
                            {r.loginDate} {r.loginTime}
                          </td>
                          <td className="py-2.5 px-4">
                            {r.deviceType} / {r.os} / {r.browser}
                          </td>
                          <td className="py-2.5 px-4 text-slate-500">{r.location}</td>
                          <td className="py-2.5 px-4">
                            <div className="font-semibold flex items-center gap-1 text-emerald-600">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Success
                            </div>
                            <div className="text-slate-500">Session: {r.sessionStatus}</div>
                          </td>
                          {isAdmin && (
                            <td className="py-2.5 px-4 text-right">
                              {r.ipAddress !== currentIp && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleBlockIp(
                                      r.ipAddress,
                                      'Blocked from IP Login Record',
                                      r.userId,
                                      r.deviceType
                                    )
                                  }
                                  className="px-2.5 py-1 rounded border border-red-300 text-red-600 hover:bg-red-50"
                                >
                                  Block IP
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {(recordView === 'separated' || recordView === 'failed') && (
            <div className="border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 rounded-xl overflow-hidden">
              <div className="px-5 py-3 border-b border-red-100 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/20 flex items-center justify-between">
                <h4 className="text-sm font-semibold text-red-700 dark:text-red-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" />
                  Failed & Blocked Attempts ({failedIpRecords.length})
                </h4>
              </div>
              {failedIpRecords.length === 0 ? (
                <p className="p-5 text-xs text-slate-500">No failed or blocked IP login attempts.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">User ID / Type</th>
                        <th className="py-2.5 px-4 font-medium">IP Address</th>
                        <th className="py-2.5 px-4 font-medium">IST Date & Time</th>
                        <th className="py-2.5 px-4 font-medium">Device / OS / Browser</th>
                        <th className="py-2.5 px-4 font-medium">Location</th>
                        <th className="py-2.5 px-4 font-medium">Failure Reason</th>
                        {isAdmin && <th className="py-2.5 px-4 font-medium text-right">Action</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {failedIpRecords.slice(0, 50).map((r) => (
                        <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-4">
                            <div className="font-mono font-semibold">{r.userId}</div>
                            <div className="text-slate-500 capitalize">
                              {r.accountType} · {r.emailAttempted}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums">{r.ipAddress}</td>
                          <td className="py-2.5 px-4 font-mono tabular-nums">
                            {r.loginDate} {r.loginTime}
                          </td>
                          <td className="py-2.5 px-4">
                            {r.deviceType} / {r.os} / {r.browser}
                          </td>
                          <td className="py-2.5 px-4 text-slate-500">{r.location}</td>
                          <td className="py-2.5 px-4">
                            <div className="font-semibold flex items-center gap-1 text-red-600">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Failed ({r.failureReason || 'Invalid'})
                            </div>
                            <div className="text-slate-500">Status: {r.sessionStatus}</div>
                          </td>
                          {isAdmin && (
                            <td className="py-2.5 px-4 text-right">
                              {r.ipAddress !== currentIp && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleBlockIp(
                                      r.ipAddress,
                                      'Blocked from Failed IP Login Record',
                                      r.userId,
                                      r.deviceType
                                    )
                                  }
                                  className="px-2.5 py-1 rounded border border-red-300 text-red-600 hover:bg-red-50"
                                >
                                  Block IP
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Recovery Attempts & Security Audit Log (Admin Center) */}
      {isAdmin && mode === 'center' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3">
            <h3 className="text-base font-semibold">
              Email + Mobile Recovery Attempts ({recoveryAttempts.length})
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto text-xs">
              {recoveryAttempts.length === 0 ? (
                <p className="text-slate-500">No recovery attempts recorded.</p>
              ) : (
                recoveryAttempts.map((rec) => (
                  <div key={rec.id} className="py-2.5 space-y-0.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono">{rec.ipAddress}</span>
                      <span className={rec.matched ? 'text-emerald-600 font-semibold' : 'text-red-600 font-semibold'}>
                        {rec.matched ? `Matched (${rec.userId})` : 'NOT FOUND / Mismatch'}
                      </span>
                    </div>
                    <div className="text-slate-500">
                      {rec.email} · {rec.mobile} · {rec.deviceInfo}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3">
            <h3 className="text-base font-semibold">Security & Status Audit Log</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto text-xs">
              {auditLogs.slice(0, 30).map((log) => (
                <div key={log.id} className="py-2 space-y-0.5">
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-semibold">{log.action}</span>
                    <span className="text-slate-400">{log.actorId}</span>
                  </div>
                  <div className="text-slate-600 dark:text-slate-400">{log.details}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
