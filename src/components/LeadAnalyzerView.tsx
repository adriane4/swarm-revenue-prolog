import { useState } from 'react';
import type { LeadAnalysis, MicroOffer } from '../types';

interface Props {
  onBound: () => Promise<void>;
}

const PRESETS = [
  {
    label: 'Kinyarwanda Cashflow',
    customerId: 'cust_rw_204',
    lang: 'auto',
    text: 'Ndashaka kumenya aho amafaranga yanjye ajya buri munsi, abakiriya barahari ariko simbona inyungu uyu munsi.',
  },
  {
    label: 'English Urgent Crash',
    customerId: 'cust_en_309',
    lang: 'auto',
    text: 'Urgent production checkout error crashing tonight and we are losing paying clients asap.',
  },
  {
    label: 'French Sales Lead',
    customerId: 'cust_fr_412',
    lang: 'auto',
    text: 'Besoin urgent de messages courts pour convertir mes clients WhatsApp sans perdre de temps.',
  },
];

export function LeadAnalyzerView({ onBound }: Props) {
  const [customerId, setCustomerId] = useState('cust_web_201');
  const [language, setLanguage] = useState('auto');
  const [leadText, setLeadText] = useState(PRESETS[1].text);
  const [analysis, setAnalysis] = useState<LeadAnalysis | null>(null);
  const [offer, setOffer] = useState<MicroOffer | null>(null);
  const [bindMessage, setBindMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const runAnalyze = async () => {
    setError(null);
    setBindMessage(null);
    setBusy(true);
    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lead_text: leadText, language }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error || 'Analysis failed.');
        return;
      }
      setAnalysis(body.analysis);
      setOffer(body.offer);
    } finally {
      setBusy(false);
    }
  };

  const runBind = async () => {
    setError(null);
    setBindMessage(null);
    setBusy(true);
    try {
      const res = await fetch('/api/bind', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customer_id: customerId, lead_text: leadText, language }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error || 'Binding failed.');
        return;
      }
      setAnalysis(body.analysis);
      setOffer({
        offer_id: body.offer_id,
        title: body.offer_title,
        hook_template: '',
        price_rwf: body.target_quota_rwf,
        language: body.analysis.language,
        created_by: 'seed',
      });
      setBindMessage(
        `Bound 1:1 Agent #${body.agent_id} on Shard ${body.shard_id} to ${body.customer_id} (${body.remaining_rwf} RWF target).`
      );
      await onBound();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="text-base font-semibold text-slate-900">1:1 Lead Binding & Intake</h2>
        <p className="mt-1 text-xs text-slate-500">
          Runs <span className="font-mono">deep_analyze_lead/4</span> across five psychological layers and binds a dedicated agent shard.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setCustomerId(p.customerId);
                setLanguage(p.lang);
                setLeadText(p.text);
              }}
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Customer ID</span>
              <input
                type="text"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Language Hint</span>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
              >
                <option value="auto">Auto-detect</option>
                <option value="en">English (en)</option>
                <option value="rw">Kinyarwanda (rw)</option>
                <option value="fr">French (fr)</option>
                <option value="mixed">Mixed (mixed)</option>
              </select>
            </label>
          </div>

          <label className="block">
            <span className="text-xs font-medium text-slate-700">Inbound Lead Message</span>
            <textarea
              rows={4}
              value={leadText}
              onChange={(e) => setLeadText(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-400 focus:outline-none"
              placeholder="Paste a real search/thread message expressing an urgent problem..."
            />
          </label>

          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}
          {bindMessage && (
            <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {bindMessage}
            </div>
          )}

          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={runAnalyze}
              className="rounded-md border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              Score Only
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={runBind}
              className="rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              Bind 1:1 Agent
            </button>
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="text-base font-semibold text-slate-900">5-Layer Psychology Readout</h2>
        {!analysis ? (
          <div className="mt-8 rounded-md border border-dashed border-slate-200 px-4 py-12 text-center text-xs text-slate-500">
            Click &ldquo;Score Only&rdquo; or &ldquo;Bind 1:1 Agent&rdquo; to evaluate pain intensity, inaction cost, and immediate relief value.
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="flex items-baseline justify-between border-b border-slate-100 pb-3">
              <div>
                <div className="text-xs text-slate-500">Recommended Micro-Offer</div>
                <div className="mt-0.5 text-sm font-semibold text-slate-900">{offer?.title}</div>
              </div>
              <div className="text-right font-mono tabular">
                <div className="text-sm font-semibold text-slate-900">
                  {analysis.layer_3_offer_price_rwf} RWF
                </div>
                <div className="text-xs text-slate-500">lang: {analysis.language}</div>
              </div>
            </div>

            {[
              { label: 'Layer 1 · Surface Pain', value: analysis.layer_1_surface_pain },
              { label: 'Layer 2 · Emotional & Financial Pain', value: analysis.layer_2_emotional_financial_pain },
              { label: 'Layer 4 · Immediate Relief / Dopamine Gain', value: analysis.layer_4_immediate_relief_dopamine },
              { label: 'Layer 5 · Urgency Signal', value: analysis.layer_5_urgency_signal },
            ].map((row) => (
              <div key={row.label}>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-700">{row.label}</span>
                  <span className="font-mono font-medium text-slate-900 tabular">{row.value} / 100</span>
                </div>
                <div className="mt-1.5 h-2 w-full rounded bg-slate-100">
                  <div
                    className="h-2 rounded bg-slate-900"
                    style={{ width: `${Math.min(100, row.value)}%` }}
                  />
                </div>
              </div>
            ))}

            <div className="rounded-md border border-slate-200 bg-slate-50 p-4">
              <div className="text-xs font-medium text-slate-600">Layer 3 · Cost of Inaction vs. Offer Price</div>
              <div className="mt-1.5 flex items-baseline justify-between font-mono tabular">
                <span className="text-sm font-semibold text-slate-900">
                  {analysis.layer_3_inaction_cost_rwf.toLocaleString()} RWF risk
                </span>
                <span className="text-xs text-emerald-700">
                  {analysis.layer_3_value_multiplier}x vs {analysis.layer_3_offer_price_rwf} RWF
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
              <span className="text-slate-500">Composite Priority Score</span>
              <span className="font-mono text-base font-semibold text-slate-900 tabular">
                {analysis.composite_score} / 100
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
