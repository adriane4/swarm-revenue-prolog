import { deepAnalyzeLead, type SupportedLang } from "./prolog_bridge.js";

export type LlmProvider = "groq" | "openrouter" | "huggingface" | "prolog_closer";

export interface LlmReplyRequest {
  message: string;
  history?: Array<{ role: "user" | "assistant" | "system"; content: string }>;
  systemContext?: string;
  langHint?: SupportedLang;
  priceUsd?: number;
  priceRwf?: number;
  tonAddress?: string;
  agentLabel?: string;
  previewSummary?: string;
}

export interface LlmReplyResult {
  reply: string;
  provider: LlmProvider;
  model: string;
  latencyMs: number;
  fallbackChain: Array<{ provider: LlmProvider; status: "ok" | "skipped_no_key" | "error"; reason?: string }>;
  lang: SupportedLang;
  isRealLlm: boolean;
}

const SYSTEM_BASE = `You are a concise, honest live specialist helping a real customer solve their exact problem (code debug, CV/ATS review, landing page audit, or workflow automation).
Rules:
- Reply in the SAME language the customer used (Kinyarwanda, English, or French).
- Be specific, helpful, and never claim fake reviews or fake payments.
- Keep responses under 90 words, clear and easy to scan.
- If the customer asks to pay or agrees to buy, include the exact price in USD and RWF plus the public TON wallet address & memo if provided.`;

async function fetchJsonWithTimeout(url: string, init: RequestInit, timeoutMs = 8000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status}: ${txt.slice(0, 120)}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function buildPrologSmartReply(req: LlmReplyRequest): { reply: string; lang: SupportedLang } {
  const analysis = deepAnalyzeLead(req.message, 2, "live_chat");
  const lang = req.langHint || analysis.lang;
  const priceUsd = Number(req.priceUsd ?? analysis.recommendedPriceUsd).toFixed(2);
  const priceRwf = Math.round(req.priceRwf ?? Number(priceUsd) * 1479).toLocaleString("en-US");
  const addr = req.tonAddress ? req.tonAddress : "";
  const memo = req.agentLabel || "AGENT-LIVE";

  if (analysis.objection === "payment_ready") {
    if (lang === "rw") {
      return {
        lang,
        reply: addr
          ? `Urakoze cyane! Igiciro ni $${priceUsd} (${priceRwf} RWF). Ohereza TON kuri adresse ya public:\n${addr}\nMemo: ${memo}\n(Cyangwa koresha Karte/MoMo/Stars mu gice cya Checkout). Numara kwishyura, kanda "Verify Payment" tukugenzure live.`
          : `Urakoze! Igiciro ni $${priceUsd} (${priceRwf} RWF). Fungura Checkout kugira ngo uhitemo uburyo bwo kwishyura (TON, Stars, Karte cyangwa MoMo).`,
      };
    }
    if (lang === "fr") {
      return {
        lang,
        reply: addr
          ? `Parfait ! Le tarif est de $${priceUsd} (${priceRwf} RWF). Adresse TON publique :\n${addr}\nMemo : ${memo}\nVous pouvez aussi utiliser Carte, Telegram Stars ou Mobile Money dans le panneau Checkout.`
          : `Parfait ! Le tarif est de $${priceUsd} (${priceRwf} RWF). Ouvrez le panneau Checkout pour payer par TON, Carte, Stars ou Mobile Money.`,
      };
    }
    return {
      lang,
      reply: addr
        ? `Ready when you are! Total is $${priceUsd} (${priceRwf} RWF). Public TON address:\n${addr}\nMemo: ${memo}\nYou can also pay via Card, Telegram Stars, USDT, or Mobile Money in the Checkout drawer — then tap Verify.`
        : `Ready when you are! Total is $${priceUsd} (${priceRwf} RWF). Open the Checkout drawer to pick TON, Card, Stars, USDT, or Mobile Money.`,
    };
  }

  if (analysis.objection === "trust_objection") {
    if (lang === "rw") {
      return {
        lang,
        reply: `Birumvikana kubaza mbere yo kwishyura. Turaguha preview y'igisubizo ifite watermark mbere yo kwishyura $${priceUsd} (${priceRwf} RWF). Kwishyura bikorwa live kuri blockchain (toncenter) cyangwa checkout isanzwe — nta kintu gihimbano.`,
      };
    }
    if (lang === "fr") {
      return {
        lang,
        reply: `C'est normal de verifier d'abord. Vous voyez un apercu filigrane de la solution avant de payer $${priceUsd} (${priceRwf} RWF). La verification TON est directe sur la blockchain.`,
      };
    }
    return {
      lang,
      reply: `Fair question — you inspect a watermarked preview of the exact fix before paying $${priceUsd} (${priceRwf} RWF). TON transactions verify directly on-chain with zero fake confirmations.`,
    };
  }

  if (analysis.objection === "price_objection") {
    const discUsd = (Number(priceUsd) * 0.7).toFixed(2);
    if (lang === "rw") {
      return {
        lang,
        reply: `Twakugabanyije 30% nonaha: aho kuba $${priceUsd}, urishyura $${discUsd} gusa (wumva preview mbere). Vuga niba ushaka gufungura checkout ubu.`,
      };
    }
    return {
      lang,
      reply: `Unlocked a 30% fast-action discount: $${discUsd} instead of $${priceUsd}, and you still review the preview first. Want me to open the checkout link?`,
    };
  }

  const previewNote = req.previewSummary ? ` ${req.previewSummary}` : "";
  if (lang === "rw") {
    return {
      lang,
      reply: `${analysis.sniperPitch}${previewNote} Nsobanurira byinshi ku kibazo cyawe (cyangwa vuga "ndemeye kwishyura" nguhe adresse ya TON/Checkout).`,
    };
  }
  if (lang === "fr") {
    return {
      lang,
      reply: `${analysis.sniperPitch}${previewNote} Decrivez votre erreur ou dites "payer" pour recevoir le lien Checkout (TON, Carte, Stars, MoMo).`,
    };
  }
  return {
    lang,
    reply: `${analysis.sniperPitch}${previewNote} Share one extra detail (error log or target goal) and I will prepare your preview immediately — or say "pay" for Checkout.`,
  };
}

export function getLlmProviderStatus() {
  return {
    groqConfigured: Boolean(process.env.GROQ_API_KEY?.trim()),
    openrouterConfigured: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
    hfConfigured: Boolean(process.env.HF_TOKEN?.trim()),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    prologFallbackReady: true,
    note: "Router tries GROQ (llama-3.3-70b) -> OpenRouter -> Hugging Face Inference -> Prolog Psychology Closer (free deterministic fallback).",
  };
}

export async function generateSmartReply(req: LlmReplyRequest): Promise<LlmReplyResult> {
  const start = Date.now();
  const fallbackChain: LlmReplyResult["fallbackChain"] = [];
  const analysis = deepAnalyzeLead(req.message, 2, "live_chat");
  const lang = req.langHint || analysis.lang;

  const extraContext = [
    SYSTEM_BASE,
    req.systemContext || "",
    req.priceUsd ? `Current offer: $${req.priceUsd.toFixed(2)} (${Math.round(req.priceRwf || req.priceUsd * 1479)} RWF).` : "",
    req.tonAddress ? `Public TON receiving address: ${req.tonAddress} (Memo: ${req.agentLabel || "AGENT-LIVE"}).` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const messages = [
    { role: "system", content: extraContext },
    ...(req.history || []).slice(-6).map((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: String(m.content || "").slice(0, 600),
    })),
    { role: "user", content: String(req.message || "").slice(0, 1000) },
  ];

  // 1) Groq (free fast Llama 3.3 70B)
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) {
    try {
      const data = await fetchJsonWithTimeout("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${groqKey}`,
        },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          messages,
          max_tokens: 220,
          temperature: 0.4,
        }),
      });
      const text = data?.choices?.[0]?.message?.content?.trim();
      if (text) {
        fallbackChain.push({ provider: "groq", status: "ok" });
        return {
          reply: text,
          provider: "groq",
          model: "llama-3.3-70b-versatile",
          latencyMs: Date.now() - start,
          fallbackChain,
          lang,
          isRealLlm: true,
        };
      }
      fallbackChain.push({ provider: "groq", status: "error", reason: "empty_response" });
    } catch (err: any) {
      fallbackChain.push({ provider: "groq", status: "error", reason: String(err?.message || err).slice(0, 90) });
    }
  } else {
    fallbackChain.push({ provider: "groq", status: "skipped_no_key" });
  }

  // 2) OpenRouter free models
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  if (openRouterKey) {
    try {
      const data = await fetchJsonWithTimeout("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openRouterKey}`,
        },
        body: JSON.stringify({
          model: "meta-llama/llama-3.3-70b-instruct:free",
          messages,
          max_tokens: 220,
          temperature: 0.4,
        }),
      });
      const text = data?.choices?.[0]?.message?.content?.trim();
      if (text) {
        fallbackChain.push({ provider: "openrouter", status: "ok" });
        return {
          reply: text,
          provider: "openrouter",
          model: "meta-llama/llama-3.3-70b-instruct:free",
          latencyMs: Date.now() - start,
          fallbackChain,
          lang,
          isRealLlm: true,
        };
      }
      fallbackChain.push({ provider: "openrouter", status: "error", reason: "empty_response" });
    } catch (err: any) {
      fallbackChain.push({ provider: "openrouter", status: "error", reason: String(err?.message || err).slice(0, 90) });
    }
  } else {
    fallbackChain.push({ provider: "openrouter", status: "skipped_no_key" });
  }

  // 3) Hugging Face Inference Router
  const hfToken = process.env.HF_TOKEN?.trim();
  if (hfToken) {
    try {
      const data = await fetchJsonWithTimeout("https://router.huggingface.co/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${hfToken}`,
        },
        body: JSON.stringify({
          model: "meta-llama/Llama-3.1-8B-Instruct",
          messages,
          max_tokens: 200,
          temperature: 0.4,
        }),
      });
      const text = data?.choices?.[0]?.message?.content?.trim();
      if (text) {
        fallbackChain.push({ provider: "huggingface", status: "ok" });
        return {
          reply: text,
          provider: "huggingface",
          model: "meta-llama/Llama-3.1-8B-Instruct",
          latencyMs: Date.now() - start,
          fallbackChain,
          lang,
          isRealLlm: true,
        };
      }
      fallbackChain.push({ provider: "huggingface", status: "error", reason: "empty_response" });
    } catch (err: any) {
      fallbackChain.push({
        provider: "huggingface",
        status: "error",
        reason: String(err?.message || err).slice(0, 90),
      });
    }
  } else {
    fallbackChain.push({ provider: "huggingface", status: "skipped_no_key" });
  }

  // 4) Zero-downtime Prolog Psychology Closer fallback
  const smart = buildPrologSmartReply(req);
  fallbackChain.push({ provider: "prolog_closer", status: "ok" });
  return {
    reply: smart.reply,
    provider: "prolog_closer",
    model: "psychology_closer.pl (deterministic)",
    latencyMs: Date.now() - start,
    fallbackChain,
    lang: smart.lang,
    isRealLlm: false,
  };
}

export async function generateWhisperReplies(customerMessage: string, priceUsd = 2.99): Promise<string[]> {
  const analysis = deepAnalyzeLead(customerMessage, 2, "live_chat");
  const p = priceUsd.toFixed(2);
  if (analysis.lang === "rw") {
    return [
      `Nabonye ikibazo cyawe neza — reba preview y'ubuntu mbere yo kwishyura $${p}.`,
      `Niba ushaka guhita dutangira ubu, fungura Checkout (TON / MoMo / Karte / Stars).`,
      `Twaguhaye 30% discount ubu kugira ngo dukemure iki kibazo nonaha.`,
    ];
  }
  if (analysis.lang === "fr") {
    return [
      `J'ai identifie la cause exacte — voici un apercu gratuit avant paiement ($${p}).`,
      `Pret a debloquer la solution complete ? Cliquez sur Checkout (TON / Carte / Stars / MoMo).`,
      `Remise immediate de 30% active si vous validez maintenant.`,
    ];
  }
  return [
    `I spotted the exact cause — you can inspect a watermarked preview free before paying $${p}.`,
    `Ready to unlock the full fix now? Use Checkout below (TON, Card, Stars, USDT, or MoMo).`,
    `I can apply a 30% fast-action discount right now so we can solve this in minutes.`,
  ];
}
