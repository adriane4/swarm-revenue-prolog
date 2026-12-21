import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import 'dotenv/config';
import {
  bindLead as prologBindLead,
  verifyAgentLedger as prologVerifyLedger,
  timerAction as prologTimerAction,
  deepAnalyzeLead as prologDeepAnalyze,
  runPrologSelfTest,
} from './server/prolog_bridge.js';
import {
  generateSmartReply,
  generateWhisperReplies,
  getLlmProviderStatus,
} from './server/llm_router.js';
import { runGlobalLiveRadar } from './server/live_radar.js';
import {
  loadDynamicSkills,
  generateAndTestSkill,
  runExistingSkill,
} from './server/self_coding_vm.js';
import {
  buildSixRailCheckout,
  buildUnlockedArtifactText,
  getLiveFxRates,
  verifyTonTxHash,
} from './server/payments_6rails.js';
import { liveHub } from './server/live_service_sse.js';
import { automationDaemon } from './server/automation_daemon.js';
import { handleTelegramWebhookModular, sendTelegramStarsInvoice } from './server/webhooks_telegram.js';

const geminiApiKey = process.env.GEMINI_API_KEY?.trim() || '';
const aiClient = geminiApiKey
  ? new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = process.cwd();
const SHARDS_DIR = path.join(ROOT_DIR, 'shards');
const STATE_FILE = path.join(SHARDS_DIR, 'swarm_state.json');
const LEDGER_FILE = path.join(SHARDS_DIR, 'ledger.jsonl');

// Strict allowlist of inspectable repository files (prevents path traversal)
const REPO_FILES = [
  'prolog/swarm_core.pl',
  'prolog/psychology_closer.pl',
  'prolog/breakout_evolution.pl',
  'prolog/self_coder_rules.pl',
  'server/prolog_bridge.ts',
  'server/llm_router.ts',
  'server/live_radar.ts',
  'server/automation_daemon.ts',
  'server/live_service_sse.ts',
  'server/payments_6rails.ts',
  'server/self_coding_vm.ts',
  'server/webhooks_telegram.ts',
  'prolog/agent_engine.pl',
  'prolog/human_reply.pl',
  'prolog/payment_ledger.pl',
  'prolog/telemetry_admin.pl',
  'prolog/server.pl',
  'app.py',
  'Dockerfile',
  'render.yaml',
  'fly.toml',
  'docker-compose.yml',
  'DEPLOY_FREE.md',
  'requirements.txt',
  'scripts/deploy_hf.py',
  'scripts/self_test.py',
  'README.md',
  '.env.example',
] as const;

type AgentState = 'awaiting_reply' | 'awaiting_payment' | 'paid_complete' | 'recycled' | 'unpaid_timeout';
type Language = 'en' | 'rw' | 'fr' | 'mixed';
type PaymentChannel = 'mtn_momo' | 'telegram_wallet';

interface LeadAnalysis {
  language: Language;
  layer_1_surface_pain: number;
  layer_2_emotional_financial_pain: number;
  layer_3_inaction_cost_rwf: number;
  layer_3_offer_price_rwf: number;
  layer_3_value_multiplier: number;
  layer_4_immediate_relief_dopamine: number;
  layer_5_urgency_signal: number;
  composite_score: number;
}

interface AgentRecord {
  agent_id: number;
  customer_id: string;
  shard_id: number;
  state: AgentState;
  language: Language;
  offer_id: string;
  offer_title: string;
  target_quota_rwf: number;
  amount_paid_rwf: number;
  remaining_rwf: number;
  nudged: boolean;
  pain_score: number;
  last_activity_ts: number;
  lead_text: string;
  delivery_status: 'locked' | 'unlocked';
  contact_channel?: 'public_draft' | 'direct_live';
  outreach_sent_at?: number | null;
  follow_up_stage?: 'waiting_outreach' | 'sent' | 'nudge_1' | 'nudge_2' | 'reactivated' | 'recycled';
  nudge_count?: number;
  messages?: ChatMessage[];
}

interface ChatMessage {
  role: 'customer' | 'agent';
  text: string;
  ts: number;
  source?: 'gemini_helium' | 'built_in_rules_free' | 'deterministic_rule_zero_cost';
  include_ton_checkout?: boolean;
}

interface MicroOffer {
  offer_id: string;
  title: string;
  hook_template: string;
  price_rwf: number;
  language: Language;
  created_by: 'seed' | 'invention';
}

interface StrategyWeight {
  strategy_id: string;
  weight: number;
  wins: number;
  label: string;
}

interface LearnedPattern {
  pattern_id: string;
  pain_tag: string;
  winning_hook: string;
  confidence: number;
  timestamp: number;
}

interface LedgerTx {
  tx_reference: string;
  agent_id: number;
  customer_id: string;
  payment_channel: PaymentChannel;
  amount_rwf: number;
  mode: 'sandbox_ready' | 'ton_live' | 'live_enforced';
  timestamp: number;
}

type LeadSource = 'hacker_news' | 'stackoverflow' | 'github_issues' | 'dev_to' | 'stackexchange' | 'reddit';

interface DiscoveredLead {
  lead_id: string;
  source: LeadSource;
  title: string;
  snippet: string;
  author: string;
  source_url: string;
  query: string;
  created_at: number;
  analysis: LeadAnalysis;
  offer_id: string;
  offer_title: string;
  bound_agent_id: number | null;
  draft_reply: string;
  outreach_sent_at?: number | null;
}

interface ChannelStat {
  source: LeadSource;
  label: string;
  scans: number;
  leads_found: number;
  live_24h: number;
  high_intent: number;
  avg_score: number;
  outreach_sent: number;
  conversions: number;
  win_score: number;
  last_scan_at: number | null;
  last_error: string | null;
}

interface QueryStat {
  query: string;
  scans: number;
  leads_found: number;
  live_24h: number;
  high_intent: number;
  avg_score: number;
  outreach_sent: number;
  origin: 'seed' | 'discovered';
  win_score: number;
  last_used_at: number | null;
}

interface AutopilotState {
  enabled: boolean;
  interval_sec: number;
  cycles_completed: number;
  last_cycle_at: number | null;
  last_query: string;
  last_sites?: string[];
  last_summary: string;
  last_new_leads: number;
  last_live_24h?: number;
  last_auto_bound: number;
  last_nudged: number;
  last_recycled: number;
  last_ton_found: number;
  last_discovered_query?: string | null;
  running: boolean;
}

interface SwarmState {
  target_agents: number;
  shard_count: number;
  kill_switch_active: boolean;
  interactions: number;
  cache_hits: number;
  llm_fallbacks: number;
  circuit_breaker: {
    state: 'closed' | 'open';
    reason: string;
  };
  agents: AgentRecord[];
  offers: MicroOffer[];
  strategy_weights: StrategyWeight[];
  patterns: LearnedPattern[];
  ledger: LedgerTx[];
  discovered_leads?: DiscoveredLead[];
  autopilot?: AutopilotState;
  learned_channels?: ChannelStat[];
  learned_queries?: QueryStat[];
  reply_cache: Record<string, string>;
  last_bootstrapped_at: number;
}

function ensureDir() {
  if (!fs.existsSync(SHARDS_DIR)) {
    fs.mkdirSync(SHARDS_DIR, { recursive: true });
  }
}

function buildSeedState(): SwarmState {
  const now = Date.now();
  const offers: MicroOffer[] = [
    {
      offer_id: 'offer_cv_fix',
      title: '2-Min CV & Job Pitch Polish',
      hook_template: 'Need faster interview replies? Grab a 2-line preview, full polish 300 RWF.',
      price_rwf: 300,
      language: 'en',
      created_by: 'seed',
    },
    {
      offer_id: 'offer_momo_tracker',
      title: 'Instant Daily Cashflow Sheet',
      hook_template: 'Kubika neza amafaranga buri munsi: template ako kanya kuri 200 RWF.',
      price_rwf: 200,
      language: 'rw',
      created_by: 'seed',
    },
    {
      offer_id: 'offer_whatsapp_script',
      title: '3-Message Sales Closer Script',
      hook_template: 'Gagnez 2h par jour : 3 messages courts qui convertissent, 400 RWF.',
      price_rwf: 400,
      language: 'fr',
      created_by: 'seed',
    },
    {
      offer_id: 'offer_bug_triage',
      title: 'Fast Error & Stacktrace Fix Card',
      hook_template: 'Fix that crash before clients churn. Root-cause checklist: 500 RWF.',
      price_rwf: 500,
      language: 'en',
      created_by: 'seed',
    },
    {
      offer_id: 'offer_caption_pack',
      title: 'Local Market Promo Hook Pack',
      hook_template: 'Abakiriya bareba ntibagure? Fata imigambo 10 ikurura abaguzi kuri 100 RWF.',
      price_rwf: 100,
      language: 'rw',
      created_by: 'seed',
    },
  ];

  return {
    target_agents: 1_000_000,
    shard_count: 1000,
    kill_switch_active: false,
    interactions: 0,
    cache_hits: 0,
    llm_fallbacks: 0,
    circuit_breaker: { state: 'closed', reason: 'nominal' },
    agents: [],
    offers,
    strategy_weights: [
      { strategy_id: 'free_preview_hook', weight: 1.0, wins: 0, label: '15–20% Instant Free Preview' },
      { strategy_id: 'linguistic_mirror', weight: 1.0, wins: 0, label: 'Linguistic & Slang Mirroring' },
      { strategy_id: 'pain_cost_anchor', weight: 1.0, wins: 0, label: 'Cost of Inaction Anchor' },
      { strategy_id: 'urgency_timer_nudge', weight: 1.0, wins: 0, label: '10–15m Timer Follow-Up' },
    ],
    patterns: [],
    ledger: [],
    reply_cache: {},
    last_bootstrapped_at: now,
  };
}

let state: SwarmState = loadState();

function loadState(): SwarmState {
  ensureDir();
  if (fs.existsSync(STATE_FILE)) {
    try {
      const raw = fs.readFileSync(STATE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as SwarmState;
      if (parsed && Array.isArray(parsed.agents)) {
        return parsed;
      }
    } catch {
      // Fallback to clean seed state if file corrupted
    }
  }
  const seed = buildSeedState();
  saveState(seed);
  return seed;
}

function saveState(next: SwarmState = state) {
  ensureDir();
  const tmp = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf-8');
  fs.renameSync(tmp, STATE_FILE);
}

function appendLedger(tx: LedgerTx) {
  ensureDir();
  fs.appendFileSync(LEDGER_FILE, `${JSON.stringify(tx)}\n`, 'utf-8');
}

function credentialReadiness() {
  const momoKey = Boolean(process.env.MOMO_API_KEY?.trim());
  const momoSub = Boolean(process.env.MOMO_SUBSCRIPTION_KEY?.trim());
  const momoUid = Boolean(process.env.MOMO_USER_ID?.trim());
  const momoEnv = process.env.MOMO_ENV?.trim() || 'sandbox';
  const tgAddr = Boolean(process.env.TELEGRAM_WALLET_ADDRESS?.trim());
  const tgBot = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());
  const hfToken = Boolean(process.env.HF_TOKEN?.trim());
  const hfSpaceId = Boolean(process.env.HF_SPACE_ID?.trim());
  const githubToken = Boolean(
    process.env.GITHUB_TOKEN?.trim() ||
    process.env.GH_TOKEN?.trim() ||
    process.env.GITHUB_PAT?.trim()
  );
  const mode: 'sandbox_ready' | 'ton_live' | 'live_enforced' =
    momoKey && tgAddr ? 'live_enforced' : tgAddr ? 'ton_live' : 'sandbox_ready';

  return {
    mode,
    momo_api_key_set: momoKey,
    momo_subscription_key_set: momoSub,
    momo_user_id_set: momoUid,
    momo_env: momoEnv,
    telegram_wallet_address_set: tgAddr,
    telegram_bot_token_set: tgBot,
    hf_token_set: hfToken,
    hf_space_id_set: hfSpaceId,
    github_token_set: githubToken,
  };
}

function countHits(lower: string, terms: string[]): number {
  return terms.reduce((acc, term) => (lower.includes(term) ? acc + 1 : acc), 0);
}

function detectLanguage(text: string, hint?: string): Language {
  if (hint && hint !== 'auto' && ['en', 'rw', 'fr', 'mixed'].includes(hint)) {
    return hint as Language;
  }
  const lower = text.toLowerCase();
  const rwHits = countHits(lower, [
    'amafaranga', 'ndashaka', 'nshaka', 'ndemeye', 'kwishyura', 'nonaha', 'ohereza',
    'rwose', 'murakoze', 'urakoze', 'abakiriya', 'bite', 'yihuse', 'uyu munsi', 'muri',
    'birimo', 'sobanura', 'igiciro', 'angahe', 'ikibazo', 'ndabura', 'ndagura', 'nishyuye',
    'nohereje', 'yizera', 'ukuri',
  ]);
  const frHits = countHits(lower, ['besoin', 'bonjour', 'argent', 'urgent', 'merci', 'temps', 'clients', 'vite', 'apercu', 'payer', 'acheter', 'adresse', 'combien', 'prix', 'contenu']);
  const mixHits = countHits(lower, ['momo', 'bro', 'plz', 'kwa', 'gusa', 'fast']);

  if (mixHits >= 2 && (rwHits >= 1 || frHits >= 1 || lower.includes('rwf'))) return 'mixed';
  if (rwHits >= 1) return 'rw';
  if (frHits >= 1) return 'fr';
  return 'en';
}

const DOMAIN_PLAYBOOKS: Array<{
  id: string;
  offer_id: string;
  title: string;
  price_rwf: number;
  language: Language;
  keywords: string[];
  hook_template: string;
}> = [
  {
    id: 'ai_ml_training',
    offer_id: 'offer_ai_nogpu',
    title: 'No-GPU / Low-Cost AI Model Starter Kit',
    price_rwf: 350,
    language: 'en',
    keywords: ['gpu', 'train', 'model', 'llm', 'ml', 'pytorch', 'tensorflow', 'dataset', 'fine-tune', 'finetune', 'neural', 'ai model', 'colab', 'rag'],
    hook_template: 'Train without a GPU using free Colab/quantized steps. Full starter kit: 350 RWF.',
  },
  {
    id: 'bug_triage',
    offer_id: 'offer_bug_triage',
    title: 'Fast Error & Stacktrace Fix Card',
    price_rwf: 500,
    language: 'en',
    keywords: ['error', 'bug', 'crash', 'exception', 'broken', 'fail', 'debug', 'stacktrace', 'docker', 'deploy', 'timeout', '500', '404'],
    hook_template: 'Fix that crash before clients churn. Root-cause checklist: 500 RWF.',
  },
  {
    id: 'cv_job',
    offer_id: 'offer_cv_fix',
    title: '2-Min CV & Job Pitch Polish',
    price_rwf: 300,
    language: 'en',
    keywords: ['cv', 'resume', 'job', 'interview', 'hire', 'hiring', 'salary', 'career', 'linkedin', 'recruiter'],
    hook_template: 'Need faster interview replies? Grab a 2-line preview, full polish 300 RWF.',
  },
  {
    id: 'cashflow_finance',
    offer_id: 'offer_momo_tracker',
    title: 'Instant Daily Cashflow & Invoice Sheet',
    price_rwf: 200,
    language: 'en',
    keywords: ['amafaranga', 'money', 'cash', 'cashflow', 'invoice', 'billing', 'tax', 'budget', 'payment', 'momo', 'accounting', 'expense', 'freelance'],
    hook_template: 'Track cashflow and overdue invoices fast. Instant template: 200 RWF.',
  },
  {
    id: 'sales_marketing',
    offer_id: 'offer_whatsapp_script',
    title: '3-Message Sales Closer Script',
    price_rwf: 400,
    language: 'en',
    keywords: ['clients', 'sales', 'customer', 'customers', 'abakiriya', 'whatsapp', 'marketing', 'leads', 'convert', 'growth', 'outreach', 'pricing'],
    hook_template: 'Convert hesitant leads in 3 short messages. Proven closer script: 400 RWF.',
  },
  {
    id: 'learning_productivity',
    offer_id: 'offer_learn_blueprint',
    title: 'Fast Learning & Automation Blueprint',
    price_rwf: 250,
    language: 'en',
    keywords: ['learn', 'tutor', 'study', 'notes', 'memory', 'focus', 'workflow', 'automate', 'automation', 'productivity', 'remember'],
    hook_template: 'Retain key steps 2x faster with this 1-page action sheet: 250 RWF.',
  },
  {
    id: 'security_auth',
    offer_id: 'offer_app_security',
    title: 'Web App Security & Anti-Hack Audit Kit',
    price_rwf: 400,
    language: 'en',
    keywords: ['security', 'securing', 'hack', 'hacking', 'attack', 'attacks', 'auth', 'xss', 'csrf', 'vulnerability', 'firewall', 'owasp', 'secret'],
    hook_template: 'Lock down auth, headers, and API risks fast. Security checklist: 400 RWF.',
  },
  {
    id: 'web_app_build',
    offer_id: 'offer_web_launch',
    title: 'Quick Launch App & API Checklist',
    price_rwf: 350,
    language: 'en',
    keywords: ['website', 'landing', 'seo', 'frontend', 'backend', 'api', 'react', 'python', 'node', 'postgres', 'database', 'host', 'hosting', 'saas', 'gateway', 'stripe', 'projects', 'accounts'],
    hook_template: 'Ship your app cleanly without missed config. Launch checklist: 350 RWF.',
  },
];

function extractTopicPhrase(text: string): string {
  const cleaned = text
    .replace(/^(ask hn|show hn|tell hn|launch hn|improve hn)\s*:\s*/i, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[^\w\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const stop = new Set([
    'how', 'do', 'i', 'my', 'the', 'a', 'an', 'to', 'for', 'of', 'in', 'on', 'with', 'from',
    'is', 'are', 'can', 'need', 'help', 'what', 'why', 'this', 'that', 'you', 'your', 'any',
    'best', 'get', 'make', 'anyone', 'else', 'shoud', 'should', 'would', 'could', 'most',
    'some', 'these', 'those', 'now', 'today', 'days', 'about', 'here', 'there', 'facing',
    'world', 'im', 'ive', 'am', 'be', 'been', 'will', 'just', 'like', 'all', 'out',
  ]);
  const words = cleaned.split(' ').filter((w) => w.length > 2 && !stop.has(w.toLowerCase()));
  return (words.slice(0, 4).join(' ') || 'Quick Problem Fix').trim();
}

function isHelpSeekingPost(text: string): boolean {
  const lower = text.toLowerCase();
  const blockedPatterns = [
    'improve hn:',
    'hide all ',
    'tell hn: thank',
    'show hn:',
    'most pressing',
    'facing the world',
    'should software',
    'shoud software',
    'unpopular opinion',
    'poll:',
    'what do you think about',
    'whats your favorite',
    "what's your favorite",
    'tell hn: experiment',
  ];
  if (blockedPatterns.some((p) => lower.includes(p))) {
    return false;
  }

  const intentSignals = [
    'how do i',
    'how can i',
    'how are you',
    'how to ',
    'help me',
    'need help',
    'need a ',
    'looking for',
    'recommend',
    'advise me',
    'stuck',
    'losing track',
    'worried about',
    'struggling',
    'best payment',
    'i have built',
    'i am building',
    'not sure how',
    'cant figure',
    "can't figure",
    'error',
    'crash',
    'bug',
    'failed',
    'broken',
    'amafaranga',
    'ikibazo',
    'nshaka',
    'ndabura',
    'besoin',
    'comment puis-je',
    'aidez',
  ];
  return intentSignals.some((s) => lower.includes(s));
}

function pickOffer(rawText: string, lang: Language): MicroOffer {
  const lower = rawText.toLowerCase();
  let bestPlaybook = null as (typeof DOMAIN_PLAYBOOKS)[number] | null;
  let bestHits = 0;

  for (const pb of DOMAIN_PLAYBOOKS) {
    const hits = pb.keywords.reduce((acc, kw) => (lower.includes(kw) ? acc + 1 : acc), 0);
    if (hits > bestHits) {
      bestHits = hits;
      bestPlaybook = pb;
    }
  }

  if (bestPlaybook && bestHits >= 1) {
    let existing = state.offers.find((o) => o.offer_id === bestPlaybook!.offer_id);
    if (!existing) {
      existing = {
        offer_id: bestPlaybook.offer_id,
        title: bestPlaybook.title,
        hook_template: bestPlaybook.hook_template,
        price_rwf: bestPlaybook.price_rwf,
        language: lang === 'rw' || lang === 'fr' ? lang : bestPlaybook.language,
        created_by: 'invention',
      };
      state.offers.unshift(existing);
    }
    return existing;
  }

  // Fallback: auto-invent a tailored micro-offer from the customer's exact topic!
  const topic = extractTopicPhrase(rawText);
  const slug = topic.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24) || 'custom';
  const inventedId = `offer_auto_${slug}`;
  let existing = state.offers.find((o) => o.offer_id === inventedId);
  if (!existing) {
    existing = {
      offer_id: inventedId,
      title: `Action Kit: ${topic}`,
      hook_template:
        lang === 'rw'
          ? `Igisubizo cyihuse kuri ${topic}: reba 15% y'ubuntu, byose kuri 250 RWF.`
          : lang === 'fr'
          ? `Guide rapide sur ${topic} : apercu 15% gratuit, kit complet 300 RWF.`
          : `Step-by-step fix for ${topic}: 15% preview free, full kit 300 RWF.`,
      price_rwf: lang === 'rw' ? 250 : 300,
      language: lang,
      created_by: 'invention',
    };
    state.offers.unshift(existing);
    state.patterns.unshift({
      pattern_id: `pat_auto_${slug}`,
      pain_tag: 'auto_invention',
      winning_hook: existing.hook_template,
      confidence: 0.82,
      timestamp: Date.now(),
    });
  }
  return existing;
}

function analyzeLead(leadText: string, preferredLang?: string): { analysis: LeadAnalysis; offer: MicroOffer } {
  const lower = leadText.toLowerCase();
  const language = detectLanguage(leadText, preferredLang);
  const offer = pickOffer(leadText, language);

  const complaintPenalty =
    lower.startsWith('improve hn:') || lower.includes('hide all ') || lower.startsWith('tell hn: thank') ? 26 : 0;
  const helpBonus = isHelpSeekingPost(leadText) ? 14 : 0;

  const surfaceHits = countHits(lower, ['stuck', 'broken', 'error', 'slow', 'no sales', 'need', 'help', 'how do i', 'bura', 'besoin', 'probl', 'ignored', 'train', 'scratch', 'without']);
  const emoHits = countHits(lower, ['losing', 'loss', 'late', 'deadline', 'rent', 'debt', 'stress', 'clients', 'churn', 'peur', 'amafaranga', 'disappearing', 'no gpu', 'struggling']);
  const costHits = countHits(lower, ['client', 'contract', 'job', 'interview', 'launch', 'daily', 'business', 'revenue', 'sales', 'model', 'invoice', 'production']);
  const reliefHits = countHits(lower, ['fast', 'today', 'now', 'instant', 'quick', 'ako kanya', 'vite', 'maintenant', 'fix', 'template', 'yihuse', 'guide', 'starter', 'steps']);
  const urgencyHits = countHits(lower, ['urgent', 'today', 'tonight', 'asap', 'now', 'deadline', 'nonaha', 'immediate', 'vite', 'uyu munsi', 'ask hn:', 'how do i']);

  const layer1 = Math.max(15, Math.min(98, 42 + surfaceHits * 12 + helpBonus - complaintPenalty));
  const layer2 = Math.max(15, Math.min(99, 40 + emoHits * 14 + (helpBonus > 0 ? 6 : 0) - complaintPenalty));
  const inactionCost = 2500 + costHits * 3500;
  const layer4 = Math.max(15, Math.min(98, 48 + reliefHits * 11 + helpBonus - Math.round(complaintPenalty * 0.5)));
  const layer5 = Math.max(10, Math.min(100, 36 + urgencyHits * 14 + helpBonus - complaintPenalty));
  const composite = Math.max(10, Math.min(100, Math.round(0.24 * layer1 + 0.26 * layer2 + 0.22 * layer4 + 0.28 * layer5)));

  return {
    offer,
    analysis: {
      language,
      layer_1_surface_pain: layer1,
      layer_2_emotional_financial_pain: layer2,
      layer_3_inaction_cost_rwf: inactionCost,
      layer_3_offer_price_rwf: offer.price_rwf,
      layer_3_value_multiplier: Math.round(inactionCost / Math.max(1, offer.price_rwf)),
      layer_4_immediate_relief_dopamine: layer4,
      layer_5_urgency_signal: layer5,
      composite_score: composite,
    },
  };
}

function clampWords(text: string, maxWords: number): { reply: string; wordCount: number } {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const clamped = words.slice(0, maxWords);
  return { reply: clamped.join(' '), wordCount: clamped.length };
}

interface FxRates {
  rwf_per_usd: number;
  eur_per_usd: number;
  kes_per_usd: number;
  ugx_per_usd: number;
  usd_per_ton: number;
  updated_at: number;
  live: boolean;
}

let fxCache: FxRates = {
  rwf_per_usd: 1480,
  eur_per_usd: 0.935,
  kes_per_usd: 130,
  ugx_per_usd: 4100,
  usd_per_ton: 0.76,
  updated_at: 0,
  live: false,
};

async function refreshFxRates(force = false): Promise<FxRates> {
  const ageMs = Date.now() - fxCache.updated_at;
  if (!force && fxCache.live && ageMs < 15 * 60_000) {
    return fxCache;
  }
  let gotAny = false;
  try {
    const cgRes = await fetch(
      'https://api.coingecko.com/api/v3/simple/price?ids=the-open-network&vs_currencies=usd',
      { headers: { 'User-Agent': 'SwarmLedgerFX/1.0' }, signal: AbortSignal.timeout(8000) },
    );
    if (cgRes.ok) {
      const cg = (await cgRes.json()) as { 'the-open-network'?: { usd?: number } };
      const tonUsd = Number(cg?.['the-open-network']?.usd || 0);
      if (tonUsd > 0.05 && tonUsd < 1000) {
        fxCache.usd_per_ton = tonUsd;
        gotAny = true;
      }
    }
  } catch {
    // Keep previous cached TON rate
  }
  try {
    const erRes = await fetch('https://open.er-api.com/v6/latest/USD', {
      headers: { 'User-Agent': 'SwarmLedgerFX/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (erRes.ok) {
      const er = (await erRes.json()) as { rates?: Record<string, number> };
      const r = er.rates || {};
      if (r.RWF && r.RWF > 100) fxCache.rwf_per_usd = r.RWF;
      if (r.EUR && r.EUR > 0.1) fxCache.eur_per_usd = r.EUR;
      if (r.KES && r.KES > 10) fxCache.kes_per_usd = r.KES;
      if (r.UGX && r.UGX > 100) fxCache.ugx_per_usd = r.UGX;
      gotAny = true;
    }
  } catch {
    // Keep previous cached fiat rates
  }
  if (gotAny) {
    fxCache.updated_at = Date.now();
    fxCache.live = true;
  }
  return fxCache;
}

function convertPrice(priceRwf: number) {
  const safeRwf = Math.max(0, Number(priceRwf) || 0);
  const usdRaw = safeRwf / Math.max(1, fxCache.rwf_per_usd);
  const usd = Math.round(usdRaw * 100) / 100;
  const eur = Math.round(usdRaw * fxCache.eur_per_usd * 100) / 100;
  const kes = Math.round(usdRaw * fxCache.kes_per_usd);
  const ugx = Math.round(usdRaw * fxCache.ugx_per_usd);
  const ton = Math.round((usdRaw / Math.max(0.05, fxCache.usd_per_ton)) * 1000) / 1000;
  const nanoton = Math.max(1_000_000, Math.round(ton * 1e9));
  return {
    rwf: safeRwf,
    usd,
    eur,
    kes,
    ugx,
    ton,
    nanoton,
    display_usd: `$${usd.toFixed(2)}`,
    display_eur: `€${eur.toFixed(2)}`,
    display_rwf: `${safeRwf.toLocaleString('en-US')} RWF`,
    display_kes: `${kes.toLocaleString('en-US')} KES`,
    display_ugx: `${ugx.toLocaleString('en-US')} UGX`,
    display_ton: `${ton} TON`,
    fx_live: fxCache.live,
    rates_updated_at: fxCache.updated_at,
  };
}

function buildPublicTonCheckout(agentId: number | null, priceRwf: number) {
  const address = process.env.TELEGRAM_WALLET_ADDRESS?.trim() || '';
  const prices = convertPrice(priceRwf);
  const memo = agentId ? `AGENT-${agentId}` : 'SWARM-PAY';
  const tonDeeplink = address
    ? `ton://transfer/${address}?amount=${prices.nanoton}&text=${encodeURIComponent(memo)}`
    : null;
  return {
    configured: Boolean(address),
    public_ton_address: address || null,
    memo,
    ton_deeplink: tonDeeplink,
    prices,
  };
}

function buildDeliveryKit(offerId: string, offerTitle: string, leadText: string): string[] {
  if (offerId === 'offer_ai_nogpu') {
    return [
      '1. Start on free compute: Google Colab T4 / Kaggle 30h weekly GPU or CPU-friendly quantized GGUF models (llama.cpp / Ollama).',
      '2. Pick a tiny base model first (SmolLM2-135M, Qwen2.5-0.5B, or TinyLlama) instead of training billions of params from scratch.',
      '3. Clean your dataset to 1,000-5,000 deduplicated JSONL prompt/response pairs before running a single epoch.',
      '4. Use LoRA / QLoRA (rank 8-16, lr=2e-4, max 3 epochs) and save checkpoints after every 100 steps.',
      '5. Evaluate on 50 held-out test prompts before scaling dataset size or deploying.',
    ];
  }
  if (offerId === 'offer_app_security') {
    return [
      '1. Lock all API secrets in server-side env vars only; scan git history for leaked keys.',
      '2. Add Helmet/CSP security headers, strict CORS allowlists, and rate limiting on auth/write routes.',
      '3. Validate every incoming payload with schema checks and enforce parameterized DB queries.',
      '4. Enforce auth + ownership checks on every private endpoint before returning or updating data.',
      '5. Block SSRF by allowlisting outbound API hosts and rejecting private IP targets.',
    ];
  }
  if (offerId === 'offer_web_launch') {
    return [
      '1. Confirm health endpoint (/health), dynamic PORT binding, and clean production build.',
      '2. Wire real payment rails with idempotent reference checks and clear USD/local currency quotes.',
      '3. Verify env vars exist in production host without committing secrets to git.',
      '4. Add error boundaries, request timeouts, and clear fallback states on external API calls.',
      '5. Test one full customer flow end-to-end before announcing publicly.',
    ];
  }
  if (offerId === 'offer_bug_triage') {
    return [
      '1. Reproduce the exact error deterministically and capture full stacktrace + failing input.',
      '2. Isolate the latest dependency, env var, or migration change immediately before failure.',
      '3. Add timeouts/retry guards with exponential backoff for transient HTML/5xx server errors.',
      '4. Wrap migrations in idempotent transactions and log the exact failing step without secrets.',
      '5. Add a targeted regression test verifying the fix stays green.',
    ];
  }
  if (offerId === 'offer_momo_tracker') {
    return [
      '1. Track 4 columns daily: Date | Source/Client | In (USD/RWF) | Out (USD/RWF) | Balance.',
      '2. Tag every pending invoice with a unique payment memo (e.g. AGENT-12) and due date.',
      '3. Reconcile received mobile money / TON transfers once per day to prevent missed credits.',
      '4. Separate business cash from personal spending immediately upon payout.',
      '5. Review top 3 overdue clients every Friday with a 1-line polite reminder.',
    ];
  }
  if (offerId === 'offer_cv_fix') {
    return [
      '1. Lead your summary with 1 concrete metric + core stack/domain (max 2 lines).',
      '2. Rewrite every bullet as: Action Verb + What You Built + Measurable Result.',
      '3. Remove multi-column tables and icons that break ATS resume parsers.',
      '4. Match 6-8 exact keywords from the job post naturally inside your top experience.',
      '5. Send a 3-sentence pitch highlighting one relevant win directly to the hiring lead.',
    ];
  }
  const cleanTopic = extractTopicPhrase(leadText || offerTitle);
  return [
    `1. Clarify the exact bottleneck blocking "${cleanTopic}" in one measurable sentence.`,
    '2. Cut scope to the smallest working solution you can ship and test today.',
    '3. Verify outputs against 3 real examples before investing extra time.',
    '4. Automate the single most repetitive manual step first.',
    '5. Measure before/after outcome in hours saved or revenue unlocked.',
  ];
}

function buildSniperReply(message: string, langHint: string | undefined, priceRwf: number, preview: string) {
  const language = detectLanguage(message, langHint);
  const cleanPreview = preview.trim().split(/\s+/).slice(0, 6).join(' ') || 'Step 1 preview';
  const prices = convertPrice(priceRwf);
  const cacheKey = `${language}:${priceRwf}:${prices.display_usd}:${cleanPreview.toLowerCase()}:${message.trim().toLowerCase()}`;

  let raw = state.reply_cache[cacheKey];
  let source: string;
  if (raw) {
    source = 'cache_zero_cost';
    state.cache_hits += 1;
  } else {
    if (language === 'rw') {
      raw = `Byumvikanye! 15% y'ubuntu: ${cleanPreview}. Byose ni ${prices.rwf} RWF (${prices.display_usd} / ${prices.ton} TON). Ushaka kubifata nonaha?`;
    } else if (language === 'fr') {
      raw = `Compris. Apercu 15% : ${cleanPreview}. Kit complet : ${prices.display_usd} (${prices.ton} TON / ${prices.rwf} RWF). Je debloque ?`;
    } else if (language === 'mixed') {
      raw = `Got you! 15% preview: ${cleanPreview}. Full fix: ${prices.display_usd} (${prices.rwf} RWF / ${prices.ton} TON). Unlock now?`;
    } else {
      raw = `Got it. Free 15% preview: ${cleanPreview}. Full kit: ${prices.display_usd} (${prices.ton} TON / ${prices.rwf} RWF). Want it?`;
    }
    state.reply_cache[cacheKey] = raw;
    state.cache_hits += 1;
    source = 'deterministic_rule_zero_cost';
  }

  const { reply, wordCount } = clampWords(raw, 25);
  saveState();
  return {
    reply,
    word_count: wordCount,
    within_limit: wordCount <= 25,
    language,
    source,
    prices,
    circuit_breaker: state.circuit_breaker,
    compute_cost_usd: 0,
  };
}

function maybeRunFastLearnCycle() {
  if (state.interactions % 10 !== 0) return;
  const top = [...state.strategy_weights].sort((a, b) => b.weight - a.weight)[0];
  if (!top) return;
  const patId = `pat_cycle_${state.interactions}`;
  state.patterns.unshift({
    pattern_id: patId,
    pain_tag: 'fast_cycle',
    winning_hook: `Auto-promoted ${top.strategy_id} (weight ${top.weight.toFixed(2)}) at interaction ${state.interactions}.`,
    confidence: Math.min(0.97, 0.72 + top.weight * 0.1),
    timestamp: Date.now(),
  });
}

function buildSummary() {
  const payment = credentialReadiness();
  const totalRemaining = state.agents.reduce((sum, a) => sum + a.remaining_rwf, 0);
  const totalRevenue = state.ledger.reduce((sum, tx) => sum + tx.amount_rwf, 0);
  const paidComplete = state.agents.filter((a) => a.state === 'paid_complete' && a.remaining_rwf === 0).length;
  const totalReplyOps = state.cache_hits + state.llm_fallbacks;
  const cacheRatio = totalReplyOps > 0 ? Math.round((state.cache_hits / totalReplyOps) * 100) : 100;

  return {
    target_agents: state.target_agents,
    active_agents: state.agents.length,
    verified_complete_agents: paidComplete,
    shards_configured: state.shard_count,
    total_remaining_rwf: totalRemaining,
    total_revenue_rwf: totalRevenue,
    compute_cost_usd: 0,
    cache_first_pct: cacheRatio,
    interactions: state.interactions,
    kill_switch_active: state.kill_switch_active,
    payment,
    cache: {
      cache_hits: state.cache_hits,
      llm_fallbacks: state.llm_fallbacks,
    },
    circuit_breaker: state.circuit_breaker,
  };
}

function buildShardHealth() {
  // 100 buckets representing shards 0..999 (10 shards per bucket)
  const buckets = Array.from({ length: 100 }, (_, i) => ({
    bucket: i,
    range: `${i * 10}–${i * 10 + 9}`,
    active: 0,
    complete: 0,
    pending_rwf: 0,
    status: 'idle' as 'idle' | 'active' | 'complete' | 'timeout',
  }));
  for (const agent of state.agents) {
    const idx = Math.floor((agent.shard_id % 1000) / 10);
    const b = buckets[idx];
    b.active += 1;
    b.pending_rwf += agent.remaining_rwf;
    if (agent.state === 'paid_complete') b.complete += 1;
    if (agent.state === 'unpaid_timeout' || agent.state === 'recycled') b.status = 'timeout';
    else if (b.complete === b.active && b.active > 0) b.status = 'complete';
    else b.status = 'active';
  }
  return buckets;
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      engine: 'swi-prolog-mirror',
      prolog_files_present: fs.existsSync(path.join(ROOT_DIR, 'prolog', 'server.pl')),
      summary: buildSummary(),
    });
  });

  app.get('/ping', (_req, res) => {
    res.json({ pong: true, timestamp: Date.now() });
  });

  const defaultAutopilot: AutopilotState = {
    enabled: true,
    interval_sec: 180,
    cycles_completed: 0,
    last_cycle_at: null,
    last_query: 'Ask HN how do I',
    last_summary: 'Ready to start live cycle.',
    last_new_leads: 0,
    last_auto_bound: 0,
    last_nudged: 0,
    last_recycled: 0,
    last_ton_found: 0,
    running: false,
  };

  if (!state.autopilot) {
    state.autopilot = defaultAutopilot;
  }

  app.get('/api/telemetry', (_req, res) => {
    res.json({
      summary: buildSummary(),
      agents: state.agents,
      offers: state.offers,
      patterns: state.patterns,
      strategy_weights: state.strategy_weights,
      ledger: state.ledger,
      discovered_leads: state.discovered_leads || [],
      autopilot: state.autopilot || defaultAutopilot,
      learned_channels: state.learned_channels || [],
      learned_queries: state.learned_queries || [],
      fx: fxCache,
      public_ton_address: process.env.TELEGRAM_WALLET_ADDRESS?.trim() || null,
      shards: buildShardHealth(),
    });
  });

  app.get('/api/fx', async (_req, res) => {
    const rates = await refreshFxRates(false);
    res.json({ ok: true, rates });
  });

  app.get('/api/public/payment-info', async (req, res) => {
    await refreshFxRates(false);
    const agentId = req.query.agent_id ? Number(req.query.agent_id) : null;
    const priceRwf = req.query.price_rwf ? Number(req.query.price_rwf) : 350;
    const checkout = buildPublicTonCheckout(agentId, priceRwf);
    res.json({ ok: true, ...checkout, rates: fxCache });
  });

  app.get('/api/public/order-status', (req, res) => {
    const agentId = Number(req.query.agent_id || 0);
    const agent = state.agents.find((a) => a.agent_id === agentId);
    if (!agent) {
      res.status(404).json({ ok: false, error: 'Order reference not found.' });
      return;
    }
    const checkout = buildPublicTonCheckout(agent.agent_id, agent.remaining_rwf || agent.target_quota_rwf);
    res.json({
      ok: true,
      agent_id: agent.agent_id,
      reference_memo: `AGENT-${agent.agent_id}`,
      state: agent.state,
      offer_title: agent.offer_title,
      delivery_status: agent.delivery_status,
      target_quota_rwf: agent.target_quota_rwf,
      amount_paid_rwf: agent.amount_paid_rwf,
      remaining_rwf: agent.remaining_rwf,
      prices: convertPrice(agent.target_quota_rwf),
      remaining_prices: convertPrice(agent.remaining_rwf),
      public_ton_address: checkout.public_ton_address,
      ton_deeplink: checkout.ton_deeplink,
      delivery_kit:
        agent.delivery_status === 'unlocked'
          ? buildDeliveryKit(agent.offer_id, agent.offer_title, agent.lead_text)
          : null,
      messages: agent.messages || [],
      ai_chat_enabled: Boolean(aiClient),
    });
  });

  function detectPaymentIntent(text: string): boolean {
    const l = text.toLowerCase();
    return [
      'want to pay', 'ready to pay', 'how do i pay', 'send wallet', 'ton address',
      'buy now', 'purchase', 'i agree', 'agree to', 'checkout', 'invoice',
      'kwishyura', 'ndemeye', 'ndagura', 'ohereza', 'adresse', 'payer', 'acheter',
      'deal', 'yes send', 'ok send', 'unlock now', 'i paid', 'already paid', 'nishyuye',
    ].some((k) => l.includes(k));
  }

  async function generateAiCustomerReply(
    agent: AgentRecord,
    customerMessage: string,
  ): Promise<{
    reply: string;
    source: 'gemini_helium' | 'deterministic_rule_zero_cost';
    payment_intent: boolean;
    include_ton_checkout: boolean;
    checkout: ReturnType<typeof buildPublicTonCheckout>;
    ai_error?: string;
  }> {
    await refreshFxRates(false);
    const checkout = buildPublicTonCheckout(agent.agent_id, agent.remaining_rwf || agent.target_quota_rwf);
    const paymentIntent = detectPaymentIntent(customerMessage);
    const kitPreview = buildDeliveryKit(agent.offer_id, agent.offer_title, agent.lead_text).slice(0, 1)[0];
    const lang = detectLanguage(customerMessage, agent.language);
    agent.language = lang;

    const historyLines = (agent.messages || [])
      .slice(-8)
      .map((m) => `${m.role === 'customer' ? 'Customer' : 'Agent'}: ${m.text}`)
      .join('\n');

    if (!aiClient) {
      throw new Error('GEMINI_API_KEY is not configured on the server.');
    }

    const systemInstruction = [
      'You are a concise, honest, helpful 1:1 sales & support agent for a micro-solution service.',
      `Always reply in the customer's language (${lang === 'rw' ? 'Kinyarwanda' : lang === 'fr' ? 'French' : lang === 'mixed' ? 'natural Kinyarwanda/English mix' : 'English'}).`,
      'Keep replies short, warm, clear, and trustworthy (2-4 short sentences max, plain text, no markdown headers).',
      `Customer problem: ${agent.lead_text}`,
      `Matched solution: ${agent.offer_title}`,
      `Free 15% preview step (you may share freely): ${kitPreview}`,
      `Exact live price: ${checkout.prices.display_usd} USD | ${checkout.prices.display_ton} | ${checkout.prices.display_rwf} | ${checkout.prices.display_eur} | ${checkout.prices.display_kes} | ${checkout.prices.display_ugx}`,
      `Payment status: ${agent.delivery_status} (remaining: ${agent.remaining_rwf} RWF)`,
      checkout.configured
        ? `Public TON receiving address: ${checkout.public_ton_address} | Required memo: ${checkout.memo}`
        : 'TON receiving wallet is currently not configured.',
      'Honesty rules: Never promise fake refunds, fake human phone calls, or unverified results. Explain clearly that the customer receives the 5-step actionable starter kit unlocked automatically on this page right after TON blockchain confirmation with memo ' + checkout.memo + '.',
      'If the customer agrees to pay, asks how to pay, or asks for the wallet address, clearly give them the exact USD/TON amount, the public TON address, and the exact required memo ' + checkout.memo + '.',
      'If the customer asks about details, explain what the 5-step kit covers clearly and ask politely if they want the payment details.',
    ].join('\n');

    const promptInput = historyLines
      ? `Conversation so far:\n${historyLines}\n\nLatest customer message: ${customerMessage}`
      : `Customer message: ${customerMessage}`;

    const interaction = await aiClient.interactions.create({
      model: 'gemini-helium',
      input: promptInput,
      system_instruction: systemInstruction,
      store: false,
    });

    const reply = (interaction.output_text || '').trim();
    if (!reply) {
      throw new Error('Gemini returned an empty reply.');
    }

    const replyMentionsPay = paymentIntent || /ton|memo|agent-\d+|wallet|address|kwishyura/i.test(reply);
    if (paymentIntent && agent.delivery_status === 'locked') {
      agent.state = 'awaiting_payment';
    }

    return {
      reply,
      source: 'gemini_helium',
      payment_intent: paymentIntent,
      include_ton_checkout: replyMentionsPay && agent.delivery_status === 'locked',
      checkout,
    };
  }

  function generateFreeSalesReply(
    agent: AgentRecord,
    customerMessage: string,
    checkout: ReturnType<typeof buildPublicTonCheckout>,
  ): {
    reply: string;
    source: 'built_in_rules_free';
    payment_intent: boolean;
    include_ton_checkout: boolean;
  } {
    const l = customerMessage.toLowerCase();
    const detected = detectLanguage(customerMessage, 'auto');
    const lang: Language = detected === 'en' && agent.language !== 'en' && !/\b(the|what|how|why|is|can|please|send|want|pay)\b/i.test(l)
      ? agent.language
      : detected;
    const kit = buildDeliveryKit(agent.offer_id, agent.offer_title, agent.lead_text);
    const step1 = kit[0] || '';
    const p = checkout.prices;
    const payIntent = detectPaymentIntent(customerMessage);
    const asksPaid = ['i paid', 'already paid', 'sent it', 'transfer done', 'nishyuye', 'nohereje', 'payé'].some((k) => l.includes(k));
    const asksDetails = ['include', 'detail', 'what do i get', 'steps', 'preview', 'inside', 'how does it work', 'explain', 'birimo', 'ibiki', 'sobanura', 'contenu', 'détail'].some((k) => l.includes(k));
    const asksTrust = ['legit', 'scam', 'trust', 'safe', 'refund', 'expensive', 'too much', 'discount', 'real', 'yizera', 'ukuri', 'menshi', 'arnaque', 'cher'].some((k) => l.includes(k));
    const asksPrice = ['price', 'cost', 'how much', 'dollar', 'usd', 'rwf', 'eur', 'kes', 'ugx', 'ton', 'angahe', 'igiciro', 'prix', 'combien'].some((k) => l.includes(k));

    let reply = '';
    let includeTon = false;

    if (asksPaid) {
      includeTon = agent.delivery_status === 'locked';
      reply =
        lang === 'rw'
          ? `Urakoze! Kanda buto "I Paid — Check & Unlock" hano hepfo. Sistemu irasuzuma kuri TON blockchain ihita ifungura "${agent.offer_title}" nibona memo ${checkout.memo}.`
          : lang === 'fr'
          ? `Merci ! Cliquez sur "I Paid — Check & Unlock" ci-dessous. Le systeme verifie sur TON blockchain et debloque "${agent.offer_title}" des reception du memo ${checkout.memo}.`
          : `Thanks! Click "I Paid — Check & Unlock" below. As soon as TON confirms your transfer with memo ${checkout.memo}, your full "${agent.offer_title}" unlocks right here.`;
    } else if (asksDetails && !payIntent) {
      reply =
        lang === 'rw'
          ? `"${agent.offer_title}" ikubiyemo intambwe 5 zifatika zo gukemura ikibazo cyawe ako kanya. Intambwe ya 1 y'ubuntu: ${step1} Ushaka gufungura intambwe 4 zisigaye kuri ${p.display_usd} (${p.display_rwf} / ${p.display_ton})? Andika "ndemeye kwishyura".`
          : `"${agent.offer_title}" gives you 5 practical, ready-to-apply steps tailored to your issue. Free Step 1 preview: ${step1} Steps 2–5 cover concrete execution, checks, and scaling. Want me to send the TON payment details (${p.display_usd} / ${p.display_ton})?`;
    } else if (payIntent) {
      includeTon = agent.delivery_status === 'locked';
      if (agent.delivery_status === 'locked') agent.state = 'awaiting_payment';
      if (checkout.configured && checkout.public_ton_address) {
        reply =
          lang === 'rw'
            ? `Byiza cyane! Dore uko wishyura "${agent.offer_title}": ohereza ${p.display_ton} (${p.display_usd} / ${p.display_rwf}) kuri TON address: ${checkout.public_ton_address} | Memo igomba kujyamo: ${checkout.memo}. Umaze kohereza kanda "I Paid — Check & Unlock".`
            : lang === 'fr'
            ? `Parfait ! Pour debloquer "${agent.offer_title}", envoyez ${p.display_ton} (${p.display_usd} / ${p.display_eur}) a l'adresse TON : ${checkout.public_ton_address} | Memo requis : ${checkout.memo}. Cliquez ensuite sur "I Paid — Check & Unlock".`
            : `Great! To unlock "${agent.offer_title}", send ${p.display_ton} (${p.display_usd} / ${p.display_rwf}) to our public TON address: ${checkout.public_ton_address} with required memo: ${checkout.memo}. Then click "I Paid — Check & Unlock" below.`;
      } else {
        reply = `Ready to unlock "${agent.offer_title}" (${p.display_usd} / ${p.display_rwf}) with memo ${checkout.memo}. TON receiving address is not set yet.`;
      }
    } else if (asksTrust) {
      includeTon = true;
      reply =
        lang === 'rw'
          ? `Icyizere ni ngombwa: nta subscription ihari, ni ${p.display_usd} (${p.display_rwf} / ${p.display_ton}) gusa rimwe. Ubanza kubona intambwe ya mbere y'ubuntu: "${step1}". Byose bifunguka ako kanya hano umaze kwishyura na memo ${checkout.memo}.`
          : `Fair question — no subscription, just a one-time ${p.display_usd} (${p.display_ton} / ${p.display_rwf}). Here is Step 1 free right now: ${step1} The remaining 4 actionable steps unlock automatically here once TON confirms memo ${checkout.memo}.`;
    } else if (asksPrice) {
      includeTon = true;
      reply =
        lang === 'rw'
          ? `Igiciro cya "${agent.offer_title}" (rimwe gusa): ${p.display_usd} | ${p.display_ton} | ${p.display_rwf} | ${p.display_eur} | ${p.display_kes} | ${p.display_ugx}. Vuga "ndemeye kwishyura" nguhe address ya TON na memo ${checkout.memo}.`
          : `One-time price for "${agent.offer_title}": ${p.display_usd} | ${p.display_ton} | ${p.display_rwf} | ${p.display_eur} | ${p.display_kes} | ${p.display_ugx}. Say "I agree to pay" to get the public TON address and memo ${checkout.memo}.`;
    } else {
      reply =
        lang === 'rw'
          ? `Ndabyumvise! Kuri "${agent.offer_title}", dore inama y'ibanze y'ubuntu: ${step1} Ushobora kumbaza ibisobanuro birambuye, igiciro mu madorari/RWF, cyangwa ukavuga "ndemeye kwishyura" (${p.display_usd} / ${p.display_ton}).`
          : `Got it! For "${agent.offer_title}", here is a quick free start: ${step1} Ask me what is included, check prices in USD/RWF/TON, or say "I agree to pay" to unlock all 5 steps for ${p.display_usd} (${p.display_ton}).`;
    }

    return {
      reply,
      source: 'built_in_rules_free',
      payment_intent: payIntent,
      include_ton_checkout: includeTon && agent.delivery_status === 'locked',
    };
  }

  app.post('/api/public/chat', async (req, res) => {
    if (state.kill_switch_active) {
      res.status(503).json({ ok: false, error: 'Service temporarily paused.' });
      return;
    }
    const agentId = Number(req.body?.agent_id || 0);
    const message = String(req.body?.message || '').trim().slice(0, 600);
    if (!agentId || !message) {
      res.status(400).json({ ok: false, error: 'agent_id and message are required.' });
      return;
    }
    const agent = state.agents.find((a) => a.agent_id === agentId);
    if (!agent) {
      res.status(404).json({ ok: false, error: 'Order/agent reference not found.' });
      return;
    }

    // Auto-reactivate if customer writes back later!
    if (agent.state === 'recycled' || agent.state === 'unpaid_timeout') {
      agent.state = agent.amount_paid_rwf >= agent.target_quota_rwf ? 'paid_complete' : 'awaiting_reply';
      agent.follow_up_stage = 'reactivated';
    }
    agent.contact_channel = 'direct_live';
    agent.outreach_sent_at = agent.outreach_sent_at || Date.now();
    agent.last_activity_ts = Date.now();
    if (!Array.isArray(agent.messages)) agent.messages = [];
    agent.messages.push({ role: 'customer', text: message, ts: Date.now() });
    agent.messages = agent.messages.slice(-24);

    await refreshFxRates(false);
    const checkout = buildPublicTonCheckout(agent.agent_id, agent.remaining_rwf || agent.target_quota_rwf);
    let reply = '';
    let source: 'gemini_helium' | 'built_in_rules_free' = 'built_in_rules_free';
    let paymentIntent = detectPaymentIntent(message);
    let includeTonCheckout = false;
    let geminiStatus = 'active';

    try {
      const result = await generateAiCustomerReply(agent, message);
      reply = result.reply;
      source = 'gemini_helium';
      paymentIntent = result.payment_intent;
      includeTonCheckout = result.include_ton_checkout;
      state.llm_fallbacks += 1;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      geminiStatus = /403|free tier is not available|PERMISSION_DENIED/i.test(errMsg)
        ? 'billing_required_403'
        : /429|RESOURCE_EXHAUSTED/i.test(errMsg)
        ? 'quota_429'
        : 'unavailable';
      // Transparently fall back to the $0 built-in multi-turn intent responder
      const fallback = generateFreeSalesReply(agent, message, checkout);
      reply = fallback.reply;
      source = fallback.source;
      paymentIntent = fallback.payment_intent;
      includeTonCheckout = fallback.include_ton_checkout;
      state.cache_hits += 1;
    }

    agent.messages.push({
      role: 'agent',
      text: reply,
      ts: Date.now(),
      source,
      include_ton_checkout: includeTonCheckout,
    });
    agent.messages = agent.messages.slice(-24);
    state.interactions += 1;
    saveState();

    res.json({
      ok: true,
      agent_id: agent.agent_id,
      state: agent.state,
      delivery_status: agent.delivery_status,
      reply,
      source,
      gemini_status: geminiStatus,
      payment_intent: paymentIntent,
      include_ton_checkout: includeTonCheckout,
      public_ton_address: checkout.public_ton_address,
      memo: checkout.memo,
      ton_deeplink: checkout.ton_deeplink,
      prices: checkout.prices,
      messages: agent.messages,
    });
  });

  app.post('/api/bootstrap', (_req, res) => {
    state = buildSeedState();
    saveState();
    res.json({
      bootstrapped: true,
      offers_loaded: state.offers.length,
      strategies_loaded: state.strategy_weights.length,
      total_logical_agents: state.target_agents,
      shard_count: state.shard_count,
    });
  });

  app.post('/api/analyze', (req, res) => {
    const leadText = String(req.body?.lead_text || '').trim();
    const language = typeof req.body?.language === 'string' ? req.body.language : 'auto';
    if (!leadText) {
      res.status(400).json({ error: 'lead_text is required' });
      return;
    }
    const { analysis, offer } = analyzeLead(leadText, language);
    res.json({ analysis, recommended_offer_id: offer.offer_id, offer });
  });

  app.post('/api/bind', (req, res) => {
    if (state.kill_switch_active) {
      res.status(409).json({ error: 'Kill-switch is active. Disable it before binding new leads.' });
      return;
    }
    const customerId = String(req.body?.customer_id || `cust_${Date.now().toString().slice(-6)}`).trim();
    const leadText = String(req.body?.lead_text || '').trim();
    const language = typeof req.body?.language === 'string' ? req.body.language : 'auto';
    if (!leadText) {
      res.status(400).json({ error: 'lead_text is required' });
      return;
    }

    const { analysis, offer } = analyzeLead(leadText, language);
    const maxId = state.agents.reduce((max, a) => Math.max(max, a.agent_id), 0);
    const agentId = maxId + 1;
    const shardId = agentId % state.shard_count;

    const record: AgentRecord = {
      agent_id: agentId,
      customer_id: customerId,
      shard_id: shardId,
      state: 'awaiting_reply',
      language: analysis.language,
      offer_id: offer.offer_id,
      offer_title: offer.title,
      target_quota_rwf: offer.price_rwf,
      amount_paid_rwf: 0,
      remaining_rwf: offer.price_rwf,
      nudged: false,
      pain_score: analysis.composite_score,
      last_activity_ts: Date.now(),
      lead_text: leadText,
      delivery_status: 'locked',
    };

    state.agents.unshift(record);
    state.interactions += 1;
    maybeRunFastLearnCycle();
    saveState();

    res.json({
      agent_id: agentId,
      customer_id: customerId,
      shard_id: shardId,
      state: record.state,
      offer_id: offer.offer_id,
      offer_title: offer.title,
      target_quota_rwf: offer.price_rwf,
      remaining_rwf: offer.price_rwf,
      analysis,
    });
  });

  app.post('/api/reply', (req, res) => {
    const message = String(req.body?.message || '').trim();
    if (!message) {
      res.status(400).json({ error: 'message is required' });
      return;
    }
    const language = typeof req.body?.language === 'string' ? req.body.language : 'auto';
    const priceRaw = Number(req.body?.price_rwf ?? 300);
    const priceRwf = Number.isFinite(priceRaw) ? Math.max(100, Math.min(500, Math.round(priceRaw))) : 300;
    const preview = String(req.body?.preview || '15% starter outline');
    res.json(buildSniperReply(message, language, priceRwf, preview));
  });

  app.post('/api/circuit-breaker', (req, res) => {
    const action = req.body?.action === 'trip' ? 'trip' : 'reset';
    const reason = String(req.body?.reason || (action === 'trip' ? 'HTTP 429 rate limit' : 'nominal'));
    state.circuit_breaker = {
      state: action === 'trip' ? 'open' : 'closed',
      reason,
    };
    saveState();
    res.json(state.circuit_breaker);
  });

  app.post('/api/payment/verify', (req, res) => {
    const agentId = Number(req.body?.agent_id);
    const channel: PaymentChannel = req.body?.channel === 'telegram_wallet' ? 'telegram_wallet' : 'mtn_momo';
    const txReference = String(req.body?.tx_reference || '').trim();
    const amountRwf = Math.round(Number(req.body?.amount_rwf));
    const mode = credentialReadiness().mode;

    if (!txReference) {
      res.status(400).json({ verified: false, duplicate: false, mode, message: 'tx_reference is required.' });
      return;
    }

    const existing = state.ledger.find((t) => t.tx_reference === txReference);
    if (existing) {
      const currentAgent = state.agents.find((a) => a.agent_id === agentId);
      res.json({
        verified: false,
        duplicate: true,
        mode,
        tx_reference: txReference,
        remaining_rwf: currentAgent ? currentAgent.remaining_rwf : 0,
        message: 'Duplicate transaction reference rejected (idempotent ledger).',
      });
      return;
    }

    if (!Number.isFinite(amountRwf) || amountRwf < 100 || amountRwf > 500) {
      res.status(400).json({
        verified: false,
        duplicate: false,
        mode,
        message: 'Amount must be between 100 and 500 RWF.',
      });
      return;
    }

    const agent = state.agents.find((a) => a.agent_id === agentId);
    if (!agent) {
      res.status(404).json({ verified: false, duplicate: false, mode, message: 'Agent ID not found.' });
      return;
    }

    agent.amount_paid_rwf += amountRwf;
    agent.remaining_rwf = Math.max(0, agent.target_quota_rwf - agent.amount_paid_rwf);
    agent.delivery_status = agent.remaining_rwf === 0 ? 'unlocked' : 'locked';
    agent.state = agent.remaining_rwf === 0 ? 'paid_complete' : 'awaiting_payment';
    agent.last_activity_ts = Date.now();

    const tx: LedgerTx = {
      tx_reference: txReference,
      agent_id: agent.agent_id,
      customer_id: agent.customer_id,
      payment_channel: channel,
      amount_rwf: amountRwf,
      mode,
      timestamp: Date.now(),
    };
    state.ledger.unshift(tx);
    appendLedger(tx);

    // Reinforce winning strategy on verified payment
    const strat = state.strategy_weights.find((s) => s.strategy_id === 'free_preview_hook');
    if (strat) {
      strat.weight = Number(Math.min(3, strat.weight + 0.04).toFixed(2));
      strat.wins += 1;
    }
    state.interactions += 1;
    maybeRunFastLearnCycle();
    saveState();

    res.json({
      verified: true,
      duplicate: false,
      mode,
      agent_id: agent.agent_id,
      customer_id: agent.customer_id,
      payment_channel: channel,
      tx_reference: txReference,
      amount_paid_rwf: amountRwf,
      cumulative_paid_rwf: agent.amount_paid_rwf,
      target_quota_rwf: agent.target_quota_rwf,
      remaining_rwf: agent.remaining_rwf,
      delivery_status: agent.delivery_status,
    });
  });

  app.post('/api/timers/advance', (req, res) => {
    const minutes = Math.max(5, Math.min(60, Number(req.body?.minutes || 15)));
    const deltaMs = minutes * 60_000;
    const now = Date.now();
    let nudgedCount = 0;
    let recycledCount = 0;
    let timedOutCount = 0;

    for (const agent of state.agents) {
      if (agent.state === 'paid_complete' || agent.state === 'recycled' || agent.state === 'unpaid_timeout') continue;
      agent.last_activity_ts -= deltaMs;
      const elapsedMin = (now - agent.last_activity_ts) / 60_000;
      if (agent.state === 'awaiting_reply' && elapsedMin >= 30) {
        agent.state = 'recycled';
        agent.customer_id = 'unbound';
        recycledCount += 1;
      } else if (agent.state === 'awaiting_reply' && elapsedMin >= 10 && !agent.nudged) {
        agent.nudged = true;
        nudgedCount += 1;
      } else if (agent.state === 'awaiting_payment' && elapsedMin >= 30 && agent.remaining_rwf > 0) {
        agent.state = 'unpaid_timeout';
        timedOutCount += 1;
      }
    }
    saveState();
    res.json({ minutes_advanced: minutes, nudged: nudgedCount, recycled: recycledCount, unpaid_timeout: timedOutCount });
  });

  app.post('/api/learn', (req, res) => {
    const patternId = String(req.body?.pattern_id || `pat_${Date.now()}`).trim();
    const painTag = String(req.body?.pain_tag || 'conversion').trim();
    const winningHook = String(req.body?.winning_hook || '').trim();
    if (!winningHook) {
      res.status(400).json({ error: 'winning_hook is required' });
      return;
    }
    state.patterns = state.patterns.filter((p) => p.pattern_id !== patternId);
    state.patterns.unshift({
      pattern_id: patternId,
      pain_tag: painTag,
      winning_hook: winningHook,
      confidence: 0.88,
      timestamp: Date.now(),
    });
    state.interactions += 1;
    maybeRunFastLearnCycle();
    saveState();
    res.json({ asserted: true, pattern_id: patternId, pain_tag: painTag });
  });

  app.post('/api/invent', (req, res) => {
    const painTopic = String(req.body?.pain_topic || '').trim();
    const language = detectLanguage(painTopic, req.body?.language);
    if (!painTopic) {
      res.status(400).json({ error: 'pain_topic is required' });
      return;
    }
    const stamp = Date.now();
    const offerId = `offer_inv_${stamp.toString().slice(-6)}`;
    let hook: string;
    let price = 300;
    if (language === 'rw') {
      hook = `Ikibazo cya ${painTopic}? Reba 15% y'igisubizo ako kanya, byose kuri 250 RWF.`;
      price = 250;
    } else if (language === 'fr') {
      hook = `Blocage sur ${painTopic} ? Apercu instantane gratuit, kit complet a 300 RWF.`;
    } else {
      hook = `Stuck on ${painTopic}? Grab the 15% instant preview, full kit 300 RWF.`;
    }

    const newOffer: MicroOffer = {
      offer_id: offerId,
      title: `Quick Solve: ${painTopic}`,
      hook_template: hook,
      price_rwf: price,
      language,
      created_by: 'invention',
    };
    state.offers.unshift(newOffer);
    state.patterns.unshift({
      pattern_id: `pat_inv_${stamp.toString().slice(-6)}`,
      pain_tag: 'micro_invention',
      winning_hook: hook,
      confidence: 0.86,
      timestamp: stamp,
    });
    state.interactions += 1;
    maybeRunFastLearnCycle();
    saveState();
    res.json(newOffer);
  });

  app.post('/api/strategy/adapt', (req, res) => {
    const strategyId = String(req.body?.strategy_id || '');
    const outcome = req.body?.outcome === 'loss' ? 'loss' : 'win';
    const strat = state.strategy_weights.find((s) => s.strategy_id === strategyId);
    if (!strat) {
      res.status(404).json({ error: 'Strategy not found' });
      return;
    }
    if (outcome === 'win') {
      strat.weight = Number(Math.min(3, strat.weight + 0.08).toFixed(2));
      strat.wins += 1;
    } else {
      strat.weight = Number(Math.max(0.25, strat.weight - 0.04).toFixed(2));
    }
    state.interactions += 1;
    maybeRunFastLearnCycle();
    saveState();
    res.json(strat);
  });

  app.post('/api/kill-switch', (req, res) => {
    state.kill_switch_active = Boolean(req.body?.active);
    saveState();
    res.json({ kill_switch_active: state.kill_switch_active });
  });

  app.post('/api/selftest/run', async (_req, res) => {
    const base = `http://127.0.0.1:${PORT}`;
    const stamp = Date.now();
    const checks: Array<{ name: string; passed: boolean; detail: string; ms: number }> = [];

    const runCheck = async (name: string, fn: () => Promise<{ passed: boolean; detail: string }>) => {
      const start = Date.now();
      try {
        const result = await fn();
        checks.push({ name, ...result, ms: Date.now() - start });
      } catch (err) {
        checks.push({ name, passed: false, detail: err instanceof Error ? err.message : String(err), ms: Date.now() - start });
      }
    };

    await runCheck('1. Health & Keep-Alive (/health)', async () => {
      const r = await fetch(`${base}/health`);
      const body = await r.json();
      return { passed: r.status === 200 && body.status === 'ok', detail: `HTTP ${r.status}, engine=${body.engine}` };
    });

    let boundId = 1;
    let initialRem = 0;
    await runCheck('2. 1:1 Lead Binding & 5-Layer Analysis', async () => {
      const r = await fetch(`${base}/api/bind`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_id: `selftest_${stamp.toString().slice(-6)}`,
          lead_text: 'Urgent: my cashflow sheet is broken and I am losing clients today',
          language: 'auto',
        }),
      });
      const body = await r.json();
      boundId = body.agent_id;
      initialRem = body.remaining_rwf;
      const ok = r.status === 200 && Boolean(boundId) && typeof body.analysis?.layer_5_urgency_signal === 'number';
      return { passed: ok, detail: `agent_id=${boundId}, remaining_rwf=${initialRem}` };
    });

    await runCheck('3. Sniper Chat <= 25 Words', async () => {
      const r = await fetch(`${base}/api/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'Ndashaka amafaranga tracker yihuse uyu munsi',
          language: 'auto',
          price_rwf: 200,
          preview: 'Daily cashflow header',
        }),
      });
      const body = await r.json();
      const ok = r.status === 200 && body.word_count >= 1 && body.word_count <= 25;
      return { passed: ok, detail: `words=${body.word_count}, lang=${body.language}, source=${body.source}` };
    });

    await runCheck('4. Idempotent Payment & Ledger Deduction', async () => {
      const txRef = `SELFTEST-TX-${stamp}`;
      const r1 = await fetch(`${base}/api/payment/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agent_id: boundId, channel: 'mtn_momo', tx_reference: txRef, amount_rwf: 100 }),
      });
      const p1 = await r1.json();
      const r2 = await fetch(`${base}/api/payment/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agent_id: boundId, channel: 'mtn_momo', tx_reference: txRef, amount_rwf: 100 }),
      });
      const p2 = await r2.json();
      const ok = p1.verified === true && p1.remaining_rwf < initialRem && p2.duplicate === true && p2.verified === false;
      return { passed: ok, detail: `remaining_rwf=${p1.remaining_rwf}, duplicate_blocked=${p2.duplicate === true}` };
    });

    await runCheck('5. Swarm Learning Rule Assertion', async () => {
      const patId = `pat_selftest_${stamp.toString().slice(-6)}`;
      const r = await fetch(`${base}/api/learn`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pattern_id: patId,
          pain_tag: 'verification',
          winning_hook: 'Instant 15% preview reduces hesitation before 200 RWF checkout.',
        }),
      });
      const body = await r.json();
      return { passed: r.status === 200 && body.asserted === true, detail: `pattern_id=${body.pattern_id}` };
    });

    const allPassed = checks.every((c) => c.passed);
    res.json({ all_passed: allPassed, checked_at: new Date().toISOString(), checks });
  });

  app.get('/api/files', (_req, res) => {
    const files = REPO_FILES.map((relPath) => {
      const resolved = path.resolve(ROOT_DIR, relPath);
      const exists = resolved.startsWith(ROOT_DIR + path.sep) && fs.existsSync(resolved);
      const size = exists ? fs.statSync(resolved).size : 0;
      return { path: relPath, exists, size };
    });
    res.json({ files });
  });

  app.get('/api/files/content', (req, res) => {
    const requested = String(req.query.path || '');
    if (!REPO_FILES.includes(requested as (typeof REPO_FILES)[number])) {
      res.status(403).json({ error: 'File path is not in the allowed repository list.' });
      return;
    }
    const resolved = path.resolve(ROOT_DIR, requested);
    if (!resolved.startsWith(ROOT_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const content = fs.readFileSync(resolved, 'utf-8');
    res.json({ path: requested, content });
  });

  const HF_DEPLOY_FILES = [
    'Dockerfile',
    'requirements.txt',
    'app.py',
    'README.md',
    'prolog/agent_engine.pl',
    'prolog/human_reply.pl',
    'prolog/payment_ledger.pl',
    'prolog/telemetry_admin.pl',
    'prolog/server.pl',
  ];

  const HF_SPACE_SECRET_KEYS = [
    'MOMO_API_KEY',
    'MOMO_SUBSCRIPTION_KEY',
    'MOMO_USER_ID',
    'MOMO_ENV',
    'TELEGRAM_WALLET_ADDRESS',
    'TELEGRAM_BOT_TOKEN',
  ];

  let lastDeployedSpace: { spaceId: string; repoUrl: string; liveUrl: string } | null = null;

  async function resolveHfTarget(token: string): Promise<{ username: string; spaceId: string; repoUrl: string; liveUrl: string }> {
    const whoRes = await fetch('https://huggingface.co/api/whoami-v2', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!whoRes.ok) {
      throw new Error(`Hugging Face auth failed (HTTP ${whoRes.status}). Check HF_TOKEN permissions.`);
    }
    const whoBody = (await whoRes.json()) as { name?: string };
    const username = String(whoBody.name || '').trim();
    if (!username) {
      throw new Error('Could not resolve Hugging Face account name from HF_TOKEN.');
    }
    const envSpace = process.env.HF_SPACE_ID?.trim() || '';
    const spaceId = envSpace && envSpace.includes('/') ? envSpace : `${username}/swarm-revenue`;
    const [owner, name] = spaceId.split('/');
    if (!/^[a-zA-Z0-9._-]+$/.test(owner) || !/^[a-zA-Z0-9._-]+$/.test(name)) {
      throw new Error('Invalid HF_SPACE_ID format.');
    }
    const slug = `${owner}-${name}`.replace(/[._]/g, '-').toLowerCase();
    return {
      username,
      spaceId,
      repoUrl: `https://huggingface.co/spaces/${spaceId}`,
      liveUrl: `https://${slug}.hf.space`,
    };
  }

  app.post('/api/deploy/hf', async (_req, res) => {
    const token = process.env.HF_TOKEN?.trim() || '';
    if (!token) {
      res.status(400).json({ ok: false, error: 'HF_TOKEN is not set in server environment secrets.' });
      return;
    }
    try {
      const target = await resolveHfTarget(token);
      const [owner, name] = target.spaceId.split('/');

      // 1. Create Docker Space (ignore 409 already exists)
      const createRes = await fetch('https://huggingface.co/api/repos/create', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: 'space',
          organization: owner !== target.username ? owner : undefined,
          name,
          sdk: 'docker',
          private: false,
        }),
      });
      if (!createRes.ok && createRes.status !== 409) {
        const errText = await createRes.text();
        res.status(createRes.status).json({
          ok: false,
          error: `Space creation failed (HTTP ${createRes.status}): ${errText.slice(0, 200)}`,
        });
        return;
      }

      // 2. Inject available payment secrets securely (values never logged or returned)
      const injectedSecrets: string[] = [];
      for (const key of HF_SPACE_SECRET_KEYS) {
        const val = process.env[key]?.trim();
        if (!val) continue;
        const secRes = await fetch(`https://huggingface.co/api/spaces/${target.spaceId}/secrets`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ key, value: val }),
        });
        if (secRes.ok) {
          injectedSecrets.push(key);
        }
      }

      // 3. Atomic single-commit upload of all modular files (NDJSON format)
      const ndjsonLines: string[] = [
        JSON.stringify({
          key: 'header',
          value: { summary: 'Deploy SWI-Prolog autonomous swarm & FastAPI supervisor' },
        }),
      ];
      for (const relPath of HF_DEPLOY_FILES) {
        const resolved = path.resolve(ROOT_DIR, relPath);
        if (!resolved.startsWith(ROOT_DIR + path.sep) || !fs.existsSync(resolved)) {
          res.status(500).json({ ok: false, error: `Missing required deploy file: ${relPath}` });
          return;
        }
        const contentBase64 = fs.readFileSync(resolved).toString('base64');
        ndjsonLines.push(
          JSON.stringify({
            key: 'file',
            value: {
              path: relPath,
              encoding: 'base64',
              content: contentBase64,
            },
          })
        );
      }

      const commitRes = await fetch(`https://huggingface.co/api/spaces/${target.spaceId}/commit/main`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/x-ndjson',
        },
        body: ndjsonLines.join('\n'),
      });
      if (!commitRes.ok) {
        const errText = await commitRes.text();
        res.status(commitRes.status).json({
          ok: false,
          error: `File commit failed (HTTP ${commitRes.status}): ${errText.slice(0, 240)}`,
        });
        return;
      }

      // 4. Read initial Space runtime stage
      let stage = 'BUILDING';
      const rtRes = await fetch(`https://huggingface.co/api/spaces/${target.spaceId}/runtime`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (rtRes.ok) {
        const rtBody = (await rtRes.json()) as { stage?: string };
        if (rtBody.stage) stage = rtBody.stage;
      }

      lastDeployedSpace = { spaceId: target.spaceId, repoUrl: target.repoUrl, liveUrl: target.liveUrl };
      res.json({
        ok: true,
        space_id: target.spaceId,
        repo_url: target.repoUrl,
        live_url: target.liveUrl,
        stage,
        files_uploaded: HF_DEPLOY_FILES.length,
        secrets_injected: injectedSecrets,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Hugging Face deployment error.',
      });
    }
  });

  app.get('/api/deploy/hf/status', async (_req, res) => {
    const token = process.env.HF_TOKEN?.trim() || '';
    if (!token) {
      res.status(400).json({ ok: false, error: 'HF_TOKEN is not set.' });
      return;
    }
    try {
      const target = lastDeployedSpace || (await resolveHfTarget(token));
      const rtRes = await fetch(`https://huggingface.co/api/spaces/${target.spaceId}/runtime`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!rtRes.ok) {
        res.status(rtRes.status).json({ ok: false, error: `Runtime status HTTP ${rtRes.status}` });
        return;
      }
      const rtBody = (await rtRes.json()) as { stage?: string; errorMessage?: string };
      res.json({
        ok: true,
        space_id: target.spaceId,
        repo_url: target.repoUrl,
        live_url: target.liveUrl,
        stage: rtBody.stage || 'UNKNOWN',
        error_message: rtBody.errorMessage || null,
      });
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Status check failed.' });
    }
  });

  app.post('/api/deploy/hf-static', async (_req, res) => {
    const token = process.env.HF_TOKEN?.trim() || '';
    if (!token) {
      res.status(400).json({ ok: false, error: 'HF_TOKEN is not set in server environment secrets.' });
      return;
    }
    try {
      const target = await resolveHfTarget(token);
      const [owner, name] = target.spaceId.split('/');

      // 1. Create FREE Static Space (ignore 409 if already exists)
      const createRes = await fetch('https://huggingface.co/api/repos/create', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: 'space',
          organization: owner !== target.username ? owner : undefined,
          name,
          sdk: 'static',
          private: false,
        }),
      });
      if (!createRes.ok && createRes.status !== 409) {
        const errText = await createRes.text();
        res.status(createRes.status).json({
          ok: false,
          error: `Static Space creation failed (HTTP ${createRes.status}): ${errText.slice(0, 200)}`,
        });
        return;
      }

      // 2. Inject available payment secrets into Space encrypted Secrets vault
      const injectedSecrets: string[] = [];
      for (const key of HF_SPACE_SECRET_KEYS) {
        const val = process.env[key]?.trim();
        if (!val) continue;
        const secRes = await fetch(`https://huggingface.co/api/spaces/${target.spaceId}/secrets`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ key, value: val }),
        });
        if (secRes.ok) {
          injectedSecrets.push(key);
        }
      }

      // 3. Build a clean static README.md + index.html bundle (never embeds any secrets)
      const staticReadme = `---
title: SWI-Prolog Swarm Repository
emoji: ⚡
colorFrom: gray
colorTo: green
sdk: static
pinned: false
---

# SWI-Prolog Autonomous Swarm (Source Bundle & Free Static Portal)

This free Hugging Face Static Space stores all modular SWI-Prolog, Python, Dockerfile, Render, Fly.io, and Docker Compose files ready for $0 Docker hosting (Render / Koyeb / Oracle Cloud Free Tier) or Hugging Face PRO Docker upgrade.

See \`DEPLOY_FREE.md\` for exact steps.
`;

      const staticFilesList = [
        ...HF_DEPLOY_FILES.filter((f) => f !== 'README.md'),
        'render.yaml',
        'fly.toml',
        'docker-compose.yml',
        'DEPLOY_FREE.md',
        'scripts/deploy_hf.py',
        'scripts/self_test.py',
      ];

      const linksHtml = staticFilesList
        .map(
          (f) =>
            `<li><a href="${f}" target="_blank" rel="noopener">${f}</a></li>`
        )
        .join('\n          ');

      const staticIndexHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>SWI-Prolog Swarm — Deployment Bundle</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 32px 16px; }
    .wrap { max-width: 820px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 28px; }
    h1 { font-size: 22px; margin: 0 0 8px; }
    p { font-size: 14px; color: #475569; line-height: 1.6; }
    .note { background: #fffbeb; border: 1px solid #fde68a; color: #92400e; border-radius: 6px; padding: 12px 14px; font-size: 13px; margin: 18px 0; }
    ul { columns: 2; column-gap: 24px; padding-left: 18px; font-family: ui-monospace, monospace; font-size: 13px; line-height: 2; }
    a { color: #0f172a; text-decoration: underline; text-decoration-color: #cbd5e1; }
    a:hover { text-decoration-color: #0f172a; }
    .footer { margin-top: 24px; padding-top: 16px; border-top: 1px solid #f1f5f9; font-size: 12px; color: #64748b; }
    @media (max-width: 600px) { ul { columns: 1; } }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>SWI-Prolog Autonomous Swarm</h1>
    <p>All modular SWI-Prolog, Python, Dockerfile, and free hosting files are safely backed up in this Hugging Face Space.</p>
    <div class="note">
      <strong>Note:</strong> Static Spaces host files for free ($0) and do not run live Docker/Prolog processes. To run the 24/7 SWI-Prolog server for free, deploy this repository's <code>Dockerfile</code> on Render, Koyeb, or Oracle Cloud Free Tier (see <code>DEPLOY_FREE.md</code>).
    </div>
    <h2 style="font-size:15px;margin-top:20px;">Repository Files</h2>
    <ul>
          ${linksHtml}
    </ul>
    <div class="footer">
      Secrets (<code>TELEGRAM_WALLET_ADDRESS</code>, <code>MOMO_*</code>) are stored exclusively in encrypted Repository Secrets and never appear in static files.
    </div>
  </div>
</body>
</html>`;

      // 4. Atomic single-commit upload
      const ndjsonLines: string[] = [
        JSON.stringify({
          key: 'header',
          value: { summary: 'Upload free Static Space portal and complete modular Swarm bundle' },
        }),
        JSON.stringify({
          key: 'file',
          value: { path: 'README.md', encoding: 'base64', content: Buffer.from(staticReadme, 'utf-8').toString('base64') },
        }),
        JSON.stringify({
          key: 'file',
          value: { path: 'index.html', encoding: 'base64', content: Buffer.from(staticIndexHtml, 'utf-8').toString('base64') },
        }),
      ];

      let uploadedCount = 2;
      for (const relPath of staticFilesList) {
        const resolved = path.resolve(ROOT_DIR, relPath);
        if (!resolved.startsWith(ROOT_DIR + path.sep) || !fs.existsSync(resolved)) continue;
        ndjsonLines.push(
          JSON.stringify({
            key: 'file',
            value: {
              path: relPath,
              encoding: 'base64',
              content: fs.readFileSync(resolved).toString('base64'),
            },
          })
        );
        uploadedCount += 1;
      }

      const commitRes = await fetch(`https://huggingface.co/api/spaces/${target.spaceId}/commit/main`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/x-ndjson',
        },
        body: ndjsonLines.join('\n'),
      });
      if (!commitRes.ok) {
        const errText = await commitRes.text();
        res.status(commitRes.status).json({
          ok: false,
          error: `Static Space commit failed (HTTP ${commitRes.status}): ${errText.slice(0, 240)}`,
        });
        return;
      }

      lastDeployedSpace = { spaceId: target.spaceId, repoUrl: target.repoUrl, liveUrl: target.liveUrl };
      res.json({
        ok: true,
        sdk: 'static',
        space_id: target.spaceId,
        repo_url: target.repoUrl,
        live_url: target.liveUrl,
        files_uploaded: uploadedCount,
        secrets_injected: injectedSecrets,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Static Space deploy error.',
      });
    }
  });

  function resolveGithubToken(): { keyName: string; value: string } | null {
    const exactOrder = ['GITHUB_TOKEN', 'GH_TOKEN', 'GITHUB_PAT', 'GIT_TOKEN', 'GitHub', 'GITHUB', 'github', 'github_token'];
    for (const k of exactOrder) {
      const v = process.env[k]?.trim();
      if (v) return { keyName: k, value: v };
    }
    for (const [k, v] of Object.entries(process.env)) {
      const ku = k.toUpperCase();
      if ((ku.includes('GITHUB') || ku.includes('GH_TOKEN')) && v && v.trim()) {
        return { keyName: k, value: v.trim() };
      }
    }
    return null;
  }

  app.post('/api/deploy/github', async (req, res) => {
    const found = resolveGithubToken();
    const token = found?.value || '';
    if (!token) {
      res.status(400).json({
        ok: false,
        error: 'GITHUB_TOKEN is not yet available in AI Studio server Secrets.',
      });
      return;
    }

    const repoNameRaw = String(req.body?.repo_name || 'swarm-revenue-prolog').trim();
    const repoName = /^[a-zA-Z0-9._-]+$/.test(repoNameRaw) ? repoNameRaw : 'swarm-revenue-prolog';

    const ghHeaders = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'swarm-ledger-console',
      'Content-Type': 'application/json',
    };

    try {
      // 1. Identify GitHub account
      const userRes = await fetch('https://api.github.com/user', { headers: ghHeaders });
      if (!userRes.ok) {
        const errText = await userRes.text();
        res.status(userRes.status).json({
          ok: false,
          error: `GitHub authentication failed (HTTP ${userRes.status}): ${errText.slice(0, 180)}`,
        });
        return;
      }
      const userBody = (await userRes.json()) as { login?: string };
      const owner = String(userBody.login || '').trim();
      if (!owner) {
        res.status(502).json({ ok: false, error: 'Could not read GitHub username.' });
        return;
      }

      // 2. Check if repo exists; create if missing
      let repoUrl = `https://github.com/${owner}/${repoName}`;
      let repoCreated = false;
      const checkRes = await fetch(`https://api.github.com/repos/${owner}/${repoName}`, { headers: ghHeaders });
      if (checkRes.status === 404) {
        const createRes = await fetch('https://api.github.com/user/repos', {
          method: 'POST',
          headers: ghHeaders,
          body: JSON.stringify({
            name: repoName,
            description: 'Autonomous 1:1 SWI-Prolog agent-to-customer revenue swarm (Dockerfile ready for Render/Koyeb/HF Spaces).',
            private: false,
            auto_init: true,
          }),
        });
        if (!createRes.ok) {
          const errText = await createRes.text();
          res.status(createRes.status).json({
            ok: false,
            error: `GitHub repo creation failed (HTTP ${createRes.status}): ${errText.slice(0, 220)}`,
          });
          return;
        }
        const created = (await createRes.json()) as { html_url?: string };
        if (created.html_url) repoUrl = created.html_url;
        repoCreated = true;
      } else if (checkRes.ok) {
        const existing = (await checkRes.json()) as { html_url?: string };
        if (existing.html_url) repoUrl = existing.html_url;
      } else {
        const errText = await checkRes.text();
        res.status(checkRes.status).json({
          ok: false,
          error: `GitHub repo lookup failed (HTTP ${checkRes.status}): ${errText.slice(0, 180)}`,
        });
        return;
      }

      // 3. Push allowlisted modular files only (never .env, shards, or any secrets)
      const GITHUB_UPLOAD_FILES = [
        'Dockerfile',
        'Dockerfile.node',
        'vercel.json',
        'koyeb.yaml',
        'DEPLOY_NO_CARD.md',
        'package.json',
        'index.html',
        'vite.config.ts',
        'tsconfig.json',
        'server.ts',
        'requirements.txt',
        'app.py',
        'render.yaml',
        'fly.toml',
        'docker-compose.yml',
        'README.md',
        'DEPLOY_FREE.md',
        '.env.example',
        'prolog/swarm_core.pl',
        'prolog/psychology_closer.pl',
        'prolog/breakout_evolution.pl',
        'prolog/self_coder_rules.pl',
        'prolog/agent_engine.pl',
        'prolog/human_reply.pl',
        'prolog/payment_ledger.pl',
        'prolog/telemetry_admin.pl',
        'prolog/server.pl',
        'server/prolog_bridge.ts',
        'server/llm_router.ts',
        'server/live_radar.ts',
        'server/automation_daemon.ts',
        'server/live_service_sse.ts',
        'server/payments_6rails.ts',
        'server/self_coding_vm.ts',
        'server/webhooks_telegram.ts',
        'src/main.tsx',
        'src/index.css',
        'src/types.ts',
        'src/App.tsx',
        'src/components/OverviewView.tsx',
        'src/components/AcquisitionView.tsx',
        'src/components/CustomerIntakePage.tsx',
        'src/components/LeadAnalyzerView.tsx',
        'src/components/SniperChatView.tsx',
        'src/components/PaymentLedgerView.tsx',
        'src/components/InventionSwarmView.tsx',
        'src/components/DeployCodeView.tsx',
        'src/components/LiveSupportDesk.tsx',
        'src/components/SmartCheckoutDrawer.tsx',
        'src/components/IntakeMiniTools.tsx',
        'src/components/EvolutionSelfCodeLab.tsx',
        'scripts/deploy_hf.py',
        'scripts/self_test.py',
      ];

      const uploaded: string[] = [];
      const failed: Array<{ path: string; status: number; message: string }> = [];

      for (const relPath of GITHUB_UPLOAD_FILES) {
        const resolved = path.resolve(ROOT_DIR, relPath);
        if (!resolved.startsWith(ROOT_DIR + path.sep) || !fs.existsSync(resolved)) continue;
        const contentB64 = fs.readFileSync(resolved).toString('base64');

        // Look up existing SHA so updates are idempotent
        let existingSha: string | undefined;
        const getFileRes = await fetch(
          `https://api.github.com/repos/${owner}/${repoName}/contents/${relPath}`,
          { headers: ghHeaders }
        );
        if (getFileRes.ok) {
          const getBody = (await getFileRes.json()) as { sha?: string };
          existingSha = getBody.sha;
        }

        const putRes = await fetch(
          `https://api.github.com/repos/${owner}/${repoName}/contents/${relPath}`,
          {
            method: 'PUT',
            headers: ghHeaders,
            body: JSON.stringify({
              message: existingSha ? `Update ${relPath}` : `Add ${relPath}`,
              content: contentB64,
              sha: existingSha,
            }),
          }
        );

        if (putRes.ok) {
          uploaded.push(relPath);
        } else {
          const errText = await putRes.text();
          failed.push({ path: relPath, status: putRes.status, message: errText.slice(0, 140) });
        }
      }

      res.json({
        ok: uploaded.length > 0 && failed.length === 0,
        owner,
        repo_name: repoName,
        repo_url: repoUrl,
        repo_created: repoCreated,
        files_uploaded: uploaded.length,
        uploaded,
        failed,
        render_deploy_url: `https://render.com/deploy?repo=${encodeURIComponent(repoUrl)}`,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'GitHub push error.',
      });
    }
  });

  let lastRenderService: { serviceId: string; serviceUrl: string; dashboardUrl: string } | null = null;

  function resolveRenderApiKey(): string {
    return (
      process.env.RENDER_API_KEY?.trim() ||
      process.env.RENDER_TOKEN?.trim() ||
      process.env.RENDER_KEY?.trim() ||
      ''
    );
  }

  app.post('/api/deploy/render', async (req, res) => {
    const apiKey = resolveRenderApiKey();
    if (!apiKey) {
      res.status(400).json({ ok: false, error: 'RENDER_API_KEY is not set in server Secrets.' });
      return;
    }

    const repoUrl = 'https://github.com/adriane4/swarm-revenue-prolog';
    const serviceName = String(req.body?.name || 'swarm-revenue-prolog').trim();
    const rHeaders = {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };

    try {
      // 1. Resolve Render owner ID
      const ownersRes = await fetch('https://api.render.com/v1/owners?limit=20', { headers: rHeaders });
      if (!ownersRes.ok) {
        const errText = await ownersRes.text();
        res.status(ownersRes.status).json({
          ok: false,
          error: `Render auth failed (HTTP ${ownersRes.status}): ${errText.slice(0, 200)}`,
        });
        return;
      }
      const ownersBody = (await ownersRes.json()) as Array<{ owner?: { id?: string; name?: string } }>;
      const ownerId = ownersBody[0]?.owner?.id || '';
      if (!ownerId) {
        res.status(502).json({ ok: false, error: 'Could not determine Render owner ID.' });
        return;
      }

      // 2. Check if service already exists
      const listRes = await fetch('https://api.render.com/v1/services?limit=50', { headers: rHeaders });
      let existingService: { id?: string; name?: string; dashboardUrl?: string; serviceDetails?: { url?: string } } | null = null;
      if (listRes.ok) {
        const items = (await listRes.json()) as Array<{
          service?: { id?: string; name?: string; dashboardUrl?: string; serviceDetails?: { url?: string } };
        }>;
        const match = items.find((i) => i.service?.name === serviceName);
        if (match?.service?.id) existingService = match.service;
      }

      // Collect non-empty env vars strictly on the server (never logged or returned)
      const envVars: Array<{ key: string; value: string }> = [
        { key: 'PORT', value: '10000' },
        { key: 'PROLOG_PORT', value: '8081' },
        { key: 'MOMO_ENV', value: process.env.MOMO_ENV?.trim() || 'sandbox' },
      ];
      const injectedKeys: string[] = [];
      for (const secretKey of HF_SPACE_SECRET_KEYS) {
        if (secretKey === 'MOMO_ENV') continue;
        const val = process.env[secretKey]?.trim();
        if (val) {
          envVars.push({ key: secretKey, value: val });
          injectedKeys.push(secretKey);
        }
      }

      if (existingService?.id) {
        // Trigger a fresh deploy on existing service
        const depRes = await fetch(`https://api.render.com/v1/services/${existingService.id}/deploys`, {
          method: 'POST',
          headers: rHeaders,
          body: JSON.stringify({ clearCache: 'do_not_clear' }),
        });
        const serviceUrl = existingService.serviceDetails?.url || `https://${serviceName}.onrender.com`;
        const dashboardUrl = existingService.dashboardUrl || `https://dashboard.render.com/web/${existingService.id}`;
        lastRenderService = { serviceId: existingService.id, serviceUrl, dashboardUrl };
        res.json({
          ok: depRes.ok,
          reused_existing: true,
          service_id: existingService.id,
          service_url: serviceUrl,
          dashboard_url: dashboardUrl,
          deploy_status_http: depRes.status,
          secrets_injected: injectedKeys,
        });
        return;
      }

      // 3. Create new Free Tier Docker Web Service
      const createRes = await fetch('https://api.render.com/v1/services', {
        method: 'POST',
        headers: rHeaders,
        body: JSON.stringify({
          type: 'web_service',
          name: serviceName,
          ownerId,
          repo: repoUrl,
          branch: 'main',
          autoDeploy: 'yes',
          serviceDetails: {
            runtime: 'docker',
            plan: 'free',
            region: 'frankfurt',
            healthCheckPath: '/health',
            envSpecificDetails: {
              dockerfilePath: './Dockerfile',
              dockerContext: '.',
            },
          },
          envVars,
        }),
      });

      const createText = await createRes.text();
      if (!createRes.ok) {
        res.status(createRes.status).json({
          ok: false,
          error: `Render service creation failed (HTTP ${createRes.status}): ${createText.slice(0, 400)}`,
        });
        return;
      }

      const created = JSON.parse(createText) as {
        service?: { id?: string; dashboardUrl?: string; serviceDetails?: { url?: string } };
        deployId?: string;
      };
      const serviceId = created.service?.id || '';
      const serviceUrl = created.service?.serviceDetails?.url || `https://${serviceName}.onrender.com`;
      const dashboardUrl = created.service?.dashboardUrl || `https://dashboard.render.com/web/${serviceId}`;
      lastRenderService = { serviceId, serviceUrl, dashboardUrl };

      res.json({
        ok: true,
        reused_existing: false,
        service_id: serviceId,
        deploy_id: created.deployId || null,
        service_url: serviceUrl,
        dashboard_url: dashboardUrl,
        secrets_injected: injectedKeys,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Render deployment error.',
      });
    }
  });

  app.get('/api/deploy/render/status', async (_req, res) => {
    const apiKey = resolveRenderApiKey();
    if (!apiKey) {
      res.status(400).json({ ok: false, error: 'RENDER_API_KEY is not set.' });
      return;
    }
    const rHeaders = { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' };
    try {
      let target = lastRenderService;
      if (!target) {
        const listRes = await fetch('https://api.render.com/v1/services?limit=50', { headers: rHeaders });
        if (!listRes.ok) {
          res.status(listRes.status).json({ ok: false, error: `Render list HTTP ${listRes.status}` });
          return;
        }
        const items = (await listRes.json()) as Array<{
          service?: { id?: string; name?: string; dashboardUrl?: string; serviceDetails?: { url?: string } };
        }>;
        const match = items.find((i) => i.service?.name === 'swarm-revenue-prolog');
        if (!match?.service?.id) {
          res.status(404).json({ ok: false, error: 'swarm-revenue-prolog service not found on Render.' });
          return;
        }
        target = {
          serviceId: match.service.id,
          serviceUrl: match.service.serviceDetails?.url || 'https://swarm-revenue-prolog.onrender.com',
          dashboardUrl: match.service.dashboardUrl || `https://dashboard.render.com/web/${match.service.id}`,
        };
        lastRenderService = target;
      }

      const depRes = await fetch(`https://api.render.com/v1/services/${target.serviceId}/deploys?limit=1`, { headers: rHeaders });
      let deployStatus = 'unknown';
      if (depRes.ok) {
        const deps = (await depRes.json()) as Array<{ deploy?: { id?: string; status?: string; finishedAt?: string } }>;
        deployStatus = deps[0]?.deploy?.status || 'unknown';
      }

      res.json({
        ok: true,
        service_id: target.serviceId,
        service_url: target.serviceUrl,
        dashboard_url: target.dashboardUrl,
        deploy_status: deployStatus,
      });
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Render status error.' });
    }
  });

  app.post('/api/selftest/render', async (_req, res) => {
    if (!lastRenderService?.serviceUrl) {
      res.status(400).json({ ok: false, error: 'No Render service deployed yet.' });
      return;
    }
    const base = lastRenderService.serviceUrl.replace(/\/$/, '');
    if (!base.endsWith('.onrender.com')) {
      res.status(400).json({ ok: false, error: 'Invalid Render service URL.' });
      return;
    }
    const stamp = Date.now();
    const checks: Array<{ name: string; passed: boolean; detail: string; ms: number }> = [];
    const runCheck = async (name: string, fn: () => Promise<{ passed: boolean; detail: string }>) => {
      const start = Date.now();
      try {
        const result = await fn();
        checks.push({ name, ...result, ms: Date.now() - start });
      } catch (err) {
        checks.push({ name, passed: false, detail: err instanceof Error ? err.message : String(err), ms: Date.now() - start });
      }
    };

    await runCheck('1. Health & Keep-Alive (/health)', async () => {
      const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(20000) });
      const body = await r.json();
      return { passed: r.status === 200 && body.status === 'ok', detail: `HTTP ${r.status}, engine=${body.engine}` };
    });

    let boundId = 1;
    let initialRem = 0;
    await runCheck('2. 1:1 Lead Binding & 5-Layer Analysis', async () => {
      const r = await fetch(`${base}/api/bind`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({
          customer_id: `render_selftest_${stamp.toString().slice(-6)}`,
          lead_text: 'Urgent: my cashflow sheet is broken and I am losing clients today',
          language: 'auto',
        }),
      });
      const body = await r.json();
      boundId = body.agent_id;
      initialRem = body.remaining_rwf;
      const ok = r.status === 200 && Boolean(boundId) && typeof body.analysis?.layer_5_urgency_signal === 'number';
      return { passed: ok, detail: `agent_id=${boundId}, remaining_rwf=${initialRem}` };
    });

    await runCheck('3. Sniper Chat <= 25 Words', async () => {
      const r = await fetch(`${base}/api/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({
          message: 'Ndashaka amafaranga tracker yihuse uyu munsi',
          language: 'auto',
          price_rwf: 200,
          preview: 'Daily cashflow header',
        }),
      });
      const body = await r.json();
      const ok = r.status === 200 && body.word_count >= 1 && body.word_count <= 25;
      return { passed: ok, detail: `words=${body.word_count}, lang=${body.language}` };
    });

    await runCheck('4. Idempotent Payment & Ledger Deduction', async () => {
      const txRef = `RENDER-SELFTEST-TX-${stamp}`;
      const r1 = await fetch(`${base}/api/payment/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ agent_id: boundId, channel: 'telegram_wallet', tx_reference: txRef, amount_rwf: 100 }),
      });
      const p1 = await r1.json();
      const r2 = await fetch(`${base}/api/payment/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ agent_id: boundId, channel: 'telegram_wallet', tx_reference: txRef, amount_rwf: 100 }),
      });
      const p2 = await r2.json();
      const ok = p1.verified === true && p1.remaining_rwf < initialRem && p2.duplicate === true && p2.verified === false;
      return { passed: ok, detail: `remaining_rwf=${p1.remaining_rwf}, duplicate_blocked=${p2.duplicate === true}` };
    });

    await runCheck('5. Swarm Learning Rule Assertion', async () => {
      const patId = `pat_render_selftest_${stamp.toString().slice(-6)}`;
      const r = await fetch(`${base}/api/learn`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({
          pattern_id: patId,
          pain_tag: 'verification',
          winning_hook: 'Instant 15% preview reduces hesitation before 200 RWF checkout.',
        }),
      });
      const body = await r.json();
      return { passed: r.status === 200 && body.asserted === true, detail: `pattern_id=${body.pattern_id}` };
    });

    res.json({
      all_passed: checks.every((c) => c.passed),
      target_url: base,
      checked_at: new Date().toISOString(),
      checks,
    });
  });

  app.post('/api/selftest/remote', async (_req, res) => {
    const token = process.env.HF_TOKEN?.trim() || '';
    if (!token) {
      res.status(400).json({ ok: false, error: 'HF_TOKEN is not set.' });
      return;
    }
    try {
      // Strictly verify only the server-derived *.hf.space URL (blocks SSRF)
      const target = lastDeployedSpace || (await resolveHfTarget(token));
      const base = target.liveUrl.replace(/\/$/, '');
      if (!base.endsWith('.hf.space')) {
        res.status(400).json({ ok: false, error: 'Invalid Space URL.' });
        return;
      }
      const stamp = Date.now();
      const checks: Array<{ name: string; passed: boolean; detail: string; ms: number }> = [];

      const runCheck = async (name: string, fn: () => Promise<{ passed: boolean; detail: string }>) => {
        const start = Date.now();
        try {
          const result = await fn();
          checks.push({ name, ...result, ms: Date.now() - start });
        } catch (err) {
          checks.push({ name, passed: false, detail: err instanceof Error ? err.message : String(err), ms: Date.now() - start });
        }
      };

      await runCheck('1. Health & Keep-Alive (/health)', async () => {
        const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(15000) });
        const body = await r.json();
        return { passed: r.status === 200 && body.status === 'ok', detail: `HTTP ${r.status}, engine=${body.engine}` };
      });

      let boundId = 1;
      let initialRem = 0;
      await runCheck('2. 1:1 Lead Binding & 5-Layer Analysis', async () => {
        const r = await fetch(`${base}/api/bind`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            customer_id: `hf_selftest_${stamp.toString().slice(-6)}`,
            lead_text: 'Urgent: my cashflow sheet is broken and I am losing clients today',
            language: 'auto',
          }),
        });
        const body = await r.json();
        boundId = body.agent_id;
        initialRem = body.remaining_rwf;
        const ok = r.status === 200 && Boolean(boundId) && typeof body.analysis?.layer_5_urgency_signal === 'number';
        return { passed: ok, detail: `agent_id=${boundId}, remaining_rwf=${initialRem}` };
      });

      await runCheck('3. Sniper Chat <= 25 Words', async () => {
        const r = await fetch(`${base}/api/reply`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            message: 'Ndashaka amafaranga tracker yihuse uyu munsi',
            language: 'auto',
            price_rwf: 200,
            preview: 'Daily cashflow header',
          }),
        });
        const body = await r.json();
        const ok = r.status === 200 && body.word_count >= 1 && body.word_count <= 25;
        return { passed: ok, detail: `words=${body.word_count}, lang=${body.language}` };
      });

      await runCheck('4. Idempotent Payment & Ledger Deduction', async () => {
        const txRef = `HF-SELFTEST-TX-${stamp}`;
        const r1 = await fetch(`${base}/api/payment/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({ agent_id: boundId, channel: 'telegram_wallet', tx_reference: txRef, amount_rwf: 100 }),
        });
        const p1 = await r1.json();
        const r2 = await fetch(`${base}/api/payment/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({ agent_id: boundId, channel: 'telegram_wallet', tx_reference: txRef, amount_rwf: 100 }),
        });
        const p2 = await r2.json();
        const ok = p1.verified === true && p1.remaining_rwf < initialRem && p2.duplicate === true && p2.verified === false;
        return { passed: ok, detail: `remaining_rwf=${p1.remaining_rwf}, duplicate_blocked=${p2.duplicate === true}` };
      });

      await runCheck('5. Swarm Learning Rule Assertion', async () => {
        const patId = `pat_hf_selftest_${stamp.toString().slice(-6)}`;
        const r = await fetch(`${base}/api/learn`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            pattern_id: patId,
            pain_tag: 'verification',
            winning_hook: 'Instant 15% preview reduces hesitation before 200 RWF checkout.',
          }),
        });
        const body = await r.json();
        return { passed: r.status === 200 && body.asserted === true, detail: `pattern_id=${body.pattern_id}` };
      });

      res.json({
        all_passed: checks.every((c) => c.passed),
        target_url: base,
        checked_at: new Date().toISOString(),
        checks,
      });
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Remote verification failed.' });
    }
  });

  // =========================================================================
  // 1. MULTI-WEBSITE LIVE LEAD DISCOVERY + ADAPTIVE LEARNING ENGINE
  //    Sites: Hacker News, Stack Overflow, GitHub Issues, Dev.to, Stack Exchange (+ optional Reddit)
  // =========================================================================
  const LIVE_CHANNEL_DEFS: Array<{ source: LeadSource; label: string; autopilot: boolean }> = [
    { source: 'github_issues', label: 'GitHub Issues (Live)', autopilot: true },
    { source: 'stackoverflow', label: 'Stack Overflow', autopilot: true },
    { source: 'hacker_news', label: 'Hacker News', autopilot: true },
    { source: 'dev_to', label: 'Dev.to Help', autopilot: true },
    { source: 'stackexchange', label: 'Stack Exchange AI/Web', autopilot: true },
    { source: 'reddit', label: 'Reddit (Optional)', autopilot: false },
  ];

  const SEED_QUERIES = [
    'how do i',
    'need help',
    'deploy error',
    'payment gateway',
    'invoice billing',
    'resume cv review',
    'automate workflow',
    'train model',
  ];

  function ensureLearningState() {
    if (!Array.isArray(state.learned_channels) || state.learned_channels.length === 0) {
      state.learned_channels = LIVE_CHANNEL_DEFS.map((d) => ({
        source: d.source,
        label: d.label,
        scans: 0,
        leads_found: 0,
        live_24h: 0,
        high_intent: 0,
        avg_score: 0,
        outreach_sent: 0,
        conversions: 0,
        win_score: d.autopilot ? 50 : 20,
        last_scan_at: null,
        last_error: null,
      }));
    } else {
      for (const def of LIVE_CHANNEL_DEFS) {
        if (!state.learned_channels.some((c) => c.source === def.source)) {
          state.learned_channels.push({
            source: def.source,
            label: def.label,
            scans: 0,
            leads_found: 0,
            live_24h: 0,
            high_intent: 0,
            avg_score: 0,
            outreach_sent: 0,
            conversions: 0,
            win_score: def.autopilot ? 50 : 20,
            last_scan_at: null,
            last_error: null,
          });
        }
      }
    }

    if (!Array.isArray(state.learned_queries) || state.learned_queries.length === 0) {
      state.learned_queries = SEED_QUERIES.map((q) => ({
        query: q,
        scans: 0,
        leads_found: 0,
        live_24h: 0,
        high_intent: 0,
        avg_score: 0,
        outreach_sent: 0,
        origin: 'seed',
        win_score: 50,
        last_used_at: null,
      }));
    }
  }

  function decodeHtmlEntities(input: string): string {
    return input
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#x27;|&#39;/g, "'")
      .replace(/&#x2F;/g, '/');
  }

  function makeDiscoveredLead(params: {
    lead_id: string;
    source: LeadSource;
    title: string;
    snippet: string;
    author: string;
    source_url: string;
    query: string;
    created_at: number;
  }): DiscoveredLead {
    const cleanTitle = decodeHtmlEntities(params.title).trim();
    const cleanSnippet = decodeHtmlEntities(params.snippet).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220);
    const combined = `${cleanTitle}. ${cleanSnippet}`;
    const { analysis, offer } = analyzeLead(combined, 'auto');
    const replyInfo = buildSniperReply(combined, analysis.language, offer.price_rwf, offer.title);
    return {
      lead_id: params.lead_id,
      source: params.source,
      title: cleanTitle,
      snippet: cleanSnippet,
      author: params.author || `${params.source}_user`,
      source_url: params.source_url,
      query: params.query,
      created_at: params.created_at,
      analysis,
      offer_id: offer.offer_id,
      offer_title: offer.title,
      bound_agent_id: null,
      draft_reply: replyInfo.reply,
      outreach_sent_at: null,
    };
  }

  function updateChannelAndQueryStats(
    source: LeadSource,
    query: string,
    foundLeads: DiscoveredLead[],
    errorMsg: string | null,
  ) {
    ensureLearningState();
    const now = Date.now();
    const live24h = foundLeads.filter((l) => now - l.created_at <= 24 * 3600 * 1000).length;
    const highIntent = foundLeads.filter((l) => l.analysis.composite_score >= 58).length;
    const avgNew =
      foundLeads.length > 0
        ? foundLeads.reduce((acc, l) => acc + l.analysis.composite_score, 0) / foundLeads.length
        : 0;

    const ch = state.learned_channels!.find((c) => c.source === source);
    if (ch) {
      ch.scans += 1;
      ch.last_scan_at = now;
      ch.last_error = errorMsg;
      const prevTotal = ch.leads_found;
      ch.leads_found += foundLeads.length;
      ch.live_24h += live24h;
      ch.high_intent += highIntent;
      if (foundLeads.length > 0) {
        ch.avg_score = Math.round((ch.avg_score * prevTotal + avgNew * foundLeads.length) / Math.max(1, ch.leads_found));
      }
      // Bandit score: rewards fresh live leads, high pain intent, real outreach, and paid conversions
      ch.win_score = Math.max(
        5,
        Math.min(
          100,
          Math.round(
            25 +
              (ch.live_24h / Math.max(1, ch.scans)) * 18 +
              (ch.high_intent / Math.max(1, ch.scans)) * 22 +
              ch.outreach_sent * 4 +
              ch.conversions * 15 +
              ch.avg_score * 0.25 -
              (errorMsg ? 12 : 0),
          ),
        ),
      );
    }

    const qKey = query.toLowerCase().trim();
    let qs = state.learned_queries!.find((x) => x.query.toLowerCase() === qKey);
    if (!qs && qKey) {
      qs = {
        query: qKey,
        scans: 0,
        leads_found: 0,
        live_24h: 0,
        high_intent: 0,
        avg_score: 0,
        outreach_sent: 0,
        origin: 'discovered',
        win_score: 50,
        last_used_at: null,
      };
      state.learned_queries!.push(qs);
    }
    if (qs) {
      qs.scans += 1;
      qs.last_used_at = now;
      const prevQ = qs.leads_found;
      qs.leads_found += foundLeads.length;
      qs.live_24h += live24h;
      qs.high_intent += highIntent;
      if (foundLeads.length > 0) {
        qs.avg_score = Math.round((qs.avg_score * prevQ + avgNew * foundLeads.length) / Math.max(1, qs.leads_found));
      }
      qs.win_score = Math.max(
        5,
        Math.min(
          100,
          Math.round(
            25 +
              (qs.live_24h / Math.max(1, qs.scans)) * 18 +
              (qs.high_intent / Math.max(1, qs.scans)) * 24 +
              qs.outreach_sent * 5 +
              qs.avg_score * 0.2,
          ),
        ),
      );
    }
  }

  function discoverWinningQuery(leads: DiscoveredLead[]): string | null {
    ensureLearningState();
    if (state.learned_queries!.length >= 20) return null;
    const existing = new Set(state.learned_queries!.map((q) => q.query.toLowerCase()));
    const stop = new Set([
      'help', 'need', 'how', 'what', 'with', 'from', 'this', 'that', 'your', 'have', 'does',
      'when', 'into', 'about', 'issue', 'question', 'please', 'anyone', 'still', 'working',
      'using', 'after', 'before', 'could', 'would', 'should', 'error', 'problem', 'want', 'make',
    ]);
    const counts = new Map<string, number>();
    for (const l of leads) {
      if (l.analysis.composite_score < 58) continue;
      const words = l.title
        .toLowerCase()
        .replace(/^(ask hn|show hn|tell hn)\s*:\s*/i, '')
        .replace(/[^a-z0-9\s-]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 4 && !stop.has(w));
      for (let i = 0; i < words.length - 1; i += 1) {
        const pair = `${words[i]} ${words[i + 1]}`;
        counts.set(pair, (counts.get(pair) || 0) + 1);
      }
    }
    let bestPair: string | null = null;
    let bestScore = 0;
    for (const [pair, c] of counts.entries()) {
      if (existing.has(pair)) continue;
      if (c > bestScore) {
        bestScore = c;
        bestPair = pair;
      }
    }
    if (!bestPair) {
      // Fallback: pick top strong keyword pair from freshest high-intent post
      const freshest = [...leads]
        .filter((l) => l.analysis.composite_score >= 60)
        .sort((a, b) => b.created_at - a.created_at)[0];
      if (freshest) {
        const topic = extractTopicPhrase(freshest.title).toLowerCase().split(/\s+/).slice(0, 2).join(' ').trim();
        if (topic.length >= 6 && !existing.has(topic)) {
          bestPair = topic;
        }
      }
    }
    if (bestPair && !existing.has(bestPair)) {
      state.learned_queries!.push({
        query: bestPair,
        scans: 0,
        leads_found: 0,
        live_24h: 0,
        high_intent: 0,
        avg_score: 0,
        outreach_sent: 0,
        origin: 'discovered',
        win_score: 56,
        last_used_at: null,
      });
      state.patterns.unshift({
        pattern_id: `pat_q_${Date.now().toString().slice(-6)}`,
        pain_tag: 'query_discovery',
        winning_hook: `Auto-discovered live search query: "${bestPair}"`,
        confidence: 0.84,
        timestamp: Date.now(),
      });
      state.patterns = state.patterns.slice(0, 30);
      return bestPair;
    }
    return null;
  }

  async function scanWebsiteSource(
    source: LeadSource,
    query: string,
    limit: number,
    existingUrls: Set<string>,
    requireHelpIntent: boolean,
  ): Promise<{ leads: DiscoveredLead[]; error: string | null }> {
    const out: DiscoveredLead[] = [];
    const safeLimit = Math.max(3, Math.min(12, limit));

    try {
      if (source === 'hacker_news') {
        const hnUrl = `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(query)}&tags=(story,ask_hn)&hitsPerPage=${safeLimit}`;
        const r = await fetch(hnUrl, { signal: AbortSignal.timeout(10000) });
        if (!r.ok) return { leads: out, error: `Hacker News HTTP ${r.status}` };
        const body = (await r.json()) as {
          hits?: Array<{ objectID?: string; title?: string; story_text?: string; author?: string; url?: string; created_at_i?: number }>;
        };
        for (const hit of body.hits || []) {
          const title = String(hit.title || '').trim();
          if (!title) continue;
          if (requireHelpIntent && !isHelpSeekingPost(title)) continue;
          const itemUrl = hit.objectID ? `https://news.ycombinator.com/item?id=${hit.objectID}` : String(hit.url || '');
          if (!itemUrl || existingUrls.has(itemUrl)) continue;
          existingUrls.add(itemUrl);
          out.push(
            makeDiscoveredLead({
              lead_id: `hn_${hit.objectID || Date.now()}`,
              source: 'hacker_news',
              title,
              snippet: String(hit.story_text || ''),
              author: String(hit.author || 'hn_user'),
              source_url: itemUrl,
              query,
              created_at: hit.created_at_i ? hit.created_at_i * 1000 : Date.now(),
            }),
          );
        }
        return { leads: out, error: null };
      }

      if (source === 'stackoverflow' || source === 'stackexchange') {
        const site =
          source === 'stackoverflow'
            ? 'stackoverflow'
            : (state.autopilot?.cycles_completed || 0) % 2 === 0
            ? 'ai'
            : 'webapps';
        const seUrl =
          source === 'stackoverflow'
            ? `https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=creation&q=${encodeURIComponent(query)}&site=${site}&pagesize=${safeLimit}`
            : `https://api.stackexchange.com/2.3/questions?order=desc&sort=creation&site=${site}&pagesize=${safeLimit}`;
        const r = await fetch(seUrl, {
          headers: { 'User-Agent': 'SwarmLedgerLeadFinder/1.0' },
          signal: AbortSignal.timeout(10000),
        });
        if (!r.ok) return { leads: out, error: `${site} HTTP ${r.status}` };
        const body = (await r.json()) as {
          items?: Array<{
            question_id?: number;
            title?: string;
            link?: string;
            tags?: string[];
            creation_date?: number;
            owner?: { display_name?: string };
          }>;
        };
        for (const item of body.items || []) {
          const title = String(item.title || '').trim();
          const link = String(item.link || '').trim();
          if (!title || !link || existingUrls.has(link)) continue;
          existingUrls.add(link);
          const tagSnippet = Array.isArray(item.tags) && item.tags.length > 0 ? `Tags: ${item.tags.join(', ')}. Real live ${site} question.` : `Live ${site} question.`;
          out.push(
            makeDiscoveredLead({
              lead_id: `se_${site}_${item.question_id || Date.now()}`,
              source,
              title,
              snippet: tagSnippet,
              author: String(item.owner?.display_name || `${site}_user`),
              source_url: link,
              query,
              created_at: item.creation_date ? item.creation_date * 1000 : Date.now(),
            }),
          );
        }
        return { leads: out, error: null };
      }

      if (source === 'github_issues') {
        const ghTerm = query.replace(/[^a-zA-Z0-9\s-]/g, ' ').trim().split(/\s+/).slice(0, 2).join(' ') || 'help';
        const ghUrl = `https://api.github.com/search/issues?q=${encodeURIComponent(`is:issue is:open ${ghTerm} in:title`)}&sort=created&order=desc&per_page=${safeLimit}`;
        const r = await fetch(ghUrl, {
          headers: {
            'User-Agent': 'SwarmLedgerLeadFinder/1.0',
            Accept: 'application/vnd.github+json',
          },
          signal: AbortSignal.timeout(10000),
        });
        if (!r.ok) return { leads: out, error: `GitHub Issues HTTP ${r.status}` };
        const body = (await r.json()) as {
          items?: Array<{
            id?: number;
            title?: string;
            body?: string;
            html_url?: string;
            created_at?: string;
            user?: { login?: string };
          }>;
        };
        for (const item of body.items || []) {
          const title = String(item.title || '').trim();
          const url = String(item.html_url || '').trim();
          const login = String(item.user?.login || 'gh_user');
          if (login.toLowerCase().endsWith('[bot]') || login.toLowerCase() === 'dependabot') continue;
          if (!title || !url || existingUrls.has(url)) continue;
          existingUrls.add(url);
          const createdTs = item.created_at ? Date.parse(item.created_at) : Date.now();
          out.push(
            makeDiscoveredLead({
              lead_id: `gh_${item.id || Date.now()}`,
              source: 'github_issues',
              title,
              snippet: String(item.body || '').slice(0, 220),
              author: String(item.user?.login || 'gh_user'),
              source_url: url,
              query,
              created_at: Number.isFinite(createdTs) ? createdTs : Date.now(),
            }),
          );
        }
        return { leads: out, error: null };
      }

      if (source === 'dev_to') {
        const tag = (state.autopilot?.cycles_completed || 0) % 2 === 0 ? 'help' : 'discuss';
        const dvUrl = `https://dev.to/api/articles?tag=${tag}&per_page=${safeLimit}`;
        const r = await fetch(dvUrl, {
          headers: { 'User-Agent': 'SwarmLedgerLeadFinder/1.0' },
          signal: AbortSignal.timeout(10000),
        });
        if (!r.ok) return { leads: out, error: `Dev.to HTTP ${r.status}` };
        const items = (await r.json()) as Array<{
          id?: number;
          title?: string;
          description?: string;
          url?: string;
          published_at?: string;
          user?: { username?: string };
        }>;
        for (const item of Array.isArray(items) ? items : []) {
          const title = String(item.title || '').trim();
          const url = String(item.url || '').trim();
          if (!title || !url || existingUrls.has(url)) continue;
          if (requireHelpIntent && !isHelpSeekingPost(`${title} ${item.description || ''}`) && !title.includes('?')) continue;
          existingUrls.add(url);
          const createdTs = item.published_at ? Date.parse(item.published_at) : Date.now();
          out.push(
            makeDiscoveredLead({
              lead_id: `dev_${item.id || Date.now()}`,
              source: 'dev_to',
              title,
              snippet: String(item.description || ''),
              author: String(item.user?.username || 'dev_user'),
              source_url: url,
              query,
              created_at: Number.isFinite(createdTs) ? createdTs : Date.now(),
            }),
          );
        }
        return { leads: out, error: null };
      }

      if (source === 'reddit') {
        const rdUrl = `https://www.reddit.com/search.json?q=${encodeURIComponent(query)}&sort=new&limit=${safeLimit}`;
        const r = await fetch(rdUrl, {
          headers: { 'User-Agent': 'SwarmLedgerLeadFinder/1.0 (+public-search)' },
          signal: AbortSignal.timeout(10000),
        });
        if (!r.ok) {
          return { leads: out, error: `Reddit blocked/rate-limited from server IP (HTTP ${r.status})` };
        }
        const body = (await r.json()) as {
          data?: {
            children?: Array<{
              data?: { id?: string; title?: string; selftext?: string; author?: string; permalink?: string; created_utc?: number };
            }>;
          };
        };
        for (const item of body.data?.children || []) {
          const post = item.data;
          if (!post?.title || !post?.permalink) continue;
          const postUrl = `https://www.reddit.com${post.permalink}`;
          if (existingUrls.has(postUrl)) continue;
          existingUrls.add(postUrl);
          out.push(
            makeDiscoveredLead({
              lead_id: `rd_${post.id || Date.now()}`,
              source: 'reddit',
              title: post.title,
              snippet: String(post.selftext || ''),
              author: String(post.author || 'reddit_user'),
              source_url: postUrl,
              query,
              created_at: post.created_utc ? post.created_utc * 1000 : Date.now(),
            }),
          );
        }
        return { leads: out, error: null };
      }

      return { leads: out, error: `Unsupported source: ${source}` };
    } catch (err) {
      return { leads: out, error: `${source} error: ${err instanceof Error ? err.message : String(err)}` };
    }
  }

  app.post('/api/leads/scan', async (req, res) => {
    const rawQuery = String(req.body?.query || 'help freelance').trim().slice(0, 80);
    const query = rawQuery || 'help';
    const limit = Math.max(3, Math.min(12, Number(req.body?.limit || 6)));
    const sourceFilter = String(req.body?.source || 'all');

    const targets: LeadSource[] =
      sourceFilter === 'all'
        ? ['github_issues', 'stackoverflow', 'hacker_news', 'dev_to', 'stackexchange']
        : ([sourceFilter] as LeadSource[]).filter((s) =>
            ['hacker_news', 'stackoverflow', 'github_issues', 'dev_to', 'stackexchange', 'reddit'].includes(s),
          );

    const discovered: DiscoveredLead[] = [];
    const errors: string[] = [];
    const existingUrls = new Set((state.discovered_leads || []).map((l) => l.source_url));

    for (const src of targets) {
      const { leads, error } = await scanWebsiteSource(src, query, limit, existingUrls, false);
      updateChannelAndQueryStats(src, query, leads, error);
      if (error) errors.push(error);
      discovered.push(...leads);
    }

    const discoveredQuery = discoverWinningQuery(discovered);
    const now = Date.now();
    discovered.sort((a, b) => {
      const aLive = now - a.created_at <= 24 * 3600 * 1000 ? 1 : 0;
      const bLive = now - b.created_at <= 24 * 3600 * 1000 ? 1 : 0;
      if (aLive !== bLive) return bLive - aLive;
      return b.analysis.composite_score - a.analysis.composite_score;
    });
    state.discovered_leads = [...discovered, ...(state.discovered_leads || [])].slice(0, 150);
    saveState();

    res.json({
      ok: true,
      query,
      sources_scanned: targets,
      new_leads_found: discovered.length,
      live_24h_found: discovered.filter((l) => now - l.created_at <= 24 * 3600 * 1000).length,
      discovered_query: discoveredQuery,
      total_saved: state.discovered_leads.length,
      leads: discovered,
      warnings: errors,
    });
  });

  app.post('/api/leads/bind-discovered', (req, res) => {
    if (state.kill_switch_active) {
      res.status(409).json({ ok: false, error: 'Kill-switch is active. Resume swarm before binding.' });
      return;
    }
    const leadId = String(req.body?.lead_id || '').trim();
    const list = state.discovered_leads || [];
    const lead = list.find((l) => l.lead_id === leadId);
    if (!lead) {
      res.status(404).json({ ok: false, error: 'Discovered lead not found.' });
      return;
    }
    if (lead.bound_agent_id !== null) {
      res.json({ ok: true, already_bound: true, agent_id: lead.bound_agent_id, draft_reply: lead.draft_reply });
      return;
    }

    const offer = state.offers.find((o) => o.offer_id === lead.offer_id) || state.offers[0];
    const maxId = state.agents.reduce((max, a) => Math.max(max, a.agent_id), 0);
    const agentId = maxId + 1;
    const shardId = agentId % state.shard_count;

    const record: AgentRecord = {
      agent_id: agentId,
      customer_id: `${lead.source}:${lead.author}`,
      shard_id: shardId,
      state: 'awaiting_reply',
      language: lead.analysis.language,
      offer_id: offer.offer_id,
      offer_title: offer.title,
      target_quota_rwf: offer.price_rwf,
      amount_paid_rwf: 0,
      remaining_rwf: offer.price_rwf,
      nudged: false,
      pain_score: lead.analysis.composite_score,
      last_activity_ts: Date.now(),
      lead_text: `${lead.title} — ${lead.source_url}`,
      delivery_status: 'locked',
      contact_channel: 'public_draft',
      outreach_sent_at: null,
      follow_up_stage: 'waiting_outreach',
      nudge_count: 0,
    };

    state.agents.unshift(record);
    lead.bound_agent_id = agentId;
    state.interactions += 1;
    maybeRunFastLearnCycle();
    saveState();

    res.json({
      ok: true,
      agent_id: agentId,
      shard_id: shardId,
      customer_id: record.customer_id,
      draft_reply: lead.draft_reply,
      source_url: lead.source_url,
      remaining_rwf: record.remaining_rwf,
    });
  });

  // =========================================================================
  // 2. REAL TON BLOCKCHAIN PAYMENT WATCHER (toncenter.com public API v2)
  // =========================================================================
  app.post('/api/payments/ton/check', async (_req, res) => {
    const walletAddress = process.env.TELEGRAM_WALLET_ADDRESS?.trim() || '';
    if (!walletAddress) {
      res.status(400).json({ ok: false, error: 'TELEGRAM_WALLET_ADDRESS is not configured in Secrets.' });
      return;
    }

    try {
      const apiUrl = `https://toncenter.com/api/v2/getTransactions?address=${encodeURIComponent(walletAddress)}&limit=20`;
      const r = await fetch(apiUrl, { signal: AbortSignal.timeout(12000) });
      const body = (await r.json()) as {
        ok?: boolean;
        error?: string;
        result?: Array<{
          utime?: number;
          transaction_id?: { hash?: string; lt?: string };
          in_msg?: {
            value?: string;
            source?: string;
            message?: string;
          };
        }>;
      };

      if (!r.ok || body.ok === false) {
        res.status(r.ok ? 400 : r.status).json({
          ok: false,
          error: body.error || `TON Center returned HTTP ${r.status}. Verify TELEGRAM_WALLET_ADDRESS format.`,
        });
        return;
      }

      const incoming: Array<{
        tx_hash: string;
        amount_ton: number;
        memo: string;
        timestamp: number;
        matched_agent_id: number | null;
        newly_recorded: boolean;
      }> = [];

      const mode = credentialReadiness().mode;
      const seenRefs = new Set(state.ledger.map((l) => l.tx_reference));

      for (const tx of body.result || []) {
        const rawNano = Number(tx.in_msg?.value || '0');
        const txHash = String(tx.transaction_id?.hash || '').trim();
        if (!txHash || rawNano <= 0) continue;
        const amountTon = rawNano / 1e9;
        const memo = String(tx.in_msg?.message || '').trim();
        const ref = `TON:${txHash.slice(0, 24)}`;

        // Match optional memo like "AGENT-12" or "#12" to an existing agent
        const match = memo.match(/AGENT[-_\s#]*(\d+)/i);
        const matchedAgentId = match ? Number(match[1]) : null;
        let newlyRecorded = false;

        if (!seenRefs.has(ref) && matchedAgentId !== null) {
          const agent = state.agents.find((a) => a.agent_id === matchedAgentId);
          if (agent) {
            await refreshFxRates(false);
            const appliedRwf = Math.max(
              1,
              Math.round(amountTon * fxCache.usd_per_ton * fxCache.rwf_per_usd),
            );
            const credit = Math.min(agent.remaining_rwf, appliedRwf);
            agent.amount_paid_rwf += credit;
            agent.remaining_rwf = Math.max(0, agent.target_quota_rwf - agent.amount_paid_rwf);
            agent.delivery_status = agent.remaining_rwf === 0 ? 'unlocked' : 'locked';
            agent.state = agent.remaining_rwf === 0 ? 'paid_complete' : 'awaiting_payment';
            if (agent.state === 'paid_complete') agent.follow_up_stage = 'sent';
            agent.last_activity_ts = Date.now();

            // Credit website channel learning stats on real conversion
            const linkedLead = (state.discovered_leads || []).find((l) => l.bound_agent_id === agent.agent_id);
            if (linkedLead && agent.remaining_rwf === 0) {
              const ch = state.learned_channels?.find((c) => c.source === linkedLead.source);
              if (ch) ch.conversions += 1;
            }

            const entry: LedgerTx = {
              tx_reference: ref,
              agent_id: agent.agent_id,
              customer_id: agent.customer_id,
              payment_channel: 'telegram_wallet',
              amount_rwf: credit,
              mode,
              timestamp: (tx.utime || Math.floor(Date.now() / 1000)) * 1000,
            };
            state.ledger.unshift(entry);
            appendLedger(entry);
            seenRefs.add(ref);
            newlyRecorded = true;
          }
        }

        incoming.push({
          tx_hash: txHash,
          amount_ton: Number(amountTon.toFixed(6)),
          memo,
          timestamp: (tx.utime || Math.floor(Date.now() / 1000)) * 1000,
          matched_agent_id: matchedAgentId,
          newly_recorded: newlyRecorded,
        });
      }

      if (incoming.some((i) => i.newly_recorded)) saveState();

      res.json({
        ok: true,
        wallet_configured: true,
        incoming_count: incoming.length,
        newly_recorded_count: incoming.filter((i) => i.newly_recorded).length,
        transactions: incoming,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'TON Center request failed.',
      });
    }
  });

  // =========================================================================
  // 3. REAL TELEGRAM BOT WEBHOOK (auto-bind + <=25w Sniper Reply + sendMessage)
  // =========================================================================
  app.post('/api/webhooks/telegram', async (req, res) => {
    const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
    if (expectedSecret) {
      const provided = String(req.headers['x-telegram-bot-api-secret-token'] || '');
      const a = Buffer.from(provided);
      const b = Buffer.from(expectedSecret);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(401).json({ ok: false, error: 'Invalid webhook secret token.' });
        return;
      }
    }

    const msg = req.body?.message;
    const chatId = msg?.chat?.id;
    const text = String(msg?.text || '').trim();
    if (!chatId || !text) {
      res.json({ ok: true, ignored: true });
      return;
    }

    const customerId = `tg:${chatId}`;
    let agent = state.agents.find((a) => a.customer_id === customerId);
    const { analysis, offer } = analyzeLead(text, 'auto');

    if (!agent) {
      if (state.kill_switch_active) {
        res.json({ ok: true, halted: true });
        return;
      }
      const maxId = state.agents.reduce((max, a) => Math.max(max, a.agent_id), 0);
      const agentId = maxId + 1;
      agent = {
        agent_id: agentId,
        customer_id: customerId,
        shard_id: agentId % state.shard_count,
        state: 'awaiting_reply',
        language: analysis.language,
        offer_id: offer.offer_id,
        offer_title: offer.title,
        target_quota_rwf: offer.price_rwf,
        amount_paid_rwf: 0,
        remaining_rwf: offer.price_rwf,
        nudged: false,
        pain_score: analysis.composite_score,
        last_activity_ts: Date.now(),
        lead_text: text,
        delivery_status: 'locked',
        contact_channel: 'direct_live',
        outreach_sent_at: Date.now(),
        follow_up_stage: 'sent',
        nudge_count: 0,
      };
      state.agents.unshift(agent);
    } else {
      // Auto-reactivate even if previously recycled — live customers can reply hours or days later!
      if (agent.state === 'recycled' || agent.state === 'unpaid_timeout') {
        agent.state = agent.amount_paid_rwf >= agent.target_quota_rwf ? 'paid_complete' : 'awaiting_reply';
        agent.follow_up_stage = 'reactivated';
      }
      agent.contact_channel = 'direct_live';
      agent.outreach_sent_at = agent.outreach_sent_at || Date.now();
      agent.last_activity_ts = Date.now();
      agent.lead_text = text;
    }

    if (!Array.isArray(agent.messages)) agent.messages = [];
    agent.messages.push({ role: 'customer', text, ts: Date.now() });
    let fullText = '';
    try {
      const aiReply = await generateAiCustomerReply(agent, text);
      fullText = aiReply.include_ton_checkout && aiReply.checkout.public_ton_address
        ? `${aiReply.reply}\n\nTON Address: ${aiReply.checkout.public_ton_address}\nMemo: ${aiReply.checkout.memo}\nAmount: ${aiReply.checkout.prices.display_ton} (${aiReply.checkout.prices.display_usd})`
        : aiReply.reply;
      agent.messages.push({
        role: 'agent',
        text: aiReply.reply,
        ts: Date.now(),
        source: aiReply.source,
        include_ton_checkout: aiReply.include_ton_checkout,
      });
    } catch {
      const checkout = buildPublicTonCheckout(agent.agent_id, agent.remaining_rwf || agent.target_quota_rwf);
      const fb = generateFreeSalesReply(agent, text, checkout);
      fullText = fb.reply;
      agent.messages.push({ role: 'agent', text: fullText, ts: Date.now(), source: fb.source, include_ton_checkout: fb.include_ton_checkout });
    }
    agent.messages = agent.messages.slice(-24);
    state.interactions += 1;
    maybeRunFastLearnCycle();
    saveState();

    const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
    let sent = false;
    if (botToken) {
      try {
        const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text: fullText }),
        });
        sent = tgRes.ok;
      } catch {
        sent = false;
      }
    }

    res.json({
      ok: true,
      agent_id: agent.agent_id,
      reply: fullText,
      word_count: fullText.trim().split(/\s+/).filter(Boolean).length,
      sent_to_telegram: sent,
    });
  });

  app.post('/api/webhooks/telegram/register', async (req, res) => {
    const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
    if (!botToken) {
      res.status(400).json({ ok: false, error: 'TELEGRAM_BOT_TOKEN is not set in Secrets.' });
      return;
    }
    const baseAppUrl = (process.env.APP_URL?.trim() || String(req.body?.base_url || '')).replace(/\/$/, '');
    if (!baseAppUrl.startsWith('https://')) {
      res.status(400).json({ ok: false, error: 'Public HTTPS APP_URL is required to register a Telegram webhook.' });
      return;
    }
    const webhookUrl = `${baseAppUrl}/api/webhooks/telegram`;
    try {
      const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: webhookUrl,
          secret_token: process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || undefined,
        }),
      });
      const body = await tgRes.json();
      res.json({ ok: tgRes.ok && body.ok === true, webhook_url: webhookUrl, telegram: body });
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Telegram setWebhook failed.' });
    }
  });

  // =========================================================================
  // 4. PUBLIC ZERO-CLICK CUSTOMER INTAKE & INSTANT PREVIEW DEEP-LINK
  // =========================================================================
  app.post('/api/public/intake', async (req, res) => {
    if (state.kill_switch_active) {
      res.status(503).json({ ok: false, error: 'Service temporarily paused.' });
      return;
    }
    await refreshFxRates(false);
    const contact = String(req.body?.contact || '').trim().slice(0, 80);
    const problemText = String(req.body?.problem_text || '').trim().slice(0, 600);
    const language = typeof req.body?.language === 'string' ? req.body.language : 'auto';
    if (!problemText) {
      res.status(400).json({ ok: false, error: 'Please describe your problem first.' });
      return;
    }

    const { analysis, offer } = analyzeLead(problemText, language);
    const maxId = state.agents.reduce((max, a) => Math.max(max, a.agent_id), 0);
    const agentId = maxId + 1;
    const customerId = contact ? `web:${contact}` : `web_anon_${agentId}`;
    const record: AgentRecord = {
      agent_id: agentId,
      customer_id: customerId,
      shard_id: agentId % state.shard_count,
      state: 'awaiting_payment',
      language: analysis.language,
      offer_id: offer.offer_id,
      offer_title: offer.title,
      target_quota_rwf: offer.price_rwf,
      amount_paid_rwf: 0,
      remaining_rwf: offer.price_rwf,
      nudged: false,
      pain_score: analysis.composite_score,
      last_activity_ts: Date.now(),
      lead_text: problemText,
      delivery_status: 'locked',
      contact_channel: 'direct_live',
      outreach_sent_at: Date.now(),
      follow_up_stage: 'sent',
      nudge_count: 0,
    };
    state.agents.unshift(record);
    const preview = buildSniperReply(problemText, analysis.language, offer.price_rwf, offer.hook_template);
    const checkout = buildPublicTonCheckout(agentId, offer.price_rwf);
    state.interactions += 1;
    maybeRunFastLearnCycle();
    saveState();

    res.json({
      ok: true,
      agent_id: agentId,
      reference_memo: `AGENT-${agentId}`,
      offer_title: offer.title,
      price_rwf: offer.price_rwf,
      prices: checkout.prices,
      free_preview: preview.reply,
      language: analysis.language,
      ton_wallet_configured: checkout.configured,
      public_ton_address: checkout.public_ton_address,
      ton_deeplink: checkout.ton_deeplink,
    });
  });

  // =========================================================================
  // 5. LIVE MULTI-SITE AUTOPILOT + ADAPTIVE LEARNING + REALISTIC FOLLOW-UP
  // =========================================================================
  app.post('/api/agents/mark-sent', (req, res) => {
    ensureLearningState();
    const agentId = req.body?.agent_id ? Number(req.body.agent_id) : null;
    const leadId = String(req.body?.lead_id || '').trim();
    const now = Date.now();

    let lead = leadId ? (state.discovered_leads || []).find((l) => l.lead_id === leadId) : undefined;
    let agent = agentId ? state.agents.find((a) => a.agent_id === agentId) : undefined;
    if (!agent && lead?.bound_agent_id) {
      agent = state.agents.find((a) => a.agent_id === lead!.bound_agent_id);
    }
    if (!lead && agent) {
      lead = (state.discovered_leads || []).find((l) => l.bound_agent_id === agent!.agent_id);
    }
    if (!lead && !agent) {
      res.status(404).json({ ok: false, error: 'Lead or agent not found.' });
      return;
    }

    if (lead) {
      lead.outreach_sent_at = now;
      const ch = state.learned_channels?.find((c) => c.source === lead!.source);
      if (ch) ch.outreach_sent += 1;
      const qs = state.learned_queries?.find((q) => q.query.toLowerCase() === lead!.query.toLowerCase());
      if (qs) qs.outreach_sent += 1;
    }
    if (agent) {
      agent.contact_channel = 'direct_live';
      agent.outreach_sent_at = now;
      agent.last_activity_ts = now;
      agent.follow_up_stage = 'sent';
      if (agent.state === 'recycled') agent.state = 'awaiting_reply';
    }
    saveState();
    res.json({ ok: true, agent_id: agent?.agent_id ?? null, lead_id: lead?.lead_id ?? null, outreach_sent_at: now });
  });

  app.post('/api/agents/reactivate', (req, res) => {
    const agentId = Number(req.body?.agent_id || 0);
    const agent = state.agents.find((a) => a.agent_id === agentId);
    if (!agent) {
      res.status(404).json({ ok: false, error: 'Agent not found.' });
      return;
    }
    agent.state = 'awaiting_reply';
    agent.follow_up_stage = 'reactivated';
    agent.last_activity_ts = Date.now();
    agent.nudged = false;
    saveState();
    res.json({ ok: true, agent });
  });

  // Upgrade previously discovered / bound leads with stronger matcher & realistic follow-up flags
  function rescoreExistingState() {
    ensureLearningState();
    let changed = false;
    for (const k of Object.keys(state.reply_cache)) {
      if (!/^[a-z]+:\d+:/.test(k)) {
        delete state.reply_cache[k];
        changed = true;
      }
    }

    if (Array.isArray(state.discovered_leads)) {
      for (const lead of state.discovered_leads) {
        const combined = `${lead.title}. ${lead.snippet}`;
        const { analysis, offer } = analyzeLead(combined, 'auto');
        const replyInfo = buildSniperReply(combined, analysis.language, offer.price_rwf, offer.title);
        if (
          lead.offer_id !== offer.offer_id ||
          lead.offer_title !== offer.title ||
          lead.analysis.composite_score !== analysis.composite_score ||
          lead.draft_reply !== replyInfo.reply
        ) {
          lead.analysis = analysis;
          lead.offer_id = offer.offer_id;
          lead.offer_title = offer.title;
          lead.draft_reply = replyInfo.reply;
          changed = true;
        }
      }
      const filtered = state.discovered_leads.filter(
        (l) => !l.title.toLowerCase().startsWith('improve hn:') && !l.title.toLowerCase().includes('hide all ')
      );
      if (filtered.length !== state.discovered_leads.length) {
        state.discovered_leads = filtered;
        changed = true;
      }
      const now = Date.now();
      state.discovered_leads.sort((a, b) => {
        const aLive = now - a.created_at <= 24 * 3600 * 1000 ? 1 : 0;
        const bLive = now - b.created_at <= 24 * 3600 * 1000 ? 1 : 0;
        if (aLive !== bLive) return bLive - aLive;
        return b.analysis.composite_score - a.analysis.composite_score;
      });
    }

    for (const agent of state.agents) {
      if (!agent.contact_channel) {
        agent.contact_channel = agent.customer_id.startsWith('tg:') ? 'direct_live' : 'public_draft';
        changed = true;
      }
      if (!agent.follow_up_stage) {
        agent.follow_up_stage =
          agent.state === 'recycled'
            ? 'recycled'
            : agent.outreach_sent_at
            ? 'sent'
            : agent.contact_channel === 'direct_live'
            ? 'sent'
            : 'waiting_outreach';
        changed = true;
      }
      if (agent.state === 'paid_complete') continue;
      if (agent.amount_paid_rwf === 0 && agent.state === 'awaiting_reply' && !isHelpSeekingPost(agent.lead_text)) {
        agent.state = 'recycled';
        agent.follow_up_stage = 'recycled';
        changed = true;
        continue;
      }
      const { analysis, offer } = analyzeLead(agent.lead_text, agent.language);
      if (
        (agent.offer_id !== offer.offer_id || agent.offer_title !== offer.title || agent.pain_score !== analysis.composite_score) &&
        agent.amount_paid_rwf === 0
      ) {
        agent.offer_id = offer.offer_id;
        agent.offer_title = offer.title;
        agent.target_quota_rwf = offer.price_rwf;
        agent.remaining_rwf = offer.price_rwf;
        agent.pain_score = analysis.composite_score;
        changed = true;
      }
    }
    if (changed) saveState();
  }

  function pickAdaptiveSitesAndQuery(cycleIndex: number): { sites: LeadSource[]; query: string } {
    ensureLearningState();
    const eligible = state.learned_channels!.filter((c) => c.source !== 'reddit');
    // Pick 2 live websites per cycle: 1 best performer (or rotate early) + 1 least-scanned/exploration site
    const byWin = [...eligible].sort((a, b) => b.win_score - a.win_score);
    const byLeastScanned = [...eligible].sort((a, b) => a.scans - b.scans);
    const first = cycleIndex < 3 ? byLeastScanned[0].source : byWin[cycleIndex % Math.min(3, byWin.length)].source;
    const secondCandidate = byLeastScanned.find((c) => c.source !== first) || byWin.find((c) => c.source !== first);
    const sites: LeadSource[] = secondCandidate ? [first, secondCandidate.source] : [first];

    const qByWin = [...state.learned_queries!].sort((a, b) => b.win_score - a.win_score);
    const qLeast = [...state.learned_queries!].sort((a, b) => a.scans - b.scans);
    const explore = cycleIndex % 3 === 1;
    const query = (explore ? qLeast[0] : qByWin[cycleIndex % Math.min(4, qByWin.length)])?.query || 'need help';
    return { sites, query };
  }

  async function runAutopilotCycle(): Promise<AutopilotState> {
    ensureLearningState();
    if (!state.autopilot) {
      state.autopilot = defaultAutopilot;
    }
    if (state.kill_switch_active) {
      state.autopilot.last_summary = 'Paused: Emergency kill-switch active.';
      state.autopilot.running = false;
      saveState();
      return state.autopilot;
    }
    if (state.autopilot.running) return state.autopilot;

    state.autopilot.running = true;
    const { sites, query } = pickAdaptiveSitesAndQuery(state.autopilot.cycles_completed);
    let newLeads = 0;
    let live24h = 0;
    let autoBound = 0;
    let nudged = 0;
    let recycled = 0;
    let tonFound = 0;
    let discoveredQuery: string | null = null;

    try {
      await refreshFxRates(false);
      // A. Adaptive multi-website live scan (2 live websites per cycle, rotating across 5 real sites)
      const existingUrls = new Set((state.discovered_leads || []).map((l) => l.source_url));
      const freshlyDiscovered: DiscoveredLead[] = [];

      for (const src of sites) {
        const { leads, error } = await scanWebsiteSource(src, query, 6, existingUrls, src === 'hacker_news' || src === 'dev_to');
        updateChannelAndQueryStats(src, query, leads, error);
        freshlyDiscovered.push(...leads);
      }

      const now = Date.now();
      newLeads = freshlyDiscovered.length;
      live24h = freshlyDiscovered.filter((l) => now - l.created_at <= 24 * 3600 * 1000).length;
      if (freshlyDiscovered.length > 0) {
        discoveredQuery = discoverWinningQuery(freshlyDiscovered);
        state.discovered_leads = [...freshlyDiscovered, ...(state.discovered_leads || [])].slice(0, 150);
        state.discovered_leads.sort((a, b) => {
          const aLive = now - a.created_at <= 24 * 3600 * 1000 ? 1 : 0;
          const bLive = now - b.created_at <= 24 * 3600 * 1000 ? 1 : 0;
          if (aLive !== bLive) return bLive - aLive;
          return b.analysis.composite_score - a.analysis.composite_score;
        });
      }

      // B. Auto-bind top fresh/live high-intent help-seeking leads (max 2 per cycle)
      const candidates = (state.discovered_leads || [])
        .filter((l) => l.bound_agent_id === null && l.analysis.composite_score >= 54)
        .filter((l) => l.source !== 'hacker_news' || isHelpSeekingPost(l.title))
        .slice(0, 2);

      for (const lead of candidates) {
        const offer = state.offers.find((o) => o.offer_id === lead.offer_id) || pickOffer(lead.title, lead.analysis.language);
        const maxId = state.agents.reduce((max, a) => Math.max(max, a.agent_id), 0);
        const agentId = maxId + 1;
        state.agents.unshift({
          agent_id: agentId,
          customer_id: `${lead.source}:${lead.author}`,
          shard_id: agentId % state.shard_count,
          state: 'awaiting_reply',
          language: lead.analysis.language,
          offer_id: offer.offer_id,
          offer_title: offer.title,
          target_quota_rwf: offer.price_rwf,
          amount_paid_rwf: 0,
          remaining_rwf: offer.price_rwf,
          nudged: false,
          pain_score: lead.analysis.composite_score,
          last_activity_ts: now,
          lead_text: `${lead.title} — ${lead.source_url}`,
          delivery_status: 'locked',
          contact_channel: 'public_draft',
          outreach_sent_at: null,
          follow_up_stage: 'waiting_outreach',
          nudge_count: 0,
        });
        lead.bound_agent_id = agentId;
        state.interactions += 1;
        autoBound += 1;
        maybeRunFastLearnCycle();
      }

      // C. REALISTIC customer follow-up timers:
      //    - Unsent public internet leads NEVER auto-recycle (they haven't even received your message yet!)
      //    - Live/contacted customers: nudge 1 at 6h, nudge 2 at 24h, recycle only after 72h silence
      for (const agent of state.agents) {
        if (agent.state === 'paid_complete' || agent.state === 'recycled' || agent.state === 'unpaid_timeout') continue;
        const isUnsentPublicLead = agent.contact_channel === 'public_draft' && !agent.outreach_sent_at;
        if (isUnsentPublicLead) {
          agent.follow_up_stage = 'waiting_outreach';
          continue;
        }
        const elapsedHours = (now - (agent.outreach_sent_at || agent.last_activity_ts)) / 3_600_000;
        if (agent.state === 'awaiting_reply' && elapsedHours >= 72) {
          agent.state = 'recycled';
          agent.follow_up_stage = 'recycled';
          recycled += 1;
        } else if (agent.state === 'awaiting_reply' && elapsedHours >= 24 && (agent.nudge_count || 0) < 2) {
          agent.nudged = true;
          agent.nudge_count = 2;
          agent.follow_up_stage = 'nudge_2';
          nudged += 1;
        } else if (agent.state === 'awaiting_reply' && elapsedHours >= 6 && (agent.nudge_count || 0) < 1) {
          agent.nudged = true;
          agent.nudge_count = 1;
          agent.follow_up_stage = 'nudge_1';
          nudged += 1;
        } else if (agent.state === 'awaiting_payment' && elapsedHours >= 72 && agent.remaining_rwf > 0) {
          agent.state = 'unpaid_timeout';
          agent.follow_up_stage = 'recycled';
          recycled += 1;
        }
      }

      // D. Live TON wallet payment check (only if configured)
      const walletAddress = process.env.TELEGRAM_WALLET_ADDRESS?.trim() || '';
      if (walletAddress) {
        const tonUrl = `https://toncenter.com/api/v2/getTransactions?address=${encodeURIComponent(walletAddress)}&limit=10`;
        const tRes = await fetch(tonUrl, { signal: AbortSignal.timeout(10000) });
        if (tRes.ok) {
          const tBody = (await tRes.json()) as {
            ok?: boolean;
            result?: Array<{
              utime?: number;
              transaction_id?: { hash?: string };
              in_msg?: { value?: string; message?: string };
            }>;
          };
          const seen = new Set(state.ledger.map((l) => l.tx_reference));
          const mode = credentialReadiness().mode;
          for (const tx of tBody.result || []) {
            const rawNano = Number(tx.in_msg?.value || '0');
            const hash = String(tx.transaction_id?.hash || '').trim();
            if (!hash || rawNano <= 0) continue;
            const ref = `TON:${hash.slice(0, 24)}`;
            const memo = String(tx.in_msg?.message || '').trim();
            const match = memo.match(/AGENT[-_\s#]*(\d+)/i);
            const targetId = match ? Number(match[1]) : null;
            if (!seen.has(ref) && targetId !== null) {
              const agent = state.agents.find((a) => a.agent_id === targetId);
              if (agent) {
                const tonAmt = rawNano / 1e9;
                const appliedRwf = Math.max(
                  1,
                  Math.round(tonAmt * fxCache.usd_per_ton * fxCache.rwf_per_usd),
                );
                const credit = Math.min(agent.remaining_rwf, appliedRwf);
                agent.amount_paid_rwf += credit;
                agent.remaining_rwf = Math.max(0, agent.target_quota_rwf - agent.amount_paid_rwf);
                agent.delivery_status = agent.remaining_rwf === 0 ? 'unlocked' : 'locked';
                agent.state = agent.remaining_rwf === 0 ? 'paid_complete' : 'awaiting_payment';
                if (agent.state === 'paid_complete') agent.follow_up_stage = 'sent';
                const linkedLead = (state.discovered_leads || []).find((l) => l.bound_agent_id === agent.agent_id);
                if (linkedLead && agent.remaining_rwf === 0) {
                  const ch = state.learned_channels?.find((c) => c.source === linkedLead.source);
                  if (ch) ch.conversions += 1;
                }
                const entry: LedgerTx = {
                  tx_reference: ref,
                  agent_id: agent.agent_id,
                  customer_id: agent.customer_id,
                  payment_channel: 'telegram_wallet',
                  amount_rwf: credit,
                  mode,
                  timestamp: (tx.utime || Math.floor(Date.now() / 1000)) * 1000,
                };
                state.ledger.unshift(entry);
                appendLedger(entry);
                seen.add(ref);
                tonFound += 1;
              }
            }
          }
        }
      }

      state.autopilot.cycles_completed += 1;
      state.autopilot.last_cycle_at = Date.now();
      state.autopilot.last_query = query;
      state.autopilot.last_sites = sites;
      state.autopilot.last_new_leads = newLeads;
      state.autopilot.last_live_24h = live24h;
      state.autopilot.last_auto_bound = autoBound;
      state.autopilot.last_nudged = nudged;
      state.autopilot.last_recycled = recycled;
      state.autopilot.last_ton_found = tonFound;
      state.autopilot.last_discovered_query = discoveredQuery;
      const learnNote = discoveredQuery ? ` | Learned query: "${discoveredQuery}"` : '';
      state.autopilot.last_summary = `Scanned [${sites.join(', ')}] for "${query}": +${newLeads} leads (${live24h} live <24h), ${autoBound} bound, ${nudged} nudged, ${recycled} recycled, ${tonFound} TON${learnNote}.`;
    } catch (err) {
      state.autopilot.last_summary = `Cycle warning: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      state.autopilot.running = false;
      saveState();
    }
    return state.autopilot;
  }

  app.post('/api/autopilot', async (req, res) => {
    const action = String(req.body?.action || 'run_now');
    if (!state.autopilot) state.autopilot = defaultAutopilot;

    if (action === 'toggle') {
      state.autopilot.enabled = Boolean(req.body?.enabled);
      saveState();
      res.json({ ok: true, autopilot: state.autopilot });
      return;
    }
    const status = await runAutopilotCycle();
    res.json({ ok: true, autopilot: status });
  });

  if (state.autopilot && state.autopilot.running) {
    state.autopilot.running = false;
    saveState();
  }
  rescoreExistingState();

  // =========================================================================
  // UPGRADED MODULAR ARCHITECTURE ROUTES (v2)
  // =========================================================================

  // Sync daemon discoveries safely into existing real discovered_leads store
  automationDaemon.configure({
    onLeadsDiscovered: (report) => {
      if (!report.leads.length) return;
      const existingUrls = new Set((state.discovered_leads || []).map((l) => l.source_url));
      const additions: DiscoveredLead[] = report.leads
        .filter((l) => l.url && !existingUrls.has(l.url))
        .slice(0, 12)
        .map((l) => {
          const lang: Language = l.lang === 'rw' || l.lang === 'fr' ? l.lang : 'en';
          const offer = pickOffer(l.title, lang);
          const analyzed = analyzeLead(l.title);
          return {
            lead_id: l.id,
            source: (l.site === 'stackoverflow' || l.site === 'stackexchange_ai'
              ? 'stackoverflow'
              : l.site === 'github_issues'
              ? 'github_issues'
              : l.site === 'hacker_news'
              ? 'hacker_news'
              : l.site === 'dev_to'
              ? 'dev_to'
              : 'github_issues') as LeadSource,
            title: l.title,
            snippet: l.excerpt,
            author: l.author,
            source_url: l.url,
            query: report.query,
            created_at: Date.parse(l.createdAt) || Date.now(),
            analysis: analyzed.analysis,
            offer_id: offer.offer_id,
            offer_title: offer.title,
            bound_agent_id: null,
            draft_reply: l.sniperPitch,
          };
        });
      if (additions.length > 0) {
        state.discovered_leads = [...additions, ...(state.discovered_leads || [])].slice(0, 200);
        saveState();
      }
    },
  });

  // 1. SWI-Prolog / Deterministic Bridge Verification
  app.get('/api/prolog/status', async (_req, res) => {
    const report = await runPrologSelfTest();
    res.json({ ok: true, ...report });
  });

  app.post('/api/prolog/selftest', async (req, res) => {
    const report = await runPrologSelfTest();
    const bindProbe = prologBindLead('probe_lead_1', 1001, [{ leadKey: 'probe_lead_1', agentId: 42 }]);
    const ledgerProbe = prologVerifyLedger(1001, 4500, [
      { txId: 'dup_tx', amountRwf: 2000, rail: 'ton' },
      { txId: 'dup_tx', amountRwf: 2000, rail: 'ton' },
    ]);
    const analysisProbe = prologDeepAnalyze(String(req.body?.text || 'urgent HTTP 500 deploy crash'), 4, 'github_issues');
    res.json({
      ok: true,
      report,
      probes: {
        duplicateBindBlocked: !bindProbe.ok && bindProbe.reason === 'duplicate_lead',
        idempotentLedger: ledgerProbe,
        timers: {
          draft: prologTimerAction('public_draft', 9999),
          contacted6h: prologTimerAction('contacted', 360),
          contacted24h: prologTimerAction('contacted', 1440),
          contacted72h: prologTimerAction('contacted', 4320),
          unpaid2m: prologTimerAction('awaiting_payment', 2),
          replyWakeup: prologTimerAction('customer_replied', 99999),
        },
        analysis: analysisProbe,
      },
    });
  });

  // 2. Resilient Multi-LLM Router
  app.get('/api/llm/status', (_req, res) => {
    res.json({ ok: true, ...getLlmProviderStatus() });
  });

  app.post('/api/llm/test', async (req, res) => {
    const message = String(req.body?.message || 'Muraho, ndashaka kumenya uko nabona preview na kwishyura').slice(0, 1000);
    const fx = await getLiveFxRates();
    const priceUsd = Number(req.body?.priceUsd || 2.99);
    const result = await generateSmartReply({
      message,
      priceUsd,
      priceRwf: Math.round(priceUsd * fx.rwfPerUsd),
      tonAddress: process.env.TELEGRAM_WALLET_ADDRESS?.trim() || '',
      agentLabel: String(req.body?.agentId || 'AGENT-LIVE'),
    });
    liveHub.recordReplyLatency(result.latencyMs);
    res.json({ ok: true, ...result });
  });

  // 3. Global Live Customer Radar (freshness-sorted, [bot] blocked)
  app.post('/api/radar/scan', async (req, res) => {
    const query = String(req.body?.query || 'help').slice(0, 60);
    const report = await runGlobalLiveRadar(query);
    res.json({ ok: true, ...report });
  });

  app.get('/api/radar/latest', async (_req, res) => {
    const latest = automationDaemon.getLastRadar() || (await runGlobalLiveRadar('help'));
    res.json({ ok: true, ...latest });
  });

  // 4. Real-Time SSE Live Service Desk & Visitor Presence
  app.get('/api/live/stream', (req, res) => {
    liveHub.attachSse(req, res);
  });

  app.get('/api/live/desk', (_req, res) => {
    const totalPaidRwf = state.ledger.reduce((sum, tx) => sum + Number(tx.amount_rwf || 0), 0);
    const totalRevenueUsd = totalPaidRwf / Math.max(1, fxCache.rwf_per_usd || 1479);
    res.json({
      ok: true,
      visitors: liveHub.getActiveVisitors(),
      messages: liveHub.getMessages(),
      sla: liveHub.getSlaMetrics(totalRevenueUsd),
    });
  });

  app.post('/api/live/presence', (req, res) => {
    const visitor = liveHub.recordPresence({
      visitorId: String(req.body?.visitorId || `v_${Date.now()}`),
      page: req.body?.page,
      tool: req.body?.tool,
      agentId: req.body?.agentId,
      status: req.body?.status,
    });
    res.json({ ok: true, visitor });
  });

  app.post('/api/live/typing', (req, res) => {
    const visitor = liveHub.recordTyping(
      String(req.body?.visitorId || 'guest'),
      String(req.body?.draftText || '')
    );
    res.json({ ok: true, visitor });
  });

  app.post('/api/live/exit-intent', (req, res) => {
    const visitor = liveHub.recordExitIntent(String(req.body?.visitorId || 'guest'));
    res.json({ ok: true, visitor });
  });

  app.post('/api/live/takeover', (req, res) => {
    const visitor = liveHub.setHumanTakeover(
      String(req.body?.visitorId || 'guest'),
      Boolean(req.body?.enabled)
    );
    res.json({ ok: true, visitor });
  });

  app.post('/api/live/message-visitor', (req, res) => {
    const visitorId = String(req.body?.visitorId || '').trim();
    const text = String(req.body?.text || '').trim();
    if (!visitorId || !text) {
      res.status(400).json({ ok: false, error: 'visitorId and text are required' });
      return;
    }
    const msg = liveHub.sendMessageToVisitor(visitorId, text, 'human', 'operator_console');
    res.json({ ok: true, message: msg });
  });

  app.post('/api/live/whispers', async (req, res) => {
    const customerMessage = String(req.body?.message || '');
    const priceUsd = Number(req.body?.priceUsd || 2.99);
    const whispers = await generateWhisperReplies(customerMessage, priceUsd);
    res.json({ ok: true, whispers });
  });

  app.post('/api/live/chat', async (req, res) => {
    const visitorId = String(req.body?.visitorId || `v_${Date.now()}`);
    const message = String(req.body?.message || '').trim().slice(0, 1200);
    const agentId = String(req.body?.agentId || 'AGENT-LIVE');
    const priceUsd = Number(req.body?.priceUsd || 2.99);
    if (!message) {
      res.status(400).json({ ok: false, error: 'message is required' });
      return;
    }
    const customerMsg = liveHub.sendMessageToVisitor(visitorId, message, 'customer');
    const visitor = liveHub.recordPresence({ visitorId, agentId, status: 'chatting' });

    if (visitor.humanTakeover) {
      res.json({
        ok: true,
        humanTakeover: true,
        customerMessage: customerMsg,
        reply: null,
        note: 'Human operator takeover is active; AI auto-reply paused.',
      });
      return;
    }

    const fx = await getLiveFxRates();
    const history = liveHub.getMessages(visitorId).slice(-8).map((m) => ({
      role: (m.role === 'customer' ? 'user' : 'assistant') as 'user' | 'assistant',
      content: m.text,
    }));
    const smart = await generateSmartReply({
      message,
      history,
      priceUsd,
      priceRwf: Math.round(priceUsd * fx.rwfPerUsd),
      tonAddress: process.env.TELEGRAM_WALLET_ADDRESS?.trim() || '',
      agentLabel: agentId,
    });
    liveHub.recordReplyLatency(smart.latencyMs);
    const aiMsg = liveHub.sendMessageToVisitor(visitorId, smart.reply, 'ai', smart.provider);
    res.json({
      ok: true,
      humanTakeover: false,
      customerMessage: customerMsg,
      aiMessage: aiMsg,
      provider: smart.provider,
      model: smart.model,
      latencyMs: smart.latencyMs,
      isRealLlm: smart.isRealLlm,
    });
  });

  // 5. Unified 6-Rail Payment & Post-Payment Experience
  app.get('/api/payments/6rails', async (req, res) => {
    const rawAgentId = String(req.query.agent_id || req.query.agent || 'AGENT-LIVE').trim();
    const numMatch = rawAgentId.match(/(\d+)/);
    const matchedAgent = numMatch
      ? state.agents.find((a) => a.agent_id === Number(numMatch[1]))
      : undefined;
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const bundle = await buildSixRailCheckout({
      agentId: matchedAgent ? `AGENT-${matchedAgent.agent_id}` : rawAgentId,
      title: String(req.query.title || matchedAgent?.offer_title || 'Instant Verified Solution'),
      category: String(req.query.category || 'code_debug'),
      basePriceUsd: req.query.price_usd ? Number(req.query.price_usd) : matchedAgent ? matchedAgent.target_quota_rwf / Math.max(1, fxCache.rwf_per_usd || 1479) : 2.99,
      regionCode: String(req.query.region || 'GLOBAL'),
      abandonedMinutes: Number(req.query.abandoned_min || 0),
      remainingRwf: matchedAgent ? matchedAgent.remaining_rwf : 1,
      baseUrl,
    });
    res.json({ ok: true, ...bundle });
  });

  app.post('/api/payments/verify-tx', async (req, res) => {
    const txHash = String(req.body?.txHash || '').trim();
    const result = await verifyTonTxHash(txHash);
    res.json(result);
  });

  app.post('/api/payments/telegram-stars-invoice', async (req, res) => {
    const chatId = req.body?.chatId;
    const agentId = String(req.body?.agentId || 'AGENT-LIVE');
    const amountStars = Number(req.body?.amountStars || 150);
    if (!chatId) {
      res.status(400).json({ ok: false, error: 'chatId is required to send a Telegram Stars invoice' });
      return;
    }
    const resp = await sendTelegramStarsInvoice({
      chatId,
      agentId,
      title: `Unlock ${agentId}`,
      description: 'Swarm Ledger verified solution unlock',
      amountStars,
    });
    res.json(resp);
  });

  app.get('/api/payments/artifact', (req, res) => {
    const rawAgent = String(req.query.agent_id || '').trim();
    const numMatch = rawAgent.match(/(\d+)/);
    const agent = numMatch ? state.agents.find((a) => a.agent_id === Number(numMatch[1])) : undefined;
    if (!agent || agent.remaining_rwf > 0) {
      res.status(402).json({
        ok: false,
        locked: true,
        error: 'Artifact remains locked until verified payment brings remaining balance to 0 RWF.',
      });
      return;
    }
    const text = buildUnlockedArtifactText({
      agentId: `AGENT-${agent.agent_id}`,
      title: agent.offer_title,
      problemText: agent.lead_text,
    });
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="AGENT-${agent.agent_id}-artifact.txt"`);
    res.send(text);
  });

  const csatRatings: Array<{ agentId: string; rating: number; comment: string; ts: string }> = [];
  app.post('/api/payments/csat', (req, res) => {
    const rating = Math.max(1, Math.min(5, Math.round(Number(req.body?.rating || 5))));
    const entry = {
      agentId: String(req.body?.agentId || 'AGENT-LIVE').slice(0, 40),
      rating,
      comment: String(req.body?.comment || '').slice(0, 300),
      ts: new Date().toISOString(),
    };
    csatRatings.unshift(entry);
    res.json({ ok: true, entry, totalRatings: csatRatings.length });
  });

  app.post('/api/webhooks/telegram-stars', (req, res) => {
    void handleTelegramWebhookModular(req, res, (agentId, chargeId, starsAmount) => {
      const numMatch = agentId.match(/(\d+)/);
      const agent = numMatch ? state.agents.find((a) => a.agent_id === Number(numMatch[1])) : undefined;
      if (!agent) return;
      const ref = `XTR:${chargeId}`;
      if (state.ledger.some((l) => l.tx_reference === ref)) return;
      const estRwf = Math.round(starsAmount * 0.02 * (fxCache.rwf_per_usd || 1479));
      const credit = Math.min(agent.remaining_rwf, Math.max(1, estRwf));
      agent.amount_paid_rwf += credit;
      agent.remaining_rwf = Math.max(0, agent.target_quota_rwf - agent.amount_paid_rwf);
      agent.delivery_status = agent.remaining_rwf === 0 ? 'unlocked' : 'locked';
      agent.state = agent.remaining_rwf === 0 ? 'paid_complete' : 'awaiting_payment';
      const entry: LedgerTx = {
        tx_reference: ref,
        agent_id: agent.agent_id,
        customer_id: agent.customer_id,
        payment_channel: 'telegram_wallet',
        amount_rwf: credit,
        mode: credentialReadiness().mode,
        timestamp: Date.now(),
      };
      state.ledger.unshift(entry);
      appendLedger(entry);
      saveState();
    });
  });

  // 6. Hands-Free Automation Daemon, Panic Breakout Evolution & Self-Coding VM
  app.get('/api/evolution/status', (_req, res) => {
    res.json({
      ok: true,
      daemon: automationDaemon.getSnapshot(),
      skills: loadDynamicSkills(),
      llm: getLlmProviderStatus(),
    });
  });

  app.post('/api/evolution/toggle', (req, res) => {
    automationDaemon.setAutopilot(Boolean(req.body?.enabled));
    res.json({ ok: true, daemon: automationDaemon.getSnapshot() });
  });

  app.post('/api/evolution/run-cycle', async (_req, res) => {
    const report = await automationDaemon.runCycle('manual');
    res.json({ ok: true, daemon: automationDaemon.getSnapshot(), radar: report });
  });

  app.post('/api/evolution/panic-test', (req, res) => {
    const zeroScans = Number(req.body?.zeroScans ?? 2);
    const minutesIdle = Number(req.body?.minutesIdle ?? 16);
    const outcome = automationDaemon.triggerBreakoutPanic(zeroScans, minutesIdle);
    res.json({
      ok: true,
      ...outcome,
      daemon: automationDaemon.getSnapshot(),
    });
  });

  app.get('/api/skills/list', (_req, res) => {
    res.json({ ok: true, skills: loadDynamicSkills() });
  });

  app.post('/api/skills/generate', (req, res) => {
    const name = String(req.body?.name || 'Auto Triage Helper').slice(0, 60);
    const skill = generateAndTestSkill({
      name,
      description: req.body?.description ? String(req.body.description).slice(0, 200) : undefined,
      category: req.body?.category,
      customCode: typeof req.body?.customCode === 'string' ? req.body.customCode : undefined,
      testInput: req.body?.testInput,
    });
    res.json({ ok: true, skill });
  });

  app.post('/api/skills/run', (req, res) => {
    const skillId = String(req.body?.skillId || '');
    const result = runExistingSkill(skillId, req.body?.input ?? {});
    res.json(result);
  });

  // 7. Interactive Mini-Tools Showcase (/?intake=1 & /?tool=debug|cv|audit)
  app.get('/api/mini-tools', (_req, res) => {
    res.json({ ok: true, tools: automationDaemon.getMiniTools() });
  });

  app.post('/api/mini-tools/run', (req, res) => {
    const slug = String(req.body?.slug || 'debug').toLowerCase();
    const text = String(req.body?.text || '').trim().slice(0, 4000);
    if (!text) {
      res.status(400).json({ ok: false, error: 'Please paste text or an error log first.' });
      return;
    }
    const skillMap: Record<string, string> = {
      debug: 'instant_stacktrace_triage',
      'instant-error-triage': 'instant_stacktrace_triage',
      cv: 'cv_ats_keyword_scorer',
      'cv-ats-booster': 'cv_ats_keyword_scorer',
      audit: 'landing_conversion_audit',
    };
    const skillSlug = skillMap[slug] || 'instant_stacktrace_triage';
    const vmOut = runExistingSkill(skillSlug, { text });
    const analysis = prologDeepAnalyze(text, 2, `mini_tool_${slug}`);
    res.json({
      ok: true,
      slug,
      skillSlug,
      sandboxResult: vmOut,
      analysis,
      watermarkedPreview: [
        `[WATERMARKED PREVIEW · FREE DIAGNOSTIC]`,
        `Detected language: ${analysis.lang.toUpperCase()} · Category: ${analysis.category}`,
        `Urgency score: ${analysis.urgencyScore}/100 · Recommended fix price: $${analysis.recommendedPriceUsd.toFixed(2)}`,
        `Preview output: ${JSON.stringify(vmOut.output || {})}`,
        `Unlock full step-by-step patch & copy-paste checklist via Checkout.`,
      ].join('\n'),
    });
  });

  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(ROOT_DIR, 'dist'));
  if (isProd) {
    app.use(express.static(path.join(ROOT_DIR, 'dist')));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(ROOT_DIR, 'dist', 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Swarm Ledger Console running on http://0.0.0.0:${PORT}`);
    liveHub.startHeartbeat();
    automationDaemon.start();
    // Start live autonomous cycle immediately after boot + every 3 minutes
    setTimeout(() => {
      if (state.autopilot?.enabled && !state.kill_switch_active) {
        void runAutopilotCycle();
      }
    }, 4000);
    setInterval(() => {
      if (state.autopilot?.enabled && !state.kill_switch_active) {
        void runAutopilotCycle();
      }
    }, 180_000);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
