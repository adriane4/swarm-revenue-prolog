import { useEffect, useState } from 'react';
import type { PaymentChannel, TelemetryPayload } from '../types';

interface Props {
  data: TelemetryPayload;
  initialAgentId: number | null;
  onUpdated: () => Promise<void>;
}

interface VerifyResponse {
  verified: boolean;
  duplicate: boolean;
  mode: string;
  tx_reference?: string;
  remaining_rwf?: number;
  delivery_status?: string;
  message?: string;
}

export function PaymentLedgerView({ data, initialAgentId, onUpdated }: Props) {
  const unpaidAgents = data.agents.filter((a) => a.remaining_rwf > 0);
  const [agentId, setAgentId] = useState<number>(initialAgentId || unpaidAgents[0]?.agent_id || data.agents[0]?.agent_id || 1);
  const [channel, setChannel] = useState<PaymentChannel>('telegram_wallet');
  const [amountRwf, setAmountRwf] = useState(100);
  const [txRef, setTxRef] = useState(`TON-TX-${Date.now().toString().slice(-6)}`);
  const [lastTxRef, setLastTxRef] = useState<string | null>(null);
  const [response, setResponse] = useState<VerifyResponse | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialAgentId !== null) setAgentId(initialAgentId);
  }, [initialAgentId]);

  const submitPayment = async (refOverride?: string) => {
    setBusy(true);
    const activeRef = refOverride || txRef;
    try {
      const res = await fetch('/api/payment/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agent_id: agentId,
          channel,
          tx_reference: activeRef,
          amount_rwf: amountRwf,
        }),
      });
      const body = (await res.json()) as VerifyResponse;
      setResponse(body);
      if (body.verified) {
        setLastTxRef(activeRef);
        setTxRef(`TON-TX-${Date.now().toString().slice(-6)}`);
      }
      await onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const p = data.summary.payment;
  const vaultRows = [
    { name: 'MOMO_API_KEY', set: p.momo_api_key_set, provider: 'MTN MoMo Collections' },
    { name: 'MOMO_SUBSCRIPTION_KEY', set: p.momo_subscription_key_set, provider: 'MTN MoMo Collections' },
    { name: 'MOMO_USER_ID', set: p.momo_user_id_set, provider: 'MTN MoMo Collections' },
    { name: 'TELEGRAM_WALLET_ADDRESS', set: p.telegram_wallet_address_set, provider: 'Telegram Wallet (TON)' },
    { name: 'TELEGRAM_BOT_TOKEN', set: p.telegram_bot_token_set, provider: 'Telegram Webhook Bot' },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Sandbox / Live Webhook Verifier */}
        <div className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Idempotent Payment Verifier</h2>
              <p className="mt-1 text-xs text-slate-500">
                Mirrors <span className="font-mono">verify_agent_ledger/4</span>. Delivery unlocks strictly when <span className="font-mono">remaining_rwf === 0</span>.
              </p>
            </div>
            <span
              className={`text-xs font-medium whitespace-nowrap ${
                p.mode === 'live_enforced' || p.mode === 'ton_live' ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {p.mode === 'live_enforced'
                ? 'Live Enforced'
                : p.mode === 'ton_live'
                ? 'TON Wallet Live'
                : 'Sandbox Ready'}
            </span>
          </div>

          <div className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-medium text-slate-700">Agent Account</span>
                <select
                  value={agentId}
                  onChange={(e) => setAgentId(Number(e.target.value))}
                  className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
                >
                  {data.agents.map((a) => (
                    <option key={a.agent_id} value={a.agent_id}>
                      #{a.agent_id} ({a.customer_id}) · rem {a.remaining_rwf} RWF
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-700">Payment Channel</span>
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as PaymentChannel)}
                  className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
                >
                  <option value="mtn_momo">MTN MoMo API</option>
                  <option value="telegram_wallet">Telegram Wallet</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-medium text-slate-700">Amount Paid (100–500 RWF)</span>
                <input
                  type="number"
                  min={100}
                  max={500}
                  step={50}
                  value={amountRwf}
                  onChange={(e) => setAmountRwf(Number(e.target.value))}
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 tabular focus:border-slate-400 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-slate-700">Idempotent TX Reference</span>
                <input
                  type="text"
                  value={txRef}
                  onChange={(e) => setTxRef(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
                />
              </label>
            </div>

            {response && (
              <div
                className={`rounded-md border px-3 py-2.5 text-xs ${
                  response.verified
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : response.duplicate
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-red-200 bg-red-50 text-red-700'
                }`}
              >
                {response.verified
                  ? `Verified ${response.tx_reference}. Remaining: ${response.remaining_rwf} RWF · Delivery: ${response.delivery_status}.`
                  : response.message}
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => submitPayment()}
                className="rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                Verify Payment
              </button>
              {lastTxRef && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => submitPayment(lastTxRef)}
                  className="rounded-md border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  Test Duplicate Replay
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Read-only Credential Readiness Matrix */}
        <div className="rounded-lg border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900">Credential Readiness Vault</h2>
          <p className="mt-1 text-xs text-slate-500">
            Secrets are read exclusively from environment variables. Add them in your Hugging Face Space or Replit Secrets panel to switch to live mode automatically.
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 font-medium">Environment Variable</th>
                  <th className="py-2 font-medium">Provider</th>
                  <th className="py-2 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {vaultRows.map((row) => (
                  <tr key={row.name} className="h-9">
                    <td className="py-2 font-mono text-slate-800">{row.name}</td>
                    <td className="py-2 text-slate-500">{row.provider}</td>
                    <td className={`py-2 text-right font-medium ${row.set ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {row.set ? 'Configured' : 'Unset (Sandbox)'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Append-Only Ledger Table */}
      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-900">Verified Append-Only Ledger</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Persisted to <span className="font-mono">shards/ledger.jsonl</span> for restart resilience.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="px-4 py-2.5 font-medium">TX Reference</th>
                <th className="px-4 py-2.5 font-medium">Agent</th>
                <th className="px-4 py-2.5 font-medium">Customer</th>
                <th className="px-4 py-2.5 font-medium">Channel</th>
                <th className="px-4 py-2.5 font-medium">Mode</th>
                <th className="px-4 py-2.5 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.ledger.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No ledger transactions recorded yet.
                  </td>
                </tr>
              ) : (
                data.ledger.map((tx) => (
                  <tr key={tx.tx_reference} className="h-10 hover:bg-slate-50">
                    <td className="px-4 py-2 font-mono text-slate-900">{tx.tx_reference}</td>
                    <td className="px-4 py-2 font-mono text-slate-700 tabular">#{tx.agent_id}</td>
                    <td className="px-4 py-2 font-mono text-slate-600">{tx.customer_id}</td>
                    <td className="px-4 py-2 text-slate-700">
                      {tx.payment_channel === 'mtn_momo' ? 'MTN MoMo' : 'Telegram Wallet'}
                    </td>
                    <td className="px-4 py-2 text-slate-500">{tx.mode}</td>
                    <td className="px-4 py-2 text-right font-mono font-medium text-emerald-700 tabular">
                      {tx.amount_rwf} RWF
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
