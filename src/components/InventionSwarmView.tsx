import { useState } from 'react';
import type { TelemetryPayload } from '../types';

interface Props {
  data: TelemetryPayload;
  onUpdated: () => Promise<void>;
}

export function InventionSwarmView({ data, onUpdated }: Props) {
  const [painTopic, setPainTopic] = useState('Invoice chasing for freelancers');
  const [lang, setLang] = useState('en');
  const [inventMsg, setInventMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleInvent = async () => {
    if (!painTopic.trim()) return;
    setBusy(true);
    setInventMsg(null);
    try {
      const res = await fetch('/api/invent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pain_topic: painTopic, language: lang }),
      });
      const body = await res.json();
      if (res.ok) {
        setInventMsg(`Invented "${body.title}" (${body.price_rwf} RWF) and broadcast learned pattern to all shards.`);
        await onUpdated();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAdapt = async (strategyId: string, outcome: 'win' | 'loss') => {
    await fetch('/api/strategy/adapt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ strategy_id: strategyId, outcome }),
    });
    await onUpdated();
  };

  const cycleProgress = data.summary.interactions % 10;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Micro-Offer Invention */}
        <div className="rounded-lg border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900">Zero-Cost Micro-Offer Synthesizer</h2>
          <p className="mt-1 text-xs text-slate-500">
            Executes <span className="font-mono">invent_micro_offer/3</span> and asserts a shared <span className="font-mono">learned_pattern/4</span> across 1,000 shards.
          </p>

          <div className="mt-4 space-y-4">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Unmet Internet Pain</span>
              <input
                type="text"
                value={painTopic}
                onChange={(e) => setPainTopic(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-400 focus:outline-none"
                placeholder="e.g. Fast PDF resume formatting on mobile"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Target Language</span>
              <select
                value={lang}
                onChange={(e) => setLang(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
              >
                <option value="en">English (en)</option>
                <option value="rw">Kinyarwanda (rw)</option>
                <option value="fr">French (fr)</option>
              </select>
            </label>
            {inventMsg && (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                {inventMsg}
              </div>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={handleInvent}
              className="rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              {busy ? 'Synthesizing...' : 'Invent Micro-Offer'}
            </button>
          </div>
        </div>

        {/* Strategy Weights & Fast Learn Cycle */}
        <div className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Strategy Weights (Fast Learn)</h2>
              <p className="mt-1 text-xs text-slate-500">
                Updates every 10 interactions via <span className="font-mono">fast_learn_cycle/2</span>.
              </p>
            </div>
            <div className="text-right font-mono text-xs text-slate-600 tabular">
              {cycleProgress} / 10 to next cycle
            </div>
          </div>

          <div className="mt-4 divide-y divide-slate-100">
            {data.strategy_weights.map((s) => (
              <div key={s.strategy_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <div className="text-xs font-medium text-slate-900">{s.label}</div>
                  <div className="font-mono text-[11px] text-slate-500 tabular">
                    {s.strategy_id} · weight {s.weight.toFixed(2)} · {s.wins} wins
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleAdapt(s.strategy_id, 'win')}
                    className="rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                  >
                    + Win
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAdapt(s.strategy_id, 'loss')}
                    className="rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    − Loss
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Micro-Offer Catalog & Learned Patterns */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4">
            <h3 className="text-sm font-semibold text-slate-900">Active Micro-Offer Catalog</h3>
          </div>
          <div className="divide-y divide-slate-100">
            {data.offers.map((o) => (
              <div key={o.offer_id} className="px-5 py-3.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900">{o.title}</span>
                  <span className="font-mono text-xs font-medium text-slate-900 tabular">
                    {o.price_rwf} RWF
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600">{o.hook_template}</p>
                <div className="mt-1 text-[11px] text-slate-400">
                  {o.language} · {o.created_by === 'invention' ? 'Invented' : 'Day-1 Seed'} · <span className="font-mono">{o.offer_id}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4">
            <h3 className="text-sm font-semibold text-slate-900">Shared Swarm Patterns (learned_pattern/4)</h3>
          </div>
          <div className="divide-y divide-slate-100">
            {data.patterns.map((pat) => (
              <div key={pat.pattern_id} className="px-5 py-3.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-mono text-xs font-medium text-slate-900">{pat.pattern_id}</span>
                  <span className="font-mono text-xs text-emerald-700 tabular">
                    {Math.round(pat.confidence * 100)}% conf
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600">{pat.winning_hook}</p>
                <div className="mt-1 text-[11px] text-slate-400">{pat.pain_tag}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
