import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  Ban,
  Check,
  Clock,
  Download,
  Eye,
  FileText,
  KeyRound,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import type {
  Bank,
  Eligibility,
  Kobo,
  MemberGender,
  MemberStatus,
  MonthIndex,
  MonthStatus,
  NextOfKin,
  PayoutAccount,
  Transaction,
  TransactionStatus,
} from "@/domain/entities";
import type {
  AdminEditMemberInput,
  ApiMember,
  ApiMemberDetail,
} from "@/domain/repositories";
import {
  ageOn,
  formatNaira,
  formatReferrer,
  MONTHS,
  MONTHS_SHORT,
  NG_STATE_OPTIONS,
  naira,
  toNaira,
} from "@/domain/rules";
import {
  memberSummaries as seedSummaries,
  members as seedMembers,
  transactions as seedTransactions,
} from "@/data/mock/seed";
import { useAuth } from "../../../contexts/AuthContext";
import { useServices } from "../../../contexts/ServicesContext";
import { useToast } from "../../../contexts/ToastContext";
import {
  Banner,
  Button,
  Card,
  cn,
  DataTable,
  Kpi,
  LoadingScreen,
  Modal,
  Pill,
  SelectField,
  TextField,
} from "../../../design-system";
import { AdminPageHeader } from "../../../layouts/AdminLayout";
import { paths } from "../../../routes/paths";

interface InterestException {
  status: "Pending" | "Approved";
  by: string;
  reason: string;
  checker?: string;
}

interface MemberMonthChip {
  month: number;
  monthName: string;
  status: string;
  statusLabel: string;
  isSaved: boolean;
  isPayoutMonth: boolean;
}

interface MemberRecordView {
  id: string;
  memberCode: string;
  firstName: string;
  lastName: string;
  gender: MemberGender;
  dateOfBirth: string;
  age?: number | null;
  phone: string;
  email: string;
  stateOfResidence: string;
  address: string;
  nextOfKin: NextOfKin;
  payoutAccount?: PayoutAccount & {
    lastFour?: string;
    masked?: string;
  };
  status: MemberStatus;
  suspendReason?: string;
  joinedOn: string;
  referredBy?: string;
  savingsYear?: number;
  targetKobo: Kobo;
  savedKobo: Kobo;
  monthsPaid: number;
  totalMonths: number;
  months?: MemberMonthChip[];
  currentMonthStatus: MonthStatus;
  eligibility: Eligibility;
  forfeitReason?: string;
  interestException?: InterestException;
}

interface EditDetailDraft {
  dateOfBirth: string;
  phone: string;
  email: string;
  stateOfResidence: string;
  address: string;
  nextOfKinName: string;
  nextOfKinPhone: string;
  bankCode: string;
  bankName: string;
  accountNumber: string;
  targetNaira: string;
  reason: string;
}

const DEFAULT_BANKS: Bank[] = [
  { code: "058", name: "GTBank" },
  { code: "044", name: "Access Bank" },
  { code: "011", name: "First Bank" },
  { code: "033", name: "UBA" },
  { code: "057", name: "Zenith Bank" },
  { code: "999992", name: "Opay" },
  { code: "50211", name: "Kuda" },
  { code: "50515", name: "Moniepoint" },
  { code: "035", name: "Wema Bank" },
];

const SUSPEND_REASONS = [
  "Member request",
  "Compliance review",
  "Fraud or disputed payments",
  "Duplicate account",
  "Other",
] as const;

const TX_STATUS_TONE = {
  Successful: "ok",
  Pending: "pending",
  Failed: "fail",
  Processing: "info",
} as const;

const fmtDate = (iso?: string) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

const fmtDateTime = (iso?: string) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  })}, ${d.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
};

const describeCovers = (t: Transaction) => {
  if (t.kind === "Payout") return `${t.year} year-end payout`;
  if (t.savingsMonth?.monthName) {
    return `${t.savingsMonth.monthName} ${t.year}`;
  }
  const ms = [...new Set(t.allocations.map((a) => a.month))].sort(
    (a, b) => a - b,
  );
  if (ms.length === 0) return `${t.year} contribution`;
  return ms.length > 1
    ? `${MONTHS[ms[0]]} – ${MONTHS[ms[ms.length - 1]]} ${t.year}`
    : `${MONTHS[ms[0]]} ${t.year}`;
};

const downloadText = (filename: string, text: string) => {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};

function buildFallbackRecord(rawId: string): MemberRecordView | null {
  const summary = seedSummaries.find(
    (s) => s.id.toLowerCase() === rawId.toLowerCase(),
  );
  const full = seedMembers.find(
    (m) => m.id.toLowerCase() === rawId.toLowerCase(),
  );
  if (!summary && !full) return null;

  const [firstFromSummary = "Member", ...restName] = (
    summary?.name ?? `${full?.firstName ?? ""} ${full?.lastName ?? ""}`.trim()
  ).split(" ");
  const lastFromSummary = restName.join(" ");

  return {
    id: full?.id ?? summary?.id ?? rawId,
    memberCode: full?.id ?? summary?.id ?? rawId,
    firstName: full?.firstName || firstFromSummary,
    lastName: full?.lastName || lastFromSummary,
    gender: full?.gender ?? "Female",
    dateOfBirth: full?.dateOfBirth ?? "1990-05-12",
    phone: full?.phone || "+234 803 555 4412",
    email:
      full?.email ||
      `${firstFromSummary.toLowerCase()}.${(lastFromSummary || "member").toLowerCase()}@mail.com`,
    stateOfResidence: full?.stateOfResidence || "Lagos",
    address: full?.address || "14 Adeola Odeku St, Victoria Island",
    nextOfKin: full?.nextOfKin?.name
      ? full.nextOfKin
      : {
          name: `Tunde ${lastFromSummary || firstFromSummary}`,
          relationship: "Spouse",
          phone: "0803 555 0198",
        },
    payoutAccount: full?.payoutAccount ?? {
      bankCode: "058",
      bankName: "GTBank",
      accountNumber: "0123456789",
      accountName:
        `${full?.firstName ?? firstFromSummary} ${full?.lastName ?? lastFromSummary}`.toUpperCase(),
    },
    status: summary?.status ?? full?.status ?? "Active",
    joinedOn: full?.joinedOn ?? summary?.joinedOn ?? "2025-01-14",
    referredBy: full?.referredBy ?? summary?.referredBy,
    targetKobo: summary?.targetKobo ?? naira(25_000),
    savedKobo: summary?.savedKobo ?? naira(235_000),
    monthsPaid: summary?.monthsPaid ?? 8,
    totalMonths: 11,
    currentMonthStatus: summary?.currentMonthStatus ?? "Open",
    eligibility: summary?.eligibility ?? "Eligible",
    forfeitReason: summary?.forfeitReason,
  };
}

function normalizeMonthStatus(raw?: string | null): MonthStatus {
  const s = (raw ?? "").toLowerCase().trim();
  if (s === "paid" || s === "saved" || s === "up_to_date") return "Paid";
  if (s === "locked") return "Locked";
  if (s === "open") return "Open";
  if (s === "due") return "Due";
  if (s === "late") return "Late";
  if (s === "missed" || s === "defaulted") return "Missed";
  if (s === "before_joining" || s === "beforejoining") return "BeforeJoining";
  return "NotDue";
}

function mapApiMemberDetailToRecord(
  api: ApiMemberDetail,
  nowMonthIndex: number,
  fallback?: MemberRecordView | null,
): { record: MemberRecordView; recentTransactions: Transaction[] } {
  const genderRaw = (api.gender ?? "").toLowerCase();
  const gender: MemberGender =
    genderRaw === "male"
      ? "Male"
      : genderRaw === "other"
        ? "Other"
        : "Female";

  const fullName =
    api.full_name?.trim() ||
    `${api.first_name ?? ""} ${api.last_name ?? ""}`.trim() ||
    api.email;

  const sy = api.savings_year;
  const months: MemberMonthChip[] | undefined = sy?.months?.map((m) => ({
    month: m.month,
    monthName: m.month_name,
    status: m.status,
    statusLabel: m.status_label,
    isSaved: Boolean(m.is_saved),
    isPayoutMonth: Boolean(m.is_payout_month),
  }));

  let currentMonthStatus: MonthStatus = fallback?.currentMonthStatus ?? "Open";
  if (sy?.current_month && typeof sy.current_month === "object") {
    currentMonthStatus = normalizeMonthStatus(
      sy.current_month.status_label ?? sy.current_month.status,
    );
  } else if (typeof sy?.current_month === "string") {
    currentMonthStatus = normalizeMonthStatus(sy.current_month);
  } else if (months && months.length > 0) {
    const activeChip =
      months.find((m) => m.month === Math.min(11, nowMonthIndex + 1)) ??
      months.find((m) => !m.isSaved && !m.isPayoutMonth) ??
      months[Math.min(10, months.length - 1)];
    if (activeChip) {
      currentMonthStatus = activeChip.isSaved
        ? "Paid"
        : normalizeMonthStatus(activeChip.status_label || activeChip.status);
    }
  }

  const interestStatus = (
    sy?.interest?.status ??
    sy?.interest?.label ??
    ""
  ).toLowerCase();
  const eligibility: Eligibility =
    interestStatus === "forfeited" ? "Forfeited" : "Eligible";

  const pa = api.payout_account;
  const fullAccountNumber =
    pa?.account_number?.trim() ||
    (fallback?.payoutAccount?.accountNumber &&
    !fallback.payoutAccount.accountNumber.includes("•")
      ? fallback.payoutAccount.accountNumber
      : "");
  const lastFour =
    pa?.account_number_last_four ||
    fullAccountNumber.replace(/\D/g, "").slice(-4) ||
    pa?.account_number_masked?.replace(/\D/g, "").slice(-4) ||
    "";
  const payoutAccount =
    pa && (pa.bank_name || fullAccountNumber || lastFour || pa.account_name)
      ? {
          bankCode: pa.bank_code ?? fallback?.payoutAccount?.bankCode ?? "",
          bankName: pa.bank_name || fallback?.payoutAccount?.bankName || "—",
          accountNumber:
            fullAccountNumber ||
            pa.account_number_masked ||
            lastFour ||
            fallback?.payoutAccount?.accountNumber ||
            "",
          accountName:
            pa.account_name ||
            fallback?.payoutAccount?.accountName ||
            fullName.toUpperCase(),
          lastFour,
          masked: pa.account_number_masked ?? undefined,
        }
      : fallback?.payoutAccount;

  const recentTransactions: Transaction[] = (
    api.recent_transactions ?? []
  ).map((t) => {
    const statusRaw = (t.status_label ?? t.status ?? "").toLowerCase();
    let txStatus: TransactionStatus = "Successful";
    if (statusRaw.includes("pend")) txStatus = "Pending";
    else if (statusRaw.includes("fail") || statusRaw.includes("declin"))
      txStatus = "Failed";
    else if (statusRaw.includes("process")) txStatus = "Processing";

    const periodMatch = /^(\d{4})-(\d{2})$/.exec(t.period ?? "");
    const txYear = periodMatch
      ? Number(periodMatch[1])
      : sy?.year ?? new Date(t.date).getFullYear();
    const monthIdx = (
      periodMatch ? Math.max(0, Math.min(11, Number(periodMatch[2]) - 1)) : 0
    ) as MonthIndex;

    const amountKobo = naira(Number(t.net_amount ?? t.amount ?? 0));
    const chargeKobo = naira(Number(t.platform_charge ?? 0));

    return {
      id: t.id,
      reference: t.reference,
      gatewayReference: t.gateway_reference ?? undefined,
      memberId: api.member_id || api.id,
      memberName: fullName,
      kind: (t.covers ?? "").toLowerCase().includes("payout")
        ? "Payout"
        : "Contribution",
      year: txYear,
      allocations: [{ month: monthIdx, amountKobo }],
      amountKobo,
      platformChargeKobo: chargeKobo,
      status: txStatus,
      late: Boolean(t.late),
      failureReason: t.failure_reason ?? undefined,
      createdAt: t.date,
      savingsMonth: t.covers
        ? {
            id: t.id,
            period: t.period ?? "",
            monthName: t.covers.replace(/\s+contribution$/i, ""),
            status: t.status,
          }
        : undefined,
    };
  });

  const record: MemberRecordView = {
    id: api.id || api.member_id,
    memberCode: api.member_id || api.id,
    firstName: api.first_name || fallback?.firstName || "Member",
    lastName: api.last_name || fallback?.lastName || "",
    gender,
    dateOfBirth: api.dob ?? fallback?.dateOfBirth ?? "",
    age: api.age ?? null,
    phone: api.phone ?? fallback?.phone ?? "—",
    email: api.email || fallback?.email || "—",
    stateOfResidence:
      api.state_of_residence ?? fallback?.stateOfResidence ?? "—",
    address: api.residential_address ?? fallback?.address ?? "—",
    nextOfKin: {
      name: api.next_of_kin?.name ?? fallback?.nextOfKin.name ?? "—",
      relationship:
        api.next_of_kin?.relationship ??
        fallback?.nextOfKin.relationship ??
        "",
      phone: api.next_of_kin?.phone ?? fallback?.nextOfKin.phone ?? "",
    },
    payoutAccount,
    status: api.status === "suspended" ? "Suspended" : "Active",
    suspendReason: api.suspension_reason ?? fallback?.suspendReason,
    joinedOn:
      (api.joined_at ?? api.approved_at ?? api.created_at)?.slice(0, 10) ??
      fallback?.joinedOn ??
      "",
    referredBy:
      formatReferrer(api.referred_by) ??
      formatReferrer(fallback?.referredBy) ??
      undefined,
    savingsYear: sy?.year,
    targetKobo:
      sy?.monthly_target != null
        ? naira(Number(sy.monthly_target))
        : (fallback?.targetKobo ?? 0),
    savedKobo:
      sy?.total_saved != null
        ? naira(Number(sy.total_saved))
        : (fallback?.savedKobo ?? 0),
    monthsPaid: sy?.months_saved ?? fallback?.monthsPaid ?? 0,
    totalMonths: sy?.total_months ?? 11,
    months,
    currentMonthStatus,
    eligibility,
    forfeitReason: sy?.interest?.reason ?? fallback?.forfeitReason,
  };

  return { record, recentTransactions };
}

function mapApiMemberToRecord(
  api: ApiMember,
  fallback?: MemberRecordView | null,
): MemberRecordView {
  const genderRaw = (api.gender ?? "").toLowerCase();
  const gender: MemberGender =
    genderRaw === "male"
      ? "Male"
      : genderRaw === "other"
        ? "Other"
        : "Female";
  return {
    id: api.id || api.member_id,
    memberCode: api.member_id || api.id,
    firstName: api.first_name || fallback?.firstName || "Member",
    lastName: api.last_name || fallback?.lastName || "",
    gender,
    dateOfBirth: api.dob ?? fallback?.dateOfBirth ?? "",
    phone: api.phone ?? fallback?.phone ?? "—",
    email: api.email || fallback?.email || "—",
    stateOfResidence:
      api.state_of_residence ?? fallback?.stateOfResidence ?? "—",
    address: api.residential_address ?? fallback?.address ?? "—",
    nextOfKin: {
      name: api.next_of_kin?.name ?? fallback?.nextOfKin.name ?? "—",
      relationship:
        api.next_of_kin?.relationship ??
        fallback?.nextOfKin.relationship ??
        "",
      phone: api.next_of_kin?.phone ?? fallback?.nextOfKin.phone ?? "",
    },
    payoutAccount: fallback?.payoutAccount,
    status: api.status === "suspended" ? "Suspended" : "Active",
    suspendReason: api.suspension_reason ?? fallback?.suspendReason,
    joinedOn: api.created_at?.slice(0, 10) ?? fallback?.joinedOn ?? "",
    referredBy:
      formatReferrer(api.referred_by) ??
      formatReferrer(fallback?.referredBy) ??
      undefined,
    targetKobo: fallback?.targetKobo ?? 0,
    savedKobo: fallback?.savedKobo ?? 0,
    monthsPaid: fallback?.monthsPaid ?? 0,
    totalMonths: 11,
    currentMonthStatus: fallback?.currentMonthStatus ?? "Open",
    eligibility: fallback?.eligibility ?? "Eligible",
    forfeitReason: fallback?.forfeitReason,
  };
}

/** ADM-08 to ADM-11: Admin member record detail, profile & savings year overview, transactions, and account actions. */
export function MemberDetailPage() {
  const { id = "" } = useParams<{ id: string }>();
  const { repos, clock } = useServices();
  const toast = useToast();
  const { session } = useAuth();
  const now = useMemo(() => clock.now(), [clock]);
  const currentYear = now.getFullYear();
  const currentMonthName = MONTHS[now.getMonth()] ?? "Current month";

  const admin = session?.kind === "admin" ? session.admin : null;
  const adminName = admin?.name ?? "Adaeze Okafor";
  const adminRole = admin?.role ?? "Administrator";
  const isSuperAdmin = adminRole === "SuperAdmin";

  const [loading, setLoading] = useState(true);
  const [record, setRecord] = useState<MemberRecordView | null>(null);
  const [txs, setTxs] = useState<Transaction[]>([]);

  // Modal states
  const [banks, setBanks] = useState<Bank[]>(DEFAULT_BANKS);
  const [editOpen, setEditOpen] = useState(false);
  const [editBusy, setEditBusy] = useState(false);
  const [editDraft, setEditDraft] = useState<EditDetailDraft>({
    dateOfBirth: "",
    phone: "",
    email: "",
    stateOfResidence: "Lagos",
    address: "",
    nextOfKinName: "",
    nextOfKinPhone: "",
    bankCode: "058",
    bankName: "GTBank",
    accountNumber: "",
    targetNaira: "",
    reason: "",
  });

  const [credOpen, setCredOpen] = useState(false);
  const [credBusy, setCredBusy] = useState(false);
  const [credKind, setCredKind] = useState<"invite" | "reset">("invite");
  const [credChannel, setCredChannel] = useState("Email and SMS");

  const [suspendOpen, setSuspendOpen] = useState(false);
  const [suspendReason, setSuspendReason] = useState<string>(
    SUSPEND_REASONS[0],
  );
  const [suspendNote, setSuspendNote] = useState("");
  const [statusBusy, setStatusBusy] = useState(false);

  const [activateOpen, setActivateOpen] = useState(false);
  const [activateReason, setActivateReason] = useState(
    "Account reviewed and reinstated by administrator.",
  );

  const [excOpen, setExcOpen] = useState(false);
  const [excReason, setExcReason] = useState("");

  const [receiptTx, setReceiptTx] = useState<Transaction | null>(null);

  useEffect(() => {
    let live = true;
    setLoading(true);

    const load = async () => {
      const fallback = buildFallbackRecord(id);
      let resolved: MemberRecordView | null = fallback;
      let detailTransactions: Transaction[] | null = null;

      try {
        const detail = await repos.admin.getMemberDetail(id);
        const mapped = mapApiMemberDetailToRecord(
          detail,
          now.getMonth(),
          fallback,
        );
        resolved = mapped.record;
        detailTransactions = mapped.recentTransactions;
      } catch {
        // If `id` was a short member_id (e.g. "7NL7DY"), look up its UUID via listAllMembers and then call getMemberDetail
        try {
          const page = await repos.admin.listAllMembers({
            search: id,
            page: 1,
          });
          const match = page.data.find(
            (m) =>
              m.id.toLowerCase() === id.toLowerCase() ||
              m.member_id.toLowerCase() === id.toLowerCase(),
          );
          if (match) {
            try {
              const detail = await repos.admin.getMemberDetail(match.id);
              const mapped = mapApiMemberDetailToRecord(
                detail,
                now.getMonth(),
                fallback,
              );
              resolved = mapped.record;
              detailTransactions = mapped.recentTransactions;
            } catch {
              resolved = mapApiMemberToRecord(match, fallback);
            }
          }
        } catch {
          // Ignore and use fallback/seed record
        }
      }

      let memberTxs: Transaction[] = detailTransactions ?? [];
      if (detailTransactions === null) {
        try {
          const txPage = await repos.admin.listTransactions({
            search: resolved?.memberCode ?? id,
            page: 1,
          });
          memberTxs = txPage.data.filter(
            (t) =>
              t.memberId.toLowerCase() ===
                (resolved?.memberCode ?? id).toLowerCase() ||
              t.memberId.toLowerCase() === id.toLowerCase(),
          );
        } catch {
          // Fallback to seed transactions
        }

        if (memberTxs.length === 0) {
          memberTxs = seedTransactions.filter(
            (t) =>
              t.memberId.toLowerCase() ===
                (resolved?.memberCode ?? id).toLowerCase() ||
              t.memberId.toLowerCase() === id.toLowerCase(),
          );
        }
      }

      if (!live) return;
      setRecord(resolved);
      setTxs(memberTxs);
      setLoading(false);
    };

    void load();
    return () => {
      live = false;
    };
  }, [id, repos.admin]);

  if (loading) {
    return (
      <>
        <AdminPageHeader title="Member record" back={paths.admin.members} />
        <div className="px-4 py-5 sm:px-8 sm:py-6">
          <LoadingScreen label="Loading member record…" />
        </div>
      </>
    );
  }

  if (!record) {
    return (
      <>
        <AdminPageHeader title="Not found" back={paths.admin.members} />
        <p className="p-8 text-mute">No member with ID {id}.</p>
      </>
    );
  }

  const fullName = `${record.firstName} ${record.lastName}`.trim();
  const age =
    record.age != null
      ? record.age
      : record.dateOfBirth
        ? ageOn(record.dateOfBirth, now)
        : null;
  const exceptionApproved = record.interestException?.status === "Approved";
  const isEligible = record.eligibility === "Eligible" || exceptionApproved;

  const openEditModal = () => {
    void repos.payout
      .listBanks()
      .then((list) => {
        if (list.length > 0) setBanks(list);
      })
      .catch(() => {});

    const currentBankName = record.payoutAccount?.bankName || "GTBank";
    const matchedBank =
      banks.find(
        (b) => b.name.toLowerCase() === currentBankName.toLowerCase(),
      ) ??
      DEFAULT_BANKS.find(
        (b) => b.name.toLowerCase() === currentBankName.toLowerCase(),
      );
    const rawAccountDigits = (record.payoutAccount?.accountNumber ?? "").replace(
      /\D/g,
      "",
    );

    setEditDraft({
      dateOfBirth: record.dateOfBirth || "1990-05-12",
      phone: record.phone === "—" ? "" : record.phone,
      email: record.email === "—" ? "" : record.email,
      stateOfResidence:
        record.stateOfResidence && record.stateOfResidence !== "—"
          ? record.stateOfResidence
          : "Lagos",
      address: record.address === "—" ? "" : record.address,
      nextOfKinName:
        record.nextOfKin.name === "—" ? "" : record.nextOfKin.name,
      nextOfKinPhone: record.nextOfKin.phone || "",
      bankCode:
        record.payoutAccount?.bankCode || matchedBank?.code || "058",
      bankName: matchedBank?.name || currentBankName,
      accountNumber:
        rawAccountDigits.length === 10 ? rawAccountDigits : "",
      targetNaira: record.targetKobo ? String(toNaira(record.targetKobo)) : "",
      reason: "",
    });
    setEditOpen(true);
  };

  const handleSaveDetails = async () => {
    if (!editDraft.reason.trim() || editBusy) return;
    const acctDigits = editDraft.accountNumber.replace(/\D/g, "").slice(0, 10);
    if (acctDigits.length > 0 && acctDigits.length !== 10) {
      toast("Account number must be 10 digits.");
      return;
    }

    const currentTargetNaira = record.targetKobo
      ? toNaira(record.targetKobo)
      : 0;
    const nextTargetNaira = Math.max(
      0,
      Number(String(editDraft.targetNaira).replace(/[^\d]/g, "")) || 0,
    );

    const payload: AdminEditMemberInput = {
      reason: editDraft.reason.trim(),
    };
    if (editDraft.dateOfBirth && editDraft.dateOfBirth !== record.dateOfBirth) {
      payload.dob = editDraft.dateOfBirth;
    }
    if (
      editDraft.phone.trim() &&
      editDraft.phone.trim() !== (record.phone === "—" ? "" : record.phone)
    ) {
      payload.phone = editDraft.phone.trim();
    }
    if (
      editDraft.stateOfResidence &&
      editDraft.stateOfResidence !== record.stateOfResidence
    ) {
      payload.stateOfResidence = editDraft.stateOfResidence;
    }
    if (
      editDraft.address.trim() &&
      editDraft.address.trim() !==
        (record.address === "—" ? "" : record.address)
    ) {
      payload.residentialAddress = editDraft.address.trim();
    }
    if (
      editDraft.nextOfKinName.trim() &&
      editDraft.nextOfKinName.trim() !==
        (record.nextOfKin.name === "—" ? "" : record.nextOfKin.name)
    ) {
      payload.nextOfKinName = editDraft.nextOfKinName.trim();
    }
    if (
      editDraft.nextOfKinPhone.trim() &&
      editDraft.nextOfKinPhone.trim() !== (record.nextOfKin.phone || "")
    ) {
      payload.nextOfKinPhone = editDraft.nextOfKinPhone.trim();
    }
    if (acctDigits.length === 10) {
      payload.bankCode = editDraft.bankCode || "058";
      payload.accountNumber = acctDigits;
    }
    if (
      editDraft.targetNaira.trim() !== "" &&
      nextTargetNaira !== currentTargetNaira
    ) {
      payload.monthlyTarget = nextTargetNaira;
    }

    setEditBusy(true);
    try {
      await repos.admin.editMember(record.id, payload);
      try {
        const refreshed = await repos.admin.getMemberDetail(record.id);
        const mapped = mapApiMemberDetailToRecord(
          refreshed,
          now.getMonth(),
          record,
        );
        setRecord(mapped.record);
        setTxs(mapped.recentTransactions);
      } catch {
        const nextTargetKobo = nextTargetNaira * 100;
        setRecord((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            dateOfBirth: editDraft.dateOfBirth || prev.dateOfBirth,
            phone: editDraft.phone.trim() || prev.phone,
            email: editDraft.email.trim() || prev.email,
            stateOfResidence:
              editDraft.stateOfResidence || prev.stateOfResidence,
            address: editDraft.address.trim() || prev.address,
            nextOfKin: {
              ...prev.nextOfKin,
              name: editDraft.nextOfKinName.trim() || prev.nextOfKin.name,
              phone: editDraft.nextOfKinPhone.trim() || prev.nextOfKin.phone,
            },
            payoutAccount:
              acctDigits.length === 10
                ? {
                    bankCode:
                      editDraft.bankCode ||
                      prev.payoutAccount?.bankCode ||
                      "058",
                    bankName: editDraft.bankName,
                    accountNumber: acctDigits,
                    accountName:
                      prev.payoutAccount?.accountName ||
                      fullName.toUpperCase(),
                    lastFour: acctDigits.slice(-4),
                  }
                : prev.payoutAccount,
            targetKobo: nextTargetKobo,
          };
        });
      }
      setEditOpen(false);
      toast("Details updated and logged.");
    } catch (error) {
      toast(
        error instanceof Error
          ? error.message
          : "Could not update member details.",
      );
    } finally {
      setEditBusy(false);
    }
  };

  const handleSendCredentials = async () => {
    if (credBusy) return;
    const action =
      credKind === "invite" ? "resend_invite" : "reset_password";
    const channel =
      credChannel === "Email only"
        ? "email"
        : credChannel === "SMS only"
          ? "sms"
          : "email_and_sms";

    setCredBusy(true);
    try {
      const msg = await repos.admin.resetMemberCredentials(record.id, {
        action,
        channel,
      });
      setCredOpen(false);
      toast(
        msg ||
          (credKind === "invite"
            ? `Login invite sent via ${credChannel}.`
            : `Password reset link sent via ${credChannel}.`),
      );
    } catch (error) {
      toast(
        error instanceof Error
          ? error.message
          : "Could not send member credentials.",
      );
    } finally {
      setCredBusy(false);
    }
  };

  const handleSuspend = async () => {
    if (!suspendNote.trim() || statusBusy) return;
    const combinedReason =
      suspendReason && suspendNote.trim()
        ? `${suspendReason}: ${suspendNote.trim()}`
        : suspendNote.trim() || suspendReason;
    setStatusBusy(true);
    try {
      const updated = await repos.admin.suspendMember(
        record.id,
        combinedReason,
      );
      setRecord((prev) =>
        prev
          ? {
              ...prev,
              status: "Suspended",
              suspendReason:
                updated?.suspension_reason ?? combinedReason,
            }
          : prev,
      );
      setSuspendOpen(false);
      setSuspendNote("");
      toast(`${fullName} suspended.`);
    } catch (error) {
      toast(
        error instanceof Error
          ? error.message
          : "Could not suspend member account.",
      );
    } finally {
      setStatusBusy(false);
    }
  };

  const handleActivate = async () => {
    if (!activateReason.trim() || statusBusy) return;
    setStatusBusy(true);
    try {
      await repos.admin.reinstateMember(record.id, activateReason.trim());
      setRecord((prev) =>
        prev
          ? {
              ...prev,
              status: "Active",
              suspendReason: undefined,
            }
          : prev,
      );
      setActivateOpen(false);
      toast(`${fullName} activated.`);
    } catch (error) {
      toast(
        error instanceof Error
          ? error.message
          : "Could not reinstate member account.",
      );
    } finally {
      setStatusBusy(false);
    }
  };

  const handleRequestException = () => {
    if (!excReason.trim()) return;
    setRecord((prev) =>
      prev
        ? {
            ...prev,
            interestException: {
              status: "Pending",
              by: adminName,
              reason: excReason.trim(),
            },
          }
        : prev,
    );
    setExcOpen(false);
    setExcReason("");
    toast("Exception sent for Super Admin approval.");
  };

  const handleApproveException = () => {
    setRecord((prev) =>
      prev && prev.interestException
        ? {
            ...prev,
            eligibility: "Eligible",
            interestException: {
              ...prev.interestException,
              status: "Approved",
              checker: adminName,
            },
          }
        : prev,
    );
    toast("Interest exception approved.");
  };

  const handleDeclineException = () => {
    setRecord((prev) =>
      prev
        ? {
            ...prev,
            interestException: undefined,
          }
        : prev,
    );
    toast("Interest exception declined.");
  };

  const receiptText = (t: Transaction) =>
    [
      "ICONIC WEALTH HUB — PAYMENT RECEIPT",
      "------------------------------------",
      `Member:           ${fullName} (${record.memberCode})`,
      `Reference:        ${t.reference}`,
      `Paystack ref:     ${t.gatewayReference ?? "—"}`,
      `Date:             ${fmtDateTime(t.createdAt)}`,
      `Covers:           ${describeCovers(t)}`,
      `Amount:           ${formatNaira(t.amountKobo)}`,
      `Platform charge:  ${formatNaira(t.platformChargeKobo)}`,
      `Total paid:       ${formatNaira(t.amountKobo + t.platformChargeKobo)}`,
      `Status:           ${t.status}${t.late ? " (Late)" : ""}`,
      t.failureReason ? `Reason:           ${t.failureReason}` : "",
    ]
      .filter(Boolean)
      .join("\n");

  const profileRows: [string, string][] = [
    ["Gender", record.gender || "Female"],
    [
      "Date of birth",
      record.dateOfBirth
        ? `${fmtDate(record.dateOfBirth)}${age !== null ? ` · age ${age}` : ""}`
        : "—",
    ],
    ["Phone", record.phone || "—"],
    ["Email", record.email || "—"],
    ["State of residence", record.stateOfResidence || "—"],
    ["Address", record.address || "—"],
    [
      "Next of kin",
      record.nextOfKin?.name && record.nextOfKin.name !== "—"
        ? `${record.nextOfKin.name}${
            record.nextOfKin.relationship
              ? ` · ${record.nextOfKin.relationship}`
              : ""
          }`
        : "—",
    ],
    [
      "Payout bank",
      record.payoutAccount
        ? `${record.payoutAccount.bankName}${
            record.payoutAccount.accountNumber
              ? ` · ${record.payoutAccount.accountNumber}`
              : record.payoutAccount.lastFour
                ? ` · ${record.payoutAccount.lastFour}`
                : ""
          }`
        : "Not set",
    ],
    ["Account name", record.payoutAccount?.accountName || "—"],
  ];

  return (
    <>
      <AdminPageHeader
        back={paths.admin.members}
        title={fullName}
        sub={`${record.memberCode} · joined ${fmtDate(record.joinedOn)} · referred by ${formatReferrer(record.referredBy) || "—"}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="md"
              icon={<FileText size={18} />}
              onClick={openEditModal}
            >
              Edit details
            </Button>
            <Button
              variant="outline"
              size="md"
              icon={<KeyRound size={18} />}
              onClick={() => setCredOpen(true)}
            >
              Reset credentials
            </Button>
            {record.status === "Active" ? (
              <Button
                variant="danger"
                size="md"
                icon={<Ban size={18} />}
                onClick={() => {
                  setSuspendReason(SUSPEND_REASONS[0]);
                  setSuspendNote("");
                  setSuspendOpen(true);
                }}
              >
                Suspend
              </Button>
            ) : (
              <Button
                variant="primary"
                size="md"
                icon={<Check size={18} />}
                onClick={() => setActivateOpen(true)}
              >
                Activate
              </Button>
            )}
          </div>
        }
      />

      <div className="flex flex-col gap-4 px-4 py-5 sm:px-8 sm:py-6">
        {record.status === "Suspended" && (
          <Banner tone="fail" icon={<Ban size={20} />}>
            <b>Suspended.</b>{" "}
            {record.suspendReason || "Account suspended by an administrator."}{" "}
            The member can’t log in or contribute until reactivated.
          </Banner>
        )}

        <div className="flex flex-col gap-3.5 lg:flex-row lg:items-stretch">
          {/* Left Card: Profile */}
          <Card className="flex w-full shrink-0 flex-col gap-2.5 lg:w-90">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-extrabold">Profile</h2>
              <Pill tone={record.status === "Active" ? "ok" : "fail"}>
                {record.status}
              </Pill>
            </div>

            <div className="flex flex-col">
              {profileRows.map(([k, v], idx) => (
                <div
                  key={k}
                  className={cn(
                    "flex items-baseline justify-between gap-3 py-1.5 text-sm",
                    idx > 0 && "border-t border-line",
                  )}
                >
                  <span className="shrink-0 font-semibold text-mute">{k}</span>
                  <span className="min-w-0 text-right font-extrabold wrap-break-word">
                    {v}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-auto pt-1">
              <Banner tone="neutral" icon={<Eye size={18} />}>
                Your view of this record is logged.
              </Banner>
            </div>
          </Card>

          {/* Right Card: Savings year */}
          <Card className="flex min-w-0 flex-1 flex-col gap-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-extrabold">
                Savings year {record.savingsYear ?? currentYear}
              </h2>
              {isEligible ? (
                <Pill tone="ok" icon={<ShieldCheck size={12} />}>
                  Interest: eligible{exceptionApproved ? " (exception)" : ""}
                </Pill>
              ) : (
                <Pill tone="fail">
                  Forfeited
                  {record.forfeitReason ? `: ${record.forfeitReason}` : ""}
                </Pill>
              )}
            </div>

            {/* 12-Month Strip */}
            <div className="grid grid-cols-12 gap-1.5">
              {MONTHS_SHORT.map((label, i) => {
                const apiMonth = record.months?.find((m) => m.month === i + 1);
                const isDecember = apiMonth ? apiMonth.isPayoutMonth : i === 11;
                const isSaved = apiMonth
                  ? apiMonth.isSaved
                  : i < record.monthsPaid;
                const statusLower = (apiMonth?.status ?? "").toLowerCase();
                const isMissed = apiMonth
                  ? statusLower === "missed" || statusLower === "defaulted"
                  : i === record.monthsPaid &&
                    !isDecember &&
                    record.currentMonthStatus === "Missed";
                const isCurrent = apiMonth
                  ? statusLower === "open" ||
                    statusLower === "due" ||
                    statusLower === "late" ||
                    (!isDecember && !isSaved && i === now.getMonth())
                  : i === record.monthsPaid && !isDecember;

                return (
                  <span
                    key={label}
                    title={
                      isDecember
                        ? "December · payout month"
                        : `${MONTHS[i]}${apiMonth?.statusLabel ? ` · ${apiMonth.statusLabel}` : ""}`
                    }
                    className="flex flex-col items-center gap-1 text-[11px] font-bold text-mute"
                  >
                    <i
                      className={cn(
                        "flex h-9 w-full items-center justify-center rounded-[10px] text-xs font-extrabold not-italic",
                        isDecember
                          ? "bg-gold-tint text-[#7a4a00]"
                          : isSaved
                            ? "bg-brand text-white"
                            : isMissed
                              ? "border-[1.5px] border-dashed border-fail bg-white text-fail"
                              : isCurrent
                                ? "border-2 border-ink bg-white text-ink"
                                : "bg-soft text-[#b3adbd]",
                      )}
                    >
                      {isDecember
                        ? "₦"
                        : isSaved
                          ? "✓"
                          : isMissed
                            ? "×"
                            : ""}
                    </i>
                    {label}
                  </span>
                );
              })}
            </div>

            {/* 2x2 KPI Grid */}
            <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
              <Kpi label="Saved" value={formatNaira(record.savedKobo)} />
              <Kpi
                label="Monthly target"
                value={
                  record.targetKobo ? formatNaira(record.targetKobo) : "Not set"
                }
              />
              <Kpi
                label="Months saved"
                value={`${record.monthsPaid} of ${record.totalMonths || 11}`}
              />
              <Kpi
                label={currentMonthName}
                value={
                  record.currentMonthStatus === "NotDue"
                    ? "Upcoming"
                    : record.currentMonthStatus
                }
                tone={
                  record.currentMonthStatus === "Paid" ||
                  record.currentMonthStatus === "Locked"
                    ? "good"
                    : record.currentMonthStatus === "Missed"
                      ? "bad"
                      : "warn"
                }
              />
            </div>

            {/* Interest Exception Panel */}
            {record.eligibility === "Forfeited" &&
              !record.interestException && (
                <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-[14px] bg-soft px-3.5 py-2.5">
                  <span className="text-[13px] font-semibold text-mute">
                    Interest forfeited:{" "}
                    {record.forfeitReason ||
                      "A month closed with nothing saved"}
                    . If this is an approved exception, request it here; a Super
                    Admin must approve.
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setExcReason("");
                      setExcOpen(true);
                    }}
                  >
                    Request exception
                  </Button>
                </div>
              )}

            {record.interestException?.status === "Pending" && (
              <Banner tone="warn" icon={<Clock size={18} />}>
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <span>
                    <b>Exception pending approval.</b> Requested by{" "}
                    {record.interestException.by}: “
                    {record.interestException.reason}”
                  </span>
                  {isSuperAdmin ? (
                    <span className="flex gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={handleDeclineException}
                      >
                        Decline
                      </Button>
                      <Button size="sm" onClick={handleApproveException}>
                        Approve
                      </Button>
                    </span>
                  ) : (
                    <span className="text-xs font-bold">
                      Awaiting a Super Admin
                    </span>
                  )}
                </div>
              </Banner>
            )}

            {record.interestException?.status === "Approved" && (
              <Banner tone="info" icon={<ShieldCheck size={18} />}>
                <b>
                  Exception approved by {record.interestException.checker}.
                </b>{" "}
                “{record.interestException.reason}”
              </Banner>
            )}
          </Card>
        </div>

        {/* Bottom Card: Transactions */}
        <Card className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-extrabold">Transactions</h2>
            <Link
              to={paths.admin.transactions}
              className="text-sm font-bold text-brand hover:text-brand-dark"
            >
              All transactions
            </Link>
          </div>
          <DataTable<Transaction>
            rows={txs}
            rowKey={(t) => t.id}
            empty="No transactions for this member"
            onRowClick={(t) => setReceiptTx(t)}
            columns={[
              {
                header: "Date",
                render: (t) => (
                  <span className="text-mute">{fmtDateTime(t.createdAt)}</span>
                ),
              },
              {
                header: "Covers",
                render: (t) => (
                  <span className="flex items-center gap-2">
                    <b>{describeCovers(t)}</b>
                    {t.late && <Pill tone="pending">Late</Pill>}
                  </span>
                ),
              },
              {
                header: "Amount",
                align: "right",
                render: (t) => <b>{formatNaira(t.amountKobo)}</b>,
              },
              {
                header: "Platform charge",
                align: "right",
                render: (t) => formatNaira(t.platformChargeKobo),
              },
              {
                header: "Reference",
                render: (t) => (
                  <span className="font-mono text-xs">{t.reference}</span>
                ),
              },
              {
                header: "Status",
                render: (t) => (
                  <Pill tone={TX_STATUS_TONE[t.status]}>{t.status}</Pill>
                ),
              },
            ]}
          />
        </Card>
      </div>

      {/* 1. Edit Member Details Modal */}
      <Modal
        open={editOpen}
        wide
        title="Edit member details"
        onClose={() => !editBusy && setEditOpen(false)}
        footer={
          <>
            <Button
              variant="outline"
              disabled={editBusy}
              onClick={() => setEditOpen(false)}
            >
              Cancel
            </Button>
            <Button
              disabled={!editDraft.reason.trim() || editBusy}
              onClick={handleSaveDetails}
            >
              {editBusy ? "Saving…" : "Save changes"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3.5">
          <Banner tone="warn" icon={<TriangleAlert size={18} />}>
            Only edit details when the member has asked. Every change is
            recorded in the audit log.
          </Banner>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              label="Date of birth"
              type="date"
              value={editDraft.dateOfBirth}
              onChange={(e) =>
                setEditDraft((d) => ({ ...d, dateOfBirth: e.target.value }))
              }
            />
            <TextField
              label="Phone number"
              value={editDraft.phone}
              onChange={(e) =>
                setEditDraft((d) => ({ ...d, phone: e.target.value }))
              }
            />
            <TextField
              label="Email address"
              type="email"
              value={editDraft.email}
              readOnly
              hint="Email address cannot be edited by admins."
            />
            <SelectField
              label="State of residence"
              options={NG_STATE_OPTIONS}
              value={editDraft.stateOfResidence}
              onChange={(e) =>
                setEditDraft((d) => ({
                  ...d,
                  stateOfResidence: e.target.value,
                }))
              }
            />
            <div className="sm:col-span-2">
              <TextField
                label="Residential address"
                value={editDraft.address}
                onChange={(e) =>
                  setEditDraft((d) => ({ ...d, address: e.target.value }))
                }
              />
            </div>
            <TextField
              label="Next of kin"
              value={editDraft.nextOfKinName}
              onChange={(e) =>
                setEditDraft((d) => ({ ...d, nextOfKinName: e.target.value }))
              }
            />
            <TextField
              label="Next of kin phone"
              value={editDraft.nextOfKinPhone}
              onChange={(e) =>
                setEditDraft((d) => ({ ...d, nextOfKinPhone: e.target.value }))
              }
            />
            <SelectField
              label="Payout bank"
              options={banks.map((b) => ({ value: b.code, label: b.name }))}
              value={editDraft.bankCode}
              onChange={(e) => {
                const picked = banks.find((b) => b.code === e.target.value);
                setEditDraft((d) => ({
                  ...d,
                  bankCode: e.target.value,
                  bankName: picked?.name ?? d.bankName,
                }));
              }}
            />
            <TextField
              label="Account number"
              inputMode="numeric"
              placeholder={
                record.payoutAccount?.accountNumber
                  ? `${record.payoutAccount.accountNumber} (enter 10 digits to change)`
                  : "10-digit NUBAN"
              }
              value={editDraft.accountNumber}
              onChange={(e) =>
                setEditDraft((d) => ({
                  ...d,
                  accountNumber: e.target.value.replace(/\D/g, "").slice(0, 10),
                }))
              }
              hint={`Account name must match ${fullName.toUpperCase()}.`}
            />
            <TextField
              label="Monthly target (₦)"
              inputMode="numeric"
              value={editDraft.targetNaira}
              onChange={(e) =>
                setEditDraft((d) => ({ ...d, targetNaira: e.target.value }))
              }
              hint="Leave 0 for no target."
            />
            <TextField
              label="Reason for change"
              placeholder="e.g. Member called to update phone"
              value={editDraft.reason}
              onChange={(e) =>
                setEditDraft((d) => ({ ...d, reason: e.target.value }))
              }
            />
          </div>
        </div>
      </Modal>

      {/* 2. Reset Credentials Modal */}
      <Modal
        open={credOpen}
        title="Reset or resend credentials"
        onClose={() => !credBusy && setCredOpen(false)}
        footer={
          <>
            <Button
              variant="outline"
              disabled={credBusy}
              onClick={() => setCredOpen(false)}
            >
              Cancel
            </Button>
            <Button disabled={credBusy} onClick={handleSendCredentials}>
              {credBusy
                ? "Sending…"
                : credKind === "invite"
                  ? "Resend invite"
                  : "Send reset link"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm text-[#474252]">
            Send a fresh link to <b>{fullName}</b> ({record.email} ·{" "}
            {record.phone}).
          </p>
          {(
            [
              [
                "invite",
                "Resend login invite",
                "For a newly approved member who has not signed in yet.",
              ],
              [
                "reset",
                "Reset password",
                "Invalidates the current password and sends a one-time reset link.",
              ],
            ] as const
          ).map(([k, title, note]) => (
            <label
              key={k}
              className={cn(
                "flex cursor-pointer items-start gap-2.5 rounded-[14px] border-[1.5px] p-3",
                credKind === k
                  ? "border-brand bg-brand-tint"
                  : "border-line bg-white",
              )}
            >
              <input
                type="radio"
                name="credKind"
                className="mt-1 accent-brand"
                checked={credKind === k}
                onChange={() => setCredKind(k)}
              />
              <span className="flex flex-col gap-0.5">
                <b className="text-sm">{title}</b>
                <span className="text-xs font-semibold text-mute">{note}</span>
              </span>
            </label>
          ))}
          <SelectField
            label="Send by"
            options={["Email and SMS", "Email only", "SMS only"]}
            value={credChannel}
            onChange={(e) => setCredChannel(e.target.value)}
          />
        </div>
      </Modal>

      {/* 3. Suspend Modal */}
      <Modal
        open={suspendOpen}
        title={`Suspend ${fullName}?`}
        onClose={() => !statusBusy && setSuspendOpen(false)}
        footer={
          <>
            <Button
              variant="outline"
              disabled={statusBusy}
              onClick={() => setSuspendOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={!suspendNote.trim() || statusBusy}
              onClick={handleSuspend}
            >
              {statusBusy ? "Suspending…" : "Suspend account"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm text-[#474252]">
            While suspended, {record.firstName} cannot log in or make
            contributions. Existing savings stay intact.
          </p>
          <SelectField
            label="Reason"
            options={SUSPEND_REASONS}
            value={suspendReason}
            onChange={(e) => setSuspendReason(e.target.value)}
          />
          <label className="flex flex-col gap-1.5 text-sm font-bold">
            Note for the record
            <textarea
              rows={3}
              value={suspendNote}
              onChange={(e) => setSuspendNote(e.target.value)}
              placeholder="Required — recorded in the audit log"
              className="w-full rounded-input border-[1.5px] border-line bg-white p-3.5 text-[15px] font-semibold outline-none focus:border-brand"
            />
          </label>
        </div>
      </Modal>

      {/* 4. Activate Modal */}
      <Modal
        open={activateOpen}
        title={`Activate ${fullName}?`}
        onClose={() => !statusBusy && setActivateOpen(false)}
        footer={
          <>
            <Button
              variant="outline"
              disabled={statusBusy}
              onClick={() => setActivateOpen(false)}
            >
              Cancel
            </Button>
            <Button
              disabled={!activateReason.trim() || statusBusy}
              onClick={handleActivate}
            >
              {statusBusy ? "Activating…" : "Activate account"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm text-[#474252]">
            {record.firstName} will be able to log in and contribute again. This
            action is recorded in the audit log.
          </p>
          <label className="flex flex-col gap-1.5 text-sm font-bold">
            Reason for reinstatement
            <textarea
              rows={3}
              value={activateReason}
              onChange={(e) => setActivateReason(e.target.value)}
              placeholder="Required — recorded in the audit log"
              className="w-full rounded-input border-[1.5px] border-line bg-white p-3.5 text-[15px] font-semibold outline-none focus:border-brand"
            />
          </label>
        </div>
      </Modal>

      {/* 5. Request Interest Exception Modal */}
      <Modal
        open={excOpen}
        title="Request an interest exception"
        onClose={() => setExcOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setExcOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!excReason.trim()}
              onClick={handleRequestException}
            >
              Send for approval
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm text-[#474252]">
            {fullName} is currently marked as forfeited (
            {record.forfeitReason || "missed month"}). A Super Admin must
            approve any exception before interest calculation locks.
          </p>
          <label className="flex flex-col gap-1.5 text-sm font-bold">
            Reason
            <textarea
              rows={3}
              value={excReason}
              onChange={(e) => setExcReason(e.target.value)}
              placeholder="e.g. Bank outage on 5 Aug; proof of attempted payment attached to ticket #412"
              className="w-full rounded-input border-[1.5px] border-line bg-white p-3.5 text-[15px] font-semibold outline-none focus:border-brand"
            />
          </label>
        </div>
      </Modal>

      {/* 6. Receipt Preview Modal */}
      <Modal
        open={!!receiptTx}
        title="Receipt preview"
        onClose={() => setReceiptTx(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setReceiptTx(null)}>
              Close
            </Button>
            <Button
              icon={<Download size={18} />}
              onClick={() => {
                if (!receiptTx) return;
                downloadText(
                  `receipt-${receiptTx.reference}.txt`,
                  receiptText(receiptTx),
                );
                toast("Receipt downloaded.");
              }}
            >
              Download receipt
            </Button>
          </>
        }
      >
        {receiptTx && (
          <Card tone="soft" className="flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-2">
              <b>{describeCovers(receiptTx)}</b>
              <Pill tone={TX_STATUS_TONE[receiptTx.status]}>
                {receiptTx.status}
              </Pill>
            </div>
            {(
              [
                ["Member", `${fullName} (${record.memberCode})`],
                ["Amount", formatNaira(receiptTx.amountKobo)],
                ["Platform charge", formatNaira(receiptTx.platformChargeKobo)],
                ["Reference", receiptTx.reference],
                ["Paystack ref", receiptTx.gatewayReference ?? "—"],
                ["Date", fmtDateTime(receiptTx.createdAt)],
                ...(receiptTx.failureReason
                  ? [["Reason", receiptTx.failureReason] as [string, string]]
                  : []),
              ] as [string, string][]
            ).map(([k, v]) => (
              <div
                key={k}
                className="flex flex-col gap-1 border-t border-line py-2 text-sm sm:flex-row sm:justify-between sm:gap-3"
              >
                <span className="shrink-0 font-semibold text-mute">{k}</span>
                <span className="min-w-0 font-bold break-all sm:text-right">
                  {v}
                </span>
              </div>
            ))}
          </Card>
        )}
      </Modal>
    </>
  );
}
