export type AgentState = 'awaiting_reply' | 'awaiting_payment' | 'paid_complete' | 'recycled' | 'unpaid_timeout';
export type Language = 'en' | 'rw' | 'fr' | 'mixed';
export type PaymentChannel = 'mtn_momo' | 'telegram_wallet';

export interface LeadAnalysis {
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

export interface AgentRecord {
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

export interface ChatMessage {
  role: 'customer' | 'agent';
  text: string;
  ts: number;
  source?: 'gemini_helium' | 'built_in_rules_free' | 'deterministic_rule_zero_cost';
  include_ton_checkout?: boolean;
}

export interface MicroOffer {
  offer_id: string;
  title: string;
  hook_template: string;
  price_rwf: number;
  language: Language;
  created_by: 'seed' | 'invention';
}

export interface StrategyWeight {
  strategy_id: string;
  weight: number;
  wins: number;
  label: string;
}

export interface LearnedPattern {
  pattern_id: string;
  pain_tag: string;
  winning_hook: string;
  confidence: number;
  timestamp: number;
}

export interface LedgerTx {
  tx_reference: string;
  agent_id: number;
  customer_id: string;
  payment_channel: PaymentChannel;
  amount_rwf: number;
  mode: 'sandbox_ready' | 'ton_live' | 'live_enforced';
  timestamp: number;
}

export interface ShardBucket {
  bucket: number;
  range: string;
  active: number;
  complete: number;
  pending_rwf: number;
  status: 'idle' | 'active' | 'complete' | 'timeout';
}

export interface TelemetrySummary {
  target_agents: number;
  active_agents: number;
  verified_complete_agents: number;
  shards_configured: number;
  total_remaining_rwf: number;
  total_revenue_rwf: number;
  compute_cost_usd: number;
  cache_first_pct: number;
  interactions: number;
  kill_switch_active: boolean;
  payment: {
    mode: 'sandbox_ready' | 'ton_live' | 'live_enforced';
    momo_api_key_set: boolean;
    momo_subscription_key_set: boolean;
    momo_user_id_set: boolean;
    momo_env: string;
    telegram_wallet_address_set: boolean;
    telegram_bot_token_set: boolean;
    hf_token_set: boolean;
    hf_space_id_set: boolean;
    github_token_set?: boolean;
  };
  cache: {
    cache_hits: number;
    llm_fallbacks: number;
  };
  circuit_breaker: {
    state: 'closed' | 'open';
    reason: string;
  };
}

export type LeadSource =
  | 'hacker_news'
  | 'stackoverflow'
  | 'github_issues'
  | 'dev_to'
  | 'stackexchange'
  | 'reddit';

export interface DiscoveredLead {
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

export interface ChannelStat {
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

export interface QueryStat {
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

export interface AutopilotState {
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

export interface FxRates {
  rwf_per_usd: number;
  eur_per_usd: number;
  kes_per_usd: number;
  ugx_per_usd: number;
  usd_per_ton: number;
  updated_at: number;
  live: boolean;
}

export interface TelemetryPayload {
  summary: TelemetrySummary;
  agents: AgentRecord[];
  offers: MicroOffer[];
  patterns: LearnedPattern[];
  strategy_weights: StrategyWeight[];
  ledger: LedgerTx[];
  discovered_leads?: DiscoveredLead[];
  autopilot?: AutopilotState;
  learned_channels?: ChannelStat[];
  learned_queries?: QueryStat[];
  fx?: FxRates;
  public_ton_address?: string | null;
  shards: ShardBucket[];
}

export interface SelfTestResult {
  all_passed: boolean;
  checked_at: string;
  checks: Array<{
    name: string;
    passed: boolean;
    detail: string;
    ms: number;
  }>;
}
