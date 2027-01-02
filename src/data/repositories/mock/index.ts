import type {
  AdminListItem,
  AdminRole,
  AdminRoleDefinition,
  AdminUser,
  Allocation,
  AuditEntry,
  AuditLogPage,
  AuditLogQuery,
  Bank,
  ContributionPaymentMethod,
  InterestBand,
  InterestCalcRow,
  InterestCalculationEntries,
  InterestNotifyChannel,
  InterestWizardStage,
  InterestWorkflow,
  Kobo,
  MonthIndex,
  NotificationSettings,
  PayoutBatch,
  PayoutBatchStatus,
  PayoutDestination,
  ReferralDashboard,
  ReferralDashboardQuery,
  Registration,
  AdminReportKey,
  AdminReports,
  AdminReportsQuery,
  AdminSavingsDashboard,
  AdminSavingsMember,
  AdminSavingsQuery,
  AdminSavingsStatus,
  ReportKind,
  ReportResult,
  RuleChangeRequest,
  SavingsDashboard,
  SavingsMonth,
  Session,
  Testimonial,
  Transaction,
  WalletEntry,
  WalletWithdrawal,
} from "@/domain/entities";
import type {
  AdminRepository,
  AuthRepository,
  ChangeField,
  ContributionIntent,
  CreatedAdminMember,
  ContributionRepository,
  MemberQuery,
  MemberRepository,
  NewAdminMemberInput,
  NewRegistration,
  InterestRulesInput,
  PayoutAccountRepository,
  PayoutBatchCounts,
  PayoutBatchListPage,
  PayoutBatchQuery,
  RegistrationRepository,
  RegistrationStarted,
  SavingsCycleUpdate,
  SavingsDashboardRepository,
  SavingsRuleChangeInput,
  SavingsTargetRepository,
  SettingsRepository,
  TestimonialRepository,
  VerifiedContribution,
  WalletRepository,
  LoginResult,
  TransactionCounts,
  TransactionListPage,
  TransactionQuery,
} from "@/domain/repositories";
import {
  DEFAULT_SETTINGS,
  MONTHS,
  MONTHS_SHORT,
  autoLocksAfter,
  canLock,
  chargeBreakdown,
  deadlineFor,
  formatNaira,
  formatShortDate,
  interestWizardSteps,
  isEmail,
  isPhone,
  minimumFor,
  monthState,
  monthTotal,
  monthPayments,
  monthsSaved,
  naira,
  openMonth,
  payoutProjection,
  planAllocation,
  savedThisYear,
  targetHistory,
  targetStreak,
  walletBalances,
  type PlatformSettings,
  type RegistrationDetails,
} from "@/domain/rules";
import { REPORT_HEADERS } from "@/domain/rules/reports";
import type { Clock } from "@/domain/services/clock";
import {
  adminRoles,
  adminUsers,
  auditEntries,
  interestYears,
  memberSummaries,
  members,
  payoutBatches,
  registrations,
  savingsYears,
  testimonials,
  transactions,
  walletEntries,
  walletWithdrawals,
} from "@/data/mock/seed";

const delay = <T>(v: T, ms = 250) =>
  new Promise<T>((r) => setTimeout(() => r(structuredClone(v)), ms));
const notFound = (what: string) => new Error(`${what} not found`);
const ref = (prefix: string) =>
  `${prefix}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
const admins: AdminUser[] = adminUsers.map(
  ({ id, name, email, role, status }) => ({ id, name, email, role, status }),
);
const banks: Bank[] = [
  { code: "044", name: "Access Bank" },
  { code: "011", name: "First Bank" },
  { code: "058", name: "GTBank" },
  { code: "50211", name: "Kuda" },
  { code: "50515", name: "Moniepoint" },
  { code: "999992", name: "Opay" },
  { code: "033", name: "UBA" },
  { code: "035", name: "Wema Bank" },
  { code: "057", name: "Zenith Bank" },
];

const reportKey = (kind: ReportKind): AdminReportKey =>
  kind === "collections" ? "charges" : kind;
const matchesReportStatus = (status: string, eligibility?: string) =>
  !eligibility ||
  eligibility === "All" ||
  status === eligibility ||
  status.startsWith(eligibility);

/** The prototype's computed compliance status for a member and month. */
function complianceStatus(
  member: (typeof memberSummaries)[number],
  month: number | undefined,
): string {
  const index = month ?? 8;
  if (index < member.monthsPaid) return "Paid";
  if (index > member.monthsPaid) return "Not due";
  if (index !== 8) return "Due";
  if (
    member.currentMonthStatus === "Paid" ||
    member.currentMonthStatus === "Locked"
  )
    return "Paid";
  if (member.currentMonthStatus === "Missed") return "Missed";
  return "Due";
}

function septemberStatus(member: (typeof memberSummaries)[number]): string {
  if (
    member.currentMonthStatus === "Paid" ||
    member.currentMonthStatus === "Locked"
  )
    return "Paid";
  if (
    member.currentMonthStatus === "Missed" ||
    member.currentMonthStatus === "BeforeJoining"
  )
    return "Missed";
  return "Due";
}

export class MockAuthRepository implements AuthRepository {
  async login(identifier: string, _password: string): Promise<LoginResult> {
    const id = identifier.trim().toLowerCase();
    const admin = admins.find((a) => a.email === id);
    if (admin) {
      const user = { ...admin, kind: "admin" as const };
      const session: Session = { kind: "admin", admin: user };
      return { session: await delay(session), token: "demo-token", user };
    }
    const reg = registrations.find(
      (r) => r.email === id && r.status !== "Approved",
    );
    if (reg) {
      const user = { ...reg, kind: "pending" as const };
      const session: Session = { kind: "pending", registration: user };
      return { session: await delay(session), token: "demo-token", user };
    }
    const digits = id.replace(/\D/g, "");
    const isPhone = digits.length >= 10 && !id.includes("@");
    const member = members.find(
      (m) =>
        m.email === id ||
        (isPhone && m.phone.replace(/\D/g, "").endsWith(digits.slice(-10))),
    );
    if (!member)
      throw new Error("Email, phone number or password is incorrect.");
    if (member.status === "Suspended")
      throw new Error(
        "Your account is suspended. Please contact Iconic Wealth Hub.",
      );
    const user = { ...member, kind: "member" as const };
    const session: Session = { kind: "member", member: user };
    return { session: await delay(session), token: "demo-token", user };
  }

  async logout() {
    await delay(null, 50);
  }
  async requestPasswordReset() {
    await delay(null);
    return "If the email is registered, a password reset link has been sent.";
  }
  async resetPassword() {
    await delay(null);
    return "Your password has been reset. You can now log in.";
  }
}

export class MockRegistrationRepository implements RegistrationRepository {
  constructor(private readonly clock: Clock) {}
  private started(): RegistrationStarted {
    return {
      emailSent: true,
      message:
        "Registration started. A verification code has been sent to your email.",
      verification: {
        expiresAt: new Date(
          this.clock.now().getTime() + 10 * 60 * 1000,
        ).toISOString(),
        resendAvailableInSeconds: 60,
      },
    };
  }
  async start(details: RegistrationDetails): Promise<RegistrationStarted> {
    await delay(null);
    return {
      ...this.started(),
      user: {
        id: ref("U"),
        memberId: ref("IWH"),
        firstName: details.firstName,
        lastName: details.lastName,
        email: details.email,
        phone: details.phone,
        status: "pending_email_verification",
      },
    };
  }
  async resendEmailCode(_email: string): Promise<RegistrationStarted> {
    await delay(null);
    return this.started();
  }
  async verifyEmailCode(_email: string, code: string) {
    return delay(/^\d{6}$/.test(code));
  } // demo: any 6 digits
  resumeProgress(): string | null {
    return null;
  }
  async confirmProgress(): Promise<boolean> {
    return true;
  }
  discardProgress(): void {}
  async submit(r: NewRegistration): Promise<Registration> {
    const reg: Registration = {
      id: ref("R"),
      firstName: r.firstName,
      lastName: r.lastName,
      gender: "Female",
      dateOfBirth: r.dateOfBirth,
      email: r.email,
      phone: r.phone,
      stateOfResidence: r.stateOfResidence,
      address: r.address,
      heardAboutUs: r.heardAboutUs,
      referredBy: r.referredBy || undefined,
      nextOfKin: r.nextOfKin,
      submittedAt: this.clock.now().toISOString(),
      status: "New",
    };
    registrations.unshift(reg);
    return delay(reg);
  }
}

const settings: PlatformSettings = structuredClone(DEFAULT_SETTINGS);
const ruleChangeRequests: RuleChangeRequest[] = [
  {
    id: "RCR-1",
    rule: "minimum_per_payment",
    ruleLabel: "Minimum per payment",
    currentValue: "10000.00",
    proposedValue: "5000.00",
    reason: "Lower payment barrier for less privileged members.",
    status: "pending",
    requestedBy: "Chioma Balogun",
    reviewedBy: null,
    reviewedAt: null,
    decisionReason: null,
    createdAt: "2026-11-24T14:29:15+00:00",
  },
  {
    id: "RCR-2",
    rule: "platform_charge_per_payment",
    ruleLabel: "Platform charge per payment",
    currentValue: "100.00",
    proposedValue: "150.00",
    reason: "Gateway charges have increased.",
    status: "approved",
    requestedBy: "Grace Bello",
    reviewedBy: "Super Admin",
    reviewedAt: "2026-11-24T11:41:45+00:00",
    decisionReason: "Applied directly by a super administrator.",
    createdAt: "2026-11-24T11:41:45+00:00",
  },
];
const yearOf = (id: string, year: number) => {
  const y = savingsYears.find((x) => x.memberId === id && x.year === year);
  if (!y) throw notFound("Savings year");
  return y;
};
const memberOf = (id: string) => {
  const m = members.find((x) => x.id === id);
  if (!m) throw notFound("Member");
  return m;
};

export class MockSettingsRepository implements SettingsRepository {
  async get() {
    return delay(settings, 50);
  }
  async save(update: SavingsCycleUpdate) {
    settings.minimumByYear = {
      ...settings.minimumByYear,
      [update.year]: update.minimumPerPayment,
    };
    settings.platformCharge = update.platformChargePerPayment;
    settings.cutoffMonth = update.cutoffMonth;
    settings.payoutDates = {
      ...settings.payoutDates,
      [update.year]: update.payoutDate,
    };
    return delay(settings, 50);
  }
  async requestRuleChange(input: SavingsRuleChangeInput) {
    ruleChangeRequests.unshift({
      id: `RCR-${ruleChangeRequests.length + 1}`,
      rule: input.rule,
      ruleLabel: input.rule.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()),
      currentValue: "—",
      proposedValue: input.proposedValue,
      reason: input.reason,
      status: "pending",
      requestedBy: "You",
      reviewedBy: null,
      reviewedAt: null,
      decisionReason: null,
      createdAt: new Date().toISOString(),
    });
    await delay(null, 50);
    return "Rule change request submitted.";
  }
  async listRuleChangeRequests() {
    return delay([...ruleChangeRequests], 50);
  }
  async approveRuleChangeRequest(id: string) {
    const request = ruleChangeRequests.find((r) => r.id === id);
    if (!request) throw notFound("Rule change request");
    request.status = "approved";
    request.reviewedBy = "Super Admin";
    request.reviewedAt = new Date().toISOString();
    request.decisionReason = "Approved by a super administrator.";
    await delay(null, 50);
  }
  async rejectRuleChangeRequest(id: string, reason: string) {
    const request = ruleChangeRequests.find((r) => r.id === id);
    if (!request) throw notFound("Rule change request");
    request.status = "rejected";
    request.reviewedBy = "Super Admin";
    request.reviewedAt = new Date().toISOString();
    request.decisionReason = reason;
    await delay(null, 50);
  }
}
export class MockTestimonialRepository implements TestimonialRepository {
  async listPublished() {
    return delay(
      testimonials
        .filter((t) => t.status === "Published")
        .sort((a, b) => a.order - b.order),
      80,
    );
  }
  async listAll(query?: { status?: "draft" | "published" }) {
    const filtered = [...testimonials]
      .filter((t) =>
        query?.status
          ? t.status.toLowerCase() === query.status
          : true,
      )
      .sort((a, b) => a.order - b.order);
    return delay(filtered, 80);
  }
  async listAllPage(query?: {
    status?: "draft" | "published";
    page?: number;
    per_page?: number;
  }) {
    const data = await this.listAll(query);
    return {
      data,
      meta: {
        current_page: query?.page ?? 1,
        per_page: query?.per_page ?? 15,
        last_page: 1,
        total: data.length,
      },
    };
  }
  async save(t: {
    id?: string;
    name: string;
    descriptor: string;
    quote: string;
    status: Testimonial["status"];
    agreedToAppear?: boolean;
  }) {
    if (t.id) {
      const x = testimonials.find((y) => y.id === t.id);
      if (!x) throw notFound("Testimonial");
      Object.assign(x, t);
      return delay(x);
    }
    const created: Testimonial = {
      ...t,
      id: `T${Date.now().toString(36).toUpperCase()}`,
      order: Math.max(...testimonials.map((y) => y.order)) + 1,
    };
    testimonials.push(created);
    return delay(created);
  }
  async setStatus(id: string, status: Testimonial["status"]) {
    const x = testimonials.find((y) => y.id === id);
    if (!x) throw notFound("Testimonial");
    x.status = status;
    return delay(x);
  }
  async move(id: string, direction: -1 | 1) {
    const sorted = [...testimonials].sort((a, b) => a.order - b.order);
    const i = sorted.findIndex((y) => y.id === id),
      j = i + direction;
    if (i < 0 || j < 0 || j >= sorted.length)
      throw new Error("Cannot move further.");
    [sorted[i].order, sorted[j].order] = [sorted[j].order, sorted[i].order];
    return delay([...testimonials].sort((a, b) => a.order - b.order));
  }
  async remove(id: string) {
    const i = testimonials.findIndex((y) => y.id === id);
    if (i < 0) throw notFound("Testimonial");
    testimonials.splice(i, 1);
    await delay(null, 50);
  }
}

export class MockPayoutAccountRepository implements PayoutAccountRepository {
  constructor(private readonly clock: Clock) {}
  async getPayoutAccount(id: string) {
    return delay(memberOf(id).payoutAccount ?? null, 60);
  }
  async listBanks() {
    return delay(banks, 80);
  }
  async resolveAccountName(_bank: string, accountNumber: string) {
    return delay(accountNumber.length === 10 ? "ACCOUNT HOLDER NAME" : "");
  }
  async savePayoutAccount(
    id: string,
    a: { bankCode: string; bankName: string; accountNumber: string },
  ) {
    const m = memberOf(id);
    m.payoutAccount = {
      ...a,
      accountName: `${m.firstName} ${m.lastName}`.toUpperCase(),
      verifiedAt: this.clock.now().toISOString(),
    };
    m.onboarding = "Target";
    return delay(m.payoutAccount);
  }
}

export class MockSavingsTargetRepository implements SavingsTargetRepository {
  async setTarget(id: string, year: number, amountKobo: Kobo) {
    const y = savingsYears.find((x) => x.memberId === id && x.year === year);
    if (y) y.target = amountKobo;
    await delay(null, 50);
  }
}

export class MockSavingsDashboardRepository implements SavingsDashboardRepository {
  constructor(private readonly clock: Clock) {}
  async get(memberId?: string): Promise<SavingsDashboard> {
    const now = this.clock.now();
    const member = members.find((m) => m.id === memberId) ?? members[0];
    const year = now.getFullYear();
    const savingsYear = savingsYears.find(
      (y) => y.memberId === member.id && y.year === year,
    ) ?? {
      memberId: member.id,
      year,
      startMonth: 0 as MonthIndex,
      joinMonth: null,
      target: 0,
      targets: {},
      locks: {},
    };
    const txs = transactions.filter((t) => t.memberId === member.id);
    const open = openMonth(savingsYear, now, DEFAULT_SETTINGS);
    const nextMonth = open ?? 0;
    const nextYear = open === null ? year + 1 : year;
    const nextPeriod = {
      year: nextYear,
      month: nextMonth + 1,
      period: `${nextYear}-${String(nextMonth + 1).padStart(2, "0")}`,
      monthName: MONTHS[nextMonth],
      deadline: deadlineFor(nextYear, nextMonth).toISOString(),
    };
    const targetMonths = targetHistory(savingsYear, txs, now, DEFAULT_SETTINGS);
    const payoutDate = DEFAULT_SETTINGS.payoutDates[year] ?? `${year}-12-14`;
    let defaultedMonths = 0;
    for (
      let i = savingsYear.startMonth;
      i <= DEFAULT_SETTINGS.lastSavingsMonth;
      i++
    ) {
      if (monthState(savingsYear, txs, i, now, DEFAULT_SETTINGS) === "missed")
        defaultedMonths++;
    }
    await delay(null, 50);
    return {
      activeMonth: open === null ? null : nextPeriod,
      nextPeriod,
      summary: {
        year,
        savedThisYear: savedThisYear(savingsYear, txs),
        totalSaved: txs
          .filter((t) => t.kind === "Contribution" && t.status === "Successful")
          .reduce((sum, t) => sum + t.amountKobo, 0),
        totalMonths: monthsSaved(savingsYear, txs, DEFAULT_SETTINGS),
        monthsTargetMet: targetMonths.filter(Boolean).length,
        defaultedMonths,
        streak: targetStreak(savingsYear, txs, now, DEFAULT_SETTINGS),
      },
      payoutJourney: {
        year,
        payoutDate,
        steps: [
          {
            step: 1,
            title: "Saving year",
            description: `January–November · ${open === null ? "closed" : `${MONTHS[open]} open`}`,
            completed: open === null,
            active: open !== null,
          },
          {
            step: 2,
            title: "Interest calculated",
            description: "After November closes",
            completed: false,
            active: false,
          },
          {
            step: 3,
            title: "Approval",
            description: "Interest and payout approved by Iconic Wealth Hub",
            completed: false,
            active: false,
          },
          {
            step: 4,
            title: "Payout day",
            description: "You withdraw your savings and interest",
            completed: false,
            active: false,
          },
        ],
      },
      settings: {
        minimumPerPayment: minimumFor(DEFAULT_SETTINGS, year),
        platformChargePerPayment: DEFAULT_SETTINGS.platformCharge,
      },
    };
  }
  async getMonths(year?: number): Promise<SavingsMonth[]> {
    const y = year ?? this.clock.now().getFullYear();
    const now = this.clock.now();
    const member = members[0];
    const savingsYear = savingsYears.find(
      (sy) => sy.memberId === member.id && sy.year === y,
    ) ?? {
      memberId: member.id,
      year: y,
      startMonth: 0 as MonthIndex,
      joinMonth: null,
      target: 0,
      targets: {},
      locks: {},
    };
    const txs = transactions.filter((t) => t.memberId === member.id);
    const out: SavingsMonth[] = [];
    for (let i = 0; i <= DEFAULT_SETTINGS.lastSavingsMonth; i++) {
      const st = monthState(savingsYear, txs, i, now, DEFAULT_SETTINGS);
      const status =
        st === "saved"
          ? "saved"
          : st === "missed"
            ? "defaulted"
            : st === "open" || st === "catchup"
              ? "open"
              : "upcoming";
      const saved = monthTotal(savingsYear, txs, i);
      const min = minimumFor(DEFAULT_SETTINGS, y);
      out.push({
        id: null,
        year: y,
        month: i + 1,
        period: `${y}-${String(i + 1).padStart(2, "0")}`,
        monthName: MONTHS[i],
        status,
        statusLabel: status.charAt(0).toUpperCase() + status.slice(1),
        targetAmount: null,
        savedAmount: saved,
        remainingAmount: 0 as Kobo,
        progressPercentage: null,
        targetMet: saved >= min,
        contributionsCount: monthPayments(savingsYear, txs, i).length,
        closeNote: `Closed automatically after ${formatShortDate(deadlineFor(y, i as MonthIndex))}`,
        deadline: deadlineFor(y, i as MonthIndex).toISOString(),
      });
    }
    await delay(null, 50);
    return out;
  }
}

export class MockMemberRepository implements MemberRepository {
  constructor(private readonly clock: Clock) {}
  async getMember(id: string) {
    return delay(memberOf(id));
  }
  async getSavingsYear(id: string, year: number) {
    return delay(yearOf(id, year));
  }
  async setTarget(
    id: string,
    year: number,
    month: MonthIndex | null,
    amount: Kobo,
    applyToFollowing: boolean,
  ) {
    const y = yearOf(id, year);
    if (applyToFollowing || month === null) {
      y.target = amount;
      if (month !== null)
        for (let k = month + 1; k < 12; k++) delete y.targets[k];
    }
    if (month !== null) y.targets[month] = amount;
    return delay(y);
  }
  async lockMonth(id: string, year: number, month: MonthIndex) {
    const y = yearOf(id, year);
    if (
      !canLock(
        y,
        transactions.filter((t) => t.memberId === id),
        month,
        this.clock.now(),
        settings,
      )
    )
      throw new Error("This month can’t be locked yet.");
    y.locks[month] = { by: "member", on: this.clock.now().toISOString() };
    return delay(y);
  }
  async markCommunityJoined(id: string) {
    const m = memberOf(id);
    if (m.community === "Eligible") m.community = "Granted";
    await delay(null, 50);
  }
  async requestChange(
    _id: string,
    _field: ChangeField,
    _value: string,
    _reason: string,
  ) {
    await delay(null);
  }
  async completeOnboarding(id: string) {
    memberOf(id).onboarding = "Complete";
    await delay(null, 50);
  }
  async listTransactions(id: string) {
    return delay(transactions.filter((t) => t.memberId === id));
  }
  async listActivity(params: { page?: number; per_page?: number } = {}) {
    const data = transactions;
    const page = params.page ?? 1;
    const perPage = params.per_page ?? 15;
    return delay({
      data,
      meta: {
        current_page: page,
        per_page: perPage,
        last_page: 1,
        total: data.length,
      },
    });
  }
  async listNotifications() {
    return delay([]);
  }
  async listNotificationsPage(query: { page?: number; per_page?: number } = {}) {
    return delay({
      data: [],
      meta: {
        current_page: query.page ?? 1,
        per_page: query.per_page ?? 15,
        last_page: 1,
        total: 0,
        unread_count: 0,
      },
    });
  }
  async markNotificationRead(notificationId: string): Promise<MemberNotification> {
    return delay({
      id: notificationId,
      title: "Notification",
      body: "",
      createdAt: new Date().toISOString(),
      read: true,
      readAt: new Date().toISOString(),
      link: "/member/home",
      tone: "neutral" as const,
    });
  }
  async markAllNotificationsRead() {
    return delay({ markedCount: 0 });
  }
  async requestPayout(
    id: string,
    year: number,
    destination: PayoutDestination,
  ): Promise<Transaction> {
    const m = memberOf(id),
      y = yearOf(id, year);
    if (
      transactions.some(
        (t) =>
          t.memberId === id &&
          t.kind === "Payout" &&
          t.year === year &&
          t.status !== "Failed",
      )
    )
      throw new Error(
        `A ${year} payout has already been requested for this account.`,
      );
    if (destination === "Bank account" && !m.payoutAccount)
      throw new Error(
        "Set up your payout account in Profile before withdrawing.",
      );
    const now = this.clock.now();
    const p = payoutProjection(
      y,
      transactions.filter((t) => t.memberId === id),
      now,
      settings,
    );
    if (p.totalKobo <= 0)
      throw new Error("There is nothing to pay out for this year yet.");
    const reference = `IWH-P-${String(year).slice(-2)}1217-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const walletPayout = destination === "Wallet";
    const tx: Transaction = {
      id: ref("TX"),
      reference,
      memberId: id,
      memberName: `${m.firstName} ${m.lastName}`,
      kind: "Payout",
      year,
      allocations: [],
      amountKobo: p.totalKobo,
      platformChargeKobo: 0,
      payoutDestination: destination,
      status: walletPayout ? "Successful" : "Processing",
      late: false,
      createdAt: now.toISOString(),
    };
    transactions.unshift(tx);
    if (walletPayout)
      walletEntries.unshift({
        id: ref("WE"),
        reference,
        memberId: id,
        kind: "Payout",
        direction: "Credit",
        amountKobo: p.totalKobo,
        status: "Successful",
        note: `${year} year-end payout`,
        createdAt: now.toISOString(),
      });
    return delay(tx);
  }
  async markPayoutReceived(
    id: string,
    transactionId: string,
  ): Promise<Transaction> {
    memberOf(id);
    const t = transactions.find(
      (x) => x.id === transactionId && x.memberId === id && x.kind === "Payout",
    );
    if (!t) throw notFound("Payout");
    if (t.status === "Processing") t.status = "Successful";
    return delay(t);
  }
}

export class MockContributionRepository implements ContributionRepository {
  private intents = new Map<
    string,
    {
      memberId: string;
      year: number;
      allocations: Allocation[];
      amount: Kobo;
      method: ContributionPaymentMethod;
    }
  >();
  constructor(
    private readonly clock: Clock,
    private readonly outcomeFor: (
      reference: string,
    ) => "Successful" | "Failed" | "Pending",
  ) {}
  async initiate(
    memberId: string,
    year: number,
    amount: Kobo,
    method: ContributionPaymentMethod = "Online",
  ): Promise<ContributionIntent> {
    const y = yearOf(memberId, year),
      m = memberOf(memberId);
    const plan = planAllocation(
      amount,
      y,
      transactions.filter((t) => t.memberId === memberId),
      this.clock.now(),
      settings,
    );
    if (!plan.ok) throw new Error(plan.error);
    const reference = ref("IWH-C");
    this.intents.set(reference, {
      memberId,
      year,
      allocations: plan.allocations,
      amount,
      method,
    });
    return delay({
      reference,
      amountKobo: amount,
      platformChargeKobo: chargeBreakdown(
        amount,
        settings.platformCharge,
        method,
      ).platformCharge,
      allocations: plan.allocations,
      email: m.email,
    });
  }
  private record(
    reference: string,
    i: {
      memberId: string;
      year: number;
      allocations: Allocation[];
      amount: Kobo;
      method: ContributionPaymentMethod;
    },
    status: "Successful" | "Failed" | "Pending",
  ): VerifiedContribution {
    const m = memberOf(i.memberId);
    const now = this.clock.now();
    const tx: Transaction = {
      id: ref("TX"),
      reference,
      gatewayReference: status === "Pending" ? undefined : ref("T"),
      memberId: i.memberId,
      memberName: `${m.firstName} ${m.lastName}`,
      kind: "Contribution",
      year: i.year,
      allocations: i.allocations,
      amountKobo: i.amount,
      platformChargeKobo: chargeBreakdown(
        i.amount,
        settings.platformCharge,
        i.method,
      ).platformCharge,
      paymentMethod: i.method,
      status,
      late: false,
      failureReason:
        status === "Failed"
          ? "Declined by your bank: insufficient funds"
          : undefined,
      createdAt: now.toISOString(),
    };
    transactions.unshift(tx);
    let communityUnlocked = false;
    if (status === "Successful") {
      const y = yearOf(i.memberId, i.year);
      y.locks = autoLocksAfter(
        y,
        transactions.filter((t) => t.memberId === i.memberId),
        settings,
        now.toISOString(),
      );
      if (
        m.community === "Locked" &&
        i.amount >= minimumFor(settings, i.year)
      ) {
        m.community = "Eligible";
        communityUnlocked = true;
      }
    }
    return { transaction: tx, communityUnlocked };
  }
  async verify(reference: string): Promise<VerifiedContribution> {
    const i = this.intents.get(reference);
    if (!i) throw notFound("Payment");
    return delay(this.record(reference, i, this.outcomeFor(reference)));
  }
  async payFromWallet(
    memberId: string,
    year: number,
    amount: Kobo,
  ): Promise<VerifiedContribution> {
    const y = yearOf(memberId, year);
    const plan = planAllocation(
      amount,
      y,
      transactions.filter((t) => t.memberId === memberId),
      this.clock.now(),
      settings,
    );
    if (!plan.ok) throw new Error(plan.error);
    // Wallet payments are free: only online (Paystack) payments carry the platform charge.
    const total = chargeBreakdown(
      amount,
      settings.platformCharge,
      "Wallet",
    ).total;
    const availableKobo = walletBalances(
      walletEntries.filter((e) => e.memberId === memberId),
    ).availableKobo;
    if (total > availableKobo)
      throw new Error(
        `Your wallet balance is too low. Top up ${formatNaira(total - availableKobo)} to continue.`,
      );
    const reference = ref("IWH-C");
    const i = {
      memberId,
      year,
      allocations: plan.allocations,
      amount,
      method: "Wallet" as const,
    };
    walletEntries.unshift({
      id: ref("WE"),
      reference,
      memberId,
      kind: "Contribution",
      direction: "Debit",
      amountKobo: total,
      status: "Successful",
      note: `Savings · ${plan.allocations.map((a) => MONTHS_SHORT[a.month]).join(", ")} ${year}`,
      createdAt: this.clock.now().toISOString(),
    });
    return delay(this.record(reference, i, "Successful"));
  }
  async confirmBankTransfer(
    memberId: string,
    year: number,
    amount: Kobo,
  ): Promise<VerifiedContribution> {
    const y = yearOf(memberId, year);
    const plan = planAllocation(
      amount,
      y,
      transactions.filter((t) => t.memberId === memberId),
      this.clock.now(),
      settings,
    );
    if (!plan.ok) throw new Error(plan.error);
    // Recorded as Pending: nothing counts towards savings until the team confirms the transfer arrived.
    const reference = ref("IWH-C");
    return delay(
      this.record(
        reference,
        {
          memberId,
          year,
          allocations: plan.allocations,
          amount,
          method: "Bank Account",
        },
        "Pending",
      ),
    );
  }
}

const notifications: NotificationSettings = {
  channels: ["In-app", "Email", "SMS", "WhatsApp"],
  events: [
    { key: "payment_due_reminder", label: "Payment due reminder" },
    { key: "payment_received", label: "Payment received" },
    { key: "payment_failed", label: "Payment failed" },
    { key: "payout_ready", label: "Payout ready" },
    { key: "new_registration", label: "New registration" },
    { key: "year_end_announcement", label: "Year-end announcement" },
  ],
  matrix: {
    payment_due_reminder: {
      "In-app": true,
      Email: true,
      SMS: false,
      WhatsApp: false,
    },
    payment_received: {
      "In-app": true,
      Email: true,
      SMS: false,
      WhatsApp: false,
    },
    payment_failed: {
      "In-app": true,
      Email: true,
      SMS: false,
      WhatsApp: false,
    },
    payout_ready: {
      "In-app": true,
      Email: true,
      SMS: false,
      WhatsApp: true,
    },
    new_registration: {
      "In-app": true,
      Email: true,
      SMS: false,
      WhatsApp: false,
    },
    year_end_announcement: {
      "In-app": true,
      Email: true,
      SMS: false,
      WhatsApp: false,
    },
  },
  reminderDays: 3,
  availableReminderDays: [1, 3, 5],
};

const interestOf = (year: number) => {
  const w = interestYears.find((x) => x.year === year);
  if (!w) throw notFound("Interest configuration");
  return w;
};
/** Keeps the server-style progress fields in step with mock workflow transitions. */
const completeInterestStage = (
  w: InterestWorkflow,
  key: string,
  at = new Date().toISOString(),
) => {
  w.stages = w.stages.map((s) =>
    s.key === key ? { ...s, status: "completed" as const, completedAt: at } : s,
  );
  w.completedStages = w.stages
    .filter((s) => s.status === "completed")
    .map((s) => s.key);
  const next = w.stages.find((s) => s.status === "pending");
  w.currentStage = next?.key ?? null;
  w.stages = w.stages.map((s) =>
    next && s.key === next.key ? { ...s, status: "current" as const } : s,
  );
  w.statusLabel = w.status;
};
const resetInterestStagesFrom = (w: InterestWorkflow, key: string) => {
  const start = w.stages.findIndex((s) => s.key === key);
  w.stages = w.stages.map((s, i) =>
    i < start
      ? s
      : i === start
        ? { ...s, status: "current" as const, completedAt: null }
        : { ...s, status: "pending" as const, completedAt: null },
  );
  w.completedStages = w.stages
    .filter((s) => s.status === "completed")
    .map((s) => s.key);
  w.currentStage = key;
  w.statusLabel = w.status;
};
/** Mirrors the `wizard_stages` array returned by the config detail endpoint. */
const buildInterestWizardStages = (
  w: InterestWorkflow,
): InterestWizardStage[] =>
  interestWizardSteps(w).map((s) => ({
    ...s,
    completedAt: s.status === "completed" ? "2026-11-16T13:56:52+00:00" : null,
  }));

const rateForContribution = (
  amountKobo: Kobo,
  w: InterestWorkflow,
): number | null =>
  w.rateMode === "Contribution ranges"
    ? (w.bands.find(
        (b) =>
          amountKobo >= b.minKobo &&
          (b.maxKobo == null || amountKobo <= b.maxKobo),
      )?.rate ?? null)
    : w.rate;
const hasRateConfig = (w: InterestWorkflow) =>
  w.rateMode === "Contribution ranges" ? w.bands.length > 0 : w.rate != null;
const calcPreview = (w: InterestWorkflow): InterestCalcRow[] => {
  const total = memberSummaries.reduce((s, m) => s + m.savedKobo, 0) || 1;
  const inScope = (id: string) =>
    w.scope !== "Selected members" || w.selectedMemberIds.includes(id);
  const excluded = new Set(w.excludedMemberIds ?? []);
  return memberSummaries
    .filter((m) => !excluded.has(m.id))
    .map((m) => {
      const rate = rateForContribution(m.savedKobo, w);
      const eligible =
        m.eligibility === "Eligible" && inScope(m.id) && rate != null;
      const rawKobo = rate != null ? (m.savedKobo * rate) / 100 : 0;
      return {
        memberId: m.id,
        memberName: m.name,
        contributionsKobo: m.savedKobo,
        sharePct: Math.round((m.savedKobo / total) * 1000) / 10,
        interestKobo: eligible
          ? w.rounding === "Nearest kobo"
            ? Math.round(rawKobo)
            : Math.round(rawKobo / 100) * 100
          : 0,
        eligible,
        rate,
        reason: !inScope(m.id)
          ? "Not selected for interest"
          : rate == null
            ? "No contribution range matches"
            : m.forfeitReason,
      };
    });
};
const applyPreviewTotals = (
  w: InterestWorkflow,
  preview: InterestCalcRow[],
) => {
  w.eligible = preview.filter((p) => p.eligible).length;
  w.forfeited = preview.filter((p) => !p.eligible).length;
  w.contributionsKobo = preview.reduce((s, p) => s + p.contributionsKobo, 0);
  w.interestKobo = preview.reduce((s, p) => s + p.interestKobo, 0);
};
const batchOf = (id: string) => {
  const b = payoutBatches.find((x) => x.id === id);
  if (!b) throw notFound("Payout batch");
  return b;
};
const completeBatchIfDone = (b: PayoutBatch) => {
  if (
    b.rows.every((r) => r.status === "Paid" || r.status === "Paid manually")
  ) {
    b.status = "Completed";
    b.history.push([
      new Date().toISOString(),
      "All transfers paid · batch completed",
      "System",
    ]);
    const w = interestYears.find((x) => x.year === b.year);
    if (w) {
      w.status = "Paid out";
      w.statusLabel = w.status;
    }
  } else if (b.rows.some((r) => r.status === "Failed")) b.status = "Partial";
};

export class MockAdminRepository implements AdminRepository {
  async dashboard(year: number) {
    void year;
    return delay({
      year: 2026,
      members: 21,
      newThisMonth: 20,
      activeSavers: 1,
      activeSaversPercent: 5,
      totalSavingsKobo: naira(19_800),
      pendingPayments: 0,
      currentMonthCompliance: {
        month: 11,
        monthName: "November",
        dueDate: "2026-12-05",
        paid: 0,
        notPaid: 1,
        of: 1,
      },
      monthlyPaid: [
        { month: 1, monthName: "January", paid: 0, due: 0 },
        { month: 2, monthName: "February", paid: 0, due: 0 },
        { month: 3, monthName: "March", paid: 0, due: 0 },
        { month: 4, monthName: "April", paid: 0, due: 0 },
        { month: 5, monthName: "May", paid: 0, due: 0 },
        { month: 6, monthName: "June", paid: 0, due: 0 },
        { month: 7, monthName: "July", paid: 0, due: 0 },
        { month: 8, monthName: "August", paid: 0, due: 0 },
        { month: 9, monthName: "September", paid: 0, due: 0 },
        { month: 10, monthName: "October", paid: 1, due: 0 },
        { month: 11, monthName: "November", paid: 0, due: 0 },
      ],
      interestEligibility: {
        eligible: null,
        forfeited: null,
        latePayments: 0,
        missedMonths: 7,
      },
      interest: {
        status: null,
        statusLabel: "Not started",
        rate: null,
        id: null,
        payoutBatch: null,
      },
      failedPayments: [],
      recentActivity: [
        {
          action: "Updated savings target",
          record: "01a1d442-cb66-70e0-bfab-7ab330701451",
          actor: "Marycynthia Ezeanya",
          type: "financial",
          createdAt: "2026-11-13T10:00:36+00:00",
        },
        {
          action: "Set savings target",
          record: "01a1d442-cb66-70e0-bfab-7ab330701451",
          actor: "Marycynthia Ezeanya",
          type: "financial",
          createdAt: "2026-11-13T09:39:20+00:00",
        },
        {
          action: "Setup payout bank account",
          record: "01a1d446-8364-721c-a03c-2b00ff358ff7",
          actor: "Marycynthia Ezeanya",
          type: "financial",
          createdAt: "2026-11-13T09:39:13+00:00",
        },
        {
          action: "Approved member record",
          record: "QK9NFH",
          actor: "Super Admin",
          type: "members",
          createdAt: "2026-11-13T09:38:47+00:00",
        },
        {
          action: "Viewed member record",
          record: "75GLBR",
          actor: "Super Admin",
          type: "access",
          createdAt: "2026-11-13T08:23:15+00:00",
        },
      ],
    });
  }
  async listMembers(q: MemberQuery) {
    const s = q.search.trim().toLowerCase();
    const accountStatus = (m: (typeof memberSummaries)[number]) =>
      m.accountStatus ?? (m.status === "Active" ? "active" : "suspended");
    const inBaseline = (m: (typeof memberSummaries)[number]) =>
      q.baseline === undefined ||
      (q.baseline === "10000-50000"
        ? m.targetKobo >= naira(10_000) && m.targetKobo <= naira(50_000)
        : m.targetKobo > naira(50_000));
    const filtered = memberSummaries.filter(
      (m) =>
        (q.tab === "All" ||
          (q.tab === "Active" && m.status === "Active") ||
          (q.tab === "Suspended" && m.status === "Suspended") ||
          (q.tab === "NotPaid" && m.currentMonthStatus !== "Paid") ||
          (q.tab === "Forfeited" && m.eligibility === "Forfeited")) &&
        (!s || `${m.name} ${m.id}`.toLowerCase().includes(s)) &&
        (!q.status || accountStatus(m) === q.status) &&
        (!q.eligibility || m.eligibility === q.eligibility) &&
        (q.referred === undefined || q.referred === !!m.referredBy) &&
        (!q.joinedYear || m.joinedOn.startsWith(q.joinedYear)) &&
        inBaseline(m),
    );
    const perPage = 20;
    const total = filtered.length;
    const lastPage = Math.max(1, Math.ceil(total / perPage));
    const currentPage = Math.min(Math.max(q.page ?? 1, 1), lastPage);
    const start = (currentPage - 1) * perPage;
    return delay(
      {
        data: filtered.slice(start, start + perPage),
        meta: {
          current_page: currentPage,
          per_page: perPage,
          last_page: lastPage,
          total,
        },
      },
      120,
    );
  }
  async countMembers() {
    const c = (f: (m: (typeof memberSummaries)[number]) => boolean) =>
      memberSummaries.filter(f).length;
    return delay(
      {
        All: memberSummaries.length,
        Active: c((m) => m.status === "Active"),
        Suspended: c((m) => m.status === "Suspended"),
        NotPaid: c((m) => m.currentMonthStatus !== "Paid"),
        Forfeited: c((m) => m.eligibility === "Forfeited"),
      },
      50,
    );
  }
  async addMember(input: NewAdminMemberInput): Promise<CreatedAdminMember> {
    const firstName = input.firstName.trim();
    const lastName = input.lastName.trim();
    const email = input.email.trim();
    const phone = input.phone?.trim();
    if (!firstName || !lastName)
      throw new Error("Enter the member's first and last name.");
    if (!isEmail(email)) throw new Error("Enter a valid email address.");
    if (
      members.some((m) => m.email.toLowerCase() === email.toLowerCase())
    )
      throw new Error("A member with this email already exists.");
    if (phone && !isPhone(phone))
      throw new Error("Enter an 11-digit phone number.");

    const name = `${firstName} ${lastName}`;
    const id = `IWH-${String(1251 + members.length).padStart(5, "0")}`;
    const joinedOn = new Date().toISOString().slice(0, 10);
    const referredBy = input.referredBy?.trim() || undefined;

    members.unshift({
      id,
      firstName,
      lastName,
      gender: input.gender,
      dateOfBirth: input.dateOfBirth,
      email,
      phone: phone ?? "",
      stateOfResidence: input.stateOfResidence,
      address: input.residentialAddress.trim(),
      nextOfKin: {
        name: input.nextOfKinName.trim(),
        relationship: input.nextOfKinRelationship,
        phone: input.nextOfKinPhone.trim(),
      },
      status: "Active",
      joinedOn,
      referredBy,
      community: "Granted",
      onboarding: "PayoutAccount",
      isProfileComplete: false,
    });
    memberSummaries.unshift({
      id,
      name,
      status: "Active",
      targetKobo: naira(0),
      savedKobo: naira(0),
      monthsPaid: 0,
      currentMonthStatus: "Due",
      eligibility: "Eligible",
      referredBy,
      joinedOn,
    });
    return delay({ id, name, message: `${name} added.` });
  }
  async listRegistrations() {
    return delay(registrations);
  }
  async listAllMembers(
    _params: {
      search?: string;
      status?: import("@/domain/repositories").ApiMemberStatus;
      page?: number;
    } = {},
  ) {
    // Mock returns an empty page — this endpoint is only meaningful against the real API.
    return delay({
      data: [],
      meta: { current_page: 1, per_page: 15, last_page: 1, total: 0 },
    });
  }
  async getMemberDetail(
    _id: string,
  ): Promise<import("@/domain/repositories").ApiMemberDetail> {
    throw new Error("getMemberDetail is only available on the live API.");
  }
  async editMember(
    id: string,
    input: import("@/domain/repositories").AdminEditMemberInput,
  ): Promise<import("@/domain/repositories").ApiMemberDetail | null> {
    const m = members.find((x) => x.id === id);
    if (m) {
      if (input.dob) m.dateOfBirth = input.dob;
      if (input.phone) m.phone = input.phone;
      if (input.email) m.email = input.email;
      if (input.stateOfResidence) m.stateOfResidence = input.stateOfResidence;
      if (input.residentialAddress) m.address = input.residentialAddress;
      if (input.nextOfKinName) m.nextOfKin.name = input.nextOfKinName;
      if (input.nextOfKinPhone) m.nextOfKin.phone = input.nextOfKinPhone;
    }
    return delay(null);
  }
  async resetMemberCredentials(
    _id: string,
    input: import("@/domain/repositories").AdminResetCredentialsInput,
  ): Promise<string> {
    return delay(
      input.action === "resend_invite"
        ? "Login invite sent."
        : "Password reset link sent.",
    );
  }
  async approveMember(
    _id: string,
  ): Promise<import("@/domain/repositories").ApiMember> {
    throw new Error("approveMember is only available on the live API.");
  }
  async rejectMember(
    _id: string,
    _reason: string,
  ): Promise<import("@/domain/repositories").ApiMember> {
    throw new Error("rejectMember is only available on the live API.");
  }
  async deleteUnverifiedMember(_id: string): Promise<void> {
    throw new Error(
      "deleteUnverifiedMember is only available on the live API.",
    );
  }
  async suspendMember(
    id: string,
    reason: string,
  ): Promise<import("@/domain/repositories").ApiMember | null> {
    const m = members.find((x) => x.id === id);
    if (m) m.status = "Suspended";
    const s = memberSummaries.find((x) => x.id === id);
    if (s) s.status = "Suspended";
    void reason;
    return delay(null);
  }
  async reinstateMember(
    id: string,
    reason: string,
  ): Promise<import("@/domain/repositories").ApiMember | null> {
    const m = members.find((x) => x.id === id);
    if (m) m.status = "Active";
    const s = memberSummaries.find((x) => x.id === id);
    if (s) s.status = "Active";
    void reason;
    return delay(null);
  }
  async decideRegistration(
    id: string,
    decision: "Approved" | "Rejected",
    reason?: string,
  ) {
    const r = registrations.find((x) => x.id === id);
    if (!r) throw notFound("Registration");
    if (r.status !== "New")
      throw new Error("Only new registrations can be decided.");
    if (decision === "Rejected" && !reason?.trim())
      throw new Error("A reason is required to reject a registration.");
    r.status = decision;
    if (decision === "Approved")
      r.memberId = `IWH-0${1251 + registrations.length + Math.floor(Math.random() * 40)}`;
    else r.reason = reason!.trim();
    return delay(r);
  }
  async getSavingsDashboard(
    query: AdminSavingsQuery,
  ): Promise<AdminSavingsDashboard> {
    const toStatus = (raw: string): AdminSavingsStatus => {
      if (raw === "Paid" || raw === "Locked") return "up_to_date";
      if (raw === "Late") return "late";
      if (raw === "Missed") return "missed";
      return "due";
    };
    const all: AdminSavingsMember[] = memberSummaries.map((m) => ({
      id: m.id,
      member_id: m.id,
      name: m.name,
      monthly_target: m.targetKobo,
      months_saved: m.monthsPaid,
      total_months: 11,
      total_saved: m.savedKobo,
      focus_month_status: toStatus(m.currentMonthStatus),
      interest_eligible: m.eligibility === "Eligible",
    }));
    const summary = {
      total_saved: all.reduce((s, m) => s + m.total_saved, 0),
      member_count: all.length,
      up_to_date: all.filter((m) => m.focus_month_status === "up_to_date")
        .length,
      locked_early: transactions.filter(
        (t) =>
          t.kind === "Contribution" &&
          t.status === "Successful" &&
          t.allocations.length > 1,
      ).length,
      behind: all.filter(
        (m) =>
          m.focus_month_status === "late" || m.focus_month_status === "missed",
      ).length,
    };
    const monthly_chart = MONTHS_SHORT.map((_, i) => ({
      month: i + 1,
      up_to_date: 0,
      paid: all.filter((m) => m.months_saved > i).length,
      late: 0,
      missed: all.filter((m) => m.months_saved <= i).length,
    }));
    const q = query.search?.trim().toLowerCase() ?? "";
    const members = all.filter(
      (m) =>
        (!query.status ||
          query.status === "All" ||
          m.focus_month_status === query.status) &&
        (!q || `${m.name} ${m.member_id}`.toLowerCase().includes(q)),
    );
    return delay(
      {
        year: query.year,
        focus_month: 11,
        summary,
        monthly_chart,
        members,
      },
      120,
    );
  }
  async savingsOverview(year: number) {
    void year;
    return delay(
      {
        rows: memberSummaries,
        monthly: MONTHS_SHORT.map((month, i) => ({
          month,
          members: memberSummaries.filter((s) => s.monthsPaid > i).length,
        })),
      },
      120,
    );
  }
  listTransactions(): Promise<Transaction[]>;
  listTransactions(query: TransactionQuery): Promise<TransactionListPage>;
  async listTransactions(
    query?: TransactionQuery,
  ): Promise<Transaction[] | TransactionListPage> {
    const sorted = [...transactions].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    if (!query) return delay(sorted, 120);

    const search = query.search?.trim().toLowerCase() ?? "";
    const now = Date.now();
    const daysAgo = (iso: string) =>
      (now - new Date(iso).getTime()) / 86_400_000;
    const filtered = sorted.filter((t) => {
      const matchesStatus =
        !query.status ||
        query.status === "All" ||
        (query.status === "Late" ? t.late : t.status === query.status);
      const matchesKind =
        !query.kind || query.kind === "All" || t.kind === query.kind;
      const matchesRange =
        !query.range ||
        query.range === "all" ||
        (query.range === "today"
          ? daysAgo(t.createdAt) < 1
          : daysAgo(t.createdAt) < Number(query.range));
      const matchesSearch =
        !search ||
        `${t.memberName} ${t.memberId} ${t.reference} ${t.gatewayReference ?? ""} ${Math.round(t.amountKobo / 100)}`
          .toLowerCase()
          .includes(search);
      return matchesStatus && matchesKind && matchesRange && matchesSearch;
    });

    const perPage = 20;
    const total = filtered.length;
    const lastPage = Math.max(1, Math.ceil(total / perPage));
    const currentPage = Math.min(Math.max(query.page ?? 1, 1), lastPage);
    const start = (currentPage - 1) * perPage;
    const counts: TransactionCounts = {
      all: transactions.length,
      successful: transactions.filter((t) => t.status === "Successful").length,
      pending: transactions.filter((t) => t.status === "Pending").length,
      failed: transactions.filter((t) => t.status === "Failed").length,
      late: transactions.filter((t) => t.late).length,
    };
    return delay(
      {
        data: filtered.slice(start, start + perPage),
        meta: {
          current_page: currentPage,
          per_page: perPage,
          last_page: lastPage,
          total,
          counts,
        },
      },
      120,
    );
  }
  async listInterest() {
    return delay(
      interestYears.map(
        ({
          year,
          status,
          rate,
          rateMode,
          eligible,
          forfeited,
          contributionsKobo,
          interestKobo,
          maker,
          checker,
          approvedAt,
          batchId,
        }) => ({
          year,
          status,
          rate,
          rateMode,
          eligible,
          forfeited,
          contributionsKobo,
          interestKobo,
          maker,
          checker,
          approvedAt,
          batchId,
        }),
      ),
      120,
    );
  }
  async getInterest(interestConfigId: number) {
    const w = interestOf(interestConfigId);
    return delay(
      {
        workflow: { ...w, wizardStages: buildInterestWizardStages(w) },
        preview: hasRateConfig(w) ? calcPreview(w) : [],
      },
      120,
    );
  }
  async getInterestYearDetails(
    year: number | string,
  ): Promise<import("@/domain/repositories").ApiInterestYearDetails> {
    const y = Number(year);
    const w = interestOf(y);
    const batch = payoutBatches.find((b) => b.year === y);
    return delay({
      interestConfigId: w.id ?? String(w.year),
      year: w.year,
      status: w.status.toLowerCase().replace(/\s+/g, "_"),
      statusLabel: w.statusLabel || w.status,
      rateType:
        w.rateMode === "Contribution ranges" ? "range" : "fixed",
      rate: w.rate,
      ranges: w.bands ?? [],
      proportionalBasis: true,
      eligibleMembers: w.eligible,
      forfeitedMembers: w.forfeited,
      eligibleContributionsKobo: w.contributionsKobo,
      totalInterestKobo: w.interestKobo,
      paidOutKobo: w.contributionsKobo + w.interestKobo,
      approval: {
        preparedBy: w.maker ?? "—",
        approvedBy: w.checker ?? "—",
        approvedAt: w.approvedAt ?? null,
      },
      payoutBatch: batch
        ? {
            batchCode: batch.id,
            status: batch.status.toLowerCase(),
            statusLabel: batch.status,
            membersCount: batch.count,
            totalPayoutKobo: batch.savingsKobo + batch.interestKobo,
            paidCount: batch.rows.filter((r) => r.status.startsWith("Paid")).length,
            failedCount: batch.rows.filter((r) => r.status === "Failed").length,
            pendingCount: batch.rows.filter((r) => r.status === "Pending").length,
          }
        : null,
      members: batch
        ? batch.rows.map((r, i) => ({
            id: `ROW-${i + 1}`,
            memberId: r.memberId,
            memberCode: r.memberId,
            memberName: r.memberName,
            savingsKobo: r.savingsKobo,
            interestKobo: r.interestKobo,
            totalPayoutKobo: r.totalKobo,
            eligibility: "Eligible" as const,
            eligibilityLabel: "Eligible",
            forfeitureReason: null,
            payoutId: r.reference,
            payoutStatus: r.status.toLowerCase(),
            payoutStatusLabel: r.status,
            failureReason: r.reason ?? null,
          }))
        : [],
    });
  }
  async createInterestConfig(payload: {
    year: number;
    savings_start: string;
    savings_end: string;
    contribution_close: string;
    rate: number;
    rounding: string;
    applies_to: string;
    proportional_basis: boolean;
    rate_type?: "fixed" | "range";
    ranges?: {
      from_amount: number | null;
      to_amount: number | null;
      rate: number;
    }[];
    member_ids?: string[];
  }) {
    let w = interestYears.find((x) => x.year === payload.year);
    if (!w) {
      // A brand-new year starts from the current-year shape, without inheriting
      // any rates, totals or approval data from an existing configuration.
      const template =
        interestYears.find((x) => x.year === new Date().getFullYear()) ??
        interestYears[interestYears.length - 1];
      w = {
        ...structuredClone(template),
        id: `IC-${payload.year}`,
        year: payload.year,
        status: "Not started",
        statusLabel: "Not started",
        rate: null,
        rateMode: "Fixed rate",
        bands: [],
        eligible: 0,
        forfeited: 0,
        contributionsKobo: 0,
        interestKobo: 0,
        closed: false,
        stage: 1,
        done: 0,
        scope: "All members",
        selectedMemberIds: [],
        excludedMemberIds: [],
        calc: false,
        note: "",
        notified: false,
        history: [],
        currentStage: "configure",
        completedStages: [],
        stages: [],
        calculationRunAt: null,
        createdBy: null,
        submittedBy: null,
        reviewedBy: null,
        submittedAt: null,
        reviewedAt: null,
      };
      interestYears.push(w);
    }
    if (w.closed) throw new Error("Closed years are read-only.");
    const bands: InterestBand[] = (payload.ranges ?? []).map((r) => ({
      minKobo: naira(r.from_amount ?? 0),
      maxKobo: r.to_amount == null ? null : naira(r.to_amount),
      rate: r.rate,
    }));
    Object.assign(w, {
      start: payload.savings_start,
      end: payload.savings_end,
      close: payload.contribution_close,
      rate: payload.rate,
      rateMode:
        payload.rate_type === "range" ? "Contribution ranges" : "Fixed rate",
      bands,
      rounding: payload.rounding,
      scope:
        payload.applies_to === "selected" ? "Selected members" : "All members",
      selectedMemberIds: payload.member_ids ?? [],
      status: "Draft",
      statusLabel: "Draft",
      done: 2,
      stage: 3,
      currentStage: "calculate",
      completedStages: ["configure"],
      history: [
        ...w.history,
        [new Date().toISOString(), "interest.config.created", "You"],
      ],
    });
    w.wizardStages = buildInterestWizardStages(w);
    return delay(w);
  }
  async saveInterestPeriod(
    year: number,
    period: { start: string; end: string; close: string },
  ) {
    const w = interestOf(year);
    if (w.closed) throw new Error("Closed years are read-only.");
    Object.assign(w, period);
    if (w.status === "Not started" || w.status === "Returned")
      w.status = "Draft";
    w.statusLabel = w.status;
    w.done = Math.max(w.done, 1);
    w.stage = 2;
    w.history.push([new Date().toISOString(), "Saved period setup", "You"]);
    return delay(w);
  }

  async saveInterestConfig(
    interestConfigId: number,
    config: {
      savings_start: string;
      savings_end: string;
      contribution_close: string;
      rate: number;
      rounding: string;
      applies_to: string;
      proportional_basis: boolean;
    },
  ) {
    const w = interestOf(interestConfigId);
    if (w.closed) throw new Error("Closed years are read-only.");
    Object.assign(w, {
      savings_start: config.savings_start,
      savings_end: config.savings_end,
      contribution_close: config.contribution_close,
      rate: config.rate,
      rounding: config.rounding,
      applies_to: config.applies_to,
      proportional_basis: config.proportional_basis,
    });
    if (w.status === "Not started" || w.status === "Returned")
      w.status = "Draft";
    w.statusLabel = w.status;
    w.done = Math.max(w.done, 1);
    w.stage = 2;
    w.history.push([
      new Date().toISOString(),
      "Saved interest configuration",
      "You",
    ]);
    return delay(w);
  }
  async saveInterestRules(year: number, rules: InterestRulesInput) {
    const w = interestOf(year);
    if (w.closed) throw new Error("Closed years are read-only.");
    if (
      rules.scope === "Selected members" &&
      rules.selectedMemberIds.length === 0
    )
      throw new Error("Select at least one member to apply interest to.");
    const rateMode = rules.rateMode ?? "Fixed rate";
    let rate: number | null = null;
    let bands: InterestBand[] = [];
    if (rateMode === "Fixed rate") {
      if (rules.rate == null || rules.rate < 0.1 || rules.rate > 30)
        throw new Error("Rate must be between 0.1% and 30%.");
      rate = rules.rate;
    } else {
      bands = [...(rules.bands ?? [])].sort((a, b) => a.minKobo - b.minKobo);
      if (!bands.length)
        throw new Error("Add at least one contribution range.");
      if (bands.some((b) => b.minKobo <= 0))
        throw new Error("Enter a starting amount for every range.");
      if (bands[0].minKobo !== naira(10_000))
        throw new Error("The lowest contribution range must start at ₦10,000.");
      bands.forEach((b, i) => {
        if (!Number.isFinite(b.rate) || b.rate < 0.1 || b.rate > 30)
          throw new Error("Each range rate must be between 0.1% and 30%.");
        if (b.maxKobo != null && b.maxKobo <= b.minKobo)
          throw new Error("Each range must end above where it starts.");
        const prev = bands[i - 1];
        if (prev) {
          if (prev.maxKobo == null)
            throw new Error("Only the last range can have no upper limit.");
          if (b.minKobo <= prev.maxKobo)
            throw new Error("Contribution ranges must not overlap.");
        }
      });
    }
    const scopeChanged =
      w.scope !== rules.scope ||
      w.selectedMemberIds.join(",") !== rules.selectedMemberIds.join(",");
    const rulesChanged =
      w.rateMode !== rateMode ||
      w.rate !== rate ||
      JSON.stringify(w.bands ?? []) !== JSON.stringify(bands) ||
      w.rounding !== rules.rounding ||
      scopeChanged;
    if (rulesChanged) w.calc = false;
    w.rateMode = rateMode;
    w.rate = rate;
    w.bands = bands;
    w.rounding = rules.rounding;
    w.scope = rules.scope;
    w.selectedMemberIds = rules.selectedMemberIds;
    if (w.status === "Not started" || w.status === "Returned")
      w.status = "Draft";
    w.statusLabel = w.status;
    completeInterestStage(w, "configure");
    w.done = Math.max(w.done, 2);
    w.stage = 3;
    const rateLabel =
      rateMode === "Fixed rate"
        ? `Set a fixed rate of ${rate}%`
        : `Set ${bands.length} contribution range${bands.length === 1 ? "" : "s"}`;
    w.history.push([
      new Date().toISOString(),
      rules.scope === "Selected members"
        ? `${rateLabel} · interest for ${rules.selectedMemberIds.length} selected members`
        : `${rateLabel} for all members`,
      "You",
    ]);
    return delay(w);
  }
  async setInterestExclusions(year: number, memberIds: string[]) {
    const w = interestOf(year);
    if (w.closed) throw new Error("Closed years are read-only.");
    if (
      w.status === "Pending approval" ||
      w.status === "Approved" ||
      w.status === "Paid out"
    )
      throw new Error("Interest is locked once submitted for approval.");
    const known = new Set(memberSummaries.map((m) => m.id));
    const next = [...new Set(memberIds)].filter((id) => known.has(id));
    const current = w.excludedMemberIds ?? [];
    const unchanged =
      next.length === current.length &&
      next.every((id) => current.includes(id));
    if (unchanged) return delay(w);
    const removed = next.length - current.length;
    w.excludedMemberIds = next;
    if (w.calc) applyPreviewTotals(w, calcPreview(w));
    w.history.push([
      new Date().toISOString(),
      removed > 0
        ? `Removed ${removed} member${removed === 1 ? "" : "s"} from payout`
        : "Restored removed members",
      "You",
    ]);
    return delay(w);
  }
  async runInterestCalculation(interestConfigId: number | string) {
    const w = interestOf(Number(interestConfigId));
    if (w.closed) throw new Error("Closed years are read-only.");
    if (!hasRateConfig(w)) throw new Error("Set interest rules first.");
    const preview = calcPreview(w);
    applyPreviewTotals(w, preview);
    w.calc = true;
    w.calculationRunAt = new Date().toISOString();
    completeInterestStage(w, "calculate");
    w.done = Math.max(w.done, 3);
    w.stage = 4;
    w.history.push([new Date().toISOString(), "Ran calculation", "You"]);
    return delay(w);
  }
  async getInterestEntries(
    interestConfigId: number | string,
  ): Promise<InterestCalculationEntries> {
    const w = interestOf(Number(interestConfigId));
    const entries = calcPreview(w);
    return delay({
      summary: {
        eligible: entries.filter((p) => p.eligible).length,
        forfeited: entries.filter((p) => !p.eligible).length,
        eligibleContributionsKobo: entries.reduce(
          (s, p) => s + p.contributionsKobo,
          0,
        ),
        interestKobo: entries.reduce((s, p) => s + p.interestKobo, 0),
      },
      entries,
    });
  }
  async submitInterest(year: number | string, note: string, by: string) {
    const w = interestOf(Number(year));
    if (w.closed) throw new Error("Closed years are read-only.");
    if (!w.calc) throw new Error("Run the calculation first.");
    w.status = "Pending approval";
    w.statusLabel = w.status;
    w.note = note;
    w.maker = by;
    w.submittedBy = { id: "", name: by };
    w.submittedAt = new Date().toISOString();
    completeInterestStage(w, "submit");
    w.done = Math.max(w.done, 4);
    w.stage = 5;
    w.history.push([new Date().toISOString(), "Submitted for approval", by]);
    return delay(w);
  }
  async decideInterest(
    interestConfigId: number | string,
    decision: "Approved" | "Returned",
    opts: { by: string; role?: AdminRole; reason?: string },
  ) {
    const w = interestOf(Number(interestConfigId));
    if (w.closed) throw new Error("Closed years are read-only.");
    if (opts.by === w.maker)
      throw new Error("You can’t approve or return a request you prepared.");
    if (opts.role && opts.role !== "SuperAdmin")
      throw new Error("Only a Super Admin can approve.");
    if (decision === "Approved") {
      w.status = "Approved";
      w.statusLabel = w.status;
      w.checker = opts.by;
      w.approvedAt = new Date().toISOString().slice(0, 10);
      w.reviewedBy = { id: "", name: opts.by };
      w.reviewedAt = new Date().toISOString();
      completeInterestStage(w, "approve");
      w.done = Math.max(w.done, 5);
      w.stage = 6;
      w.history.push([
        new Date().toISOString(),
        "Approved configuration",
        opts.by,
      ]);
    } else {
      if (!opts.reason?.trim())
        throw new Error("A reason is required to return to maker.");
      w.status = "Returned";
      w.statusLabel = w.status;
      w.rejectReason = opts.reason.trim();
      w.checker = opts.by;
      w.reviewedBy = { id: "", name: opts.by };
      w.reviewedAt = new Date().toISOString();
      w.calc = false;
      resetInterestStagesFrom(w, "configure");
      w.done = 1;
      w.stage = 2;
      w.history.push([
        new Date().toISOString(),
        `Returned to maker: ${opts.reason.trim()}`,
        opts.by,
      ]);
    }
    return delay(w);
  }
  async createPayoutBatch(year: number, by: string) {
    const w = interestOf(year);
    if (w.status !== "Approved")
      throw new Error("Approve the interest configuration first.");
    if (w.batchId) return delay(batchOf(w.batchId));
    const banks = ["GTBank", "Access Bank", "First Bank", "UBA", "Zenith Bank"];
    const batch: PayoutBatch = {
      id: `PB-${year}-12`,
      year,
      month: "December",
      status: "Awaiting approval",
      count: w.eligible,
      savingsKobo: w.contributionsKobo,
      interestKobo: w.interestKobo,
      maker: by,
      createdAt: new Date().toISOString(),
      rows: calcPreview(w)
        .filter((p) => p.eligible)
        .map((p, i) => ({
          memberId: p.memberId,
          memberName: p.memberName,
          savingsKobo: p.contributionsKobo,
          interestKobo: p.interestKobo,
          totalKobo: p.contributionsKobo + p.interestKobo,
          account: `${banks[i % banks.length]} •••• ${(1000 + i * 137).toString().slice(-4)}`,
          status: "Pending",
          reference: `IWH-P-${String(year).slice(2)}1218-${(2000 + i * 53).toString(36).toUpperCase().padStart(4, "0")}`,
        })),
      history: [[new Date().toISOString(), "Batch created", by]],
    };
    payoutBatches.unshift(batch);
    w.batchId = batch.id;
    completeInterestStage(w, "disburse");
    w.done = Math.max(w.done, 6);
    w.stage = 7;
    w.history.push([
      new Date().toISOString(),
      `Created payout batch ${batch.id}`,
      by,
    ]);
    return delay(batch);
  }
  async notifyInterest(
    interestConfigId: number | string,
    channels: InterestNotifyChannel[],
    by: string,
  ) {
    const w = interestOf(
      Math.trunc(Number(String(interestConfigId).match(/\d{4}/)?.[0] ?? 0)),
    );
    w.notified = true;
    w.done = 8;
    w.stage = 8;
    w.history.push([
      new Date().toISOString(),
      `Notified members via ${channels.join(", ") || "no channels"}`,
      by,
    ]);
    return delay(w);
  }
  async getInterestHistory(interestConfigId: number | string) {
    const w = interestOf(
      Math.trunc(Number(String(interestConfigId).match(/\d{4}/)?.[0] ?? 0)),
    );
    return delay(w.history.slice());
  }
  async getInterestPayouts(
    interestConfigId: number | string,
    batch: { id?: string; year?: number; month?: string } = {},
  ) {
    const year =
      batch.year ??
      Math.trunc(Number(String(interestConfigId).match(/\d{4}/)?.[0] ?? 0));
    const id = batch.id ?? `PB-${year}-12`;
    const existing = payoutBatches.find((x) => x.id === id);
    if (existing)
      return delay(
        { ...existing, interestConfigId: String(interestConfigId) },
        120,
      );
    const w = interestOf(year);
    const banks = ["GTBank", "Access Bank", "First Bank", "UBA", "Zenith Bank"];
    const maker = w.maker ?? "Administrator";
    return delay(
      {
        id,
        interestConfigId: String(interestConfigId),
        year,
        month: batch.month ?? "December",
        status: "Awaiting approval" as const,
        count: w.eligible,
        savingsKobo: w.contributionsKobo,
        interestKobo: w.interestKobo,
        maker,
        createdAt: w.submittedAt ?? new Date().toISOString(),
        rows: calcPreview(w)
          .filter((p) => p.eligible)
          .map((p, i) => ({
            memberId: p.memberId,
            memberName: p.memberName,
            savingsKobo: p.contributionsKobo,
            interestKobo: p.interestKobo,
            totalKobo: p.contributionsKobo + p.interestKobo,
            account: `${banks[i % banks.length]} •••• ${(1000 + i * 137).toString().slice(-4)}`,
            status: "Pending" as const,
            reference: `IWH-P-${String(year).slice(2)}1218-${(2000 + i * 53).toString(36).toUpperCase().padStart(4, "0")}`,
          })),
        history: [[new Date().toISOString(), "Batch created", maker]],
      } satisfies PayoutBatch,
      120,
    );
  }
  async createInterestPayouts(interestConfigId: number | string) {
    const year =
      Math.trunc(Number(String(interestConfigId).match(/\d{4}/)?.[0] ?? 0)) ||
      new Date().getFullYear();
    const batch = await this.getInterestPayouts(interestConfigId, { year });
    if (!payoutBatches.some((x) => x.id === batch.id)) {
      payoutBatches.unshift(batch);
    }
    const w = interestOf(year);
    if (!w.batchId) {
      const at = new Date().toISOString();
      w.batchId = batch.id;
      completeInterestStage(w, "disburse", at);
      w.done = Math.max(w.done, 6);
      w.stage = 7;
      w.history.push([
        at,
        `Created payout batch ${batch.id}`,
        w.maker ?? "Administrator",
      ]);
    }
    return batch;
  }
  listPayoutBatches(): Promise<PayoutBatch[]>;
  listPayoutBatches(query: PayoutBatchQuery): Promise<PayoutBatchListPage>;
  async listPayoutBatches(
    query?: PayoutBatchQuery,
  ): Promise<PayoutBatch[] | PayoutBatchListPage> {
    if (!query) return delay(payoutBatches, 120);
    const perPage = 15;
    const page = Math.max(1, query.page ?? 1);
    const countFor = (status: PayoutBatchStatus) =>
      payoutBatches.filter((b) => b.status === status).length;
    const counts: PayoutBatchCounts = {
      all: payoutBatches.length,
      awaiting_approval: countFor("Awaiting approval"),
      returned: countFor("Returned to maker"),
      processing: countFor("Processing"),
      partial: countFor("Partial"),
      completed: countFor("Completed"),
    };
    const filtered = payoutBatches.filter(
      (b) =>
        (!query.status ||
          query.status === "All" ||
          b.status === query.status) &&
        (!query.year || query.year === "All" || b.year === Number(query.year)),
    );
    const total = filtered.length;
    const lastPage = Math.max(1, Math.ceil(total / perPage));
    const currentPage = Math.min(page, lastPage);
    const data = filtered.slice(
      (currentPage - 1) * perPage,
      currentPage * perPage,
    );
    return delay(
      {
        data,
        meta: {
          current_page: currentPage,
          per_page: perPage,
          last_page: lastPage,
          total,
          counts,
          availableYears: [...new Set(payoutBatches.map((b) => b.year))].sort(
            (a, b) => b - a,
          ),
        },
      },
      120,
    );
  }
  async getPayoutBatch(id: string) {
    return delay(batchOf(id), 120);
  }
  async decideBatch(
    id: string,
    decision: "Approved" | "Returned",
    opts: { by: string; role?: AdminRole; reason?: string },
  ) {
    const b = batchOf(id);
    if (opts.by === b.maker)
      throw new Error("You can’t approve or return a batch you prepared.");
    if (opts.role && opts.role !== "SuperAdmin")
      throw new Error("Only a Super Admin can approve a payout batch.");
    if (decision === "Approved") {
      b.status = "Approved";
      b.checker = opts.by;
      b.history.push([new Date().toISOString(), "Approved batch", opts.by]);
    } else {
      if (!opts.reason?.trim()) throw new Error("A reason is required.");
      b.status = "Returned to maker";
      b.returnReason = opts.reason.trim();
      b.checker = opts.by;
      b.history.push([
        new Date().toISOString(),
        `Returned: ${opts.reason.trim()}`,
        opts.by,
      ]);
    }
    return delay(b);
  }
  async resubmitBatch(id: string, by: string) {
    const b = batchOf(id);
    b.status = "Awaiting approval";
    delete b.returnReason;
    b.history.push([new Date().toISOString(), "Fixed and resubmitted", by]);
    return delay(b);
  }
  async startDisbursement(id: string, by: string) {
    void by;
    const b = batchOf(id);
    if (b.status !== "Approved") throw new Error("Approve the batch first.");
    b.status = "Processing";
    b.history.push([
      new Date().toISOString(),
      "Disbursement started",
      "System",
    ]);
    const failReasons = [
      "Beneficiary account closed",
      "Account name does not match member name",
    ];
    b.rows.forEach((r, i) => {
      if (r.status !== "Pending") return;
      if (b.rows.length > 4 && (i === 2 || i === 5)) {
        r.status = "Failed";
        r.reason = failReasons[i === 2 ? 0 : 1];
      } else {
        r.status = "Paid";
        delete r.reason;
      }
    });
    const failed = b.rows.filter((r) => r.status === "Failed").length;
    const paid = b.rows.filter((r) => r.status === "Paid").length;
    if (failed) {
      b.status = "Partial";
      b.history.push([
        new Date().toISOString(),
        `${paid} paid · ${failed} failed`,
        "System",
      ]);
    } else completeBatchIfDone(b);
    return delay(b, 600);
  }
  async retryPayout(id: string, memberId: string, by: string) {
    void by;
    const b = batchOf(id);
    const r = b.rows.find((x) => x.memberId === memberId);
    if (!r) throw notFound("Payout row");
    r.status = "Paid";
    delete r.reason;
    b.history.push([
      new Date().toISOString(),
      `Retried transfer to ${r.memberName}`,
      "System",
    ]);
    completeBatchIfDone(b);
    return delay(b, 600);
  }
  async markPayoutPaid(
    id: string,
    memberId: string,
    opts: { method: string; proof: string; note: string; by: string },
  ) {
    const b = batchOf(id);
    const r = b.rows.find((x) => x.memberId === memberId || x.id === memberId);
    if (!r) throw notFound("Payout row");
    if (!opts.proof || !opts.note.trim())
      throw new Error("Proof and a note are required.");
    r.status = "Paid manually";
    r.proof = opts.proof;
    delete r.reason;
    b.history.push([
      new Date().toISOString(),
      `Marked ${r.memberName} as paid manually (${opts.method})`,
      opts.by,
    ]);
    completeBatchIfDone(b);
    return delay(b);
  }
  async markPayoutFailed(
    id: string,
    payoutId: string,
    opts: { reason: string; by: string },
  ) {
    const b = batchOf(id);
    const r = b.rows.find((x) => x.id === payoutId || x.memberId === payoutId);
    if (!r) throw notFound("Payout row");
    r.status = "Failed";
    r.reason = opts.reason.trim();
    b.status = "Partial";
    b.history.push([
      new Date().toISOString(),
      `Marked ${r.memberName} as failed: ${opts.reason.trim()}`,
      opts.by,
    ]);
    return delay(b);
  }
  async runReport(
    kind: ReportKind,
    year: number,
    month?: number | "all",
    status?: string,
  ): Promise<ReportResult> {
    const money = (kobo: number) => formatNaira(kobo);
    const reportDate = (iso: string) =>
      new Date(iso).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
    const matches = (value: string) =>
      !status ||
      status === "All" ||
      (kind === "payout" ? value.startsWith(status) : value === status);
    const monthLabel =
      month === undefined || month === "all" ? "" : (MONTHS[month] ?? "");
    const period = monthLabel ? `${monthLabel} ${year}` : String(year);

    if (kind === "eligibility") {
      return delay(
        {
          headers: ["Member ID", "Member", "Eligibility", "Reason"],
          rows: memberSummaries
            .filter((m) => matches(m.eligibility))
            .map((m) => [m.id, m.name, m.eligibility, m.forfeitReason ?? "—"]),
        },
        120,
      );
    }
    if (kind === "charges") {
      return delay(
        {
          headers: [
            "Date",
            "Member",
            "Contribution",
            "Platform charge",
            "Total paid",
            "Status",
          ],
          rows: transactions
            .filter(
              (t) =>
                t.kind === "Contribution" &&
                t.platformChargeKobo > 0 &&
                (month === undefined ||
                  month === "all" ||
                  new Date(t.createdAt).getMonth() === month) &&
                matches(t.status),
            )
            .map((t) => [
              reportDate(t.createdAt),
              t.memberName,
              money(t.amountKobo),
              money(t.platformChargeKobo),
              money(t.amountKobo + t.platformChargeKobo),
              t.status,
            ]),
        },
        120,
      );
    }
    if (kind === "payout") {
      return delay(
        {
          headers: [
            "Member ID",
            "Member",
            "Savings",
            "Interest",
            "Payout",
            "Status",
          ],
          rows: memberSummaries
            .filter((m) => matches(m.currentMonthStatus))
            .map((m) => [
              m.id,
              m.name,
              money(m.savedKobo),
              "—",
              money(m.savedKobo),
              m.currentMonthStatus,
            ]),
        },
        120,
      );
    }
    if (kind === "late") {
      return delay(
        {
          headers: ["Member ID", "Member", "For", "Paid on", "Impact"],
          rows: transactions
            .filter((t) => t.late && String(t.year) === String(year))
            .map((t) => [
              t.memberId,
              t.memberName,
              period,
              reportDate(t.createdAt),
              "Interest forfeited",
            ]),
        },
        120,
      );
    }
    if (kind === "savings") {
      return delay(
        {
          headers: [
            "Member ID",
            "Member",
            "Monthly target",
            "Months saved",
            "Saved",
            "September",
          ],
          rows: memberSummaries
            .filter((m) => matches(m.currentMonthStatus))
            .map((m) => [
              m.id,
              m.name,
              money(m.targetKobo),
              `${m.monthsPaid} of 11`,
              money(m.savedKobo),
              m.currentMonthStatus,
            ]),
        },
        120,
      );
    }
    return delay(
      {
        headers: ["Member ID", "Member", "Month", "Status"],
        rows: memberSummaries
          .filter((m) => matches(m.currentMonthStatus))
          .map((m) => [m.id, m.name, period, m.currentMonthStatus]),
      },
      120,
    );
  }
  async runReport(
    kind: ReportKind,
    year: number,
    month?: number | "all",
    status?: string,
  ): Promise<ReportResult> {
    const key = reportKey(kind);
    const data = await this.getReports({
      year,
      month: key === "charges" ? (month ?? "all") : month,
      eligibility: status,
    });
    return data.reports[key];
  }
  async referralDashboard(
    query: ReferralDashboardQuery = {},
  ): Promise<ReferralDashboard> {
    let groups = await this.referralGroups();
    const referralId = query.referral_id?.trim();
    const search = query.search?.trim().toLowerCase();
    if (referralId) {
      groups = groups.filter(
        (g) => g.referrer === referralId || g.referrer.toLowerCase() === referralId.toLowerCase(),
      );
    }
    if (search) {
      groups = groups.filter(
        (g) =>
          g.referrer.toLowerCase().includes(search) ||
          g.referred.some((r) => r.name.toLowerCase().includes(search)),
      );
    }
    const all = groups.flatMap((g) => g.referred);
    return {
      summary: {
        totalReferred: all.filter((r) => r.status !== "Pending").length,
        savingNow: all.filter((r) => r.status === "Saving").length,
        pending: all.filter((r) => r.status === "Pending").length,
        topReferrer: groups[0]?.referrer,
      },
      groups,
    };
  }
  async referralGroups() {
    const map = new Map<
      string,
      {
        name: string;
        date: string;
        status: "Saving" | "Pending" | "Inactive" | "Not started";
      }[]
    >();
    const push = (
      referrer: string,
      e: {
        name: string;
        date: string;
        status: "Saving" | "Pending" | "Inactive" | "Not started";
      },
    ) => {
      if (!referrer || referrer === "—") return;
      map.set(referrer, [...(map.get(referrer) ?? []), e]);
    };
    memberSummaries.forEach((m) =>
      push(m.referredBy ?? "", {
        name: m.name,
        date: m.joinedOn,
        status:
          m.status === "Suspended"
            ? "Inactive"
            : m.monthsPaid > 0
              ? "Saving"
              : "Not started",
      }),
    );
    registrations
      .filter((r) => r.status === "New")
      .forEach((r) =>
        push(r.referredBy ?? "", {
          name: `${r.firstName} ${r.lastName}`,
          date: r.submittedAt,
          status: "Pending",
        }),
      );
    return delay(
      [...map.entries()]
        .map(([referrer, referred]) => ({ referrer, referred }))
        .sort((a, b) => b.referred.length - a.referred.length),
      120,
    );
  }
  async listAuditLog(query: AuditLogQuery = {}): Promise<AuditLogPage> {
    const term = query.search?.trim().toLowerCase();
    let rows = [...auditEntries].sort((a, b) => b.at.localeCompare(a.at));
    if (query.type && query.type !== "all") {
      rows = rows.filter((a) => a.category.toLowerCase() === query.type);
    }
    if (term) {
      rows = rows.filter((a) =>
        `${a.actor} ${a.action} ${a.entity} ${a.change}`
          .toLowerCase()
          .includes(term),
      );
    }
    const now = Date.now();
    const days = query.date === "today" ? 1 : query.date === "last_7_days" ? 7 : query.date === "last_30_days" ? 30 : 0;
    if (days) {
      rows = rows.filter((a) => now - new Date(a.at).getTime() <= days * 86_400_000);
    }
    const perPage = query.per_page ?? 15;
    const page = query.page ?? 1;
    const total = rows.length;
    const lastPage = Math.max(1, Math.ceil(total / perPage));
    const counts: Record<string, number> = { all: auditEntries.length };
    for (const category of ["Financial", "Members", "Access", "Roles"] as const) {
      counts[category.toLowerCase()] = auditEntries.filter(
        (a) => a.category === category,
      ).length;
    }
    return delay(
      {
        rows: rows.slice((page - 1) * perPage, page * perPage),
        meta: {
          current_page: page,
          per_page: perPage,
          last_page: lastPage,
          total,
          counts,
        },
      },
      120,
    );
  }
  async logAudit(e: {
    at: string;
    actor: string;
    role: string;
    action: string;
    entity: string;
    change: string;
    category: AuditEntry["category"];
  }) {
    const entry: AuditEntry = { ...e, id: `A${auditEntries.length + 1}` };
    auditEntries.unshift(entry);
    return delay(entry, 50);
  }
  async listAdmins(): Promise<AdminListItem[]> {
    return delay(adminUsers, 80);
  }
  async listRoles(): Promise<AdminRoleDefinition[]> {
    return delay(adminRoles, 80);
  }
  async inviteAdmin(input: {
    name: string;
    email: string;
    role: AdminListItem["role"];
  }) {
    if (!/^\S+@\S+\.\S+$/.test(input.email))
      throw new Error("Enter a valid work email.");
    if (
      adminUsers.some(
        (a) => a.email.toLowerCase() === input.email.toLowerCase(),
      )
    )
      throw new Error("An admin with this email already exists.");
    const created: AdminListItem = {
      ...input,
      id: `A-${adminUsers.length + 1}`,
      status: "Invited",
      lastActive: "—",
    };
    adminUsers.push(created);
    admins.push({
      id: created.id,
      name: created.name,
      email: created.email,
      role: created.role,
      status: created.status,
    });
    return delay(created);
  }
  async setAdminStatus(id: string, status: AdminListItem["status"]) {
    const a = adminUsers.find((x) => x.id === id);
    if (!a) throw notFound("Admin user");
    a.status = status;
    const auth = admins.find((x) => x.id === id);
    if (auth) auth.status = status;
    return delay(a);
  }
  async getNotifications() {
    return delay(notifications, 80);
  }
  async saveNotifications(s: NotificationSettings) {
    Object.assign(notifications, structuredClone(s));
    return delay(notifications, 80);
  }
  async saveReminderDays(days: number) {
    notifications.reminderDays = days;
    await delay(null, 80);
  }
  async currentAdmin(role: AdminUser["role"]) {
    return delay(admins.find((a) => a.role === role)!);
  }
}

/** Demo only: no payment gateway yet, so a top-up settles itself shortly after it is requested. */
const TOPUP_SETTLE_MS = 2500;

export class MockWalletRepository implements WalletRepository {
  constructor(private readonly clock: Clock) {}
  private entriesOf(memberId: string) {
    return walletEntries.filter((e) => e.memberId === memberId);
  }
  async getSnapshot(memberId: string) {
    const entries = this.entriesOf(memberId).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    const withdrawals = walletWithdrawals
      .filter((w) => w.memberId === memberId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return delay({
      memberId,
      ...walletBalances(this.entriesOf(memberId)),
      entries,
      withdrawals,
    });
  }
  async requestTopUp(memberId: string, amountKobo: Kobo): Promise<WalletEntry> {
    if (!Number.isInteger(amountKobo) || amountKobo <= 0)
      throw new Error("Enter an amount greater than ₦0.");
    const entry: WalletEntry = {
      id: ref("WE"),
      reference: ref("IWH-W"),
      memberId,
      kind: "TopUp",
      direction: "Credit",
      amountKobo,
      status: "Pending",
      createdAt: this.clock.now().toISOString(),
    };
    walletEntries.unshift(entry);
    setTimeout(() => {
      entry.status = "Successful";
    }, TOPUP_SETTLE_MS);
    return delay(entry);
  }
  async requestWithdrawal(
    memberId: string,
    amountKobo: Kobo,
  ): Promise<WalletWithdrawal> {
    const m = members.find((x) => x.id === memberId);
    if (!m?.payoutAccount)
      throw new Error(
        "Set up your payout account in Profile before withdrawing.",
      );
    if (!Number.isInteger(amountKobo) || amountKobo <= 0)
      throw new Error("Enter an amount greater than ₦0.");
    const availableKobo = walletBalances(
      this.entriesOf(memberId),
    ).availableKobo;
    if (amountKobo > availableKobo)
      throw new Error("That is more than your available balance.");
    const a = m.payoutAccount,
      now = this.clock.now().toISOString();
    const withdrawal: WalletWithdrawal = {
      id: ref("WR"),
      reference: ref("IWH-WD"),
      memberId,
      amountKobo,
      status: "Processing",
      bankName: a.bankName,
      accountNumber: a.accountNumber,
      accountName: a.accountName,
      createdAt: now,
    };
    walletWithdrawals.unshift(withdrawal);
    walletEntries.unshift({
      id: ref("WE"),
      reference: withdrawal.reference,
      memberId,
      kind: "Withdrawal",
      direction: "Debit",
      amountKobo,
      status: "Processing",
      note: `To ${a.bankName} •••• ${a.accountNumber.slice(-4)}`,
      createdAt: now,
    });
    return delay(withdrawal);
  }
}
