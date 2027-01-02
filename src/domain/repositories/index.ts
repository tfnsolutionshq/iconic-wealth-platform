/**
 * Ports (interfaces) the domain depends on. The data layer implements each twice:
 *  - mock: in-memory, seeded from the approved build (demo, local dev, tests)
 *  - http: calls the backend API — see data/repositories/http
 * The presentation layer never imports data-layer classes directly; it receives these via ServicesContext.
 */
import type {
  AdminRole,
  AdminRoleDefinition,
  AdminUser,
  Allocation,
  AuditCategory,
  AuditEntry,
  AuditLogPage,
  ContactInput,
  ContactSubmission,
  ContactSubmissionPage,
  AuditLogQuery,
  Bank,
  ContributionPaymentMethod,
  InterestBand,
  InterestCalcRow,
  InterestCalculationEntries,
  InterestNotifyChannel,
  InterestRateMode,
  InterestScope,
  InterestWorkflow,
  InterestYearSummary,
  Kobo,
  Member,
  MemberAccountStatus,
  MemberNotification,
  MemberGender,
  MemberListRow,
  MemberSummary,
  MonthIndex,
  PayoutAccount,
  PayoutBatch,
  PayoutBatchStatus,
  PayoutDestination,
  AdminListItem,
  NotificationSettings,
  ReferralDashboard,
  RuleChangeRequest,
  ReferralDashboardQuery,
  ReferralGroup,
  Registration,
  AdminReports,
  AdminReportsQuery,
  ReportKind,
  ReportResult,
  AdminSavingsDashboard,
  AdminSavingsQuery,
  SavingsDashboard,
  SavingsMonth,
  SavingsYear,
  Session,
  Testimonial,
  Transaction,
  WalletEntry,
  WalletSnapshot,
  WalletWithdrawal,
} from "../entities";
import type { RegistrationDetails } from "../rules/registration";
import type { PlatformSettings } from "../rules/savings";

export interface ResetPasswordInput {
  token: string;
  email: string;
  password: string;
  passwordConfirmation: string;
}

export interface AuthRepository {
  login(identifier: string, password: string): Promise<LoginResult>;
  logout(): Promise<void>;
  /** Sends a password reset email via POST /auth/forgot-password. */
  requestPasswordReset(email: string): Promise<string | void>;
  /** Completes password reset via POST /auth/reset-password. */
  resetPassword?(input: ResetPasswordInput): Promise<string | void>;
  /** Changes the signed-in user's password via PUT /auth/profile/password. */
  changePassword?(input: {
    currentPassword: string;
    password: string;
    passwordConfirmation: string;
  }): Promise<string | void>;
  /** Updates editable profile fields (state, address, next of kin) via PATCH /auth/profile. */
  updateProfile?(input: {
    stateOfResidence: string;
    residentialAddress: string;
    nextOfKinName: string;
    relationship?: string;
    nextOfKinPhone: string;
  }): Promise<string | void>;
}

export interface NewRegistration extends RegistrationDetails {
  nextOfKin: { name: string; relationship: string; phone: string };
  password: string;
}

/** The signed-in user returned by POST /auth/login. */
export interface LoginResult {
  /** The mapped domain session used by the app. */
  session: Session;
  token: string;
  /**
   * The raw user object exactly as returned by the auth API (snake_case for the
   * live API). Persist this as-is; use `session` for app state.
   */
  user: unknown;
}

/** The member created by the API when registration starts. */
export interface RegisteredUser {
  id: string;
  memberId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  status: string;
}

export interface RegistrationStarted {
  /** True only when the API confirms a verification code was sent. */
  emailSent: boolean;
  message: string;
  user?: RegisteredUser;
  verification?: {
    expiresAt: string;
    resendAvailableInSeconds: number;
  };
}

export interface RegistrationRepository {
  /** Creates the member and sends the email verification code. */
  start(details: RegistrationDetails): Promise<RegistrationStarted>;
  /** Sends a fresh verification code to an existing pending registration. */
  resendEmailCode(email: string): Promise<RegistrationStarted>;
  verifyEmailCode(email: string, code: string): Promise<boolean>;
  /**
   * Picks up a verified registration this browser left unfinished, while its
   * verification is still valid. Returns the verified email, or null.
   */
  resumeProgress(): string | null;
  /**
   * Asks the API whether the resumed registration can still be finished. False when it
   * was completed, restarted or deleted somewhere else; the saved progress is then dropped.
   */
  confirmProgress(): Promise<boolean>;
  /** Forgets the unfinished registration, e.g. to register someone else. */
  discardProgress(): void;
  /** Completes the profile (next of kin + password) after email verification. */
  submit(registration: NewRegistration): Promise<Registration>;
}

export type ChangeField = "Phone number" | "Email" | "Payout account";

/**
 * Payout-account setup. Kept separate from MemberRepository so the live payout API can be used
 * even while the rest of the member data remains on mock repositories.
 */
export interface PayoutAccountRepository {
  /** Fetches the signed-in member's payout account on file (GET /payout-account). */
  getPayoutAccount?(id: string): Promise<PayoutAccount | null>;
  /** Banks the member can choose for their payout account (GET /payout-account/banks). */
  listBanks(): Promise<Bank[]>;
  /** Saves the signed-in member's payout account (POST /payout-account). */
  savePayoutAccount(
    id: string,
    account: Omit<PayoutAccount, "accountName" | "verifiedAt">,
  ): Promise<PayoutAccount>;
  /** Submits a request to change the member's payout account (POST /payout-account/change-requests). */
  requestChange?(input: {
    accountNumber: string;
    bankCode: string;
    reason: string;
  }): Promise<void>;
  resolveAccountName(bankCode: string, accountNumber: string): Promise<string>;
}

/**
 * Monthly savings target for onboarding. Separate from MemberRepository so the live target
 * endpoint can be used while the rest of the member data remains on mock repositories.
 */
export interface SavingsTargetRepository {
  /** Sets the member's standing monthly target (POST /savings/target). */
  setTarget(memberId: string, year: number, amountKobo: Kobo): Promise<void>;
}

/**
 * The signed-in member's dashboard summary. Kept separate from MemberRepository so the live
 * GET /savings endpoint can be used while the rest of the member data remains on mock repositories.
 */
export interface SavingsDashboardRepository {
  /** GET /savings — the dashboard for the signed-in member. */
  get(memberId?: string): Promise<SavingsDashboard>;
  /** GET /savings/months?year= — default status of all savings months for a year. */
  getMonths(year: number): Promise<SavingsMonth[]>;
}

export interface ActivityQuery {
  filter?: "contributions" | "payouts" | "pending" | "failed";
  search?: string;
  per_page?: number;
  page?: number;
}

export interface ActivityPageResult {
  data: Transaction[];
  meta: PageMeta;
}

export interface NotificationQuery {
  page?: number;
  per_page?: number;
}

export interface NotificationPageMeta extends PageMeta {
  unread_count: number;
}

export interface NotificationListPage {
  data: MemberNotification[];
  meta: NotificationPageMeta;
}

export interface MemberRepository {
  getMember(id: string): Promise<Member>;
  getSavingsYear(id: string, year: number): Promise<SavingsYear>;
  /** Monthly Savings Target for a month; `applyToFollowing` also makes it the standing target. 0 = clear. */
  setTarget(
    id: string,
    year: number,
    month: MonthIndex | null,
    amount: Kobo,
    applyToFollowing: boolean,
  ): Promise<SavingsYear>;
  /** Member locks the open month early (server checks it has at least the minimum). */
  lockMonth(
    id: string,
    year: number,
    month: MonthIndex,
    monthId?: string | null,
  ): Promise<SavingsYear>;
  markCommunityJoined(id: string): Promise<void>;
  /** Phone, email and payout account are admin-controlled; members request changes. */
  requestChange(
    id: string,
    field: ChangeField,
    newValue: string,
    reason: string,
  ): Promise<void>;
  completeOnboarding(id: string): Promise<void>;
  listTransactions(id: string): Promise<Transaction[]>;
  listActivity(params?: ActivityQuery): Promise<ActivityPageResult>;
  listNotifications(id: string): Promise<MemberNotification[]>;
  listNotificationsPage(query?: NotificationQuery): Promise<NotificationListPage>;
  markNotificationRead(notificationId: string): Promise<MemberNotification>;
  markAllNotificationsRead(): Promise<{ markedCount: number }>;
  /** MEM-18/19: full year-end payout to the verified bank account or the platform wallet (once per member/year). */
  requestPayout(
    id: string,
    year: number,
    destination: PayoutDestination,
  ): Promise<Transaction>;
  /** Demo helper: mark a bank payout as received so the status page can show the completed state. */
  markPayoutReceived(id: string, transactionId: string): Promise<Transaction>;
}

/** Rule codes accepted by POST /admin/savings-settings/change-requests. */
export type NumericSavingsRule =
  | "minimum_per_payment"
  | "platform_charge_per_payment";
export type DateSavingsRule = "mid_year_joining_cutoff" | "payout_date";
export type SavingsRuleCode = NumericSavingsRule | DateSavingsRule;

export interface SavingsRuleChangeInput {
  rule: SavingsRuleCode;
  /** Sent as `proposed_value`; numeric rules also send their value as a string. */
  proposedValue: string;
  reason: string;
}

/** Values accepted by POST /admin/savings-cycles, kept in kobo at the domain boundary. */
export interface SavingsCycleUpdate {
  year: number;
  minimumPerPayment: Kobo;
  platformChargePerPayment: Kobo;
  cutoffMonth: MonthIndex;
  payoutDate: string;
  /** Day of the following month (1–28) when each savings month locks. */
  savingsLockDay?: number;
  /** Missed months that make a member ineligible for interest (`interest_default_limit`). */
  interestDefaultLimit?: number;
  /** Last month (1–12, e.g. 10 = October) included in interest calculation (`interest_last_month`). */
  interestLastMonth?: number;
  /** Days per month used in the interest formula (`interest_days_per_month`). */
  interestDaysPerMonth?: number;
  /** Days per year used in the interest formula (`interest_days_per_year`). */
  interestDaysPerYear?: number;
}

export interface SettingsRepository {
  get(): Promise<PlatformSettings>;
  /** ADM-25: Super Admin updates a savings cycle (POST /admin/savings-cycles). */
  save(update: SavingsCycleUpdate): Promise<PlatformSettings>;
  /** Submits a rule change for review (POST /admin/savings-settings/change-requests). */
  requestRuleChange(input: SavingsRuleChangeInput): Promise<string>;
  /** GET /admin/savings-settings/change-requests. */
  listRuleChangeRequests(): Promise<RuleChangeRequest[]>;
  /** POST /admin/savings-settings/change-requests/{id}/approve. */
  approveRuleChangeRequest(id: string): Promise<void>;
  /** POST /admin/savings-settings/change-requests/{id}/reject with `{ reason }`. */
  rejectRuleChangeRequest(id: string, reason: string): Promise<void>;
}

export interface ContributionIntent {
  reference: string;
  amountKobo: Kobo;
  platformChargeKobo: Kobo;
  allocations: Allocation[];
  email: string;
  authorizationUrl?: string;
  accessCode?: string;
}
export interface VerifiedContributionAllocation {
  monthName: string;
  period?: string;
  year: number;
  month: MonthIndex;
  amountKobo: Kobo;
  status?: string;
}

export interface VerifiedContribution {
  transaction: Transaction;
  communityUnlocked: boolean;
  totalPaidKobo?: Kobo;
  totalNetKobo?: Kobo;
  totalChargeKobo?: Kobo;
  allocations?: VerifiedContributionAllocation[];
  savingsMonth?: {
    monthName: string;
    year: number;
    savedAmount: Kobo;
    targetAmount: Kobo;
  };
  targetMet?: boolean;
}
export type BankTransferApiStatus =
  | "pending"
  | "awaiting_approval"
  | "paid"
  | "rejected"
  | "cancelled";

export interface CompanyBankAccount {
  bankName: string;
  accountNumber: string;
  accountName: string;
}

export interface BankTransferRecord {
  id: string;
  narrationCode: string;
  reference?: string;
  memberId: string;
  memberName: string;
  amountKobo: Kobo;
  targetLabel: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  status: BankTransferApiStatus;
  statusLabel?: string;
  submittedAt: string;
  paidAt?: string | null;
  expiresAt?: string | null;
  confirmedAt?: string | null;
  confirmedBy?: string | null;
  rejectionReason?: string | null;
}

export interface BankTransferQuery {
  status?: BankTransferApiStatus | "all";
  from?: string;
  to?: string;
  search?: string;
  per_page?: number;
  page?: number;
}

export interface BankTransferCounts {
  all: number;
  pending: number;
  awaiting_approval: number;
  paid: number;
  rejected: number;
  cancelled: number;
}

export interface BankTransferListPage {
  data: BankTransferRecord[];
  meta: PageMeta & { counts?: Partial<BankTransferCounts> };
}

export interface ContributionRepository {
  /** Server re-plans the allocation (oldest open month) and creates our unique reference BEFORE the gateway opens. */
  initiate(
    memberId: string,
    year: number,
    amountKobo: Kobo,
    method?: ContributionPaymentMethod,
  ): Promise<ContributionIntent>;
  /** Server-side verification with Paystack; applies catch-up auto-locks and community unlock. */
  verify(reference: string): Promise<VerifiedContribution>;
  /** Debits the member's wallet and records the contribution atomically; applies the same auto-locks and unlock. */
  payFromWallet(
    memberId: string,
    year: number,
    amountKobo: Kobo,
  ): Promise<VerifiedContribution>;
  /**
   * Records a manual bank transfer the member says they have made. The transaction stays Pending (and does not
   * count towards savings) until the team confirms the money arrived.
   */
  confirmBankTransfer(
    memberId: string,
    year: number,
    amountKobo: Kobo,
  ): Promise<VerifiedContribution>;
  /** `POST /savings/bank-transfers` — creates a bank transfer with company account details and unique narration code. */
  initiateBankTransfer?(amountKobo: Kobo): Promise<BankTransferRecord>;
  /** `POST /savings/bank-transfers/{id}/paid` — member confirms they have sent the bank transfer. */
  markBankTransferPaid?(id: string): Promise<BankTransferRecord>;
  /** `POST /savings/bank-transfers/{id}/cancel` — member cancels an unpaid bank transfer. */
  cancelBankTransfer?(id: string): Promise<BankTransferRecord>;
  /** `GET /savings/bank-transfers` — lists the member's own bank transfers. */
  listBankTransfers?(query?: BankTransferQuery): Promise<BankTransferListPage>;
}

export type GatewayOutcome = "success" | "failed" | "closed";
export interface PaymentGateway {
  checkout(intent: ContributionIntent): Promise<GatewayOutcome>;
}

export type WalletFilter = "money_in" | "money_out" | "pending" | "failed";

export interface WalletTransactionsQuery {
  filter?: WalletFilter;
  per_page?: number;
  page?: number;
}

export interface WalletTransactionsPage {
  data: WalletEntry[];
  meta: PageMeta;
}

export interface WalletFundInitiated {
  transaction: WalletEntry;
  intent: ContributionIntent;
}

export interface WalletFundVerified {
  transaction: WalletEntry;
  balanceKobo?: Kobo;
}

export interface WalletWithdrawalFee {
  amountKobo: Kobo;
  feeKobo: Kobo;
  totalKobo: Kobo;
  availableBalanceKobo: Kobo;
  sufficient: boolean;
}

export interface WalletRepository {
  /** Balances derived from the ledger; entries and withdrawals newest first. */
  getSnapshot(memberId: string): Promise<WalletSnapshot>;
  /** Paginated/filtered wallet ledger (GET /wallet/transactions). */
  listTransactions?(
    query?: WalletTransactionsQuery,
  ): Promise<WalletTransactionsPage>;
  /** Initializes a Paystack wallet top-up (POST /wallet/fund). */
  initiateFund?(amountKobo: Kobo): Promise<WalletFundInitiated>;
  /** Verifies a Paystack wallet top-up (POST /wallet/fund/{reference}/verify). */
  verifyFund?(reference: string, amountKobo: Kobo): Promise<WalletFundVerified>;
  /** Member-initiated top-up (legacy/demo fallback). */
  requestTopUp(memberId: string, amountKobo: Kobo): Promise<WalletEntry>;
  /** Calculates the withdrawal fee and sufficiency check (`GET /wallet/withdrawals/fee?amount=`). */
  getWithdrawalFee?(amountKobo: Kobo): Promise<WalletWithdrawalFee>;
  /** Reserves the amount and targets the member's verified payout account; an admin disburses it later. */
  requestWithdrawal(
    memberId: string,
    amountKobo: Kobo,
  ): Promise<WalletWithdrawal>;
}

export interface TestimonialQuery {
  status?: "draft" | "published";
  page?: number;
  per_page?: number;
}

export interface TestimonialListPage {
  data: Testimonial[];
  meta: PageMeta;
}

export interface TestimonialRepository {
  listPublished(): Promise<Testimonial[]>;
  /** ADM-28: full list for admins, in display order. */
  listAll(query?: TestimonialQuery): Promise<Testimonial[]>;
  listAllPage(query?: TestimonialQuery): Promise<TestimonialListPage>;
  save(t: {
    id?: string;
    name: string;
    descriptor: string;
    quote: string;
    status: Testimonial["status"];
    agreedToAppear?: boolean;
  }): Promise<Testimonial>;
  setStatus(id: string, status: Testimonial["status"]): Promise<Testimonial>;
  move(id: string, direction: -1 | 1): Promise<Testimonial[]>;
  remove(id: string): Promise<void>;
}

/** Rule configuration input: either one fixed rate, or contribution bands with their own rates. */
export interface InterestRulesInput {
  rateMode?: InterestRateMode;
  rate: number | null;
  bands?: InterestBand[];
  rounding: string;
  scope: InterestScope;
  selectedMemberIds: string[];
}

/** Baseline (monthly target) bands offered by the admin members filter. */
export type MemberBaselineRange = "10000-50000" | "above-50000";

export interface MemberQuery {
  tab: "All" | "Active" | "Suspended" | "NotPaid" | "Forfeited";
  search: string;
  page?: number;
  per_page?: number;
  /** Sent to GET /admin/members as `status`. */
  status?: ApiMemberStatus;
  eligibility?: "Eligible" | "Forfeited";
  referred?: boolean;
  joinedYear?: string;
  /** Sent to GET /admin/members as `baseline`. */
  baseline?: MemberBaselineRange;
}

/** Pagination metadata returned by the API alongside list responses. */
export interface PageMeta {
  current_page: number;
  per_page: number;
  last_page: number;
  total: number;
}

export interface MemberListPage {
  data: MemberListRow[];
  meta: PageMeta;
}

/** Counts returned alongside GET /admin/transactions, used for the status tabs. */
export interface TransactionCounts {
  all: number;
  successful: number;
  pending: number;
  failed: number;
  late: number;
}

export interface TransactionPageMeta extends PageMeta {
  counts: TransactionCounts;
}

export interface TransactionListPage {
  data: Transaction[];
  meta: TransactionPageMeta;
}

export interface TransactionQuery {
  page?: number;
  per_page?: number;
  status?: "All" | "Successful" | "Pending" | "Failed" | "Late";
  kind?: "All" | "Contribution" | "Payout";
  range?: "all" | "today" | "7" | "30";
  search?: string;
}

/** Counts returned alongside GET /admin/payouts, keyed by API status slug. */
export interface PayoutBatchCounts {
  all: number;
  awaiting_approval: number;
  returned: number;
  processing: number;
  partial: number;
  completed: number;
}

export interface PayoutBatchPageMeta extends PageMeta {
  counts: PayoutBatchCounts;
  availableYears: number[];
}

export interface PayoutBatchListPage {
  data: PayoutBatch[];
  meta: PayoutBatchPageMeta;
}

export interface PayoutBatchQuery {
  page?: number;
  status?: "All" | PayoutBatchStatus;
  year?: number | "All";
}

/** Raw member status returned by GET /admin/members, and accepted by its `status` filter. */
export type ApiMemberStatus = MemberAccountStatus;

export interface ApiMemberReferrer {
  id?: string | null;
  member_id?: string | null;
  full_name?: string | null;
}

export interface ApiMember {
  id: string;
  member_id: string;
  first_name: string;
  last_name: string;
  full_name: string;
  dob: string | null;
  gender: string | null;
  email: string;
  phone: string | null;
  state_of_residence: string | null;
  residential_address: string | null;
  how_heard_about_us: string | null;
  referred_by: string | ApiMemberReferrer | null;
  next_of_kin: {
    name: string | null;
    relationship: string | null;
    phone: string | null;
  } | null;
  status: ApiMemberStatus;
  email_verified_at: string | null;
  approved_at: string | null;
  rejected_at: string | null;
  rejection_reason: string | null;
  suspended_at: string | null;
  suspension_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApiMemberDetail extends ApiMember {
  joined_at?: string | null;
  age?: number | null;
  payout_account?: {
    bank_code?: string | null;
    bank_name?: string | null;
    account_number?: string | null;
    account_number_masked?: string | null;
    account_number_last_four?: string | null;
    account_name?: string | null;
  } | null;
  savings_year?: {
    year: number;
    interest?: {
      status?: string | null;
      label?: string | null;
      reason?: string | null;
    } | null;
    months?: {
      month: number;
      month_name: string;
      status: string;
      status_label: string;
      saved_amount: string | number;
      is_saved: boolean;
      is_payout_month: boolean;
    }[];
    total_saved?: string | number | null;
    monthly_target?: string | number | null;
    months_saved?: number | null;
    total_months?: number | null;
    current_month?: {
      month?: number;
      month_name?: string;
      status?: string;
      status_label?: string;
    } | string | null;
  } | null;
  recent_transactions?: {
    id: string;
    date: string;
    covers?: string | null;
    period?: string | null;
    amount: string | number;
    platform_charge?: string | number | null;
    net_amount?: string | number | null;
    reference: string;
    gateway_reference?: string | null;
    status: string;
    status_label?: string | null;
    late?: boolean;
    failure_reason?: string | null;
  }[];
}

export interface ApiInterestYearMemberRow {
  id: string;
  memberId: string;
  memberCode: string;
  memberName: string;
  savingsKobo: Kobo;
  interestKobo: Kobo;
  totalPayoutKobo: Kobo | null;
  eligibility: Eligibility;
  eligibilityLabel: string;
  forfeitureReason?: string | null;
  payoutId?: string | null;
  payoutStatus?: string | null;
  payoutStatusLabel?: string | null;
  failureReason?: string | null;
}

export interface ApiInterestYearDetails {
  interestConfigId: string;
  year: number;
  status: string;
  statusLabel: string;
  rateType: "fixed" | "range";
  rate: number | null;
  ranges: InterestBand[];
  proportionalBasis: boolean;
  eligibleMembers: number;
  forfeitedMembers: number;
  eligibleContributionsKobo: Kobo;
  totalInterestKobo: Kobo;
  paidOutKobo: Kobo;
  approval: {
    preparedBy: string;
    approvedBy: string;
    approvedAt: string | null;
  };
  payoutBatch: {
    batchCode: string | null;
    status: string | null;
    statusLabel: string | null;
    membersCount: number;
    totalPayoutKobo: Kobo;
    paidCount: number;
    failedCount: number;
    pendingCount: number;
  } | null;
  members: ApiInterestYearMemberRow[];
}

export interface ApiMemberPage {
  data: ApiMember[];
  meta: PageMeta;
}

/** Payload accepted by `POST /admin/members`. Phone and referred_by are optional. */
export interface NewAdminMemberInput {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: MemberGender;
  email: string;
  phone?: string;
  stateOfResidence: string;
  residentialAddress: string;
  howHeardAboutUs: string;
  nextOfKinName: string;
  nextOfKinRelationship: string;
  nextOfKinPhone: string;
  password: string;
  referredBy?: string | null;
}

/** Payload accepted by `PATCH /admin/members/:id`. */
export interface AdminEditMemberInput {
  reason: string;
  dob?: string;
  phone?: string;
  email?: string;
  stateOfResidence?: string;
  residentialAddress?: string;
  nextOfKinName?: string;
  nextOfKinPhone?: string;
  bankCode?: string;
  accountNumber?: string;
  monthlyTarget?: number;
}

/** Payload accepted by `POST /admin/members/:id/credentials`. */
export interface AdminResetCredentialsInput {
  action: "resend_invite" | "reset_password";
  channel: "email" | "sms" | "email_and_sms";
}

/** The member id/name returned by the API, plus its exact response message. */
export interface CreatedAdminMember {
  id: string;
  name: string;
  message?: string;
}

export type AdminWalletWithdrawalStatus =
  | "requested"
  | "approved"
  | "processing"
  | "paid"
  | "rejected"
  | "cancelled"
  | "failed"
  | "reversed";

export interface AdminWalletWithdrawal {
  id: string;
  reference: string;
  amountKobo: Kobo;
  status: AdminWalletWithdrawalStatus;
  statusLabel: string;
  note?: string | null;
  memberId: string;
  memberCode: string;
  memberName: string;
  memberEmail?: string | null;
  bankName: string;
  bankCode?: string | null;
  accountNumber: string;
  accountName: string;
  nameMatches?: boolean | null;
  securityHoldUntil?: string | null;
  needsAttention: boolean;
  rejectionReason?: string | null;
  failureReason?: string | null;
  gatewayReference?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  releasedBy?: string | null;
  releasedAt?: string | null;
  paidAt?: string | null;
  createdAt: string;
  updatedAt?: string | null;
}

export interface AdminWalletWithdrawalQuery {
  status?: string;
  needsAttention?: boolean;
  search?: string;
  from?: string;
  to?: string;
  page?: number;
  perPage?: number;
}

export interface AdminWalletWithdrawalSummary {
  counts: Record<string, number>;
  amountsKobo: Record<string, Kobo>;
}

export interface AdminWalletWithdrawalPage {
  data: AdminWalletWithdrawal[];
  meta: PageMeta;
  summary?: AdminWalletWithdrawalSummary;
}

export interface AdminPaystackBalance {
  balanceKobo: Kobo;
  currency: string;
  checkedAt?: string | null;
}

export interface ContributionExtremeEntry {
  amountKobo: Kobo;
  memberId?: string;
  memberName?: string;
}

export interface ContributionExtremes {
  year: number;
  minimum: ContributionExtremeEntry | null;
  maximum: ContributionExtremeEntry | null;
}

export type PayoutAccountChangeStatus = "pending" | "approved" | "rejected";

export interface PayoutAccountSummary {
  bankName: string;
  bankCode?: string;
  accountNumber: string;
  accountName: string;
}

export interface AdminPayoutAccountChangeRequest {
  id: string;
  memberId: string;
  memberCode: string;
  memberName: string;
  memberEmail?: string;
  currentAccount: PayoutAccountSummary | null;
  requestedAccount: PayoutAccountSummary;
  reason: string;
  status: PayoutAccountChangeStatus;
  statusLabel?: string;
  rejectionReason?: string | null;
  createdAt: string;
  reviewedAt?: string | null;
  reviewedBy?: string | null;
}

export interface PayoutAccountChangeQuery {
  status?: PayoutAccountChangeStatus | "all";
  search?: string;
  per_page?: number;
  page?: number;
}

export interface PayoutAccountChangeCounts {
  all: number;
  pending: number;
  approved: number;
  rejected: number;
}

export interface PayoutAccountChangeListPage {
  data: AdminPayoutAccountChangeRequest[];
  meta: PageMeta & { counts?: Partial<PayoutAccountChangeCounts> };
}

export interface AdminRepository {
  dashboard(year: number): Promise<{
    year: number;
    members: number;
    newThisMonth: number;
    activeSavers: number;
    activeSaversPercent: number;
    totalSavingsKobo: Kobo;
    pendingPayments: number;
    currentMonthCompliance?: {
      month: number;
      monthName: string;
      dueDate: string;
      paid: number;
      notPaid: number;
      of: number;
    };
    monthlyPaid: {
      month: number;
      monthName: string;
      paid: number;
      due: number;
    }[];
    interestEligibility: {
      eligible: number | null;
      forfeited: number | null;
      latePayments: number;
      missedMonths: number;
    };
    interest: {
      status: string | null;
      statusLabel: string;
      rate: number | null;
      id: string | null;
      payoutBatch: string | null;
    };
    failedPayments: {
      member: string;
      covers: string;
      amountKobo: Kobo;
      reason: string;
    }[];
    recentActivity: {
      action: string;
      record: string;
      actor: string;
      type: string;
      createdAt: string;
    }[];
  }>;
  /** Paginated rows for the admin members list. Savings figures may be absent on the live API. */
  listMembers(query: MemberQuery): Promise<MemberListPage>;
  countMembers(): Promise<Record<MemberQuery["tab"], number>>;
  /** `POST /admin/members`: creates an active member and returns its id for navigation. */
  addMember(input: NewAdminMemberInput): Promise<CreatedAdminMember>;
  listRegistrations(): Promise<Registration[]>;
  /** ADM-12: lists all members from GET /admin/members with server-side search, status filter, and pagination. */
  listAllMembers(params: {
    search?: string;
    status?: ApiMemberStatus;
    page?: number;
  }): Promise<ApiMemberPage>;
  /** GET /admin/members/:id */
  getMemberDetail(id: string): Promise<ApiMemberDetail>;
  /** PATCH /admin/members/:id */
  editMember(
    id: string,
    input: AdminEditMemberInput,
  ): Promise<ApiMemberDetail | null>;
  /** POST /admin/members/:id/credentials */
  resetMemberCredentials(
    id: string,
    input: AdminResetCredentialsInput,
  ): Promise<string>;
  /** POST /admin/members/:id/approve */
  approveMember(id: string): Promise<ApiMember>;
  /** POST /admin/members/:id/reject */
  rejectMember(id: string, reason: string): Promise<ApiMember>;
  /** DELETE /admin/members/:id/unverified: permanently removes a registration that was never finished. */
  deleteUnverifiedMember(id: string): Promise<void>;
  /** POST /admin/members/:id/suspend with `{ reason }` */
  suspendMember(id: string, reason: string): Promise<ApiMember | null>;
  /** POST /admin/members/:id/reinstate with `{ reason }` */
  reinstateMember(id: string, reason: string): Promise<ApiMember | null>;
  /** ADM-12: approve (opens the member account) or reject (reason required) a registration. */
  decideRegistration(
    id: string,
    decision: "Approved" | "Rejected",
    reason?: string,
  ): Promise<Registration>;
  /**
   * ADM-13: `GET /admin/savings-dashboard?year=&status=&search=`. Filters are
   * applied by the API; money in the result is kobo.
   */
  getSavingsDashboard(query: AdminSavingsQuery): Promise<AdminSavingsDashboard>;
  /** Legacy per-member savings view, kept for older callers and tests. */
  savingsOverview(year: number): Promise<{
    rows: MemberSummary[];
    monthly: { month: string; members: number }[];
  }>;
  /** ADM-14: every contribution and payout (server-side verified). */
  listTransactions(): Promise<Transaction[]>;
  listTransactions(query: TransactionQuery): Promise<TransactionListPage>;
  /** ADM-15 to ADM-17: one interest configuration per savings year; 8-stage maker-checker workflow. */
  listInterest(): Promise<InterestYearSummary[]>;
  getInterest(
    interestConfigId: number | string,
  ): Promise<{ workflow: InterestWorkflow; preview: InterestCalcRow[] }>;
  /** GET /admin/interest/year/:year */
  getInterestYearDetails(year: number | string): Promise<ApiInterestYearDetails>;
  createInterestConfig(payload: {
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
  }): Promise<InterestWorkflow>;
  /** `PATCH /admin/interest/:interestConfig` — updates an existing Draft or Returned config. */
  updateInterestConfig?(
    interestConfigId: number | string,
    payload: {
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
    },
  ): Promise<InterestWorkflow>;
  /** `DELETE /admin/interest/:interestConfig` — deletes a Draft config. */
  deleteInterestConfig?(interestConfigId: number | string): Promise<void>;
  saveInterestPeriod(
    year: number,
    period: { start: string; end: string; close: string },
  ): Promise<InterestWorkflow>;
  saveInterestConfig(
    interestConfigId: number | string,
    config: {
      savings_start: string;
      savings_end: string;
      contribution_close: string;
      rate: number;
      rounding: string;
      applies_to: string;
      proportional_basis: boolean;
    },
  ): Promise<InterestWorkflow>;
  saveInterestRules(
    year: number,
    rules: InterestRulesInput,
  ): Promise<InterestWorkflow>;
  /** Removes members from the payout preview/batch (pass `[]` to restore everyone). */
  setInterestExclusions(
    year: number,
    memberIds: string[],
  ): Promise<InterestWorkflow>;
  runInterestCalculation(
    interestConfigId: number | string,
  ): Promise<InterestWorkflow>;
  /** Member-level rows and totals produced by the latest calculation. */
  getInterestEntries(
    interestConfigId: number | string,
  ): Promise<InterestCalculationEntries>;
  /** Payout batch generated from an approved configuration (`GET /admin/interest/{id}/payouts`). */
  getInterestPayouts(
    interestConfigId: number | string,
    batch?: { id?: string; year?: number; month?: string },
  ): Promise<PayoutBatch>;
  /** Creates the year-end payout batch (`POST /admin/interest/{id}/payouts`). */
  createInterestPayouts(
    interestConfigId: number | string,
  ): Promise<PayoutBatch>;
  submitInterest(
    interestConfigId: number | string,
    note: string,
    by: string,
  ): Promise<InterestWorkflow>;
  /**
   * Approves (`POST /admin/interest/{interestConfigId}/approve`) or returns to
   * maker (`POST /admin/interest/{interestConfigId}/reject`, `{ note }`).
   * `role` identifies the checker: only a Super Admin may approve — including
   * their own maker request.
   */
  decideInterest(
    interestConfigId: number | string,
    decision: "Approved" | "Returned",
    opts: { by: string; role?: AdminRole; reason?: string },
  ): Promise<InterestWorkflow>;
  createPayoutBatch(year: number, by: string): Promise<PayoutBatch>;
  /**
   * `POST /admin/interest/{interestConfigId}/notify` with `{ channels }`.
   * `by` is only used for the local audit/history actor, not in the request.
   */
  notifyInterest(
    interestConfigId: number | string,
    channels: InterestNotifyChannel[],
    by: string,
  ): Promise<InterestWorkflow>;
  /** `GET /admin/interest/{interestConfigId}/history` as [at, event, actor] rows. */
  getInterestHistory(
    interestConfigId: number | string,
  ): Promise<[string, string, string][]>;
  /** ADM-18 to ADM-20: year-end payout batches. Passing a query returns a page. */
  listPayoutBatches(): Promise<PayoutBatch[]>;
  listPayoutBatches(query: PayoutBatchQuery): Promise<PayoutBatchListPage>;
  getPayoutBatch(id: string): Promise<PayoutBatch>;
  decideBatch(
    id: string,
    decision: "Approved" | "Returned",
    opts: { by: string; role?: AdminRole; reason?: string },
  ): Promise<PayoutBatch>;
  resubmitBatch(id: string, by: string): Promise<PayoutBatch>;
  startDisbursement(id: string, by: string): Promise<PayoutBatch>;
  retryPayout(id: string, memberId: string, by: string): Promise<PayoutBatch>;
  markPayoutPaid(
    id: string,
    memberId: string,
    opts: { method: string; proof: string; note: string; by: string },
  ): Promise<PayoutBatch>;
  /** `POST /admin/interest/{interestConfigId}/payouts/{payoutId}/mark-failed` with `{ failure_reason }`. */
  markPayoutFailed(
    id: string,
    payoutId: string,
    opts: { reason: string; by: string },
  ): Promise<PayoutBatch>;
  /** `GET /admin/paystack/balance` */
  getPaystackBalance?(): Promise<AdminPaystackBalance>;
  /** `GET /admin/wallet-withdrawals` */
  listWalletWithdrawals?(
    query?: AdminWalletWithdrawalQuery,
  ): Promise<AdminWalletWithdrawalPage>;
  /** `GET /admin/wallet-withdrawals/{id}` */
  getWalletWithdrawal?(id: string): Promise<AdminWalletWithdrawal>;
  /** `POST /admin/wallet-withdrawals/{id}/approve` (Admin / Finance / Super Admin). */
  approveWalletWithdrawal?(id: string): Promise<AdminWalletWithdrawal>;
  /** `POST /admin/wallet-withdrawals/{id}/reject` (Admin / Finance / Super Admin). */
  rejectWalletWithdrawal?(
    id: string,
    reason?: string,
  ): Promise<AdminWalletWithdrawal>;
  /** `POST /admin/wallet-withdrawals/{id}/release-code` (Super Admin only, requires password). */
  requestWalletWithdrawalReleaseCode?(
    id: string,
    password: string,
  ): Promise<{ message: string }>;
  /** `POST /admin/wallet-withdrawals/{id}/release` (Super Admin only, requires 6-digit emailed code). */
  releaseWalletWithdrawal?(
    id: string,
    code: string,
  ): Promise<AdminWalletWithdrawal>;
  /** `POST /admin/wallet-withdrawals/{id}/verify` (Recheck processing transfer with Paystack). */
  verifyWalletWithdrawal?(id: string): Promise<AdminWalletWithdrawal>;
  /**
   * ADM-21: `GET /admin/reports?year=…&month=…&eligibility=…`. The response
   * carries every report section; the page selects one to render and export.
   */
  getReports(query: AdminReportsQuery): Promise<AdminReports>;
  /** Selects one section from `getReports`; kept for callers with a local kind. */
  runReport(
    kind: ReportKind,
    year: number,
    month?: number | "all",
    status?: string,
  ): Promise<ReportResult>;
  /**
   * ADM-22: `GET /admin/referrals-dashboard`. Summary plus referrer rows and
   * their referred members; the page renders both from this single response.
   */
  referralDashboard(
    query?: ReferralDashboardQuery,
  ): Promise<ReferralDashboard>;
  /** Legacy referrer → referred members grouping, derived from the dashboard. */
  referralGroups(): Promise<ReferralGroup[]>;
  /**
   * ADM-23: `GET /admin/audit-logs`. Entries are append-only and returned
   * newest first, one page at a time.
   */
  listAuditLog(query?: AuditLogQuery): Promise<AuditLogPage>;
  logAudit(e: {
    at: string;
    actor: string;
    role: string;
    action: string;
    entity: string;
    change: string;
    category: AuditCategory;
  }): Promise<AuditEntry>;
  /** ADM-24/26: staff from `GET /admin/staff` (Super Admin manages). */
  listAdmins(): Promise<AdminListItem[]>;
  /** Roles and their permission codes, from `GET /admin/roles`. */
  listRoles(): Promise<AdminRoleDefinition[]>;
  /** Invites staff via `POST /admin/staff` (`full_name`, `email`, `role`). */
  inviteAdmin(input: {
    name: string;
    email: string;
    role: AdminRole;
  }): Promise<AdminListItem>;
  /** `POST /admin/members/{id}/suspend` or `/reinstate`. */
  setAdminStatus(
    id: string,
    status: AdminListItem["status"],
    reason?: string,
  ): Promise<AdminListItem>;
  /** ADM-27: member notification preferences matrix. */
  getNotifications(): Promise<NotificationSettings>;
  /** Batch update via `PUT /admin/notification-settings` (`settings[].event` + channel flags). */
  saveNotifications(s: NotificationSettings): Promise<NotificationSettings>;
  /** `PATCH /admin/notification-settings/reminder-days` with `{ reminder_days: [days] }`. */
  saveReminderDays(days: number): Promise<void>;
  /** `GET /admin/settings/company-bank-account` — reads the platform bank account shown to members. */
  getCompanyBankAccount?(): Promise<CompanyBankAccount | null>;
  /** `PUT /admin/settings/company-bank-account` — updates the platform bank account details. */
  saveCompanyBankAccount?(
    input: CompanyBankAccount,
  ): Promise<CompanyBankAccount>;
  /** `GET /admin/bank-transfers` — lists member bank-transfer contributions for reconciliation. */
  listBankTransfers?(query?: BankTransferQuery): Promise<BankTransferListPage>;
  /** `POST /admin/bank-transfers/{id}/approve` — marks a bank transfer as paid after confirming bank receipt. */
  approveBankTransfer?(id: string): Promise<BankTransferRecord>;
  /** `POST /admin/bank-transfers/{id}/reject` — declines a bank transfer with a reason. */
  rejectBankTransfer?(id: string, reason: string): Promise<BankTransferRecord>;
  /** `GET /admin/savings/contribution-extremes?year=` — lowest & highest member savings for a year. */
  getContributionExtremes?(year: number): Promise<ContributionExtremes>;
  /** `GET /admin/payout-accounts/change-requests` — member payout account change requests. */
  listPayoutAccountChangeRequests?(
    query?: PayoutAccountChangeQuery,
  ): Promise<PayoutAccountChangeListPage>;
  /** `POST /admin/payout-accounts/change-requests/{id}/approve` */
  approvePayoutAccountChangeRequest?(
    id: string,
  ): Promise<AdminPayoutAccountChangeRequest>;
  /** `POST /admin/payout-accounts/change-requests/{id}/reject` */
  rejectPayoutAccountChangeRequest?(
    id: string,
    reason: string,
  ): Promise<AdminPayoutAccountChangeRequest>;
  currentAdmin(role: AdminRole): Promise<AdminUser>;
}

export interface ContactRepository {
  /** Public contact form: `POST /contact`. */
  send(input: ContactInput): Promise<string | void>;
  /** Admin inbox: `GET /admin/contact-submissions`. */
  list(page?: number): Promise<ContactSubmissionPage>;
  get(id: string): Promise<ContactSubmission>;
}

export interface Repositories {
  contact: ContactRepository;
  auth: AuthRepository;
  registration: RegistrationRepository;
  member: MemberRepository;
  payout: PayoutAccountRepository;
  savingsTarget: SavingsTargetRepository;
  savingsDashboard: SavingsDashboardRepository;
  contribution: ContributionRepository;
  settings: SettingsRepository;
  testimonials: TestimonialRepository;
  admin: AdminRepository;
  gateway: PaymentGateway;
  wallet: WalletRepository;
}
