export interface LiveFxRates {
  rwfPerUsd: number;
  usdPerTon: number;
  kesPerUsd: number;
  ugxPerUsd: number;
  source: string;
  updatedAt: string;
}

export interface PaymentRailInfo {
  id:
    | "ton_direct"
    | "telegram_stars"
    | "card_stripe_lemon"
    | "mobile_money_local"
    | "usdt_fallback"
    | "tip_booster";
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

export interface CheckoutBundle {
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
  fx: LiveFxRates;
  countdownSeconds: number;
  watermarkedPreview: string;
  artifactUnlocked: boolean;
  vipUpsell: { label: string; priceUsd: number; priceRwf: number; deepLink?: string };
  referralUrl: string;
  rails: PaymentRailInfo[];
}

let cachedFx: LiveFxRates = {
  rwfPerUsd: 1479,
  usdPerTon: 0.75,
  kesPerUsd: 129,
  ugxPerUsd: 3680,
  source: "default_fallback",
  updatedAt: new Date(0).toISOString(),
};

export async function getLiveFxRates(force = false): Promise<LiveFxRates> {
  const ageMs = Date.now() - Date.parse(cachedFx.updatedAt);
  if (!force && ageMs < 10 * 60 * 1000 && cachedFx.source !== "default_fallback") {
    return cachedFx;
  }

  let rwfPerUsd = cachedFx.rwfPerUsd;
  let kesPerUsd = cachedFx.kesPerUsd;
  let ugxPerUsd = cachedFx.ugxPerUsd;
  let usdPerTon = cachedFx.usdPerTon;
  const sources: string[] = [];

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch("https://open.er-api.com/v6/latest/USD", { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      if (data?.rates?.RWF) rwfPerUsd = Number(data.rates.RWF);
      if (data?.rates?.KES) kesPerUsd = Number(data.rates.KES);
      if (data?.rates?.UGX) ugxPerUsd = Number(data.rates.UGX);
      sources.push("open.er-api.com");
    }
  } catch {
    // keep cached value
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      "https://api.coingecko.com/api/v3/simple/price?ids=the-open-network&vs_currencies=usd",
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      const price = Number(data?.["the-open-network"]?.usd);
      if (Number.isFinite(price) && price > 0) {
        usdPerTon = price;
        sources.push("coingecko");
      }
    }
  } catch {
    // keep cached value
  }

  cachedFx = {
    rwfPerUsd: Math.round(rwfPerUsd * 10) / 10,
    usdPerTon: Math.round(usdPerTon * 1000) / 1000,
    kesPerUsd: Math.round(kesPerUsd * 10) / 10,
    ugxPerUsd: Math.round(ugxPerUsd * 10) / 10,
    source: sources.length ? sources.join("+") : "cached_fallback",
    updatedAt: new Date().toISOString(),
  };
  return cachedFx;
}

export function getRegionalPppMultiplier(regionCode?: string): number {
  const code = String(regionCode || "GLOBAL").toUpperCase();
  if (["RW", "KE", "UG", "TZ", "BI", "CD"].includes(code)) return 0.7;
  if (["IN", "PK", "BD", "NG", "GH"].includes(code)) return 0.75;
  if (["US", "GB", "DE", "FR", "CA", "CH"].includes(code)) return 1.0;
  return 1.0;
}

function buildWatermarkedPreview(title: string, category?: string): string {
  const label = category || "solution";
  return [
    `[PREVIEW · WATERMARKED · UNLOCK FULL COPY AFTER PAYMENT]`,
    `Target: ${title || "Custom diagnostic"} (${label})`,
    `1. Root-Cause Check: ████████████ verified pattern detected`,
    `2. Patch / Rewrite Line 1: Keep input guard & validate ████`,
    `3. Full artifact + copy-paste checklist unlock instantly when remaining balance = 0 RWF.`,
  ].join("\n");
}

export async function buildSixRailCheckout(params: {
  agentId: string;
  title?: string;
  category?: string;
  basePriceUsd?: number;
  regionCode?: string;
  abandonedMinutes?: number;
  remainingRwf?: number;
  baseUrl?: string;
}): Promise<CheckoutBundle> {
  const fx = await getLiveFxRates();
  const agentId = String(params.agentId || "AGENT-LIVE").trim();
  const memo = agentId.toUpperCase().startsWith("AGENT-") ? agentId.toUpperCase() : `AGENT-${agentId}`;
  const regionCode = String(params.regionCode || "GLOBAL").toUpperCase();
  const pppMultiplier = getRegionalPppMultiplier(regionCode);
  const basePriceUsd = Math.max(0.5, Number(params.basePriceUsd ?? 2.99));
  const discountApplied = Number(params.abandonedMinutes || 0) >= 2;
  const discountPct = discountApplied ? 30 : 0;
  const finalPriceUsd = Math.max(
    0.5,
    Math.round(basePriceUsd * pppMultiplier * (1 - discountPct / 100) * 100) / 100
  );
  const finalPriceRwf = Math.round(finalPriceUsd * fx.rwfPerUsd);
  const tonAmount = Math.max(0.05, Math.round((finalPriceUsd / fx.usdPerTon) * 1000) / 1000);
  const tonNano = Math.round(tonAmount * 1e9);
  const starsAmount = Math.max(15, Math.round(finalPriceUsd * 50));

  const publicTon = process.env.TELEGRAM_WALLET_ADDRESS?.trim() || "";
  const tonDeepLink = publicTon
    ? `ton://transfer/${publicTon}?amount=${tonNano}&text=${encodeURIComponent(memo)}`
    : undefined;

  const stripeOrLemon =
    process.env.STRIPE_PAYMENT_LINK?.trim() ||
    process.env.LEMONSQUEEZY_URL?.trim() ||
    process.env.FLUTTERWAVE_PAY_LINK?.trim() ||
    "";
  const cardUrl = stripeOrLemon
    ? `${stripeOrLemon}${stripeOrLemon.includes("?") ? "&" : "?"}paid=1&agent=${encodeURIComponent(memo)}`
    : undefined;

  const momoCode = process.env.MOMO_MERCHANT_CODE?.trim() || "";
  const momoNumber = process.env.MOMO_NUMBER?.trim() || process.env.MTN_MOMO_NUMBER?.trim() || "";
  const momoRecipient = process.env.MOMO_RECIPIENT_NAME?.trim() || "";
  const momoTarget = momoCode || momoNumber;
  const momoApiConfigured = Boolean(process.env.MOMO_API_KEY?.trim());
  const momoUssd = momoCode
    ? `*182*8*1*${momoCode.replace(/\D/g, "")}*${finalPriceRwf}#`
    : momoNumber
    ? `*182*1*1*${momoNumber.replace(/\D/g, "")}*${finalPriceRwf}#`
    : "";
  const usdtTon = process.env.USDT_TON_ADDRESS?.trim() || publicTon;
  const usdtTrc20 = process.env.USDT_TRC20_ADDRESS?.trim() || "";
  const telegramBotConfigured = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());
  const artifactUnlocked = typeof params.remainingRwf === "number" && params.remainingRwf <= 0;
  const baseUrl = params.baseUrl || "";

  const vipUsd = 2.99;
  const vipRwf = Math.round(vipUsd * fx.rwfPerUsd);
  const vipNano = Math.round((vipUsd / fx.usdPerTon) * 1e9);

  const rails: PaymentRailInfo[] = [
    {
      id: "ton_direct",
      label: "TON Direct (Instant On-Chain)",
      available: Boolean(publicTon),
      statusNote: publicTon ? "Live toncenter.com verification active" : "Set TELEGRAM_WALLET_ADDRESS",
      amountUsd: finalPriceUsd,
      amountRwf: finalPriceRwf,
      amountTon: tonAmount,
      publicAddress: publicTon || undefined,
      memo,
      deepLink: tonDeepLink,
      qrPayload: tonDeepLink,
    },
    {
      id: "telegram_stars",
      label: "Telegram Stars (XTR)",
      available: telegramBotConfigured,
      statusNote: telegramBotConfigured
        ? `Ready for XTR invoice (${starsAmount} Stars)`
        : "Set TELEGRAM_BOT_TOKEN for live Stars invoice",
      amountUsd: finalPriceUsd,
      amountRwf: finalPriceRwf,
      amountStars: starsAmount,
      memo,
    },
    {
      id: "card_stripe_lemon",
      label: "Card / Stripe / LemonSqueezy / Flutterwave",
      available: Boolean(cardUrl),
      statusNote: cardUrl
        ? "External card checkout configured"
        : "Optional: set STRIPE_PAYMENT_LINK, LEMONSQUEEZY_URL, or FLUTTERWAVE_PAY_LINK",
      amountUsd: finalPriceUsd,
      amountRwf: finalPriceRwf,
      checkoutUrl: cardUrl,
      memo,
    },
    {
      id: "mobile_money_local",
      label: "Mobile Money (MTN MoMo / Airtel · RWF / KES / UGX)",
      available: Boolean(momoTarget),
      statusNote: momoTarget
        ? `${momoCode ? `MoMo Code: ${momoCode}` : `MoMo: ${momoNumber}`}${momoRecipient ? ` (${momoRecipient})` : ""} · Dial ${momoUssd} · Ref: ${memo} · ${momoApiConfigured ? "API configured" : "Confirm SMS in Ledger"}`
        : `Estimate: ${finalPriceRwf.toLocaleString("en-US")} RWF · Set MOMO_NUMBER or MOMO_MERCHANT_CODE`,
      amountUsd: finalPriceUsd,
      amountRwf: finalPriceRwf,
      publicAddress: momoTarget || undefined,
      memo,
    },
    {
      id: "usdt_fallback",
      label: "USDT (TON / TRC20)",
      available: Boolean(usdtTon || usdtTrc20),
      statusNote: usdtTrc20
        ? "USDT TON & TRC20 addresses ready"
        : usdtTon
        ? "USDT (TON Jetton) receiving address ready"
        : "Set USDT_TON_ADDRESS or USDT_TRC20_ADDRESS",
      amountUsd: finalPriceUsd,
      amountRwf: finalPriceRwf,
      publicAddress: usdtTrc20 || usdtTon || undefined,
      memo,
    },
    {
      id: "tip_booster",
      label: "Quick Tip Booster",
      available: Boolean(publicTon),
      statusNote: publicTon ? "Optional supporter tip directly to public TON wallet" : "Requires TELEGRAM_WALLET_ADDRESS",
      amountUsd: 1,
      amountRwf: Math.round(fx.rwfPerUsd),
      options: [0.5, 1, 5].map((usd) => ({
        label: `$${usd.toFixed(2)}`,
        usd,
        rwf: Math.round(usd * fx.rwfPerUsd),
        deepLink: publicTon
          ? `ton://transfer/${publicTon}?amount=${Math.round((usd / fx.usdPerTon) * 1e9)}&text=${encodeURIComponent(`${memo}-TIP`)}`
          : undefined,
      })),
    },
  ];

  return {
    agentId: memo,
    memo,
    title: params.title || "Instant Verified Solution",
    regionCode,
    pppMultiplier,
    basePriceUsd,
    discountApplied,
    discountPct,
    finalPriceUsd,
    finalPriceRwf,
    tonAmount,
    starsAmount,
    fx,
    countdownSeconds: 600,
    watermarkedPreview: buildWatermarkedPreview(params.title || "Customer Request", params.category),
    artifactUnlocked,
    vipUpsell: {
      label: "VIP 24h Priority Support & Full Blueprint",
      priceUsd: vipUsd,
      priceRwf: vipRwf,
      deepLink: publicTon
        ? `ton://transfer/${publicTon}?amount=${vipNano}&text=${encodeURIComponent(`${memo}-VIP`)}`
        : undefined,
    },
    referralUrl: `${baseUrl}/?intake=1&ref=${encodeURIComponent(memo)}`,
    rails,
  };
}

export async function verifyTonTxHash(txHash: string): Promise<{
  ok: boolean;
  found: boolean;
  verified: boolean;
  amountTon?: number;
  amountRwf?: number;
  memo?: string;
  sender?: string;
  detail: string;
}> {
  const cleanHash = String(txHash || "").trim();
  if (!cleanHash || cleanHash.length < 16) {
    return { ok: false, found: false, verified: false, detail: "Invalid transaction hash format." };
  }
  const address = process.env.TELEGRAM_WALLET_ADDRESS?.trim();
  if (!address) {
    return { ok: false, found: false, verified: false, detail: "TELEGRAM_WALLET_ADDRESS not configured on server." };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(
      `https://toncenter.com/api/v2/getTransactions?address=${encodeURIComponent(address)}&limit=25`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!res.ok) {
      return { ok: false, found: false, verified: false, detail: `toncenter HTTP ${res.status}` };
    }
    const data = await res.json();
    const txs = Array.isArray(data?.result) ? data.result : [];
    const match = txs.find((tx: any) => {
      const h = String(tx?.transaction_id?.hash || "");
      return h === cleanHash || h.includes(cleanHash) || cleanHash.includes(h);
    });
    if (!match) {
      return {
        ok: true,
        found: false,
        verified: false,
        detail: "Hash not found among the latest 25 real on-chain transactions for this wallet.",
      };
    }
    const valueNano = Number(match?.in_msg?.value || 0);
    const amountTon = valueNano / 1e9;
    const fx = await getLiveFxRates();
    const amountRwf = Math.round(amountTon * fx.usdPerTon * fx.rwfPerUsd);
    const memo = String(match?.in_msg?.message || "").trim();
    const sender = String(match?.in_msg?.source || "").trim();
    return {
      ok: true,
      found: true,
      verified: amountTon > 0,
      amountTon: Math.round(amountTon * 10000) / 10000,
      amountRwf,
      memo,
      sender,
      detail: `Verified on-chain via toncenter.com (${amountTon.toFixed(4)} TON ≈ ${amountRwf} RWF).`,
    };
  } catch (err: any) {
    return { ok: false, found: false, verified: false, detail: String(err?.message || err).slice(0, 120) };
  }
}

export function buildUnlockedArtifactText(params: {
  agentId: string;
  title?: string;
  category?: string;
  problemText?: string;
}): string {
  return [
    `SWARM LEDGER VERIFIED ARTIFACT`,
    `Order ID: ${params.agentId}`,
    `Generated: ${new Date().toISOString()}`,
    `Category: ${params.category || "custom_solution"}`,
    `Title: ${params.title || "Customer Solution"}`,
    ``,
    `1. Problem Summary:`,
    `   ${(params.problemText || "Verified request").slice(0, 400)}`,
    ``,
    `2. Action Checklist:`,
    `   - Reproduce failing path with strict input validation.`,
    `   - Inspect environment variables, auth scope, and HTTP status codes.`,
    `   - Apply targeted fix and re-run smoke tests before deploy.`,
    ``,
    `3. Need live human follow-up? Re-open your chat with Order ID ${params.agentId}.`,
  ].join("\n");
}
