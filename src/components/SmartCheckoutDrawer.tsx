import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Gift,
  ShieldCheck,
  Sparkles,
  Star,
  X,
} from 'lucide-react';

interface RailInfo {
  id: string;
  label: string;
  available: boolean;
  statusNote: string;
  amountUsd: number;
  amountRwf: number;
  amountTon?: number;
  amountStars?: number;
  publicAddress?: string;
  memo?: string;
  deepLink?: string;
  checkoutUrl?: string;
  qrPayload?: string;
  options?: Array<{ label: string; usd: number; rwf: number; deepLink?: string }>;
}

interface CheckoutData {
  agentId: string;
  memo: string;
  title: string;
  regionCode: string;
  pppMultiplier: number;
  basePriceUsd: number;
  discountApplied: boolean;
  discountPct: number;
  finalPriceUsd: number;
  finalPriceRwf: number;
  tonAmount: number;
  starsAmount: number;
  fx: { rwfPerUsd: number; usdPerTon: number; source: string };
  countdownSeconds: number;
  watermarkedPreview: string;
  artifactUnlocked: boolean;
  vipUpsell: { label: string; priceUsd: number; priceRwf: number; deepLink?: string };
  referralUrl: string;
  rails: RailInfo[];
}

interface SmartCheckoutDrawerProps {
  agentId: string;
  title?: string;
  priceUsd?: number;
  embedded?: boolean;
  onClose?: () => void;
}

export function SmartCheckoutDrawer({
  agentId,
  title,
  priceUsd = 2.99,
  embedded = false,
  onClose,
}: SmartCheckoutDrawerProps) {
  const [bundle, setBundle] = useState<CheckoutData | null>(null);
  const [region, setRegion] = useState('RW');
  const [abandonedMin, setAbandonedMin] = useState(0);
  const [countdown, setCountdown] = useState(600);
  const [txHash, setTxHash] = useState('');
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [rating, setRating] = useState(0);
  const [csatSaved, setCsatSaved] = useState(false);

  const loadBundle = async (nextRegion = region, nextAbandoned = abandonedMin) => {
    const qs = new URLSearchParams({
      agent_id: agentId,
      title: title || 'Instant Verified Solution',
      price_usd: String(priceUsd),
      region: nextRegion,
      abandoned_min: String(nextAbandoned),
    });
    const res = await fetch(`/api/payments/6rails?${qs.toString()}`);
    const data = await res.json();
    if (data?.ok) {
      setBundle(data);
      setCountdown(data.countdownSeconds || 600);
    }
  };

  useEffect(() => {
    void loadBundle();
  }, [agentId, priceUsd]);

  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const copyText = (key: string, val: string) => {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopied(key);
    setTimeout(() => setCopied(null), 1800);
  };

  const handleVerifyHash = async () => {
    if (!txHash.trim()) return;
    setVerifying(true);
    setVerifyMsg(null);
    try {
      const res = await fetch('/api/payments/verify-tx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ txHash: txHash.trim() }),
      });
      const data = await res.json();
      setVerifyMsg(data.detail || (data.verified ? 'Verified on-chain!' : 'Not found yet.'));
    } catch {
      setVerifyMsg('Could not reach toncenter verifier right now.');
    } finally {
      setVerifying(false);
    }
  };

  const handleCsat = async (stars: number) => {
    setRating(stars);
    try {
      await fetch('/api/payments/csat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId, rating: stars }),
      });
      setCsatSaved(true);
    } catch {
      // ignore
    }
  };

  const mm = String(Math.floor(countdown / 60)).padStart(2, '0');
  const ss = String(countdown % 60).padStart(2, '0');

  return (
    <div
      className={
        embedded
          ? 'bg-white border border-slate-200 rounded-xl p-4 space-y-4'
          : 'fixed inset-0 z-50 bg-slate-900/40 flex justify-end'
      }
    >
      <div
        className={
          embedded
            ? 'space-y-4'
            : 'bg-white w-full max-w-lg h-full overflow-y-auto border-l border-slate-200 p-5 space-y-5'
        }
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
              6-Rail Live Checkout · {bundle?.memo || agentId}
            </p>
            <h3 className="text-base font-semibold text-slate-900 mt-0.5">
              {bundle?.title || title || 'Instant Verified Solution'}
            </h3>
          </div>
          {onClose && (
            <button
              onClick={onClose}
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg border border-slate-200"
              aria-label="Close checkout"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {!bundle ? (
          <p className="text-sm text-slate-500 py-6">Loading live FX rates and payment rails...</p>
        ) : (
          <>
            {/* Price summary + countdown + PPP region */}
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <span className="text-2xl font-semibold text-slate-900 tabular-nums">
                    ${bundle.finalPriceUsd.toFixed(2)}
                  </span>
                  <span className="ml-2 text-sm text-slate-600 tabular-nums">
                    ≈ {bundle.finalPriceRwf.toLocaleString('en-US')} RWF
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-mono text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                  <Clock className="w-3 h-3" /> {mm}:{ss}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  Live FX: 1 USD = {bundle.fx.rwfPerUsd} RWF · 1 TON = ${bundle.fx.usdPerTon} ({bundle.fx.source})
                </span>
                <div className="flex items-center gap-1.5">
                  <select
                    value={region}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRegion(val);
                      void loadBundle(val, abandonedMin);
                    }}
                    className="border border-slate-300 bg-white rounded px-2 py-0.5 text-xs text-slate-800"
                  >
                    <option value="RW">Rwanda PPP (0.7x)</option>
                    <option value="KE">Kenya PPP (0.7x)</option>
                    <option value="IN">India PPP (0.75x)</option>
                    <option value="US">Global / US (1.0x)</option>
                  </select>
                  {!bundle.discountApplied && (
                    <button
                      onClick={() => {
                        setAbandonedMin(3);
                        void loadBundle(region, 3);
                      }}
                      className="text-emerald-700 hover:underline font-medium"
                    >
                      Apply 30% Recovery
                    </button>
                  )}
                </div>
              </div>
              {bundle.discountApplied && (
                <div className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-2.5 py-1.5">
                  Fast-Action Recovery Active: {bundle.discountPct}% off unlocked (was ${bundle.basePriceUsd.toFixed(2)}).
                </div>
              )}
            </div>

            {/* Watermarked Proof Preview */}
            <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/70 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  Pay-After-Proof Watermarked Preview
                </span>
                {bundle.artifactUnlocked ? (
                  <a
                    href={`/api/payments/artifact?agent_id=${encodeURIComponent(bundle.agentId)}`}
                    className="inline-flex items-center gap-1 text-emerald-700 font-semibold hover:underline"
                  >
                    <Download className="w-3.5 h-3.5" /> Download Full Artifact
                  </a>
                ) : (
                  <span className="text-slate-500">Locked until 0 RWF remaining</span>
                )}
              </div>
              <pre className="text-[11px] font-mono text-slate-600 whitespace-pre-wrap leading-relaxed select-none">
                {bundle.watermarkedPreview}
              </pre>
            </div>

            {/* All 6 Payment Rails */}
            <div className="space-y-2.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Choose Payment Rail (6 Options)
              </p>
              {bundle.rails.map((rail) => (
                <div
                  key={rail.id}
                  className={`border rounded-lg p-3 space-y-2 ${
                    rail.available ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50/60 opacity-85'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-slate-900">{rail.label}</p>
                      <p className="text-xs text-slate-500">{rail.statusNote}</p>
                    </div>
                    <span
                      className={`text-[11px] font-mono px-2 py-0.5 rounded border ${
                        rail.available
                          ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                          : 'text-slate-500 bg-white border-slate-200'
                      }`}
                    >
                      {rail.available ? 'LIVE' : 'OPTIONAL'}
                    </span>
                  </div>

                  {rail.publicAddress && (
                    <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5">
                      <code className="text-[11px] font-mono text-slate-800 truncate flex-1">
                        {rail.publicAddress}
                      </code>
                      <button
                        onClick={() => copyText(rail.id, rail.publicAddress || '')}
                        className="text-xs text-slate-700 hover:text-slate-900 inline-flex items-center gap-1"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        {copied === rail.id ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  )}

                  {rail.deepLink && (
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={rail.deepLink}
                        className="inline-flex items-center gap-1.5 bg-slate-900 text-white text-xs font-medium px-3 py-1.5 rounded-lg hover:bg-slate-800"
                      >
                        Pay {rail.amountTon ? `${rail.amountTon} TON` : `$${rail.amountUsd.toFixed(2)}`}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      {rail.memo && (
                        <button
                          onClick={() => copyText(`${rail.id}_memo`, rail.memo || '')}
                          className="text-xs border border-slate-300 bg-white px-2.5 py-1.5 rounded-lg text-slate-700 hover:bg-slate-50"
                        >
                          Memo: <span className="font-mono">{rail.memo}</span>{' '}
                          {copied === `${rail.id}_memo` ? '✓' : ''}
                        </button>
                      )}
                    </div>
                  )}

                  {rail.checkoutUrl && (
                    <a
                      href={rail.checkoutUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 bg-slate-900 text-white text-xs font-medium px-3 py-1.5 rounded-lg hover:bg-slate-800"
                    >
                      Open Card Checkout <ExternalLink className="w-3 h-3" />
                    </a>
                  )}

                  {rail.options && (
                    <div className="flex flex-wrap gap-2">
                      {rail.options.map((opt) => (
                        <a
                          key={opt.label}
                          href={opt.deepLink || '#'}
                          className={`text-xs border rounded-lg px-2.5 py-1 font-medium ${
                            opt.deepLink
                              ? 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                              : 'border-slate-200 bg-slate-100 text-slate-400 pointer-events-none'
                          }`}
                        >
                          Tip {opt.label} ({opt.rwf.toLocaleString('en-US')} RWF)
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Real 3-Second On-Chain TX Hash Verifier */}
            <div className="border border-slate-200 rounded-lg p-3 space-y-2 bg-white">
              <p className="text-xs font-semibold text-slate-800">
                Verify TON Payment On-Chain (Real toncenter.com check)
              </p>
              <div className="flex gap-2">
                <input
                  value={txHash}
                  onChange={(e) => setTxHash(e.target.value)}
                  placeholder="Paste real TON transaction hash..."
                  className="flex-1 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono"
                />
                <button
                  onClick={() => void handleVerifyHash()}
                  disabled={verifying || !txHash.trim()}
                  className="bg-slate-900 text-white text-xs font-medium px-3 py-1.5 rounded-lg disabled:opacity-50"
                >
                  {verifying ? 'Checking...' : 'Verify'}
                </button>
              </div>
              {verifyMsg && <p className="text-xs text-slate-600">{verifyMsg}</p>}
            </div>

            {/* VIP Upsell + Viral Referral + CSAT */}
            <div className="grid grid-cols-1 gap-2.5 border-t border-slate-200 pt-3">
              <div className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                <div className="text-xs">
                  <p className="font-medium text-slate-900 inline-flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-amber-600" /> {bundle.vipUpsell.label}
                  </p>
                  <p className="text-slate-500">
                    ${bundle.vipUpsell.priceUsd.toFixed(2)} ({bundle.vipUpsell.priceRwf.toLocaleString('en-US')} RWF)
                  </p>
                </div>
                {bundle.vipUpsell.deepLink && (
                  <a
                    href={bundle.vipUpsell.deepLink}
                    className="text-xs font-medium border border-slate-300 bg-white px-2.5 py-1 rounded-lg text-slate-800 hover:bg-slate-100"
                  >
                    Upgrade
                  </a>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-xs">
                <span className="inline-flex items-center gap-1 text-slate-700 truncate">
                  <Gift className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  Referral: <code className="font-mono truncate">{bundle.referralUrl}</code>
                </span>
                <button
                  onClick={() => copyText('ref', bundle.referralUrl)}
                  className="text-slate-800 font-medium hover:underline shrink-0"
                >
                  {copied === 'ref' ? 'Copied' : 'Copy'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs text-slate-600 pt-1">
                <span>Rate this checkout experience:</span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <button
                      key={s}
                      onClick={() => void handleCsat(s)}
                      className="p-0.5 hover:scale-110 transition-transform"
                      aria-label={`Rate ${s} stars`}
                    >
                      <Star
                        className={`w-4 h-4 ${
                          s <= rating ? 'fill-amber-400 text-amber-500' : 'text-slate-300'
                        }`}
                      />
                    </button>
                  ))}
                  {csatSaved && (
                    <span className="ml-1 inline-flex items-center gap-0.5 text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Saved
                    </span>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
