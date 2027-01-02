/**
 * HTTP implementations of the domain ports. Endpoint paths are a PROPOSED contract for the backend team;
 * agree them in Sprint 0 and keep this file as the single place that knows URLs and payload shapes.
 * Money is exchanged in kobo (integers).
 */
import type {
  AdminListItem,
  AdminRole,
  AdminRoleDefinition,
  AdminUser,
  AuditEntry,
  AuditLogPage,
  AuditLogQuery,
  Bank,
  ContributionPaymentMethod,
  InterestActor,
  InterestBand,
  InterestCalcRow,
  InterestCalculationEntries,
  InterestCalculationSummary,
  InterestRateMode,
  InterestScope,
  InterestNotifyChannel,
  InterestStage,
  InterestStageStatus,
  InterestStatus,
  InterestWizardStage,
  InterestWorkflow,
  InterestYearSummary,
  Kobo,
  Member,
  MemberNotification,
  MemberListRow,
  MemberSummary,
  MonthIndex,
  NotificationSettings,
  PayoutAccount,
  PayoutBatch,
  PayoutBatchStatus,
  PayoutDestination,
  PayoutRow,
  PayoutRowStatus,
  ReferralDashboard,
  ReferralDashboardQuery,
  ReferralGroup,
  ReferralStatus,
  Registration,
  AdminReportKey,
  AdminReports,
  AdminReportsQuery,
  AdminSavingsDashboard,
  AdminSavingsQuery,
  AdminSavingsStatus,
  ReportKind,
  ReportResult,
  RuleChangeRequest,
  SavingsDashboard,
  SavingsMonth,
  SavingsPeriod,
  SavingsYear,
  Session,
  Testimonial,
  Transaction,
  TransactionStatus,
  WalletEntry,
  WalletEntryKind,
  WalletSnapshot,
  WalletWithdrawal,
} from "@/domain/entities";
import type { PlatformSettings } from "@/domain/rules";
import {
  DEFAULT_SETTINGS,
  formatNaira,
  formatReferrer,
  formatShortDate,
  interestWizardProgress,
  MONTHS,
  naira,
  toNaira,
} from "@/domain/rules";
import { ADMIN_REPORT_KEYS, REPORT_HEADERS } from "@/domain/rules/reports";
import type {
  ActivityPageResult,
  ActivityQuery,
  AdminPaystackBalance,
  AdminPayoutAccountChangeRequest,
  AdminRepository,
  AuthRepository,
  BankTransferApiStatus,
  BankTransferCounts,
  BankTransferListPage,
  BankTransferQuery,
  BankTransferRecord,
  ChangeField,
  CompanyBankAccount,
  ContributionExtremes,
  ContributionExtremeEntry,
  ContributionIntent,
  CreatedAdminMember,
  ContributionRepository,
  InterestRulesInput,
  MemberQuery,
  MemberListPage,
  MemberRepository,
  NewAdminMemberInput,
  NewRegistration,
  NotificationListPage,
  NotificationQuery,
  PageMeta,
  PayoutAccountChangeCounts,
  PayoutAccountChangeListPage,
  PayoutAccountChangeQuery,
  PayoutAccountChangeStatus,
  PayoutAccountRepository,
  PayoutAccountSummary,
  PayoutBatchCounts,
  PayoutBatchListPage,
  PayoutBatchPageMeta,
  PayoutBatchQuery,
  RegistrationRepository,
  RegistrationStarted,
  SavingsCycleUpdate,
  SavingsDashboardRepository,
  SavingsRuleChangeInput,
  SavingsTargetRepository,
  SettingsRepository,
  TestimonialListPage,
  TestimonialQuery,
  TestimonialRepository,
  VerifiedContribution,
  AdminEditMemberInput,
  AdminResetCredentialsInput,
  AdminWalletWithdrawal,
  AdminWalletWithdrawalPage,
  AdminWalletWithdrawalQuery,
  AdminWalletWithdrawalStatus,
  ApiInterestYearDetails,
  ApiInterestYearMemberRow,
  ApiMember,
  ApiMemberDetail,
  ApiMemberPage,
  ApiMemberStatus,
  TransactionCounts,
  TransactionListPage,
  TransactionPageMeta,
  TransactionQuery,
  WalletFundInitiated,
  WalletFundVerified,
  WalletRepository,
  WalletTransactionsPage,
  WalletTransactionsQuery,
  WalletWithdrawalFee,
} from "@/domain/repositories";
import type { RegistrationDetails } from "@/domain/rules";
import type { HttpClient } from "@/data/api/httpClient";
import { ApiError, type ApiEnvelope } from "@/data/api/httpClient";
import { AccountNotActiveError, UnauthorizedError, ValidationError } from "@/domain/errors";

/**
 * Re-throws a transport-level `ApiError` as the domain's `ValidationError` when the
 * response carried field-level messages, so the presentation layer can map each
 * message onto the right form field instead of showing the generic envelope text.
 */
function rethrowWithFieldErrors(error: unknown): never {
  if (error instanceof ApiError && Object.keys(error.errors).length > 0) {
    throw new ValidationError(error.message, error.errors);
  }
  throw error;
}

/** Reads `data` from the API envelope, while also tolerating an unwrapped payload. */
function unwrapData<T>(payload: ApiEnvelope<T> | T): T | null {
  if (
    payload &&
    typeof payload === "object" &&
    "success" in payload &&
    "data" in payload
  ) {
    return (payload as ApiEnvelope<T>).data;
  }
  return payload as T;
}

/**
 * Normalises a record from GET /admin/members.
 *
 * The mock adapter returns `MemberSummary` rows, while the live API returns
 * member records (`ApiMember`). In both cases the admin list needs at least an
 * id, a name and a status; savings figures are carried through when present.
 */
function mapAdminMemberRow(raw: ApiMember | MemberListRow): MemberListRow {
  if ("name" in raw) return raw;

  const m = raw as ApiMember;
  const extras = raw as unknown as Partial<MemberListRow>;
  const name =
    m.full_name?.trim() ||
    `${m.first_name ?? ""} ${m.last_name ?? ""}`.trim() ||
    m.email;
  return {
    id: m.id || m.member_id,
    memberCode: m.member_id || m.id,
    name,
    ...(m.email ? { email: m.email } : {}),
    ...(m.phone ? { phone: m.phone } : {}),
    status: m.status === "active" ? "Active" : "Suspended",
    accountStatus: m.status,
    joinedOn: m.created_at?.slice(0, 10) ?? "",
    referredBy: formatReferrer(m.referred_by),
    ...(extras.targetKobo !== undefined
      ? { targetKobo: extras.targetKobo }
      : {}),
    ...(extras.savedKobo !== undefined ? { savedKobo: extras.savedKobo } : {}),
    ...(extras.monthsPaid !== undefined
      ? { monthsPaid: extras.monthsPaid }
      : {}),
    ...(extras.currentMonthStatus !== undefined
      ? { currentMonthStatus: extras.currentMonthStatus }
      : {}),
    ...(extras.eligibility !== undefined
      ? { eligibility: extras.eligibility }
      : {}),
    ...(extras.forfeitReason !== undefined
      ? { forfeitReason: extras.forfeitReason }
      : {}),
  };
}

/** Raw transaction row returned by GET /admin/transactions. */
interface ApiAdminTransaction {
  id?: string;
  reference?: string;
  gateway_reference?: string;
  paystack_reference?: string;
  member_id?: string;
  member_name?: string;
  member?:
    | string
    | {
        id?: string;
        member_id?: string;
        full_name?: string;
        name?: string;
        first_name?: string;
        last_name?: string;
      };
  user?: {
    id?: string;
    member_id?: string;
    full_name?: string;
    name?: string;
    first_name?: string;
    last_name?: string;
  };
  kind?: string;
  type?: string;
  transaction_type?: string;
  type_label?: string;
  description?: string;
  year?: number | string;
  month?: number | string;
  amount?: string | number;
  amount_kobo?: string | number;
  net_amount?: string | number;
  platform_charge?: string | number;
  platform_charge_kobo?: string | number;
  status?: string;
  status_label?: string;
  late?: boolean;
  is_late?: boolean;
  failure_reason?: string;
  reason?: string;
  created_at?: string;
  confirmed_at?: string;
  date?: string;
  savings_month?: {
    year?: number;
    month?: number;
    period?: string;
    month_name?: string;
  };
  payment_method?: string;
  paymentMethod?: ContributionPaymentMethod;
  channel?: string;
  payout_destination?: PayoutDestination;
  payoutDestination?: PayoutDestination;
  allocations?: Transaction["allocations"];
  // Fields already normalised by the API.
  memberName?: string;
  memberId?: string;
  amountKobo?: number;
  platformChargeKobo?: number;
  gatewayReference?: string;
  failureReason?: string;
  createdAt?: string;
}

/** Normalises an admin transaction row, whether it is in API snake_case or domain shape. */
function mapAdminTransaction(raw: ApiAdminTransaction): Transaction {
  const member = typeof raw.member === "object" ? raw.member : raw.user;
  const memberName =
    raw.memberName ??
    raw.member_name ??
    (typeof raw.member === "string" ? raw.member : undefined) ??
    member?.full_name ??
    member?.name ??
    [member?.first_name, member?.last_name].filter(Boolean).join(" ");
  const memberId =
    raw.memberId ?? raw.member_id ?? member?.member_id ?? member?.id ?? "";

  const kindText = String(
    raw.kind ?? raw.type ?? raw.transaction_type ?? "",
  ).toLowerCase();
  const kind: Transaction["kind"] = kindText.includes("payout")
    ? "Payout"
    : "Contribution";

  const period = raw.savings_month?.period ?? "";
  const periodMatch = /^(\d{4})-(\d{2})$/.exec(period);
  // The admin list names the savings month only in text: "Savings – February 2026".
  const describedMonth = /([A-Za-z]+) (\d{4})$/.exec(raw.description ?? "");
  const describedIndex = describedMonth
    ? MONTHS.findIndex(
        (m) => m.toLowerCase() === describedMonth[1].toLowerCase(),
      )
    : -1;
  const createdAt =
    raw.createdAt ??
    raw.created_at ??
    raw.confirmed_at ??
    raw.date ??
    new Date().toISOString();

  const amountKobo =
    raw.amountKobo !== undefined
      ? Number(raw.amountKobo)
      : raw.amount_kobo !== undefined
        ? Number(raw.amount_kobo)
        : koboFromApi(raw.amount ?? raw.net_amount);
  const platformChargeKobo =
    raw.platformChargeKobo !== undefined
      ? Number(raw.platformChargeKobo)
      : raw.platform_charge_kobo !== undefined
        ? Number(raw.platform_charge_kobo)
        : koboFromApi(raw.platform_charge);
  const netAmountKobo = koboFromApi(raw.net_amount);

  const createdYear = new Date(createdAt).getFullYear();
  const year =
    Number(
      raw.year ??
        raw.savings_month?.year ??
        (periodMatch
          ? periodMatch[1]
          : kind === "Contribution" && describedMonth && describedIndex >= 0
            ? describedMonth[2]
            : createdYear),
    ) || createdYear;

  const toMonthIndex = (value: number): MonthIndex =>
    Math.max(0, Math.min(11, value)) as MonthIndex;

  let monthIndex: MonthIndex | null = null;
  if (periodMatch) {
    monthIndex = toMonthIndex(Number(periodMatch[2]) - 1);
  } else if (raw.savings_month?.month !== undefined) {
    monthIndex = toMonthIndex(Number(raw.savings_month.month) - 1);
  } else if (raw.month !== undefined) {
    monthIndex = toMonthIndex(Number(raw.month) - 1);
  } else if (raw.savings_month?.month_name) {
    const idx = MONTHS.findIndex(
      (m) => m.toLowerCase() === raw.savings_month!.month_name!.toLowerCase(),
    );
    if (idx >= 0) monthIndex = idx as MonthIndex;
  } else if (describedIndex >= 0) {
    monthIndex = describedIndex as MonthIndex;
  }

  const statusText = (raw.status ?? "").toLowerCase();
  let status: TransactionStatus = "Pending";
  if (
    // "late" is a confirmed payment for a month that had already closed.
    ["successful", "success", "confirmed", "paid", "completed", "late"].includes(
      statusText,
    )
  ) {
    status = "Successful";
  } else if (statusText === "processing") {
    status = "Processing";
  } else if (
    ["failed", "declined", "cancelled", "abandoned"].includes(statusText)
  ) {
    status = "Failed";
  }

  const methodText = (
    raw.paymentMethod ??
    raw.payment_method ??
    raw.channel ??
    ""
  ).toLowerCase();
  const paymentMethod: ContributionPaymentMethod | undefined =
    methodText === "wallet"
      ? "Wallet"
      : ["bank", "bank_transfer", "bank account"].includes(methodText)
        ? "Bank Account"
        : methodText
          ? "Online"
          : undefined;

  const allocations =
    kind === "Payout"
      ? []
      : Array.isArray(raw.allocations) && raw.allocations.length > 0
        ? raw.allocations
        : [
            {
              month:
                monthIndex ?? (new Date(createdAt).getMonth() as MonthIndex),
              amountKobo: netAmountKobo || amountKobo,
            },
          ];

  const failureReason =
    raw.failureReason ??
    raw.failure_reason ??
    raw.reason ??
    (status === "Failed" ? raw.status_label : undefined);
  const payoutDestination = raw.payoutDestination ?? raw.payout_destination;

  return {
    id: raw.id ?? raw.reference ?? `TX-${createdAt}`,
    reference: raw.reference ?? raw.id ?? "",
    gatewayReference:
      raw.gatewayReference ?? raw.gateway_reference ?? raw.paystack_reference,
    memberId,
    memberName: memberName || memberId || "—",
    kind,
    ...(raw.type_label ? { typeLabel: raw.type_label } : {}),
    year,
    allocations,
    amountKobo,
    platformChargeKobo,
    ...(paymentMethod ? { paymentMethod } : {}),
    ...(payoutDestination ? { payoutDestination } : {}),
    status,
    late: Boolean(
      raw.late ??
        raw.is_late ??
        (statusText === "late" || /late/i.test(raw.status_label ?? "")),
    ),
    ...(failureReason ? { failureReason } : {}),
    createdAt,
  };
}

/** Extracts transaction rows from an envelope, a paginator object or a plain array. */
function readAdminTransactionRows(payload: unknown): unknown[] {
  const data = unwrapData<unknown>(payload);
  if (Array.isArray(data)) return data;
  if (data && typeof data === "object") {
    const record = data as {
      data?: unknown;
      transactions?: unknown;
      items?: unknown;
    };
    if (Array.isArray(record.data)) return record.data;
    if (Array.isArray(record.transactions)) return record.transactions;
    if (Array.isArray(record.items)) return record.items;
  }
  return [];
}

function readMetaNumber(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (
    typeof value === "string" &&
    value.trim() !== "" &&
    Number.isFinite(Number(value))
  ) {
    return Number(value);
  }
  return fallback;
}

/**
 * Finds the object that carries pagination metadata. It may sit on the
 * envelope (`meta`), inside the payload (`data.meta`) or be the paginator
 * payload itself.
 */
function readMetaRecord(payload: unknown): Record<string, unknown> | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const root = payload as Record<string, unknown>;
  if (root.meta && typeof root.meta === "object") {
    return root.meta as Record<string, unknown>;
  }
  if ("current_page" in root || "per_page" in root || "last_page" in root) {
    return root;
  }
  const data = unwrapData<unknown>(payload);
  if (!data || typeof data !== "object") return undefined;
  const inner = data as Record<string, unknown>;
  if (inner.meta && typeof inner.meta === "object") {
    return inner.meta as Record<string, unknown>;
  }
  if ("current_page" in inner || "per_page" in inner || "last_page" in inner) {
    return inner;
  }
  return undefined;
}

/** Reads pagination plus the status counts returned with GET /admin/transactions. */
function readTransactionPageMeta(
  payload: unknown,
  fallback: PageMeta,
): TransactionPageMeta {
  const meta = readPageMeta(payload, fallback);
  const rawMeta = readMetaRecord(payload);
  const rawCounts = rawMeta?.counts;
  const counts: Record<string, unknown> =
    rawCounts && typeof rawCounts === "object"
      ? (rawCounts as Record<string, unknown>)
      : {};
  const transactionCounts: TransactionCounts = {
    all: readMetaNumber(counts.all, meta.total),
    successful: readMetaNumber(counts.successful, 0),
    pending: readMetaNumber(counts.pending, 0),
    failed: readMetaNumber(counts.failed, 0),
    late: readMetaNumber(counts.late, 0),
  };
  return { ...meta, counts: transactionCounts };
}

/** Reads pagination, status counts and available years from GET /admin/payouts. */
function readPayoutBatchPageMeta(
  payload: unknown,
  fallback: PageMeta,
): PayoutBatchPageMeta {
  const meta = readPageMeta(payload, fallback);
  const rawMeta = readMetaRecord(payload) ?? {};
  const rawCounts =
    rawMeta.counts && typeof rawMeta.counts === "object"
      ? (rawMeta.counts as Record<string, unknown>)
      : {};
  const counts: PayoutBatchCounts = {
    all: readMetaNumber(rawCounts.all, meta.total),
    awaiting_approval: readMetaNumber(rawCounts.awaiting_approval, 0),
    returned: readMetaNumber(rawCounts.returned, 0),
    processing: readMetaNumber(rawCounts.processing, 0),
    partial: readMetaNumber(rawCounts.partial, 0),
    completed: readMetaNumber(rawCounts.completed, 0),
  };
  const availableYears = readArray(
    rawMeta.available_years ?? rawMeta.availableYears,
  )
    .map((value) => Math.trunc(readMetaNumber(value, 0)))
    .filter((value) => value > 0);
  return { ...meta, counts, availableYears };
}

/** Map a domain payout status to the slug accepted by GET /admin/payouts. */
function payoutStatusParam(status: PayoutBatchQuery["status"]): string | null {
  if (!status || status === "All") return null;
  const slugs: Record<Exclude<PayoutBatchStatus, "All">, string> = {
    "Awaiting approval": "awaiting_approval",
    "Returned to maker": "returned",
    Approved: "approved",
    Processing: "processing",
    Partial: "partial",
    Completed: "completed",
  };
  return slugs[status] ?? null;
}

/** Reads the pagination metadata from an API envelope, falling back to the request page. */
function readPageMeta(payload: unknown, fallback: PageMeta): PageMeta {
  const meta = readMetaRecord(payload);
  if (!meta) return fallback;
  const read = (key: keyof PageMeta, fallbackValue: number) => {
    const value = meta[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (
      typeof value === "string" &&
      value.trim() !== "" &&
      Number.isFinite(Number(value))
    )
      return Number(value);
    return fallbackValue;
  };
  return {
    current_page: read("current_page", fallback.current_page),
    per_page: read("per_page", fallback.per_page),
    last_page: read("last_page", fallback.last_page),
    total: read("total", fallback.total),
  };
}

/* ---------------- Interest configuration (ADM-15 to ADM-20) ---------------- */

/** Coerces an API value (numeric strings included) to a number. */
function readNumber(...values: unknown[]): number | undefined {
  for (const value of values) {
    if (value === null || value === undefined || value === "") continue;
    const n = typeof value === "number" ? value : Number(value);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

/** Reads the first non-empty string (or number) from a list of candidates. */
function readString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.trim() !== "") return value.trim();
    if (typeof value === "number" && Number.isFinite(value))
      return String(value);
  }
  return undefined;
}

/** Reads a display string from primitives or label objects such as `{ pending: 'Pending' }`. */
function readDisplayText(value: unknown, status?: unknown): string | undefined {
  const direct = readString(value);
  if (direct) return direct;
  const record = asRecord(value);
  if (!record) return undefined;

  const key = readString(status)?.toLowerCase();
  if (key) {
    const byStatus = readString(record[key], record[key.toUpperCase()]);
    if (byStatus) return byStatus;
  }

  for (const candidate of [
    record.label,
    record.name,
    record.text,
    record.value,
    record.title,
    record.id,
    record.batch,
    record.batch_number,
    record.batchNumber,
    record.reference,
  ]) {
    const text = readString(candidate);
    if (text) return text;
  }
  for (const candidate of Object.values(record)) {
    const text = readString(candidate);
    if (text) return text;
  }
  return undefined;
}

/** Coerces an API count, including single-value objects such as `{ pending: 2 }`. */
function readCount(...values: unknown[]): number {
  const direct = readNumber(...values);
  if (direct !== undefined) return direct;
  for (const value of values) {
    const record = asRecord(value);
    if (!record) continue;
    for (const candidate of Object.values(record)) {
      const nested = readNumber(candidate);
      if (nested !== undefined) return nested;
    }
  }
  return 0;
}

/** Reads a display name from a name string or a nested user/member object. */
function readPersonName(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim() !== "") return value.trim();
  const record = asRecord(value);
  const name = readString(record.name, record.full_name, record.fullName);
  if (name) return name;
  const joined = [
    record.first_name ?? record.firstName,
    record.last_name ?? record.lastName,
  ]
    .filter(
      (part): part is string => typeof part === "string" && part.trim() !== "",
    )
    .join(" ")
    .trim();
  return joined || readString(record.email);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function readArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Reads a boolean-ish API value (`true`, `1`, `"yes"`, `"active"`). */
function readBoolean(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  const text = String(value ?? "")
    .trim()
    .toLowerCase();
  if (!text) return undefined;
  if (["false", "no", "0", "off"].includes(text)) return false;
  return true;
}

/**
 * Money from the API: `*_kobo` fields already hold kobo, every other money
 * field is a naira amount (the backend's convention).
 */
function readApiKobo(
  record: Record<string, unknown>,
  keys: string[],
): Kobo | undefined {
  for (const key of keys) {
    const raw = record[key];
    if (raw === null || raw === undefined || raw === "") continue;
    const n = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isFinite(n)) continue;
    return (
      key.toLowerCase().includes("kobo") ? Math.round(n) : koboFromApi(n)
    ) as Kobo;
  }
  return undefined;
}

/** Members may be sent as ids or as objects with an id. */
function readIdList(value: unknown): string[] {
  return readArray(value)
    .map((item) => {
      if (typeof item === "string" || typeof item === "number")
        return String(item);
      const record = asRecord(item);
      return readString(
        record.id,
        record.member_id,
        record.memberId,
        record.code,
      );
    })
    .filter((id): id is string => Boolean(id));
}

/** Finds a list inside an envelope, a paginator or a named collection. */
function readRecordList(payload: unknown, keys: string[]): unknown[] {
  const data = unwrapData<unknown>(payload);
  if (Array.isArray(data)) return data;
  const record = asRecord(data);
  for (const key of [...keys, "data", "items", "records", "list"]) {
    if (Array.isArray(record[key])) return record[key] as unknown[];
  }
  const nested = asRecord(record.data);
  for (const key of [...keys, "data", "items"]) {
    if (Array.isArray(nested[key])) return nested[key] as unknown[];
  }
  return [];
}

/** API names accepted for each report section when it is nested in the payload. */
const REPORT_SECTION_ALIASES: Record<AdminReportKey, string[]> = {
  compliance: ["compliance", "monthly_compliance", "contribution_compliance"],
  eligibility: ["eligibility", "interest_eligibility"],
  charges: ["charges", "contribution_charges", "collections"],
  payout: ["payout", "payouts", "year_end_payout"],
  late: ["late", "late_contributions"],
  savings: ["savings", "savings_by_member"],
};

function reportKey(kind: ReportKind): AdminReportKey {
  return kind === "collections" ? "charges" : kind;
}

function readReportHeaders(value: unknown): string[] {
  const names = readArray(value)
    .map((item) => {
      if (typeof item === "string") return item;
      const column = asRecord(item);
      return readString(
        column.label,
        column.name,
        column.title,
        column.header,
        column.key,
      );
    })
    .filter((name): name is string => Boolean(name));
  return names;
}

function readReportRows(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const record = asRecord(value);
  for (const key of ["rows", "data", "records", "items", "values"]) {
    if (Array.isArray(record[key])) return record[key] as unknown[];
  }
  return [];
}

function stringifyReportCell(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") {
    const record = asRecord(value);
    return (
      readString(record.label, record.name, record.value, record.formatted) ??
      "—"
    );
  }
  return String(value);
}

function mapReportResult(raw: unknown, key: AdminReportKey): ReportResult {
  const record = asRecord(raw);
  const headers =
    readReportHeaders(
      record.headers ?? record.columns ?? record.column_names ?? record.labels,
    ).length > 0
      ? readReportHeaders(
          record.headers ??
            record.columns ??
            record.column_names ??
            record.labels,
        )
      : REPORT_HEADERS[key];
  const rows = readReportRows(raw).map((row) => {
    if (Array.isArray(row)) return row.map(stringifyReportCell);
    const cells = asRecord(row);
    return headers.map((header, index) => {
      const snake = header
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_|_$/g, "");
      return stringifyReportCell(
        cells[snake] ??
          cells[header] ??
          cells[header.toLowerCase()] ??
          Object.values(cells)[index],
      );
    });
  });
  return { headers, rows };
}

function findReportSection(payload: unknown, key: AdminReportKey): unknown {
  const data = unwrapData<unknown>(payload) ?? payload;
  const root = asRecord(data);
  const groups = [
    root,
    asRecord(root.data),
    asRecord(root.reports),
    asRecord(asRecord(root.data).reports),
    asRecord(asRecord(root.data).result),
    asRecord(root.result),
  ];
  const aliases = REPORT_SECTION_ALIASES[key];
  for (const group of groups) {
    for (const alias of aliases) {
      if (group[alias] !== undefined) return group[alias];
    }
  }
  const normalise = (value: unknown) =>
    readString(value)
      ?.toLowerCase()
      .replace(/[^a-z]/g, "");
  const wanted = aliases.map(normalise);
  // Sections may also arrive as a named list, either under `reports`/`data`
  // or as the payload root itself.
  const candidates = [
    ...groups.flatMap((group) => readArray(group.reports ?? group.data)),
    ...readArray(data),
  ];
  for (const item of candidates) {
    const entry = asRecord(item);
    const name = normalise(
      entry.key ?? entry.type ?? entry.name ?? entry.id ?? entry.report,
    );
    if (name && wanted.includes(name)) return item;
  }
  return undefined;
}

/** Maps `GET /admin/roles` into the roles used by the settings screen. */
function mapAdminRoles(payload: unknown): AdminRoleDefinition[] {
  const data = unwrapData<unknown>(payload) ?? payload;
  return readArray(data)
    .map(asRecord)
    .map((raw) => ({
      id: readString(raw.id) ?? "",
      name: readString(raw.name) ?? "",
      immutable: readBoolean(raw.immutable) ?? false,
      permissions: readStringList(raw.permissions).filter(Boolean),
    }))
    .filter((role) => role.name !== "");
}

/** Maps the `type`/`type_label` values from the audit logs API. */
function readAuditCategory(value: unknown): AuditEntry["category"] {
  const text =
    readString(value)
      ?.toLowerCase()
      .replace(/[_-]+/g, " ")
      .trim() ?? "";
  if (text.startsWith("fin")) return "Financial";
  if (text.startsWith("mem")) return "Members";
  if (text.startsWith("rol")) return "Roles";
  return "Access";
}

/** Maps `GET /admin/audit-logs` into a page of domain audit entries. */
function mapAuditLogPage(
  payload: unknown,
  query: AuditLogQuery,
): AuditLogPage {
  const data = unwrapData<unknown>(payload) ?? payload;
  const root = asRecord(data);
  // The API envelope carries pagination in its top-level `meta`, alongside
  // `data` (which is the array of log entries).
  const envelope = asRecord(payload);
  const source = Array.isArray(data)
    ? data
    : readArray(root.data ?? root.items ?? root.logs ?? root.audit_logs ?? data);
  const rows: AuditEntry[] = source.map(asRecord).map((item) => {
    const who = asRecord(item.who ?? item.user);
    return {
      id: readString(item.id) ?? "",
      at: readString(item.created_at, item.at, item.when) ?? "",
      actor:
        readPersonName(item.who ?? item.actor ?? item.user) ??
        readString(item.who_name, item.actor_name, item.user_name) ??
        "—",
      role:
        readString(who.role, who.role_label, item.role, item.actor_role) ?? "—",
      action: readString(item.action_label, item.description, item.action) ?? "—",
      entity: readString(item.record, item.entity, item.record_id) ?? "—",
      change: readString(item.change) ?? "—",
      category: readAuditCategory(item.type ?? item.type_label ?? item.category),
    };
  });
  const meta = asRecord(root.meta ?? envelope.meta ?? root.pagination);
  return {
    rows,
    meta: {
      current_page:
        readNumber(
          meta.current_page,
          asRecord(root.filters).current_page,
          query.page,
        ) ?? 1,
      per_page:
        readNumber(
          meta.per_page,
          asRecord(root.filters).per_page,
          query.per_page,
        ) ?? 15,
      last_page: readNumber(meta.last_page) ?? 1,
      total: readNumber(meta.total) ?? rows.length,
      counts:
        Object.keys(asRecord(meta.counts)).length > 0
          ? (asRecord(meta.counts) as Record<string, number>)
          : undefined,
    },
  };
}

function mapAdminReports(
  payload: unknown,
  query: AdminReportsQuery,
): AdminReports {
  const root = asRecord(unwrapData<unknown>(payload) ?? payload);
  // The reports endpoint uses 1-based calendar months; the projection helper
  // uses the 0-based index into MONTHS.
  const reportMonth =
    typeof query.month === "number" ? query.month - 1 : query.month;
  const reports = {} as Record<AdminReportKey, ReportResult>;
  for (const key of ADMIN_REPORT_KEYS) {
    const section = findReportSection(payload, key);
    // The live endpoint returns a single payload with `members`, not one named
    // section per report. Each table is a projection of those member rows;
    // keep the existing mapping for payloads that already carry a section.
    reports[key] =
      section !== undefined && readReportRows(section).length > 0
        ? mapReportResult(section, key)
        : mapPlatformReport(payload, key, query.year, reportMonth);
  }
  return {
    year:
      readNumber(root.year, root.report_year, asRecord(root.filters).year) ??
      query.year,
    month: query.month,
    eligibility: query.eligibility,
    reports,
  };
}

/** Normalises the status values used by the referrals dashboard. */
function readReferralStatus(value: unknown): ReferralStatus {
  const text = readString(value)
    ?.toLowerCase()
    .replace(/[_-]+/g, " ")
    .trim();
  if (!text) return "Not started";
  if (text.includes("sav") || text === "active") return "Saving";
  if (
    text.includes("pend") ||
    text.includes("new") ||
    text.includes("review")
  )
    return "Pending";
  if (text.includes("inact") || text.includes("suspend")) return "Inactive";
  return "Not started";
}

type ReferredMember = ReferralGroup["referred"][number];

function mapReferredMember(value: unknown): ReferredMember | null {
  const m = asRecord(value);
  const person = asRecord(m.member ?? m.user);
  const joined = [m.first_name, m.last_name]
    .filter((part): part is string => typeof part === "string" && !!part.trim())
    .join(" ")
    .trim();
  const name =
    readString(m.name, m.member_name, m.full_name, m.member) ??
    readPersonName(person) ??
    readString(joined);
  if (!name) return null;
  const date = readString(
    m.date,
    m.joined_at,
    m.joined_on,
    m.created_at,
    m.submitted_at,
    m.referred_at,
  );
  return {
    name,
    date: date ?? "",
    status: readReferralStatus(
      m.status ?? m.referral_status ?? m.month_status ?? m.st,
    ),
  };
}

const referrerOf = (m: Record<string, unknown>) =>
  readPersonName(
    m.referrer ?? m.referred_by ?? m.referredBy ?? m.referrer_name,
  ) ?? "";

/** Maps `GET /admin/referrals-dashboard` into the page's view model. */
function mapReferralDashboard(payload: unknown): ReferralDashboard {
  const root = asRecord(unwrapData<unknown>(payload) ?? payload);
  const flat = readArray(root.referred_members ?? root.referredMembers).map(
    asRecord,
  );
  const groups: ReferralGroup[] = [];

  for (const item of readArray(root.referrers).map(asRecord)) {
    const referrer = referrerOf(item) || readString(item.name) || "";
    if (!referrer) continue;
    const id = readString(
      item.id,
      item.referral_id,
      item.referrer_id,
      item.member_id,
      item.user_id,
    );
    const nested = readArray(
      item.referred_members ?? item.referredMembers ?? item.referred ?? item.members,
    ).map(asRecord);
    const source = nested.length ? nested : flat.filter((m) => referrerOf(m) === referrer);
    const referred = source
      .map(mapReferredMember)
      .filter((m): m is ReferredMember => m !== null);
    const memberStatusCount = (status: ReferralStatus) =>
      referred.filter((m) => m.status === status).length;
    const latest = readString(item.latest, item.latest_date, item.last_referred_at);
    groups.push({
      id,
      referrer,
      referred,
      total:
        readNumber(item.total_referred, item.referred_count, item.total) ??
        referred.length,
      saving:
        readNumber(item.saving_now, item.saving, item.savers) ??
        memberStatusCount("Saving"),
      pending:
        readNumber(item.pending, item.pending_count) ??
        memberStatusCount("Pending"),
      latest:
        latest ??
        referred
          .map((m) => m.date)
          .filter(Boolean)
          .sort()
          .pop(),
    });
  }

  // When only a flat member list is returned, build the groups from it.
  if (!groups.length && flat.length) {
    const byReferrer = new Map<string, ReferredMember[]>();
    for (const m of flat) {
      const referrer = referrerOf(m);
      if (!referrer) continue;
      const member = mapReferredMember(m);
      if (!member) continue;
      byReferrer.set(referrer, [...(byReferrer.get(referrer) ?? []), member]);
    }
    for (const [referrer, referred] of byReferrer) {
      groups.push({
        referrer,
        referred,
        total: referred.length,
        saving: referred.filter((m) => m.status === "Saving").length,
        pending: referred.filter((m) => m.status === "Pending").length,
        latest: referred
          .map((m) => m.date)
          .filter(Boolean)
          .sort()
          .pop(),
      });
    }
  }

  groups.sort(
    (a, b) => (b.total ?? b.referred.length) - (a.total ?? a.referred.length),
  );

  const all = groups.flatMap((g) => g.referred);
  const summary = asRecord(root.summary);
  const topRaw = summary.top_referrer ?? summary.topReferrer;
  const topRecord = asRecord(topRaw);
  return {
    summary: {
      totalReferred:
        readNumber(summary.total_referred, summary.totalReferred) ??
        all.filter((m) => m.status !== "Pending").length,
      savingNow:
        readNumber(summary.saving_now, summary.savingNow) ??
        all.filter((m) => m.status === "Saving").length,
      pending:
        readNumber(summary.pending, summary.pending_count) ??
        all.filter((m) => m.status === "Pending").length,
      topReferrer:
        readPersonName(topRaw) ??
        readPersonName(topRecord.referrer) ??
        readString(topRecord.referrer, topRecord.name) ??
        groups[0]?.referrer,
    },
    groups,
  };
}

const INTEREST_STATUS_VALUES: readonly InterestStatus[] = [
  "Not started",
  "Draft",
  "Submitted",
  "Pending approval",
  "Returned",
  "Approved",
  "Paid out",
];

function readInterestStatus(value: unknown): InterestStatus {
  const exact = INTEREST_STATUS_VALUES.find((status) => status === value);
  if (exact) return exact;
  const text = String(value ?? "")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .trim();
  if (!text) return "Not started";
  if (text.includes("not started") || text.includes("new") || text === "none") {
    return "Not started";
  }
  if (
    text.includes("paid") ||
    text.includes("disburs") ||
    text.includes("complete")
  ) {
    return "Paid out";
  }
  if (text.includes("return") || text.includes("reject")) return "Returned";
  if (text.includes("submit")) return "Submitted";
  if (text.includes("pending") || text.includes("awaiting"))
    return "Pending approval";
  if (text.includes("approv")) return "Approved";
  if (
    text.includes("draft") ||
    text.includes("progress") ||
    text.includes("active")
  ) {
    return "Draft";
  }
  return "Not started";
}

function readInterestRateMode(value: unknown): InterestRateMode {
  const text = String(value ?? "").toLowerCase();
  return text.includes("range") ||
    text.includes("band") ||
    text.includes("tier") ||
    text.includes("contrib")
    ? "Contribution ranges"
    : "Fixed rate";
}

function readInterestScope(value: unknown): InterestScope {
  const text = String(value ?? "").toLowerCase();
  return text.includes("selected") ||
    text.includes("specific") ||
    text.includes("manual") ||
    text.includes("custom")
    ? "Selected members"
    : "All members";
}

function readEligibility(value: unknown): boolean | undefined {
  const flag = readBoolean(value);
  if (flag === undefined) return undefined;
  const text = String(value ?? "").toLowerCase();
  if (text.includes("forfeit") || text.includes("ineligib")) return false;
  return flag;
}

function mapInterestBand(raw: unknown): InterestBand {
  const r = asRecord(raw);
  const minKobo =
    readApiKobo(r, [
      "minKobo",
      "min_kobo",
      "min",
      "min_contribution",
      "min_amount",
      "from_amount",
      "minimum",
      "from",
      "lower_bound",
    ]) ?? 0;
  const maxKobo =
    readApiKobo(r, [
      "maxKobo",
      "max_kobo",
      "max",
      "max_contribution",
      "max_amount",
      "to_amount",
      "maximum",
      "to",
      "upper_bound",
    ]) ?? null;
  return {
    minKobo,
    maxKobo: maxKobo != null && maxKobo > 0 ? maxKobo : null,
    rate: readNumber(r.rate, r.interest_rate, r.percentage) ?? 0,
  };
}

function mapInterestHistoryEntry(
  raw: unknown,
): [string, string, string] | null {
  if (Array.isArray(raw)) {
    return [String(raw[0] ?? ""), String(raw[1] ?? ""), String(raw[2] ?? "")];
  }
  const r = asRecord(raw);
  if (Object.keys(r).length === 0) return null;
  return [
    readString(r.at, r.created_at, r.date, r.timestamp) ?? "",
    readString(r.event, r.action, r.description, r.title) ?? "",
    readPersonName(r.actor ?? r.by ?? r.user) ??
      readString(r.actor_name, r.performed_by) ??
      "",
  ];
}

function mapInterestYearSummary(raw: unknown): InterestYearSummary {
  const r = asRecord(raw);
  const money = { ...asRecord(r.totals ?? r.summary), ...r };
  const bands = readArray(
    r.bands ?? r.contribution_ranges ?? r.ranges ?? r.tiers,
  ).map(mapInterestBand);
  const rateModeValue = r.rateMode ?? r.rate_mode ?? r.rate_type;
  const rateMode =
    rateModeValue == null
      ? bands.length > 0
        ? "Contribution ranges"
        : undefined
      : readInterestRateMode(rateModeValue);
  // The list endpoint exposes the checker through `reviewed_by` and the
  // approval timestamp on the completed `approve` stage, not as top-level
  // `checker` / `approved_at` fields.
  const approveStage = readArray(r.stages).find(
    (stage) => asRecord(stage).key === "approve",
  );
  const approvedAt =
    readString(
      approveStage &&
        readString(
          asRecord(approveStage).completed_at,
          asRecord(approveStage).completedAt,
        ),
      r.approvedAt,
      r.approved_at,
      r.approved_on,
      r.reviewed_at,
      r.reviewedAt,
    ) ?? undefined;
  const batchId =
    readString(r.batchId, r.batch_id) ??
    readString(asRecord(r.batch).id, asRecord(r.batch).batch_id);
  const summary: InterestYearSummary = {
    id:
      readString(r.id, r.config_id, r.interest_config_id, r.configuration_id) ??
      undefined,
    year: Math.trunc(
      readNumber(r.year, r.savings_year, r.config_year, r.interest_year) ?? 0,
    ),
    status: readInterestStatus(r.status ?? r.status_label ?? r.state),
    rate: readNumber(r.rate, r.interest_rate, r.percentage) ?? null,
    eligible: Math.trunc(
      readNumber(
        r.eligible,
        r.eligible_count,
        r.eligible_members,
        r.eligibleMembers,
      ) ?? 0,
    ),
    forfeited: Math.trunc(
      readNumber(
        r.forfeited,
        r.forfeited_count,
        r.forfeited_members,
        r.forfeitedMembers,
      ) ?? 0,
    ),
    contributionsKobo:
      readApiKobo(money, [
        "eligible_contributions_kobo",
        "eligibleContributionsKobo",
        "eligible_contributions",
        "contributionsKobo",
        "contributions_kobo",
        "total_contributions",
        "contributions_total",
        "contributions",
        "total_savings",
        "savings_kobo",
        "savings",
      ]) ?? 0,
    interestKobo:
      readApiKobo(money, [
        "interestKobo",
        "interest_kobo",
        "total_interest",
        "interest_total",
        "interest",
        "payout_kobo",
      ]) ?? 0,
  };
  if (rateMode) summary.rateMode = rateMode;
  const maker = readPersonName(r.maker ?? r.prepared_by ?? r.created_by);
  const checker = readPersonName(
    r.reviewed_by ?? r.reviewedBy ?? r.checker ?? r.approved_by ?? r.approver,
  );
  if (maker) summary.maker = maker;
  if (checker) summary.checker = checker;
  if (approvedAt) summary.approvedAt = approvedAt;
  if (batchId) summary.batchId = batchId;
  return summary;
}

/** Reads a list of stage keys, which may arrive as strings or `{ key }` records. */
function readStringList(...values: unknown[]): string[] {
  for (const value of values) {
    const items = Array.isArray(value)
      ? value
      : typeof value === "string" && value.trim()
        ? value.split(",")
        : [];
    if (items.length === 0) continue;
    const strings = items
      .map((item) =>
        readString(
          item,
          asRecord(item).key,
          asRecord(item).id,
          asRecord(item).name,
        ),
      )
      .filter((item): item is string => Boolean(item));
    if (strings.length > 0) return [...new Set(strings)];
  }
  return [];
}

function readInterestStageStatus(value: unknown): InterestStageStatus {
  const text = readString(value)?.toLowerCase() ?? "";
  if (["completed", "complete", "done", "approved"].includes(text))
    return "completed";
  if (["current", "active", "in_progress", "in-progress"].includes(text))
    return "current";
  return "pending";
}

function mapInterestStage(raw: unknown): InterestStage | null {
  const r = asRecord(raw);
  const key = readString(r.key, r.stage, r.stage_key, r.name);
  if (!key) return null;
  return {
    key,
    label: readString(r.label, r.title, r.name) ?? key,
    status: readInterestStageStatus(r.status ?? r.state),
    completedAt: readString(r.completed_at, r.completedAt) ?? null,
  };
}

function mapInterestWizardStage(
  raw: unknown,
  fallbackStep: number,
): InterestWizardStage | null {
  const stage = mapInterestStage(raw);
  if (!stage) return null;
  const r = asRecord(raw);
  return {
    ...stage,
    step: Math.trunc(
      readNumber(r.step, r.step_number, r.position) ?? fallbackStep,
    ),
  };
}

function mapInterestActor(raw: unknown): InterestActor | null {
  if (raw == null) return null;
  const name = readPersonName(raw);
  if (!name) return null;
  const r = asRecord(raw);
  return {
    id: readString(r.id, r.admin_id, r.user_id, r.member_id) ?? "",
    name,
  };
}

/**
 * Calculation endpoints echo the run's totals and configuration instead of the
 * workflow's own progress fields. Treat that shape as a finished `calculate`
 * milestone so the wizard advances from the response itself.
 */
function hasInterestCalculationResult(r: Record<string, unknown>): boolean {
  const hasTotal =
    r.total_interest != null ||
    r.interest_total != null ||
    r.totalInterest != null;
  const hasCounts = r.eligible != null || r.forfeited != null;
  const hasRunConfig =
    r.period != null || r.ranges != null || r.applies_to != null;
  return hasTotal && hasCounts && hasRunConfig;
}

/** Splits API ranges such as `2026-01-01 – 2026-11-30` into two dates. */
function readInterestPeriod(value: unknown): { start: string; end: string } {
  const text = readString(value) ?? "";
  if (!text) return { start: "", end: "" };
  const parts = text
    .split(/\s*(?:[–—―]|\bto\b|\s+-\s+)\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);
  return { start: parts[0] ?? "", end: parts[1] ?? "" };
}

function mapInterestWorkflow(raw: unknown, fallbackYear = 0): InterestWorkflow {
  const r = asRecord(raw);
  const summary = mapInterestYearSummary(raw);
  const bands = readArray(
    r.bands ?? r.contribution_ranges ?? r.ranges ?? r.tiers,
  ).map(mapInterestBand);
  const rateMode =
    summary.rateMode ??
    (bands.length > 0 ? "Contribution ranges" : "Fixed rate");
  const hasCalculationResult = hasInterestCalculationResult(r);
  const serverCompletedStages = readStringList(
    r.completed_stages,
    r.completedStages,
  );
  const completedStages = hasCalculationResult
    ? [...new Set([...serverCompletedStages, "calculate"])]
    : serverCompletedStages;
  const period = readInterestPeriod(
    r.period ?? r.period_range ?? r.calculation_period,
  );
  const stages = readArray(r.stages)
    .map(mapInterestStage)
    .filter((stage): stage is InterestStage => stage != null);
  const wizardStages = readArray(r.wizard_stages ?? r.wizardStages)
    .map((stage, i) => mapInterestWizardStage(stage, i + 1))
    .filter((stage): stage is InterestWizardStage => stage != null);
  const currentStage =
    readString(r.current_stage, r.currentStage) ??
    stages.find((stage) => stage.status === "current")?.key ??
    (hasCalculationResult ? "submit" : null);
  const statusLabel =
    readString(r.status_label, r.statusLabel) ?? summary.status;
  const numericDone = Math.trunc(readNumber(r.done, r.stages_done) ?? 0);
  // Some responses only expose the workflow status, so derive the milestone it
  // implies instead of reporting a started configuration as "Not started".
  const statusDone =
    summary.status === "Submitted" || summary.status === "Pending approval"
      ? 4
      : summary.status === "Approved"
        ? 5
        : summary.status === "Paid out"
          ? 8
          : 0;
  const numericStage = Math.trunc(
    readNumber(r.stage, r.stage_index) ??
      Math.min(8, Math.max(numericDone, statusDone) + 1),
  );
  const selectedMemberIds = readIdList(
    r.selectedMemberIds ?? r.selected_member_ids ?? r.selected_members,
  );
  const scopeValue = r.scope ?? r.member_scope ?? r.applies_to;
  const rejectReason = readString(
    r.rejectReason,
    r.reject_reason,
    r.return_reason,
    r.returnReason,
  );
  const workflow: InterestWorkflow = {
    ...summary,
    year: summary.year || fallbackYear,
    rateMode,
    closed:
      readBoolean(r.closed ?? r.is_closed ?? r.locked ?? r.read_only) ??
      summary.status === "Paid out",
    stage: Math.max(1, Math.min(8, numericStage)),
    done: Math.max(0, Math.min(8, Math.max(numericDone, statusDone))),
    start:
      readString(r.start, r.period_start, r.start_date, r.savings_start) ??
      period.start,
    end:
      readString(r.end, r.period_end, r.end_date, r.savings_end) ?? period.end,
    close:
      readString(r.close, r.close_date, r.deadline, r.contribution_close) ?? "",
    rounding:
      readString(r.rounding, r.rounding_mode, r.rounding_rule) ??
      "Nearest naira",
    bands,
    scope:
      scopeValue == null && selectedMemberIds.length > 0
        ? "Selected members"
        : readInterestScope(scopeValue),
    selectedMemberIds,
    excludedMemberIds: readIdList(
      r.excludedMemberIds ??
        r.excluded_member_ids ??
        r.excluded_members ??
        r.exclusions,
    ),
    calc:
      readBoolean(
        r.calc ??
          r.calculated ??
          r.has_calculations ??
          r.is_calculated ??
          r.calculation_run_at,
      ) ?? hasCalculationResult,
    note: readString(r.note, r.maker_note, r.remarks) ?? "",
    ...(rejectReason ? { rejectReason } : {}),
    notified:
      readBoolean(r.notified ?? r.is_notified ?? r.notification_sent) ?? false,
    history: readArray(r.history ?? r.events ?? r.activities ?? r.timeline)
      .map(mapInterestHistoryEntry)
      .filter((entry): entry is [string, string, string] => entry !== null),
    statusLabel,
    currentStage,
    completedStages,
    stages,
    ...(wizardStages.length ? { wizardStages } : {}),
    calculationRunAt:
      readString(r.calculation_run_at, r.calculationRunAt) ?? null,
    createdBy: mapInterestActor(r.created_by ?? r.createdBy),
    submittedBy: mapInterestActor(r.submitted_by ?? r.submittedBy),
    reviewedBy: mapInterestActor(r.reviewed_by ?? r.reviewedBy),
    submittedAt: readString(r.submitted_at, r.submittedAt) ?? null,
    reviewedAt: readString(r.reviewed_at, r.reviewedAt) ?? null,
  };
  const progress = interestWizardProgress(workflow);
  workflow.done = progress.done;
  workflow.stage = progress.stage;
  return workflow;
}

function mapInterestCalcRow(raw: unknown): InterestCalcRow {
  const r = asRecord(raw);
  const member = asRecord(r.member ?? r.user);
  const memberId =
    readString(r.memberId, r.member_id, member.member_id, member.id) ?? "";
  const contributionsKobo =
    readApiKobo({ ...asRecord(r.totals ?? r.summary), ...r }, [
      "contributionsKobo",
      "contributions_kobo",
      "total_contributions",
      "contributions",
      "savingsKobo",
      "savings_kobo",
      "savings",
    ]) ?? 0;
  const interestKobo =
    readApiKobo({ ...asRecord(r.totals ?? r.summary), ...r }, [
      "interestKobo",
      "interest_kobo",
      "interest",
      "interest_amount",
      "total_interest",
    ]) ?? 0;
  const reason = readString(
    r.reason,
    r.forfeiture_reason,
    r.ineligible_reason,
    r.note,
  );
  const eligible =
    readEligibility(r.eligible ?? r.is_eligible ?? r.eligibility ?? r.status) ??
    !reason;
  const rate = readNumber(
    r.rate,
    r.applied_rate,
    r.interest_rate,
    r.percentage,
  );
  return {
    memberId,
    memberName:
      readPersonName(r.memberName ?? r.member_name ?? r.name ?? member) ||
      memberId ||
      "—",
    contributionsKobo,
    sharePct:
      readNumber(
        r.sharePct,
        r.share_percent,
        r.share_pct,
        r.share,
        r.percentage,
      ) ?? 0,
    interestKobo,
    eligible,
    ...(reason ? { reason } : {}),
    ...(rate != null ? { rate } : {}),
  };
}

function mapInterestCalculationSummary(
  raw: unknown,
): InterestCalculationSummary {
  const r = asRecord(raw);
  return {
    eligible: Math.trunc(
      readNumber(r.eligible, r.eligible_count, r.eligible_members) ?? 0,
    ),
    forfeited: Math.trunc(
      readNumber(r.forfeited, r.forfeited_count, r.forfeited_members) ?? 0,
    ),
    eligibleContributionsKobo:
      readApiKobo(r, [
        "eligible_contributions_kobo",
        "eligibleContributionsKobo",
        "eligible_contributions",
        "contributionsKobo",
        "contributions_kobo",
        "contributions",
      ]) ?? 0,
    interestKobo:
      readApiKobo(r, [
        "interest_kobo",
        "interestKobo",
        "total_interest",
        "interest",
      ]) ?? 0,
  };
}

/** Reads GET /admin/interest/:interestConfigId/entries. */
function mapInterestEntriesPayload(
  payload: unknown,
): InterestCalculationEntries {
  const data = unwrapData<unknown>(payload);
  const record = asRecord(data);
  const rawEntries = Array.isArray(data)
    ? data
    : readArray(
        record.entries ??
          record.data ??
          record.rows ??
          record.preview ??
          record.calculations ??
          record.items ??
          record.members,
      );
  const entries = rawEntries.map(mapInterestCalcRow);
  const summary = mapInterestCalculationSummary(
    record.summary ?? record.totals ?? (Array.isArray(data) ? payload : data),
  );
  if (!summary.eligibleContributionsKobo && entries.length > 0) {
    summary.eligibleContributionsKobo = entries
      .filter((e) => e.eligible)
      .reduce((sum, e) => sum + e.contributionsKobo, 0);
  }
  return { summary, entries };
}

/** Reads `{ workflow, preview }` from whichever shape the API returns. */
function mapInterestDetail(
  payload: unknown,
  fallbackYear = 0,
): { workflow: InterestWorkflow; preview: InterestCalcRow[] } {
  const unwrapped = unwrapData<unknown>(payload);
  // Some endpoints return the configuration inside a one-item `data` array.
  const data = Array.isArray(unwrapped) ? (unwrapped[0] ?? null) : unwrapped;
  const record = asRecord(data);
  const workflowRaw =
    record.workflow ??
    record.interest ??
    record.configuration ??
    record.config ??
    data;
  const previewRaw =
    record.preview ??
    record.calculations ??
    record.calc_rows ??
    record.calculation_rows ??
    record.rows ??
    record.members;
  return {
    workflow: mapInterestWorkflow(workflowRaw, fallbackYear),
    preview: readArray(previewRaw).map(mapInterestCalcRow),
  };
}

/** Maps `GET /admin/interest/year/:year` into `ApiInterestYearDetails`. */
function mapInterestYearDetails(
  payload: unknown,
  fallbackYear = 0,
): ApiInterestYearDetails {
  const data = asRecord(unwrapData<unknown>(payload) ?? payload);
  const approval = asRecord(data.approval);
  const batchRaw = data.payout_batch ? asRecord(data.payout_batch) : null;
  const ranges = readArray(data.ranges ?? data.bands).map(mapInterestBand);
  const rateTypeRaw = readString(data.rate_type, data.rateMode)?.toLowerCase();
  const rateType: "fixed" | "range" =
    rateTypeRaw === "range" || ranges.length > 0 ? "range" : "fixed";

  const members: ApiInterestYearMemberRow[] = readArray(data.members).map(
    (item) => {
      const r = asRecord(item);
      const m = asRecord(r.member);
      const eligRaw = readString(
        r.eligibility,
        r.eligibility_label,
      )?.toLowerCase();
      const eligibility: "Eligible" | "Forfeited" =
        eligRaw === "forfeited" ? "Forfeited" : "Eligible";
      const savingsKobo =
        readApiKobo(r, ["savings_amount", "savings", "contributions"]) ?? 0;
      const interestKobo =
        readApiKobo(r, ["interest_amount", "interest"]) ?? 0;
      const totalPayoutKobo =
        r.total_payout == null
          ? null
          : (readApiKobo(r, ["total_payout", "total"]) ??
            savingsKobo + interestKobo);

      return {
        id: readString(r.id) ?? "",
        memberId: readString(m.id, r.member_id) ?? "",
        memberCode:
          readString(m.member_id, m.code, r.member_code, m.id) ?? "",
        memberName:
          readString(m.name, m.full_name, r.member_name) ?? "—",
        savingsKobo,
        interestKobo,
        totalPayoutKobo,
        eligibility,
        eligibilityLabel:
          readString(r.eligibility_label) ?? eligibility,
        forfeitureReason: readString(r.forfeiture_reason, r.reason) ?? null,
        payoutId: readString(r.payout_id) ?? null,
        payoutStatus: readString(r.payout_status) ?? null,
        payoutStatusLabel: readString(r.payout_status_label) ?? null,
        failureReason: readString(r.failure_reason) ?? null,
      };
    },
  );

  return {
    interestConfigId:
      readString(data.interest_config_id, data.id) ?? "",
    year: Math.trunc(readNumber(data.year) ?? fallbackYear),
    status: readString(data.status) ?? "approved",
    statusLabel: readString(data.status_label, data.status) ?? "Approved",
    rateType,
    rate: readNumber(data.rate) ?? null,
    ranges,
    proportionalBasis: readBoolean(data.proportional_basis) ?? true,
    eligibleMembers: Math.trunc(
      readNumber(data.eligible_members, data.eligible) ?? 0,
    ),
    forfeitedMembers: Math.trunc(
      readNumber(data.forfeited_members, data.forfeited) ?? 0,
    ),
    eligibleContributionsKobo:
      readApiKobo(data, ["eligible_contributions", "contributions"]) ?? 0,
    totalInterestKobo:
      readApiKobo(data, ["total_interest", "interest"]) ?? 0,
    paidOutKobo: readApiKobo(data, ["paid_out"]) ?? 0,
    approval: {
      preparedBy:
        readPersonName(approval.prepared_by ?? data.created_by ?? data.maker) ??
        "—",
      approvedBy:
        readPersonName(
          approval.approved_by ?? data.reviewed_by ?? data.checker,
        ) ?? "—",
      approvedAt:
        readString(approval.approved_at, data.reviewed_at, data.approved_at) ??
        null,
    },
    payoutBatch: batchRaw
      ? {
          batchCode: readString(batchRaw.batch_code, batchRaw.id) ?? null,
          status: readString(batchRaw.status) ?? null,
          statusLabel: readString(batchRaw.status_label) ?? null,
          membersCount: Math.trunc(readNumber(batchRaw.members_count) ?? 0),
          totalPayoutKobo:
            readApiKobo(batchRaw, ["total_payout", "total"]) ?? 0,
          paidCount: Math.trunc(readNumber(batchRaw.paid_count) ?? 0),
          failedCount: Math.trunc(readNumber(batchRaw.failed_count) ?? 0),
          pendingCount: Math.trunc(readNumber(batchRaw.pending_count) ?? 0),
        }
      : null,
    members,
  };
}

/** Reads a workflow from an envelope, a `{ workflow }` wrapper or a bare payload. */
function readInterestWorkflow(payload: unknown, fallbackYear = 0) {
  const unwrapped = unwrapData<unknown>(payload);
  const data = Array.isArray(unwrapped) ? (unwrapped[0] ?? null) : unwrapped;
  const record = asRecord(data);
  const workflowRaw =
    record.workflow ?? record.interest ?? record.configuration ?? data;
  return mapInterestWorkflow(workflowRaw, fallbackYear);
}

function readPayoutBatchStatus(value: unknown): PayoutBatchStatus {
  const text = String(value ?? "")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .trim();
  if (
    text.includes("await") ||
    text.includes("pending") ||
    text.includes("submit")
  )
    return "Awaiting approval";
  if (text.includes("return") || text.includes("reject"))
    return "Returned to maker";
  if (text.includes("partial")) return "Partial";
  if (text.includes("process") || text.includes("disburs")) return "Processing";
  if (text.includes("complete") || text.includes("paid")) return "Completed";
  if (text.includes("approv")) return "Approved";
  return "Awaiting approval";
}

function readPayoutRowStatus(value: unknown): PayoutRowStatus {
  const text = String(value ?? "")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .trim();
  if (text.includes("manual")) return "Paid manually";
  if (text.includes("retry") || text.includes("retrying")) return "Retrying";
  if (text.includes("fail") || text.includes("declin")) return "Failed";
  if (
    text.includes("paid") ||
    text.includes("success") ||
    text.includes("complete")
  ) {
    return "Paid";
  }
  return "Pending";
}

function mapPayoutRow(raw: unknown): PayoutRow {
  const r = asRecord(raw);
  const member = asRecord(r.member ?? r.user);
  const memberId =
    readString(r.memberId, r.member_id, member.member_id, member.id) ?? "";
  const money = { ...asRecord(r.totals ?? r.summary), ...r };
  const savingsKobo =
    readApiKobo(money, [
      "savingsKobo",
      "savings_kobo",
      "savings",
      "savings_amount",
      "contributionsKobo",
      "contributions_kobo",
      "contributions",
    ]) ?? 0;
  const interestKobo =
    readApiKobo(money, [
      "interestKobo",
      "interest_kobo",
      "interest",
      "interest_amount",
    ]) ?? 0;
  const totalKobo =
    readApiKobo(money, [
      "totalKobo",
      "total_kobo",
      "total",
      "total_payout",
      "amount",
    ]) ?? savingsKobo + interestKobo;
  const account =
    readString(
      r.account,
      r.payout_account_snapshot,
      r.account_number,
      r.accountNumber,
      r.destination,
      r.bank_account,
    ) ??
    [
      readString(r.bank, r.bank_name, member.bank_name),
      readString(r.account_number, r.accountNumber, member.account_number),
    ]
      .filter(Boolean)
      .join(" ");
  const reason = readString(r.reason, r.failure_reason, r.failureReason);
  const rowId = readString(r.id, r.payout_id, r.payoutId);
  return {
    ...(rowId ? { id: rowId } : {}),
    memberId,
    memberName:
      readPersonName(r.memberName ?? r.member_name ?? r.name ?? member) ||
      memberId ||
      "—",
    savingsKobo,
    interestKobo,
    totalKobo,
    account,
    status: readPayoutRowStatus(r.status ?? r.status_label),
    ...(reason ? { reason } : {}),
    reference:
      readString(r.reference, r.gateway_reference, r.gatewayReference, r.id) ??
      "",
    ...(readString(r.proof, r.proof_reference, r.proof_url, r.receipt)
      ? {
          proof: readString(r.proof, r.proof_reference, r.proof_url, r.receipt),
        }
      : {}),
  };
}

function mapPayoutBatch(raw: unknown): PayoutBatch {
  const r = asRecord(raw);
  const money = { ...asRecord(r.totals ?? r.summary), ...r };
  const rows = readArray(r.rows ?? r.payouts ?? r.recipients ?? r.items).map(
    mapPayoutRow,
  );
  const firstRow = asRecord(
    readArray(r.rows ?? r.payouts ?? r.recipients ?? r.items)[0],
  );
  const checker = readPersonName(r.checker ?? r.approved_by ?? r.approver);
  const returnReason = readString(
    r.returnReason,
    r.return_reason,
    r.rejectReason,
    r.reject_reason,
  );
  const interestConfigId = readString(
    r.interestConfigId,
    r.interest_config_id,
    r.config_id,
    r.configuration_id,
    asRecord(r.interest_config).id,
    asRecord(r.interestConfiguration).id,
    firstRow.interest_config_id,
    firstRow.interestConfigId,
  );
  const id =
    readString(
      r.id,
      r.batch_id,
      r.batchId,
      r.reference,
      interestConfigId,
    ) ?? "";
  const batchCode = readString(
    r.batch_code,
    r.batchCode,
    r.code,
    firstRow.batch_code,
    firstRow.batchCode,
  );
  return {
    id,
    ...(batchCode ? { batchCode } : {}),
    ...(interestConfigId ? { interestConfigId } : {}),
    year: Math.trunc(readNumber(r.year, r.savings_year) ?? 0),
    month: readString(r.month, r.month_name, r.period, r.disbursement) ?? "",
    status: readPayoutBatchStatus(r.status ?? r.status_label),
    count: Math.trunc(
      readNumber(
        r.count,
        r.members_in_batch,
        r.total_members,
        r.members_count,
      ) ?? rows.length,
    ),
    savingsKobo:
      readApiKobo(money, [
        "savingsKobo",
        "savings_kobo",
        "total_savings",
        "savings",
        "contributionsKobo",
        "contributions_kobo",
        "contributions",
      ]) ?? 0,
    interestKobo:
      readApiKobo(money, [
        "interestKobo",
        "interest_kobo",
        "total_interest",
        "interest",
      ]) ?? 0,
    maker: readPersonName(r.maker ?? r.prepared_by ?? r.created_by) ?? "",
    ...(checker ? { checker } : {}),
    createdAt: readString(r.createdAt, r.created_at, r.date) ?? "",
    ...(returnReason ? { returnReason } : {}),
    rows,
    history: readArray(r.history ?? r.events ?? r.activities ?? r.timeline)
      .map(mapInterestHistoryEntry)
      .filter((entry): entry is [string, string, string] => entry !== null),
  };
}

function readPayoutBatchPayload(payload: unknown): PayoutBatch {
  const data = unwrapData<unknown>(payload);
  const record = asRecord(data);
  return mapPayoutBatch(
    record.batch ?? record.payout ?? record.payout_batch ?? data,
  );
}

function formatReportDate(value?: string, fallback = "—"): string {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
}

/** Reads a naira amount from the API, preferring a server-formatted string. */
function readReportMoney(
  record: Record<string, unknown>,
  keys: string[],
  amount?: number,
): string {
  const formatted = readString(
    ...keys.map((key) => record[`${key}_formatted`]),
  );
  // The prototype's N() renders whole naira; sample API values carry a trailing .00.
  if (formatted) return formatted.replace(/\.00$/, "");
  const raw =
    amount ?? readNumber(...keys.map((key) => record[key])) ?? undefined;
  return raw == null ? "—" : formatNaira(naira(raw));
}

/**
 * GET /admin/reports returns one platform payload (summary + filtered members).
 * Each prototype report is a different projection of those member rows.
 */
function mapPlatformReport(
  payload: unknown,
  kind: ReportKind,
  year: number,
  month?: number | "all",
): ReportResult {
  const data = asRecord(unwrapData<unknown>(payload));
  const filters = asRecord(data.filters);
  const members = readArray(data.members ?? data.rows).map(asRecord);
  const reportYear = Math.trunc(readNumber(filters.year) ?? year);
  const rawFilterMonth = readNumber(filters.month);
  const filterMonthIndex =
    rawFilterMonth != null && rawFilterMonth >= 1 && rawFilterMonth <= 12
      ? Math.trunc(rawFilterMonth) - 1
      : -1;
  const monthIndex =
    month !== undefined && month !== "all" ? month : filterMonthIndex;
  const monthName =
    monthIndex >= 0 && monthIndex < MONTHS.length
      ? MONTHS[monthIndex]
      : (readString(filters.month_name) ?? "");
  const period = monthName ? `${monthName} ${reportYear}` : String(reportYear);

  const memberId = (m: Record<string, unknown>) =>
    readString(
      m.member_id,
      m.memberId,
      asRecord(m.member).member_id,
      asRecord(m.member).id,
    ) ??
    readString(m.id) ??
    "—";
  const memberName = (m: Record<string, unknown>) =>
    readPersonName(m.member ?? m.name ?? m.member_name ?? m.user) ?? "—";
  const monthStatus = (m: Record<string, unknown>) => {
    const value = readString(m.month_status, m.status_label, m.status) ?? "";
    return value ? value.charAt(0).toUpperCase() + value.slice(1) : "—";
  };
  const eligibility = (m: Record<string, unknown>) => {
    const value =
      readString(m.interest) ??
      readString(m.interest_status, m.eligibility) ??
      "";
    return value ? value.charAt(0).toUpperCase() + value.slice(1) : "—";
  };
  const reason = (m: Record<string, unknown>) =>
    readString(m.forfeiture_reason, m.forfeit_reason, m.reason) ?? "—";
  const monthsSaved = (m: Record<string, unknown>) =>
    readString(m.months_saved_label) ??
    (readNumber(m.months_saved, m.monthsPaid) != null
      ? `${Math.trunc(readNumber(m.months_saved, m.monthsPaid) ?? 0)} of ${Math.trunc(readNumber(m.total_months, 11) ?? 11)}`
      : "—");
  const savedKeys = [
    "total_saved",
    "saved_amount",
    "savings_amount",
    "savings",
    "contributions",
  ];
  const saved = (m: Record<string, unknown>) => readReportMoney(m, savedKeys);
  const savedAmount = (m: Record<string, unknown>) =>
    readNumber(...savedKeys.map((key) => m[key]));
  const chargeKeys = [
    "platform_charge",
    "platform_charge_amount",
    "charge",
    "fee",
  ];
  const chargeAmount = (m: Record<string, unknown>) =>
    readNumber(...chargeKeys.map((key) => m[key]));
  const interestKeys = [
    "interest_amount",
    "interest_earned",
    "interest_payable",
    "interest_value",
  ];
  const payoutKeys = [
    "total_payout",
    "payout_amount",
    "payout_total",
    "total_paid",
  ];

  switch (kind) {
    case "eligibility":
      return {
        headers: ["Member ID", "Member", "Eligibility", "Reason"],
        rows: members.map((m) => [
          memberId(m),
          memberName(m),
          eligibility(m),
          reason(m),
        ]),
      };
    case "charges":
      return {
        headers: [
          "Date",
          "Member",
          "Contribution",
          "Platform charge",
          "Total paid",
          "Status",
        ],
        rows: members.map((m) => {
          const contribution = savedAmount(m);
          const charge = chargeAmount(m);
          const total =
            readNumber(m.total_paid, m.total_paid_amount, m.total) ??
            (contribution != null && charge != null
              ? contribution + charge
              : undefined);
          return [
            formatReportDate(
              readString(m.paid_at, m.paid_on, m.date, m.created_at),
              period,
            ),
            memberName(m),
            saved(m),
            readReportMoney(m, chargeKeys),
            readReportMoney(m, [...payoutKeys, "total"], total),
            monthStatus(m),
          ];
        }),
      };
    case "payout":
      return {
        headers: [
          "Member ID",
          "Member",
          "Savings",
          "Interest",
          "Payout",
          "Status",
        ],
        rows: members.map((m) => [
          memberId(m),
          memberName(m),
          saved(m),
          readReportMoney(m, interestKeys),
          readReportMoney(m, payoutKeys),
          monthStatus(m),
        ]),
      };
    case "late":
      return {
        headers: ["Member ID", "Member", "For", "Paid on", "Impact"],
        rows: members.map((m) => [
          memberId(m),
          memberName(m),
          period,
          formatReportDate(
            readString(m.paid_at, m.paid_on, m.date, m.created_at),
            "—",
          ),
          reason(m),
        ]),
      };
    case "savings":
      return {
        headers: [
          "Member ID",
          "Member",
          "Monthly target",
          "Months saved",
          "Saved",
          "September",
        ],
        rows: members.map((m) => [
          memberId(m),
          memberName(m),
          readReportMoney(m, ["monthly_target", "target_amount", "baseline"]),
          monthsSaved(m),
          saved(m),
          monthStatus(m),
        ]),
      };
    case "compliance":
    default:
      return {
        headers: ["Member ID", "Member", "Month", "Status"],
        rows: members.map((m) => [
          memberId(m),
          memberName(m),
          period,
          monthStatus(m),
        ]),
      };
  }
}

/** Raw shape of the login response data from the API. */
interface LoginApiData {
  user: ApiLoginUser;
  token?: string;
  access_token?: string;
}

/** The signed-in user object returned by POST /auth/login. */
interface ApiLoginUser {
  id: string;
  member_id: string | null;
  first_name: string;
  last_name: string;
  full_name?: string | null;
  dob?: string | null;
  gender?: string | null;
  email: string;
  phone?: string | null;
  state_of_residence?: string | null;
  residential_address?: string | null;
  how_heard_about_us?: string | null;
  referred_by?: ApiMember["referred_by"] | null;
  next_of_kin?: {
    name: string | null;
    relationship: string | null;
    phone: string | null;
  } | null;
  user_type: string;
  status: string;
  email_verified_at?: string | null;
  roles?: string[];
  permissions?: string[];
  created_at?: string | null;
  is_profile_complete?: boolean;
}

/** Maps the snake_case API user to the camelCase domain shape stored in context. */
function mapApiLoginUser(u: ApiLoginUser): unknown {
  const roles = u.roles ?? [];
  const isAdmin =
    u.user_type === "staff" ||
    u.user_type === "admin" ||
    roles.some((r) =>
      ["super-admin", "administrator", "Administrator", "SuperAdmin"].includes(
        r,
      ),
    );
  if (isAdmin) {
    const role: AdminRole = roles.some(
      (r) => r === "super-admin" || r === "SuperAdmin",
    )
      ? "SuperAdmin"
      : "Administrator";
    // Build the domain object explicitly. Spreading the API payload here would
    // store both snake_case and camelCase copies of the same field.
    const status = (u.status ?? "").toLowerCase();
    return {
      kind: "admin",
      id: u.id,
      name: u.full_name ?? `${u.first_name} ${u.last_name}`,
      email: u.email,
      role,
      status:
        status === "invited"
          ? "Invited"
          : status === "deactivated"
            ? "Deactivated"
            : "Active",
    };
  }
  return {
    kind: "member",
    id: u.member_id ?? u.id,
    firstName: u.first_name,
    lastName: u.last_name,
    gender: "Female" as const,
    dateOfBirth: u.dob ?? "",
    email: u.email,
    phone: u.phone ?? "",
    stateOfResidence: u.state_of_residence ?? "",
    address: u.residential_address ?? "",
    nextOfKin: {
      name: u.next_of_kin?.name ?? "",
      relationship: u.next_of_kin?.relationship ?? "",
      phone: u.next_of_kin?.phone ?? "",
    },
    status:
      (u.status ?? "").toLowerCase() === "active" ? "Active" : "Suspended",
    // joinedOn is the account's join date, not the member's date of birth.
    joinedOn: u.created_at?.slice(0, 10) ?? u.dob ?? "",
    referredBy: formatReferrer(u.referred_by),
    community: "Locked" as const,
    onboarding: "PayoutAccount" as const,
    isProfileComplete: Boolean(u.is_profile_complete),
  };
}

/** Builds a typed Session from the mapped user object. */
function buildLoginSession(user: unknown): Session {
  const u = user as { kind: string };
  if (u.kind === "admin") return { kind: "admin", admin: user as AdminUser };
  return { kind: "member", member: user as Member };
}

export class HttpAuthRepository implements AuthRepository {
  constructor(
    private readonly http: HttpClient,
    private readonly onToken: (t: string | null) => void,
  ) {}

  async login(identifier: string, password: string) {
    let envelope: ApiEnvelope<LoginApiData>;
    try {
      envelope = await this.http.post<ApiEnvelope<LoginApiData>>(
        "/auth/login",
        { login: identifier, password },
      );
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.errors.code?.includes("account_not_active")
      ) {
        // The code is the same for every status; only the message says which one.
        const message =
          readString(asRecord(error.payload).message) ??
          "Your account is not available. Please contact support.";
        throw new AccountNotActiveError(
          message,
          /complete your registration|verify your email/i.test(message),
        );
      }
      rethrowWithFieldErrors(error);
    }
    const data = envelope.data!;
    const apiUser = data.user;
    const rawStatus = (apiUser.status ?? "").toLowerCase();
    if (rawStatus === "suspended" || rawStatus === "deactivated") {
      this.onToken(null);
      throw new UnauthorizedError(
        "Your account has been suspended. Please contact support for assistance.",
      );
    }

    const token = data.token ?? data.access_token ?? "";
    this.onToken(token);

    // An old unfinished registration must not replace this session later.
    try {
      localStorage.removeItem(REGISTRATION_PROGRESS_KEY);
    } catch {
      // Storage is unavailable, so nothing was saved.
    }

    const mappedUser = mapApiLoginUser(apiUser);
    const session = buildLoginSession(mappedUser);
    // `user` stays in the API's snake_case shape for persistence; `session` is
    // the mapped domain object the rest of the app consumes.
    return { session, token, user: apiUser };
  }

  async logout() {
    try {
      await this.http.post("/auth/logout");
    } finally {
      this.onToken?.(null);
    }
  }
  async requestPasswordReset(email: string): Promise<string | void> {
    const payload = await this.http.post<ApiEnvelope<null> | { message?: string }>(
      "/auth/forgot-password",
      { email: email.trim() },
    );
    const msg =
      payload && typeof payload === "object" && "message" in payload
        ? payload.message
        : undefined;
    return typeof msg === "string" && msg.trim() ? msg.trim() : undefined;
  }
  async resetPassword(input: {
    token: string;
    email: string;
    password: string;
    passwordConfirmation: string;
  }): Promise<string | void> {
    const payload = await this.http.post<ApiEnvelope<unknown> | { message?: string }>(
      "/auth/reset-password",
      {
        token: input.token,
        email: input.email.trim(),
        password: input.password,
        password_confirmation: input.passwordConfirmation,
      },
    );
    const msg =
      payload && typeof payload === "object" && "message" in payload
        ? payload.message
        : undefined;
    return typeof msg === "string" && msg.trim() ? msg.trim() : undefined;
  }
  async changePassword(input: {
    currentPassword: string;
    password: string;
    passwordConfirmation: string;
  }): Promise<string | void> {
    const payload = await this.http.put<
      ApiEnvelope<unknown> | { message?: string }
    >("/profile/password", {
      current_password: input.currentPassword,
      password: input.password,
      password_confirmation: input.passwordConfirmation,
    });
    const msg =
      payload && typeof payload === "object" && "message" in payload
        ? payload.message
        : undefined;
    return typeof msg === "string" && msg.trim() ? msg.trim() : undefined;
  }
  async updateProfile(input: {
    stateOfResidence: string;
    residentialAddress: string;
    nextOfKinName: string;
    relationship?: string;
    nextOfKinPhone: string;
  }): Promise<string | void> {
    const payload = await this.http.patch<
      ApiEnvelope<unknown> | { message?: string }
    >("/auth/profile", {
      state_of_residence: input.stateOfResidence,
      residential_address: input.residentialAddress,
      next_of_kin_name: input.nextOfKinName,
      ...(input.relationship ? { relationship: input.relationship } : {}),
      next_of_kin_phone: input.nextOfKinPhone,
    });
    const msg =
      payload && typeof payload === "object" && "message" in payload
        ? payload.message
        : undefined;
    return typeof msg === "string" && msg.trim() ? msg.trim() : undefined;
  }
}

interface ApiNextOfKin {
  name: string;
  relationship: string;
  phone: string;
}
interface ApiRegUser {
  id: string;
  member_id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  status: string;
  next_of_kin?: ApiNextOfKin;
}
interface ApiVerification {
  expires_at: string;
  resend_available_in_seconds: number;
}
interface RegisterApiData {
  user: ApiRegUser;
  verification?: ApiVerification;
}
interface VerifyEmailApiData {
  token?: string;
  access_token?: string;
  expires_at?: string | null;
}

/** Lets a member who closed the tab after verifying their email carry on where they stopped. */
const REGISTRATION_PROGRESS_KEY = "iwh.registration";
interface RegistrationProgress {
  email: string;
  token: string;
  expiresAt: string;
}

export class HttpRegistrationRepository implements RegistrationRepository {
  constructor(
    private readonly http: HttpClient,
    private readonly onToken: (t: string | null) => void,
  ) {}

  async start(details: RegistrationDetails): Promise<RegistrationStarted> {
    // Normalise phone: convert leading 0 to +234 (e.g. 08031234567 → +2348031234567)
    const phone = details.phone.startsWith("0")
      ? `+234${details.phone.slice(1)}`
      : details.phone;
    try {
      const envelope = await this.http.post<ApiEnvelope<RegisterApiData>>(
        "/auth/member/register",
        {
          first_name: details.firstName,
          last_name: details.lastName,
          dob: details.dateOfBirth,
          gender: "female",
          email: details.email,
          phone,
          state_of_residence: details.stateOfResidence,
          residential_address: details.address,
          how_heard_about_us: details.heardAboutUs,
          referred_by: details.referredBy || undefined,
        },
      );
      const data = envelope.data;
      return {
        emailSent: true,
        message: envelope.message,
        user: data?.user
          ? {
              id: data.user.id,
              memberId: data.user.member_id,
              firstName: data.user.first_name,
              lastName: data.user.last_name,
              email: data.user.email,
              phone: data.user.phone,
              status: data.user.status,
            }
          : undefined,
        verification: data?.verification
          ? {
              expiresAt: data.verification.expires_at,
              resendAvailableInSeconds:
                data.verification.resend_available_in_seconds,
            }
          : undefined,
      };
    } catch (error) {
      rethrowWithFieldErrors(error);
    }
  }

  async resendEmailCode(email: string): Promise<RegistrationStarted> {
    try {
      const envelope = await this.http.post<ApiEnvelope<RegisterApiData>>(
        "/auth/member/register/resend-code",
        { email },
      );
      // The API words its reply the same either way; `data` is only filled when a code went out.
      if (!envelope.data) {
        return {
          emailSent: false,
          message:
            "No code was sent, because there is no unfinished registration for this email.",
        };
      }
      const verification = envelope.data.verification;
      return {
        emailSent: true,
        message: envelope.message,
        verification: verification
          ? {
              expiresAt: verification.expires_at,
              resendAvailableInSeconds:
                verification.resend_available_in_seconds,
            }
          : undefined,
      };
    } catch (error) {
      rethrowWithFieldErrors(error);
    }
  }

  async verifyEmailCode(email: string, code: string): Promise<boolean> {
    try {
      const envelope = await this.http.post<ApiEnvelope<VerifyEmailApiData>>(
        "/auth/member/register/verify-email",
        { email, code },
      );
      const token = envelope.data?.token ?? envelope.data?.access_token;
      if (token) {
        this.onToken(token);
        if (envelope.data?.expires_at) {
          this.saveProgress({
            email,
            token,
            expiresAt: envelope.data.expires_at,
          });
        }
      }
      return envelope.success;
    } catch (error) {
      rethrowWithFieldErrors(error);
    }
  }

  private saveProgress(progress: RegistrationProgress): void {
    try {
      localStorage.setItem(REGISTRATION_PROGRESS_KEY, JSON.stringify(progress));
    } catch {
      // Storage is unavailable: registration still works, it just can't be resumed.
    }
  }

  private clearProgress(): void {
    try {
      localStorage.removeItem(REGISTRATION_PROGRESS_KEY);
    } catch {
      // Nothing was stored.
    }
  }

  resumeProgress(): string | null {
    try {
      const raw = localStorage.getItem(REGISTRATION_PROGRESS_KEY);
      if (!raw) return null;
      const saved = JSON.parse(raw) as Partial<RegistrationProgress>;
      if (
        saved.email &&
        saved.token &&
        saved.expiresAt &&
        new Date(saved.expiresAt).getTime() > Date.now()
      ) {
        this.onToken(saved.token);
        return saved.email;
      }
    } catch {
      // Unreadable progress is treated the same as none.
    }
    this.clearProgress();
    return null;
  }

  async confirmProgress(): Promise<boolean> {
    try {
      await this.http.get("/auth/me");
    } catch (error) {
      // Finishing or re-verifying cancels the token, which the API answers with 401.
      // A usable one gets 403, because the account isn't active yet. Anything else
      // (offline, server error) proves nothing, so the member may carry on.
      if (error instanceof ApiError && error.status === 401) {
        this.discardProgress();
        return false;
      }
    }
    return true;
  }

  discardProgress(): void {
    this.clearProgress();
    this.onToken(null);
  }

  async submit(r: NewRegistration): Promise<Registration> {
    try {
      const payload = await this.http.post<ApiEnvelope<unknown> | unknown>(
        "/auth/member/register/complete",
        {
          // Blank when the member resumed with a code instead of filling in step 1;
          // the API already holds the names from the original registration.
          first_name: r.firstName || undefined,
          last_name: r.lastName || undefined,
          next_of_kin_name: r.nextOfKin.name,
          relationship: r.nextOfKin.relationship,
          next_of_kin_phone: r.nextOfKin.phone,
          password: r.password,
          password_confirmation: r.password,
        },
      );
      const data = asRecord(unwrapData<unknown>(payload));
      const user = asRecord(data.user ?? data.member ?? data.registration ?? data);
      const apiNextOfKin = asRecord(user.next_of_kin ?? user.nextOfKin);
      const submittedAt =
        readString(
          user.submitted_at,
          user.submittedAt,
          user.created_at,
          user.createdAt,
          data.submitted_at,
          data.created_at,
        ) ?? new Date().toISOString();
      this.discardProgress();
      return {
        id: readString(user.id, data.id) ?? `REG-${Date.now()}`,
        firstName:
          readString(user.first_name, user.firstName) || r.firstName,
        lastName:
          readString(user.last_name, user.lastName) || r.lastName,
        gender: "Female",
        dateOfBirth: readString(user.dob, user.dateOfBirth) || r.dateOfBirth,
        email: readString(user.email) || r.email,
        phone: readString(user.phone) || r.phone,
        stateOfResidence:
          readString(user.state_of_residence, user.stateOfResidence) ||
          r.stateOfResidence,
        address:
          readString(user.residential_address, user.address) || r.address,
        heardAboutUs:
          readString(user.how_heard_about_us, user.heardAboutUs) ||
          r.heardAboutUs,
        referredBy:
          formatReferrer(user.referred_by ?? user.referredBy) ||
          formatReferrer(r.referredBy) ||
          undefined,
        nextOfKin: {
          name: readString(apiNextOfKin.name) || r.nextOfKin.name,
          relationship:
            readString(apiNextOfKin.relationship) || r.nextOfKin.relationship,
          phone: readString(apiNextOfKin.phone) || r.nextOfKin.phone,
        },
        submittedAt,
        status: "New",
        memberId: readString(user.member_id, user.memberId) || undefined,
      };
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        this.discardProgress();
        throw new UnauthorizedError(
          "Your email verification expired. Please verify your email again to finish registering.",
        );
      }
      rethrowWithFieldErrors(error);
    }
  }
}
/** Bank record returned by GET /payout-account/banks. */
interface ApiBank {
  name: string;
  code: string;
  active?: boolean;
  is_deleted?: boolean;
}

/** Payout account record returned by GET/POST /payout-account. */
interface ApiPayoutAccount {
  bank_code?: string | null;
  bank_name?: string | null;
  account_number?: string | null;
  account_number_masked?: string | null;
  account_number_last_four?: string | null;
  account_name?: string | null;
  verified_at?: string | null;
}

export class HttpPayoutAccountRepository implements PayoutAccountRepository {
  constructor(private readonly http: HttpClient) {}
  async getPayoutAccount(_id: string): Promise<PayoutAccount | null> {
    try {
      const payload = await this.http.get<unknown>("/payout-account");
      const unwrapped = unwrapData<unknown>(payload);
      const first = Array.isArray(unwrapped) ? unwrapped[0] : unwrapped;
      const root = asRecord(first);
      const nested =
        root.payout_account ??
        root.payoutAccount ??
        root.account ??
        root.bank_account ??
        root;
      const rec = asRecord(nested);
      const bankObj = asRecord(rec.bank);
      const bankName =
        readString(rec.bank_name, rec.bankName, bankObj.name) ?? "";
      const bankCode =
        readString(rec.bank_code, rec.bankCode, bankObj.code) ?? "";
      const rawNumber =
        readString(
          rec.account_number,
          rec.accountNumber,
          rec.account_number_masked,
          rec.masked_account_number,
          rec.account_number_last_four,
          rec.last_four,
          rec.last4,
        ) ?? "";
      const lastFour =
        readString(
          rec.account_number_last_four,
          rec.last_four,
          rec.last4,
        ) ??
        (rawNumber.replace(/[^\d]/g, "").slice(-4) || rawNumber.slice(-4));
      const accountName =
        readString(
          rec.account_name,
          rec.accountName,
          rec.account_holder_name,
          rec.holder_name,
        ) ?? "";
      const verifiedAt = readString(rec.verified_at, rec.verifiedAt);

      if (!bankName && !rawNumber && !lastFour) return null;
      return {
        bankCode,
        bankName: bankName || "Bank account",
        accountNumber: rawNumber || lastFour,
        lastFour,
        accountName,
        verifiedAt,
      };
    } catch {
      return null;
    }
  }
  async listBanks(): Promise<Bank[]> {
    const payload = await this.http.get<ApiEnvelope<ApiBank[]> | ApiBank[]>(
      "/payout-account/banks",
    );
    const banks = unwrapData(payload) ?? [];
    return banks
      .filter((b) => b.active !== false && !b.is_deleted)
      .map((b) => ({ name: b.name, code: b.code }));
  }
  async savePayoutAccount(
    _id: string,
    a: { bankCode: string; bankName: string; accountNumber: string },
  ): Promise<PayoutAccount> {
    const payload = await this.http.post<
      ApiEnvelope<ApiPayoutAccount> | ApiPayoutAccount
    >("/payout-account", {
      bank_code: a.bankCode,
      account_number: a.accountNumber,
    });
    const saved = unwrapData(payload);
    return {
      bankCode: saved?.bank_code ?? a.bankCode,
      bankName: saved?.bank_name ?? a.bankName,
      accountNumber: saved?.account_number ?? a.accountNumber,
      accountName: saved?.account_name ?? "",
      verifiedAt: saved?.verified_at ?? undefined,
    };
  }
  async requestChange(input: {
    accountNumber: string;
    bankCode: string;
    reason: string;
  }): Promise<void> {
    await this.http.post("/payout-account/change-requests", {
      account_number: input.accountNumber,
      bank_code: input.bankCode,
      reason: input.reason,
    });
  }
  async resolveAccountName(bankCode: string, accountNumber: string) {
    return (
      await this.http.get<{ accountName: string }>(
        `/banks/${bankCode}/resolve?account=${accountNumber}`,
      )
    ).accountName;
  }
}

export class HttpSavingsTargetRepository implements SavingsTargetRepository {
  constructor(private readonly http: HttpClient) {}
  async setTarget(_memberId: string, _year: number, amountKobo: Kobo) {
    // The API expresses the target in naira; the domain keeps money in kobo.
    await this.http.post("/savings/target", {
      target_amount: Math.round(amountKobo / 100),
    });
  }
}

/** Raw savings month record returned by GET /savings/months. */
interface ApiSavingsMonth {
  id: string | null;
  year: number;
  month: number;
  period: string;
  month_name: string;
  status: string;
  status_label: string;
  target_amount: string | number | null;
  saved_amount: string | number;
  remaining_amount: string | number;
  progress_percentage: number | null;
  target_met: boolean;
  contributions_count: number;
  close_note: string;
  deadline: string;
  is_catch_up?: boolean;
  is_catchup?: boolean;
}
/** Raw period record returned by GET /savings. */
interface ApiSavingsPeriod {
  id?: string | null;
  year: number;
  month: number;
  period: string;
  month_name: string;
  deadline: string;
  is_catch_up?: boolean;
  is_catchup?: boolean;
  target_amount?: string | number | null;
  saved_amount?: string | number;
  remaining_amount?: string | number;
  progress_percentage?: number | null;
  target_met?: boolean;
  status?: string;
  status_label?: string;
  close_note?: string;
  contributions_count?: number;
}

/** Raw dashboard record returned by GET /savings. */
interface ApiSavingsDashboard {
  is_catch_up?: boolean;
  is_catchup?: boolean;
  active_month: ApiSavingsPeriod | null;
  next_period: ApiSavingsPeriod | null;
  summary: {
    year: number;
    saved_this_year: string;
    total_saved: string;
    total_months: number;
    months_target_met: number;
    defaulted_months: number;
    streak: number;
  };
  interest_eligibility?: {
    year?: number;
    eligible?: boolean | null;
    status?: string;
    label?: string;
    reason?: string | null;
    is_final?: boolean;
  } | null;
  payout_journey: {
    year: number;
    payout_date: string;
    steps: {
      step: number;
      title: string;
      description: string;
      completed: boolean;
      active: boolean;
    }[];
  };
  settings: {
    minimum_per_payment: string;
    platform_charge_per_payment: string;
  };
}

/** The API expresses money in naira strings; the domain keeps integer kobo. */
const koboFromApi = (value: string | number | null | undefined): Kobo =>
  naira(Number(value ?? 0));

function mapSavingsPeriod(p: ApiSavingsPeriod): SavingsPeriod {
  return {
    id: p.id,
    year: p.year,
    month: p.month,
    period: p.period,
    monthName: p.month_name,
    deadline: p.deadline,
    isCatchUp: p.is_catch_up ?? p.is_catchup,
    targetAmount: p.target_amount == null ? null : koboFromApi(p.target_amount),
    savedAmount:
      p.saved_amount == null ? undefined : koboFromApi(p.saved_amount),
    remainingAmount:
      p.remaining_amount == null ? undefined : koboFromApi(p.remaining_amount),
    progressPercentage: p.progress_percentage,
    targetMet: p.target_met,
    status: p.status,
    statusLabel: p.status_label,
    closeNote: p.close_note,
    contributionsCount: p.contributions_count,
  };
}

function mapSavingsMonth(m: ApiSavingsMonth): SavingsMonth {
  return {
    id: m.id,
    year: m.year,
    month: m.month,
    period: m.period,
    monthName: m.month_name,
    status: m.status,
    statusLabel: m.status_label,
    targetAmount: m.target_amount == null ? null : koboFromApi(m.target_amount),
    savedAmount: koboFromApi(m.saved_amount),
    remainingAmount: koboFromApi(m.remaining_amount),
    progressPercentage: m.progress_percentage,
    targetMet: m.target_met,
    contributionsCount: m.contributions_count,
    closeNote: m.close_note,
    deadline: m.deadline,
    isCatchUp: m.is_catch_up ?? m.is_catchup,
  };
}

function mapSavingsDashboard(d: ApiSavingsDashboard): SavingsDashboard {
  return {
    isCatchUp: d.is_catch_up ?? d.is_catchup,
    activeMonth: d.active_month ? mapSavingsPeriod(d.active_month) : null,
    nextPeriod: d.next_period ? mapSavingsPeriod(d.next_period) : null,
    summary: {
      year: d.summary.year,
      savedThisYear: koboFromApi(d.summary.saved_this_year),
      totalSaved: koboFromApi(d.summary.total_saved),
      totalMonths: d.summary.total_months,
      monthsTargetMet: d.summary.months_target_met,
      defaultedMonths: d.summary.defaulted_months,
      streak: d.summary.streak,
    },
    interestEligibility: d.interest_eligibility
      ? {
          year: d.interest_eligibility.year ?? d.summary.year,
          eligible:
            typeof d.interest_eligibility.eligible === "boolean"
              ? d.interest_eligibility.eligible
              : null,
          status: d.interest_eligibility.status ?? "",
          label:
            d.interest_eligibility.label ??
            (d.interest_eligibility.eligible === true
              ? "Eligible"
              : d.interest_eligibility.eligible === false
                ? "Not eligible"
                : "Pending"),
          reason: d.interest_eligibility.reason ?? null,
          isFinal: Boolean(d.interest_eligibility.is_final),
        }
      : null,
    payoutJourney: {
      year: d.payout_journey.year,
      payoutDate: d.payout_journey.payout_date,
      steps: d.payout_journey.steps.map((s) => ({
        step: s.step,
        title: s.title,
        description: s.description,
        completed: s.completed,
        active: s.active,
      })),
    },
    settings: {
      minimumPerPayment: koboFromApi(d.settings.minimum_per_payment),
      platformChargePerPayment: koboFromApi(
        d.settings.platform_charge_per_payment,
      ),
    },
  };
}

export class HttpSavingsDashboardRepository implements SavingsDashboardRepository {
  constructor(private readonly http: HttpClient) {}
  async get(): Promise<SavingsDashboard> {
    const payload = await this.http.get<
      ApiEnvelope<ApiSavingsDashboard> | ApiSavingsDashboard
    >("/savings");
    const data = unwrapData(payload);
    if (!data)
      throw new Error("Your savings dashboard is unavailable right now.");
    return mapSavingsDashboard(data);
  }
  async getMonths(year: number): Promise<SavingsMonth[]> {
    const payload = await this.http.get<
      ApiEnvelope<ApiSavingsMonth[]> | ApiSavingsMonth[]
    >(`/savings/months?year=${year}`);
    const data = unwrapData(payload);
    return (data ?? []).map(mapSavingsMonth);
  }
}

interface ApiActivityItem {
  kind?: string;
  created_at?: string;
  data?: {
    id?: string;
    reference?: string;
    amount?: string;
    platform_charge?: string;
    net_amount?: string;
    channel?: string;
    status?: string;
    status_label?: string;
    gateway_reference?: string;
    confirmed_at?: string | null;
    savings_month?: {
      id?: string;
      period?: string;
      month_name?: string;
      status?: string;
    };
    created_at?: string;
  };
}

function mapActivityItem(item: ApiActivityItem): Transaction {
  const d =
    item.data ?? (item as unknown as NonNullable<ApiActivityItem["data"]>);
  const kind: Transaction["kind"] =
    (item.kind ?? "").toLowerCase() === "payout" ? "Payout" : "Contribution";

  const period = d.savings_month?.period ?? "";
  const periodMatch = /^(\d{4})-(\d{2})$/.exec(period);
  const createdAt =
    d.confirmed_at ||
    d.created_at ||
    item.created_at ||
    new Date().toISOString();
  const year = periodMatch
    ? Number(periodMatch[1])
    : new Date(createdAt).getFullYear() || new Date().getFullYear();

  let monthIndex: MonthIndex = 0;
  if (periodMatch) {
    monthIndex = Math.max(
      0,
      Math.min(11, Number(periodMatch[2]) - 1),
    ) as MonthIndex;
  } else if (d.savings_month?.month_name) {
    const idx = MONTHS.findIndex(
      (m) => m.toLowerCase() === d.savings_month!.month_name!.toLowerCase(),
    );
    if (idx >= 0) monthIndex = idx as MonthIndex;
  }

  const grossKobo = koboFromApi(d.amount ?? d.net_amount);
  const platformChargeKobo = koboFromApi(d.platform_charge);
  const netKobo = koboFromApi(d.net_amount) || grossKobo;

  const statusLower = (d.status ?? "").toLowerCase();
  let status: TransactionStatus = "Pending";
  if (["confirmed", "successful", "paid", "completed"].includes(statusLower)) {
    status = "Successful";
  } else if (statusLower === "processing") {
    status = "Processing";
  } else if (
    ["failed", "declined", "cancelled", "abandoned"].includes(statusLower)
  ) {
    status = "Failed";
  }

  const channelLower = (d.channel ?? "").toLowerCase();
  let paymentMethod: ContributionPaymentMethod = "Online";
  if (channelLower === "wallet") paymentMethod = "Wallet";
  else if (
    channelLower === "bank" ||
    channelLower === "bank_transfer" ||
    channelLower === "bank account"
  ) {
    paymentMethod = "Bank Account";
  }

  return {
    id: d.id || d.reference || `TX-${Date.now()}`,
    reference: d.reference || d.id || "",
    gatewayReference: d.gateway_reference || undefined,
    memberId: "",
    memberName: "",
    kind,
    year,
    allocations:
      kind === "Contribution"
        ? [{ month: monthIndex, amountKobo: netKobo }]
        : [],
    amountKobo: netKobo,
    platformChargeKobo,
    paymentMethod,
    status,
    late: false,
    createdAt,
    savingsMonth: d.savings_month?.id
      ? {
          id: d.savings_month.id,
          period: d.savings_month.period ?? "",
          monthName: d.savings_month.month_name ?? MONTHS[monthIndex],
          status: d.savings_month.status ?? "",
        }
      : undefined,
  };
}

interface ApiNotification {
  id?: string;
  event?: string;
  category?: string;
  title?: string;
  message?: string;
  body?: string;
  data?: Record<string, unknown> | null;
  is_read?: boolean;
  read?: boolean;
  read_at?: string | null;
  created_at?: string;
  createdAt?: string;
  link?: string;
}

function mapNotification(n: ApiNotification): MemberNotification {
  const event = (n.event ?? "").toLowerCase();
  const category = (n.category ?? "").toLowerCase();
  const titleLower = (n.title ?? "").toLowerCase();

  let tone: MemberNotification["tone"] = "neutral";
  if (
    event.includes("fail") ||
    event.includes("declined") ||
    event.includes("rejected") ||
    event.includes("forfeit") ||
    titleLower.includes("failed")
  ) {
    tone = "fail";
  } else if (
    category === "wallet" ||
    category === "payout" ||
    event.includes("payout") ||
    event.includes("withdraw")
  ) {
    tone = "gold";
  } else if (
    event.includes("payment") ||
    event.includes("approved") ||
    event.includes("received") ||
    event.includes("verified")
  ) {
    tone = "brand";
  }

  const haystack = `${category} ${event} ${titleLower} ${(n.message ?? n.body ?? "").toLowerCase()}`;
  const explicitLink =
    n.link &&
    n.link !== "/" &&
    n.link !== "/member" &&
    n.link !== "/member/home"
      ? n.link
      : "";

  let link = explicitLink || "/member";
  if (!explicitLink) {
    if (
      category === "profile" ||
      haystack.includes("payout account") ||
      haystack.includes("bank account") ||
      haystack.includes("account change") ||
      haystack.includes("profile")
    ) {
      link = "/member/profile";
    } else if (
      category === "payout" ||
      category === "interest" ||
      haystack.includes("interest") ||
      haystack.includes("payout") ||
      haystack.includes("disburse")
    ) {
      link = "/member/payout";
    } else if (
      category === "wallet" ||
      haystack.includes("wallet") ||
      haystack.includes("withdraw")
    ) {
      link = "/member/wallet";
    } else if (
      category === "savings" ||
      category === "contribution" ||
      haystack.includes("saving") ||
      haystack.includes("contribut") ||
      haystack.includes("catch-up") ||
      haystack.includes("catch up") ||
      haystack.includes("target") ||
      haystack.includes("month") ||
      haystack.includes("payment")
    ) {
      link = "/member/savings";
    } else if (category === "support" || haystack.includes("support")) {
      link = "/member/support";
    }
  }

  return {
    id: n.id ?? "",
    title: n.title ?? "Notification",
    body: n.message ?? n.body ?? "",
    createdAt: n.created_at ?? n.createdAt ?? new Date().toISOString(),
    read: Boolean(n.is_read ?? n.read ?? n.read_at),
    readAt: n.read_at ?? null,
    event: n.event,
    category: n.category,
    data: n.data ?? null,
    link,
    tone,
  };
}

export class HttpMemberRepository implements MemberRepository {
  private readonly txCache = new Map<string, Transaction>();
  constructor(private readonly http: HttpClient) {}
  getMember(id: string) {
    return this.http.get<Member>(`/members/${id}`);
  }
  getSavingsYear(id: string, year: number) {
    return this.http.get<SavingsYear>(`/members/${id}/savings/${year}`);
  }
  setTarget(
    id: string,
    year: number,
    month: MonthIndex | null,
    amountKobo: Kobo,
    applyToFollowing: boolean,
  ) {
    return this.http.put<SavingsYear>(`/members/${id}/savings/${year}/target`, {
      month,
      amountKobo,
      applyToFollowing,
    });
  }
  async lockMonth(
    id: string,
    year: number,
    month: MonthIndex,
    monthId?: string | null,
  ) {
    let targetMonthId = monthId ?? null;
    if (!targetMonthId) {
      for (const tx of this.txCache.values()) {
        if (
          tx.savingsMonth?.id &&
          tx.year === year &&
          tx.allocations.some((a) => a.month === month)
        ) {
          targetMonthId = tx.savingsMonth.id;
          break;
        }
      }
    }
    if (targetMonthId) {
      return this.http.post<SavingsYear>(
        `/savings/months/${targetMonthId}/lock`,
      );
    }
    return this.http.post<SavingsYear>(
      `/members/${id}/savings/${year}/months/${month}/lock`,
    );
  }
  async markCommunityJoined(id: string) {
    await this.http.post(`/members/${id}/community/joined`);
  }
  async requestChange(
    id: string,
    field: ChangeField,
    newValue: string,
    reason: string,
  ) {
    await this.http.post(`/members/${id}/change-requests`, {
      field,
      newValue,
      reason,
    });
  }
  async completeOnboarding(id: string) {
    await this.http.post(`/members/${id}/onboarding/complete`);
  }
  async listActivity(params: ActivityQuery = {}): Promise<ActivityPageResult> {
    const p = new URLSearchParams();
    if (params.filter) p.set("filter", params.filter);
    if (params.search?.trim()) p.set("search", params.search.trim());
    if (params.per_page) p.set("per_page", String(params.per_page));
    if (params.page) p.set("page", String(params.page));
    const qs = p.toString();
    const payload = await this.http.get<
      ApiEnvelope<ApiActivityItem[]> | ApiActivityItem[]
    >(`/activity${qs ? `?${qs}` : ""}`);
    const rawItems = unwrapData(payload) ?? [];
    const data = rawItems.map(mapActivityItem);
    for (const tx of data) {
      this.txCache.set(tx.id, tx);
    }
    const perPage = params.per_page ?? 15;
    const page = params.page ?? 1;
    return {
      data,
      meta: readPageMeta(payload, {
        current_page: page,
        per_page: perPage,
        last_page: 1,
        total: data.length,
      }),
    };
  }
  async listTransactions(_id: string): Promise<Transaction[]> {
    try {
      const payload = await this.http.get<
        ApiEnvelope<ApiActivityItem[]> | ApiActivityItem[]
      >("/savings/contributions?per_page=100");
      const rawItems = unwrapData(payload) ?? [];
      const data = rawItems.map(mapActivityItem);
      this.txCache.clear();
      for (const tx of data) {
        this.txCache.set(tx.id, tx);
      }
      return data;
    } catch {
      const res = await this.listActivity({ page: 1 });
      this.txCache.clear();
      for (const tx of res.data) {
        this.txCache.set(tx.id, tx);
      }
      return res.data;
    }
  }
  async listNotifications(_id: string): Promise<MemberNotification[]> {
    const page = await this.listNotificationsPage({ page: 1, per_page: 15 });
    return page.data;
  }

  async listNotificationsPage(
    query: NotificationQuery = {},
  ): Promise<NotificationListPage> {
    const p = new URLSearchParams();
    if (query.page) p.set("page", String(query.page));
    if (query.per_page) p.set("per_page", String(query.per_page));
    const qs = p.toString();
    const payload = await this.http.get<
      ApiEnvelope<ApiNotification[]> | ApiNotification[]
    >(`/notifications${qs ? `?${qs}` : ""}`);
    const raw = unwrapData(payload) ?? [];
    const data = raw.map(mapNotification);
    const baseMeta = readPageMeta(payload, {
      current_page: query.page ?? 1,
      per_page: query.per_page ?? 15,
      last_page: 1,
      total: data.length,
    });
    const metaRecord = readMetaRecord(payload);
    const rawUnread = metaRecord?.unread_count;
    const unreadCount =
      typeof rawUnread === "number" && Number.isFinite(rawUnread)
        ? rawUnread
        : typeof rawUnread === "string" &&
            rawUnread.trim() !== "" &&
            Number.isFinite(Number(rawUnread))
          ? Number(rawUnread)
          : data.filter((n) => !n.read).length;
    return {
      data,
      meta: {
        ...baseMeta,
        unread_count: unreadCount,
      },
    };
  }

  async markNotificationRead(
    notificationId: string,
  ): Promise<MemberNotification> {
    const payload = await this.http.post<
      ApiEnvelope<ApiNotification> | ApiNotification
    >(`/notifications/${encodeURIComponent(notificationId)}/read`);
    const item = unwrapData(payload);
    if (!item) {
      return {
        id: notificationId,
        title: "Notification",
        body: "",
        createdAt: new Date().toISOString(),
        read: true,
        readAt: new Date().toISOString(),
        link: "/member/home",
        tone: "neutral",
      };
    }
    return mapNotification(item);
  }

  async markAllNotificationsRead(): Promise<{ markedCount: number }> {
    const payload = await this.http.post<
      ApiEnvelope<{ marked_count?: number }> | { marked_count?: number }
    >("/notifications/read-all");
    const data = unwrapData(payload);
    return { markedCount: Number(data?.marked_count ?? 0) };
  }
  requestPayout(id: string, year: number, destination: PayoutDestination) {
    return this.http.post<Transaction>(`/members/${id}/payouts`, {
      year,
      destination,
    });
  }
  markPayoutReceived(id: string, transactionId: string) {
    return this.http.post<Transaction>(
      `/members/${id}/payouts/${transactionId}/received`,
    );
  }
}
export class HttpContributionRepository implements ContributionRepository {
  constructor(private readonly http: HttpClient) {}

  async initiate(
    memberId: string,
    year: number,
    amountKobo: Kobo,
    method: ContributionPaymentMethod = "Online",
  ): Promise<ContributionIntent> {
    void memberId;
    void year;
    void method;

    const amountStr = (amountKobo / 100).toFixed(2);
    const payload = await this.http.post<
      | ApiEnvelope<{
          contribution?: { reference?: string; id?: string };
          payment?: {
            authorization_url?: string;
            reference?: string;
            access_code?: string;
            status?: string;
          };
          authorization_url?: string;
          url?: string;
          access_code?: string;
          reference?: string;
        }>
      | {
          contribution?: { reference?: string; id?: string };
          payment?: {
            authorization_url?: string;
            reference?: string;
            access_code?: string;
            status?: string;
          };
          authorization_url?: string;
          url?: string;
          access_code?: string;
          reference?: string;
        }
    >("/savings/contributions", {
      amount: amountStr,
      channel: "paystack",
    });

    const data = unwrapData(payload);
    const payment = data?.payment;
    const authUrl =
      payment?.authorization_url || data?.authorization_url || data?.url;
    const ref =
      payment?.reference ||
      data?.contribution?.reference ||
      data?.reference ||
      data?.access_code ||
      `REF-${Date.now()}`;

    return {
      reference: ref,
      amountKobo,
      platformChargeKobo: 0,
      allocations: [],
      email: "",
      authorizationUrl: authUrl,
      accessCode: payment?.access_code || data?.access_code,
    };
  }

  async verify(reference: string): Promise<VerifiedContribution> {
    try {
      type ApiVerifyAllocation = {
        id?: string;
        parent_id?: string | null;
        reference?: string;
        amount?: string;
        platform_charge?: string;
        net_amount?: string;
        channel?: string;
        status?: string;
        status_label?: string;
        gateway_reference?: string;
        confirmed_at?: string;
        savings_month?: {
          id?: string;
          year?: number;
          month?: number;
          period?: string;
          month_name?: string;
          status?: string;
        };
        created_at?: string;
      };
      type ApiVerifyData = {
        total_paid?: string;
        total_net?: string;
        total_charge?: string;
        contribution?: ApiVerifyAllocation;
        allocations?: ApiVerifyAllocation[];
        savings_month?: {
          id?: string;
          year?: number;
          month?: number;
          period?: string;
          month_name?: string;
          target_amount?: string;
          saved_amount?: string;
          remaining_amount?: string;
          progress_percentage?: number;
          target_met?: boolean;
          status?: string;
        };
        target_met?: boolean;
      };
      const payload = await this.http.post<
        ApiEnvelope<ApiVerifyData> | ApiVerifyData
      >(`/savings/contributions/${reference}/verify`);

      const data = unwrapData(payload);
      const c = data?.contribution;
      const sm = data?.savings_month;

      const singleAmountKobo = koboFromApi(c?.amount);
      const singleNetKobo = koboFromApi(c?.net_amount);
      const singleChargeKobo = koboFromApi(c?.platform_charge);

      const totalPaidKobo =
        data?.total_paid != null
          ? koboFromApi(data.total_paid)
          : singleAmountKobo;
      const totalNetKobo =
        data?.total_net != null ? koboFromApi(data.total_net) : singleNetKobo;
      const totalChargeKobo =
        data?.total_charge != null
          ? koboFromApi(data.total_charge)
          : singleChargeKobo;

      const parsePeriodYearMonth = (
        period?: string,
        fallbackYear?: number,
        fallbackMonth1Based?: number,
      ): { y: number; mIdx: MonthIndex } => {
        const match = period?.match(/^(\d{4})-(\d{2})$/);
        const y = match ? Number(match[1]) : (fallbackYear || new Date().getFullYear());
        const m1 = match ? Number(match[2]) : (fallbackMonth1Based || 1);
        const clamped = Math.max(0, Math.min(11, m1 - 1)) as MonthIndex;
        return { y, mIdx: clamped };
      };

      const defaultYM = parsePeriodYearMonth(
        sm?.period ?? c?.savings_month?.period,
        sm?.year,
        sm?.month,
      );
      const monthName =
        sm?.month_name ||
        c?.savings_month?.month_name ||
        MONTHS[defaultYM.mIdx] ||
        "January";
      const year = defaultYM.y;
      const monthIndex = defaultYM.mIdx;

      const rawAllocations = Array.isArray(data?.allocations)
        ? data.allocations
        : [];
      const verifiedAllocations =
        rawAllocations.length > 0
          ? rawAllocations.map((a) => {
              const ym = parsePeriodYearMonth(
                a.savings_month?.period,
                a.savings_month?.year ?? year,
                a.savings_month?.month,
              );
              const allocNet =
                koboFromApi(a.net_amount) || koboFromApi(a.amount);
              return {
                monthName:
                  a.savings_month?.month_name || MONTHS[ym.mIdx] || monthName,
                period: a.savings_month?.period,
                year: ym.y,
                month: ym.mIdx,
                amountKobo: allocNet,
                status: a.savings_month?.status,
              };
            })
          : [
              {
                monthName,
                period: sm?.period ?? c?.savings_month?.period,
                year,
                month: monthIndex,
                amountKobo: totalNetKobo || totalPaidKobo,
                status: sm?.status ?? c?.savings_month?.status,
              },
            ];

      const statusStr = (c?.status || "").toLowerCase();
      let txStatus: TransactionStatus = "Processing";
      if (statusStr === "confirmed" || statusStr === "successful") {
        txStatus = "Successful";
      } else if (
        statusStr === "failed" ||
        statusStr === "declined" ||
        statusStr === "cancelled" ||
        statusStr === "abandoned"
      ) {
        txStatus = "Failed";
      }

      const failureReason =
        txStatus === "Failed"
          ? c?.status_label ||
            (payload as { message?: string })?.message ||
            "The payment was not successful."
          : undefined;

      const tx: Transaction = {
        id: c?.id || reference,
        reference: c?.reference || reference,
        gatewayReference: c?.gateway_reference,
        memberId: "",
        memberName: "",
        kind: "Contribution",
        year,
        allocations: verifiedAllocations.map((a) => ({
          month: a.month,
          amountKobo: a.amountKobo,
        })),
        amountKobo: totalNetKobo || totalPaidKobo,
        platformChargeKobo: totalChargeKobo,
        status: txStatus,
        failureReason,
        late: false,
        createdAt: c?.created_at || new Date().toISOString(),
        paymentMethod: "Online",
      };

      return {
        transaction: tx,
        communityUnlocked: false,
        totalPaidKobo: totalPaidKobo || totalNetKobo,
        totalNetKobo: totalNetKobo || totalPaidKobo,
        totalChargeKobo,
        allocations: verifiedAllocations,
        savingsMonth: {
          monthName,
          year,
          savedAmount: totalNetKobo || totalPaidKobo,
          targetAmount: koboFromApi(sm?.target_amount),
        },
        targetMet: data?.target_met || sm?.target_met || false,
      };
    } catch (err: unknown) {
      const apiStatus = err instanceof ApiError ? err.status : 0;
      const rawMsg = err instanceof Error ? err.message.trim() : "";
      const isMachineCode =
        rawMsg.length > 0 && /^[a-z0-9_.-]+$/i.test(rawMsg) && rawMsg.includes("_");

      let status: TransactionStatus = "Processing";
      let failureReason =
        "We couldn’t confirm your payment status right now. Please don’t pay again — check Activity in a moment.";

      if (apiStatus === 404) {
        status = "Failed";
        failureReason =
          "We couldn’t find a payment with this reference. No money was taken.";
      } else if (
        apiStatus >= 400 &&
        apiStatus < 500 &&
        apiStatus !== 401 &&
        apiStatus !== 408 &&
        apiStatus !== 429
      ) {
        status = "Failed";
        failureReason =
          rawMsg && !isMachineCode
            ? rawMsg
            : "This payment could not be verified. No money was added to your savings.";
      }

      const tx: Transaction = {
        id: reference,
        reference,
        memberId: "",
        memberName: "",
        kind: "Contribution",
        year: new Date().getFullYear(),
        allocations: [],
        amountKobo: 0,
        platformChargeKobo: 0,
        status,
        failureReason,
        late: false,
        createdAt: new Date().toISOString(),
        paymentMethod: "Online",
      };
      return { transaction: tx, communityUnlocked: false };
    }
  }

  payFromWallet(memberId: string, year: number, amountKobo: Kobo) {
    return this.http.post<VerifiedContribution>("/contributions/wallet", {
      memberId,
      year,
      amountKobo,
    });
  }
  confirmBankTransfer(memberId: string, year: number, amountKobo: Kobo) {
    return this.http.post<VerifiedContribution>(
      "/contributions/bank-transfer",
      { memberId, year, amountKobo },
    );
  }

  async initiateBankTransfer(amountKobo: Kobo): Promise<BankTransferRecord> {
    const payload = await this.http.post<unknown>("/savings/bank-transfers", {
      amount: (amountKobo / 100).toFixed(2),
    });
    return mapBankTransferRecord(unwrapData<unknown>(payload) ?? payload);
  }

  async markBankTransferPaid(id: string): Promise<BankTransferRecord> {
    const payload = await this.http.post<unknown>(
      `/savings/bank-transfers/${encodeURIComponent(id)}/paid`,
    );
    return mapBankTransferRecord(unwrapData<unknown>(payload) ?? payload);
  }

  async cancelBankTransfer(id: string): Promise<BankTransferRecord> {
    const payload = await this.http.post<unknown>(
      `/savings/bank-transfers/${encodeURIComponent(id)}/cancel`,
    );
    return mapBankTransferRecord(unwrapData<unknown>(payload) ?? payload);
  }

  async listBankTransfers(
    query: BankTransferQuery = {},
  ): Promise<BankTransferListPage> {
    const params = buildBankTransferParams(query);
    const qs = params.toString();
    const payload = await this.http.get<unknown>(
      `/savings/bank-transfers${qs ? `?${qs}` : ""}`,
    );
    return mapBankTransferListPage(payload);
  }
}

function normalizeBankTransferStatus(raw?: string | null): BankTransferApiStatus {
  const s = (raw ?? "").toLowerCase().trim();
  if (s === "awaiting_approval" || s === "awaiting_confirmation" || s === "marked_paid" || s === "submitted") {
    return "awaiting_approval";
  }
  if (s === "paid" || s === "approved" || s === "confirmed" || s === "successful" || s === "completed") {
    return "paid";
  }
  if (s === "rejected" || s === "declined" || s === "failed") {
    return "rejected";
  }
  if (s === "cancelled" || s === "canceled" || s === "expired") {
    return "cancelled";
  }
  return "pending";
}

function mapCompanyBankAccount(raw: unknown): CompanyBankAccount | null {
  const r = asRecord(raw);
  const nested = asRecord(
    r.company_bank_account ?? r.bank_account ?? r.account ?? r,
  );
  const bankName =
    readString(nested.bank_name, nested.bankName, r.bank_name, r.bankName) ?? "";
  const accountNumber =
    readString(
      nested.account_number,
      nested.accountNumber,
      r.account_number,
      r.accountNumber,
    ) ?? "";
  const accountName =
    readString(
      nested.account_name,
      nested.accountName,
      r.account_name,
      r.accountName,
    ) ?? "";
  if (!bankName && !accountNumber && !accountName) return null;
  return { bankName, accountNumber, accountName };
}

function mapBankTransferRecord(raw: unknown): BankTransferRecord {
  const r = asRecord(raw);
  const transfer = asRecord(r.bank_transfer ?? r.transfer ?? r);
  const bankObj = asRecord(
    transfer.company_bank_account ??
      transfer.bank_account ??
      transfer.destination_account ??
      r.company_bank_account ??
      r.bank_account,
  );
  const memberObj = asRecord(
    transfer.member ?? transfer.user ?? r.member ?? r.user,
  );
  const smObj = asRecord(
    transfer.savings_month ?? transfer.month ?? r.savings_month,
  );
  const reviewerObj = asRecord(
    transfer.approved_by ??
      transfer.reviewed_by ??
      transfer.confirmed_by ??
      transfer.rejected_by,
  );

  const memberFirst = readString(memberObj.first_name, memberObj.firstName) ?? "";
  const memberLast = readString(memberObj.last_name, memberObj.lastName) ?? "";
  const memberName =
    readString(
      transfer.member_name,
      transfer.memberName,
      memberObj.full_name,
      memberObj.name,
    ) ??
    (`${memberFirst} ${memberLast}`.trim() ||
      readString(memberObj.email) ||
      "Member");

  const memberId =
    readString(
      transfer.member_code,
      memberObj.member_id,
      memberObj.memberId,
      transfer.member_id,
      memberObj.id,
    ) ?? "";

  const monthName = readString(
    smObj.month_name,
    smObj.monthName,
    transfer.month_name,
    transfer.period_label,
    transfer.target_label,
  );
  const smYear = readString(
    smObj.year,
    transfer.year,
    readString(smObj.period, transfer.period)?.match(/^\d{4}/)?.[0],
  );
  const targetLabel =
    monthName && smYear && !monthName.includes(smYear)
      ? `${monthName} ${smYear}`
      : monthName || readString(smObj.period, transfer.period) || "Current savings";

  const amountVal =
    transfer.amount ?? transfer.net_amount ?? transfer.total_amount ?? 0;

  return {
    id: readString(transfer.id, r.id) ?? "",
    narrationCode:
      readString(
        transfer.narration_code,
        transfer.narration,
        transfer.reference_code,
        transfer.transfer_code,
        transfer.code,
        transfer.reference,
      ) ?? "",
    reference: readString(transfer.reference, transfer.gateway_reference),
    memberId,
    memberName,
    amountKobo: koboFromApi(amountVal as string | number),
    targetLabel,
    bankName:
      readString(
        bankObj.bank_name,
        bankObj.bankName,
        transfer.bank_name,
        transfer.bankName,
      ) ?? "",
    accountNumber:
      readString(
        bankObj.account_number,
        bankObj.accountNumber,
        transfer.account_number,
        transfer.accountNumber,
      ) ?? "",
    accountName:
      readString(
        bankObj.account_name,
        bankObj.accountName,
        transfer.account_name,
        transfer.accountName,
      ) ?? "",
    status: normalizeBankTransferStatus(
      readString(transfer.status, r.status),
    ),
    statusLabel: readString(transfer.status_label, transfer.statusLabel),
    submittedAt:
      readString(
        transfer.paid_at,
        transfer.marked_paid_at,
        transfer.submitted_at,
        transfer.created_at,
      ) ?? new Date().toISOString(),
    paidAt: readString(transfer.paid_at, transfer.marked_paid_at) ?? null,
    expiresAt: readString(transfer.expires_at, transfer.expiresAt) ?? null,
    confirmedAt:
      readString(
        transfer.approved_at,
        transfer.confirmed_at,
        transfer.rejected_at,
      ) ?? null,
    confirmedBy:
      readString(
        transfer.approved_by_name,
        transfer.reviewed_by_name,
        reviewerObj.full_name,
        reviewerObj.name,
        typeof transfer.approved_by === "string" ? transfer.approved_by : undefined,
        typeof transfer.confirmed_by === "string" ? transfer.confirmed_by : undefined,
      ) ?? null,
    rejectionReason:
      readString(
        transfer.rejection_reason,
        transfer.reason,
        transfer.reject_reason,
      ) ?? null,
  };
}

function buildBankTransferParams(query: BankTransferQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.status && query.status !== "all") {
    params.set("status", query.status);
  }
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  if (query.search?.trim()) params.set("search", query.search.trim());
  if (query.per_page) params.set("per_page", String(query.per_page));
  if (query.page && query.page > 1) params.set("page", String(query.page));
  return params;
}

function mapBankTransferListPage(payload: unknown): BankTransferListPage {
  const root = asRecord(payload);
  const unwrapped = unwrapData<unknown>(payload);
  const dataObj = asRecord(unwrapped);
  const rawList = Array.isArray(unwrapped)
    ? unwrapped
    : Array.isArray(dataObj.items)
      ? dataObj.items
      : Array.isArray(dataObj.data)
        ? dataObj.data
        : Array.isArray(dataObj.transfers)
          ? dataObj.transfers
          : [];
  const data = rawList.map(mapBankTransferRecord);
  const metaRaw = asRecord(root.meta ?? dataObj.meta);
  const countsRaw = asRecord(metaRaw.counts);
  const hasCounts = Object.keys(countsRaw).length > 0;
  const counts: Partial<BankTransferCounts> | undefined = hasCounts
    ? {
        all: Number(countsRaw.all ?? countsRaw.total ?? data.length),
        pending: Number(countsRaw.pending ?? 0),
        awaiting_approval: Number(
          countsRaw.awaiting_approval ?? countsRaw.awaiting_confirmation ?? 0,
        ),
        paid: Number(countsRaw.paid ?? countsRaw.approved ?? 0),
        rejected: Number(countsRaw.rejected ?? countsRaw.declined ?? 0),
        cancelled: Number(countsRaw.cancelled ?? countsRaw.canceled ?? 0),
      }
    : undefined;
  return {
    data,
    meta: {
      current_page: Number(metaRaw.current_page ?? 1),
      per_page: Number(metaRaw.per_page ?? (data.length || 20)),
      last_page: Number(metaRaw.last_page ?? 1),
      total: Number(metaRaw.total ?? data.length),
      counts,
    },
  };
}

function readMonthIndex(...values: unknown[]): MonthIndex | undefined {
  const raw = readString(...values);
  if (!raw) return undefined;
  const byName = MONTHS.findIndex(
    (month) => month.toLowerCase() === raw.toLowerCase(),
  );
  if (byName >= 0) return byName as MonthIndex;
  const numeric = Number(raw);
  return Number.isInteger(numeric) && numeric >= 0 && numeric <= 11
    ? (numeric as MonthIndex)
    : undefined;
}

/** Maps GET /admin/savings-cycles (envelope, cycle or cycle list) to domain settings. */
function mapSavingsCycles(payload: unknown): PlatformSettings {
  const data = unwrapData<unknown>(payload) ?? payload;
  const container = asRecord(data);
  const source = container.cycles ?? container.savings_cycles ?? data;
  const rows = Array.isArray(source) ? source : [source];
  const settings: PlatformSettings = {
    ...DEFAULT_SETTINGS,
    minimumByYear: { ...DEFAULT_SETTINGS.minimumByYear },
    payoutDates: { ...DEFAULT_SETTINGS.payoutDates },
    lockDayByYear: { ...(DEFAULT_SETTINGS.lockDayByYear ?? { 2026: 5, 2027: 5 }) },
    bankTransfer: { ...DEFAULT_SETTINGS.bankTransfer },
  };

  for (const raw of rows) {
    const row = asRecord(raw);
    const year = readNumber(row.year, row.savings_year);
    if (year === undefined) continue;
    const minimum = readNumber(row.minimum_per_payment, row.minimumPerPayment);
    if (minimum !== undefined) settings.minimumByYear[year] = naira(minimum);
    const charge = readNumber(
      row.platform_charge_per_payment,
      row.platformChargePerPayment,
    );
    if (charge !== undefined) settings.platformCharge = naira(charge);
    const cutoff = readMonthIndex(
      row.mid_year_cutoff_month,
      row.midYearCutoffMonth,
      row.cutoff_month,
      row.cutoffMonth,
    );
    if (cutoff !== undefined) settings.cutoffMonth = cutoff;
    const payoutDate = readString(row.payout_date, row.payoutDate);
    if (payoutDate) settings.payoutDates[year] = payoutDate;
    const lockDay = readNumber(
      row.savings_lock_day,
      row.lock_day,
      row.month_close_day,
      row.close_day,
    );
    if (lockDay !== undefined && lockDay >= 1 && lockDay <= 28) {
      settings.lockDayByYear = {
        ...(settings.lockDayByYear ?? {}),
        [year]: Math.round(lockDay),
      };
    }
    const defaultLimit = readNumber(row.interest_default_limit);
    const lastMonth = readNumber(row.interest_last_month);
    const daysPerMonth = readNumber(row.interest_days_per_month);
    const daysPerYear = readNumber(row.interest_days_per_year);
    if (
      defaultLimit !== undefined ||
      lastMonth !== undefined ||
      daysPerMonth !== undefined ||
      daysPerYear !== undefined
    ) {
      settings.interestRulesByYear = {
        ...(settings.interestRulesByYear ?? {}),
        [year]: {
          defaultLimit: defaultLimit ?? null,
          lastMonth: lastMonth ?? null,
          daysPerMonth: daysPerMonth ?? null,
          daysPerYear: daysPerYear ?? null,
        },
      };
    }
  }
  return settings;
}

/** Maps a row from GET /admin/savings-settings/change-requests. */
function mapRuleChangeRequest(payload: unknown): RuleChangeRequest | null {
  const row = asRecord(payload);
  const id = readString(row.id);
  if (!id) return null;
  const rule = readString(row.rule) ?? "";
  return {
    id,
    rule,
    ruleLabel: readString(row.rule_label, row.ruleLabel, rule) ?? "Rule change",
    currentValue: readString(row.current_value) ?? "—",
    proposedValue: readString(row.proposed_value) ?? "—",
    reason: readString(row.reason) ?? "",
    status: readString(row.status) ?? "pending",
    requestedBy: readPersonName(row.requested_by) ?? "—",
    reviewedBy: row.reviewed_by
      ? (readPersonName(row.reviewed_by) ?? null)
      : null,
    reviewedAt: readString(row.reviewed_at) ?? null,
    decisionReason: readString(row.decision_reason) ?? null,
    createdAt: readString(row.created_at) ?? "",
  };
}

export class HttpSettingsRepository implements SettingsRepository {
  constructor(private readonly http: HttpClient) {}
  async get() {
    const payload = await this.http.get<unknown>("/admin/savings-cycles");
    return mapSavingsCycles(payload);
  }
  async save(update: SavingsCycleUpdate) {
    const payload = await this.http.post<unknown>("/admin/savings-cycles", {
      year: update.year,
      minimum_per_payment: toNaira(update.minimumPerPayment),
      platform_charge_per_payment: toNaira(update.platformChargePerPayment),
      mid_year_cutoff_month: MONTHS[update.cutoffMonth],
      payout_date: update.payoutDate,
      ...(update.savingsLockDay !== undefined
        ? { lock_day: update.savingsLockDay }
        : {}),
      ...(update.interestDefaultLimit !== undefined
        ? { interest_default_limit: update.interestDefaultLimit }
        : {}),
      ...(update.interestLastMonth !== undefined
        ? { interest_last_month: update.interestLastMonth }
        : {}),
      ...(update.interestDaysPerMonth !== undefined
        ? { interest_days_per_month: update.interestDaysPerMonth }
        : {}),
      ...(update.interestDaysPerYear !== undefined
        ? { interest_days_per_year: update.interestDaysPerYear }
        : {}),
    });
    const settings = mapSavingsCycles(payload);
    settings.minimumByYear[update.year] = update.minimumPerPayment;
    settings.platformCharge = update.platformChargePerPayment;
    settings.cutoffMonth = update.cutoffMonth;
    settings.payoutDates[update.year] = update.payoutDate;
    if (update.savingsLockDay !== undefined) {
      settings.lockDayByYear = {
        ...(settings.lockDayByYear ?? {}),
        [update.year]: update.savingsLockDay,
      };
    }
    const prevRules = settings.interestRulesByYear?.[update.year];
    settings.interestRulesByYear = {
      ...(settings.interestRulesByYear ?? {}),
      [update.year]: {
        defaultLimit:
          update.interestDefaultLimit ?? prevRules?.defaultLimit ?? null,
        lastMonth:
          update.interestLastMonth ?? prevRules?.lastMonth ?? null,
        daysPerMonth:
          update.interestDaysPerMonth ?? prevRules?.daysPerMonth ?? null,
        daysPerYear:
          update.interestDaysPerYear ?? prevRules?.daysPerYear ?? null,
      },
    };
    return settings;
  }
  async requestRuleChange({
    rule,
    proposedValue,
    reason,
  }: SavingsRuleChangeInput): Promise<string> {
    const payload = await this.http.post<unknown>(
      "/admin/savings-settings/change-requests",
      {
        rule,
        proposed_value: proposedValue,
        reason,
      },
    );
    if (typeof payload === "string" && payload.trim()) return payload;
    const message = (payload as { message?: unknown } | null)?.message;
    if (typeof message === "string" && message.trim()) return message;
    const data = unwrapData<unknown>(payload);
    if (typeof data === "string" && data.trim()) return data;
    return "Rule change request submitted.";
  }
  async listRuleChangeRequests() {
    const payload = await this.http.get<unknown>(
      "/admin/savings-settings/change-requests",
    );
    const data = unwrapData<unknown>(payload) ?? payload;
    const rows = Array.isArray(data) ? data : [];
    return rows
      .map(mapRuleChangeRequest)
      .filter((request): request is RuleChangeRequest => request !== null);
  }
  async approveRuleChangeRequest(id: string) {
    await this.http.post<unknown>(
      `/admin/savings-settings/change-requests/${encodeURIComponent(id)}/approve`,
    );
  }
  async rejectRuleChangeRequest(id: string, reason: string) {
    await this.http.post<unknown>(
      `/admin/savings-settings/change-requests/${encodeURIComponent(id)}/reject`,
      { reason },
    );
  }
}
interface ApiTestimonial {
  id?: string;
  name?: string;
  student_name?: string;
  descriptor?: string;
  programme_label?: string;
  content?: string;
  quote?: string;
  agreed_to_appear?: boolean;
  status?: string;
  order?: number;
  sort_order?: number;
  published_at?: string | null;
  created_by?: {
    id?: string;
    full_name?: string;
  } | null;
  created_at?: string;
}

function mapTestimonial(t: ApiTestimonial, index = 0): Testimonial {
  const statusLower = (t.status ?? "").toLowerCase();
  const status: Testimonial["status"] = t.status
    ? statusLower === "published"
      ? "Published"
      : "Draft"
    : "Published";
  return {
    id: t.id ?? "",
    name: t.name ?? t.student_name ?? "",
    descriptor: t.descriptor ?? t.programme_label ?? "",
    quote: t.content ?? t.quote ?? "",
    status,
    order:
      typeof t.order === "number"
        ? t.order
        : typeof t.sort_order === "number"
          ? t.sort_order
          : index + 1,
    agreedToAppear: t.agreed_to_appear,
    publishedAt: t.published_at ?? null,
    createdAt: t.created_at,
    createdByName: t.created_by?.full_name,
  };
}

export class HttpTestimonialRepository implements TestimonialRepository {
  constructor(private readonly http: HttpClient) {}
  async listPublished(): Promise<Testimonial[]> {
    try {
      const payload = await this.http.get<
        ApiEnvelope<ApiTestimonial[]> | ApiTestimonial[]
      >("/testimonials");
      const raw = unwrapData(payload) ?? [];
      if (!Array.isArray(raw)) return [];
      return raw
        .map((t, i) => mapTestimonial(t, i))
        .filter((t) => t.status === "Published");
    } catch {
      try {
        const payload = await this.http.get<
          ApiEnvelope<ApiTestimonial[]> | ApiTestimonial[]
        >("/admin/testimonials?status=published");
        const raw = unwrapData(payload) ?? [];
        if (!Array.isArray(raw)) return [];
        return raw.map((t, i) => mapTestimonial(t, i));
      } catch {
        return [];
      }
    }
  }
  async listAll(query: TestimonialQuery = {}): Promise<Testimonial[]> {
    const page = await this.listAllPage(query);
    return page.data;
  }

  async listAllPage(
    query: TestimonialQuery = {},
  ): Promise<TestimonialListPage> {
    const p = new URLSearchParams();
    if (query.status) p.set("status", query.status);
    if (query.page) p.set("page", String(query.page));
    if (query.per_page) p.set("per_page", String(query.per_page));
    const qs = p.toString();
    const payload = await this.http.get<
      ApiEnvelope<ApiTestimonial[]> | ApiTestimonial[]
    >(`/admin/testimonials${qs ? `?${qs}` : ""}`);
    const raw = unwrapData(payload) ?? [];
    const data = Array.isArray(raw)
      ? raw.map((t, i) => mapTestimonial(t, i))
      : [];
    return {
      data,
      meta: readPageMeta(payload, {
        current_page: query.page ?? 1,
        per_page: query.per_page ?? 15,
        last_page: 1,
        total: data.length,
      }),
    };
  }

  async save(t: {
    id?: string;
    name: string;
    descriptor: string;
    quote: string;
    status: Testimonial["status"];
    agreedToAppear?: boolean;
  }): Promise<Testimonial> {
    try {
      if (t.id) {
        const payload = await this.http.patch<
          ApiEnvelope<ApiTestimonial> | ApiTestimonial
        >(`/admin/testimonials/${encodeURIComponent(t.id)}`, {
          name: t.name,
          descriptor: t.descriptor,
          content: t.quote,
          agreed_to_appear: t.agreedToAppear ?? true,
        });
        const item = unwrapData(payload);
        if (!item) {
          throw new Error("Empty response returned when updating testimonial.");
        }
        return mapTestimonial(item);
      }

      const payload = await this.http.post<
        ApiEnvelope<ApiTestimonial> | ApiTestimonial
      >("/admin/testimonials", {
        name: t.name,
        descriptor: t.descriptor,
        content: t.quote,
        status: t.status === "Published" ? "published" : "draft",
        agreed_to_appear: t.agreedToAppear ?? true,
      });
      const item = unwrapData(payload);
      if (!item) {
        throw new Error("Empty response returned when creating testimonial.");
      }
      return mapTestimonial(item);
    } catch (error) {
      rethrowWithFieldErrors(error);
    }
  }

  async setStatus(
    id: string,
    status: Testimonial["status"],
  ): Promise<Testimonial> {
    const action = status === "Published" ? "publish" : "unpublish";
    const payload = await this.http.post<
      ApiEnvelope<ApiTestimonial> | ApiTestimonial
    >(`/admin/testimonials/${encodeURIComponent(id)}/${action}`);
    const item = unwrapData(payload);
    if (!item) {
      throw new Error(`Empty response returned when trying to ${action} testimonial.`);
    }
    return mapTestimonial(item);
  }

  move(id: string, direction: -1 | 1) {
    return this.http.post<Testimonial[]>(`/content/testimonials/${id}/move`, {
      direction,
    });
  }

  async remove(id: string): Promise<void> {
    await this.http.delete(`/admin/testimonials/${encodeURIComponent(id)}`);
  }
}

/** The API uses snake_case status values; normalise them for the domain. */
function readAdminSavingsStatus(value: unknown): AdminSavingsStatus {
  const raw = readString(value)
    ?.toLowerCase()
    .replace(/[^a-z]/g, "");
  if (raw === "uptodate" || raw === "paid" || raw === "ontime")
    return "up_to_date";
  if (raw === "late") return "late";
  if (raw === "missed") return "missed";
  return "due";
}

const readKobo = (value: unknown): Kobo => naira(readNumber(value) ?? 0);

/** Maps `GET /admin/savings-dashboard` into kobo-based domain entities. */
function mapAdminSavingsDashboard(
  payload: unknown,
  query: AdminSavingsQuery,
): AdminSavingsDashboard {
  const data = unwrapData<unknown>(payload) ?? payload;
  const root = asRecord(data);
  const summary = asRecord(root.summary);
  const monthlyChart = readArray(root.monthly_chart ?? root.monthly).map(
    (item, index) => {
      const m = asRecord(item);
      return {
        month: readNumber(m.month) ?? index + 1,
        up_to_date: readNumber(m.up_to_date) ?? 0,
        paid: readNumber(m.paid) ?? 0,
        late: readNumber(m.late) ?? 0,
        missed: readNumber(m.missed) ?? 0,
      };
    },
  );
  const members = readArray(root.members).map((item) => {
    const m = asRecord(item);
    const id = readString(m.id) ?? "";
    const memberId = readString(m.member_id, m.memberId, m.code) ?? id;
    return {
      id,
      member_id: memberId,
      name: readString(m.name, m.full_name, m.member_name) ?? memberId,
      monthly_target:
        m.monthly_target == null ? null : readKobo(m.monthly_target),
      months_saved: readNumber(m.months_saved) ?? 0,
      total_months: readNumber(m.total_months) ?? 11,
      total_saved: readKobo(m.total_saved),
      focus_month_status: readAdminSavingsStatus(
        m.focus_month_status ?? m.status,
      ),
      interest_eligible:
        m.interest_eligible == null
          ? null
          : (readBoolean(m.interest_eligible) ?? false),
    };
  });
  return {
    year: readNumber(root.year) ?? query.year,
    focus_month: readNumber(root.focus_month) ?? 8,
    summary: {
      total_saved: readKobo(summary.total_saved),
      member_count: readNumber(summary.member_count) ?? members.length,
      up_to_date: readNumber(summary.up_to_date) ?? 0,
      locked_early: readNumber(summary.locked_early) ?? 0,
      behind: readNumber(summary.behind) ?? 0,
    },
    monthly_chart: monthlyChart,
    members,
  };
}

/** Maps GET /admin/notification-settings into the matrix used by the settings screen. */
function mapNotificationSettings(payload: unknown): NotificationSettings {
  const data = asRecord(unwrapData<unknown>(payload) ?? payload);
  const rawSettings = Array.isArray(data.settings) ? data.settings : [];
  const events: NotificationSettings["events"] = [];
  const matrix: NotificationSettings["matrix"] = {};

  for (const raw of rawSettings) {
    const row = asRecord(raw);
    const key = readString(row.event);
    if (!key) continue;
    const channels = asRecord(row.channels);
    events.push({
      key,
      label: readString(row.event_label, row.eventLabel, key),
    });
    matrix[key] = {
      "In-app": Boolean(channels.in_app ?? row.in_app),
      Email: Boolean(channels.email ?? row.email),
      SMS: Boolean(channels.sms ?? row.sms),
      WhatsApp: Boolean(channels.whatsapp ?? row.whatsapp),
    };
  }

  const reminderDays = Array.isArray(data.reminder_days)
    ? data.reminder_days.filter(
        (day): day is number => typeof day === "number" && day > 0,
      )
    : [];
  const availableDays = Array.isArray(data.available_reminder_days)
    ? data.available_reminder_days.filter(
        (day): day is number => typeof day === "number" && day > 0,
      )
    : reminderDays;

  return {
    channels: ["In-app", "Email", "SMS", "WhatsApp"],
    events,
    matrix,
    reminderDays: reminderDays[0] ?? availableDays[0] ?? 3,
    availableReminderDays: availableDays.length ? availableDays : [1, 3, 5],
  };
}

/** Maps a row from GET /admin/staff (or an invite response) into the UI model. */
function mapStaffAdmin(payload: unknown): AdminListItem | null {
  const row = asRecord(payload);
  const id = readString(row.id);
  if (!id) return null;

  const firstName = readString(row.first_name);
  const lastName = readString(row.last_name);
  const name =
    readString(
      row.full_name,
      [firstName, lastName].filter(Boolean).join(" "),
    ) ?? "Unnamed admin";

  const roles = Array.isArray(row.roles) ? row.roles : [];
  const role: AdminListItem["role"] = roles.some(
    (r) =>
      String(r).toLowerCase().replace(/[^a-z]/g, "") === "superadmin",
  )
    ? "SuperAdmin"
    : "Administrator";

  const rawStatus = readString(row.status)?.toLowerCase();
  let status: AdminListItem["status"] = "Invited";
  if (rawStatus === "active") status = "Active";
  if (rawStatus === "suspended" || row.suspended_at) status = "Deactivated";

  const lastLogin = readString(row.last_login_at, row.lastLoginAt);
  const loginDate = lastLogin ? new Date(lastLogin) : null;
  const lastActive =
    loginDate && !Number.isNaN(loginDate.getTime())
      ? formatShortDate(loginDate)
      : "—";

  return {
    id,
    name,
    email: readString(row.email) ?? "",
    role,
    status,
    lastActive,
  };
}

export class HttpAdminRepository implements AdminRepository {
  constructor(private readonly http: HttpClient) {}
  async dashboard(year: number) {
    interface ApiDashboard {
      year: number;
      total_members: number;
      new_this_month: number;
      active_savers: number;
      active_savers_percent: number;
      total_savings: string;
      pending_payments: number;
      current_month_compliance?: {
        month: number;
        month_name: string;
        due_date: string;
        paid: number;
        not_paid: number;
        of: number;
      };
      monthly_compliance: {
        month: number;
        month_name: string;
        paid: number;
        not_paid: number;
      }[];
      interest_eligibility: {
        eligible: number | null;
        forfeited: number | null;
        late_payments: number;
        missed_months: number;
      };
      interest: {
        status: string | null;
        status_label: string;
        rate: number | null;
        id: string | null;
        payout_batch: string | null;
      };
      failed_payments: {
        member: string;
        covers: string;
        amount: string;
        reason: string;
      }[];
      recent_activity: {
        action: string;
        record: string;
        actor: string;
        type: string;
        created_at: string;
      }[];
    }
    const envelope = await this.http.get<ApiEnvelope<ApiDashboard>>(
      `/admin/dashboard?year=${year}`,
    );
    const d = envelope.data!;
    const interest = asRecord(d.interest);
    const eligibility = asRecord(d.interest_eligibility);
    const compliance = d.current_month_compliance
      ? asRecord(d.current_month_compliance)
      : undefined;
    const interestStatus = readString(interest.status);
    const nullableCount = (value: unknown) =>
      value === null || value === undefined ? null : readCount(value);
    const fallbackStatusLabel = interestStatus
      ? interestStatus
          .replace(/_/g, " ")
          .replace(/^./, (character) => character.toUpperCase())
      : "Not started";
    const monthlyCompliance = Array.isArray(d.monthly_compliance)
      ? d.monthly_compliance
      : [];
    const failedPayments = Array.isArray(d.failed_payments)
      ? d.failed_payments
      : [];
    const recentActivity = Array.isArray(d.recent_activity)
      ? d.recent_activity
      : [];
    return {
      year: readNumber(d.year) ?? Number(year),
      members: readCount(d.total_members),
      newThisMonth: readCount(d.new_this_month),
      activeSavers: readCount(d.active_savers),
      activeSaversPercent: readCount(d.active_savers_percent),
      totalSavingsKobo: Math.round(readCount(d.total_savings) * 100),
      pendingPayments: readCount(d.pending_payments),
      currentMonthCompliance: compliance
        ? {
            month: readCount(compliance.month),
            monthName: readDisplayText(compliance.month_name) ?? "",
            dueDate: readDisplayText(compliance.due_date) ?? "",
            paid: readCount(compliance.paid),
            notPaid: readCount(compliance.not_paid),
            of: readCount(compliance.of),
          }
        : undefined,
      monthlyPaid: monthlyCompliance.map((m) => ({
        month: readCount(m.month),
        monthName: readDisplayText(m.month_name) ?? "",
        paid: readCount(m.paid),
        due: readCount(m.not_paid),
      })),
      interestEligibility: {
        eligible: nullableCount(eligibility.eligible),
        forfeited: nullableCount(eligibility.forfeited),
        latePayments: readCount(eligibility.late_payments),
        missedMonths: readCount(eligibility.missed_months),
      },
      interest: {
        status: interestStatus ?? null,
        statusLabel:
          readDisplayText(interest.status_label, interestStatus) ??
          fallbackStatusLabel,
        rate:
          interest.rate === null || interest.rate === undefined
            ? null
            : (readNumber(interest.rate) ?? 0),
        id: readString(interest.id) ?? null,
        payoutBatch: readDisplayText(interest.payout_batch) ?? null,
      },
      failedPayments: failedPayments.map((item) => ({
        member: readDisplayText(item.member) ?? "—",
        covers: readDisplayText(item.covers) ?? "—",
        amountKobo: Math.round(readCount(item.amount) * 100),
        reason: readDisplayText(item.reason) ?? "—",
      })),
      recentActivity: recentActivity.map((item) => ({
        action: readDisplayText(item.action) ?? "Activity",
        record: readDisplayText(item.record) ?? "—",
        actor: readDisplayText(item.actor) ?? "—",
        type: readDisplayText(item.type) ?? "system",
        createdAt: readDisplayText(item.created_at) ?? "",
      })),
    };
  }
  async listMembers(q: MemberQuery): Promise<MemberListPage> {
    const p = new URLSearchParams({
      tab: q.tab,
      search: q.search,
      ...(q.status ? { status: q.status } : {}),
      ...(q.eligibility ? { eligibility: q.eligibility } : {}),
      ...(q.joinedYear ? { joinedYear: q.joinedYear } : {}),
      ...(q.baseline ? { baseline: q.baseline } : {}),
      ...(q.referred !== undefined ? { referred: String(q.referred) } : {}),
    });
    if (q.per_page) p.set("per_page", String(q.per_page));
    if (q.page && q.page > 1) p.set("page", String(q.page));
    const payload = await this.http.get<
      ApiEnvelope<(ApiMember | MemberListRow)[]> | (ApiMember | MemberListRow)[]
    >(`/admin/members?${p}`);
    const data = unwrapData(payload) ?? [];
    const perPage = 20;
    const page = q.page ?? 1;
    return {
      data: data.map(mapAdminMemberRow),
      meta: readPageMeta(payload, {
        current_page: page,
        per_page: perPage,
        last_page: Math.max(1, Math.ceil(data.length / perPage)),
        total: data.length,
      }),
    };
  }
  async countMembers(): Promise<Record<MemberQuery["tab"], number>> {
    const payload = await this.http.get<
      | ApiEnvelope<Record<MemberQuery["tab"], number>>
      | Record<MemberQuery["tab"], number>
    >("/admin/members/counts");
    return (
      unwrapData(payload) ?? {
        All: 0,
        Active: 0,
        Suspended: 0,
        NotPaid: 0,
        Forfeited: 0,
      }
    );
  }
  async addMember(input: NewAdminMemberInput): Promise<CreatedAdminMember> {
    const phone = input.phone?.trim();
    const referredBy = input.referredBy?.trim();
    try {
      const payload = await this.http.post<ApiEnvelope<unknown> | unknown>(
        "/admin/members",
        {
          first_name: input.firstName.trim(),
          last_name: input.lastName.trim(),
          dob: input.dateOfBirth,
          gender: input.gender.toLowerCase(),
          email: input.email.trim(),
          ...(phone ? { phone } : {}),
          state_of_residence: input.stateOfResidence,
          residential_address: input.residentialAddress.trim(),
          how_heard_about_us: input.howHeardAboutUs,
          next_of_kin_name: input.nextOfKinName.trim(),
          next_of_kin_relationship: input.nextOfKinRelationship,
          next_of_kin_phone: input.nextOfKinPhone.trim(),
          password: input.password,
          password_confirmation: input.password,
          referred_by: referredBy || null,
        },
      );
      const record = asRecord(unwrapData<unknown>(payload));
      const member = asRecord(record.member ?? record.data);
      const user = asRecord(member.user ?? record.user);
      const id =
        readString(
          record.id,
          member.id,
          user.id,
          record.member_id,
          record.memberId,
          member.member_id,
          member.memberId,
          user.member_id,
        ) ?? "";
      const name =
        readString(
          record.full_name,
          record.name,
          member.full_name,
          member.name,
          user.full_name,
          `${input.firstName.trim()} ${input.lastName.trim()}`,
        ) ?? input.email.trim();
      const envelope = asRecord(payload);
      return {
        id,
        name,
        message: readString(envelope.message),
      };
    } catch (error) {
      rethrowWithFieldErrors(error);
    }
  }
  listRegistrations() {
    return this.http.get<Registration[]>("/admin/registrations");
  }
  async listAllMembers(
    params: { search?: string; status?: ApiMemberStatus; page?: number } = {},
  ): Promise<ApiMemberPage> {
    const p = new URLSearchParams();
    if (params.search) p.set("search", params.search);
    if (params.status) p.set("status", params.status);
    if (params.page && params.page > 1) p.set("page", String(params.page));
    const query = p.toString();
    const envelope = await this.http.get<ApiEnvelope<ApiMember[]>>(
      `/admin/members${query ? `?${query}` : ""}`,
    );
    return {
      data: envelope.data ?? [],
      meta: (envelope as unknown as { meta: ApiMemberPage["meta"] }).meta ?? {
        current_page: 1,
        per_page: 15,
        last_page: 1,
        total: 0,
      },
    };
  }
  decideRegistration(
    id: string,
    decision: "Approved" | "Rejected",
    reason?: string,
  ) {
    return this.http.post<Registration>(`/admin/registrations/${id}/decision`, {
      decision,
      reason,
    });
  }
  async getMemberDetail(id: string): Promise<ApiMemberDetail> {
    const payload = await this.http.get<
      ApiEnvelope<ApiMemberDetail> | ApiMemberDetail
    >(`/admin/members/${encodeURIComponent(id)}`);
    const data = unwrapData(payload);
    if (!data) throw new Error("Member record not found.");
    return data;
  }
  async editMember(
    id: string,
    input: AdminEditMemberInput,
  ): Promise<ApiMemberDetail | null> {
    try {
      const body: Record<string, unknown> = {
        reason: input.reason.trim(),
      };
      if (input.dob !== undefined && input.dob.trim() !== "") {
        body.dob = input.dob.trim();
      }
      if (input.phone !== undefined && input.phone.trim() !== "") {
        body.phone = input.phone.trim();
      }
      if (
        input.stateOfResidence !== undefined &&
        input.stateOfResidence.trim() !== ""
      ) {
        body.state_of_residence = input.stateOfResidence.trim();
      }
      if (
        input.residentialAddress !== undefined &&
        input.residentialAddress.trim() !== ""
      ) {
        body.residential_address = input.residentialAddress.trim();
      }
      if (
        input.nextOfKinName !== undefined &&
        input.nextOfKinName.trim() !== ""
      ) {
        body.next_of_kin_name = input.nextOfKinName.trim();
      }
      if (
        input.nextOfKinPhone !== undefined &&
        input.nextOfKinPhone.trim() !== ""
      ) {
        body.next_of_kin_phone = input.nextOfKinPhone.trim();
      }
      if (input.bankCode !== undefined && input.bankCode.trim() !== "") {
        body.bank_code = input.bankCode.trim();
      }
      if (
        input.accountNumber !== undefined &&
        input.accountNumber.trim() !== ""
      ) {
        body.account_number = input.accountNumber.trim();
      }
      if (input.monthlyTarget !== undefined) {
        body.monthly_target = input.monthlyTarget;
      }

      const payload = await this.http.patch<
        ApiEnvelope<ApiMemberDetail | { member?: ApiMemberDetail; user?: ApiMemberDetail }> | ApiMemberDetail
      >(`/admin/members/${encodeURIComponent(id)}`, body);
      const data = unwrapData(payload);
      if (data && typeof data === "object" && "member" in data && data.member) {
        return data.member;
      }
      if (data && typeof data === "object" && "user" in data && data.user) {
        return data.user;
      }
      return (data as ApiMemberDetail | null) ?? null;
    } catch (error) {
      rethrowWithFieldErrors(error);
    }
  }
  async resetMemberCredentials(
    id: string,
    input: AdminResetCredentialsInput,
  ): Promise<string> {
    try {
      const payload = await this.http.post<ApiEnvelope<unknown> | unknown>(
        `/admin/members/${encodeURIComponent(id)}/credentials`,
        {
          action: input.action,
          channel: input.channel,
        },
      );
      const envelope = asRecord(payload);
      return (
        readString(envelope.message) ??
        (input.action === "resend_invite"
          ? "Login invite sent."
          : "Password reset link sent.")
      );
    } catch (error) {
      rethrowWithFieldErrors(error);
    }
  }
  async approveMember(id: string): Promise<ApiMember> {
    const envelope = await this.http.post<ApiEnvelope<ApiMember>>(
      `/admin/members/${encodeURIComponent(id)}/approve`,
    );
    return envelope.data!;
  }
  async rejectMember(id: string, reason: string): Promise<ApiMember> {
    const envelope = await this.http.post<ApiEnvelope<ApiMember>>(
      `/admin/members/${encodeURIComponent(id)}/reject`,
      { reason },
    );
    return envelope.data!;
  }
  async deleteUnverifiedMember(id: string): Promise<void> {
    await this.http.delete(
      `/admin/members/${encodeURIComponent(id)}/unverified`,
    );
  }
  async suspendMember(id: string, reason: string): Promise<ApiMember | null> {
    try {
      const payload = await this.http.post<
        ApiEnvelope<ApiMember | { member?: ApiMember; user?: ApiMember }> | ApiMember
      >(`/admin/members/${encodeURIComponent(id)}/suspend`, {
        reason: reason.trim(),
      });
      const data = unwrapData(payload);
      if (data && typeof data === "object" && "member" in data && data.member) {
        return data.member;
      }
      if (data && typeof data === "object" && "user" in data && data.user) {
        return data.user;
      }
      return (data as ApiMember | null) ?? null;
    } catch (error) {
      rethrowWithFieldErrors(error);
    }
  }
  async reinstateMember(id: string, reason: string): Promise<ApiMember | null> {
    try {
      const payload = await this.http.post<
        ApiEnvelope<ApiMember | { member?: ApiMember; user?: ApiMember }> | ApiMember
      >(`/admin/members/${encodeURIComponent(id)}/reinstate`, {
        reason: reason.trim(),
      });
      const data = unwrapData(payload);
      if (data && typeof data === "object" && "member" in data && data.member) {
        return data.member;
      }
      if (data && typeof data === "object" && "user" in data && data.user) {
        return data.user;
      }
      return (data as ApiMember | null) ?? null;
    } catch (error) {
      rethrowWithFieldErrors(error);
    }
  }
  getSavingsDashboard(
    query: AdminSavingsQuery,
  ): Promise<AdminSavingsDashboard> {
    const p = new URLSearchParams({ year: String(query.year) });
    if (query.status && query.status !== "All") p.set("status", query.status);
    if (query.search?.trim()) p.set("search", query.search.trim());
    return this.http
      .get<unknown>(`/admin/savings-dashboard?${p}`)
      .then((payload) => mapAdminSavingsDashboard(payload, query));
  }
  savingsOverview(year: number) {
    return this.http.get<{
      rows: MemberSummary[];
      monthly: { month: string; members: number }[];
    }>(`/admin/savings?year=${year}`);
  }
  listTransactions(): Promise<Transaction[]>;
  listTransactions(query: TransactionQuery): Promise<TransactionListPage>;
  async listTransactions(
    query?: TransactionQuery,
  ): Promise<Transaction[] | TransactionListPage> {
    const p = new URLSearchParams();
    if (query?.status && query.status !== "All") {
      p.set("status", query.status.toLowerCase());
    }
    if (query?.kind && query.kind !== "All") {
      p.set("type", query.kind === "Payout" ? "payouts" : "contributions");
    }
    if (query?.range && query.range !== "all") {
      p.set(
        "date",
        query.range === "today" ? "today" : `last_${query.range}_days`,
      );
    }
    if (query?.search?.trim()) p.set("search", query.search.trim());
    if (query?.per_page) p.set("per_page", String(query.per_page));
    if (query?.page && query.page > 1) p.set("page", String(query.page));

    const qs = p.toString();
    const payload = await this.http.get<unknown>(
      `/admin/transactions${qs ? `?${qs}` : ""}`,
    );
    const data = readAdminTransactionRows(payload).map((row) =>
      mapAdminTransaction(row as ApiAdminTransaction),
    );

    if (!query) return data;
    return {
      data,
      meta: readTransactionPageMeta(payload, {
        current_page: query.page ?? 1,
        per_page: 20,
        last_page: Math.max(1, Math.ceil(data.length / 20)),
        total: data.length,
      }),
    };
  }
  listInterest() {
    return this.http.get<unknown>("/admin/interest").then((payload) =>
      readRecordList(payload, ["years", "interest_years", "interestYears"])
        .map(mapInterestYearSummary)
        .filter((year) => year.year > 0),
    );
  }
  getInterest(interestConfigId: number | string) {
    return this.http
      .get<unknown>(
        `/admin/interest/${encodeURIComponent(String(interestConfigId))}`,
      )
      .then((payload) =>
        mapInterestDetail(payload, Number(interestConfigId) || 0),
      );
  }
  getInterestYearDetails(year: number | string) {
    return this.http
      .get<unknown>(
        `/admin/interest/year/${encodeURIComponent(String(year))}`,
      )
      .then((payload) => mapInterestYearDetails(payload, Number(year) || 0));
  }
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
  }) {
    return this.http
      .post<unknown>("/admin/interest", payload)
      .then((response) => {
        const data = unwrapData<unknown>(response);
        const record = asRecord(data);
        const workflowRaw =
          record.workflow ?? record.interest ?? record.configuration ?? data;
        return mapInterestWorkflow(workflowRaw, payload.year);
      });
  }
  updateInterestConfig(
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
  ) {
    return this.http
      .patch<unknown>(
        `/admin/interest/${encodeURIComponent(String(interestConfigId))}`,
        payload,
      )
      .then((response) => {
        const data = unwrapData<unknown>(response);
        const record = asRecord(data);
        const workflowRaw =
          record.workflow ?? record.interest ?? record.configuration ?? data;
        return mapInterestWorkflow(workflowRaw, 0);
      });
  }
  deleteInterestConfig(interestConfigId: number | string) {
    return this.http
      .delete<unknown>(
        `/admin/interest/${encodeURIComponent(String(interestConfigId))}`,
      )
      .then(() => undefined);
  }
  saveInterestPeriod(
    year: number,
    period: { start: string; end: string; close: string },
  ) {
    return this.http
      .put<unknown>(`/admin/interest/${year}/period`, period)
      .then((payload) => readInterestWorkflow(payload, year));
  }
  saveInterestRules(year: number, rules: InterestRulesInput) {
    return this.http
      .put<unknown>(`/admin/interest/${year}/rules`, rules)
      .then((payload) => readInterestWorkflow(payload, year));
  }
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
  ) {
    return this.http
      .patch<unknown>(
        `/admin/interest/${encodeURIComponent(String(interestConfigId))}`,
        config,
      )
      .then((payload) =>
        readInterestWorkflow(payload, Number(interestConfigId) || 0),
      );
  }
  setInterestExclusions(year: number, memberIds: string[]) {
    return this.http
      .put<unknown>(`/admin/interest/${year}/exclusions`, { memberIds })
      .then((payload) => readInterestWorkflow(payload, year));
  }
  runInterestCalculation(interestConfigId: number | string) {
    return this.http
      .post<unknown>(
        `/admin/interest/${encodeURIComponent(String(interestConfigId))}/calculate`,
      )
      .then((payload) =>
        readInterestWorkflow(payload, Number(interestConfigId) || 0),
      );
  }
  getInterestEntries(interestConfigId: number | string) {
    return this.http
      .get<unknown>(
        `/admin/interest/${encodeURIComponent(String(interestConfigId))}/entries`,
      )
      .then(mapInterestEntriesPayload);
  }
  async getInterestPayouts(
    interestConfigId: number | string,
    batch: { id?: string; year?: number; month?: string } = {},
  ) {
    const [payload, listPayload, history] = await Promise.all([
      this.http.get<unknown>(
        `/admin/interest/${encodeURIComponent(String(interestConfigId))}/payouts`,
      ),
      this.http.get<unknown>("/admin/payouts").catch(() => null),
      this.getInterestHistory(interestConfigId).catch(
        () => [] as [string, string, string][],
      ),
    ]);
    const data = asRecord(unwrapData<unknown>(payload));
    const listItem = readRecordList(listPayload, [
      "batches",
      "payouts",
      "payout_batches",
    ])
      .map(asRecord)
      .find(
        (item) =>
          readString(item.interest_config_id, item.id) ===
            String(interestConfigId) ||
          (batch.id &&
            readString(item.batch_code, item.id) === String(batch.id)),
      );
    const firstRow = asRecord(readArray(data.payouts ?? data.rows)[0]);
    const year =
      batch.year ??
      Math.trunc(
        readNumber(
          data.year,
          data.savings_year,
          listItem?.year,
          firstRow.year,
        ) ?? 0,
      );
    const batchCode = readString(
      data.batch_code,
      data.batchCode,
      listItem?.batch_code,
      firstRow.batch_code,
      batch.id?.startsWith("PB-") ? batch.id : undefined,
    );
    const mapped = mapPayoutBatch({
      ...listItem,
      ...data,
      id:
        readString(
          data.id,
          data.batch_id,
          data.batchId,
          listItem?.id,
          String(interestConfigId),
        ) ?? "",
      batch_code: batchCode,
      year,
      month:
        batch.month ??
        readString(
          data.month,
          data.month_name,
          listItem?.disbursement,
          "December",
        ) ??
        "December",
    });
    return {
      ...mapped,
      ...(batchCode ? { batchCode } : {}),
      interestConfigId: String(interestConfigId),
      history: mapped.history.length > 0 ? mapped.history : history,
    };
  }
  createInterestPayouts(interestConfigId: number | string) {
    return this.http
      .post<unknown>(
        `/admin/interest/${encodeURIComponent(String(interestConfigId))}/payouts`,
      )
      .then((payload) => ({
        ...readPayoutBatchPayload(payload),
        // Keep the config id for the "savings year" link even when the
        // creation response omits it.
        interestConfigId: String(interestConfigId),
      }));
  }
  submitInterest(interestConfigId: number | string, note: string, by: string) {
    return this.http
      .post<unknown>(
        `/admin/interest/${encodeURIComponent(String(interestConfigId))}/submit`,
        { note, by },
      )
      .then((payload) =>
        readInterestWorkflow(payload, Number(interestConfigId) || 0),
      );
  }
  decideInterest(
    interestConfigId: number | string,
    decision: "Approved" | "Returned",
    opts: { by: string; role?: AdminRole; reason?: string },
  ) {
    const id = encodeURIComponent(String(interestConfigId));
    const action = decision === "Approved" ? "approve" : "reject";
    const body: { note?: string } = {};
    if (opts.reason?.trim()) body.note = opts.reason.trim();
    return this.http
      .post<unknown>(`/admin/interest/${id}/${action}`, body)
      .then((payload) =>
        readInterestWorkflow(payload, Number(interestConfigId) || 0),
      );
  }
  createPayoutBatch(year: number, by: string) {
    return this.http
      .post<unknown>(`/admin/interest/${year}/batch`, { by })
      .then(readPayoutBatchPayload);
  }
  notifyInterest(
    interestConfigId: number | string,
    channels: InterestNotifyChannel[],
  ) {
    return this.http
      .post<unknown>(
        `/admin/interest/${encodeURIComponent(String(interestConfigId))}/notify`,
        { channels },
      )
      .then((payload) =>
        readInterestWorkflow(payload, Number(interestConfigId) || 0),
      );
  }
  getInterestHistory(interestConfigId: number | string) {
    return this.http
      .get<unknown>(
        `/admin/interest/${encodeURIComponent(String(interestConfigId))}/history`,
      )
      .then((payload) =>
        readRecordList(payload, ["history", "events", "activities", "timeline"])
          .map(mapInterestHistoryEntry)
          .filter((entry): entry is [string, string, string] => entry !== null),
      );
  }
  listPayoutBatches(): Promise<PayoutBatch[]>;
  listPayoutBatches(query: PayoutBatchQuery): Promise<PayoutBatchListPage>;
  async listPayoutBatches(
    query?: PayoutBatchQuery,
  ): Promise<PayoutBatch[] | PayoutBatchListPage> {
    const p = new URLSearchParams();
    const status = payoutStatusParam(query?.status);
    if (status) p.set("status", status);
    if (query?.year && query.year !== "All") p.set("year", String(query.year));
    if (query?.page && query.page > 1) p.set("page", String(query.page));
    const qs = p.toString();
    const payload = await this.http.get<unknown>(
      `/admin/payouts${qs ? `?${qs}` : ""}`,
    );
    const data = readRecordList(payload, [
      "batches",
      "payouts",
      "payout_batches",
    ]).map(mapPayoutBatch);
    if (!query) return data;
    return {
      data,
      meta: readPayoutBatchPageMeta(payload, {
        current_page: query.page ?? 1,
        per_page: 15,
        last_page: Math.max(1, Math.ceil(data.length / 15)),
        total: data.length,
      }),
    };
  }
  async getPayoutBatch(id: string) {
    try {
      return await this.getInterestPayouts(id, { id });
    } catch {
      return this.http
        .get<unknown>(`/admin/payouts/${encodeURIComponent(id)}`)
        .then(readPayoutBatchPayload);
    }
  }
  async decideBatch(
    id: string,
    decision: "Approved" | "Returned",
    opts: { by: string; role?: AdminRole; reason?: string },
  ) {
    if (decision === "Approved") {
      return this.startDisbursement(id, opts.by);
    }
    await this.decideInterest(id, "Returned", opts);
    const batch = await this.getInterestPayouts(id, { id });
    return {
      ...batch,
      status: "Returned to maker" as const,
      returnReason: opts.reason,
      checker: opts.by,
    };
  }
  async resubmitBatch(id: string, by: string) {
    void by;
    return this.getInterestPayouts(id, { id });
  }
  async startDisbursement(id: string, _by: string) {
    await this.http.post<unknown>(
      `/admin/interest/${encodeURIComponent(id)}/payouts/disburse`,
    );
    return this.getInterestPayouts(id, { id });
  }
  async retryPayout(id: string, payoutOrMemberId: string, _by: string) {
    await this.http.post<unknown>(
      `/admin/interest/${encodeURIComponent(id)}/payouts/${encodeURIComponent(payoutOrMemberId)}/retry`,
    );
    return this.getInterestPayouts(id, { id });
  }
  async markPayoutPaid(
    id: string,
    payoutOrMemberId: string,
    opts: { method: string; proof: string; note: string; by: string },
  ) {
    await this.http.post<unknown>(
      `/admin/interest/${encodeURIComponent(id)}/payouts/${encodeURIComponent(payoutOrMemberId)}/mark-paid`,
      {
        proof_reference: opts.proof.trim() || opts.note.trim(),
        method: opts.method,
        note: opts.note.trim(),
      },
    );
    return this.getInterestPayouts(id, { id });
  }
  async markPayoutFailed(
    id: string,
    payoutOrMemberId: string,
    opts: { reason: string; by: string },
  ) {
    await this.http.post<unknown>(
      `/admin/interest/${encodeURIComponent(id)}/payouts/${encodeURIComponent(payoutOrMemberId)}/mark-failed`,
      {
        failure_reason: opts.reason.trim(),
      },
    );
    return this.getInterestPayouts(id, { id });
  }
  getReports(query: AdminReportsQuery) {
    const p = new URLSearchParams({ year: String(query.year) });
    if (query.month !== undefined) p.set("month", String(query.month));
    if (query.eligibility && query.eligibility !== "All") {
      p.set("eligibility", query.eligibility);
    }
    return this.http
      .get<unknown>(`/admin/reports?${p}`)
      .then((payload) => mapAdminReports(payload, query));
  }
  runReport(
    kind: ReportKind,
    year: number,
    month?: number | "all",
    status?: string,
  ) {
    // The repository uses 0-based month indexes (like the prototype select);
    // the reports API echoes calendar months, e.g. 11 = November.
    const apiMonth = typeof month === "number" ? month + 1 : month;
    const p = new URLSearchParams({
      year: String(year),
      ...(apiMonth !== undefined ? { month: String(apiMonth) } : {}),
      ...(status && status !== "All" && kind === "eligibility"
        ? { eligibility: status.toLowerCase() }
        : {}),
    });
    return this.http
      .get<unknown>(`/admin/reports?${p}`)
      .then((payload) => mapPlatformReport(payload, kind, year, month));
  }
  referralDashboard(query: ReferralDashboardQuery = {}) {
    const params = new URLSearchParams();
    const referralId = query.referral_id?.trim();
    const search = query.search?.trim();
    if (referralId) params.set("referral_id", referralId);
    if (search) params.set("search", search);
    const suffix = params.toString();
    return this.http
      .get<unknown>(`/admin/referrals-dashboard${suffix ? `?${suffix}` : ""}`)
      .then(mapReferralDashboard);
  }
  referralGroups() {
    return this.referralDashboard().then((dashboard) => dashboard.groups);
  }
  listAuditLog(query: AuditLogQuery = {}) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      const normal = typeof value === "string" ? value.trim() : value;
      if (normal !== undefined && normal !== null && normal !== "") {
        params.set(key, String(normal));
      }
    }
    const suffix = params.toString();
    return this.http
      .get<unknown>(`/admin/audit-logs${suffix ? `?${suffix}` : ""}`)
      .then((payload) => mapAuditLogPage(payload, query));
  }
  logAudit(e: {
    at: string;
    actor: string;
    role: string;
    action: string;
    entity: string;
    change: string;
    category: AuditEntry["category"];
  }) {
    // The backend records audit entries automatically on each write endpoint
    // and only exposes `GET /admin/audit-logs`; `POST /admin/audit-log` 404s.
    return Promise.resolve({ id: "", ...e });
  }
  async listAdmins() {
    const payload = await this.http.get<unknown>("/admin/staff");
    const data = unwrapData<unknown>(payload) ?? payload;
    const rows = Array.isArray(data) ? data : [];
    return rows
      .map(mapStaffAdmin)
      .filter((admin): admin is AdminListItem => admin !== null);
  }
  listRoles() {
    return this.http.get<unknown>("/admin/roles").then(mapAdminRoles);
  }
  async inviteAdmin(input: {
    name: string;
    email: string;
    role: AdminListItem["role"];
  }) {
    const payload = await this.http.post<unknown>("/admin/staff", {
      full_name: input.name,
      email: input.email,
      role: input.role === "SuperAdmin" ? "super-admin" : "admin",
    });
    return (
      mapStaffAdmin(unwrapData<unknown>(payload) ?? payload) ?? {
        id: input.email,
        name: input.name,
        email: input.email,
        role: input.role,
        status: "Invited" as const,
        lastActive: "—",
      }
    );
  }
  async setAdminStatus(
    id: string,
    status: AdminListItem["status"],
    reason?: string,
  ) {
    const action = status === "Deactivated" ? "suspend" : "reinstate";
    const defaultReason =
      status === "Deactivated"
        ? "Account deactivated by Super Admin."
        : "Account reinstated by Super Admin.";
    const payload = await this.http.post<unknown>(
      `/admin/members/${encodeURIComponent(id)}/${action}`,
      { reason: reason?.trim() || defaultReason },
    );
    return (
      mapStaffAdmin(unwrapData<unknown>(payload) ?? payload) ?? {
        id,
        name: "",
        email: "",
        role: "Administrator" as const,
        status,
        lastActive: "—",
      }
    );
  }
  async getNotifications() {
    const payload = await this.http.get<unknown>("/admin/notification-settings");
    return mapNotificationSettings(payload);
  }
  async saveNotifications(s: NotificationSettings) {
    // PUT /admin/notification-settings takes a batch of per-event channel flags.
    const payload = await this.http.put<unknown>(
      "/admin/notification-settings",
      {
        settings: s.events.map((ev) => {
          const flags = s.matrix[ev.key] ?? {};
          return {
            event: ev.key,
            in_app: Boolean(flags["In-app"]),
            email: Boolean(flags.Email),
            sms: Boolean(flags.SMS),
            whatsapp: Boolean(flags.WhatsApp),
          };
        }),
      },
    );
    const data = unwrapData<unknown>(payload) ?? payload;
    const returned = asRecord(data).settings;
    return Array.isArray(returned) ? mapNotificationSettings(payload) : s;
  }
  async saveReminderDays(days: number) {
    await this.http.patch<unknown>(
      "/admin/notification-settings/reminder-days",
      { reminder_days: [days] },
    );
  }
  currentAdmin(_role: AdminRole) {
    return this.http.get<AdminUser>("/admin/me");
  }
  async getPaystackBalance(): Promise<AdminPaystackBalance> {
    const payload = await this.http.get<unknown>("/admin/paystack/balance");
    const unwrapped = unwrapData<unknown>(payload);
    const root = asRecord(unwrapped);
    const list = Array.isArray(unwrapped)
      ? unwrapped
      : Array.isArray(root.balances)
        ? (root.balances as unknown[])
        : null;
    const target = list
      ? asRecord(
          list.find(
            (item) =>
              String(asRecord(item).currency ?? "").toUpperCase() === "NGN",
          ) ?? list[0],
        )
      : root;
    const balanceKobo =
      readApiKobo(target, [
        "balance_kobo",
        "available_balance_kobo",
        "balanceKobo",
        "balance",
        "available_balance",
        "amount_kobo",
        "amount",
      ]) ??
      readApiKobo(root, [
        "balance_kobo",
        "available_balance_kobo",
        "balanceKobo",
        "balance",
        "available_balance",
        "amount_kobo",
        "amount",
      ]) ??
      0;
    return {
      balanceKobo,
      currency: readString(target.currency, root.currency) ?? "NGN",
      checkedAt:
        readString(
          target.checked_at,
          target.updated_at,
          root.checked_at,
          root.updated_at,
        ) ?? null,
    };
  }
  async listWalletWithdrawals(
    query?: AdminWalletWithdrawalQuery,
  ): Promise<AdminWalletWithdrawalPage> {
    const p = new URLSearchParams();
    if (query?.status) p.set("status", query.status);
    if (query?.needsAttention) p.set("needs_attention", "1");
    if (query?.search?.trim()) p.set("search", query.search.trim());
    if (query?.from) p.set("from", query.from);
    if (query?.to) p.set("to", query.to);
    if (query?.page && query.page > 1) p.set("page", String(query.page));
    if (query?.perPage) p.set("per_page", String(query.perPage));
    const qs = p.toString();
    const payload = await this.http.get<unknown>(
      `/admin/wallet-withdrawals${qs ? `?${qs}` : ""}`,
    );
    const rows = readRecordList(payload, [
      "withdrawals",
      "wallet_withdrawals",
      "items",
    ]).map(mapAdminWalletWithdrawal);
    const metaRec = asRecord(asRecord(payload).meta);
    const total = Math.trunc(readNumber(metaRec.total) ?? rows.length);
    const perPage = Math.trunc(
      readNumber(metaRec.per_page, metaRec.perPage) ?? query?.perPage ?? 15,
    );
    const currentPage = Math.trunc(
      readNumber(metaRec.current_page, metaRec.currentPage) ?? query?.page ?? 1,
    );
    const lastPage = Math.max(
      1,
      Math.trunc(
        readNumber(metaRec.last_page, metaRec.lastPage) ??
          Math.ceil(total / Math.max(1, perPage)),
      ),
    );
    const countsRec = asRecord(metaRec.counts);
    const amountsRec = asRecord(metaRec.amounts);
    const counts: Record<string, number> = {};
    for (const [k, v] of Object.entries(countsRec)) {
      const n = readNumber(v);
      if (n != null) counts[k] = Math.trunc(n);
    }
    const amountsKobo: Record<string, Kobo> = {};
    for (const [k, v] of Object.entries(amountsRec)) {
      const n = readNumber(v);
      if (n != null) amountsKobo[k] = koboFromApi(n);
    }
    const hasSummary =
      Object.keys(counts).length > 0 || Object.keys(amountsKobo).length > 0;
    return {
      data: rows,
      meta: {
        current_page: currentPage,
        per_page: perPage,
        last_page: lastPage,
        total,
      },
      ...(hasSummary ? { summary: { counts, amountsKobo } } : {}),
    };
  }
  async getWalletWithdrawal(id: string): Promise<AdminWalletWithdrawal> {
    const payload = await this.http.get<unknown>(
      `/admin/wallet-withdrawals/${encodeURIComponent(id)}`,
    );
    return mapAdminWalletWithdrawal(unwrapData<unknown>(payload) ?? payload);
  }
  async approveWalletWithdrawal(id: string): Promise<AdminWalletWithdrawal> {
    const payload = await this.http.post<unknown>(
      `/admin/wallet-withdrawals/${encodeURIComponent(id)}/approve`,
    );
    return mapAdminWalletWithdrawal(unwrapData<unknown>(payload) ?? payload);
  }
  async rejectWalletWithdrawal(
    id: string,
    reason?: string,
  ): Promise<AdminWalletWithdrawal> {
    const body = reason?.trim() ? { reason: reason.trim() } : {};
    const payload = await this.http.post<unknown>(
      `/admin/wallet-withdrawals/${encodeURIComponent(id)}/reject`,
      body,
    );
    return mapAdminWalletWithdrawal(unwrapData<unknown>(payload) ?? payload);
  }
  async requestWalletWithdrawalReleaseCode(
    id: string,
    password: string,
  ): Promise<{ message: string }> {
    const payload = await this.http.post<unknown>(
      `/admin/wallet-withdrawals/${encodeURIComponent(id)}/release-code`,
      { password },
    );
    const msg =
      readString(asRecord(payload).message) ??
      "A 6-digit release code has been emailed to your account.";
    return { message: msg };
  }
  async releaseWalletWithdrawal(
    id: string,
    code: string,
  ): Promise<AdminWalletWithdrawal> {
    const payload = await this.http.post<unknown>(
      `/admin/wallet-withdrawals/${encodeURIComponent(id)}/release`,
      { code: code.trim() },
    );
    return mapAdminWalletWithdrawal(unwrapData<unknown>(payload) ?? payload);
  }
  async verifyWalletWithdrawal(id: string): Promise<AdminWalletWithdrawal> {
    const payload = await this.http.post<unknown>(
      `/admin/wallet-withdrawals/${encodeURIComponent(id)}/verify`,
    );
    return mapAdminWalletWithdrawal(unwrapData<unknown>(payload) ?? payload);
  }
  async getCompanyBankAccount(): Promise<CompanyBankAccount | null> {
    const payload = await this.http.get<unknown>(
      "/admin/settings/company-bank-account",
    );
    return mapCompanyBankAccount(unwrapData<unknown>(payload) ?? payload);
  }
  async saveCompanyBankAccount(
    input: CompanyBankAccount,
  ): Promise<CompanyBankAccount> {
    const payload = await this.http.put<unknown>(
      "/admin/settings/company-bank-account",
      {
        bank_name: input.bankName.trim(),
        account_number: input.accountNumber.trim(),
        account_name: input.accountName.trim(),
      },
    );
    return (
      mapCompanyBankAccount(unwrapData<unknown>(payload) ?? payload) ?? {
        bankName: input.bankName.trim(),
        accountNumber: input.accountNumber.trim(),
        accountName: input.accountName.trim(),
      }
    );
  }
  async listBankTransfers(
    query: BankTransferQuery = {},
  ): Promise<BankTransferListPage> {
    const params = buildBankTransferParams(query);
    const qs = params.toString();
    const payload = await this.http.get<unknown>(
      `/admin/bank-transfers${qs ? `?${qs}` : ""}`,
    );
    return mapBankTransferListPage(payload);
  }
  async approveBankTransfer(id: string): Promise<BankTransferRecord> {
    const payload = await this.http.post<unknown>(
      `/admin/bank-transfers/${encodeURIComponent(id)}/approve`,
    );
    return mapBankTransferRecord(unwrapData<unknown>(payload) ?? payload);
  }
  async rejectBankTransfer(
    id: string,
    reason: string,
  ): Promise<BankTransferRecord> {
    const payload = await this.http.post<unknown>(
      `/admin/bank-transfers/${encodeURIComponent(id)}/reject`,
      { reason: reason.trim() },
    );
    return mapBankTransferRecord(unwrapData<unknown>(payload) ?? payload);
  }
  async getContributionExtremes(year: number): Promise<ContributionExtremes> {
    const payload = await this.http.get<unknown>(
      `/admin/savings/contribution-extremes?year=${year}`,
    );
    return mapContributionExtremes(unwrapData<unknown>(payload) ?? payload, year);
  }
  async listPayoutAccountChangeRequests(
    query: PayoutAccountChangeQuery = {},
  ): Promise<PayoutAccountChangeListPage> {
    const params = new URLSearchParams();
    if (query.status && query.status !== "all") {
      params.set("status", query.status);
    }
    if (query.search?.trim()) params.set("search", query.search.trim());
    if (query.per_page) params.set("per_page", String(query.per_page));
    if (query.page && query.page > 1) params.set("page", String(query.page));
    const qs = params.toString();
    const payload = await this.http.get<unknown>(
      `/admin/payout-accounts/change-requests${qs ? `?${qs}` : ""}`,
    );
    return mapPayoutAccountChangeListPage(payload);
  }
  async approvePayoutAccountChangeRequest(
    id: string,
  ): Promise<AdminPayoutAccountChangeRequest> {
    const payload = await this.http.post<unknown>(
      `/admin/payout-accounts/change-requests/${encodeURIComponent(id)}/approve`,
    );
    return mapPayoutAccountChangeRequest(
      unwrapData<unknown>(payload) ?? payload,
    );
  }
  async rejectPayoutAccountChangeRequest(
    id: string,
    reason: string,
  ): Promise<AdminPayoutAccountChangeRequest> {
    const payload = await this.http.post<unknown>(
      `/admin/payout-accounts/change-requests/${encodeURIComponent(id)}/reject`,
      { reason: reason.trim() },
    );
    return mapPayoutAccountChangeRequest(
      unwrapData<unknown>(payload) ?? payload,
    );
  }
}

function mapPayoutAccountSummary(
  raw: unknown,
): PayoutAccountSummary | null {
  const r = asRecord(raw);
  const bankName =
    readString(r.bank_name, r.bankName, r.bank) ?? "";
  const bankCode = readString(r.bank_code, r.bankCode);
  const accountNumber =
    readString(
      r.account_number_masked,
      r.accountNumberMasked,
      r.account_number,
      r.accountNumber,
    ) ?? "";
  const accountName =
    readString(r.account_name, r.accountName) ?? "";
  if (!bankName && !accountNumber && !accountName) return null;
  return {
    bankName: bankName || "Bank",
    bankCode,
    accountNumber,
    accountName,
  };
}

function normalizePayoutChangeStatus(
  raw?: string | null,
): PayoutAccountChangeStatus {
  const s = (raw ?? "").toLowerCase().trim();
  if (s === "approved" || s === "completed") return "approved";
  if (s === "rejected" || s === "declined") return "rejected";
  return "pending";
}

function mapPayoutAccountChangeRequest(
  raw: unknown,
): AdminPayoutAccountChangeRequest {
  const root = asRecord(raw);
  const r = asRecord(root.change_request ?? root.request ?? root);
  const memberObj = asRecord(r.member ?? r.user ?? root.member ?? root.user);
  const firstName = readString(memberObj.first_name, memberObj.firstName) ?? "";
  const lastName = readString(memberObj.last_name, memberObj.lastName) ?? "";
  const memberName =
    readString(
      r.member_name,
      r.memberName,
      memberObj.full_name,
      memberObj.name,
    ) ??
    (`${firstName} ${lastName}`.trim() ||
      readString(memberObj.email) ||
      "Member");
  const memberId =
    readString(memberObj.id, r.user_id, r.member_uuid) ?? "";
  const memberCode =
    readString(
      r.member_code,
      memberObj.member_id,
      memberObj.memberId,
      r.member_id,
    ) ?? memberId;

  const currentAccount = mapPayoutAccountSummary(
    r.current_account ??
      r.old_account ??
      r.previous_account ??
      r.existing_account ??
      memberObj.payout_account,
  );
  const requestedAccount =
    mapPayoutAccountSummary(
      r.requested_account ??
        r.new_account ??
        r.payout_account ??
        {
          bank_name: r.bank_name ?? r.new_bank_name,
          bank_code: r.bank_code ?? r.new_bank_code,
          account_number: r.account_number ?? r.new_account_number,
          account_number_masked: r.account_number_masked,
          account_name: r.account_name ?? r.new_account_name,
        },
    ) ?? {
      bankName: readString(r.bank_name, r.new_bank_name) ?? "Bank",
      bankCode: readString(r.bank_code, r.new_bank_code),
      accountNumber:
        readString(r.account_number, r.new_account_number) ?? "",
      accountName:
        readString(r.account_name, r.new_account_name) ?? "",
    };

  const reviewerObj = asRecord(r.reviewed_by ?? r.approved_by ?? r.rejected_by);

  return {
    id: readString(r.id, root.id) ?? "",
    memberId,
    memberCode,
    memberName,
    memberEmail: readString(memberObj.email, r.member_email),
    currentAccount,
    requestedAccount,
    reason: readString(r.reason, r.change_reason) ?? "",
    status: normalizePayoutChangeStatus(readString(r.status, root.status)),
    statusLabel: readString(r.status_label, r.statusLabel),
    rejectionReason:
      readString(r.rejection_reason, r.decision_reason, r.admin_reason) ?? null,
    createdAt:
      readString(r.created_at, r.requested_at) ?? new Date().toISOString(),
    reviewedAt:
      readString(r.reviewed_at, r.approved_at, r.rejected_at) ?? null,
    reviewedBy:
      readString(
        r.reviewed_by_name,
        reviewerObj.full_name,
        reviewerObj.name,
        typeof r.reviewed_by === "string" ? r.reviewed_by : undefined,
      ) ?? null,
  };
}

function mapPayoutAccountChangeListPage(
  payload: unknown,
): PayoutAccountChangeListPage {
  const root = asRecord(payload);
  const unwrapped = unwrapData<unknown>(payload);
  const dataObj = asRecord(unwrapped);
  const rawList = Array.isArray(unwrapped)
    ? unwrapped
    : Array.isArray(dataObj.items)
      ? dataObj.items
      : Array.isArray(dataObj.data)
        ? dataObj.data
        : Array.isArray(dataObj.requests)
          ? dataObj.requests
          : [];
  const data = rawList.map(mapPayoutAccountChangeRequest);
  const metaRaw = asRecord(root.meta ?? dataObj.meta);
  const countsRaw = asRecord(metaRaw.counts);
  const hasCounts = Object.keys(countsRaw).length > 0;
  const counts: Partial<PayoutAccountChangeCounts> | undefined = hasCounts
    ? {
        all: Number(countsRaw.all ?? countsRaw.total ?? data.length),
        pending: Number(countsRaw.pending ?? 0),
        approved: Number(countsRaw.approved ?? 0),
        rejected: Number(countsRaw.rejected ?? countsRaw.declined ?? 0),
      }
    : undefined;
  return {
    data,
    meta: {
      current_page: Number(metaRaw.current_page ?? 1),
      per_page: Number(metaRaw.per_page ?? (data.length || 15)),
      last_page: Number(metaRaw.last_page ?? 1),
      total: Number(metaRaw.total ?? data.length),
      counts,
    },
  };
}

function mapExtremeEntry(
  raw: unknown,
  fallbackAmount?: unknown,
): ContributionExtremeEntry | null {
  if (typeof raw === "number" || typeof raw === "string") {
    const num = Number(raw);
    if (!Number.isFinite(num)) return null;
    return { amountKobo: naira(num) };
  }
  const r = asRecord(raw);
  const amountRaw =
    r.amount ??
    r.total_saved ??
    r.total_contributions ??
    r.total ??
    r.saved ??
    r.value ??
    fallbackAmount;
  if (amountRaw === undefined || amountRaw === null || amountRaw === "") {
    return null;
  }
  const amountNum = Number(amountRaw);
  if (!Number.isFinite(amountNum)) return null;
  const memberObj = asRecord(r.member ?? r.user);
  const memberName = readString(
    r.member_name,
    r.memberName,
    r.full_name,
    r.name,
    memberObj.full_name,
    memberObj.name,
  );
  const memberId = readString(
    r.member_code,
    r.member_id,
    r.memberId,
    memberObj.member_id,
    memberObj.member_code,
    memberObj.id,
  );
  return {
    amountKobo: naira(amountNum),
    memberId,
    memberName,
  };
}

function mapContributionExtremes(
  raw: unknown,
  fallbackYear: number,
): ContributionExtremes {
  const r = asRecord(raw);
  const year = readNumber(r.year) ?? fallbackYear;
  const minRaw =
    r.minimum ??
    r.lowest ??
    r.min ??
    r.minimum_savings ??
    r.lowest_savings ??
    r.min_contribution ??
    r.minimum_contribution;
  const maxRaw =
    r.maximum ??
    r.highest ??
    r.max ??
    r.maximum_savings ??
    r.highest_savings ??
    r.max_contribution ??
    r.maximum_contribution;
  return {
    year,
    minimum: mapExtremeEntry(
      minRaw,
      r.min_amount ?? r.minimum_amount ?? r.lowest_amount,
    ),
    maximum: mapExtremeEntry(
      maxRaw,
      r.max_amount ?? r.maximum_amount ?? r.highest_amount,
    ),
  };
}

const WITHDRAWAL_STATUS_LABELS: Record<AdminWalletWithdrawalStatus, string> = {
  requested: "Awaiting review",
  approved: "Awaiting release",
  processing: "Processing",
  paid: "Paid",
  rejected: "Rejected",
  cancelled: "Cancelled",
  failed: "Failed",
  reversed: "Reversed",
};

function mapAdminWalletWithdrawal(raw: unknown): AdminWalletWithdrawal {
  const root = asRecord(raw);
  const r = asRecord(root.withdrawal ?? root.wallet_withdrawal ?? root);
  const member = asRecord(r.member ?? r.user);
  const dest = asRecord(
    r.destination ?? r.bank_account ?? r.payout_account ?? r,
  );
  const statusRaw = (readString(r.status) ?? "requested").toLowerCase();
  const validStatuses: AdminWalletWithdrawalStatus[] = [
    "requested",
    "approved",
    "processing",
    "paid",
    "rejected",
    "cancelled",
    "failed",
    "reversed",
  ];
  const status: AdminWalletWithdrawalStatus = validStatuses.includes(
    statusRaw as AdminWalletWithdrawalStatus,
  )
    ? (statusRaw as AdminWalletWithdrawalStatus)
    : "requested";

  const memberName =
    readPersonName(member) ||
    readString(r.member_name, r.memberName) ||
    "Member";
  const bankName =
    readString(
      dest.bank_name,
      dest.bankName,
      dest.bank,
      r.bank_name,
      r.bankName,
    ) ?? "—";
  const accountNumber =
    readString(
      dest.account_number,
      dest.accountNumber,
      dest.account_number_masked,
      dest.masked_account_number,
      dest.account_number_last_four,
      r.account_number,
      r.account_number_masked,
    ) ?? "—";
  const accountName =
    readString(
      dest.account_name,
      dest.accountName,
      r.account_name,
      r.accountName,
    ) ?? "—";

  const amountNaira = readNumber(r.amount);
  const amountKobo =
    r.amount_kobo !== undefined
      ? Math.round(Number(r.amount_kobo) || 0)
      : amountNaira !== undefined
        ? naira(amountNaira)
        : koboFromApi(readString(r.amount));

  return {
    id: readString(r.id, r.reference) ?? "",
    reference: readString(r.reference, r.id) ?? "",
    amountKobo,
    status,
    statusLabel:
      readString(r.status_label, r.statusLabel) ??
      WITHDRAWAL_STATUS_LABELS[status],
    note: readString(r.note) ?? null,
    memberId: readString(member.id, r.member_id, r.user_id) ?? "",
    memberCode:
      readString(member.member_id, member.memberCode, r.member_code) ?? "",
    memberName,
    memberEmail: readString(member.email, r.member_email) ?? null,
    bankName,
    bankCode: readString(dest.bank_code, dest.bankCode, r.bank_code) ?? null,
    accountNumber,
    accountName,
    nameMatches:
      typeof r.name_matches === "boolean"
        ? r.name_matches
        : typeof dest.name_matches === "boolean"
          ? dest.name_matches
          : null,
    securityHoldUntil:
      readString(
        r.security_hold_until,
        member.security_hold_until,
        r.securityHoldUntil,
      ) ?? null,
    needsAttention: Boolean(r.needs_attention ?? r.needsAttention),
    rejectionReason:
      readString(r.rejection_reason, r.rejectionReason, r.reason) ?? null,
    failureReason: readString(r.failure_reason, r.failureReason) ?? null,
    gatewayReference:
      readString(
        r.gateway_reference,
        r.transfer_reference,
        r.paystack_reference,
      ) ?? null,
    approvedBy:
      readPersonName(r.approved_by ?? r.approver) ??
      readString(r.approved_by_name) ??
      null,
    approvedAt: readString(r.approved_at, r.approvedAt) ?? null,
    releasedBy:
      readPersonName(r.released_by ?? r.releaser) ??
      readString(r.released_by_name) ??
      null,
    releasedAt: readString(r.released_at, r.releasedAt) ?? null,
    paidAt: readString(r.paid_at, r.paidAt, r.completed_at) ?? null,
    createdAt:
      readString(r.created_at, r.requested_at, r.createdAt) ??
      new Date().toISOString(),
    updatedAt: readString(r.updated_at, r.updatedAt) ?? null,
  };
}

interface ApiWalletSummary {
  balance?: string | number;
  pending_topups?: string | number;
  pending_withdrawals?: string | number;
}

interface ApiWalletTransaction {
  id?: string;
  reference?: string;
  type?: string;
  type_label?: string;
  direction?: string;
  amount?: string | number;
  status?: string;
  status_label?: string;
  channel?: string;
  note?: string | null;
  failure_reason?: string | null;
  completed_at?: string | null;
  created_at?: string;
}

interface ApiWalletFundData {
  transaction?: ApiWalletTransaction;
  payment?: {
    gateway?: string;
    reference?: string;
    authorization_url?: string;
    access_code?: string;
    status?: string;
  };
  wallet?: ApiWalletSummary;
  balance?: string | number;
}

function mapWalletEntry(t: ApiWalletTransaction): WalletEntry {
  const typeLower = (t.type ?? "").toLowerCase();
  let kind: WalletEntryKind = "Adjustment";
  if (
    typeLower === "topup" ||
    typeLower === "top_up" ||
    typeLower === "deposit"
  ) {
    kind = "TopUp";
  } else if (typeLower === "withdrawal" || typeLower === "withdraw") {
    kind = "Withdrawal";
  } else if (typeLower === "contribution") {
    kind = "Contribution";
  } else if (typeLower === "payout") {
    kind = "Payout";
  }

  const dirLower = (t.direction ?? "").toLowerCase();
  const direction: WalletEntry["direction"] =
    dirLower === "debit" || kind === "Withdrawal" || kind === "Contribution"
      ? "Debit"
      : "Credit";

  const statusLower = (t.status ?? "").toLowerCase();
  let status: TransactionStatus = "Pending";
  if (["confirmed", "successful", "paid", "completed"].includes(statusLower)) {
    status = "Successful";
  } else if (statusLower === "processing") {
    status = "Processing";
  } else if (
    ["failed", "declined", "cancelled", "abandoned"].includes(statusLower)
  ) {
    status = "Failed";
  }

  return {
    id: t.id || t.reference || `WE-${Date.now()}`,
    reference: t.reference || t.id || "",
    memberId: "",
    kind,
    direction,
    amountKobo: koboFromApi(t.amount),
    status,
    note: t.note || undefined,
    failureReason: t.failure_reason || undefined,
    createdAt: t.completed_at || t.created_at || new Date().toISOString(),
  };
}

export class HttpWalletRepository implements WalletRepository {
  constructor(private readonly http: HttpClient) {}

  async getSnapshot(memberId: string): Promise<WalletSnapshot> {
    const [walletPayload, txPage] = await Promise.all([
      this.http.get<ApiEnvelope<ApiWalletSummary> | ApiWalletSummary>(
        "/wallet",
      ),
      this.listTransactions({ per_page: 100, page: 1 }).catch(() => ({
        data: [] as WalletEntry[],
        meta: { current_page: 1, per_page: 100, last_page: 1, total: 0 },
      })),
    ]);
    const w = unwrapData(walletPayload);
    return {
      memberId,
      availableKobo: koboFromApi(w?.balance),
      pendingDepositKobo: koboFromApi(w?.pending_topups),
      pendingWithdrawalKobo: koboFromApi(w?.pending_withdrawals),
      entries: txPage.data,
      withdrawals: [],
    };
  }

  async listTransactions(
    query: WalletTransactionsQuery = {},
  ): Promise<WalletTransactionsPage> {
    const p = new URLSearchParams();
    if (query.filter) p.set("filter", query.filter);
    if (query.per_page) p.set("per_page", String(query.per_page));
    if (query.page) p.set("page", String(query.page));
    const qs = p.toString();
    const payload = await this.http.get<
      ApiEnvelope<ApiWalletTransaction[]> | ApiWalletTransaction[]
    >(`/wallet/transactions${qs ? `?${qs}` : ""}`);
    const raw = unwrapData(payload) ?? [];
    const data = raw.map(mapWalletEntry);
    const perPage = query.per_page ?? 15;
    const page = query.page ?? 1;
    return {
      data,
      meta: readPageMeta(payload, {
        current_page: page,
        per_page: perPage,
        last_page: 1,
        total: data.length,
      }),
    };
  }

  async initiateFund(amountKobo: Kobo): Promise<WalletFundInitiated> {
    const amountNaira = Number((amountKobo / 100).toFixed(2));
    const payload = await this.http.post<
      ApiEnvelope<ApiWalletFundData> | ApiWalletFundData
    >("/wallet/fund", { amount: amountNaira });
    const data = unwrapData(payload);
    const tx = data?.transaction
      ? mapWalletEntry(data.transaction)
      : {
          id: `WE-${Date.now()}`,
          reference: data?.payment?.reference ?? `IWH-WAL-${Date.now()}`,
          memberId: "",
          kind: "TopUp" as const,
          direction: "Credit" as const,
          amountKobo,
          status: "Pending" as const,
          createdAt: new Date().toISOString(),
        };
    const payment = data?.payment;
    const ref = payment?.reference || tx.reference;
    return {
      transaction: tx,
      intent: {
        reference: ref,
        amountKobo,
        platformChargeKobo: 0,
        allocations: [],
        email: "",
        authorizationUrl: payment?.authorization_url,
        accessCode: payment?.access_code,
      },
    };
  }

  async verifyFund(
    reference: string,
    amountKobo: Kobo,
  ): Promise<WalletFundVerified> {
    const amountNaira = Number((amountKobo / 100).toFixed(2));
    const payload = await this.http.post<
      ApiEnvelope<ApiWalletFundData> | ApiWalletFundData
    >(`/wallet/fund/${encodeURIComponent(reference)}/verify`, {
      amount: amountNaira,
    });
    const data = unwrapData(payload);
    const tx = data?.transaction
      ? mapWalletEntry(data.transaction)
      : {
          id: reference,
          reference,
          memberId: "",
          kind: "TopUp" as const,
          direction: "Credit" as const,
          amountKobo,
          status: "Successful" as const,
          createdAt: new Date().toISOString(),
        };
    const balRaw = data?.wallet?.balance ?? data?.balance;
    return {
      transaction: tx,
      balanceKobo: balRaw != null ? koboFromApi(balRaw) : undefined,
    };
  }

  async requestTopUp(
    _memberId: string,
    amountKobo: Kobo,
  ): Promise<WalletEntry> {
    const res = await this.initiateFund(amountKobo);
    return res.transaction;
  }

  async getWithdrawalFee(amountKobo: Kobo): Promise<WalletWithdrawalFee> {
    const amountNaira = Number((amountKobo / 100).toFixed(2));
    const payload = await this.http.get<
      | ApiEnvelope<{
          amount?: string | number;
          fee?: string | number;
          total?: string | number;
          available_balance?: string | number;
          sufficient?: boolean;
        }>
      | {
          amount?: string | number;
          fee?: string | number;
          total?: string | number;
          available_balance?: string | number;
          sufficient?: boolean;
        }
    >(
      `/wallet/withdrawals/fee?amount=${encodeURIComponent(String(amountNaira))}`,
    );
    const d = unwrapData(payload);
    const amt = d?.amount != null ? koboFromApi(d.amount) : amountKobo;
    const fee = d?.fee != null ? koboFromApi(d.fee) : 0;
    const total = d?.total != null ? koboFromApi(d.total) : amt + fee;
    const available =
      d?.available_balance != null ? koboFromApi(d.available_balance) : 0;
    return {
      amountKobo: amt,
      feeKobo: fee,
      totalKobo: total,
      availableBalanceKobo: available,
      sufficient: Boolean(d?.sufficient ?? available >= total),
    };
  }

  async requestWithdrawal(
    memberId: string,
    amountKobo: Kobo,
  ): Promise<WalletWithdrawal> {
    const payload = await this.http.post<
      ApiEnvelope<ApiWalletTransaction> | ApiWalletTransaction
    >("/wallet/withdraw", {
      amount: Number((amountKobo / 100).toFixed(2)),
    });
    const d = unwrapData(payload);
    const statusLower = (d?.status_label ?? d?.status ?? "").toLowerCase();
    const status: WalletWithdrawal["status"] =
      statusLower === "paid" ||
      statusLower === "completed" ||
      statusLower === "successful"
        ? "Paid"
        : statusLower === "failed" || statusLower === "rejected"
          ? "Failed"
          : "Processing";
    return {
      id: d?.id || d?.reference || `WR-${Date.now()}`,
      reference: d?.reference || d?.id || "",
      memberId,
      amountKobo: d?.amount != null ? koboFromApi(d.amount) : amountKobo,
      status,
      bankName: "",
      accountNumber: "",
      accountName: "",
      createdAt: d?.created_at || new Date().toISOString(),
      completedAt: d?.completed_at || undefined,
    };
  }
}
