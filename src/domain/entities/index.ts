/**
 * Domain entities. Plain types with no framework or transport concerns.
 * Money is always stored in kobo (integer). Use formatNaira() at the edge for display.
 */
export type Kobo = number;
export type MemberId = string;
export type MonthIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;

export type MemberStatus = "Active" | "Suspended";
/** Full account lifecycle status returned by the admin API for a member record. */
export type MemberAccountStatus =
  | "pending_email_verification"
  | "pending_profile_completion"
  | "pending_approval"
  | "active"
  | "rejected"
  | "suspended";
export type Eligibility = "Eligible" | "Forfeited";
export type MonthStatus =
  | "Paid"
  | "Open"
  | "Locked"
  | "Due"
  | "Late"
  | "Missed"
  | "NotDue"
  | "BeforeJoining";
export type TransactionStatus =
  | "Successful"
  | "Pending"
  | "Failed"
  | "Processing";
export type TransactionKind = "Contribution" | "Payout";
/**
 * How a member pays a contribution: a manual bank transfer to the platform account, from their wallet
 * balance, or online through Paystack. Only online payments carry the platform charge.
 */
export type ContributionPaymentMethod = "Bank Account" | "Wallet" | "Online";
/** Where a year-end payout is sent: the member's verified bank account or their platform wallet. */
export type PayoutDestination = "Bank account" | "Wallet";
export type RegistrationStatus =
  | "New"
  | "Approved"
  | "Rejected"
  | "ChangesRequested";
export type AdminRole = "Administrator" | "SuperAdmin";
/** A role returned by `GET /admin/roles`. */
export interface AdminRoleDefinition {
  id: string;
  name: string;
  immutable: boolean;
  permissions: string[];
}
export type OnboardingState =
  | "PayoutAccount"
  | "Target"
  | "NewYearTarget"
  | "Complete";
/** WhatsApp community access: unlocked by the first confirmed payment of at least the minimum. */
export type CommunityAccess = "Locked" | "Eligible" | "Granted" | "Restricted";

export interface NextOfKin {
  name: string;
  relationship: string;
  phone: string;
}
export interface PayoutAccount {
  bankCode: string;
  bankName: string;
  accountNumber: string;
  lastFour?: string;
  accountName: string;
  verifiedAt?: string;
}
/** A bank offered for payout accounts. The code is the NUBAN `bank_code` sent when saving. */
export interface Bank {
  name: string;
  code: string;
}

/** Gender values accepted by the members API. */
export type MemberGender = "Female" | "Male" | "Other";

export interface Member {
  id: MemberId;
  firstName: string;
  lastName: string;
  gender: MemberGender;
  dateOfBirth: string; // ISO date
  email: string;
  phone: string;
  stateOfResidence: string;
  address: string;
  nextOfKin: NextOfKin;
  status: MemberStatus;
  joinedOn: string;
  referredBy?: string;
  payoutAccount?: PayoutAccount;
  community: CommunityAccess;
  onboarding: OnboardingState;
  isProfileComplete: boolean;
}

/**
 * One member's savings year. Months January–November (0–10) are savings "buckets"; December is payout month.
 * Totals and statuses are DERIVED from successful transactions + locks (see rules/savings.ts), never stored.
 */
export interface MonthLock {
  by: "member" | "auto";
  on: string;
}
export interface SavingsYear {
  memberId: MemberId;
  year: number;
  startMonth: MonthIndex; // 0 normally; a later month is never used now (mid-year joiners use catch-up)
  joinMonth: MonthIndex | null; // set for mid-year joiners: months before it are catch-up months
  target: Kobo; // standing monthly savings target (0 = not set). Optional, never enforced
  targets: Partial<Record<number, Kobo>>; // per-month overrides
  locks: Partial<Record<number, MonthLock>>;
  interestException?: boolean; // approved by a Super Admin
}

/** One savings month returned by GET /savings/months. */
export interface SavingsMonth {
  id: string | null;
  year: number;
  month: number; // 1-12 (savings months are 1-11)
  period: string; // e.g. "2026-01"
  monthName: string;
  status: string; // e.g. "defaulted", "upcoming", "saved", "open"
  statusLabel: string;
  targetAmount: Kobo | null;
  savedAmount: Kobo;
  remainingAmount: Kobo;
  progressPercentage: number | null;
  targetMet: boolean;
  contributionsCount: number;
  closeNote: string;
  deadline: string; // ISO date-time
  isCatchUp?: boolean;
}

/** One savings period returned by the member dashboard endpoint. */
export interface SavingsPeriod {
  id?: string | null;
  year: number;
  month: number; // 1-12
  period: string; // e.g. "2027-01"
  monthName: string; // e.g. "January"
  deadline: string; // ISO date-time
  isCatchUp?: boolean;
  targetAmount?: Kobo | null;
  savedAmount?: Kobo;
  remainingAmount?: Kobo;
  progressPercentage?: number | null;
  targetMet?: boolean;
  status?: string;
  statusLabel?: string;
  closeNote?: string;
  contributionsCount?: number;
}

export interface PayoutJourneyStep {
  step: number;
  title: string;
  description: string;
  completed: boolean;
  active: boolean;
}

/** The signed-in member's dashboard from GET /savings. */
/** Filters accepted by `GET /admin/savings-dashboard`. */
export type AdminSavingsStatus = "up_to_date" | "due" | "late" | "missed";
export interface AdminSavingsQuery {
  year: number;
  /** `All` omits the param; the API uses snake_case status values. */
  status?: AdminSavingsStatus | "All";
  search?: string;
}
/** All money fields below are kobo (the API sends naira; adapters convert). */
export interface AdminSavingsSummary {
  total_saved: Kobo;
  member_count: number;
  up_to_date: number;
  locked_early: number;
  behind: number;
}
export interface AdminSavingsMonth {
  /** 1-based month number, as returned by the API. */
  month: number;
  up_to_date: number;
  paid: number;
  late: number;
  missed: number;
}
export interface AdminSavingsMember {
  /** Internal id used for the member-detail route. */
  id: string;
  /** Human-friendly code shown under the member name. */
  member_id: string;
  name: string;
  monthly_target: Kobo | null;
  months_saved: number;
  total_months: number;
  total_saved: Kobo;
  focus_month_status: AdminSavingsStatus;
  interest_eligible: boolean | null;
}
/** ADM-13: the admin savings dashboard from `GET /admin/savings-dashboard`. */
export interface AdminSavingsDashboard {
  year: number;
  /** 1-based month the status column/chart highlight applies to. */
  focus_month: number;
  summary: AdminSavingsSummary;
  monthly_chart: AdminSavingsMonth[];
  members: AdminSavingsMember[];
}

export interface InterestEligibility {
  year: number;
  eligible: boolean | null;
  status: string;
  label: string;
  reason: string | null;
  isFinal: boolean;
}

export interface SavingsDashboard {
  isCatchUp?: boolean;
  activeMonth: SavingsPeriod | null;
  nextPeriod: SavingsPeriod | null;
  summary: {
    year: number;
    savedThisYear: Kobo;
    totalSaved: Kobo;
    totalMonths: number;
    monthsTargetMet: number;
    defaultedMonths: number;
    streak: number;
  };
  interestEligibility?: InterestEligibility | null;
  payoutJourney: {
    year: number;
    payoutDate: string;
    steps: PayoutJourneyStep[];
  };
  settings: {
    minimumPerPayment: Kobo;
    platformChargePerPayment: Kobo;
  };
}

export interface Allocation {
  month: MonthIndex;
  amountKobo: Kobo;
}
export interface Transaction {
  id: string;
  reference: string; // our reference, e.g. IWH-C-...
  gatewayReference?: string; // Paystack reference
  memberId: MemberId;
  memberName: string;
  kind: TransactionKind;
  /** The API's own name for the entry, e.g. "Withdrawal" or "Savings contribution". */
  typeLabel?: string;
  year: number;
  allocations: Allocation[]; // which month(s) the amount was applied to (oldest open month first)
  amountKobo: Kobo; // amount saved (or paid out)
  platformChargeKobo: Kobo; // flat ₦100, online payments only; member pays amount + charge
  paymentMethod?: ContributionPaymentMethod; // how a contribution was paid (absent on older records)
  payoutDestination?: PayoutDestination; // where a payout was sent (payout records only)
  status: TransactionStatus;
  late: boolean;
  failureReason?: string;
  createdAt: string;
  savingsMonth?: {
    id: string;
    period: string;
    monthName: string;
    status: string;
  };
}

export interface Registration {
  id: string;
  firstName: string;
  lastName: string;
  gender: MemberGender;
  dateOfBirth: string;
  email: string;
  phone: string;
  stateOfResidence: string;
  address: string;
  heardAboutUs: string;
  referredBy?: string;
  nextOfKin: NextOfKin;
  submittedAt: string;
  status: RegistrationStatus;
  reason?: string;
  memberId?: MemberId;
}

export interface MemberNotification {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
  readAt?: string | null;
  event?: string;
  category?: string;
  data?: Record<string, unknown> | null;
  link: string;
  tone: 'brand' | 'gold' | 'fail' | 'neutral';
}

export interface Testimonial {
  id: string;
  name: string;
  descriptor: string;
  quote: string;
  status: "Published" | "Draft";
  order: number;
  agreedToAppear?: boolean;
  publishedAt?: string | null;
  createdAt?: string;
  createdByName?: string;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  status: "Active" | "Invited" | "Deactivated";
}

/**
 * A row in the admin members list.
 *
 * The live `/admin/members` endpoint returns the member record before the
 * savings totals are exposed, so those figures are optional here. The mock
 * repository still returns a full `MemberSummary`.
 */
export interface MemberListRow {
  id: MemberId;
  /** Short member code (e.g. `7NL7DY`) when `id` is the backend UUID. */
  memberCode?: string;
  name: string;
  email?: string;
  phone?: string;
  status: MemberStatus;
  accountStatus?: MemberAccountStatus;
  targetKobo?: Kobo;
  savedKobo?: Kobo;
  monthsPaid?: number;
  currentMonthStatus?: MonthStatus;
  eligibility?: Eligibility;
  forfeitReason?: string;
  referredBy?: string;
  joinedOn: string;
}

export interface MemberSummary extends MemberListRow {
  targetKobo: Kobo;
  savedKobo: Kobo;
  monthsPaid: number;
  currentMonthStatus: MonthStatus;
  eligibility: Eligibility;
}

export type Session =
  | { kind: "member"; member: Member }
  | { kind: "admin"; admin: AdminUser }
  | { kind: "pending"; registration: Registration };

/* ---------------- Member wallet ---------------- */

export type WalletEntryKind =
  | "TopUp"
  | "Withdrawal"
  | "Contribution"
  | "Payout"
  | "Adjustment";
export type WalletEntryStatus =
  | "Pending"
  | "Processing"
  | "Successful"
  | "Failed";

/** One money movement in or out of the member's wallet. Statuses mirror Transaction; Pending/Failed never count. */
export interface WalletEntry {
  id: string;
  reference: string; // our reference, e.g. IWH-W-...
  memberId: MemberId;
  kind: WalletEntryKind;
  direction: "Credit" | "Debit";
  amountKobo: Kobo;
  status: WalletEntryStatus;
  note?: string; // human detail, e.g. "To GTBank •••• 6789"
  failureReason?: string;
  createdAt: string; // ISO
}

/** A member's request to move wallet money to their verified payout account; an admin disburses it later. */
export interface WalletWithdrawal {
  id: string;
  reference: string;
  memberId: MemberId;
  amountKobo: Kobo;
  status: "Processing" | "Paid" | "Failed";
  bankName: string;
  accountNumber: string;
  accountName: string;
  createdAt: string;
  failureReason?: string;
}

/** Balances are DERIVED from entries (see rules/wallet.ts), never stored. */
export interface WalletSnapshot {
  memberId: MemberId;
  availableKobo: Kobo; // spendable: settled credits − settled debits − in-flight withdrawals
  pendingDepositKobo: Kobo; // top-ups awaiting confirmation
  pendingWithdrawalKobo: Kobo; // requested, awaiting disbursement to the bank
  entries: WalletEntry[]; // newest first
  withdrawals: WalletWithdrawal[]; // newest first
}

/* ---------------- Admin portal (ADM-13 and later) ---------------- */

export type AuditCategory = "Financial" | "Members" | "Access" | "Roles";
export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  role: string;
  action: string;
  entity: string;
  change: string;
  category: AuditCategory;
}
/** Server-side filters accepted by `GET /admin/audit-logs`. */
export interface AuditLogQuery {
  type?: "all" | "financial" | "members" | "access" | "roles";
  date?: "all" | "today" | "last_7_days" | "last_30_days";
  from?: string;
  to?: string;
  search?: string;
  per_page?: number;
  page?: number;
}
export interface AuditLogMeta {
  current_page: number;
  per_page: number;
  last_page: number;
  total: number;
  counts?: Record<string, number>;
}
export interface AuditLogPage {
  rows: AuditEntry[];
  meta: AuditLogMeta;
}

/** A message sent from the public contact form. */
export interface ContactInput {
  name: string;
  phone: string;
  email: string;
  topic: string;
  message: string;
}
export interface ContactSubmission extends ContactInput {
  id: string;
  sentAt: string;
}
export interface ContactSubmissionPage {
  rows: ContactSubmission[];
  meta: AuditLogMeta;
}

export type InterestStatus =
  | "Not started"
  | "Draft"
  | "Submitted"
  | "Pending approval"
  | "Returned"
  | "Approved"
  | "Paid out";
/** Whether interest applies to every eligible member or only to members picked manually (Rule configuration). */
export type InterestScope = "All members" | "Selected members";
/** One fixed rate for everyone, or different rates for bands of total contributions. */
export type InterestRateMode = "Fixed rate" | "Contribution ranges";
/** A contribution band and the rate applied to members whose total savings fall inside it. `maxKobo: null` = no upper limit. */
export interface InterestBand {
  minKobo: Kobo;
  maxKobo: Kobo | null;
  rate: number;
}
export interface InterestYearSummary {
  id?: string;
  year: number;
  status: InterestStatus;
  rate: number | null;
  rateMode?: InterestRateMode;
  eligible: number;
  forfeited: number;
  contributionsKobo: Kobo;
  interestKobo: Kobo;
  maker?: string;
  checker?: string;
  approvedAt?: string;
  batchId?: string;
}
export interface InterestCalcRow {
  memberId: string;
  memberName: string;
  contributionsKobo: Kobo;
  sharePct: number;
  interestKobo: Kobo;
  eligible: boolean;
  reason?: string;
  /** The rate applied to this member (fixed or the matching contribution band). */
  rate?: number | null;
}
/** Totals returned alongside the member-level calculation entries. */
export interface InterestCalculationSummary {
  eligible: number;
  forfeited: number;
  eligibleContributionsKobo: Kobo;
  interestKobo: Kobo;
}
/** Payload of GET /admin/interest/:interestConfigId/entries. */
export interface InterestCalculationEntries {
  summary: InterestCalculationSummary;
  entries: InterestCalcRow[];
}
/** Progress state of one backend milestone (`stages[].status` in the API). */
export type InterestStageStatus = "completed" | "current" | "pending";
/** One milestone in the server-provided interest workflow. */
export interface InterestStage {
  key: string;
  label: string;
  status: InterestStageStatus;
  completedAt: string | null;
}
/** One of the eight wizard steps returned by the config detail endpoint. */
export interface InterestWizardStage extends InterestStage {
  step: number;
}
/** Notification channels accepted by `POST /admin/interest/{id}/notify`. */
export type InterestNotifyChannel = "in_app" | "email" | "whatsapp";
/** A user attached to an interest workflow milestone (created by / submitted by / reviewed by). */
export interface InterestActor {
  id: string;
  name: string;
}
/** 8-stage maker-checker workflow (ADM-16, ADM-17). `closed` years are read-only. */
export interface InterestWorkflow extends InterestYearSummary {
  closed: boolean;
  stage: number;
  done: number;
  start: string;
  end: string;
  close: string;
  rounding: string;
  rateMode: InterestRateMode;
  bands: InterestBand[];
  scope: InterestScope;
  selectedMemberIds: string[];
  /** Members removed from the payout preview; they are excluded from the batch and interest totals. */
  excludedMemberIds: string[];
  calc: boolean;
  note: string;
  rejectReason?: string;
  notified: boolean;
  history: [string, string, string][]; // [at, event, actor]
  /** Server-provided progress: display label, current milestone key and completed milestone keys. */
  statusLabel: string;
  currentStage: string | null;
  completedStages: string[];
  /** Ordered milestones with their own status and completion timestamp. */
  stages: InterestStage[];
  /** Authoritative 8-step wizard display states from `wizard_stages`. */
  wizardStages?: InterestWizardStage[];
  calculationRunAt: string | null;
  createdBy: InterestActor | null;
  submittedBy: InterestActor | null;
  reviewedBy: InterestActor | null;
  submittedAt: string | null;
  reviewedAt: string | null;
}

export type PayoutBatchStatus =
  | "Awaiting approval"
  | "Returned to maker"
  | "Approved"
  | "Processing"
  | "Partial"
  | "Completed";
export type PayoutRowStatus =
  | "Paid"
  | "Paid manually"
  | "Failed"
  | "Retrying"
  | "Pending";
export interface PayoutRow {
  /** Payout entry UUID (`id` in `GET /admin/interest/:interestConfig/payouts`), used for mark-paid/mark-failed/retry. */
  id?: string;
  memberId: string;
  memberName: string;
  savingsKobo: Kobo;
  interestKobo: Kobo;
  totalKobo: Kobo;
  account: string;
  status: PayoutRowStatus;
  reason?: string;
  reference: string;
  proof?: string;
}
export interface PayoutBatch {
  id: string;
  /** Human-readable batch code (`batch_code` in the API), e.g. PB-2026-12. */
  batchCode?: string;
  /** Interest configuration this batch was generated from; use it for detail links. */
  interestConfigId?: string;
  year: number;
  month: string;
  status: PayoutBatchStatus;
  count: number;
  savingsKobo: Kobo;
  interestKobo: Kobo;
  maker: string;
  checker?: string;
  createdAt: string;
  returnReason?: string;
  rows: PayoutRow[];
  history: [string, string, string][];
}

/** Report sections rendered by `#/admin/reports`. */
export type AdminReportKey =
  | "compliance"
  | "eligibility"
  | "charges"
  | "payout"
  | "late"
  | "savings";
/** `collections` is kept as a legacy alias for the charges report. */
export type ReportKind = AdminReportKey | "collections";
export interface ReportResult {
  headers: string[];
  rows: string[][];
}
/** `GET /admin/reports` accepts only these filters — there is no `kind` param. */
export interface AdminReportsQuery {
  year: number;
  /** Sent for month-based reports (compliance and charges). */
  month?: number | "all";
  /** Sent when a status filter is active; the API names this `eligibility`. */
  eligibility?: string;
}
export interface AdminReports {
  year: number;
  month?: number | "all";
  eligibility?: string;
  reports: Record<AdminReportKey, ReportResult>;
}

export type ReferralStatus = "Saving" | "Pending" | "Inactive" | "Not started";
export interface ReferralGroup {
  /** Referrer id returned by the API, used for `?referral_id=…` lookups. */
  id?: string;
  referrer: string;
  referred: { name: string; date: string; status: ReferralStatus }[];
  /** Aggregates supplied by `/admin/referrals-dashboard`, when available. */
  total?: number;
  saving?: number;
  pending?: number;
  latest?: string;
}
export interface ReferralDashboardSummary {
  totalReferred: number;
  savingNow: number;
  pending: number;
  topReferrer?: string;
}
export interface ReferralDashboard {
  summary: ReferralDashboardSummary;
  groups: ReferralGroup[];
}
/** Optional filters accepted by `GET /admin/referrals-dashboard`. */
export interface ReferralDashboardQuery {
  referral_id?: string;
  search?: string;
}

export interface AdminListItem {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  status: "Active" | "Invited" | "Deactivated";
  lastActive: string;
}

export interface NotificationSettings {
  channels: ("In-app" | "Email" | "SMS" | "WhatsApp")[];
  events: { key: string; label: string }[];
  matrix: Record<string, Record<string, boolean>>;
  reminderDays: number;
  availableReminderDays: number[];
}

/** A submitted savings-rule change awaiting (or past) Super Admin review. */
export interface RuleChangeRequest {
  id: string;
  rule: string;
  ruleLabel: string;
  currentValue: string;
  proposedValue: string;
  reason: string;
  status: string;
  requestedBy: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  decisionReason: string | null;
  createdAt: string;
}
