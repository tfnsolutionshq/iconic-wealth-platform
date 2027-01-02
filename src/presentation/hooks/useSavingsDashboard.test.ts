import { afterEach, describe, expect, it, vi } from "vitest";
import type { Member, SavingsDashboard, Transaction } from "@/domain/entities";
import { deriveSavingsViewState } from "./useSavingsDashboard";

const period = (year: number, month: number, deadline: string) => ({
  id: null,
  year,
  month,
  period: `${year}-${String(month).padStart(2, "0")}`,
  monthName: "",
  deadline,
  targetAmount: null,
  savedAmount: 0,
  remainingAmount: 0,
  progressPercentage: null,
  targetMet: false,
  status: "open",
  statusLabel: "Open",
  closeNote: "",
  contributionsCount: 0,
});

const dashboard = (activeMonth: ReturnType<typeof period>) =>
  ({
    isCatchUp: false,
    activeMonth,
    nextPeriod: null,
    summary: { year: activeMonth.year, totalMonths: 0, defaultedMonths: 0 },
    settings: { minimumPerPayment: 1_000_000, platformChargePerPayment: 10_000 },
    payoutJourney: { steps: [] },
  }) as unknown as SavingsDashboard;

const memberJoined = (joinedOn: string) =>
  ({ id: "m1", joinedOn, dateOfBirth: "1990-01-01" }) as unknown as Member;

const paid = (year: number, month: number) =>
  ({
    id: `${year}-${month}`,
    kind: "Contribution",
    status: "Successful",
    year,
    amountKobo: 1_000_000,
    allocations: [{ month, amountKobo: 1_000_000 }],
    createdAt: `${year}-10-10T10:00:00Z`,
  }) as unknown as Transaction;

describe("deriveSavingsViewState", () => {
  const january = dashboard(period(2027, 1, "2027-02-05T00:00:00+01:00"));
  const now = new Date("2027-01-10T10:00:00");

  afterEach(() => vi.unstubAllGlobals());

  it("does not put a member who joined last year into catch-up", () => {
    // In the browser the join date comes from the user saved at login.
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => JSON.stringify({ created_at: "2026-10-12T09:00:00Z" }),
      },
    });
    const view = deriveSavingsViewState(memberJoined("2026-10-12"), january, [], [], now);
    expect(view.isCatchUpMode).toBe(false);
    expect(view.openPeriod?.month).toBe(1);
  });

  it("does not count last year's payments towards this year", () => {
    const view = deriveSavingsViewState(
      memberJoined("2026-01-12"),
      january,
      [],
      [paid(2026, 0), paid(2026, 1)],
      now,
    );
    expect(view.isMonthSaved(1)).toBe(false);
    expect(view.isMonthSaved(2)).toBe(false);
    expect(view.monthSavedAmount(1)).toBe(0);
  });

  it("still asks a member who joined mid-year to catch up", () => {
    const view = deriveSavingsViewState(
      memberJoined("2027-04-12"),
      january,
      [],
      [paid(2027, 0)],
      new Date("2027-04-15T10:00:00"),
    );
    expect(view.catchUpMonthsLeft).toEqual([2, 3]);
  });

  it("keeps last month as a normal open month until its deadline passes", () => {
    const view = deriveSavingsViewState(
      memberJoined("2026-01-12"),
      january,
      [],
      [],
      new Date("2027-02-02T10:00:00"),
    );
    expect(view.isCatchUpMode).toBe(false);
    expect(view.openPeriod?.month).toBe(1);
  });
});
