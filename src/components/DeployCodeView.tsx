import { useEffect, useState } from 'react';
import { Check, Copy, Play } from 'lucide-react';
import type { SelfTestResult, TelemetrySummary } from '../types';

interface RepoFile {
  path: string;
  exists: boolean;
  size: number;
}

interface Props {
  summary: TelemetrySummary;
  selfTest: SelfTestResult | null;
  runningTest: boolean;
  onRunSelfTest: () => Promise<void>;
}

interface DeployResult {
  space_id: string;
  repo_url: string;
  live_url: string;
  stage: string;
  files_uploaded: number;
  secrets_injected: string[];
}

export function DeployCodeView({ summary, selfTest, runningTest, onRunSelfTest }: Props) {
  const [files, setFiles] = useState<RepoFile[]>([]);
  const [activePath, setActivePath] = useState('prolog/agent_engine.pl');
  const [content, setContent] = useState('');
  const [copied, setCopied] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [deployError, setDeployError] = useState<string | null>(null);
  const [deployResult, setDeployResult] = useState<DeployResult | null>(null);

  useEffect(() => {
    fetch('/api/files')
      .then((r) => r.json())
      .then((body) => {
        if (Array.isArray(body.files)) setFiles(body.files);
      });
  }, []);

  useEffect(() => {
    if (!activePath) return;
    fetch(`/api/files/content?path=${encodeURIComponent(activePath)}`)
      .then((r) => r.json())
      .then((body) => {
        if (typeof body.content === 'string') setContent(body.content);
      });
  }, [activePath]);

  const handleCopy = async () => {
    if (!content) return;
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleDeployHf = async () => {
    setDeploying(true);
    setDeployError(null);
    try {
      const res = await fetch('/api/deploy/hf', { method: 'POST' });
      const body = await res.json();
      if (!res.ok || !body.ok) {
        setDeployError(body.error || `Deployment failed (HTTP ${res.status}).`);
        return;
      }
      setDeployResult(body as DeployResult);
    } catch (err) {
      setDeployError(err instanceof Error ? err.message : 'Network error during deploy.');
    } finally {
      setDeploying(false);
    }
  };

  const handleCheckStatus = async () => {
    const res = await fetch('/api/deploy/hf/status');
    const body = await res.json();
    if (!res.ok || !body.ok) {
      setDeployError(body.error || 'Could not read runtime status.');
      return;
    }
    setDeployResult((prev) => ({
      space_id: body.space_id,
      repo_url: body.repo_url,
      live_url: body.live_url,
      stage: body.stage,
      files_uploaded: prev?.files_uploaded ?? 9,
      secrets_injected: prev?.secrets_injected ?? [],
    }));
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Live 5-Check Self-Test Runner */}
        <div className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Automated 5-Check Self-Test</h2>
              <p className="mt-1 text-xs text-slate-500">
                Mirrors <span className="font-mono">scripts/self_test.py</span> live against this backend.
              </p>
            </div>
            <button
              type="button"
              disabled={runningTest}
              onClick={onRunSelfTest}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              {runningTest ? 'Running...' : 'Run Suite'}
            </button>
          </div>

          {!selfTest ? (
            <div className="mt-5 rounded-md border border-dashed border-slate-200 px-4 py-8 text-center text-xs text-slate-500">
              Click &ldquo;Run Suite&rdquo; to verify health, 1:1 lead binding, ≤ 25-word replies, idempotent payment deduction, and swarm learning.
            </div>
          ) : (
            <div className="mt-4 space-y-2">
              <div className={`text-xs font-semibold ${selfTest.all_passed ? 'text-emerald-700' : 'text-red-700'}`}>
                {selfTest.all_passed ? 'ALL 5 CHECKS PASSED' : 'ONE OR MORE CHECKS FAILED'}
              </div>
              <div className="divide-y divide-slate-100">
                {selfTest.checks.map((c) => (
                  <div key={c.name} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                    <div>
                      <div className="font-medium text-slate-900">{c.name}</div>
                      <div className="font-mono text-[11px] text-slate-500">{c.detail}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <span className={`font-mono font-semibold ${c.passed ? 'text-emerald-700' : 'text-red-700'}`}>
                        {c.passed ? 'PASS' : 'FAIL'}
                      </span>
                      <div className="font-mono text-[10px] text-slate-400 tabular">{c.ms}ms</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Hugging Face Space Deployment Guide */}
        <div className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Hugging Face Space Deployment</h2>
              <p className="mt-1 text-xs text-slate-500">
                Docker SDK on port <span className="font-mono">7860</span> with non-root user and automatic secret injection.
              </p>
            </div>
            <button
              type="button"
              disabled={!summary.payment.hf_token_set || deploying}
              onClick={handleDeployHf}
              className="rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {deploying ? 'Deploying...' : 'Deploy Now'}
            </button>
          </div>

          <div className="mt-4 space-y-2 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 py-2">
              <span className="font-mono text-slate-700">HF_TOKEN</span>
              <span className={summary.payment.hf_token_set ? 'font-medium text-emerald-700' : 'font-medium text-amber-700'}>
                {summary.payment.hf_token_set ? 'Detected in env' : 'Missing (add in Secrets)'}
              </span>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 py-2">
              <span className="font-mono text-slate-700">TELEGRAM_WALLET_ADDRESS</span>
              <span className={summary.payment.telegram_wallet_address_set ? 'font-medium text-emerald-700' : 'font-medium text-amber-700'}>
                {summary.payment.telegram_wallet_address_set ? 'Detected in env' : 'Missing'}
              </span>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 py-2">
              <span className="font-mono text-slate-700">HF_SPACE_ID</span>
              <span className={summary.payment.hf_space_id_set ? 'font-medium text-emerald-700' : 'text-slate-600'}>
                {summary.payment.hf_space_id_set ? 'Configured' : 'Auto (username/swarm-revenue)'}
              </span>
            </div>
          </div>

          {deployError && (
            <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {deployError}
            </div>
          )}

          {deployResult && (
            <div className="mt-3 space-y-2 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
              <div className="font-semibold">
                Space: <span className="font-mono">{deployResult.space_id}</span> · Stage: {deployResult.stage}
              </div>
              <div className="text-[11px]">
                Uploaded {deployResult.files_uploaded} files · Injected secrets:{' '}
                <span className="font-mono">{deployResult.secrets_injected.join(', ') || 'none'}</span>
              </div>
              <div className="flex flex-wrap gap-3 pt-1">
                <span className="font-mono text-[11px]">{deployResult.live_url}</span>
                <button
                  type="button"
                  onClick={handleCheckStatus}
                  className="font-medium underline underline-offset-2"
                >
                  Refresh Status
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Multi-File Repository Inspector */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Repository Files</h3>
            <p className="text-xs text-slate-500">Live read from the modular project workspace.</p>
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy File'}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4">
          <div className="border-b border-slate-200 bg-slate-50 p-2 lg:border-b-0 lg:border-r">
            {files.map((f) => (
              <button
                key={f.path}
                type="button"
                onClick={() => setActivePath(f.path)}
                className={`flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left font-mono text-xs transition-colors ${
                  activePath === f.path
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-200/60'
                }`}
              >
                <span className="truncate">{f.path}</span>
                <span className={`ml-2 shrink-0 text-[10px] tabular ${activePath === f.path ? 'text-slate-300' : 'text-slate-400'}`}>
                  {Math.max(1, Math.round(f.size / 1024))}k
                </span>
              </button>
            ))}
          </div>

          <div className="max-h-[520px] overflow-auto bg-white p-4 lg:col-span-3">
            <pre className="font-mono text-xs leading-relaxed text-slate-800">{content}</pre>
          </div>
        </div>
      </div>
    </div>
  );
}
