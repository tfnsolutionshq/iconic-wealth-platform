import type { AdminSavingsMember, MemberListRow } from "@/domain/entities";
import type { MemberQuery } from "@/domain/repositories";
import { deadlineFor } from "@/domain/rules";

/** The API marks a member with no record for the month as "missed", even while the month is open. */
export const isMonthClosed = (year: number, month1Based: number, now: Date) =>
  now > deadlineFor(year, (month1Based - 1) as Parameters<typeof deadlineFor>[1]);

export const savingsStatusMeta = (
  status: AdminSavingsMember["focus_month_status"],
  monthClosed: boolean,
): { label: string; tone: "ok" | "pending" | "fail" | "mute" } => {
  if (status === "up_to_date") return { label: "Paid", tone: "ok" };
  if (status === "due") return { label: "Due", tone: "pending" };
  if (status === "late") return { label: "Late", tone: "pending" };
  return monthClosed
    ? { label: "Missed", tone: "fail" }
    : { label: "Not started", tone: "mute" };
};

/**
 * The API lists every active member for every year. A member belongs to a year
 * once they have set a target, saved, or opened the current month in it.
 */
export const hasStartedYear = (m: AdminSavingsMember) =>
  m.focus_month_status !== "missed" ||
  m.months_saved > 0 ||
  m.total_saved > 0 ||
  m.monthly_target != null;

/** Filters GET /admin/members does not support, so the page applies them itself. */
export const hasLocalFilters = (q: MemberQuery) =>
  Boolean(q.joinedYear || q.baseline || q.tab === "NotPaid") ||
  q.referred !== undefined;

export const needsSavings = (q: MemberQuery) =>
  Boolean(q.baseline) || q.tab === "NotPaid";

const FIFTY_THOUSAND = 50_000 * 100;
const TEN_THOUSAND = 10_000 * 100;

export function matchesLocalFilters(
  row: MemberListRow,
  savings: AdminSavingsMember | undefined,
  q: MemberQuery,
): boolean {
  if (q.joinedYear && !row.joinedOn.startsWith(q.joinedYear)) return false;
  if (q.referred !== undefined && Boolean(row.referredBy) !== q.referred) return false;
  if (q.baseline) {
    const target = savings?.monthly_target;
    if (target == null) return false;
    if (q.baseline === "above-50000" ? target <= FIFTY_THOUSAND : target < TEN_THOUSAND || target > FIFTY_THOUSAND)
      return false;
  }
  if (q.tab === "NotPaid" && (!savings || savings.focus_month_status === "up_to_date")) return false;
  return true;
}
