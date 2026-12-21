import { useState } from 'react';
import { Check, Copy, ExternalLink, RefreshCw, Send } from 'lucide-react';
import type { ChatMessage } from '../types';

interface PriceBreakdown {
  rwf: number;
  usd: number;
  eur: number;
  kes: number;
  ugx: number;
  ton: number;
  nanoton: number;
  display_usd: string;
  display_eur: string;
  display_rwf: string;
  display_kes: string;
  display_ugx: string;
  display_ton: string;
  fx_live: boolean;
}

interface IntakeResponse {
  agent_id: number;
  reference_memo: string;
  offer_title: string;
  price_rwf: number;
  prices: PriceBreakdown;
  free_preview: string;
  language: string;
  ton_wallet_configured: boolean;
  public_ton_address: string | null;
  ton_deeplink: string | null;
}

interface OrderStatusResponse {
  ok: boolean;
  agent_id: number;
  delivery_status: 'locked' | 'unlocked';
  state: string;
  remaining_rwf: number;
  delivery_kit: string[] | null;
  messages?: ChatMessage[];
}

type DisplayCurrency = 'USD' | 'RWF' | 'EUR' | 'KES' | 'UGX' | 'TON';

export function CustomerIntakePage() {
  const [contact, setContact] = useState('');
  const [language, setLanguage] = useState('auto');
  const [currency, setCurrency] = useState<DisplayCurrency>('USD');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<IntakeResponse | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [checkingPay, setCheckingPay] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [deliveryKit, setDeliveryKit] = useState<string[] | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDeliveryKit(null);
    setStatusNote(null);
    setMessages([]);
    setChatError(null);
    try {
      const res = await fetch('/api/public/intake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contact, problem_text: problem, language }),
      });
      const body = await res.json();
      if (!res.ok || !body.ok) {
        setError(body.error || 'Could not process request.');
        return;
      }
      const intake = body as IntakeResponse;
      setResult(intake);
      setMessages([
        {
          role: 'agent',
          text: `${intake.free_preview} Ask me any question about what is included, pricing in ${currency}, or say "I want to pay" to get checkout steps.`,
          ts: Date.now(),
        },
      ]);
    } catch {
      setError('Connection error. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendChat = async (textOverride?: string) => {
    if (!result) return;
    const text = (textOverride ?? chatInput).trim();
    if (!text) return;
    setChatBusy(true);
    setChatError(null);
    if (!textOverride) setChatInput('');
    setMessages((prev) => [...prev, { role: 'customer', text, ts: Date.now() }]);
    try {
      const res = await fetch('/api/public/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agent_id: result.agent_id, message: text }),
      });
      const body = await res.json();
      if (!res.ok || !body.ok) {
        setChatError(body.error || 'Could not send message right now.');
        return;
      }
      if (Array.isArray(body.messages)) {
        setMessages(body.messages as ChatMessage[]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            role: 'agent',
            text: body.reply,
            ts: Date.now(),
            source: body.source,
            include_ton_checkout: body.include_ton_checkout,
          },
        ]);
      }
    } catch {
      setChatError('Connection error while contacting your agent.');
    } finally {
      setChatBusy(false);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleCheckPayment = async () => {
    if (!result) return;
    setCheckingPay(true);
    setStatusNote(null);
    try {
      await fetch('/api/payments/ton/check', { method: 'POST' });
      const res = await fetch(`/api/public/order-status?agent_id=${result.agent_id}`);
      const body = (await res.json()) as OrderStatusResponse;
      if (res.ok && body.ok) {
        if (body.delivery_status === 'unlocked' && body.delivery_kit) {
          setDeliveryKit(body.delivery_kit);
          setStatusNote('Payment confirmed on TON! Your full kit is unlocked below.');
        } else {
          setStatusNote(`Waiting for blockchain confirmation with memo ${result.reference_memo}.`);
        }
      }
    } catch {
      setStatusNote('Could not verify payment right now. Try again in a moment.');
    } finally {
      setCheckingPay(false);
    }
  };

  const primaryPrice = (p: PriceBreakdown) => {
    if (currency === 'RWF') return p.display_rwf;
    if (currency === 'EUR') return p.display_eur;
    if (currency === 'KES') return p.display_kes;
    if (currency === 'UGX') return p.display_ugx;
    if (currency === 'TON') return p.display_ton;
    return p.display_usd;
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10 text-slate-900">
      <div className="w-full max-w-2xl rounded-lg border border-slate-200 bg-white p-7">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-semibold tracking-tight text-slate-900">
              Instant Problem Fix & Live Agent Chat
            </h1>
            <p className="mt-1.5 text-sm text-slate-600">
              Describe your issue in English, Kinyarwanda, or French. Ask questions live and pay globally in USD, TON, EUR, KES, UGX, or RWF.
            </p>
          </div>
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value as DisplayCurrency)}
            aria-label="Display currency"
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:border-slate-400 focus:outline-none"
          >
            <option value="USD">USD</option>
            <option value="TON">TON</option>
            <option value="RWF">RWF</option>
            <option value="EUR">EUR</option>
            <option value="KES">KES</option>
            <option value="UGX">UGX</option>
          </select>
        </div>

        {!result ? (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Your contact (Telegram / WhatsApp / Email)</span>
              <input
                type="text"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="@username or phone"
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-400 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Preferred Language</span>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
              >
                <option value="auto">Auto-detect</option>
                <option value="en">English</option>
                <option value="rw">Kinyarwanda</option>
                <option value="fr">French</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">What problem do you need solved fast?</span>
              <textarea
                rows={4}
                required
                value={problem}
                onChange={(e) => setProblem(e.target.value)}
                placeholder="Example: How do I deploy my SaaS app, accept payments, or train a small AI model without a GPU?"
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-400 focus:outline-none"
              />
            </label>

            {error && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {busy ? 'Generating preview...' : 'Get Instant Free Preview & Quote'}
            </button>
          </form>
        ) : (
          <div className="mt-6 space-y-5">
            <div className="rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
              <div className="text-xs font-medium text-emerald-800">Free 15% Preview · {result.offer_title}</div>
              <p className="mt-1.5 font-medium">{result.free_preview}</p>
            </div>

            {/* Live AI Agent Chat */}
            <div className="rounded-md border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-900">
                Live Agent Chat · Ref {result.reference_memo}
              </div>
              <div className="max-h-72 space-y-2.5 overflow-y-auto p-4 text-xs">
                {messages.map((m, idx) => (
                  <div
                    key={`${m.ts}_${idx}`}
                    className={
                      m.role === 'customer'
                        ? 'ml-8 rounded-md bg-slate-900 px-3 py-2 text-white'
                        : 'mr-8 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-slate-800'
                    }
                  >
                    <div className="mb-0.5 text-[10px] opacity-70">
                      {m.role === 'customer'
                        ? 'You'
                        : m.source === 'gemini_helium'
                        ? 'Agent · Gemini'
                        : m.source === 'built_in_rules_free'
                        ? 'Agent · Instant Reply ($0)'
                        : 'Agent'}
                    </div>
                    <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>
                  </div>
                ))}
                {chatBusy && (
                  <div className="mr-8 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-slate-500">
                    Typing reply...
                  </div>
                )}
              </div>

              {chatError && (
                <div className="mx-4 mb-2 rounded border border-red-200 bg-red-50 px-3 py-1.5 text-[11px] text-red-700">
                  {chatError}
                </div>
              )}

              <div className="flex flex-wrap gap-1.5 border-t border-slate-100 px-4 pt-2.5">
                {[
                  'What is included in the full kit?',
                  'How do I pay and unlock safely?',
                  'I agree, I want to pay now with TON',
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={chatBusy}
                    onClick={() => handleSendChat(prompt)}
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendChat();
                }}
                className="flex gap-2 p-3"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Ask details, price in USD/RWF, or say ready to pay..."
                  className="flex-1 rounded-md border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={chatBusy || !chatInput.trim()}
                  className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send
                </button>
              </form>
            </div>

            <div className="rounded-md border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 space-y-3">
              <div className="flex items-baseline justify-between">
                <span className="font-medium text-slate-600">Full Delivery Price ({currency})</span>
                <span className="font-mono text-base font-semibold text-slate-900 tabular">
                  {primaryPrice(result.prices)}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 rounded border border-slate-200 bg-white p-2.5 font-mono text-[11px] tabular text-slate-700">
                <div>{result.prices.display_usd}</div>
                <div>{result.prices.display_rwf}</div>
                <div>{result.prices.display_ton}</div>
                <div>{result.prices.display_eur}</div>
                <div>{result.prices.display_kes}</div>
                <div>{result.prices.display_ugx}</div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <div>
                  <div className="text-[11px] text-slate-500">Required Payment Memo</div>
                  <div className="font-mono text-sm font-semibold text-slate-900">{result.reference_memo}</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy('memo', result.reference_memo)}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
                >
                  {copiedKey === 'memo' ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === 'memo' ? 'Copied' : 'Copy Memo'}
                </button>
              </div>

              {result.public_ton_address ? (
                <div className="space-y-2 border-t border-slate-200 pt-3">
                  <div className="text-[11px] font-medium text-slate-600">Public TON Receiving Wallet Address</div>
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1 break-all rounded border border-slate-200 bg-white px-2.5 py-2 font-mono text-[11px] text-slate-900">
                      {result.public_ton_address}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy('addr', result.public_ton_address!)}
                      className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                    >
                      {copiedKey === 'addr' ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedKey === 'addr' ? 'Copied' : 'Copy'}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    {result.ton_deeplink && (
                      <a
                        href={result.ton_deeplink}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Pay {result.prices.display_ton} in TON Wallet
                      </a>
                    )}
                    <button
                      type="button"
                      disabled={checkingPay}
                      onClick={handleCheckPayment}
                      className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      {checkingPay ? 'Checking TON...' : 'I Paid — Check & Unlock'}
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-amber-700">
                  TON receiving wallet is not configured yet. Save memo {result.reference_memo} to pay once enabled.
                </p>
              )}

              {statusNote && (
                <div className="rounded border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
                  {statusNote}
                </div>
              )}
            </div>

            {deliveryKit && (
              <div className="rounded-md border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-950 space-y-2">
                <div className="font-semibold text-emerald-900">Full Delivery Unlocked — {result.offer_title}</div>
                {deliveryKit.map((step) => (
                  <p key={step} className="leading-relaxed">{step}</p>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setResult(null);
                setDeliveryKit(null);
                setStatusNote(null);
                setMessages([]);
                setProblem('');
              }}
              className="w-full rounded-md border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
            >
              Submit Another Request
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
