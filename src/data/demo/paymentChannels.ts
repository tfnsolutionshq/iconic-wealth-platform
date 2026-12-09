import type { ContributionPaymentMethod } from "@/domain/entities";

export type PaymentChannelsConfig = Record<ContributionPaymentMethod, boolean>;

const STORAGE_KEY = "iwh.paymentChannels.v1";

/**
 * Default enabled contribution payment channels.
 * Paystack (Online) and Bank Account are enabled; Wallet is off by default.
 * Swap read/write with a backend settings endpoint once available.
 */
export const DEFAULT_PAYMENT_CHANNELS: PaymentChannelsConfig = {
  Online: true,
  "Bank Account": true,
  Wallet: false,
};

export function getPaymentChannels(): PaymentChannelsConfig {
  if (typeof window === "undefined") return { ...DEFAULT_PAYMENT_CHANNELS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PAYMENT_CHANNELS };
    const parsed = JSON.parse(raw) as Partial<PaymentChannelsConfig> | null;
    if (!parsed || typeof parsed !== "object") {
      return { ...DEFAULT_PAYMENT_CHANNELS };
    }
    const merged: PaymentChannelsConfig = {
      Online:
        typeof parsed.Online === "boolean"
          ? parsed.Online
          : DEFAULT_PAYMENT_CHANNELS.Online,
      "Bank Account":
        typeof parsed["Bank Account"] === "boolean"
          ? parsed["Bank Account"]
          : DEFAULT_PAYMENT_CHANNELS["Bank Account"],
      Wallet:
        typeof parsed.Wallet === "boolean"
          ? parsed.Wallet
          : DEFAULT_PAYMENT_CHANNELS.Wallet,
    };
    // Safety: at least one payment channel must remain active.
    if (!merged.Online && !merged["Bank Account"] && !merged.Wallet) {
      return { ...DEFAULT_PAYMENT_CHANNELS };
    }
    return merged;
  } catch {
    return { ...DEFAULT_PAYMENT_CHANNELS };
  }
}

export function savePaymentChannels(next: PaymentChannelsConfig): PaymentChannelsConfig {
  if (!next.Online && !next["Bank Account"] && !next.Wallet) {
    throw new Error("At least one payment method must stay enabled.");
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent("iwh:payment-channels-changed"));
    } catch {
      // ignore storage errors
    }
  }
  return next;
}
