import crypto from "node:crypto";
import type { Request, Response } from "express";
import { generateSmartReply } from "./llm_router.js";
import { getLiveFxRates } from "./payments_6rails.js";
import { liveHub } from "./live_service_sse.js";

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function sendTelegramApi(method: string, payload: Record<string, any>) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return { ok: false, skipped: true, reason: "TELEGRAM_BOT_TOKEN not set" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function sendTelegramStarsInvoice(params: {
  chatId: number | string;
  agentId: string;
  title: string;
  description: string;
  amountStars: number;
}) {
  return sendTelegramApi("sendInvoice", {
    chat_id: params.chatId,
    title: params.title.slice(0, 32),
    description: params.description.slice(0, 250),
    payload: `stars:${params.agentId}`,
    currency: "XTR",
    prices: [{ label: "Solution Unlock", amount: Math.max(1, Math.round(params.amountStars)) }],
  });
}

export async function handleTelegramWebhookModular(
  req: Request,
  res: Response,
  onStarsPaid?: (agentId: string, chargeId: string, starsAmount: number) => void
) {
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (expectedSecret) {
    const provided = String(req.headers["x-telegram-bot-api-secret-token"] || "");
    if (!timingSafeEquals(provided, expectedSecret)) {
      return res.status(401).json({ ok: false, error: "Invalid Telegram webhook secret" });
    }
  }

  const update = req.body || {};

  // 1) Pre-checkout confirmation for Telegram Stars (XTR)
  if (update.pre_checkout_query?.id) {
    await sendTelegramApi("answerPreCheckoutQuery", {
      pre_checkout_query_id: update.pre_checkout_query.id,
      ok: true,
    });
    return res.json({ ok: true, handled: "pre_checkout_query" });
  }

  const message = update.message || update.channel_post;
  if (!message) {
    return res.json({ ok: true, ignored: true });
  }

  const chatId = message.chat?.id;
  const chatType = message.chat?.type || "private";
  const text = String(message.text || "").trim();

  // 2) Successful Telegram Stars payment auto-fulfillment
  if (message.successful_payment && chatId) {
    const sp = message.successful_payment;
    const payload = String(sp.invoice_payload || "");
    const agentId = payload.startsWith("stars:") ? payload.slice(6) : "AGENT-STARS";
    const chargeId = String(sp.telegram_payment_charge_id || `xtr_${Date.now()}`);
    const amountStars = Number(sp.total_amount || 0);
    if (onStarsPaid) onStarsPaid(agentId, chargeId, amountStars);
    liveHub.sendMessageToVisitor(
      `tg_${chatId}`,
      `Payment confirmed (${amountStars} Telegram Stars · ${chargeId}). Order ${agentId} unlocked!`,
      "system"
    );
    await sendTelegramApi("sendMessage", {
      chat_id: chatId,
      text: `Payment confirmed (${amountStars} Stars). Your solution for ${agentId} is unlocked!`,
    });
    return res.json({ ok: true, handled: "successful_payment", agentId, chargeId });
  }

  if (!text || !chatId) {
    return res.json({ ok: true, ignored: true });
  }

  // 3) Group / Channel keyword auto-responder -> DM funnel link
  if (chatType === "group" || chatType === "supergroup") {
    const hot = /help|bug|error|fix|cv|resume|audit|urgent|mfasha|ikibazo/i.test(text);
    if (!hot) return res.json({ ok: true, handled: "group_ignored" });
    const botUsername = process.env.TELEGRAM_BOT_USERNAME?.trim();
    const linkLine = botUsername
      ? `Tap to get an instant watermarked preview: https://t.me/${botUsername}?start=AGENT-TG`
      : `Reply directly or open our live intake desk for a watermarked preview.`;
    await sendTelegramApi("sendMessage", {
      chat_id: chatId,
      reply_to_message_id: message.message_id,
      text: `Spotted your request — ${linkLine}`,
    });
    return res.json({ ok: true, handled: "group_keyword_reply" });
  }

  // 4) Direct message live closer powered by llm_router.ts
  const fx = await getLiveFxRates();
  const visitorId = `tg_${chatId}`;
  liveHub.sendMessageToVisitor(visitorId, text, "customer");
  const smart = await generateSmartReply({
    message: text,
    priceUsd: 2.99,
    priceRwf: Math.round(2.99 * fx.rwfPerUsd),
    tonAddress: process.env.TELEGRAM_WALLET_ADDRESS?.trim() || "",
    agentLabel: `AGENT-TG-${String(chatId).slice(-4)}`,
  });
  liveHub.sendMessageToVisitor(visitorId, smart.reply, "ai", smart.provider);
  await sendTelegramApi("sendMessage", {
    chat_id: chatId,
    text: smart.reply,
  });
  return res.json({ ok: true, handled: "dm_reply", provider: smart.provider });
}
