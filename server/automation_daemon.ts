import { mutateBreakoutStrategy, promoteAlphaChannel, type BreakoutStrategyResult } from "./prolog_bridge.js";
import { runGlobalLiveRadar, type LiveRadarReport } from "./live_radar.js";
import { generateAndTestSkill, type DynamicSkillRecord } from "./self_coding_vm.js";
import { liveHub } from "./live_service_sse.js";

export interface ActivityEvent {
  id: string;
  ts: string;
  kind: "scan" | "panic" | "invention" | "outbound" | "skill" | "system";
  message: string;
}

export interface InventedMiniTool {
  slug: string;
  title: string;
  titleRw: string;
  titleFr: string;
  category: "code_debug" | "cv_optimization" | "landing_audit";
  priceUsd: number;
  summary: string;
  promptPlaceholder: string;
  inventedAt: string;
  sourceReason: string;
}

export interface DaemonSnapshot {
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
  inventedMiniTools: InventedMiniTool[];
  activityTicker: ActivityEvent[];
}

class AutomationDaemon {
  private fullAutopilot = true;
  private running = false;
  private timer: NodeJS.Timeout | null = null;
  private cycleCount = 0;
  private intervalSec = 60;
  private lastRunAt: string | null = null;
  private consecutiveZeroHotScans = 0;
  private panicModeActive = false;
  private panicReason = "healthy";
  private activeKeywords = ["help", "bug", "error", "deploy", "typescript", "api"];
  private lastRadar: LiveRadarReport | null = null;
  private bestChannel = "github_issues";
  private inventedMiniTools: InventedMiniTool[] = [
    {
      slug: "debug",
      title: "Instant Error & Code Debug",
      titleRw: "Gukosora Error ya Code Vuba",
      titleFr: "Debug Instantane de Code",
      category: "code_debug",
      priceUsd: 2.99,
      summary: "Paste an error message, HTTP 500 log, or broken snippet to get a watermarked root-cause preview.",
      promptPlaceholder: "Paste your error log or broken snippet...",
      inventedAt: new Date().toISOString(),
      sourceReason: "core_intake_tool",
    },
    {
      slug: "cv",
      title: "CV & ATS Score Booster",
      titleRw: "Kuvugurura CV & ATS Score",
      titleFr: "Optimiseur CV & Score ATS",
      category: "cv_optimization",
      priceUsd: 2.49,
      summary: "Check metrics, action verbs, and keyword alignment against your target role.",
      promptPlaceholder: "Paste your role title + CV summary...",
      inventedAt: new Date().toISOString(),
      sourceReason: "core_intake_tool",
    },
    {
      slug: "audit",
      title: "Landing Page Conversion Audit",
      titleRw: "Audit ya Landing Page & Conversion",
      titleFr: "Audit Conversion Landing Page",
      category: "landing_audit",
      priceUsd: 3.49,
      summary: "Inspect headline clarity, CTA strength, price visibility, and trust signals.",
      promptPlaceholder: "Paste your hero headline, offer, and CTA text...",
      inventedAt: new Date().toISOString(),
      sourceReason: "core_intake_tool",
    },
  ];
  private activityTicker: ActivityEvent[] = [];
  private onLeadsDiscovered?: (report: LiveRadarReport) => void;

  configure(options: { onLeadsDiscovered?: (report: LiveRadarReport) => void }) {
    this.onLeadsDiscovered = options.onLeadsDiscovered;
  }

  log(kind: ActivityEvent["kind"], message: string) {
    const evt: ActivityEvent = {
      id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ts: new Date().toISOString(),
      kind,
      message,
    };
    this.activityTicker.unshift(evt);
    if (this.activityTicker.length > 60) {
      this.activityTicker = this.activityTicker.slice(0, 60);
    }
    liveHub.broadcast("daemon_activity", evt);
  }

  setAutopilot(enabled: boolean) {
    this.fullAutopilot = Boolean(enabled);
    this.log("system", `FULL AUTOPILOT switched ${this.fullAutopilot ? "ON" : "OFF"}`);
    if (this.fullAutopilot) {
      this.start();
    } else if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  start() {
    if (this.timer) return;
    this.log("system", `Automation daemon active (cycle every ${this.intervalSec}s)`);
    // Initial delayed run so boot stays fast.
    setTimeout(() => {
      if (this.fullAutopilot) {
        void this.runCycle("boot");
      }
    }, 4000);
    this.timer = setInterval(() => {
      if (this.fullAutopilot) {
        void this.runCycle("scheduled");
      }
    }, this.intervalSec * 1000);
    if (typeof this.timer.unref === "function") {
      this.timer.unref();
    }
  }

  async runCycle(trigger: "boot" | "scheduled" | "manual" = "manual"): Promise<LiveRadarReport | null> {
    if (this.running) return this.lastRadar;
    this.running = true;
    try {
      this.cycleCount += 1;
      const kw = this.activeKeywords[this.cycleCount % this.activeKeywords.length] || "help";
      const report = await runGlobalLiveRadar(kw);
      this.lastRadar = report;
      this.lastRunAt = report.scannedAt;

      const channelScores = report.sites
        .filter((s) => s.ok)
        .map((s) => ({ channel: s.site, score: s.found * 10 - Math.min(5, Math.floor(s.latencyMs / 1000)) }));
      this.bestChannel = promoteAlphaChannel(channelScores);

      if (report.hotLeadsCount === 0) {
        this.consecutiveZeroHotScans += 1;
      } else {
        this.consecutiveZeroHotScans = 0;
        this.panicModeActive = false;
        this.panicReason = "healthy";
      }

      this.log(
        "scan",
        `[${trigger}] Scanned ${report.sites.filter((s) => s.ok).length}/${report.sites.length} live sites ("${kw}"): ${report.totalLeads} leads (${report.hotLeadsCount} hot, ${report.botsBlocked} bots blocked). Best: ${this.bestChannel}`
      );

      if (this.onLeadsDiscovered) {
        this.onLeadsDiscovered(report);
      }

      const minutesIdle = liveHub.getMinutesSinceLastCustomerChat();
      if (this.consecutiveZeroHotScans >= 2 || minutesIdle >= 15) {
        this.triggerBreakoutPanic(this.consecutiveZeroHotScans >= 2 ? this.consecutiveZeroHotScans : 2, minutesIdle);
      }

      await this.tryOptionalOutboundWebhook(report);
      return report;
    } catch (err: any) {
      this.log("system", `Daemon scan warning: ${String(err?.message || err).slice(0, 100)}`);
      return null;
    } finally {
      this.running = false;
    }
  }

  triggerBreakoutPanic(forceZeroScans = 2, forceMinutesIdle = 16): {
    strategy: BreakoutStrategyResult;
    addedTools: InventedMiniTool[];
    generatedSkill: DynamicSkillRecord;
  } {
    const strategy = mutateBreakoutStrategy(forceZeroScans, forceMinutesIdle, this.activeKeywords);
    this.panicModeActive = strategy.panicActive;
    this.panicReason = strategy.reason;
    this.activeKeywords = strategy.mutatedKeywords;

    const addedTools: InventedMiniTool[] = [];
    for (const t of strategy.newMiniTools) {
      if (!this.inventedMiniTools.some((existing) => existing.slug === t.slug)) {
        const invented: InventedMiniTool = {
          ...t,
          inventedAt: new Date().toISOString(),
          sourceReason: strategy.reason,
        };
        this.inventedMiniTools.unshift(invented);
        addedTools.push(invented);
      }
    }

    const generatedSkill = generateAndTestSkill({
      name: `Breakout Triage ${this.cycleCount || 1}`,
      description: `Auto-synthesized during Zero-Lead Panic Breakout (${strategy.reason})`,
      category: "debug",
    });

    this.log(
      "panic",
      `ZERO-LEAD PANIC BREAKOUT (${strategy.reason}): mutated ${strategy.mutatedKeywords.length} keywords, invented ${addedTools.length} mini-tools, skill ${generatedSkill.verificationBadge}`
    );
    return { strategy, addedTools, generatedSkill };
  }

  private async tryOptionalOutboundWebhook(report: LiveRadarReport) {
    const webhookUrl = process.env.OUTREACH_WEBHOOK_URL?.trim();
    if (!webhookUrl || !report.leads.length) return;
    // Allow only https:// outbound webhook URLs configured by operator env var.
    if (!webhookUrl.startsWith("https://")) return;
    try {
      const top = report.leads[0];
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "swarm_automation_daemon",
          lead: top,
          intakeUrl: `/?intake=1&src=auto_${top.id}`,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      this.log("outbound", `Dispatched hottest lead (${top.site}) to configured OUTREACH_WEBHOOK_URL`);
    } catch (err: any) {
      this.log("outbound", `Webhook dispatch skipped: ${String(err?.message || err).slice(0, 80)}`);
    }
  }

  getLastRadar(): LiveRadarReport | null {
    return this.lastRadar;
  }

  getMiniTools(): InventedMiniTool[] {
    return this.inventedMiniTools;
  }

  getSnapshot(): DaemonSnapshot {
    return {
      fullAutopilot: this.fullAutopilot,
      running: this.running,
      cycleCount: this.cycleCount,
      intervalSec: this.intervalSec,
      lastRunAt: this.lastRunAt,
      lastRadarSummary: this.lastRadar
        ? {
            totalLeads: this.lastRadar.totalLeads,
            hotLeadsCount: this.lastRadar.hotLeadsCount,
            botsBlocked: this.lastRadar.botsBlocked,
            bestChannel: this.bestChannel,
          }
        : null,
      consecutiveZeroHotScans: this.consecutiveZeroHotScans,
      panicModeActive: this.panicModeActive,
      panicReason: this.panicReason,
      activeKeywords: this.activeKeywords,
      outboundChannelsConfigured: {
        devtoApi: Boolean(process.env.DEVTO_API_KEY?.trim()),
        hashnodeApi: Boolean(process.env.HASHNODE_TOKEN?.trim()),
        outreachWebhook: Boolean(process.env.OUTREACH_WEBHOOK_URL?.trim()),
      },
      inventedMiniTools: this.inventedMiniTools,
      activityTicker: this.activityTicker.slice(0, 30),
    };
  }
}

export const automationDaemon = new AutomationDaemon();
