import { useCallback, useEffect, useState } from "react";
import type {
  Kobo,
  Member,
  MonthIndex,
  SavingsDashboard,
  SavingsMonth,
  SavingsPeriod,
  Transaction,
} from "@/domain/entities";
import { MONTHS, deadlineFor } from "@/domain/rules";
import { useServices } from "../contexts/ServicesContext";

export interface SavingsViewState {
  /** 1-based month (2..11) when the member joined mid-year; months 1..(joinMonth-1) are catch-up months. */
  joinMonth: number | null;
  joinMonthName: string | null;
  lastCatchUpMonthName: string | null;
  /** Returns true when the given 1-based month (1..11) is a catch-up month. */
  isMonthCatchUp: (month1Based: number) => boolean;
  /** Returns true when the given 1-based month (1..11) has been paid/saved (ticked off with ✓). */
  isMonthSaved: (month1Based: number) => boolean;
  /** Returns the known saved amount in kobo for a 1-based month. */
  monthSavedAmount: (month1Based: number) => Kobo;
  /** Returns all confirmed contribution transactions for a 1-based month (newest first). */
  monthPayments: (month1Based: number) => Transaction[];
  /** Returns the backend savings_month UUID for a 1-based month (used by POST /savings/months/{id}/lock). */
  monthSavingsId: (month1Based: number) => string | null;
  /** 1-based month numbers (1..11) that are catch-up months and not yet cleared. */
  catchUpMonthsLeft: number[];
  /** True ONLY while there is at least one uncleared catch-up month left. */
  isCatchUpMode: boolean;
  /** 1-based month number of the current catch-up month being paid, when in catch-up mode. */
  activeCatchUpMonth: number | null;
  activeCatchUpMonthName: string | null;
  /** The active normal open period once all catch-up months are cleared (e.g. November). */
  openPeriod: SavingsPeriod | null;
  /** True when interest approval / payout for this savings year has concluded (contributions closed until next season). */
  seasonClosed: boolean;
  /** Human-readable reason shown when `seasonClosed` is true. */
  seasonClosedReason: string | null;
  /**
   * True when the selected year is ahead of the backend's active savings year
   * and the backend has not opened any month for it yet.
   */
  seasonNotStarted: boolean;
}

export interface SavingsDashboardData {
  /** The signed-in member's dashboard from GET /savings. */
  dashboard: SavingsDashboard;
  /** The status of every savings month for the dashboard's year. */
  months: SavingsMonth[];
  /** The three most recent transactions, best-effort: an empty list when unavailable. */
  recent: Transaction[];
  now: Date;
  viewState: SavingsViewState;
}

const PAID_STATUS_SET = new Set(["saved", "completed", "paid", "cleared"]);
const DEFAULTED_STATUS_SET = new Set(["defaulted", "missed"]);

function hasCatchKeyword(value?: string | null): boolean {
  return Boolean(value && value.toLowerCase().includes("catch"));
}

/** The month the member joined, or null when they joined in a different year. */
function readRawCreatedAtMonth(year: number): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem("iwh.user");
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { created_at?: string | null } | null;
    const createdAt = parsed?.created_at;
    if (createdAt && /^\d{4}-\d{2}/.test(createdAt)) {
      const y = Number(createdAt.slice(0, 4));
      const m = Number(createdAt.slice(5, 7));
      if (y === year && m >= 1 && m <= 12) return m;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function parseOpenMonthFromJourney(dashboard: SavingsDashboard): number | null {
  const desc = dashboard.payoutJourney?.steps?.[0]?.description ?? "";
  for (let i = 0; i < 11; i++) {
    if (new RegExp(`\\b${MONTHS[i]}\\s+open\\b`, "i").test(desc)) {
      return i + 1;
    }
  }
  return null;
}

export function deriveSavingsViewState(
  member: Member | null,
  dashboard: SavingsDashboard,
  months: SavingsMonth[],
  transactions: Transaction[],
  now: Date,
  backendCurrentYear: number = now.getFullYear(),
): SavingsViewState {
  const { summary, activeMonth, nextPeriod, settings } = dashboard;
  const minimum = settings.minimumPerPayment;
  const year = activeMonth?.year ?? nextPeriod?.year ?? summary.year;

  const minimumNet = Math.max(
    0,
    minimum - (settings.platformChargePerPayment ?? 0),
  );

  // Confirmed contributions from GET /savings/contributions
  const confirmedTxs = transactions
    .filter(
      (tx) =>
        tx.kind === "Contribution" &&
        tx.status === "Successful" &&
        tx.year === year &&
        tx.amountKobo >= minimumNet,
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const txSavedByMonth = new Map<number, Kobo>();
  const txsByMonth = new Map<number, Transaction[]>();
  const txMonthIdByMonth = new Map<number, string>();
  const txMonthStatusByMonth = new Map<number, string>();

  for (const tx of confirmedTxs) {
    for (const alloc of tx.allocations) {
      const mNum = alloc.month + 1;
      txSavedByMonth.set(
        mNum,
        (txSavedByMonth.get(mNum) ?? 0) + alloc.amountKobo,
      );
      const list = txsByMonth.get(mNum) ?? [];
      list.push(tx);
      txsByMonth.set(mNum, list);
      if (tx.savingsMonth?.id && !txMonthIdByMonth.has(mNum)) {
        txMonthIdByMonth.set(mNum, tx.savingsMonth.id);
      }
      if (tx.savingsMonth?.status && !txMonthStatusByMonth.has(mNum)) {
        txMonthStatusByMonth.set(mNum, tx.savingsMonth.status.toLowerCase());
      }
    }
  }

  const backendCatchUpPeriod =
    (nextPeriod?.isCatchUp ? nextPeriod : null) ??
    (activeMonth?.isCatchUp ? activeMonth : null) ??
    (dashboard.isCatchUp ? (nextPeriod ?? activeMonth) : null);

  const hasAnyCatchSignal = Boolean(
    dashboard.isCatchUp ||
      backendCatchUpPeriod ||
      months.some(
        (m) =>
          m.isCatchUp ||
          hasCatchKeyword(m.status) ||
          hasCatchKeyword(m.statusLabel),
      ),
  );

  // Determine the member's join / current open month (2..11, e.g. 11 for November so Jan–Oct are catch-up months)
  const explicitCatchMonths = months
    .filter(
      (m) =>
        m.isCatchUp ||
        hasCatchKeyword(m.status) ||
        hasCatchKeyword(m.statusLabel),
    )
    .map((m) => m.month);

  const journeyOpenMonth = parseOpenMonthFromJourney(dashboard);
  const createdAtMonth = readRawCreatedAtMonth(year);
  let memberJoinMonth: number | null = createdAtMonth;
  if (
    memberJoinMonth === null &&
    member?.joinedOn &&
    member.joinedOn !== member.dateOfBirth &&
    /^\d{4}-\d{2}/.test(member.joinedOn)
  ) {
    const y = Number(member.joinedOn.slice(0, 4));
    const m = Number(member.joinedOn.slice(5, 7));
    if (y === year && m >= 1 && m <= 12) {
      memberJoinMonth = m;
    }
  }
  const calMonth = Math.min(now.getMonth() + 1, 11);

  const hasBackendOpenPeriod = Boolean(
    (activeMonth && activeMonth.year === year) ||
      (nextPeriod && nextPeriod.year === year) ||
      months.some((m) => m.status.toLowerCase() === "open"),
  );
  const seasonNotStarted = Boolean(
    !hasBackendOpenPeriod && year > backendCurrentYear,
  );
  let joinMonth: number | null = null;
  if (!seasonNotStarted) {
    if (explicitCatchMonths.length > 1) {
      const maxCatch = Math.max(...explicitCatchMonths);
      joinMonth = Math.min(11, maxCatch + 1);
    } else if (hasAnyCatchSignal) {
      const resolved =
        journeyOpenMonth ??
        (memberJoinMonth ? Math.min(memberJoinMonth, 11) : null) ??
        calMonth;
      joinMonth = Math.max(2, Math.min(11, resolved));
    } else if (memberJoinMonth !== null && memberJoinMonth >= 2) {
      joinMonth = Math.min(memberJoinMonth, 11);
    } else if (
      activeMonth &&
      activeMonth.month < calMonth &&
      // Last month stays open until its deadline, which is not catching up.
      new Date(activeMonth.deadline).getTime() <= now.getTime()
    ) {
      joinMonth = calMonth;
    }
  }

  const maxCatchUpMonths = joinMonth !== null ? Math.max(0, joinMonth - 1) : 0;

  // Check how many catch-up months (1 .. joinMonth - 1) have been paid across all sources
  const explicitPaidCatchMonths = months.filter(
    (m) =>
      m.month <= maxCatchUpMonths &&
      (m.savedAmount >= minimumNet ||
        (PAID_STATUS_SET.has(m.status.toLowerCase()) && m.savedAmount > 0)),
  ).length;

  const fromBackendPointer = backendCatchUpPeriod
    ? Math.max(0, backendCatchUpPeriod.month - 1)
    : activeMonth && activeMonth.month <= maxCatchUpMonths
      ? Math.max(0, activeMonth.month - 1)
      : 0;

  const fromTxCount = confirmedTxs.length;
  const fromSummaryMonths = summary.totalMonths;

  const clearedCatchUpCount =
    maxCatchUpMonths > 0
      ? Math.min(
          maxCatchUpMonths,
          Math.max(
            explicitPaidCatchMonths,
            fromBackendPointer,
            fromTxCount,
            fromSummaryMonths,
          ),
        )
      : 0;

  const isMonthCatchUp = (month1Based: number): boolean => {
    if (month1Based < 1 || month1Based > 11) return false;
    const m = months.find((item) => item.month === month1Based);
    if (
      m &&
      (m.isCatchUp ||
        hasCatchKeyword(m.status) ||
        hasCatchKeyword(m.statusLabel))
    ) {
      return true;
    }
    return joinMonth !== null && month1Based < joinMonth;
  };

  const isMonthSaved = (month1Based: number): boolean => {
    if (month1Based < 1 || month1Based > 11) return false;
    const m = months.find((item) => item.month === month1Based);
    const isAct = activeMonth?.month === month1Based;
    const statusLower = (m?.status ?? "").toLowerCase();

    // Direct check if this specific month has confirmed savings in months[] or transactions
    const directSavedAmt = Math.max(
      m?.savedAmount ?? 0,
      isAct ? (activeMonth?.savedAmount ?? 0) : 0,
      txSavedByMonth.get(month1Based) ?? 0,
    );

    if (isMonthCatchUp(month1Based)) {
      if (directSavedAmt >= minimumNet) return true;
      if (PAID_STATUS_SET.has(statusLower) && directSavedAmt > 0) return true;
      return month1Based <= clearedCatchUpCount;
    }

    // Normal month (joinMonth .. 11)
    if (DEFAULTED_STATUS_SET.has(statusLower)) return false;
    if (PAID_STATUS_SET.has(statusLower) && directSavedAmt > 0) {
      return true;
    }
    if (directSavedAmt >= minimumNet) return true;
    if (
      summary.totalMonths >= month1Based &&
      clearedCatchUpCount >= maxCatchUpMonths
    ) {
      return true;
    }

    return false;
  };

  const monthSavedAmount = (month1Based: number): Kobo => {
    const m = months.find((item) => item.month === month1Based);
    const isAct = activeMonth?.month === month1Based;
    const fromMonths = m?.savedAmount ?? 0;
    const fromActive = isAct ? (activeMonth?.savedAmount ?? 0) : 0;
    const fromTx = txSavedByMonth.get(month1Based) ?? 0;
    // Prefer the backend's authoritative saved_amount from GET /savings/months or GET /savings,
    // falling back to the sum of net_amount from GET /savings/contributions.
    const direct =
      fromMonths > 0
        ? fromMonths
        : fromActive > 0
          ? fromActive
          : fromTx;

    if (isMonthCatchUp(month1Based)) {
      if (isMonthSaved(month1Based)) {
        return direct > 0 ? direct : minimum;
      }
      return 0;
    }

    return direct;
  };

  const monthPayments = (month1Based: number): Transaction[] => {
    return txsByMonth.get(month1Based) ?? [];
  };

  const monthSavingsId = (month1Based: number): string | null => {
    const fromTx = txMonthIdByMonth.get(month1Based);
    if (fromTx) return fromTx;
    const m = months.find((item) => item.month === month1Based);
    if (m?.id) return m.id;
    if (activeMonth?.month === month1Based && activeMonth.id) {
      return activeMonth.id;
    }
    if (nextPeriod?.month === month1Based && nextPeriod.id) {
      return nextPeriod.id;
    }
    return null;
  };

  // Remaining unpaid catch-up months in order (e.g. [1, 2, ... 10], or [] when all 10 are paid!)
  const catchUpMonthsLeft = Array.from({ length: 11 }, (_, i) => i + 1).filter(
    (mNum) => isMonthCatchUp(mNum) && !isMonthSaved(mNum),
  );

  // A member is in catch-up mode ONLY while they still have at least 1 unpaid catch-up month left.
  // Once all catch-up months (e.g. Jan–Oct) are paid, catchUpMonthsLeft is empty and isCatchUpMode is false!
  const isCatchUpMode = catchUpMonthsLeft.length > 0;

  // Always pick the first UNPAID catch-up month (never a month that is already saved!)
  const activeCatchUpMonth = isCatchUpMode ? catchUpMonthsLeft[0] : null;

  const activeCatchUpMonthName =
    activeCatchUpMonth !== null
      ? (MONTHS[activeCatchUpMonth - 1] ?? null)
      : null;

  // Resolve the active normal open period when all catch-ups are cleared
  let openPeriod: SavingsPeriod | null = null;
  if (!isCatchUpMode) {
    if (activeMonth && !isMonthCatchUp(activeMonth.month)) {
      openPeriod = {
        ...activeMonth,
        id: activeMonth.id ?? monthSavingsId(activeMonth.month),
        savedAmount:
          monthSavedAmount(activeMonth.month) || activeMonth.savedAmount,
      };
    } else if (nextPeriod && !isMonthCatchUp(nextPeriod.month)) {
      openPeriod = {
        ...nextPeriod,
        id: nextPeriod.id ?? monthSavingsId(nextPeriod.month),
        savedAmount:
          monthSavedAmount(nextPeriod.month) || nextPeriod.savedAmount,
      };
    } else if (year === now.getFullYear()) {
      const startOpenMonthNum =
        joinMonth ?? journeyOpenMonth ?? Math.min(now.getMonth() + 1, 11);
      for (let mNum = startOpenMonthNum; mNum <= 11; mNum++) {
        const mRecord = months.find((item) => item.month === mNum);
        const statusLower = (
          mRecord?.status ||
          txMonthStatusByMonth.get(mNum) ||
          ""
        ).toLowerCase();
        const isLockedByMember =
          statusLower === "locked" || statusLower === "closed";
        if (!isLockedByMember) {
          openPeriod = {
            id: monthSavingsId(mNum),
            year,
            month: mNum,
            period: `${year}-${String(mNum).padStart(2, "0")}`,
            monthName: MONTHS[mNum - 1],
            deadline:
              mRecord?.deadline ||
              deadlineFor(year, (mNum - 1) as MonthIndex).toISOString(),
            targetAmount:
              mRecord?.targetAmount ?? activeMonth?.targetAmount ?? null,
            savedAmount: monthSavedAmount(mNum),
            remainingAmount: mRecord?.remainingAmount ?? 0,
            progressPercentage: mRecord?.progressPercentage ?? null,
            targetMet: mRecord?.targetMet ?? false,
            status: "open",
            statusLabel: "Open",
            closeNote: mRecord?.closeNote ?? "",
            contributionsCount:
              monthPayments(mNum).length || (mRecord?.contributionsCount ?? 0),
          };
          break;
        }
      }
    }
  }

  const journeySteps = dashboard.payoutJourney?.steps ?? [];
  const approvalStep = journeySteps.find((s) => s.step === 3);
  const payoutStep = journeySteps.find((s) => s.step === 4);
  const hasYearPayout = transactions.some(
    (tx) =>
      tx.kind === "Payout" &&
      tx.year === year &&
      tx.status !== "Failed",
  );
  const seasonClosed = Boolean(
    !seasonNotStarted &&
      (payoutStep?.completed ||
        payoutStep?.active ||
        approvalStep?.completed ||
        hasYearPayout),
  );
  const seasonClosedReason = seasonClosed
    ? payoutStep?.completed || hasYearPayout
      ? `Payout for ${year} has concluded. Contributions will reopen for the next savings season.`
      : `Interest and payout for ${year} have been approved. Contributions are closed until the next savings season.`
    : null;

  return {
    joinMonth,
    joinMonthName: joinMonth ? (MONTHS[joinMonth - 1] ?? null) : null,
    lastCatchUpMonthName:
      joinMonth && joinMonth > 1 ? (MONTHS[joinMonth - 2] ?? null) : null,
    isMonthCatchUp,
    isMonthSaved,
    monthSavedAmount,
    monthPayments,
    monthSavingsId,
    catchUpMonthsLeft,
    isCatchUpMode,
    activeCatchUpMonth,
    activeCatchUpMonthName,
    openPeriod,
    seasonClosed,
    seasonClosedReason,
    seasonNotStarted,
  };
}

const dashboardCache = new Map<string, SavingsDashboardData>();

/** Clears all cached dashboard snapshots (call on login/logout so accounts never bleed). */
export function clearSavingsDashboardCache() {
  dashboardCache.clear();
}

/**
 * Loads the member dashboard from GET /savings. Recent transactions are loaded
 * separately and never fail the dashboard: the live savings endpoint is the
 * source of truth for the summary.
 */
export function useSavingsDashboard(
  member: Member | null,
  selectedYear?: number,
) {
  const { repos, clock } = useServices();
  const memberId = member?.id ?? null;
  const cacheKey = memberId
    ? selectedYear
      ? `${memberId}:${selectedYear}`
      : memberId
    : null;
  const [state, setState] = useState<{
    cacheKey: string | null;
    data: SavingsDashboardData | null;
  }>(() => ({
    cacheKey,
    data: cacheKey ? (dashboardCache.get(cacheKey) ?? null) : null,
  }));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(
    cacheKey !== null && !dashboardCache.has(cacheKey),
  );

  // Immediately clear/swap data if the signed-in member or year changes
  const data =
    state.cacheKey === cacheKey
      ? state.data
      : cacheKey
        ? (dashboardCache.get(cacheKey) ?? null)
        : null;

  useEffect(() => {
    if (state.cacheKey !== cacheKey) {
      setState({
        cacheKey,
        data: cacheKey ? (dashboardCache.get(cacheKey) ?? null) : null,
      });
      setError(null);
    }
  }, [cacheKey, state.cacheKey]);

  const reload = useCallback(async () => {
    if (!member || !cacheKey) return;
    if (!dashboardCache.has(cacheKey)) {
      setLoading(true);
    }
    setError(null);
    try {
      const rawDashboard = await repos.savingsDashboard.get(member.id);
      const defaultYear =
        rawDashboard.activeMonth?.year ??
        rawDashboard.nextPeriod?.year ??
        rawDashboard.summary.year;
      const monthsYear = selectedYear ?? defaultYear;
      const [transactions, months] = await Promise.all([
        repos.member
          .listTransactions(member.id)
          .catch(() => [] as Transaction[]),
        repos.savingsDashboard
          .getMonths(monthsYear)
          .catch(() => [] as SavingsMonth[]),
      ]);
      const now = clock.now();
      const yearTransactions =
        monthsYear === defaultYear
          ? transactions
          : transactions.filter((tx) => tx.year === monthsYear);

      let dashboard = rawDashboard;
      if (monthsYear !== defaultYear) {
        const savedFromMonths = months.reduce(
          (sum, m) => sum + (m.savedAmount || 0),
          0,
        );
        const savedFromTx = yearTransactions
          .filter(
            (tx) => tx.kind === "Contribution" && tx.status === "Successful",
          )
          .reduce(
            (sum, tx) =>
              sum +
              tx.allocations.reduce((s, a) => s + a.amountKobo, 0),
            0,
          );
        const yearSaved = savedFromMonths || savedFromTx;
        const savedMonthsTotal = months.filter((m) =>
          PAID_STATUS_SET.has(m.status.toLowerCase()),
        ).length;
        const defaultedMonthsTotal = months.filter((m) =>
          DEFAULTED_STATUS_SET.has(m.status.toLowerCase()),
        ).length;
        const targetMetTotal = months.filter((m) => m.targetMet).length;

        const backendOpenMonth =
          months.find((m) => m.status.toLowerCase() === "open") ?? null;
        const mappedOpenPeriod: SavingsPeriod | null = backendOpenMonth
          ? {
              id: backendOpenMonth.id,
              year: monthsYear,
              month: backendOpenMonth.month,
              period: backendOpenMonth.period,
              monthName: backendOpenMonth.monthName,
              deadline: backendOpenMonth.deadline,
              targetAmount: backendOpenMonth.targetAmount,
              savedAmount: backendOpenMonth.savedAmount,
              remainingAmount: backendOpenMonth.remainingAmount,
              progressPercentage: backendOpenMonth.progressPercentage,
              targetMet: backendOpenMonth.targetMet,
              status: backendOpenMonth.status,
              statusLabel: backendOpenMonth.statusLabel,
              closeNote: backendOpenMonth.closeNote,
              contributionsCount: backendOpenMonth.contributionsCount,
            }
          : null;

        dashboard = {
          ...rawDashboard,
          isCatchUp: false,
          activeMonth: mappedOpenPeriod,
          nextPeriod: null,
          summary: {
            ...rawDashboard.summary,
            year: monthsYear,
            savedThisYear: yearSaved,
            totalSaved: yearSaved,
            totalMonths: savedMonthsTotal,
            monthsTargetMet: targetMetTotal,
            defaultedMonths: defaultedMonthsTotal,
            streak: targetMetTotal,
          },
          payoutJourney: {
            ...rawDashboard.payoutJourney,
            year: monthsYear,
            payoutDate: `${monthsYear}-12-14`,
            steps: (rawDashboard.payoutJourney?.steps ?? []).map((step) => ({
              ...step,
              completed: false,
              active: false,
            })),
          },
        };
      }

      const recent = [...yearTransactions]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 3);
      const backendCurrentYear =
        rawDashboard.summary.year || now.getFullYear();
      const viewState = deriveSavingsViewState(
        member,
        dashboard,
        months,
        yearTransactions,
        now,
        backendCurrentYear,
      );
      const nextData = { dashboard, months, recent, now, viewState };
      dashboardCache.set(cacheKey, nextData);
      setState({ cacheKey, data: nextData });
    } catch (e) {
      setError((e as Error).message || "We couldn’t load your dashboard.");
    } finally {
      setLoading(false);
    }
  }, [repos, clock, member, cacheKey, selectedYear]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, error, loading, reload };
}
