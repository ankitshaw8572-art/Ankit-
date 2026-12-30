import React from 'react';
import { Phone, PhoneIncoming, PhoneMissed, Video } from 'lucide-react';
import type { CallRecord, PublicUser } from '../../shared/types.ts';

interface CallingSystemViewProps {
  mode: 'voice' | 'video' | 'history';
  currentUser: PublicUser;
  directory: Array<{ id: string; name: string; role: string; status: string }>;
  onlineUserIds: string[];
  calls: CallRecord[];
  onStartCall: (targetUserId: string, callType: 'voice' | 'video') => void;
}

export const CallingSystemView: React.FC<CallingSystemViewProps> = ({
  mode,
  currentUser,
  directory,
  onlineUserIds,
  calls,
  onStartCall,
}) => {
  const peers = directory.filter((u) => u.id !== currentUser.id);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight">
          {mode === 'voice'
            ? 'Voice Caller'
            : mode === 'video'
              ? 'Video Caller'
              : 'Call History'}
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          {mode === 'history'
            ? currentUser.role === 'admin'
              ? 'All platform voice & video call records.'
              : 'Your private voice & video call logs only.'
            : 'Real-time WebRTC calling between Admin and Agents. Requires Microphone / Camera permissions.'}
        </p>
      </div>

      {mode !== 'history' && (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
          {peers.length === 0 ? (
            <p className="p-6 text-xs text-slate-500">
              No other active Admin or Agent accounts available to call yet.
            </p>
          ) : (
            peers.map((peer) => {
              const isOnline = onlineUserIds.includes(peer.id);
              return (
                <div
                  key={peer.id}
                  className="p-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <div className="text-sm font-semibold">{peer.name}</div>
                    <div className="text-xs text-slate-500 font-mono">
                      {peer.id} · {peer.role.toUpperCase()} · {isOnline ? 'Online' : 'Offline'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onStartCall(peer.id, mode)}
                      className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg flex items-center gap-1.5"
                    >
                      {mode === 'video' ? (
                        <>
                          <Video className="w-3.5 h-3.5" /> Start Video Call
                        </>
                      ) : (
                        <>
                          <Phone className="w-3.5 h-3.5" /> Start Voice Call
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl overflow-x-auto">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
          Recent Call Logs ({calls.length})
        </div>
        {calls.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">No calls recorded yet.</p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-4">Caller</th>
                <th className="py-2.5 px-4">Receiver</th>
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4">Date & Time (IST)</th>
                <th className="py-2.5 px-4">Duration</th>
                <th className="py-2.5 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {calls.map((c) => (
                <tr key={c.id}>
                  <td className="py-2.5 px-4">
                    <span className="font-medium">{c.callerName}</span>{' '}
                    <span className="font-mono text-slate-500">({c.callerId})</span>
                  </td>
                  <td className="py-2.5 px-4">
                    <span className="font-medium">{c.receiverName}</span>{' '}
                    <span className="font-mono text-slate-500">({c.receiverId})</span>
                  </td>
                  <td className="py-2.5 px-4 capitalize">{c.callType}</td>
                  <td className="py-2.5 px-4 font-mono tabular-nums">
                    {c.date} {c.time}
                  </td>
                  <td className="py-2.5 px-4 font-mono tabular-nums">{c.durationSeconds}s</td>
                  <td className="py-2.5 px-4">
                    <span
                      className={`inline-flex items-center gap-1 font-semibold capitalize ${
                        c.status === 'missed' || c.status === 'rejected'
                          ? 'text-red-600'
                          : 'text-emerald-600'
                      }`}
                    >
                      {c.status === 'missed' ? (
                        <PhoneMissed className="w-3 h-3" />
                      ) : (
                        <PhoneIncoming className="w-3 h-3" />
                      )}
                      {c.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
