import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Brain,
  Code2,
  Cpu,
  CreditCard,
  Headset,
  Lightbulb,
  Menu,
  MessageSquare,
  Play,
  Radar,
  RotateCcw,
  X,
} from 'lucide-react';
import { OverviewView } from './components/OverviewView';
import { AcquisitionView } from './components/AcquisitionView';
import { LeadAnalyzerView } from './components/LeadAnalyzerView';
import { SniperChatView } from './components/SniperChatView';
import { PaymentLedgerView } from './components/PaymentLedgerView';
import { InventionSwarmView } from './components/InventionSwarmView';
import { DeployCodeView } from './components/DeployCodeView';
import { LiveSupportDesk } from './components/LiveSupportDesk';
import { EvolutionSelfCodeLab } from './components/EvolutionSelfCodeLab';
import { IntakeMiniTools } from './components/IntakeMiniTools';
import type { SelfTestResult, TelemetryPayload } from './types';

type TabId =
  | 'overview'
  | 'live_support'
  | 'evolution'
  | 'acquisition'
  | 'leads'
  | 'chat'
  | 'ledger'
  | 'invention'
  | 'deploy';

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof Activity }> = [
  { id: 'overview', label: 'Overview & Shards', icon: Activity },
  { id: 'live_support', label: 'Live Support Desk', icon: Headset },
  { id: 'evolution', label: 'Evolution & Lab', icon: Cpu },
  { id: 'acquisition', label: 'Lead Finder & TON', icon: Radar },
  { id: 'leads', label: 'Lead Psychology', icon: Brain },
  { id: 'chat', label: 'Sniper Chat', icon: MessageSquare },
  { id: 'ledger', label: 'Payment Ledger', icon: CreditCard },
  { id: 'invention', label: 'Swarm & Invention', icon: Lightbulb },
  { id: 'deploy', label: 'Deploy & Code', icon: Code2 },
];

export default function App() {
  const [tab, setTab] = useState<TabId>('overview');
  const [mobileMenu, setMobileMenu] = useState(false);
  const [data, setData] = useState<TelemetryPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedPayAgentId, setSelectedPayAgentId] = useState<number | null>(null);
  const [selfTest, setSelfTest] = useState<SelfTestResult | null>(null);
  const [runningTest, setRunningTest] = useState(false);

  const loadTelemetry = useCallback(async () => {
    try {
      const res = await fetch('/api/telemetry');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = (await res.json()) as TelemetryPayload;
      setData(payload);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach swarm backend');
    }
  }, []);

  useEffect(() => {
    loadTelemetry();
  }, [loadTelemetry]);

  const handleBootstrap = async () => {
    const res = await fetch('/api/bootstrap', { method: 'POST' });
    if (res.ok) {
      setNotice('Day-1 swarm bootstrap completed: seed micro-offers and strategy weights reloaded.');
      await loadTelemetry();
    }
  };

  const handleAdvanceTimers = async (minutes: number) => {
    const res = await fetch('/api/timers/advance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ minutes }),
    });
    if (res.ok) {
      const body = await res.json();
      setNotice(
        `Advanced timers by ${minutes}m: ${body.nudged} nudged, ${body.recycled} recycled, ${body.unpaid_timeout} unpaid timeout.`
      );
      await loadTelemetry();
    }
  };

  const handleKillSwitch = async (active: boolean) => {
    const res = await fetch('/api/kill-switch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active }),
    });
    if (res.ok) {
      setNotice(active ? 'Emergency kill-switch engaged. New lead bindings paused.' : 'Swarm resumed.');
      await loadTelemetry();
    }
  };

  const handleRunSelfTest = async () => {
    setRunningTest(true);
    setTab('deploy');
    try {
      const res = await fetch('/api/selftest/run', { method: 'POST' });
      const body = (await res.json()) as SelfTestResult;
      setSelfTest(body);
      await loadTelemetry();
    } finally {
      setRunningTest(false);
    }
  };

  const activeNav = NAV_ITEMS.find((n) => n.id === tab)!;

  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('intake') === '1' || params.has('tool')) {
      return (
        <IntakeMiniTools
          initialTool={params.get('tool') || 'debug'}
          onBackToConsole={() => {
            window.history.pushState({}, '', '/');
            window.location.reload();
          }}
        />
      );
    }
  }

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
        <div className="border-b border-slate-200 px-5 py-4">
          <div className="font-display text-base font-semibold tracking-tight text-slate-900 whitespace-nowrap">
            Swarm Ledger
          </div>
        </div>
        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
        {data && (
          <div className="border-t border-slate-200 px-5 py-4 text-[11px] text-slate-500">
            <div>
              Payment:{' '}
              {data.summary.payment.mode === 'live_enforced'
                ? 'Live Enforced'
                : data.summary.payment.mode === 'ton_live'
                ? 'TON Wallet Live'
                : 'Sandbox Ready'}
            </div>
            <div className="mt-1 tabular">Engine: SWI-Prolog Modular</div>
          </div>
        )}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenu && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="fixed inset-0 bg-slate-900/30" onClick={() => setMobileMenu(false)} />
          <div className="relative z-10 flex w-64 flex-col bg-white shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <span className="font-display text-sm font-semibold text-slate-900">Swarm Ledger</span>
              <button
                type="button"
                onClick={() => setMobileMenu(false)}
                className="rounded p-1 text-slate-600 hover:bg-slate-100"
                aria-label="Close navigation"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="space-y-1 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTab(item.id);
                      setMobileMenu(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-left text-xs font-medium ${
                      active ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenu(true)}
              className="rounded p-1.5 text-slate-600 hover:bg-slate-100 md:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="truncate text-sm font-medium text-slate-900">
              <span className="text-slate-400">Console / </span>
              <span>{activeNav.label}</span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleBootstrap}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Reset Clean State</span>
              <span className="sm:hidden">Reset</span>
            </button>
            <button
              type="button"
              disabled={runningTest}
              onClick={handleRunSelfTest}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{runningTest ? 'Testing...' : 'Run Self-Test'}</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6">
          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}

          {!data ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-24 animate-pulse rounded-lg border border-slate-200 bg-white" />
              ))}
            </div>
          ) : tab === 'overview' ? (
            <OverviewView
              data={data}
              notice={notice}
              onAdvanceTimers={handleAdvanceTimers}
              onToggleKillSwitch={handleKillSwitch}
              onSelectAgentForPayment={(id) => {
                setSelectedPayAgentId(id);
                setTab('ledger');
              }}
            />
          ) : tab === 'live_support' ? (
            <LiveSupportDesk />
          ) : tab === 'evolution' ? (
            <EvolutionSelfCodeLab />
          ) : tab === 'acquisition' ? (
            <AcquisitionView data={data} onUpdated={loadTelemetry} />
          ) : tab === 'leads' ? (
            <LeadAnalyzerView onBound={loadTelemetry} />
          ) : tab === 'chat' ? (
            <SniperChatView summary={data.summary} onUpdated={loadTelemetry} />
          ) : tab === 'ledger' ? (
            <PaymentLedgerView
              data={data}
              initialAgentId={selectedPayAgentId}
              onUpdated={loadTelemetry}
            />
          ) : tab === 'invention' ? (
            <InventionSwarmView data={data} onUpdated={loadTelemetry} />
          ) : (
            <DeployCodeView
              summary={data.summary}
              selfTest={selfTest}
              runningTest={runningTest}
              onRunSelfTest={handleRunSelfTest}
            />
          )}
        </main>
      </div>
    </div>
  );
}
