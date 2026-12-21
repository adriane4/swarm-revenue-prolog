import { useState } from 'react';
import type { TelemetrySummary } from '../types';

interface Props {
  summary: TelemetrySummary;
  onUpdated: () => Promise<void>;
}

interface ReplyResult {
  reply: string;
  word_count: number;
  within_limit: boolean;
  language: string;
  source: string;
  compute_cost_usd: number;
  circuit_breaker: { state: 'closed' | 'open'; reason: string };
}

export function SniperChatView({ summary, onUpdated }: Props) {
  const [message, setMessage] = useState('Ndashaka amafaranga tracker yihuse uyu munsi');
  const [language, setLanguage] = useState('auto');
  const [priceRwf, setPriceRwf] = useState(200);
  const [preview, setPreview] = useState('Daily cashflow header + net balance');
  const [result, setResult] = useState<ReplyResult | null>(null);
  const [busy, setBusy] = useState(false);

  const generate = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, language, price_rwf: priceRwf, preview }),
      });
      const body = (await res.json()) as ReplyResult;
      setResult(body);
      await onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const toggleCircuit = async (action: 'trip' | 'reset') => {
    await fetch('/api/circuit-breaker', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action,
        reason: action === 'trip' ? 'HTTP 429 rate limit simulated' : 'nominal',
      }),
    });
    await onUpdated();
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="text-base font-semibold text-slate-900">Sniper Chat Generator (≤ 25 Words)</h2>
        <p className="mt-1 text-xs text-slate-500">
          Cache-first deterministic mirroring from <span className="font-mono">prolog/human_reply.pl</span>. Includes a 15–20% free preview and strict word clamp.
        </p>

        <div className="mt-5 space-y-4">
          <label className="block">
            <span className="text-xs font-medium text-slate-700">Customer Message</span>
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-400 focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Language Mirror</span>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
              >
                <option value="auto">Auto-mirror</option>
                <option value="rw">Kinyarwanda (rw)</option>
                <option value="en">English (en)</option>
                <option value="fr">French (fr)</option>
                <option value="mixed">Mixed (mixed)</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Offer Price (100–500 RWF)</span>
              <input
                type="number"
                min={100}
                max={500}
                step={50}
                value={priceRwf}
                onChange={(e) => setPriceRwf(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 tabular focus:border-slate-400 focus:outline-none"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-xs font-medium text-slate-700">Instant 15–20% Free Preview Snippet</span>
            <input
              type="text"
              value={preview}
              onChange={(e) => setPreview(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
            />
          </label>

          <button
            type="button"
            disabled={busy}
            onClick={generate}
            className="rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            {busy ? 'Generating...' : 'Generate Sniper Reply'}
          </button>
        </div>
      </div>

      <div className="space-y-6">
        <div className="rounded-lg border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900">Reply Output</h2>
          {!result ? (
            <div className="mt-5 rounded-md border border-dashed border-slate-200 px-4 py-10 text-center text-xs text-slate-500">
              Generate a reply to inspect the mirrored phrasing, word count clamp, and cache source.
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              <div className="rounded-md border border-slate-200 bg-slate-50 p-4 text-base font-medium leading-relaxed text-slate-900">
                {result.reply}
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="border-t border-slate-100 pt-2">
                  <div className="text-slate-500">Word Count</div>
                  <div className="mt-0.5 font-mono font-semibold text-emerald-700 tabular">
                    {result.word_count} / 25 max
                  </div>
                </div>
                <div className="border-t border-slate-100 pt-2">
                  <div className="text-slate-500">Detected Mirror</div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-900">{result.language}</div>
                </div>
                <div className="border-t border-slate-100 pt-2">
                  <div className="text-slate-500">Resolution Source</div>
                  <div className="mt-0.5 font-mono text-slate-800">{result.source}</div>
                </div>
                <div className="border-t border-slate-100 pt-2">
                  <div className="text-slate-500">Compute Cost</div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular">$0.00</div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Fallback Circuit-Breaker</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                State: <span className={summary.circuit_breaker.state === 'open' ? 'font-medium text-red-700' : 'font-medium text-emerald-700'}>
                  {summary.circuit_breaker.state === 'open' ? 'Open (Fallback Blocked)' : 'Closed (Nominal)'}
                </span> · {summary.circuit_breaker.reason}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => toggleCircuit('trip')}
                className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                Simulate 429
              </button>
              <button
                type="button"
                onClick={() => toggleCircuit('reset')}
                className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                Reset
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
