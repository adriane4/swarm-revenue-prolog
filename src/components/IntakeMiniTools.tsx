import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  MessageCircle,
  Send,
  ShieldCheck,
  Sparkles,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { SmartCheckoutDrawer } from './SmartCheckoutDrawer';

interface MiniTool {
  slug: string;
  title: string;
  titleRw: string;
  titleFr: string;
  category: string;
  priceUsd: number;
  summary: string;
  promptPlaceholder: string;
  sourceReason: string;
}

interface ChatBubble {
  id: string;
  role: 'customer' | 'ai' | 'human';
  text: string;
  provider?: string;
}

export function IntakeMiniTools({
  initialTool = 'debug',
  onBackToConsole,
}: {
  initialTool?: string;
  onBackToConsole?: () => void;
}) {
  const [visitorId] = useState(() => `web_${Math.random().toString(36).slice(2, 9)}`);
  const [tools, setTools] = useState<MiniTool[]>([]);
  const [activeSlug, setActiveSlug] = useState(initialTool || 'debug');
  const [inputText, setInputText] = useState('');
  const [previewResult, setPreviewResult] = useState<{
    watermarkedPreview: string;
    recommendedPriceUsd: number;
    urgencyScore: number;
  } | null>(null);
  const [running, setRunning] = useState(false);

  // Live proactive chat widget
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatBubble[]>([
    {
      id: 'welcome',
      role: 'ai',
      provider: 'live_specialist',
      text: '● Live Specialist Online. Tell me your exact error, CV goal, or page link — I can prepare a watermarked preview in EN, RW, or FR.',
    },
  ]);
  const [showCheckout, setShowCheckout] = useState(false);
  const typingPauseRef = useRef<number | null>(null);

  useEffect(() => {
    void fetch('/api/mini-tools')
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && Array.isArray(d.tools)) setTools(d.tools);
      })
      .catch(() => {});

    // Presence heartbeat
    const sendPresence = () => {
      void fetch('/api/live/presence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitorId,
          page: window.location.pathname + window.location.search,
          tool: activeSlug,
          status: 'online',
        }),
      }).catch(() => {});
    };
    sendPresence();
    const hb = window.setInterval(sendPresence, 20000);

    // 2s proactive greeting open
    const greetTimer = window.setTimeout(() => {
      setChatOpen(true);
    }, 2000);

    // Exit-intent rescue
    const onMouseLeave = (e: MouseEvent) => {
      if (e.clientY <= 0) {
        void fetch('/api/live/exit-intent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ visitorId }),
        }).catch(() => {});
        setChatOpen(true);
        setChatMessages((prev) =>
          prev.some((m) => m.id === 'exit_rescue')
            ? prev
            : [
                ...prev,
                {
                  id: 'exit_rescue',
                  role: 'ai',
                  provider: 'exit_rescue',
                  text: 'Before you leave: inspect a free watermarked preview or unlock 30% fast-action discount in Checkout.',
                },
              ]
        );
      }
    };
    document.addEventListener('mouseleave', onMouseLeave);

    // SSE listener for human operator proactive replies
    const es = new EventSource('/api/live/stream');
    es.addEventListener('message', (ev: any) => {
      try {
        const { message } = JSON.parse(ev.data);
        if (message.visitorId === visitorId && message.role === 'human') {
          setChatOpen(true);
          setChatMessages((prev) => [...prev, { id: message.id, role: 'human', text: message.text }]);
        }
      } catch {}
    });

    return () => {
      window.clearInterval(hb);
      window.clearTimeout(greetTimer);
      document.removeEventListener('mouseleave', onMouseLeave);
      es.close();
    };
  }, [visitorId, activeSlug]);

  const activeTool = tools.find((t) => t.slug === activeSlug) || tools[0];

  const handleRunMiniTool = async () => {
    if (!inputText.trim()) return;
    setRunning(true);
    try {
      const res = await fetch('/api/mini-tools/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: activeSlug, text: inputText }),
      });
      const data = await res.json();
      if (data?.ok) {
        setPreviewResult({
          watermarkedPreview: data.watermarkedPreview,
          recommendedPriceUsd: data.analysis?.recommendedPriceUsd || 2.99,
          urgencyScore: data.analysis?.urgencyScore || 80,
        });
      }
    } finally {
      setRunning(false);
    }
  };

  const handleChatInput = (val: string) => {
    setChatInput(val);
    void fetch('/api/live/typing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorId, draftText: val }),
    }).catch(() => {});

    if (typingPauseRef.current) window.clearTimeout(typingPauseRef.current);
    if (val.trim().length >= 8) {
      typingPauseRef.current = window.setTimeout(() => {
        setChatMessages((prev) =>
          prev.some((m) => m.id === 'typing_help')
            ? prev
            : [
                ...prev,
                {
                  id: 'typing_help',
                  role: 'ai',
                  provider: 'pause_helper',
                  text: 'Need help summarizing? Just paste your raw error line or type "kwishyura" / "pay" for live checkout options.',
                },
              ]
        );
      }, 8000);
    }
  };

  const sendChat = async () => {
    const text = chatInput.trim();
    if (!text) return;
    setChatInput('');
    setChatBusy(true);
    setChatMessages((prev) => [...prev, { id: `u_${Date.now()}`, role: 'customer', text }]);
    try {
      const res = await fetch('/api/live/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitorId,
          message: text,
          agentId: 'AGENT-LIVE',
          priceUsd: previewResult?.recommendedPriceUsd || activeTool?.priceUsd || 2.99,
        }),
      });
      const data = await res.json();
      if (data?.aiMessage) {
        setChatMessages((prev) => [
          ...prev,
          {
            id: data.aiMessage.id,
            role: 'ai',
            text: data.aiMessage.text,
            provider: data.provider,
          },
        ]);
      }
    } finally {
      setChatBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-white border-b border-slate-200 px-5 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          {onBackToConsole && (
            <button
              onClick={onBackToConsole}
              className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Console
            </button>
          )}
          <div>
            <h1 className="text-sm font-semibold text-slate-900">Instant Live Problem Desk</h1>
            <p className="text-xs text-slate-500">Free watermarked preview before you pay · EN / RW / FR</p>
          </div>
        </div>
        <button
          onClick={() => setShowCheckout(true)}
          className="text-xs font-medium bg-slate-900 text-white px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5"
        >
          <Wallet className="w-3.5 h-3.5" /> 6-Rail Checkout
        </button>
      </header>

      <main className="max-w-5xl mx-auto p-5 space-y-6">
        {/* Trending AI-Invented Solutions Showcase */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-600" /> Trending Solutions & Interactive Mini-Tools
            </h2>
            <span className="text-xs text-emerald-700 font-medium">● Live Specialist Online</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {tools.map((tool) => (
              <button
                key={tool.slug}
                onClick={() => {
                  setActiveSlug(tool.slug);
                  setPreviewResult(null);
                }}
                className={`text-left border rounded-xl p-4 bg-white transition-colors ${
                  activeSlug === tool.slug ? 'border-slate-900 ring-1 ring-slate-900' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-slate-500 inline-flex items-center gap-1">
                    <Wrench className="w-3 h-3" /> {tool.slug}
                  </span>
                  <span className="text-xs font-semibold text-slate-900 tabular-nums">
                    ${tool.priceUsd.toFixed(2)}
                  </span>
                </div>
                <p className="text-sm font-semibold text-slate-900 mt-1.5">{tool.title}</p>
                <p className="text-xs text-slate-500 mt-1 line-clamp-2">{tool.summary}</p>
              </button>
            ))}
          </div>
        </section>

        {/* Active Mini-Tool Workspace */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                {activeTool?.title || 'Instant Problem Triage'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">{activeTool?.summary}</p>
            </div>
            <span className="text-xs font-mono border border-emerald-200 bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded">
              Runs in isolated sandbox
            </span>
          </div>

          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            rows={4}
            placeholder={activeTool?.promptPlaceholder || 'Describe your problem, paste error logs, or share CV summary...'}
            className="w-full border border-slate-300 rounded-lg p-3 text-sm font-mono focus:outline-none focus:ring-1 focus:ring-slate-900"
          />

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => void handleRunMiniTool()}
              disabled={running || !inputText.trim()}
              className="bg-slate-900 text-white text-sm font-medium px-4 py-2 rounded-lg disabled:opacity-50"
            >
              {running ? 'Running Diagnostic...' : 'Run Free Watermarked Preview'}
            </button>
            <button
              onClick={() => setChatOpen(true)}
              className="border border-slate-300 bg-white text-slate-800 text-sm font-medium px-4 py-2 rounded-lg hover:bg-slate-50"
            >
              Ask Live Specialist
            </button>
          </div>

          {previewResult && (
            <div className="border border-emerald-200 bg-emerald-50/40 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-800 inline-flex items-center gap-1">
                  <ShieldCheck className="w-4 h-4" /> Free Watermarked Preview Ready (Urgency {previewResult.urgencyScore}/100)
                </span>
                <button
                  onClick={() => setShowCheckout(true)}
                  className="bg-slate-900 text-white text-xs font-medium px-3 py-1.5 rounded-lg"
                >
                  Unlock Full Solution (${previewResult.recommendedPriceUsd.toFixed(2)})
                </button>
              </div>
              <pre className="text-xs font-mono text-slate-700 whitespace-pre-wrap select-none">
                {previewResult.watermarkedPreview}
              </pre>
            </div>
          )}
        </section>
      </main>

      {/* Auto-Opening Floating SSE Chat Widget */}
      {!chatOpen ? (
        <button
          onClick={() => setChatOpen(true)}
          className="fixed bottom-5 right-5 z-40 bg-slate-900 text-white px-4 py-2.5 rounded-full text-sm font-medium shadow-lg inline-flex items-center gap-2 hover:bg-slate-800"
        >
          <span className="w-2 h-2 rounded-full bg-emerald-400" />
          <MessageCircle className="w-4 h-4" />
          Live Specialist Online
        </button>
      ) : (
        <div className="fixed bottom-4 right-4 z-40 w-[340px] max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-xl shadow-xl flex flex-col overflow-hidden">
          <div className="bg-slate-900 text-white px-3.5 py-2.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              <div>
                <p className="text-xs font-semibold">Live Specialist Online</p>
                <p className="text-[10px] text-slate-300">Replies in EN / RW / FR · Real SSE</p>
              </div>
            </div>
            <button onClick={() => setChatOpen(false)} aria-label="Minimize chat">
              <X className="w-4 h-4 text-slate-300 hover:text-white" />
            </button>
          </div>
          <div className="p-3 space-y-2 max-h-[260px] overflow-y-auto bg-slate-50">
            {chatMessages.map((m) => (
              <div key={m.id} className={`flex ${m.role === 'customer' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] rounded-lg px-2.5 py-1.5 text-xs border ${
                    m.role === 'customer'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-800 border-slate-200'
                  }`}
                >
                  {m.provider && <p className="text-[9px] font-mono text-slate-400 mb-0.5">{m.provider}</p>}
                  <p className="whitespace-pre-wrap">{m.text}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="p-2.5 bg-white border-t border-slate-200 flex gap-1.5">
            <input
              value={chatInput}
              onChange={(e) => handleChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void sendChat();
              }}
              placeholder="Ask anything or say 'pay'..."
              className="flex-1 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
            />
            <button
              onClick={() => void sendChat()}
              disabled={chatBusy || !chatInput.trim()}
              className="bg-slate-900 text-white px-2.5 py-1.5 rounded-lg disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </div>
          <button
            onClick={() => setShowCheckout(true)}
            className="text-[11px] font-medium bg-emerald-50 text-emerald-800 border-t border-emerald-200 py-1.5 hover:bg-emerald-100"
          >
            Open 6-Rail Checkout (TON · Stars · Card · MoMo · USDT)
          </button>
        </div>
      )}

      {showCheckout && (
        <SmartCheckoutDrawer
          agentId="AGENT-LIVE"
          title={activeTool?.title || 'Instant Verified Solution'}
          priceUsd={previewResult?.recommendedPriceUsd || activeTool?.priceUsd || 2.99}
          onClose={() => setShowCheckout(false)}
        />
      )}
    </div>
  );
}
