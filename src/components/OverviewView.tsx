import { useState } from 'react';
import { Clock, ShieldAlert, Search, RefreshCw } from 'lucide-react';
import type { AgentRecord, AgentState, TelemetryPayload } from '../types';

interface Props {
  data: TelemetryPayload;
  onAdvanceTimers: (minutes: number) => Promise<void>;
  onToggleKillSwitch: (active: boolean) => Promise<void>;
  onSelectAgentForPayment: (agentId: number) => void;
  notice: string | null;
}

const STATE_LABEL: Record<AgentState, string> = {
  awaiting_reply: 'Awaiting Reply',
  awaiting_payment: 'Awaiting Payment',
  paid_complete: 'Paid Complete',
  recycled: 'Recycled',
  unpaid_timeout: 'Unpaid Timeout',
};

const STATE_COLOR: Record<AgentState, string> = {
  awaiting_reply: 'text-slate-700',
  awaiting_payment: 'text-amber-700',
  paid_complete: 'text-emerald-700',
  recycled: 'text-slate-500',
  unpaid_timeout: 'text-red-700',
};

export function OverviewView({
  data,
  onAdvanceTimers,
  onToggleKillSwitch,
  onSelectAgentForPayment,
  notice,
}: Props) {
  const [filter, setFilter] = useState<'all' | AgentState>('all');
  const [query, setQuery] = useState('');
  const [busyTimer, setBusyTimer] = useState<number | null>(null);
  const [confirmKill, setConfirmKill] = useState(false);

  const { summary, agents, shards } = data;

  const filteredAgents = agents.filter((a) => {
    if (filter !== 'all' && a.state !== filter) return false;
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      String(a.agent_id).includes(q) ||
      a.customer_id.toLowerCase().includes(q) ||
      a.offer_title.toLowerCase().includes(q) ||
      a.language.toLowerCase().includes(q)
    );
  });

  const handleTimer = async (minutes: number) => {
    setBusyTimer(minutes);
    try {
      await onAdvanceTimers(minutes);
    } finally {
      setBusyTimer(null);
    }
  };

  const handleKillToggle = async () => {
    if (!summary.kill_switch_active && !confirmKill) {
      setConfirmKill(true);
      return;
    }
    setConfirmKill(false);
    await onToggleKillSwitch(!summary.kill_switch_active);
  };

  return (
    <div className="space-y-6">
      {notice && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
          {notice}
        </div>
      )}

      {/* 4-Column KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Swarm Completion</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular">
            {summary.verified_complete_agents.toLocaleString()}
            <span className="ml-1 text-sm font-normal text-slate-400">
              / {summary.target_agents.toLocaleString()}
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular">
            {summary.active_agents} active bindings · {summary.shards_configured} shards
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Total Remaining Target</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular">
            {summary.total_remaining_rwf.toLocaleString()} RWF
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Strict pay-gated delivery active
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Verified Revenue</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-emerald-700 tabular">
            {summary.total_revenue_rwf.toLocaleString()} RWF
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {summary.payment.mode === 'live_enforced'
              ? 'Live enforced'
              : summary.payment.mode === 'ton_live'
              ? 'TON Wallet live · MoMo unset'
              : 'Sandbox ready'}{' '}
            · {data.ledger.length} entries
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Zero-Cost Cache Ratio</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular">
            {summary.cache_first_pct}%
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular">
            $0.00 compute · {summary.cache.cache_hits} cache hits
          </div>
        </div>
      </div>

      {/* Controls & Shard Health Strip */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Shard Map (0–999)</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Each cell aggregates 10 disk-backed Prolog shards. Idle shards hold zero memory.
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-500">
              <span>Idle</span>
              <span className="text-slate-900">Active</span>
              <span className="text-emerald-700">Paid</span>
              <span className="text-red-700">Timeout</span>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-10 gap-1 sm:grid-cols-20">
            {shards.map((b) => {
              let bg = 'bg-slate-100';
              if (b.status === 'active') bg = 'bg-slate-700';
              else if (b.status === 'complete') bg = 'bg-emerald-600';
              else if (b.status === 'timeout') bg = 'bg-red-600';
              return (
                <div
                  key={b.bucket}
                  title={`Shards ${b.range} — ${b.active} active, ${b.complete} paid, ${b.pending_rwf} RWF remaining`}
                  className={`h-4 rounded-[2px] ${bg}`}
                />
              );
            })}
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Zero-Idle-Waste Controls</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Send 1 nudge at 10–15 min; recycle or expire unpaid invoices at 30 min.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyTimer !== null}
                onClick={() => handleTimer(15)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Clock className="h-3.5 w-3.5" />
                {busyTimer === 15 ? 'Advancing...' : 'Advance 15m'}
              </button>
              <button
                type="button"
                disabled={busyTimer !== null}
                onClick={() => handleTimer(30)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {busyTimer === 30 ? 'Advancing...' : 'Advance 30m'}
              </button>
            </div>
          </div>

          <div className="mt-5 border-t border-slate-100 pt-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-600">
                Kill-Switch: {summary.kill_switch_active ? 'HALTED' : 'Nominal'}
              </span>
              <button
                type="button"
                onClick={handleKillToggle}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  summary.kill_switch_active
                    ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                    : confirmKill
                    ? 'bg-red-700 text-white hover:bg-red-800'
                    : 'border border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                }`}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                {summary.kill_switch_active
                  ? 'Resume Swarm'
                  : confirmKill
                  ? 'Confirm Halt'
                  : 'Emergency Halt'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Agent Roster Table */}
      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex flex-wrap items-center gap-1 rounded-md bg-slate-100 p-1">
            {([
              ['all', 'All'],
              ['awaiting_reply', 'Awaiting Reply'],
              ['awaiting_payment', 'Awaiting Payment'],
              ['paid_complete', 'Paid'],
              ['recycled', 'Recycled'],
              ['unpaid_timeout', 'Timeout'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filter === key
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search agent, customer, offer..."
              className="w-full rounded-md border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="px-4 py-2.5 font-medium">Agent</th>
                <th className="px-4 py-2.5 font-medium">Customer</th>
                <th className="px-4 py-2.5 font-medium">Shard</th>
                <th className="px-4 py-2.5 font-medium">Micro-Offer</th>
                <th className="px-4 py-2.5 font-medium">State</th>
                <th className="px-4 py-2.5 font-medium text-right">Paid</th>
                <th className="px-4 py-2.5 font-medium text-right">Remaining</th>
                <th className="px-4 py-2.5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAgents.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                    No agents match this filter. Try clearing the search or binding a fresh lead.
                  </td>
                </tr>
              ) : (
                filteredAgents.map((agent: AgentRecord) => (
                  <tr key={agent.agent_id} className="h-10 hover:bg-slate-50">
                    <td className="px-4 py-2 font-mono text-slate-900 tabular">#{agent.agent_id}</td>
                    <td className="px-4 py-2 font-mono text-slate-700">{agent.customer_id}</td>
                    <td className="px-4 py-2 font-mono text-slate-500 tabular">{agent.shard_id}</td>
                    <td className="px-4 py-2 text-slate-800">
                      <span className="font-medium">{agent.offer_title}</span>
                      <span className="ml-2 text-slate-400">{agent.language}</span>
                    </td>
                    <td className={`px-4 py-2 font-medium ${STATE_COLOR[agent.state]}`}>
                      {STATE_LABEL[agent.state]}
                      {agent.nudged && agent.state === 'awaiting_reply' ? ' · nudged' : ''}
                    </td>
                    <td className="px-4 py-2 text-right font-mono text-slate-700 tabular">
                      {agent.amount_paid_rwf}
                    </td>
                    <td className="px-4 py-2 text-right font-mono font-medium text-slate-900 tabular">
                      {agent.remaining_rwf} RWF
                    </td>
                    <td className="px-4 py-2 text-right">
                      {agent.remaining_rwf > 0 ? (
                        <button
                          type="button"
                          onClick={() => onSelectAgentForPayment(agent.agent_id)}
                          className="text-xs font-medium text-slate-900 underline decoration-slate-300 underline-offset-2 hover:decoration-slate-900 whitespace-nowrap"
                        >
                          Verify Pay
                        </button>
                      ) : (
                        <span className="text-emerald-700">Unlocked</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
