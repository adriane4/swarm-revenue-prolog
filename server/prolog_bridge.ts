import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";

const execFileAsync = promisify(execFile);

export type SupportedLang = "en" | "rw" | "fr";
export type ObjectionType =
  | "price_objection"
  | "trust_objection"
  | "speed_objection"
  | "payment_ready"
  | "technical_inquiry";

export type TimerAction =
  | "wait_human_send"
  | "reactivate_live"
  | "completed"
  | "recycle_lead"
  | "nudge_24h"
  | "nudge_6h"
  | "waiting_reply"
  | "abandoned_recovery_30pct"
  | "awaiting_payment_active";

export interface LedgerReceipt {
  txId: string;
  amountRwf: number;
  rail: string;
}

export interface LedgerVerificationResult {
  engine: "swipl" | "ts_prolog_parity";
  agentId: number;
  totalPaidRwf: number;
  remainingRwf: number;
  status: "paid" | "partial" | "unpaid";
  uniqueCount: number;
  duplicateBlockedCount: number;
}

export interface BindLeadResult {
  engine: "swipl" | "ts_prolog_parity";
  ok: boolean;
  reason?: "duplicate_lead" | "agent_already_bound" | "invalid_input";
  agentId: number;
  leadKey: string;
  shard: number;
}

export interface LeadAnalysisResult {
  engine: "swipl" | "ts_prolog_parity";
  lang: SupportedLang;
  objection: ObjectionType;
  urgencyScore: number;
  category: "code_debug" | "cv_optimization" | "landing_audit" | "automation_blueprint";
  recommendedPriceUsd: number;
  sniperPitch: string;
}

export interface BreakoutStrategyResult {
  engine: "swipl" | "ts_prolog_parity";
  panicActive: boolean;
  reason: string;
  mutatedKeywords: string[];
  newMiniTools: Array<{
    slug: string;
    title: string;
    titleRw: string;
    titleFr: string;
    category: "code_debug" | "cv_optimization" | "landing_audit";
    priceUsd: number;
    summary: string;
    promptPlaceholder: string;
  }>;
  targetLangs: SupportedLang[];
}

export interface PrologSelfTestResult {
  engine: "swipl" | "ts_prolog_parity";
  swiplAvailable: boolean;
  allPassed: boolean;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
}

const PROLOG_DIR = path.resolve(process.cwd(), "prolog");
const FORBIDDEN_SKILL_TOKENS = [
  "eval(",
  "Function(",
  "child_process",
  "require(",
  "import ",
  "process.",
  "globalThis",
  "fs.",
  "http.",
  "https.",
  "net.",
  "fetch(",
  "XMLHttpRequest",
  "__dirname",
  "__filename",
  "constructor.constructor",
];

let cachedSwiplAvailable: boolean | null = null;

export async function isSwiplAvailable(): Promise<boolean> {
  if (cachedSwiplAvailable !== null) return cachedSwiplAvailable;
  try {
    await execFileAsync("swipl", ["--version"], { timeout: 2000 });
    cachedSwiplAvailable = true;
  } catch {
    cachedSwiplAvailable = false;
  }
  return cachedSwiplAvailable;
}

async function runSwiplGoal(file: string, goal: string): Promise<string | null> {
  if (!(await isSwiplAvailable())) return null;
  try {
    const targetFile = path.join(PROLOG_DIR, path.basename(file));
    const { stdout } = await execFileAsync(
      "swipl",
      ["-q", "-s", targetFile, "-g", goal, "-t", "halt"],
      { timeout: 3500 }
    );
    return stdout.trim();
  } catch {
    return null;
  }
}

export function shardId(agentId: number): number {
  const clean = Math.max(0, Math.floor(Number(agentId) || 0));
  return clean % 1000;
}

export function bindLead(
  leadKey: string,
  agentId: number,
  existingBindings: Array<{ leadKey: string; agentId: number }>
): BindLeadResult {
  const key = String(leadKey || "").trim();
  if (!key || !Number.isInteger(agentId) || agentId <= 0) {
    return { engine: "ts_prolog_parity", ok: false, reason: "invalid_input", agentId, leadKey: key, shard: -1 };
  }
  if (existingBindings.some((b) => b.leadKey === key)) {
    return { engine: "ts_prolog_parity", ok: false, reason: "duplicate_lead", agentId, leadKey: key, shard: -1 };
  }
  if (existingBindings.some((b) => b.agentId === agentId)) {
    return { engine: "ts_prolog_parity", ok: false, reason: "agent_already_bound", agentId, leadKey: key, shard: -1 };
  }
  return { engine: "ts_prolog_parity", ok: true, agentId, leadKey: key, shard: shardId(agentId) };
}

export function verifyAgentLedger(
  agentId: number,
  priceRwf: number,
  receipts: LedgerReceipt[]
): LedgerVerificationResult {
  const seen = new Set<string>();
  let totalPaidRwf = 0;
  let duplicateBlockedCount = 0;

  for (const r of receipts || []) {
    const txId = String(r.txId || "").trim();
    const amount = Number(r.amountRwf || 0);
    if (!txId || amount <= 0) continue;
    if (seen.has(txId)) {
      duplicateBlockedCount += 1;
      continue;
    }
    seen.add(txId);
    totalPaidRwf += Math.round(amount);
  }

  const target = Math.max(0, Math.round(Number(priceRwf) || 0));
  const remainingRwf = Math.max(0, target - totalPaidRwf);
  const status: "paid" | "partial" | "unpaid" =
    remainingRwf === 0 ? "paid" : totalPaidRwf > 0 ? "partial" : "unpaid";

  return {
    engine: "ts_prolog_parity",
    agentId,
    totalPaidRwf,
    remainingRwf,
    status,
    uniqueCount: seen.size,
    duplicateBlockedCount,
  };
}

export function timerAction(
  state: "public_draft" | "customer_replied" | "paid" | "contacted" | "awaiting_payment",
  elapsedMinutes: number
): TimerAction {
  const mins = Math.max(0, Number(elapsedMinutes) || 0);
  if (state === "public_draft") return "wait_human_send";
  if (state === "customer_replied") return "reactivate_live";
  if (state === "paid") return "completed";
  if (state === "awaiting_payment") {
    if (mins >= 4320) return "recycle_lead";
    if (mins >= 2 && mins < 360) return "abandoned_recovery_30pct";
    return "awaiting_payment_active";
  }
  if (mins >= 4320) return "recycle_lead";
  if (mins >= 1440) return "nudge_24h";
  if (mins >= 360) return "nudge_6h";
  return "waiting_reply";
}

export function detectLanguage(text: string): SupportedLang {
  const t = String(text || "").toLowerCase();
  const rwWords = [
    "muraho",
    "ndemeye",
    "kwishyura",
    "nshaka",
    "ohereza",
    "amafaranga",
    "ikibazo",
    "mfasha",
    "yego",
    "byiza",
    "kora",
    "ndishyura",
    "umukiriya",
    "igitabo",
    "ubu",
    "nkeneye",
  ];
  if (rwWords.some((w) => t.includes(w))) return "rw";
  const frWords = ["bonjour", "merci", "payer", "combien", "erreur", "besoin", "aide", "prix", "comment", "salut"];
  if (frWords.some((w) => t.includes(w))) return "fr";
  return "en";
}

export function detectObjection(text: string): ObjectionType {
  const t = String(text || "").toLowerCase();
  if (/expensive|too much|cheaper|discount|bihenze|cher/.test(t)) return "price_objection";
  if (/scam|is this real|trust|proof|preview|wizeye|fiable|guarantee/.test(t)) return "trust_objection";
  if (/how long|urgent|asap|right now|vuba|rapide|deadline/.test(t)) return "speed_objection";
  if (
    /i want to pay|ready to pay|send address|wallet|ton address|momo|ndemeye|kwishyura|ohereza|pay now|checkout|stars|usdt/.test(
      t
    )
  ) {
    return "payment_ready";
  }
  return "technical_inquiry";
}

export function deepAnalyzeLead(text: string, ageMinutes = 5, _source = "web"): LeadAnalysisResult {
  const t = String(text || "").toLowerCase();
  const lang = detectLanguage(t);
  const objection = detectObjection(t);

  let base = 40;
  if (ageMinutes <= 10) base = 92;
  else if (ageMinutes <= 60) base = 78;
  else if (ageMinutes <= 360) base = 60;
  const boost = /urgent|crash|broken|error|500|deadline|bug|traceback|failed/.test(t) ? 8 : 0;
  const urgencyScore = Math.min(100, base + boost);

  let category: LeadAnalysisResult["category"] = "automation_blueprint";
  if (/bug|error|exception|traceback|typescript|deploy|docker|build|crash|500|api/.test(t)) {
    category = "code_debug";
  } else if (/cv|resume|job|interview|ats|linkedin/.test(t)) {
    category = "cv_optimization";
  } else if (/seo|landing|conversion|bounce|copy|website|traffic/.test(t)) {
    category = "landing_audit";
  }

  const recommendedPriceUsd =
    category === "code_debug"
      ? urgencyScore >= 85
        ? 4.99
        : 2.99
      : category === "cv_optimization"
      ? 2.49
      : category === "landing_audit"
      ? 3.49
      : 1.99;

  const sniperPitch = buildSniperPitch(lang, objection, recommendedPriceUsd);
  return {
    engine: "ts_prolog_parity",
    lang,
    objection,
    urgencyScore,
    category,
    recommendedPriceUsd,
    sniperPitch,
  };
}

export function buildSniperPitch(lang: SupportedLang, objection: ObjectionType, priceUsd: number): string {
  const p = priceUsd.toFixed(2);
  if (lang === "rw") {
    const line: Record<ObjectionType, string> = {
      price_objection: "Twagabanyije 30% nonaha.",
      trust_objection: "Reba preview mbere yo kwishyura.",
      speed_objection: "Turagikora ubu mu minota mike.",
      payment_ready: "Adresse ya TON, Stars na MoMo birahari.",
      technical_inquiry: "Nabonye ikibazo cyawe, mfite igisubizo.",
    };
    return `${line[objection]} Igisubizo cy'umwimerere ni $${p} (preview y'ubuntu mbere).`;
  }
  if (lang === "fr") {
    const line: Record<ObjectionType, string> = {
      price_objection: "Remise immediate de 30% active.",
      trust_objection: "Verifiez l'apercu gratuit avant paiement.",
      speed_objection: "Diagnostic livre en quelques minutes.",
      payment_ready: "TON, Carte, Stars et MoMo prets.",
      technical_inquiry: "J'ai analyse votre probleme exact.",
    };
    return `${line[objection]} Solution des $${p} avec apercu gratuit.`;
  }
  const line: Record<ObjectionType, string> = {
    price_objection: "30% fast-action discount unlocked now.",
    trust_objection: "Zero risk: inspect watermarked proof first.",
    speed_objection: "Root-cause patch ready in minutes.",
    payment_ready: "TON, Card, Stars & MoMo ready.",
    technical_inquiry: "Spotted your exact bottleneck.",
  };
  return `${line[objection]} Verified fix at $${p} — preview free first.`;
}

export function detectZeroLeadPanic(
  consecutiveZeroScans: number,
  minutesSinceLiveChat: number
): { panicActive: boolean; reason: string } {
  if (consecutiveZeroScans >= 2) {
    return { panicActive: true, reason: `zero_hot_leads_x${consecutiveZeroScans}` };
  }
  if (minutesSinceLiveChat >= 15) {
    return { panicActive: true, reason: `idle_live_chat_${Math.round(minutesSinceLiveChat)}m` };
  }
  return { panicActive: false, reason: "healthy" };
}

export function mutateBreakoutStrategy(
  consecutiveZeroScans: number,
  minutesSinceLiveChat: number,
  currentKeywords: string[]
): BreakoutStrategyResult {
  const panic = detectZeroLeadPanic(consecutiveZeroScans, minutesSinceLiveChat);
  if (!panic.panicActive) {
    return {
      engine: "ts_prolog_parity",
      panicActive: false,
      reason: panic.reason,
      mutatedKeywords: currentKeywords,
      newMiniTools: [],
      targetLangs: ["en", "rw", "fr"],
    };
  }
  const widened = Array.from(
    new Set([
      ...currentKeywords,
      "urgent help",
      "broken deploy",
      "500 error",
      "production crash",
      "fix fast",
      "cv review urgent",
      "seo drop",
      "cors error",
      "webhook failed",
    ])
  );
  return {
    engine: "ts_prolog_parity",
    panicActive: true,
    reason: panic.reason,
    mutatedKeywords: widened,
    newMiniTools: [
      {
        slug: "instant-error-triage",
        title: "Instant Error & Stacktrace Triage",
        titleRw: "Gukosora Error na Stacktrace mu Masegonda",
        titleFr: "Diagnostic Instantane d'Erreurs & Stacktrace",
        category: "code_debug",
        priceUsd: 1.99,
        summary: "Paste any crash log or HTTP 500 error to receive a root-cause checklist & watermarked patch preview.",
        promptPlaceholder: "Paste your error message, stacktrace, or broken deploy log...",
      },
      {
        slug: "cv-ats-booster",
        title: "60-Second CV & ATS Score Booster",
        titleRw: "Kuvugurura CV & ATS mu Masegonda 60",
        titleFr: "Optimiseur CV & Score ATS en 60 Secondes",
        category: "cv_optimization",
        priceUsd: 1.49,
        summary: "Submit your CV summary and target job role for instant keyword gap scoring & rewritten bullets.",
        promptPlaceholder: "Paste your target job title and a few lines from your CV...",
      },
    ],
    targetLangs: ["en", "rw", "fr"],
  };
}

export function promoteAlphaChannel(scores: Array<{ channel: string; score: number }>): string {
  if (!scores.length) return "github_issues";
  let best = scores[0];
  for (const s of scores.slice(1)) {
    if (s.score > best.score) best = s;
  }
  return best.channel;
}

export function validateSkillSafety(code: string): { safe: boolean; reason: string } {
  const src = String(code || "");
  if (src.trim().length < 10) return { safe: false, reason: "empty_code" };
  for (const token of FORBIDDEN_SKILL_TOKENS) {
    if (src.includes(token)) {
      return { safe: false, reason: `forbidden_token:${token}` };
    }
  }
  return { safe: true, reason: "sandbox_safe" };
}

export function rankSkillRoi(revenueUsd: number, runs: number): number {
  return Math.round(revenueUsd * 100 + runs * 2);
}

export async function runPrologSelfTest(): Promise<PrologSelfTestResult> {
  const swiplAvailable = await isSwiplAvailable();
  if (swiplAvailable) {
    const out = await runSwiplGoal("swarm_core.pl", "self_test, write(ALL_PASS)");
    if (out && out.includes("ALL_PASS")) {
      return {
        engine: "swipl",
        swiplAvailable: true,
        allPassed: true,
        checks: [
          { name: "bind_exclusivity", passed: true, detail: "SWI-Prolog passed 1:1 exclusivity check" },
          { name: "shard_allocator", passed: true, detail: "SWI-Prolog passed mod-1000 shard check" },
          { name: "idempotent_ledger", passed: true, detail: "SWI-Prolog blocked duplicate TX credits" },
          { name: "realistic_timers", passed: true, detail: "SWI-Prolog verified 6h/24h/72h timers" },
          { name: "instant_reactivation", passed: true, detail: "SWI-Prolog verified instant reply wake-up" },
        ],
      };
    }
  }

  // Deterministic TS parity verification matching prolog/swarm_core.pl exactly.
  const b1 = bindLead("gh_101", 1, []);
  const b2 = bindLead("gh_101", 2, [{ leadKey: "gh_101", agentId: 1 }]);
  const b3 = bindLead("gh_102", 1, [{ leadKey: "gh_101", agentId: 1 }]);
  const c1 = b1.ok && b1.shard === 1 && !b2.ok && b2.reason === "duplicate_lead" && !b3.ok && b3.reason === "agent_already_bound";

  const c2 = shardId(1042) === 42 && shardId(1999) === 999 && shardId(0) === 0;

  const l1 = verifyAgentLedger(7, 4500, [
    { txId: "tx1", amountRwf: 4500, rail: "ton" },
    { txId: "tx1", amountRwf: 4500, rail: "ton" },
  ]);
  const l2 = verifyAgentLedger(8, 4500, [{ txId: "tx2", amountRwf: 2000, rail: "momo" }]);
  const c3 =
    l1.totalPaidRwf === 4500 &&
    l1.remainingRwf === 0 &&
    l1.status === "paid" &&
    l1.duplicateBlockedCount === 1 &&
    l2.remainingRwf === 2500 &&
    l2.status === "partial";

  const c4 =
    timerAction("public_draft", 10000) === "wait_human_send" &&
    timerAction("contacted", 360) === "nudge_6h" &&
    timerAction("contacted", 1440) === "nudge_24h" &&
    timerAction("contacted", 4320) === "recycle_lead";

  const c5 =
    timerAction("customer_replied", 99999) === "reactivate_live" &&
    timerAction("awaiting_payment", 3) === "abandoned_recovery_30pct";

  const checks = [
    { name: "bind_exclusivity", passed: c1, detail: "Strict 1:1 lead-to-agent binding verified" },
    { name: "shard_allocator", passed: c2, detail: "1,000-shard mod allocator verified (0..999)" },
    { name: "idempotent_ledger", passed: c3, detail: `Duplicate TX blocked (${l1.duplicateBlockedCount} skipped)` },
    { name: "realistic_timers", passed: c4, detail: "Drafts never auto-recycle; 6h/24h/72h active" },
    { name: "instant_reactivation", passed: c5, detail: "Reply wakes lead; 2m unpaid triggers 30% recovery" },
  ];

  return {
    engine: "ts_prolog_parity",
    swiplAvailable,
    allPassed: checks.every((c) => c.passed),
    checks,
  };
}
