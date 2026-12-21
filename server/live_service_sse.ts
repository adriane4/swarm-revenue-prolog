import type { Request, Response } from "express";

export interface LiveVisitorState {
  visitorId: string;
  page: string;
  tool?: string;
  agentId?: string;
  status: "online" | "typing" | "exit_intent" | "chatting";
  draftText?: string;
  lastSeenMs: number;
  joinedAt: string;
  proactiveMessage?: string;
  humanTakeover: boolean;
}

export interface LiveSupportMessage {
  id: string;
  visitorId: string;
  agentId?: string;
  role: "customer" | "ai" | "human" | "system";
  text: string;
  provider?: string;
  timestamp: string;
}

class LiveServiceHub {
  private clients = new Set<Response>();
  private visitors = new Map<string, LiveVisitorState>();
  private messages: LiveSupportMessage[] = [];
  private replyLatenciesMs: number[] = [];
  private lastCustomerChatMs = Date.now();
  private heartbeatTimer: NodeJS.Timeout | null = null;

  startHeartbeat() {
    if (this.heartbeatTimer) return;
    this.heartbeatTimer = setInterval(() => {
      this.pruneStaleVisitors();
      this.broadcast("heartbeat", {
        ts: new Date().toISOString(),
        onlineVisitors: this.getActiveVisitors().length,
        sseClients: this.clients.size,
      });
    }, 3000);
    if (typeof this.heartbeatTimer.unref === "function") {
      this.heartbeatTimer.unref();
    }
  }

  attachSse(req: Request, res: Response) {
    this.startHeartbeat();
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    if (typeof res.flushHeaders === "function") res.flushHeaders();

    this.clients.add(res);
    res.write(
      `event: init\ndata: ${JSON.stringify({
        ts: new Date().toISOString(),
        visitors: this.getActiveVisitors(),
        recentMessages: this.messages.slice(-40),
        sla: this.getSlaMetrics(),
      })}\n\n`
    );

    req.on("close", () => {
      this.clients.delete(res);
    });
  }

  broadcast(event: string, data: any) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of this.clients) {
      try {
        client.write(payload);
      } catch {
        this.clients.delete(client);
      }
    }
  }

  private pruneStaleVisitors() {
    const cutoff = Date.now() - 120_000;
    for (const [id, v] of this.visitors.entries()) {
      if (v.lastSeenMs < cutoff) {
        this.visitors.delete(id);
      }
    }
  }

  recordPresence(input: {
    visitorId: string;
    page?: string;
    tool?: string;
    agentId?: string;
    status?: LiveVisitorState["status"];
  }): LiveVisitorState {
    const id = String(input.visitorId || "").trim().slice(0, 64) || `v_${Date.now()}`;
    const existing = this.visitors.get(id);
    const now = new Date().toISOString();
    const state: LiveVisitorState = {
      visitorId: id,
      page: String(input.page || existing?.page || "/?intake=1").slice(0, 120),
      tool: input.tool ?? existing?.tool,
      agentId: input.agentId ?? existing?.agentId,
      status: input.status ?? existing?.status ?? "online",
      draftText: existing?.draftText,
      lastSeenMs: Date.now(),
      joinedAt: existing?.joinedAt || now,
      proactiveMessage: existing?.proactiveMessage,
      humanTakeover: existing?.humanTakeover ?? false,
    };
    this.visitors.set(id, state);
    this.broadcast("presence", { visitor: state, onlineCount: this.getActiveVisitors().length });
    return state;
  }

  recordTyping(visitorId: string, draftText: string) {
    const v = this.recordPresence({ visitorId, status: draftText.trim() ? "typing" : "online" });
    v.draftText = String(draftText || "").slice(0, 200);
    this.visitors.set(v.visitorId, v);
    this.broadcast("typing", { visitorId: v.visitorId, isTyping: Boolean(v.draftText), draftPreview: v.draftText });
    return v;
  }

  recordExitIntent(visitorId: string): LiveVisitorState {
    const v = this.recordPresence({ visitorId, status: "exit_intent" });
    v.proactiveMessage = "Before you go — get a watermarked preview free or unlock 30% off fast-action help right now.";
    this.visitors.set(v.visitorId, v);
    this.broadcast("exit_intent", { visitor: v });
    return v;
  }

  setHumanTakeover(visitorId: string, enabled: boolean): LiveVisitorState {
    const v = this.recordPresence({ visitorId });
    v.humanTakeover = Boolean(enabled);
    this.visitors.set(v.visitorId, v);
    this.broadcast("takeover", { visitorId: v.visitorId, humanTakeover: v.humanTakeover });
    return v;
  }

  sendMessageToVisitor(visitorId: string, text: string, role: LiveSupportMessage["role"] = "human", provider?: string) {
    const cleanText = String(text || "").trim().slice(0, 1200);
    const v = this.recordPresence({ visitorId, status: "chatting" });
    if (role === "human" || role === "ai") {
      v.proactiveMessage = cleanText;
      this.visitors.set(v.visitorId, v);
    }
    if (role === "customer") {
      this.lastCustomerChatMs = Date.now();
    }
    const msg: LiveSupportMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      visitorId: v.visitorId,
      agentId: v.agentId,
      role,
      text: cleanText,
      provider,
      timestamp: new Date().toISOString(),
    };
    this.messages.push(msg);
    if (this.messages.length > 200) {
      this.messages = this.messages.slice(-200);
    }
    this.broadcast("message", { message: msg });
    return msg;
  }

  recordReplyLatency(ms: number) {
    if (Number.isFinite(ms) && ms >= 0) {
      this.replyLatenciesMs.push(ms);
      if (this.replyLatenciesMs.length > 50) {
        this.replyLatenciesMs = this.replyLatenciesMs.slice(-50);
      }
    }
  }

  getActiveVisitors(): LiveVisitorState[] {
    this.pruneStaleVisitors();
    return Array.from(this.visitors.values()).sort((a, b) => b.lastSeenMs - a.lastSeenMs);
  }

  getMessages(visitorId?: string): LiveSupportMessage[] {
    if (!visitorId) return this.messages.slice(-80);
    return this.messages.filter((m) => m.visitorId === visitorId).slice(-80);
  }

  getMinutesSinceLastCustomerChat(): number {
    return Math.max(0, (Date.now() - this.lastCustomerChatMs) / 60000);
  }

  getSlaMetrics(totalRevenueUsd = 0) {
    const avgReplyMs = this.replyLatenciesMs.length
      ? Math.round(this.replyLatenciesMs.reduce((a, b) => a + b, 0) / this.replyLatenciesMs.length)
      : 0;
    return {
      onlineVisitors: this.getActiveVisitors().length,
      sseClients: this.clients.size,
      avgReplyMs,
      totalMessages: this.messages.length,
      revenueVelocityUsdHr: Math.round(totalRevenueUsd * 100) / 100,
    };
  }
}

export const liveHub = new LiveServiceHub();
