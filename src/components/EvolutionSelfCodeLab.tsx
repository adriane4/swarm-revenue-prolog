import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Code2,
  Cpu,
  Play,
  Power,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';

interface DaemonSnapshot {
  fullAutopilot: boolean;
  running: boolean;
  cycleCount: number;
  intervalSec: number;
  lastRunAt: string | null;
  lastRadarSummary: {
    totalLeads: number;
    hotLeadsCount: number;
    botsBlocked: number;
    bestChannel: string;
  } | null;
  consecutiveZeroHotScans: number;
  panicModeActive: boolean;
  panicReason: string;
  activeKeywords: string[];
  outboundChannelsConfigured: {
    devtoApi: boolean;
    hashnodeApi: boolean;
    outreachWebhook: boolean;
  };
  inventedMiniTools: Array<{
    slug: string;
    title: string;
    category: string;
    priceUsd: number;
    sourceReason: string;
  }>;
  activityTicker: Array<{ id: string; ts: string; kind: string; message: string }>;
}

interface SkillRecord {
  id: string;
  name: string;
  slug: string;
  category: string;
  status: string;
  verificationBadge: string;
  attempts: number;
  runs: number;
  revenueUsd: number;
  roiScore: number;
  securityNote: string;
  lastTestOutput: string;
  code: string;
}

export function EvolutionSelfCodeLab() {
  const [daemon, setDaemon] = useState<DaemonSnapshot | null>(null);
  const [skills, setSkills] = useState<SkillRecord[]>([]);
  const [selectedSkill, setSelectedSkill] = useState<SkillRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [prologStatus, setPrologStatus] = useState<{ engine: string; allPassed: boolean } | null>(null);

  const loadAll = async () => {
    const [evoRes, plRes] = await Promise.all([
      fetch('/api/evolution/status').then((r) => r.json()).catch(() => null),
      fetch('/api/prolog/status').then((r) => r.json()).catch(() => null),
    ]);
    if (evoRes?.ok) {
      setDaemon(evoRes.daemon);
      setSkills(evoRes.skills || []);
      if (!selectedSkill && evoRes.skills?.length) setSelectedSkill(evoRes.skills[0]);
    }
    if (plRes?.ok) {
      setPrologStatus({ engine: plRes.engine, allPassed: plRes.allPassed });
    }
  };

  useEffect(() => {
    void loadAll();
    const timer = window.setInterval(() => void loadAll(), 15000);
    return () => window.clearInterval(timer);
  }, []);

  const toggleAutopilot = async () => {
    if (!daemon) return;
    const res = await fetch('/api/evolution/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !daemon.fullAutopilot }),
    });
    const d = await res.json();
    if (d?.ok) setDaemon(d.daemon);
  };

  const runCycleNow = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/evolution/run-cycle', { method: 'POST' });
      const d = await res.json();
      if (d?.ok) {
        setDaemon(d.daemon);
        setNotice(
          `Cycle #${d.daemon.cycleCount} scanned live feeds: ${d.radar?.totalLeads ?? 0} leads (${d.radar?.hotLeadsCount ?? 0} hot, ${d.radar?.botsBlocked ?? 0} bots blocked).`
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const triggerBreakout = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/evolution/panic-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ zeroScans: 2, minutesIdle: 16 }),
      });
      const d = await res.json();
      if (d?.ok) {
        setNotice(
          `Zero-Lead Panic Breakout triggered (${d.strategy?.reason}): invented ${d.addedTools?.length || 0} new mini-tools & sandboxed skill ${d.generatedSkill?.verificationBadge}.`
        );
        await loadAll();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Control Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 inline-flex items-center gap-2">
            <Cpu className="w-4 h-4 text-slate-700" />
            Evolution, Panic Breakout & Self-Coding Sandbox Lab
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Prolog engine: <span className="font-mono">{prologStatus?.engine || 'loading'}</span> · Self-test:{' '}
            <span className={prologStatus?.allPassed ? 'text-emerald-700 font-medium' : 'text-amber-700'}>
              {prologStatus?.allPassed ? '5/5 PASS' : 'Checking'}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void toggleAutopilot()}
            className={`text-xs font-medium px-3 py-1.5 rounded-lg border inline-flex items-center gap-1.5 ${
              daemon?.fullAutopilot
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-slate-50 border-slate-300 text-slate-700'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            FULL AUTOPILOT: {daemon?.fullAutopilot ? 'ON' : 'OFF'}
          </button>
          <button
            onClick={() => void runCycleNow()}
            disabled={busy}
            className="text-xs font-medium px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            Scan Live Radar Now
          </button>
          <button
            onClick={() => void triggerBreakout()}
            disabled={busy}
            className="text-xs font-medium px-3 py-1.5 rounded-lg bg-slate-900 text-white hover:bg-slate-800 inline-flex items-center gap-1.5"
          >
            <Zap className="w-3.5 h-3.5" /> Trigger Breakthrough Invention Now
          </button>
        </div>
      </div>

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg px-3.5 py-2 text-xs font-medium">
          {notice}
        </div>
      )}

      {/* Status Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <p className="text-xs text-slate-500">Daemon Cycles</p>
          <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">{daemon?.cycleCount ?? 0}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <p className="text-xs text-slate-500">Last Radar Batch</p>
          <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
            {daemon?.lastRadarSummary?.totalLeads ?? 0}{' '}
            <span className="text-xs font-normal text-emerald-700">
              ({daemon?.lastRadarSummary?.hotLeadsCount ?? 0} hot)
            </span>
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <p className="text-xs text-slate-500">Panic Breakout State</p>
          <p
            className={`text-sm font-semibold mt-1 inline-flex items-center gap-1 ${
              daemon?.panicModeActive ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {daemon?.panicModeActive ? (
              <>
                <AlertTriangle className="w-4 h-4" /> ACTIVE ({daemon.panicReason})
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" /> Standby (Healthy)
              </>
            )}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <p className="text-xs text-slate-500">Invented Mini-Tools</p>
          <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
            {daemon?.inventedMiniTools?.length ?? 0}
          </p>
        </div>
      </div>

      {/* Sandboxed Self-Coding Skills Inspector + Activity Ticker */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-1.5">
              <Code2 className="w-4 h-4 text-slate-700" /> Sandboxed Self-Written Skills (node:vm)
            </h3>
            <span className="text-xs text-slate-500">{skills.length} tracked</span>
          </div>
          <div className="space-y-2 max-h-[240px] overflow-y-auto">
            {skills.map((skill) => (
              <button
                key={skill.id}
                onClick={() => setSelectedSkill(skill)}
                className={`w-full text-left border rounded-lg p-2.5 transition-colors ${
                  selectedSkill?.id === skill.id
                    ? 'border-slate-900 bg-slate-50'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-slate-900 truncate">{skill.name}</span>
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                      skill.status === 'ACTIVE'
                        ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                        : 'text-rose-700 bg-rose-50 border-rose-200'
                    }`}
                  >
                    {skill.verificationBadge}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  ROI {skill.roiScore} · Runs {skill.runs} · Attempts {skill.attempts} · {skill.securityNote}
                </p>
              </button>
            ))}
          </div>

          {selectedSkill && (
            <div className="border-t border-slate-200 pt-3 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="font-mono font-medium">{selectedSkill.slug}.js</span>
                <span className="inline-flex items-center gap-1">
                  <Play className="w-3 h-3" /> Last test: {selectedSkill.lastTestOutput.slice(0, 70)}
                </span>
              </div>
              <pre className="bg-slate-900 text-slate-100 rounded-lg p-3 text-[11px] font-mono overflow-x-auto max-h-[200px]">
                {selectedSkill.code}
              </pre>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-amber-600" /> Live Automation Activity Ticker
          </h3>
          <div className="space-y-2 max-h-[420px] overflow-y-auto">
            {(daemon?.activityTicker || []).length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">Daemon events stream here every cycle.</p>
            ) : (
              daemon?.activityTicker.map((evt) => (
                <div key={evt.id} className="border border-slate-200 rounded-lg p-2.5 text-xs">
                  <div className="flex items-center justify-between font-mono text-[10px] text-slate-500 mb-0.5">
                    <span className="uppercase">{evt.kind}</span>
                    <span>{new Date(evt.ts).toLocaleTimeString()}</span>
                  </div>
                  <p className="text-slate-800 leading-relaxed">{evt.message}</p>
                </div>
              ))
            )}
          </div>
          <div className="border-t border-slate-200 pt-2.5 text-[11px] text-slate-500">
            Outbound APIs:{' '}
            <span>Dev.to {daemon?.outboundChannelsConfigured.devtoApi ? 'ON' : 'off'}</span> ·{' '}
            <span>Hashnode {daemon?.outboundChannelsConfigured.hashnodeApi ? 'ON' : 'off'}</span> ·{' '}
            <span>Webhook {daemon?.outboundChannelsConfigured.outreachWebhook ? 'ON' : 'off'}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
