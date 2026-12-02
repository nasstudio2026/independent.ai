import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff } from 'lucide-react';
import type { UserProfile } from '../types';

interface VoiceViewProps {
  token: string;
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onSwitchToLogin: () => void;
}

interface TranscriptEntry {
  id: string;
  speaker: 'You' | 'Nas Studio AI';
  text: string;
}

function floatToInt16Base64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64PcmToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 0x8000;
  }
  return float32;
}

export function VoiceView({
  token,
  user,
  onUserUpdated,
  onSwitchToLogin,
}: VoiceViewProps) {
  const [status, setStatus] = useState<'idle' | 'connecting' | 'live'>('idle');
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);
  const [micLevel, setMicLevel] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const mutedRef = useRef<boolean>(false);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    return () => {
      stopCall();
    };
  }, []);

  function clearPlaybackQueue() {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Ignore already stopped
      }
    }
    activeSourcesRef.current = [];
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  }

  function playOutputChunk(base64Audio: string) {
    const ctx = outputCtxRef.current;
    if (!ctx) return;

    const float32 = base64PcmToFloat32(base64Audio);
    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.getChannelData(0).set(float32);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.push(source);
    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
    };
  }

  function stopCall() {
    clearPlaybackQueue();
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (inputCtxRef.current) {
      void inputCtxRef.current.close();
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      void outputCtxRef.current.close();
      outputCtxRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setMicLevel(0);
    setStatus('idle');
  }

  async function startCall() {
    setError(null);
    if (user.limits.dailyVoiceCalls === 0) {
      setError(
        'Voice calls are disabled in Guest mode. Log in or sign up for a Free account to start voice calls.'
      );
      return;
    }

    setStatus('connecting');
    setTranscripts([]);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(
        `${protocol}//${window.location.host}/api/live?token=${encodeURIComponent(token)}`
      );
      wsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            ready?: boolean;
            user?: UserProfile;
            error?: string;
            audio?: string;
            interrupted?: boolean;
            inputTranscript?: string;
            outputTranscript?: string;
          };

          if (msg.error) {
            setError(msg.error);
            stopCall();
            return;
          }
          if (msg.ready) {
            setStatus('live');
            if (msg.user) onUserUpdated(msg.user);
          }
          if (msg.interrupted) {
            clearPlaybackQueue();
          }
          if (msg.audio) {
            playOutputChunk(msg.audio);
          }
          if (msg.inputTranscript) {
            setTranscripts((prev) => [
              ...prev,
              { id: `in_${Date.now()}_${Math.random()}`, speaker: 'You', text: msg.inputTranscript! },
            ]);
          }
          if (msg.outputTranscript) {
            setTranscripts((prev) => [
              ...prev,
              {
                id: `out_${Date.now()}_${Math.random()}`,
                speaker: 'Nas Studio AI',
                text: msg.outputTranscript!,
              },
            ]);
          }
        } catch {
          // Ignore malformed WS frame
        }
      };

      ws.onerror = () => {
        setError('Voice connection failed. Please try again.');
        stopCall();
      };

      ws.onclose = () => {
        stopCall();
      };

      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      // Connect through zero-gain node to prevent local mic echo
      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);

      processor.onaudioprocess = (e) => {
        if (mutedRef.current) {
          setMicLevel(0);
          return;
        }
        const channel = e.inputBuffer.getChannelData(0);
        let sum = 0;
        for (let i = 0; i < channel.length; i++) {
          sum += Math.abs(channel[i]);
        }
        setMicLevel(Math.min(1, (sum / channel.length) * 6));

        if (ws.readyState === WebSocket.OPEN) {
          const base64 = floatToInt16Base64(channel);
          ws.send(JSON.stringify({ audio: base64 }));
        }
      };
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Microphone access is required for live voice chat.'
      );
      stopCall();
    }
  }

  return (
    <div className="max-w-3xl mx-auto px-6 py-10 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#141414]">Voice</h1>
          <p className="mt-1 text-sm text-[#6B7280]">
            Talk with Nas Studio AI in real time.
          </p>
        </div>
        <div className="text-xs font-mono tabular-nums text-[#6B7280]">
          {user.limits.dailyVoiceCalls === 0
            ? 'Guest mode: Voice disabled'
            : `Voice calls today: ${user.usage.dailyVoiceCalls} / ${user.limits.dailyVoiceCalls}`}
        </div>
      </div>

      {user.limits.dailyVoiceCalls === 0 ? (
        <div className="p-6 bg-[#FAFAFA] border border-black/10 rounded-2xl flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-sm font-semibold text-[#141414]">
              Sign in for live voice chat
            </div>
            <p className="mt-1 text-xs text-[#6B7280]">
              Free accounts include 20 real-time voice calls per day.
            </p>
          </div>
          <button
            type="button"
            onClick={onSwitchToLogin}
            className="px-4 py-2 rounded-xl bg-[#141414] text-white text-xs font-medium hover:bg-[#262626] cursor-pointer"
          >
            Log In / Sign Up
          </button>
        </div>
      ) : (
        <div className="p-8 bg-[#FAFAFA] border border-black/10 rounded-2xl flex flex-col items-center text-center space-y-6">
          <div
            className="w-28 h-28 rounded-full bg-white border border-black/12 flex items-center justify-center transition-transform duration-150"
            style={{
              transform:
                status === 'live' ? `scale(${1 + micLevel * 0.16})` : 'scale(1)',
              boxShadow:
                status === 'live'
                  ? '0 0 0 8px rgba(234, 88, 12, 0.12)'
                  : 'none',
            }}
          >
            <Mic
              className={`w-10 h-10 ${
                status === 'live' ? 'text-[#EA580C]' : 'text-[#6B7280]'
              }`}
            />
          </div>

          <div className="space-y-1">
            <div className="text-base font-semibold text-[#141414]">
              {status === 'idle'
                ? 'Ready to talk'
                : status === 'connecting'
                ? 'Connecting live voice...'
                : muted
                ? 'Live call · Microphone muted'
                : 'Live call active · Speak anytime'}
            </div>
            <p className="text-xs text-[#6B7280]">
              Low-latency duplex audio with Nas Studio AI
            </p>
          </div>

          {error && (
            <div className="w-full max-w-md p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl">
              {error}
            </div>
          )}

          <div className="flex items-center gap-3">
            {status === 'idle' ? (
              <button
                type="button"
                onClick={() => void startCall()}
                className="px-6 py-3 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] text-white text-sm font-medium flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Phone className="w-4 h-4" />
                <span>Start Voice Call</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  className="px-4 py-3 rounded-xl bg-white border border-black/15 hover:bg-[#F3F4F6] text-[#141414] text-sm font-medium flex items-center gap-2 transition-colors cursor-pointer"
                >
                  {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  <span>{muted ? 'Unmute' : 'Mute'}</span>
                </button>
                <button
                  type="button"
                  onClick={stopCall}
                  className="px-5 py-3 rounded-xl bg-[#141414] hover:bg-[#262626] text-white text-sm font-medium flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>End Call</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {transcripts.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold text-[#6B7280]">Live Transcript</div>
          <div className="p-4 bg-white border border-black/10 rounded-2xl space-y-2.5 max-h-72 overflow-y-auto">
            {transcripts.map((entry) => (
              <div key={entry.id} className="text-sm leading-relaxed">
                <span className="font-semibold text-[#141414]">{entry.speaker}: </span>
                <span className="text-[#374151]">{entry.text}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
