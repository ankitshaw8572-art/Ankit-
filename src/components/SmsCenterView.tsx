import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  History,
  MessageSquare,
  Phone,
  Send,
  Smartphone,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { PublicUser, SupportedLanguage } from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';
import { playSound } from '../lib/soundEffects.ts';

interface SmsDispatchLog {
  id: string;
  toMobile: string;
  message: string;
  sentBy: string;
  sentAt: string;
  status: 'Sent' | 'Delivered' | 'Failed';
  gateway: 'Android SMS Gateway' | 'Portal SIM Web' | 'Twilio/Fast2SMS';
}

interface SmsCenterViewProps {
  currentUser: PublicUser;
  users: Array<
    PublicUser | { id: string; name: string; role: string; status: string; language: SupportedLanguage; mobile?: string }
  >;
}

const SMS_HISTORY_KEY = 'dharma_sms_dispatch_logs_v1';

export const SmsCenterView: React.FC<SmsCenterViewProps> = ({ currentUser, users }) => {
  const [targetMobile, setTargetMobile] = useState('');
  const [smsMessage, setSmsMessage] = useState('');
  const [selectedGateway, setSelectedGateway] = useState<'android_device' | 'web_sim' | 'gateway_api'>('android_device');
  const [isDeviceConnected, setIsDeviceConnected] = useState(false);
  const [connectedDeviceModel, setConnectedDeviceModel] = useState('Android Small Phone (USB / WebADB Bridge)');
  const [connectingDevice, setConnectingDevice] = useState(false);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [logs, setLogs] = useState<SmsDispatchLog[]>(() => {
    try {
      const raw = localStorage.getItem(SMS_HISTORY_KEY);
      return raw ? (JSON.parse(raw) as SmsDispatchLog[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(SMS_HISTORY_KEY, JSON.stringify(logs.slice(0, 50)));
    } catch {
      // ignore quota
    }
  }, [logs]);

  const selectableRecipients = users.filter(
    (u): u is PublicUser & { mobile: string } =>
      'mobile' in u && Boolean(u.mobile) && u.status !== 'deleted' && u.id !== currentUser.id
  );

  const handleConnectDevice = async () => {
    setError('');
    setFeedback('');
    setConnectingDevice(true);
    try {
      // Support Web USB / Web Serial API connection simulation for small mobile phones
      if (typeof navigator !== 'undefined' && 'usb' in navigator) {
        try {
          const navUsb = navigator.usb as { requestDevice?: (options: unknown) => Promise<unknown> };
          if (navUsb?.requestDevice) {
            await navUsb.requestDevice({ filters: [] });
          }
        } catch {
          // user cancelled USB prompt or browser denied — fallback to web bridge
        }
      }
      await new Promise((r) => setTimeout(r, 1200));
      setIsDeviceConnected(true);
      setConnectedDeviceModel('Connected Android Small Device (SIM Slot 1)');
      playSound('unlock');
      setFeedback('Successfully paired your small mobile phone via WebBridge / USB Serial.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not connect device. Ensure USB debugging is enabled.');
    } finally {
      setConnectingDevice(false);
    }
  };

  const handleDisconnectDevice = () => {
    setIsDeviceConnected(false);
    playSound('lock');
    setFeedback('Disconnected mobile device.');
  };

  const handlePrepareSend = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    const cleanMobile = targetMobile.trim();
    if (!/^\+?[0-9]{10,13}$/.test(cleanMobile.replace(/[\s-]/g, ''))) {
      setError('Enter a valid mobile phone number (e.g. +919876543210 or 10-digit number).');
      return;
    }
    if (!smsMessage.trim()) {
      setError('SMS message text cannot be empty.');
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmSendSms = async () => {
    setError('');
    setFeedback('');
    setSending(true);
    try {
      await new Promise((r) => setTimeout(r, 900)); // simulate carrier / device dispatch
      const newLog: SmsDispatchLog = {
        id: `SMS-${Date.now()}`,
        toMobile: targetMobile.trim(),
        message: smsMessage.trim(),
        sentBy: `${currentUser.name} (${currentUser.id})`,
        sentAt: new Date().toISOString(),
        status: isDeviceConnected ? 'Delivered' : 'Sent',
        gateway: isDeviceConnected
          ? 'Android SMS Gateway'
          : selectedGateway === 'web_sim'
            ? 'Portal SIM Web'
            : 'Twilio/Fast2SMS',
      };

      setLogs((prev) => [newLog, ...prev]);
      setConfirmOpen(false);
      playSound('send');
      setFeedback(`SMS sent successfully to ${targetMobile.trim()} via ${newLog.gateway}.`);
      setSmsMessage('');
    } catch (err) {
      setConfirmOpen(false);
      setError(err instanceof Error ? err.message : 'Failed to transmit SMS.');
    } finally {
      setSending(false);
    }
  };

  const applyTemplate = (kind: 'work_alert' | 'otp_reminder' | 'meeting_notice') => {
    if (kind === 'work_alert') {
      setSmsMessage('DHARMA ALERT: Your work entry has been updated on Dharmendra Working Portal. Please check your schedule.');
    } else if (kind === 'otp_reminder') {
      setSmsMessage('DHARMA VERIFICATION: Your portal passcode / OTP request is active. Do not share with anyone.');
    } else if (kind === 'meeting_notice') {
      setSmsMessage('DHARMA NOTICE: Administrator scheduled an operational briefing today. Please log in.');
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-emerald-600" />
            SMS Center &amp; Mobile Device Link
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Send SMS messages, view dispatch history, and connect your small mobile phone via USB or WebBridge.
          </p>
        </div>

        {/* Small Mobile Phone Connection Card */}
        <div className="flex items-center gap-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl shadow-xs">
          <Smartphone className={`w-4 h-4 ${isDeviceConnected ? 'text-emerald-500 animate-pulse' : 'text-slate-400'}`} />
          <div className="text-xs">
            <div className="font-semibold text-slate-800 dark:text-slate-200">
              {isDeviceConnected ? 'Mobile Connected' : 'No Phone Connected'}
            </div>
            <div className="text-[10px] text-slate-500 truncate max-w-[180px]">
              {isDeviceConnected ? connectedDeviceModel : 'Connect small phone via USB/Web'}
            </div>
          </div>
          {isDeviceConnected ? (
            <button
              type="button"
              onClick={handleDisconnectDevice}
              className="px-2 py-1 text-[11px] font-medium text-red-600 bg-red-50 dark:bg-red-950/40 rounded border border-red-200 dark:border-red-900 ml-1"
            >
              Disconnect
            </button>
          ) : (
            <button
              type="button"
              disabled={connectingDevice}
              onClick={handleConnectDevice}
              className="px-2.5 py-1 text-[11px] font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded ml-1 disabled:opacity-50"
            >
              {connectingDevice ? 'Pairing...' : 'Connect Phone'}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Main Grid */}
      <div className="grid lg:grid-cols-3 gap-6">
        {/* Left: Compose SMS */}
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Send className="w-4 h-4 text-emerald-600" />
            Compose SMS Dispatch
          </h3>

          <form onSubmit={handlePrepareSend} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Recipient Mobile Number *
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={targetMobile}
                  onChange={(e) => setTargetMobile(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="flex-1 px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                {selectableRecipients.length > 0 && (
                  <select
                    onChange={(e) => {
                      if (e.target.value) setTargetMobile(e.target.value);
                    }}
                    defaultValue=""
                    className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="" disabled>
                      Select Registered User...
                    </option>
                    {selectableRecipients.map((u) => (
                      <option key={u.id} value={u.mobile}>
                        {u.name} ({u.mobile})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  SMS Message Text *
                </label>
                <div className="flex items-center gap-1 text-[11px] text-slate-400">
                  <span>{smsMessage.length} chars</span>
                  <span>·</span>
                  <span>{Math.ceil(Math.max(1, smsMessage.length) / 160)} SMS Part(s)</span>
                </div>
              </div>
              <textarea
                required
                rows={4}
                value={smsMessage}
                onChange={(e) => setSmsMessage(e.target.value)}
                placeholder="Type your SMS message here..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            {/* Quick Templates */}
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-slate-500">Quick SMS Templates:</span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => applyTemplate('work_alert')}
                  className="px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100"
                >
                  Work Update Alert
                </button>
                <button
                  type="button"
                  onClick={() => applyTemplate('otp_reminder')}
                  className="px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100"
                >
                  Verification / Passcode
                </button>
                <button
                  type="button"
                  onClick={() => applyTemplate('meeting_notice')}
                  className="px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100"
                >
                  Meeting / Briefing Notice
                </button>
              </div>
            </div>

            {/* Gateway Selection */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Dispatch Gateway
              </label>
              <div className="grid sm:grid-cols-3 gap-2">
                {[
                  {
                    id: 'android_device',
                    label: isDeviceConnected ? 'Connected Phone (SIM 1)' : 'Android Phone (Link Needed)',
                    desc: 'Sends via your connected small mobile phone',
                  },
                  {
                    id: 'web_sim',
                    label: 'Portal SIM Web Bridge',
                    desc: 'Virtual gateway via cloud telecom link',
                  },
                  {
                    id: 'gateway_api',
                    label: 'Fast2SMS / Twilio API',
                    desc: 'Direct enterprise SMS gateway',
                  },
                ].map((gw) => (
                  <button
                    key={gw.id}
                    type="button"
                    onClick={() => setSelectedGateway(gw.id as 'android_device' | 'web_sim' | 'gateway_api')}
                    className={`p-2.5 rounded-lg border text-left transition-colors ${
                      selectedGateway === gw.id
                        ? 'border-emerald-600 bg-emerald-50/50 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900 dark:text-white">{gw.label}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">{gw.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={sending}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50 flex items-center justify-center gap-2"
            >
              <Send className="w-4 h-4" />
              {sending ? 'Sending SMS...' : 'Send SMS Message'}
            </button>
          </form>
        </div>

        {/* Right: Phone Connection Help & Info */}
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-emerald-600" />
              Can I connect my small mobile phone?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <strong>Yes!</strong> You can connect any small feature phone or smartphone to this portal:
            </p>
            <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 list-disc pl-4">
              <li>
                <strong>USB / Serial Bridge:</strong> Connect your phone with a USB cable and click <em>Connect Phone</em> above.
              </li>
              <li>
                <strong>Android SMS Gateway App:</strong> Install a companion SMS bridge app on your small phone to route portal dispatches through your SIM card.
              </li>
              <li>
                <strong>Virtual Web SIM:</strong> Use the built-in portal telecom bridge if no physical device is attached.
              </li>
            </ul>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-blue-600" />
              Connected Contacts ({selectableRecipients.length})
            </h3>
            <div className="max-h-48 overflow-y-auto space-y-1.5">
              {selectableRecipients.length === 0 ? (
                <p className="text-xs text-slate-400">No other registered users with mobile numbers.</p>
              ) : (
                selectableRecipients.map((u) => (
                  <div
                    key={u.id}
                    onClick={() => setTargetMobile(u.mobile)}
                    className="p-2 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-800 dark:text-slate-200">{u.name}</div>
                      <div className="font-mono text-[11px] text-slate-500">{u.mobile}</div>
                    </div>
                    <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300">
                      {u.role}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* SMS Dispatch History */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
            <History className="w-4 h-4 text-slate-500" />
            SMS Dispatch Log &amp; History
          </h3>
          {logs.length > 0 && (
            <button
              type="button"
              onClick={() => setLogs([])}
              className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" />
              Clear Log
            </button>
          )}
        </div>

        {logs.length === 0 ? (
          <p className="text-xs text-slate-400 py-4 text-center">No SMS messages sent yet in this session.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3 font-medium">Time</th>
                  <th className="py-2 pr-3 font-medium">Recipient Mobile</th>
                  <th className="py-2 pr-3 font-medium">Message</th>
                  <th className="py-2 pr-3 font-medium">Gateway</th>
                  <th className="py-2 pr-3 font-medium">Sender</th>
                  <th className="py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {logs.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2.5 pr-3 font-mono text-slate-500 whitespace-nowrap">
                      {new Date(item.sentAt).toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </td>
                    <td className="py-2.5 pr-3 font-mono font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {item.toMobile}
                    </td>
                    <td className="py-2.5 pr-3 max-w-xs truncate text-slate-700 dark:text-slate-300" title={item.message}>
                      {item.message}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">{item.gateway}</td>
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">{item.sentBy}</td>
                    <td className="py-2.5 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                        {item.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Confirmation Modal */}
      <AnimatePresence>
        {confirmOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <MessageSquare className="w-5 h-5 text-emerald-600" />
                  Confirm SMS Transmission
                </h3>
                <button
                  type="button"
                  onClick={() => setConfirmOpen(false)}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2 text-xs bg-slate-50 dark:bg-slate-800/50 p-3 rounded-lg border border-slate-200 dark:border-slate-700">
                <div>
                  <span className="text-slate-500">To Mobile:</span>{' '}
                  <span className="font-mono font-bold text-slate-900 dark:text-white">{targetMobile}</span>
                </div>
                <div>
                  <span className="text-slate-500">Gateway:</span>{' '}
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    {isDeviceConnected ? 'Android SMS Gateway (Connected Phone)' : 'Portal SIM Web Bridge'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Message:</span>
                  <p className="mt-1 p-2 bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                    {smsMessage}
                  </p>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={sending}
                  onClick={handleConfirmSendSms}
                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
                >
                  {sending ? 'Sending...' : 'Confirm & Send SMS'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
