import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Headphones,
  Loader2,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneOff,
  RefreshCw,
  Send,
  Speech,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { CallRecord } from '../../shared/types.ts';
import {
  playSound,
  startIncomingRingtone,
  startOutgoingDialtone,
  stopIncomingRingtone,
  stopOutgoingDialtone,
} from '../lib/soundEffects.ts';

interface CallChatMessage {
  id: string;
  fromUserId: string;
  fromName: string;
  text: string;
  voice?: string;
  sentAt: string;
  isSelf: boolean;
  audioState?: 'pending' | 'ready' | 'fallback';
  audioWavBase64?: string | null;
  mimeType?: string;
}

export interface CallSignalMessage {
  type: string;
  callId?: string;
  id?: string;
  fromUserId?: string;
  fromName?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  text?: string;
  sentAt?: string;
  noMic?: boolean;
  voice?: string;
  audioWavBase64?: string | null;
  mimeType?: string;
  fallbackToBrowser?: boolean;
}

interface WebRtcCallOverlayProps {
  ws: WebSocket | null;
  currentUserId: string;
  activeCall: {
    call: CallRecord;
    direction: 'incoming' | 'outgoing';
    state: 'ringing' | 'connected';
  } | null;
  onAcceptIncoming: (call: CallRecord) => void;
  onRejectIncoming: (call: CallRecord) => void;
  onEndCall: (call: CallRecord) => void;
  incomingSignalRef: React.MutableRefObject<((msg: CallSignalMessage) => void) | null>;
}

const AI_VOICE_OPTIONS = [
  { id: 'Kore', label: 'Kore (Clear)' },
  { id: 'Puck', label: 'Puck (Bright)' },
  { id: 'Charon', label: 'Charon (Deep)' },
  { id: 'Fenrir', label: 'Fenrir (Strong)' },
  { id: 'Zephyr', label: 'Zephyr (Soft)' },
] as const;

const QUICK_REPLIES = [
  'Mera mic kaam nahi kar raha',
  'Sun raha hoon',
  'Haan',
  'Nahi',
  '1 min ruko',
];

export const WebRtcCallOverlay: React.FC<WebRtcCallOverlayProps> = ({
  ws,
  currentUserId,
  activeCall,
  onAcceptIncoming,
  onRejectIncoming,
  onEndCall,
  incomingSignalRef,
}) => {
  const [muted, setMuted] = useState(false);
  const [micAvailable, setMicAvailable] = useState(true);
  const [peerTypingVoiceMode, setPeerTypingVoiceMode] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(true);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [fullscreen, setFullscreen] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [mediaError, setMediaError] = useState('');
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [selectedVoice, setSelectedVoice] = useState<string>('Kore');
  const [chatMessages, setChatMessages] = useState<CallChatMessage[]>([]);
  const [unreadChat, setUnreadChat] = useState(0);
  const [speakIncomingText, setSpeakIncomingText] = useState(true);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const aiAudioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const fallbackTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const spokenIdsRef = useRef<Set<string>>(new Set());
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const peerUserId = activeCall
    ? activeCall.call.callerId === currentUserId
      ? activeCall.call.receiverId
      : activeCall.call.callerId
    : '';

  const peerName = activeCall
    ? activeCall.call.callerId === currentUserId
      ? activeCall.call.receiverName
      : activeCall.call.callerName
    : '';

  const clearAiAudioTimers = () => {
    for (const timer of fallbackTimersRef.current.values()) {
      clearTimeout(timer);
    }
    fallbackTimersRef.current.clear();
    if (aiAudioPlayerRef.current) {
      aiAudioPlayerRef.current.pause();
      aiAudioPlayerRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  };

  const cleanupMedia = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
  };

  const notifyMicPanelStatus = (active: boolean) => {
    if (!ws || ws.readyState !== WebSocket.OPEN || !activeCall) return;
    ws.send(
      JSON.stringify({
        type: 'call:mic-status',
        callId: activeCall.call.id,
        noMic: active,
      })
    );
  };

  const speakBrowserFallback = (msgId: string, text: string) => {
    if (spokenIdsRef.current.has(msgId)) return;
    if (!speakIncomingText || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    spokenIdsRef.current.add(msgId);
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1;
      utter.lang = 'hi-IN';
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore speech synthesis issues
    }
  };

  const playAiVoiceWav = (msgId: string, base64Data: string, mimeType = 'audio/wav') => {
    if (spokenIdsRef.current.has(msgId)) return;
    if (!speakIncomingText) return;
    spokenIdsRef.current.add(msgId);
    try {
      if (aiAudioPlayerRef.current) {
        aiAudioPlayerRef.current.pause();
      }
      const audio = new Audio(`data:${mimeType};base64,${base64Data}`);
      audio.volume = speakerOn ? 1 : 0;
      aiAudioPlayerRef.current = audio;
      void audio.play().catch(() => {
        // Autoplay may require interaction; replay button stays available on message bubble
      });
    } catch {
      // ignore
    }
  };

  const replayMessageAudio = (m: CallChatMessage) => {
    if (m.audioWavBase64) {
      try {
        if (aiAudioPlayerRef.current) aiAudioPlayerRef.current.pause();
        const audio = new Audio(`data:${m.mimeType || 'audio/wav'};base64,${m.audioWavBase64}`);
        audio.volume = 1;
        aiAudioPlayerRef.current = audio;
        void audio.play().catch(() => {});
      } catch {
        // ignore
      }
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(m.text);
        utter.rate = 1;
        utter.lang = 'hi-IN';
        window.speechSynthesis.speak(utter);
      } catch {
        // ignore
      }
    }
  };

  const setupPeerConnection = async (isVideo: boolean, shouldCreateOffer: boolean) => {
    setMediaError('');
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    pcRef.current = pc;

    pc.ontrack = (ev) => {
      const remoteStream = ev.streams[0];
      if (!remoteStream) return;
      if (remoteVideoRef.current && isVideo) {
        remoteVideoRef.current.srcObject = remoteStream;
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
      }
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate && ws && activeCall) {
        ws.send(
          JSON.stringify({
            type: 'call:ice-candidate',
            callId: activeCall.call.id,
            targetUserId: peerUserId,
            candidate: ev.candidate,
          })
        );
      }
    };

    let gotAudio = false;
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: isVideo ? { facingMode } : false,
      });
      gotAudio = stream.getAudioTracks().length > 0;
    } catch {
      if (isVideo) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode },
          });
        } catch {
          stream = null;
        }
      }
    }

    if (stream) {
      localStreamRef.current = stream;
      if (localVideoRef.current && isVideo && stream.getVideoTracks().length > 0) {
        localVideoRef.current.srcObject = stream;
      }
      stream.getTracks().forEach((track) => pc.addTrack(track, stream!));
    }

    if (!gotAudio) {
      // Keep incoming audio alive even when microphone is missing or unavailable
      pc.addTransceiver('audio', { direction: 'recvonly' });
      setMicAvailable(false);
      setMuted(true);
      setChatOpen(true);
      setMediaError(
        'Microphone not detected — you can still hear the call and type messages below (played in AI voice on the other side).'
      );
      notifyMicPanelStatus(true);
    } else {
      setMicAvailable(true);
      setMuted(false);
    }

    if (isVideo && (!stream || stream.getVideoTracks().length === 0)) {
      pc.addTransceiver('video', { direction: 'recvonly' });
    }

    if (shouldCreateOffer && ws && activeCall) {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        ws.send(
          JSON.stringify({
            type: 'call:offer',
            callId: activeCall.call.id,
            targetUserId: peerUserId,
            sdp: offer,
          })
        );
      } catch {
        setMediaError('Could not start call media stream. You can still type replies in AI voice.');
      }
    }
  };

  useEffect(() => {
    incomingSignalRef.current = async (msg) => {
      if (msg.type === 'call:chat' && msg.text) {
        const msgId = msg.id || `CMSG-${Date.now()}`;
        const entry: CallChatMessage = {
          id: msgId,
          fromUserId: msg.fromUserId || peerUserId,
          fromName: msg.fromName || peerName,
          text: msg.text,
          voice: msg.voice || 'Kore',
          sentAt: msg.sentAt || new Date().toISOString(),
          isSelf: false,
          audioState: 'pending',
        };
        setChatMessages((prev) => [...prev, entry]);
        playSound('notification');
        setChatOpen(true);
        if (!chatOpen) setUnreadChat((n) => n + 1);

        // If AI voice audio takes >7s or fails, fall back automatically to browser speechSynthesis
        const fallbackTimer = setTimeout(() => {
          fallbackTimersRef.current.delete(msgId);
          setChatMessages((prev) =>
            prev.map((m) => (m.id === msgId && m.audioState === 'pending' ? { ...m, audioState: 'fallback' } : m))
          );
          speakBrowserFallback(msgId, entry.text);
        }, 7000);
        fallbackTimersRef.current.set(msgId, fallbackTimer);
        return;
      }

      if (msg.type === 'call:chat-audio' && msg.id) {
        const timer = fallbackTimersRef.current.get(msg.id);
        if (timer) {
          clearTimeout(timer);
          fallbackTimersRef.current.delete(msg.id);
        }

        if (msg.audioWavBase64) {
          const mime = msg.mimeType || 'audio/wav';
          setChatMessages((prev) =>
            prev.map((m) =>
              m.id === msg.id
                ? {
                    ...m,
                    audioState: 'ready',
                    audioWavBase64: msg.audioWavBase64,
                    mimeType: mime,
                    voice: msg.voice || m.voice,
                  }
                : m
            )
          );
          playAiVoiceWav(msg.id, msg.audioWavBase64, mime);
        } else {
          setChatMessages((prev) => {
            const target = prev.find((m) => m.id === msg.id);
            if (target) {
              speakBrowserFallback(msg.id!, target.text);
            }
            return prev.map((m) => (m.id === msg.id ? { ...m, audioState: 'fallback' } : m));
          });
        }
        return;
      }

      if (msg.type === 'call:mic-status') {
        setPeerTypingVoiceMode(Boolean(msg.noMic));
        return;
      }

      if (!pcRef.current) return;
      if (msg.type === 'call:offer' && msg.sdp && ws && activeCall) {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        const answer = await pcRef.current.createAnswer();
        await pcRef.current.setLocalDescription(answer);
        ws.send(
          JSON.stringify({
            type: 'call:answer',
            callId: activeCall.call.id,
            targetUserId: peerUserId,
            sdp: answer,
          })
        );
      } else if (msg.type === 'call:answer' && msg.sdp) {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(msg.sdp));
      } else if (msg.type === 'call:ice-candidate' && msg.candidate) {
        await pcRef.current.addIceCandidate(new RTCIceCandidate(msg.candidate));
      }
    };
  }, [activeCall, peerUserId, peerName, ws, chatOpen, speakIncomingText, speakerOn]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages.length, chatOpen]);

  useEffect(() => {
    if (aiAudioPlayerRef.current) {
      aiAudioPlayerRef.current.volume = speakerOn ? 1 : 0;
    }
  }, [speakerOn]);

  useEffect(() => {
    if (!activeCall) {
      stopIncomingRingtone();
      stopOutgoingDialtone();
      clearAiAudioTimers();
      spokenIdsRef.current.clear();
      cleanupMedia();
      setDurationSec(0);
      setMediaError('');
      setMicAvailable(true);
      setPeerTypingVoiceMode(false);
      setMuted(false);
      setChatOpen(false);
      setChatMessages([]);
      setUnreadChat(0);
      setChatInput('');
      return;
    }

    if (activeCall.state === 'ringing') {
      if (activeCall.direction === 'incoming') {
        stopOutgoingDialtone();
        startIncomingRingtone();
      } else {
        stopIncomingRingtone();
        startOutgoingDialtone();
      }
      return () => {
        stopIncomingRingtone();
        stopOutgoingDialtone();
      };
    }

    if (activeCall.state === 'connected') {
      stopIncomingRingtone();
      stopOutgoingDialtone();
      playSound('callConnect');
      const isVideo = activeCall.call.callType === 'video';
      const isCaller = activeCall.direction === 'outgoing';
      void setupPeerConnection(isVideo, isCaller);
      const timer = setInterval(() => setDurationSec((d) => d + 1), 1000);
      return () => {
        clearInterval(timer);
        clearAiAudioTimers();
        cleanupMedia();
        playSound('callEnd');
      };
    }
  }, [activeCall?.call.id, activeCall?.state]);

  if (!activeCall) return null;

  const isVideo = activeCall.call.callType === 'video';
  const mm = String(Math.floor(durationSec / 60)).padStart(2, '0');
  const ss = String(durationSec % 60).padStart(2, '0');

  const toggleMute = () => {
    if (!micAvailable) {
      setChatOpen(true);
      setUnreadChat(0);
      return;
    }
    const next = !muted;
    setMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
  };

  // Opens the Type-to-AI-Voice panel WITHOUT turning off or muting the microphone!
  const toggleAiVoicePanel = () => {
    const next = !chatOpen;
    setChatOpen(next);
    if (next) {
      setUnreadChat(0);
      notifyMicPanelStatus(true);
    }
  };

  const retryMicrophone = async () => {
    setMediaError('');
    try {
      const micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const newTrack = micStream.getAudioTracks()[0];
      if (!newTrack) throw new Error('No microphone track available');

      const pc = pcRef.current;
      if (pc) {
        const audioSender = pc.getSenders().find((s) => s.track?.kind === 'audio');
        if (audioSender) {
          await audioSender.replaceTrack(newTrack);
        } else {
          const audioTransceiver = pc
            .getTransceivers()
            .find((tr) => tr.receiver.track?.kind === 'audio');
          if (audioTransceiver) {
            audioTransceiver.direction = 'sendrecv';
            await audioTransceiver.sender.replaceTrack(newTrack);
          } else {
            pc.addTrack(newTrack, micStream);
          }
          if (ws && activeCall) {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            ws.send(
              JSON.stringify({
                type: 'call:offer',
                callId: activeCall.call.id,
                targetUserId: peerUserId,
                sdp: offer,
              })
            );
          }
        }
      }

      if (localStreamRef.current) {
        localStreamRef.current.getAudioTracks().forEach((t) => t.stop());
        localStreamRef.current.addTrack(newTrack);
      } else {
        localStreamRef.current = micStream;
      }

      setMicAvailable(true);
      setMuted(false);
      playSound('success');
    } catch {
      setMicAvailable(false);
      setMuted(true);
      setChatOpen(true);
      setMediaError(
        'Microphone still unavailable. Type your message below and it will play in AI voice on the other side.'
      );
    }
  };

  const sendCallMessage = (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || !ws || ws.readyState !== WebSocket.OPEN || !activeCall) return;
    // IMPORTANT: Keep microphone ON — real voice keeps working alongside AI voice text replies
    ws.send(
      JSON.stringify({
        type: 'call:chat',
        callId: activeCall.call.id,
        text: clean,
        voiceName: selectedVoice,
      })
    );
    notifyMicPanelStatus(true);
    setChatMessages((prev) => [
      ...prev,
      {
        id: `SELF-${Date.now()}`,
        fromUserId: currentUserId,
        fromName: 'You',
        text: clean,
        voice: selectedVoice,
        sentAt: new Date().toISOString(),
        isSelf: true,
        audioState: 'ready',
      },
    ]);
    setChatInput('');
  };

  const toggleSpeaker = () => {
    const next = !speakerOn;
    setSpeakerOn(next);
    if (remoteAudioRef.current) remoteAudioRef.current.muted = !next;
    if (remoteVideoRef.current) remoteVideoRef.current.muted = !next;
  };

  const toggleCamera = () => {
    const next = !cameraOn;
    setCameraOn(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
  };

  const switchCamera = async () => {
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextFacing);
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing },
      });
      const newVideoTrack = newStream.getVideoTracks()[0];
      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && newVideoTrack) {
        await sender.replaceTrack(newVideoTrack);
      }
      localStreamRef.current?.getVideoTracks().forEach((t) => t.stop());
      if (localVideoRef.current) localVideoRef.current.srcObject = newStream;
    } catch {
      setMediaError('Unable to switch camera on this device.');
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement && containerRef.current) {
      containerRef.current.requestFullscreen().catch(() => {});
      setFullscreen(true);
    } else if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
      setFullscreen(false);
    }
  };

  return (
    <motion.div
      ref={containerRef}
      initial={{ opacity: 0, y: 24, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 360, damping: 28 }}
      className="fixed bottom-6 right-6 z-50 w-96 max-w-[calc(100vw-2rem)] bg-slate-900 text-white border border-slate-700 rounded-xl shadow-2xl overflow-hidden"
    >
      <audio ref={remoteAudioRef} autoPlay />
      <div className="p-4 border-b border-slate-800 flex items-center justify-between">
        <div>
          <div className="text-xs text-slate-400 uppercase font-mono">
            {isVideo ? 'Video Call' : 'Voice Call'} · {activeCall.state.toUpperCase()}
          </div>
          <div className="text-sm font-bold mt-0.5">
            {peerName} <span className="font-mono text-xs text-slate-400">({peerUserId})</span>
          </div>
        </div>
        <div className="font-mono tabular-nums text-sm font-semibold">
          {activeCall.state === 'connected' ? `${mm}:${ss}` : 'Ringing...'}
        </div>
      </div>

      {peerTypingVoiceMode && activeCall.state === 'connected' && (
        <div className="px-4 py-1.5 bg-blue-950/90 border-b border-blue-800/60 text-blue-200 text-[11px] flex items-center gap-2">
          <Speech className="w-3.5 h-3.5 shrink-0" />
          <span>{peerName} may send AI voice replies while keeping their mic ON.</span>
        </div>
      )}

      {isVideo && activeCall.state === 'connected' && (
        <div className="relative bg-black h-56">
          <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-cover" />
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className="w-24 h-20 object-cover rounded-lg border border-slate-600 absolute bottom-2 right-2 bg-slate-800"
          />
        </div>
      )}

      {mediaError && (
        <div className="px-4 py-2.5 bg-amber-950/90 text-amber-100 text-[11px] flex items-start justify-between gap-2 border-b border-amber-900">
          <span className="leading-relaxed">{mediaError}</span>
          {!micAvailable && activeCall.state === 'connected' && (
            <button
              type="button"
              onClick={() => void retryMicrophone()}
              className="shrink-0 px-2 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-[10px] cursor-pointer"
            >
              Retry Mic
            </button>
          )}
        </div>
      )}

      {/* In-call Live Type-to-AI-Voice Panel (Microphone stays ON!) */}
      {chatOpen && activeCall.state === 'connected' && (
        <div className="bg-slate-950 border-b border-slate-800 p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
              <Speech className="w-3.5 h-3.5 text-amber-400" />
              Type → AI Voice
            </span>
            <div className="flex items-center gap-1.5">
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                  micAvailable && !muted
                    ? 'bg-emerald-900/70 text-emerald-200 border border-emerald-700'
                    : 'bg-amber-900/70 text-amber-200 border border-amber-700'
                }`}
              >
                {micAvailable && !muted ? 'Mic ON' : !micAvailable ? 'No Mic' : 'Mic Muted'}
              </span>
              <button
                type="button"
                onClick={() => setSpeakIncomingText((v) => !v)}
                title="Play incoming typed replies in AI voice"
                className={`px-2 py-0.5 rounded text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  speakIncomingText
                    ? 'bg-blue-900/70 text-blue-200 border border-blue-700'
                    : 'bg-slate-800 text-slate-400 border border-slate-700'
                }`}
              >
                {speakIncomingText ? 'AI Audio ON' : 'AI Audio OFF'}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
            <span>Voice sent to peer:</span>
            <select
              value={selectedVoice}
              onChange={(e) => setSelectedVoice(e.target.value)}
              className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-200 text-[10px] focus:outline-none focus:border-blue-500"
            >
              {AI_VOICE_OPTIONS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          <div className="max-h-28 overflow-y-auto space-y-1.5 pr-1">
            {chatMessages.length === 0 ? (
              <div className="text-[11px] text-slate-500 text-center py-2">
                Type below — sent in AI voice while your microphone stays ON.
              </div>
            ) : (
              chatMessages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.isSelf ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] px-2.5 py-1.5 rounded-lg text-[11px] space-y-0.5 ${
                      m.isSelf
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-800 text-slate-100 border border-slate-700'
                    }`}
                  >
                    {!m.isSelf && (
                      <div className="flex items-center justify-between gap-2 text-[9px] text-slate-400 font-semibold">
                        <span>{m.fromName}</span>
                        {m.audioState === 'pending' ? (
                          <span className="inline-flex items-center gap-1 text-amber-300">
                            <Loader2 className="w-2.5 h-2.5 animate-spin" />
                            AI voice...
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => replayMessageAudio(m)}
                            className="inline-flex items-center gap-0.5 text-blue-300 hover:text-blue-200 cursor-pointer"
                          >
                            <Volume2 className="w-2.5 h-2.5" />
                            Play
                          </button>
                        )}
                      </div>
                    )}
                    <div>{m.text}</div>
                    {m.isSelf && (
                      <div className="text-[9px] text-blue-200/80 text-right">
                        Sent as AI voice ({m.voice || selectedVoice})
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          <div className="flex flex-wrap gap-1">
            {QUICK_REPLIES.map((qr) => (
              <button
                key={qr}
                type="button"
                onClick={() => sendCallMessage(qr)}
                className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] text-slate-200 cursor-pointer"
              >
                {qr}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendCallMessage(chatInput);
            }}
            className="flex items-center gap-1.5"
          >
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              maxLength={400}
              placeholder="Type message (plays in AI voice)..."
              className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-[11px] text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={!chatInput.trim()}
              aria-label="Send as AI voice"
              className="p-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 disabled:opacity-40 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}

      <div className="p-4 flex flex-wrap items-center justify-center gap-2">
        {activeCall.direction === 'incoming' && activeCall.state === 'ringing' ? (
          <>
            <button
              type="button"
              onClick={() => onAcceptIncoming(activeCall.call)}
              className="flex-1 py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Phone className="w-4 h-4" />
              Accept
            </button>
            <button
              type="button"
              onClick={() => onRejectIncoming(activeCall.call)}
              className="flex-1 py-2 px-3 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" />
              Reject
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'Unmute' : 'Mute'}
              title={!micAvailable ? 'No Microphone Detected' : muted ? 'Unmute Mic' : 'Mute Mic'}
              className="p-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 cursor-pointer"
            >
              {muted || !micAvailable ? (
                <MicOff className="w-4 h-4 text-red-400" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={toggleSpeaker}
              aria-label="Speaker toggle"
              title={speakerOn ? 'Mute Speaker' : 'Turn Speaker On'}
              className="p-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 cursor-pointer"
            >
              {speakerOn ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4 text-red-400" />
              )}
            </button>
            {activeCall.state === 'connected' && (
              <button
                type="button"
                onClick={toggleAiVoicePanel}
                title="Mic broken? Type & send in AI voice (keeps your microphone ON)"
                className={`relative px-2.5 py-2 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  chatOpen
                    ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                    : 'bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40'
                }`}
              >
                {chatOpen ? (
                  <MessageSquare className="w-3.5 h-3.5" />
                ) : (
                  <Headphones className="w-3.5 h-3.5" />
                )}
                <span>AI Voice</span>
                {unreadChat > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadChat}
                  </span>
                )}
              </button>
            )}
            {isVideo && (
              <>
                <button
                  type="button"
                  onClick={toggleCamera}
                  aria-label="Camera toggle"
                  className="p-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 cursor-pointer"
                >
                  {cameraOn ? (
                    <Video className="w-4 h-4" />
                  ) : (
                    <VideoOff className="w-4 h-4 text-red-400" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={switchCamera}
                  aria-label="Switch front/back camera"
                  className="p-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  aria-label="Fullscreen"
                  className="p-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 cursor-pointer"
                >
                  {fullscreen ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => onEndCall(activeCall.call)}
              className="px-4 py-2.5 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" />
              End Call
            </button>
          </>
        )}
      </div>
    </motion.div>
  );
};
