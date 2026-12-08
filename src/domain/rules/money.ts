import type { Kobo } from '../entities';

export const naira = (amount: number): Kobo =>
  Math.round((amount + Number.EPSILON) * 100);
export const toNaira = (kobo: Kobo): number => kobo / 100;
export const formatNaira = (kobo: Kobo): string => {
  const neg = kobo < 0 ? "-" : "";
  return `${neg}₦${Math.round(Math.abs(toNaira(kobo))).toLocaleString("en-NG")}`;
};
export const parseNairaInput = (text: string): Kobo => {
  const cleaned = text.replace(/[₦,\s]/g, "").trim();
  if (!cleaned || cleaned.startsWith("-")) return 0;
  const match = cleaned.match(/^(\d+)(?:\.(\d*))?$/);
  if (!match) return 0;
  const whole = Number(match[1]);
  const frac = (match[2] ?? "").slice(0, 2).padEnd(2, "0");
  if (!Number.isFinite(whole)) return 0;
  return whole * 100 + Number(frac);
};

/**
 * Normalizes a live text-box naira value while preserving an in-progress
 * decimal point and up to 2 kobo digits so typing or pasting "10,000.00"
 * never strips the dot and inflates the amount 100x.
 */
export const sanitizeNairaInput = (raw: string): string => {
  const cleaned = raw.replace(/[₦,\s]/g, "");
  const dotIdx = cleaned.indexOf(".");
  if (dotIdx === -1) return cleaned.replace(/\D/g, "");
  const whole = cleaned.slice(0, dotIdx).replace(/\D/g, "");
  const frac = cleaned
    .slice(dotIdx + 1)
    .replace(/\D/g, "")
    .slice(0, 2);
  return `${whole || "0"}.${frac}`;
};

/** Formats a sanitized naira input string with thousands commas while preserving `.xx`. */
export const formatNairaInput = (sanitized: string): string => {
  if (!sanitized) return "";
  const dotIdx = sanitized.indexOf(".");
  const wholeRaw = dotIdx === -1 ? sanitized : sanitized.slice(0, dotIdx);
  const wholeNum = Number(wholeRaw || "0");
  const formattedWhole = Number.isFinite(wholeNum)
    ? wholeNum.toLocaleString("en-NG")
    : wholeRaw;
  if (dotIdx === -1) return formattedWhole;
  return `${formattedWhole}.${sanitized.slice(dotIdx + 1)}`;
};
