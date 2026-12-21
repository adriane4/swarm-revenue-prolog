import { useState } from 'react';
import { Check, Copy, ExternalLink, Radar, RefreshCw, Send } from 'lucide-react';
import type { DiscoveredLead, LeadSource, TelemetryPayload } from '../types';

const SOURCE_LABELS: Record<LeadSource, string> = {
  hacker_news: 'Hacker News',
  stackoverflow: 'Stack Overflow',
  github_issues: 'GitHub Issues',
  dev_to: 'Dev.to',
  stackexchange: 'Stack Exchange',
  reddit: 'Reddit',
};

function formatAge(ts: number): { label: string; isLive: boolean } {
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60_000));
  const isLive = diffMin <= 24 * 60;
  if (diffMin < 1) return { label: 'just now', isLive: true };
  if (diffMin < 60) return { label: `${diffMin}m ago`, isLive };
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 48) return { label: `${diffHr}h ago`, isLive };
  const diffDays = Math.round(diffHr / 24);
  return { label: `${diffDays}d ago`, isLive: false };
}

interface Props {
  data: TelemetryPayload;
  onUpdated: () => Promise<void>;
}

interface TonTx {
  tx_hash: string;
  amount_ton: number;
  memo: string;
  timestamp: number;
  matched_agent_id: number | null;
  newly_recorded: boolean;
}

export function AcquisitionView({ data, onUpdated }: Props) {
  const [query, setQuery] = useState('deploy error');
  const [source, setSource] = useState<'all' | LeadSource>('all');
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [bindingId, setBindingId] = useState<string | null>(null);
  const [markingSentId, setMarkingSentId] = useState<string | null>(null);

  const [checkingTon, setCheckingTon] = useState(false);
  const [tonTxs, setTonTxs] = useState<TonTx[] | null>(null);
  const [tonError, setTonError] = useState<string | null>(null);

  const [regBusy, setRegBusy] = useState(false);
  const [regNote, setRegNote] = useState<string | null>(null);
  const [autoBusy, setAutoBusy] = useState(false);

  const intakeUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/?intake=1` : '/?intake=1';
  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/webhooks/telegram`
      : '/api/webhooks/telegram';

  const leads: DiscoveredLead[] = data.discovered_leads || [];

  const handleScan = async () => {
    setScanning(true);
    setScanNote(null);
    try {
      const res = await fetch('/api/leads/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, source, limit: 8 }),
      });
      const body = await res.json();
      if (!res.ok || !body.ok) {
        setScanNote(body.error || 'Lead scan failed.');
        return;
      }
      const warn = Array.isArray(body.warnings) && body.warnings.length > 0 ? ` (${body.warnings.join('; ')})` : '';
      const qNote = body.discovered_query ? ` Learned new query "${body.discovered_query}".` : '';
      setScanNote(
        `Scanned ${(body.sources_scanned || []).length} site(s): +${body.new_leads_found} new (${body.live_24h_found || 0} live <24h) for "${body.query}".${qNote}${warn}`,
      );
      await onUpdated();
    } catch (err) {
      setScanNote(err instanceof Error ? err.message : 'Network error during scan.');
    } finally {
      setScanning(false);
    }
  };

  const handleBindLead = async (leadId: string) => {
    setBindingId(leadId);
    try {
      const res = await fetch('/api/leads/bind-discovered', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lead_id: leadId }),
      });
      const body = await res.json();
      if (!res.ok || !body.ok) {
        setScanNote(body.error || 'Could not bind lead.');
        return;
      }
      setScanNote(`Bound real lead to Agent #${body.agent_id} (Shard ${body.shard_id}). Copy the drafted reply and open the thread.`);
      await onUpdated();
    } finally {
      setBindingId(null);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleCheckTon = async () => {
    setCheckingTon(true);
    setTonError(null);
    try {
      const res = await fetch('/api/payments/ton/check', { method: 'POST' });
      const body = await res.json();
      if (!res.ok || !body.ok) {
        setTonError(body.error || 'Could not query TON Center.');
        return;
      }
      setTonTxs(body.transactions || []);
      await onUpdated();
    } catch (err) {
      setTonError(err instanceof Error ? err.message : 'Network error checking TON.');
    } finally {
      setCheckingTon(false);
    }
  };

  const handleRegisterWebhook = async () => {
    setRegBusy(true);
    setRegNote(null);
    try {
      const res = await fetch('/api/webhooks/telegram/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base_url: window.location.origin }),
      });
      const body = await res.json();
      if (!res.ok || !body.ok) {
        setRegNote(body.error || 'Webhook registration failed.');
        return;
      }
      setRegNote(`Telegram webhook registered at ${body.webhook_url}`);
    } finally {
      setRegBusy(false);
    }
  };

  const autopilot = data.autopilot;

  const handleAutopilot = async (action: 'toggle' | 'run_now') => {
    setAutoBusy(true);
    try {
      await fetch('/api/autopilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, enabled: !autopilot?.enabled }),
      });
      await onUpdated();
    } finally {
      setAutoBusy(false);
    }
  };

  const handleMarkSent = async (lead: DiscoveredLead) => {
    setMarkingSentId(lead.lead_id);
    try {
      const res = await fetch('/api/agents/mark-sent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lead_id: lead.lead_id, agent_id: lead.bound_agent_id }),
      });
      if (res.ok) {
        setScanNote(`Marked sent for ${lead.author}. Follow-up clock started: nudge at 6h / 24h, recycle after 72h silence.`);
        await onUpdated();
      }
    } finally {
      setMarkingSentId(null);
    }
  };

  const channels = [...(data.learned_channels || [])].sort((a, b) => b.win_score - a.win_score);
  const learnedQueries = [...(data.learned_queries || [])].sort((a, b) => b.win_score - a.win_score);

  return (
    <div className="space-y-6">
      {/* Live Autonomous Loop Runner */}
      <div className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-slate-900">
              Autonomous Loop ·{' '}
              <span
                className={
                  data.summary.kill_switch_active
                    ? 'text-red-700'
                    : autopilot?.enabled
                    ? 'text-emerald-700'
                    : 'text-amber-700'
                }
              >
                {data.summary.kill_switch_active
                  ? 'Halted (Kill-Switch)'
                  : autopilot?.running
                  ? 'Running Cycle Now'
                  : autopilot?.enabled
                  ? 'Active (every 3m)'
                  : 'Paused'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              {autopilot?.last_summary || 'Scans 5 live websites, learns winning sources & queries, matches micro-offers, and checks TON.'}
            </p>
            <div className="mt-1.5 font-mono text-[11px] text-slate-500 tabular">
              Cycles: {autopilot?.cycles_completed ?? 0} · Sites: {(autopilot?.last_sites || []).join(', ') || 'auto'} · Live &lt;24h: {autopilot?.last_live_24h ?? 0} · Bound: {autopilot?.last_auto_bound ?? 0} · Nudged: {autopilot?.last_nudged ?? 0} · TON: {autopilot?.last_ton_found ?? 0}
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Follow-up rule: Unsent public leads never recycle · Contacted/live leads: nudge at 6h &amp; 24h, recycle only after 72h silence, auto-reactivate on reply.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={autoBusy}
              onClick={() => handleAutopilot('toggle')}
              className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              {autopilot?.enabled ? 'Pause Loop' : 'Resume Loop'}
            </button>
            <button
              type="button"
              disabled={autoBusy || data.summary.kill_switch_active}
              onClick={() => handleAutopilot('run_now')}
              className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              {autoBusy ? 'Running...' : 'Run Cycle Now'}
            </button>
          </div>
        </div>
      </div>

      {/* Adaptive Cross-Site Learning Panel */}
      {(channels.length > 0 || learnedQueries.length > 0) && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">Website Learning Leaderboard</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Automatically prioritizes websites returning the freshest live help-seeking posts and real outreach.
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500">
                    <th className="py-2 pr-3">Website</th>
                    <th className="py-2 pr-2 text-right">Scans</th>
                    <th className="py-2 pr-2 text-right">Live &lt;24h</th>
                    <th className="py-2 pr-2 text-right">Intent</th>
                    <th className="py-2 text-right">Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular">
                  {channels.map((ch) => (
                    <tr key={ch.source}>
                      <td className="py-2 pr-3 font-sans text-slate-800">
                        {ch.label}
                        {ch.last_error && (
                          <div className="truncate max-w-[180px] text-[10px] text-amber-700">{ch.last_error}</div>
                        )}
                      </td>
                      <td className="py-2 pr-2 text-right text-slate-600">{ch.scans}</td>
                      <td className="py-2 pr-2 text-right text-emerald-700">{ch.live_24h}</td>
                      <td className="py-2 pr-2 text-right text-slate-700">{ch.high_intent}</td>
                      <td className="py-2 text-right font-semibold text-slate-900">{ch.win_score}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">Adaptive Search Queries</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Discovers new buyer pain phrases from fresh internet posts and tests them across sites.
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500">
                    <th className="py-2 pr-3">Query</th>
                    <th className="py-2 pr-2">Origin</th>
                    <th className="py-2 pr-2 text-right">Live &lt;24h</th>
                    <th className="py-2 text-right">Win</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular">
                  {learnedQueries.slice(0, 8).map((q) => (
                    <tr key={q.query}>
                      <td className="py-2 pr-3 font-sans text-slate-800">{q.query}</td>
                      <td className="py-2 pr-2 font-sans text-[11px] text-slate-500">
                        {q.origin === 'discovered' ? 'learned' : 'seed'}
                      </td>
                      <td className="py-2 pr-2 text-right text-emerald-700">{q.live_24h}</td>
                      <td className="py-2 text-right font-semibold text-slate-900">{q.win_score}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Live Internet Lead Scanner */}
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Live Multi-Website Lead Scanner</h2>
            <p className="mt-1 text-xs text-slate-500">
              Searches GitHub Issues, Stack Overflow, Hacker News, Dev.to, and Stack Exchange (plus optional Reddit), surfacing live &lt;24h posts first.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {['deploy error', 'payment gateway', 'need help', 'invoice billing'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setQuery(preset)}
                className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Enter real pain keywords..."
            className="flex-1 rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-400 focus:outline-none"
          />
          <select
            value={source}
            onChange={(e) => setSource(e.target.value as 'all' | LeadSource)}
            className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
          >
            <option value="all">All 5 Live Websites</option>
            <option value="github_issues">GitHub Issues (Live)</option>
            <option value="stackoverflow">Stack Overflow</option>
            <option value="hacker_news">Hacker News</option>
            <option value="dev_to">Dev.to Help</option>
            <option value="stackexchange">Stack Exchange AI/Web</option>
            <option value="reddit">Reddit (Optional)</option>
          </select>
          <button
            type="button"
            disabled={scanning}
            onClick={handleScan}
            className="inline-flex items-center justify-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Radar className="h-3.5 w-3.5" />
            {scanning ? 'Scanning...' : 'Scan Live Internet'}
          </button>
        </div>

        {scanNote && (
          <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
            {scanNote}
          </div>
        )}

        <div className="mt-5 divide-y divide-slate-100">
          {leads.length === 0 ? (
            <div className="rounded-md border border-dashed border-slate-200 px-4 py-10 text-center text-xs text-slate-500">
              No real leads scanned yet. Enter keywords above and click &ldquo;Scan Live Internet&rdquo;.
            </div>
          ) : (
            leads.slice(0, 20).map((lead) => {
              const age = formatAge(lead.created_at);
              return (
                <div key={lead.lead_id} className="py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span className="font-semibold text-slate-800">
                          {SOURCE_LABELS[lead.source] || lead.source}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={age.isLive ? 'font-semibold text-emerald-700' : 'text-slate-500'}>
                          {age.isLive ? `LIVE · ${age.label}` : age.label}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{lead.author}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-slate-900 tabular">
                          Score {lead.analysis.composite_score}/100
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{lead.offer_title}</span>
                        {(() => {
                          const rwf = lead.analysis.layer_3_offer_price_rwf;
                          const fx = data.fx;
                          const usdVal = fx ? rwf / Math.max(1, fx.rwf_per_usd) : rwf / 1480;
                          const tonVal = fx ? usdVal / Math.max(0.05, fx.usd_per_ton) : usdVal / 0.76;
                          return (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono font-semibold text-slate-900 tabular">
                                ${usdVal.toFixed(2)} · {rwf} RWF · {tonVal.toFixed(2)} TON
                              </span>
                            </>
                          );
                        })()}
                      </div>
                      <h3 className="mt-1 text-sm font-semibold text-slate-900">{lead.title}</h3>
                      {lead.snippet && (
                        <p className="mt-1 line-clamp-2 text-xs text-slate-600">{lead.snippet}</p>
                      )}
                      <div className="mt-2 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800">
                        <span className="font-medium text-slate-500">Draft reply: </span>
                        {lead.draft_reply}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopy(lead.lead_id, lead.draft_reply)}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                      >
                        {copiedId === lead.lead_id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-700" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedId === lead.lead_id ? 'Copied' : 'Copy Reply'}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(
                            `pay_${lead.lead_id}`,
                            `${lead.draft_reply} Pay in USD/TON/RWF here: ${intakeUrl}`,
                          )
                        }
                        className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                      >
                        {copiedId === `pay_${lead.lead_id}` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-700" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedId === `pay_${lead.lead_id}` ? 'Copied' : 'Reply + Pay Link'}
                      </button>

                      <a
                        href={lead.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open Post
                      </a>

                      {lead.outreach_sent_at ? (
                        <span className="font-mono text-[11px] font-medium text-emerald-700 whitespace-nowrap">
                          Sent · {formatAge(lead.outreach_sent_at).label}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={markingSentId === lead.lead_id}
                          onClick={() => handleMarkSent(lead)}
                          className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                        >
                          {markingSentId === lead.lead_id ? 'Saving...' : 'Mark Sent'}
                        </button>
                      )}

                      {lead.bound_agent_id ? (
                        <span className="font-mono text-xs font-medium text-emerald-700">
                          Agent #{lead.bound_agent_id}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={bindingId === lead.lead_id}
                          onClick={() => handleBindLead(lead.lead_id)}
                          className="rounded bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                        >
                          {bindingId === lead.lead_id ? 'Binding...' : 'Bind 1:1'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* TON Watcher & Telegram Webhook & Intake Deep-Link */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Real TON Blockchain Watcher</h2>
              <p className="mt-1 text-xs text-slate-500">
                Polls <span className="font-mono">toncenter.com</span> for real incoming transfers to your public TON receiving address and converts via live FX rates.
              </p>
            </div>
            <button
              type="button"
              disabled={!data.summary.payment.telegram_wallet_address_set || checkingTon}
              onClick={handleCheckTon}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {checkingTon ? 'Checking...' : 'Check TON Now'}
            </button>
          </div>

          {data.fx && (
            <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-700 tabular">
              {data.fx.live ? 'LIVE FX' : 'REF FX'} · 1 USD = {Math.round(data.fx.rwf_per_usd).toLocaleString()} RWF · {data.fx.eur_per_usd.toFixed(3)} EUR · {Math.round(data.fx.kes_per_usd)} KES · {Math.round(data.fx.ugx_per_usd).toLocaleString()} UGX · 1 TON = ${data.fx.usd_per_ton.toFixed(2)}
            </div>
          )}

          {data.public_ton_address && (
            <div className="mt-3 flex items-center gap-2">
              <div className="min-w-0 flex-1 break-all rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-800">
                {data.public_ton_address}
              </div>
              <button
                type="button"
                onClick={() => handleCopy('public_ton_addr', data.public_ton_address!)}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                {copiedId === 'public_ton_addr' ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedId === 'public_ton_addr' ? 'Copied' : 'Copy Address'}
              </button>
            </div>
          )}

          {tonError && (
            <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {tonError}
            </div>
          )}

          {tonTxs && (
            <div className="mt-4">
              {tonTxs.length === 0 ? (
                <div className="rounded-md border border-dashed border-slate-200 px-3 py-6 text-center text-xs text-slate-500">
                  No incoming TON transfers found yet on this wallet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {tonTxs.slice(0, 6).map((tx) => (
                    <div key={tx.tx_hash} className="flex items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0">
                        <div className="truncate font-mono text-slate-900">{tx.tx_hash}</div>
                        <div className="text-[11px] text-slate-500">
                          {tx.memo || 'no memo'}
                          {tx.matched_agent_id ? ` · Agent #${tx.matched_agent_id}` : ''}
                        </div>
                      </div>
                      <div className="shrink-0 text-right font-mono tabular">
                        <div className="font-semibold text-emerald-700">{tx.amount_ton} TON</div>
                        {tx.newly_recorded && <div className="text-[10px] text-emerald-700">Recorded</div>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="space-y-6">
          <div className="rounded-lg border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">Shareable Customer Intake Link</h2>
            <p className="mt-1 text-xs text-slate-500">
              Share this deep-link on WhatsApp, Telegram, or X. Customers enter their problem, get an instant 15% preview, and receive a payment reference <span className="font-mono">AGENT-&lt;id&gt;</span>.
            </p>
            <div className="mt-3 flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={intakeUrl}
                className="flex-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800"
              />
              <button
                type="button"
                onClick={() => handleCopy('intake_url', intakeUrl)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                {copiedId === 'intake_url' ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedId === 'intake_url' ? 'Copied' : 'Copy'}
              </button>
              <a
                href={intakeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
              >
                Open
              </a>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Telegram Bot Webhook</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Add <span className="font-mono">TELEGRAM_BOT_TOKEN</span> in Secrets to auto-reply to real Telegram messages.
                </p>
              </div>
              <button
                type="button"
                disabled={!data.summary.payment.telegram_bot_token_set || regBusy}
                onClick={handleRegisterWebhook}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
                {regBusy ? 'Registering...' : 'Register Webhook'}
              </button>
            </div>
            <div className="mt-3 rounded border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-700 break-all">
              {webhookUrl}
            </div>
            {regNote && (
              <div className="mt-2 text-xs text-slate-700">{regNote}</div>
            )}
          </div>
        </div>
      </div>

      {/* Live AI Customer Conversations */}
      {data.agents.some((a) => Array.isArray(a.messages) && a.messages.length > 0) && (
        <div className="rounded-lg border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900">Live Customer Conversations (AI Agent)</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Real multi-turn chats handled automatically by your server-side AI agent across Intake and Telegram.
          </p>
          <div className="mt-4 divide-y divide-slate-100">
            {data.agents
              .filter((a) => Array.isArray(a.messages) && a.messages.length > 0)
              .slice(0, 5)
              .map((agent) => (
                <div key={agent.agent_id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900">
                      Agent #{agent.agent_id} · <span className="font-mono font-normal text-slate-600">{agent.customer_id}</span>
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {agent.state} · {agent.offer_title}
                    </span>
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {(agent.messages || []).slice(-4).map((m, idx) => (
                      <div key={`${m.ts}_${idx}`} className="text-xs text-slate-700">
                        <span className="font-semibold text-slate-900">
                          {m.role === 'customer' ? 'Customer: ' : 'Agent: '}
                        </span>
                        <span>{m.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
