import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  MessageSquare,
  Radio,
  Send,
  Sparkles,
  UserCheck,
  Volume2,
  VolumeX,
  Wallet,
} from 'lucide-react';
import { SmartCheckoutDrawer } from './SmartCheckoutDrawer';

interface LiveVisitor {
  visitorId: string;
  page: string;
  tool?: string;
  agentId?: string;
  status: 'online' | 'typing' | 'exit_intent' | 'chatting';
  draftText?: string;
  joinedAt: string;
  humanTakeover: boolean;
}

interface LiveMessage {
  id: string;
  visitorId: string;
  role: 'customer' | 'ai' | 'human' | 'system';
  text: string;
  provider?: string;
  timestamp: string;
}

interface SlaMetrics {
  onlineVisitors: number;
  sseClients: number;
  avgReplyMs: number;
  totalMessages: number;
  revenueVelocityUsdHr: number;
}

function playSoftChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 660;
    gain.gain.value = 0.04;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.14);
  } catch {
    // ignore autoplay restriction
  }
}

export function LiveSupportDesk() {
  const [visitors, setVisitors] = useState<LiveVisitor[]>([]);
  const [messages, setMessages] = useState<LiveMessage[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [sla, setSla] = useState<SlaMetrics>({
    onlineVisitors: 0,
    sseClients: 0,
    avgReplyMs: 0,
    totalMessages: 0,
    revenueVelocityUsdHr: 0,
  });
  const [sseConnected, setSseConnected] = useState(false);
  const [draft, setDraft] = useState('');
  const [whispers, setWhispers] = useState<string[]>([]);
  const [soundOn, setSoundOn] = useState(false);
  const [showCheckout, setShowCheckout] = useState(false);
  const baseTitleRef = useRef<string>(document.title);
  const alertTimerRef = useRef<number | null>(null);

  const selectedVisitor = visitors.find((v) => v.visitorId === selectedId);
  const activeMessages = selectedId
    ? messages.filter((m) => m.visitorId === selectedId)
    : messages.slice(-30);

  const triggerAlert = (label: string) => {
    if (soundOn) playSoftChime();
    if (alertTimerRef.current) window.clearInterval(alertTimerRef.current);
    let flash = true;
    alertTimerRef.current = window.setInterval(() => {
      document.title = flash ? `(1) ${label}` : baseTitleRef.current;
      flash = !flash;
    }, 900);
    window.setTimeout(() => {
      if (alertTimerRef.current) {
        window.clearInterval(alertTimerRef.current);
        alertTimerRef.current = null;
      }
      document.title = baseTitleRef.current;
    }, 7000);
  };

  useEffect(() => {
    void fetch('/api/live/desk')
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok) {
          setVisitors(d.visitors || []);
          setMessages(d.messages || []);
          if (d.sla) setSla(d.sla);
          if (!selectedId && d.visitors?.length) setSelectedId(d.visitors[0].visitorId);
        }
      })
      .catch(() => {});

    const es = new EventSource('/api/live/stream');
    es.addEventListener('init', (ev: any) => {
      setSseConnected(true);
      try {
        const d = JSON.parse(ev.data);
        setVisitors(d.visitors || []);
        setMessages(d.recentMessages || []);
        if (d.sla) setSla(d.sla);
      } catch {}
    });
    es.addEventListener('heartbeat', (ev: any) => {
      setSseConnected(true);
      try {
        const d = JSON.parse(ev.data);
        setSla((prev) => ({
          ...prev,
          onlineVisitors: d.onlineVisitors ?? prev.onlineVisitors,
          sseClients: d.sseClients ?? prev.sseClients,
        }));
      } catch {}
    });
    es.addEventListener('presence', (ev: any) => {
      try {
        const { visitor, onlineCount } = JSON.parse(ev.data);
        setVisitors((prev) => {
          const rest = prev.filter((v) => v.visitorId !== visitor.visitorId);
          return [visitor, ...rest];
        });
        setSla((prev) => ({ ...prev, onlineVisitors: onlineCount ?? prev.onlineVisitors }));
      } catch {}
    });
    es.addEventListener('typing', (ev: any) => {
      try {
        const { visitorId, isTyping, draftPreview } = JSON.parse(ev.data);
        setVisitors((prev) =>
          prev.map((v) =>
            v.visitorId === visitorId
              ? { ...v, status: isTyping ? 'typing' : 'online', draftText: draftPreview }
              : v
          )
        );
      } catch {}
    });
    es.addEventListener('exit_intent', (ev: any) => {
      try {
        const { visitor } = JSON.parse(ev.data);
        setVisitors((prev) => {
          const rest = prev.filter((v) => v.visitorId !== visitor.visitorId);
          return [visitor, ...rest];
        });
        triggerAlert('EXIT INTENT!');
      } catch {}
    });
    es.addEventListener('takeover', (ev: any) => {
      try {
        const { visitorId, humanTakeover } = JSON.parse(ev.data);
        setVisitors((prev) =>
          prev.map((v) => (v.visitorId === visitorId ? { ...v, humanTakeover } : v))
        );
      } catch {}
    });
    es.addEventListener('message', (ev: any) => {
      try {
        const { message } = JSON.parse(ev.data);
        setMessages((prev) => [...prev.slice(-120), message]);
        if (message.role === 'customer') {
          triggerAlert('LIVE CUSTOMER!');
        }
      } catch {}
    });
    es.onerror = () => setSseConnected(false);

    return () => {
      es.close();
      if (alertTimerRef.current) window.clearInterval(alertTimerRef.current);
      document.title = baseTitleRef.current;
    };
  }, [soundOn]);

  const sendOperatorMessage = async (textOverride?: string) => {
    const text = (textOverride ?? draft).trim();
    const targetId = selectedId || visitors[0]?.visitorId;
    if (!text || !targetId) return;
    setDraft('');
    await fetch('/api/live/message-visitor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorId: targetId, text }),
    });
  };

  const toggleTakeover = async () => {
    if (!selectedVisitor) return;
    await fetch('/api/live/takeover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorId: selectedVisitor.visitorId,
        enabled: !selectedVisitor.humanTakeover,
      }),
    });
  };

  const loadWhispers = async () => {
    const lastCustomer = [...activeMessages].reverse().find((m) => m.role === 'customer');
    const res = await fetch('/api/live/whispers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: lastCustomer?.text || 'How does pricing work?', priceUsd: 2.99 }),
    });
    const data = await res.json();
    if (data?.ok) setWhispers(data.whispers || []);
  };

  return (
    <div className="space-y-4">
      {/* Top SLA strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <p className="text-xs text-slate-500">SSE Stream</p>
          <p className="text-sm font-semibold text-slate-900 mt-1 inline-flex items-center gap-1.5">
            <Radio className={`w-4 h-4 ${sseConnected ? 'text-emerald-600' : 'text-amber-600'}`} />
            {sseConnected ? 'Connected (3s heartbeat)' : 'Reconnecting...'}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <p className="text-xs text-slate-500">Online Live Visitors</p>
          <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">{sla.onlineVisitors}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <p className="text-xs text-slate-500">Avg AI Reply Latency</p>
          <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
            {sla.avgReplyMs ? `${sla.avgReplyMs} ms` : '—'}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500">Verified Velocity</p>
            <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
              ${sla.revenueVelocityUsdHr.toFixed(2)}
            </p>
          </div>
          <button
            onClick={() => setSoundOn((s) => !s)}
            className="p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
            title="Toggle notification chime"
          >
            {soundOn ? <Volume2 className="w-4 h-4 text-emerald-600" /> : <VolumeX className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Split-screen Omnichannel Inbox & Live Visitor Radar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-emerald-600" /> Live Visitors Radar
            </h3>
            <a
              href="/?intake=1"
              className="text-xs font-medium text-slate-700 border border-slate-200 rounded px-2 py-0.5 hover:bg-slate-50"
            >
              Open Intake
            </a>
          </div>
          {visitors.length === 0 ? (
            <div className="border border-dashed border-slate-200 rounded-lg p-5 text-center space-y-1">
              <p className="text-sm font-medium text-slate-700">No live visitors on-page right now</p>
              <p className="text-xs text-slate-500">
                Share <code className="font-mono">/?intake=1</code> or <code className="font-mono">/?tool=debug</code>. Real visitors appear here instantly via SSE.
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[420px] overflow-y-auto">
              {visitors.map((v) => (
                <button
                  key={v.visitorId}
                  onClick={() => setSelectedId(v.visitorId)}
                  className={`w-full text-left border rounded-lg p-3 transition-colors ${
                    selectedId === v.visitorId
                      ? 'border-slate-900 bg-slate-50'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-medium text-slate-900 truncate">
                      {v.visitorId}
                    </span>
                    <span
                      className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border ${
                        v.status === 'exit_intent'
                          ? 'text-rose-700 bg-rose-50 border-rose-200'
                          : v.status === 'typing'
                          ? 'text-amber-700 bg-amber-50 border-amber-200'
                          : 'text-emerald-700 bg-emerald-50 border-emerald-200'
                      }`}
                    >
                      {v.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1 truncate">{v.page}</p>
                  {v.draftText && (
                    <p className="text-[11px] italic text-amber-700 mt-1 truncate">
                      Typing: “{v.draftText}”
                    </p>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-4 flex flex-col min-h-[480px]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-1.5">
                <MessageSquare className="w-4 h-4 text-slate-700" />
                {selectedVisitor ? `Chat · ${selectedVisitor.visitorId}` : 'Omnichannel Live Inbox'}
              </h3>
              <p className="text-xs text-slate-500">
                Real-time SSE chat synced with multi-LLM router & Telegram DM webhooks
              </p>
            </div>
            <div className="flex items-center gap-2">
              {selectedVisitor && (
                <button
                  onClick={() => void toggleTakeover()}
                  className={`text-xs font-medium px-2.5 py-1.5 rounded-lg border inline-flex items-center gap-1 ${
                    selectedVisitor.humanTakeover
                      ? 'bg-amber-50 border-amber-300 text-amber-800'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {selectedVisitor.humanTakeover ? (
                    <>
                      <UserCheck className="w-3.5 h-3.5" /> Human Takeover ON
                    </>
                  ) : (
                    <>
                      <Bot className="w-3.5 h-3.5" /> AI Auto-Reply ON
                    </>
                  )}
                </button>
              )}
              <button
                onClick={() => void loadWhispers()}
                className="text-xs font-medium px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-600" /> AI Whispers
              </button>
              <button
                onClick={() => setShowCheckout(true)}
                className="text-xs font-medium px-2.5 py-1.5 rounded-lg bg-slate-900 text-white hover:bg-slate-800 inline-flex items-center gap-1"
              >
                <Wallet className="w-3.5 h-3.5" /> 6-Rail Checkout
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto py-3 space-y-2.5">
            {activeMessages.length === 0 ? (
              <p className="text-sm text-slate-500 py-10 text-center">
                Incoming live visitor and Telegram messages stream here automatically.
              </p>
            ) : (
              activeMessages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.role === 'customer' ? 'justify-start' : 'justify-end'}`}
                >
                  <div
                    className={`max-w-[82%] rounded-xl px-3 py-2 text-sm border ${
                      m.role === 'customer'
                        ? 'bg-slate-50 border-slate-200 text-slate-900'
                        : m.role === 'human'
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-emerald-50 border-emerald-200 text-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-[10px] font-mono opacity-75 mb-0.5">
                      <span>{m.role.toUpperCase()}</span>
                      {m.provider && <span>· {m.provider}</span>}
                    </div>
                    <p className="whitespace-pre-wrap">{m.text}</p>
                  </div>
                </div>
              ))
            )}
          </div>

          {whispers.length > 0 && (
            <div className="border-t border-slate-200 pt-2.5 pb-2 space-y-1.5">
              <p className="text-[11px] font-medium text-slate-500">Suggested Whisper Replies (click to send):</p>
              <div className="flex flex-wrap gap-1.5">
                {whispers.map((w, i) => (
                  <button
                    key={i}
                    onClick={() => void sendOperatorMessage(w)}
                    className="text-xs text-left border border-slate-200 bg-slate-50 hover:bg-slate-100 rounded-lg px-2.5 py-1.5 text-slate-800"
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="border-t border-slate-200 pt-3 flex gap-2">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void sendOperatorMessage();
              }}
              placeholder={
                selectedVisitor
                  ? `Message ${selectedVisitor.visitorId} directly...`
                  : 'Select a live visitor to message first...'
              }
              className="flex-1 border border-slate-300 rounded-lg px-3 py-2 text-sm"
            />
            <button
              onClick={() => void sendOperatorMessage()}
              disabled={!draft.trim() || !visitors.length}
              className="bg-slate-900 text-white text-sm font-medium px-4 py-2 rounded-lg disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              <Send className="w-4 h-4" /> Send
            </button>
          </div>
        </div>
      </div>

      {showCheckout && (
        <SmartCheckoutDrawer
          agentId={selectedVisitor?.agentId || 'AGENT-LIVE'}
          title="Live Support Order Unlock"
          onClose={() => setShowCheckout(false)}
        />
      )}
    </div>
  );
}
