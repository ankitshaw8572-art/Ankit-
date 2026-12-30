import crypto from 'crypto';
import type { Server as HttpServer } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import type { CallRecord, NotificationItem, SecurityAlert } from '../shared/types.ts';
import { db, verifySessionToken } from './db.ts';
import { synthesizeCallReplySpeech } from './gemini.ts';
import { getISTDateAndTime } from './ipSecurity.ts';
import { sendCallCancelPush, sendIncomingCallPush } from './pushService.ts';

interface ClientConn {
  ws: WebSocket;
  userId: string;
  role: 'admin' | 'agent';
}

const clients = new Map<string, Set<ClientConn>>();
const activeCalls = new Map<string, { callerId: string; receiverId: string; startedMs: number }>();

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function broadcastPresence() {
  const onlineUserIds = Array.from(clients.keys());
  const msg = { type: 'presence:update', onlineUserIds };
  for (const set of clients.values()) {
    for (const c of set) {
      sendJson(c.ws, msg);
    }
  }
}

export function sendToUser(userId: string, payload: unknown) {
  const set = clients.get(userId);
  if (!set) return;
  for (const c of set) {
    sendJson(c.ws, payload);
  }
}

export function broadcastToAdmins(payload: unknown) {
  for (const set of clients.values()) {
    for (const c of set) {
      if (c.role === 'admin') {
        sendJson(c.ws, payload);
      }
    }
  }
}

export function broadcastAll(payload: unknown) {
  for (const set of clients.values()) {
    for (const c of set) {
      sendJson(c.ws, payload);
    }
  }
}

export function pushSecurityAlertRealtime(alert: SecurityAlert) {
  broadcastToAdmins({ type: 'security:alert', alert });
}

export function pushNotificationRealtime(notification: NotificationItem) {
  if (notification.userId === 'ALL') {
    broadcastAll({ type: 'notification:new', notification });
  } else {
    sendToUser(notification.userId, { type: 'notification:new', notification });
  }
}

export function setupWebSocketServer(server: HttpServer) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const rawUrl = req.url || '/';
    const qIdx = rawUrl.indexOf('?');
    const pathname = qIdx !== -1 ? rawUrl.slice(0, qIdx) : rawUrl;
    if (pathname !== '/ws') {
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const token = url.searchParams.get('token') || '';
    const session = verifySessionToken(token);
    if (!session) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    const user = db.data.users.find((u) => u.id === session.userId);
    if (!user) {
      ws.close(4001, 'User not found');
      return;
    }

    const conn: ClientConn = { ws, userId: user.id, role: user.role };
    if (!clients.has(user.id)) clients.set(user.id, new Set());
    clients.get(user.id)!.add(conn);
    broadcastPresence();

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          targetUserId?: string;
          callId?: string;
          callType?: 'voice' | 'video';
          sdp?: unknown;
          candidate?: unknown;
          text?: string;
          noMic?: boolean;
          voiceName?: string;
        };

        if (msg.type === 'call:initiate' && msg.targetUserId) {
          const target = db.data.users.find((u) => u.id === msg.targetUserId);
          if (!target) return;
          const { loginDate, loginTime } = getISTDateAndTime();
          const callId = `CALL-${crypto.randomUUID().slice(0, 8)}`;
          const record: CallRecord = {
            id: callId,
            callerId: user.id,
            callerName: user.name,
            receiverId: target.id,
            receiverName: target.name,
            callType: msg.callType === 'video' ? 'video' : 'voice',
            date: loginDate,
            time: loginTime,
            durationSeconds: 0,
            status: 'ringing',
            startedAt: new Date().toISOString(),
          };
          db.data.callRecords.unshift(record);
          db.save();
          activeCalls.set(callId, {
            callerId: user.id,
            receiverId: target.id,
            startedMs: Date.now(),
          });

          sendJson(ws, { type: 'call:created', call: record });
          sendToUser(target.id, { type: 'call:incoming', call: record });
          // Always send high-urgency Web Push so installed/logged-in apps wake and ring even when closed
          void sendIncomingCallPush(target.id, record).catch(() => {});
        } else if (msg.type === 'call:accept' && msg.callId) {
          const rec = db.data.callRecords.find((c) => c.id === msg.callId);
          if (!rec || rec.receiverId !== user.id) return;
          rec.status = 'accepted';
          const tracked = activeCalls.get(msg.callId);
          if (tracked) tracked.startedMs = Date.now();
          db.save();
          sendToUser(rec.callerId, { type: 'call:accepted', callId: rec.id, call: rec });
          sendToUser(rec.receiverId, { type: 'call:accepted', callId: rec.id, call: rec });
          void sendCallCancelPush(rec.receiverId, rec.id, 'accepted', rec.callerName).catch(() => {});
        } else if (msg.type === 'call:reject' && msg.callId) {
          const rec = db.data.callRecords.find((c) => c.id === msg.callId);
          if (!rec || (rec.receiverId !== user.id && rec.callerId !== user.id)) return;
          rec.status = 'rejected';
          db.save();
          activeCalls.delete(msg.callId);
          sendToUser(rec.callerId, { type: 'call:rejected', callId: rec.id });
          sendToUser(rec.receiverId, { type: 'call:ended', callId: rec.id, status: 'rejected' });
          void sendCallCancelPush(rec.receiverId, rec.id, 'rejected', rec.callerName).catch(() => {});
        } else if (msg.type === 'call:missed' && msg.callId) {
          const rec = db.data.callRecords.find((c) => c.id === msg.callId);
          if (!rec || (rec.receiverId !== user.id && rec.callerId !== user.id)) return;
          rec.status = 'missed';
          db.save();
          activeCalls.delete(msg.callId);
          const notif = db.addNotification({
            userId: rec.receiverId,
            title: `Missed ${rec.callType === 'video' ? 'Video' : 'Voice'} Call`,
            message: `Missed call from ${rec.callerName} (${rec.callerId}) at ${rec.time} IST.`,
            type: 'call',
          });
          pushNotificationRealtime(notif);
          sendToUser(rec.receiverId, { type: 'call:ended', callId: rec.id, status: 'missed' });
          sendToUser(rec.callerId, { type: 'call:ended', callId: rec.id, status: 'missed' });
          void sendCallCancelPush(rec.receiverId, rec.id, 'missed', rec.callerName).catch(() => {});
        } else if (msg.type === 'call:end' && msg.callId) {
          const rec = db.data.callRecords.find((c) => c.id === msg.callId);
          if (!rec || (rec.receiverId !== user.id && rec.callerId !== user.id)) return;
          const tracked = activeCalls.get(msg.callId);
          if (rec.status === 'accepted' && tracked) {
            rec.durationSeconds = Math.max(1, Math.round((Date.now() - tracked.startedMs) / 1000));
            rec.status = 'completed';
          } else if (rec.status === 'ringing') {
            rec.status = 'missed';
            const notif = db.addNotification({
              userId: rec.receiverId,
              title: `Missed ${rec.callType === 'video' ? 'Video' : 'Voice'} Call`,
              message: `Missed call from ${rec.callerName} (${rec.callerId}).`,
              type: 'call',
            });
            pushNotificationRealtime(notif);
          }
          db.save();
          activeCalls.delete(msg.callId);
          sendToUser(rec.callerId, { type: 'call:ended', callId: rec.id, call: rec });
          sendToUser(rec.receiverId, { type: 'call:ended', callId: rec.id, call: rec });
          void sendCallCancelPush(rec.receiverId, rec.id, rec.status, rec.callerName).catch(() => {});
        } else if (msg.type === 'call:chat' && msg.callId && typeof msg.text === 'string') {
          const rec = db.data.callRecords.find((c) => c.id === msg.callId);
          if (!rec || (rec.callerId !== user.id && rec.receiverId !== user.id)) return;
          const cleanText = msg.text.trim().slice(0, 400);
          if (!cleanText) return;
          const peerId = rec.callerId === user.id ? rec.receiverId : rec.callerId;
          const messageId = `CMSG-${crypto.randomUUID().slice(0, 8)}`;
          const voiceName = typeof msg.voiceName === 'string' ? msg.voiceName.trim() : 'Kore';
          // Relay typed text immediately (0ms) while Gemini AI Voice synthesizes in background
          sendToUser(peerId, {
            type: 'call:chat',
            callId: rec.id,
            id: messageId,
            fromUserId: user.id,
            fromName: user.name,
            text: cleanText,
            voice: voiceName,
            sentAt: new Date().toISOString(),
          });
          // Generate Gemini AI Voice WAV and deliver to peer so they hear it spoken aloud
          synthesizeCallReplySpeech({ text: cleanText, voiceName })
            .then((audio) => {
              if (audio?.audioWavBase64) {
                sendToUser(peerId, {
                  type: 'call:chat-audio',
                  callId: rec.id,
                  id: messageId,
                  fromUserId: user.id,
                  audioWavBase64: audio.audioWavBase64,
                  mimeType: audio.mimeType,
                  voice: audio.voice,
                });
              } else {
                sendToUser(peerId, {
                  type: 'call:chat-audio',
                  callId: rec.id,
                  id: messageId,
                  fromUserId: user.id,
                  audioWavBase64: null,
                  fallbackToBrowser: true,
                });
              }
            })
            .catch(() => {
              sendToUser(peerId, {
                type: 'call:chat-audio',
                callId: rec.id,
                id: messageId,
                fromUserId: user.id,
                audioWavBase64: null,
                fallbackToBrowser: true,
              });
            });
        } else if (msg.type === 'call:mic-status' && msg.callId) {
          const rec = db.data.callRecords.find((c) => c.id === msg.callId);
          if (!rec || (rec.callerId !== user.id && rec.receiverId !== user.id)) return;
          const peerId = rec.callerId === user.id ? rec.receiverId : rec.callerId;
          sendToUser(peerId, {
            type: 'call:mic-status',
            callId: rec.id,
            fromUserId: user.id,
            fromName: user.name,
            noMic: Boolean(msg.noMic),
          });
        } else if (
          (msg.type === 'call:offer' || msg.type === 'call:answer' || msg.type === 'call:ice-candidate') &&
          msg.targetUserId
        ) {
          sendToUser(msg.targetUserId, {
            type: msg.type,
            callId: msg.callId,
            fromUserId: user.id,
            sdp: msg.sdp,
            candidate: msg.candidate,
          });
        }
      } catch {
        // Ignore malformed WS packets
      }
    });

    ws.on('close', () => {
      const set = clients.get(user.id);
      if (set) {
        set.delete(conn);
        if (set.size === 0) clients.delete(user.id);
      }
      broadcastPresence();
    });
  });

  return wss;
}
