import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Landmark,
  LoaderCircle,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import type {
  AdminWalletWithdrawal,
  AdminWalletWithdrawalStatus,
  AdminWalletWithdrawalSummary,
  PageMeta,
} from "@/domain/repositories";
import { ApiError } from "@/data/api/httpClient";
import { formatNaira, naira } from "@/domain/rules";
import { useAuth } from "../../../contexts/AuthContext";
import { useServices } from "../../../contexts/ServicesContext";
import { useToast } from "../../../contexts/ToastContext";
import {
  Banner,
  Button,
  Card,
  DataTable,
  KeyValue,
  Kpi,
  LoadingScreen,
  Modal,
  Pill,
  SelectField,
  TextField,
  cn,
} from "../../../design-system";
import { AdminPageHeader } from "../../../layouts/AdminLayout";
import { downloadCsv } from "../../../utils/csv";

type QueueStatusFilter =
  | "open"
  | "requested"
  | "approved"
  | "processing"
  | "paid"
  | "rejected"
  | "failed"
  | "reversed"
  | "cancelled"
  | "all";

interface AdminBankAccount {
  bankName: string;
  accountNumber: string;
  accountName: string;
}

const INITIAL_BANK: AdminBankAccount = {
  bankName: "Zenith Bank",
  accountNumber: "1018473910",
  accountName: "ICONIC WEALTH HUB COOPERATIVE",
};

const QUICK_AMOUNTS = [100_000, 500_000, 1_000_000, 2_500_000] as const;

const STATUS_FILTERS: { value: QueueStatusFilter; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "requested", label: "Awaiting review" },
  { value: "approved", label: "Awaiting release" },
  { value: "processing", label: "Processing" },
  { value: "paid", label: "Paid" },
  { value: "rejected", label: "Rejected" },
  { value: "failed", label: "Failed" },
  { value: "reversed", label: "Reversed" },
  { value: "all", label: "All" },
];

const STATUS_TONE: Record<
  AdminWalletWithdrawalStatus,
  "pending" | "info" | "ok" | "fail" | "mute"
> = {
  requested: "pending",
  approved: "info",
  processing: "info",
  paid: "ok",
  rejected: "fail",
  cancelled: "mute",
  failed: "fail",
  reversed: "fail",
};

const ERROR_CODE_FALLBACKS: Record<string, string> = {
  super_admin_required:
    "Only a Super Admin can release withdrawal payments.",
  releaser_security_hold:
    "Your account is within a 48-hour security pause after a recent password change.",
  separation_of_duties:
    "You cannot release a withdrawal to yourself or to bank details you directly entered.",
  wrong_password: "The password you entered is incorrect.",
  code_cooldown: "A release code was just sent.",
  invalid_release_code:
    "That 6-digit code is incorrect or does not match this withdrawal.",
  expired_release_code: "This release code has expired.",
  too_many_code_attempts: "Too many incorrect code attempts.",
  insufficient_gateway_balance: "Paystack transfer balance is too low.",
  destination_changed:
    "The member’s saved bank details changed after this request was created.",
  ledger_mismatch:
    "Held wallet funds do not match this withdrawal amount.",
  security_hold:
    "This member is within a 48-hour security pause after a recent account change.",
  member_not_active: "This member’s account is suspended or inactive.",
  code_delivery_failed: "We couldn’t email the release code right now.",
  invalid_withdrawal_status:
    "This withdrawal is no longer in the required state.",
  transfer_exists:
    "Paystack already holds a transfer for this withdrawal, so it cannot be rejected.",
  transfer_refused: "Paystack refused the transfer.",
};

const ERROR_CODE_HINTS: Record<string, string> = {
  releaser_security_hold: "Another Super Admin must release this payment.",
  code_cooldown: "Wait a moment before requesting a new code.",
  expired_release_code: "Request a new release code to continue.",
  too_many_code_attempts: "Request a new release code to continue.",
  insufficient_gateway_balance:
    "Fund Paystack first, then retry release (your code was not consumed).",
  destination_changed:
    "Reject this request so the member can submit a new one.",
  ledger_mismatch: "Do not release — escalate for investigation.",
  code_delivery_failed: "Please try requesting the release code again.",
  invalid_withdrawal_status: "Refresh the queue to see the latest status.",
  transfer_exists: "Use Recheck to sync the latest status from Paystack.",
  transfer_refused:
    "Status returned to Awaiting release — resolve the issue and request a new release code.",
};

function readWithdrawalError(err: unknown): { code?: string; message: string } {
  if (err instanceof ApiError) {
    const code = err.errors?.code?.[0];
    const payloadMsg =
      err.payload &&
      typeof err.payload === "object" &&
      "message" in err.payload &&
      typeof (err.payload as { message?: unknown }).message === "string"
        ? (err.payload as { message: string }).message.trim()
        : "";
    const firstFieldError = err.errors
      ? Object.entries(err.errors)
          .filter(([k]) => k !== "code")
          .flatMap(([, msgs]) => msgs)
          .find((m) => typeof m === "string" && m.trim().length > 0)
          ?.trim()
      : undefined;

    const primary =
      payloadMsg ||
      firstFieldError ||
      (code && ERROR_CODE_FALLBACKS[code]) ||
      err.message ||
      "Something went wrong. Please try again.";

    const hint = code ? ERROR_CODE_HINTS[code] : undefined;
    if (hint && !primary.toLowerCase().includes(hint.toLowerCase())) {
      const sep = /[.!?]$/.test(primary) ? " " : ". ";
      return { code, message: `${primary}${sep}${hint}` };
    }
    return { code, message: primary };
  }
  return {
    message:
      err instanceof Error && err.message
        ? err.message
        : "Something went wrong. Please try again.",
  };
}

const fmtDate = (iso?: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
};

const isHoldActive = (iso?: string | null) => {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return !Number.isNaN(t) && t > Date.now();
};

const formatBank = (acct: AdminBankAccount) =>
  `${acct.bankName} · ${acct.accountNumber}`;

export function AdminWalletsPage() {
  const { session } = useAuth();
  const { repos } = useServices();
  const toast = useToast();
  const isSuper =
    session?.kind === "admin" && session.admin.role === "SuperAdmin";

  // Live withdrawal queue state
  const [statusFilter, setStatusFilter] = useState<QueueStatusFilter>("open");
  const [needsAttentionOnly, setNeedsAttentionOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState<AdminWalletWithdrawal[]>([]);
  const [summary, setSummary] = useState<AdminWalletWithdrawalSummary | null>(
    null,
  );
  const [meta, setMeta] = useState<PageMeta>({
    current_page: 1,
    per_page: 15,
    last_page: 1,
    total: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Detail modal
  const [detail, setDetail] = useState<AdminWalletWithdrawal | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Approve confirm modal
  const [approveTarget, setApproveTarget] =
    useState<AdminWalletWithdrawal | null>(null);

  // Reject modal
  const [rejectTarget, setRejectTarget] =
    useState<AdminWalletWithdrawal | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  // 2-step Super Admin Release modal
  const [releaseTarget, setReleaseTarget] =
    useState<AdminWalletWithdrawal | null>(null);
  const [releaseStep, setReleaseStep] = useState<1 | 2>(1);
  const [releasePassword, setReleasePassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [releaseCode, setReleaseCode] = useState("");
  const [releaseBusy, setReleaseBusy] = useState(false);
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const [releaseInfo, setReleaseInfo] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  // Central Paystack wallet balance (live from GET /admin/paystack/balance)
  const [centralBalanceKobo, setCentralBalanceKobo] = useState<number | null>(
    null,
  );
  const [balanceLoading, setBalanceLoading] = useState(true);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [bankAccount, setBankAccount] =
    useState<AdminBankAccount>(INITIAL_BANK);
  const [fundOpen, setFundOpen] = useState(false);
  const [fundAmount, setFundAmount] = useState("");
  const [fundChannel, setFundChannel] = useState("Paystack · Bank transfer");
  const [fundNote, setFundNote] = useState("");
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [withdrawNote, setWithdrawNote] = useState("");
  const [bankOpen, setBankOpen] = useState(false);
  const [bankNameDraft, setBankNameDraft] = useState(INITIAL_BANK.bankName);
  const [acctNumDraft, setAcctNumDraft] = useState(INITIAL_BANK.accountNumber);
  const [acctNameDraft, setAcctNameDraft] = useState(INITIAL_BANK.accountName);

  // Debounce search
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 350);
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, [search]);

  // 60-second resend cooldown timer
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => {
      setCooldown((c) => (c > 1 ? c - 1 : 0));
    }, 1000);
    return () => window.clearInterval(t);
  }, [cooldown]);

  const requestIdRef = useRef(0);

  const loadQueue = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!repos.admin.listWalletWithdrawals) {
        setRows([]);
        setLoading(false);
        return;
      }
      const reqId = ++requestIdRef.current;
      if (!opts?.silent) setLoading(true);
      setError(null);
      try {
        const res = await repos.admin.listWalletWithdrawals({
          status: statusFilter,
          needsAttention: needsAttentionOnly || undefined,
          search: debouncedSearch || undefined,
          page,
          perPage: 15,
        });
        if (reqId !== requestIdRef.current) return;
        setRows(res.data);
        setMeta(res.meta);
        if (res.summary) setSummary(res.summary);
      } catch (e) {
        if (reqId !== requestIdRef.current) return;
        const parsed = readWithdrawalError(e);
        setError(parsed.message);
        if (!opts?.silent) setRows([]);
      } finally {
        if (reqId === requestIdRef.current) setLoading(false);
      }
    },
    [repos.admin, statusFilter, needsAttentionOnly, debouncedSearch, page],
  );

  // Fetch on mount and whenever filter/search/page changes
  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const balanceRequestIdRef = useRef(0);

  const loadPaystackBalance = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!repos.admin.getPaystackBalance) {
        setBalanceLoading(false);
        return;
      }
      const reqId = ++balanceRequestIdRef.current;
      if (!opts?.silent) setBalanceLoading(true);
      setBalanceError(null);
      try {
        const res = await repos.admin.getPaystackBalance();
        if (reqId !== balanceRequestIdRef.current) return;
        setCentralBalanceKobo(res.balanceKobo);
      } catch (e) {
        if (reqId !== balanceRequestIdRef.current) return;
        setBalanceError(readWithdrawalError(e).message);
      } finally {
        if (reqId === balanceRequestIdRef.current) setBalanceLoading(false);
      }
    },
    [repos.admin],
  );

  useEffect(() => {
    void loadPaystackBalance();
  }, [loadPaystackBalance]);

  // Refetch in the background when the browser tab regains focus
  useEffect(() => {
    const onFocus = () => {
      void loadPaystackBalance({ silent: true });
      void loadQueue({ silent: true });
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void loadPaystackBalance({ silent: true });
        void loadQueue({ silent: true });
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [loadPaystackBalance, loadQueue]);

  const openDetail = async (row: AdminWalletWithdrawal) => {
    setDetail(row);
    if (!repos.admin.getWalletWithdrawal) return;
    setDetailLoading(true);
    try {
      const fresh = await repos.admin.getWalletWithdrawal(row.id);
      setDetail(fresh);
      setRows((prev) => prev.map((r) => (r.id === fresh.id ? fresh : r)));
    } catch {
      // Keep the list snapshot if detail fetch fails
    } finally {
      setDetailLoading(false);
    }
  };

  const handleApprove = async () => {
    if (!approveTarget || !repos.admin.approveWalletWithdrawal) return;
    setBusyId(approveTarget.id);
    try {
      const updated = await repos.admin.approveWalletWithdrawal(
        approveTarget.id,
      );
      setApproveTarget(null);
      if (detail?.id === updated.id) setDetail(updated);
      toast(
        `Approved ${approveTarget.memberName}’s withdrawal (${formatNaira(approveTarget.amountKobo)}). Ready for Super Admin release.`,
      );
      await loadQueue();
    } catch (e) {
      toast(readWithdrawalError(e).message);
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async () => {
    if (!rejectTarget || !repos.admin.rejectWalletWithdrawal) return;
    setBusyId(rejectTarget.id);
    try {
      const updated = await repos.admin.rejectWalletWithdrawal(
        rejectTarget.id,
        rejectReason.trim() || undefined,
      );
      setRejectTarget(null);
      setRejectReason("");
      if (detail?.id === updated.id) setDetail(updated);
      toast(
        `Rejected withdrawal for ${rejectTarget.memberName}. Funds returned to member’s wallet.`,
      );
      await loadQueue();
    } catch (e) {
      const parsed = readWithdrawalError(e);
      toast(parsed.message);
      if (parsed.code === "transfer_exists") {
        await loadQueue();
      }
    } finally {
      setBusyId(null);
    }
  };

  const openReleaseModal = (row: AdminWalletWithdrawal) => {
    setReleaseTarget(row);
    setReleaseStep(1);
    setReleasePassword("");
    setShowPassword(false);
    setReleaseCode("");
    setReleaseError(null);
    setReleaseInfo(null);
    setCooldown(0);
  };

  const handleRequestReleaseCode = async () => {
    if (
      !releaseTarget ||
      !releasePassword ||
      !repos.admin.requestWalletWithdrawalReleaseCode
    ) {
      return;
    }
    setReleaseBusy(true);
    setReleaseError(null);
    try {
      const res = await repos.admin.requestWalletWithdrawalReleaseCode(
        releaseTarget.id,
        releasePassword,
      );
      setReleaseInfo(res.message);
      setReleaseStep(2);
      setCooldown(60);
      toast("6-digit release code sent to your email.");
    } catch (e) {
      const parsed = readWithdrawalError(e);
      setReleaseError(parsed.message);
      if (parsed.code === "code_cooldown") {
        setCooldown(60);
        setReleaseStep(2);
      }
    } finally {
      setReleaseBusy(false);
    }
  };

  const handleConfirmRelease = async () => {
    if (
      !releaseTarget ||
      releaseCode.trim().length !== 6 ||
      !repos.admin.releaseWalletWithdrawal
    ) {
      return;
    }
    setReleaseBusy(true);
    setReleaseError(null);
    try {
      const updated = await repos.admin.releaseWalletWithdrawal(
        releaseTarget.id,
        releaseCode.trim(),
      );
      setCentralBalanceKobo((b) =>
        b === null ? null : Math.max(0, b - releaseTarget.amountKobo),
      );
      setReleaseTarget(null);
      if (detail?.id === updated.id) setDetail(updated);
      toast(
        `Transfer sent to Paystack for ${releaseTarget.memberName} (${formatNaira(releaseTarget.amountKobo)}). Status: Processing.`,
      );
      await Promise.all([
        loadQueue(),
        loadPaystackBalance({ silent: true }),
      ]);
    } catch (e) {
      const parsed = readWithdrawalError(e);
      setReleaseError(parsed.message);
      if (
        parsed.code === "expired_release_code" ||
        parsed.code === "too_many_code_attempts" ||
        parsed.code === "transfer_refused"
      ) {
        setReleaseCode("");
      }
    } finally {
      setReleaseBusy(false);
    }
  };

  const handleVerify = async (row: AdminWalletWithdrawal) => {
    if (!repos.admin.verifyWalletWithdrawal) return;
    setBusyId(row.id);
    try {
      const updated = await repos.admin.verifyWalletWithdrawal(row.id);
      if (detail?.id === updated.id) setDetail(updated);
      toast(
        `Verified ${row.reference}: status is now ${updated.statusLabel}.`,
      );
      await loadQueue();
    } catch (e) {
      toast(readWithdrawalError(e).message);
    } finally {
      setBusyId(null);
    }
  };

  const exportCsv = () => {
    downloadCsv(
      `wallet-withdrawals-${statusFilter}.csv`,
      [
        "Reference",
        "Member ID",
        "Member",
        "Amount",
        "Bank",
        "Account Number",
        "Account Name",
        "Status",
        "Needs Attention",
        "Requested",
      ],
      rows.map((w) => [
        w.reference,
        w.memberCode || w.memberId,
        w.memberName,
        formatNaira(w.amountKobo),
        w.bankName,
        w.accountNumber,
        w.accountName,
        w.statusLabel,
        w.needsAttention ? "Yes" : "No",
        fmtDate(w.createdAt),
      ]),
    );
    toast("Withdrawals exported.");
  };

  // KPI metrics from GET /admin/wallet-withdrawals meta.counts & meta.amounts
  const counts = useMemo(() => {
    const requested = rows.filter((r) => r.status === "requested");
    const approved = rows.filter((r) => r.status === "approved");
    const processing = rows.filter((r) => r.status === "processing");
    const paid = rows.filter((r) => r.status === "paid");
    const attention = rows.filter((r) => r.needsAttention);
    return {
      requestedCount: summary?.counts.requested ?? requested.length,
      requestedSum:
        summary?.amountsKobo.requested ??
        requested.reduce((s, r) => s + r.amountKobo, 0),
      approvedCount: summary?.counts.approved ?? approved.length,
      approvedSum:
        summary?.amountsKobo.approved ??
        approved.reduce((s, r) => s + r.amountKobo, 0),
      processingCount: summary?.counts.processing ?? processing.length,
      processingSum:
        summary?.amountsKobo.processing ??
        processing.reduce((s, r) => s + r.amountKobo, 0),
      paidCount: summary?.counts.paid ?? paid.length,
      paidSum:
        summary?.amountsKobo.paid ??
        paid.reduce((s, r) => s + r.amountKobo, 0),
      attentionCount: attention.length,
    };
  }, [rows, summary]);

  const firstRow = meta.total === 0 ? 0 : (meta.current_page - 1) * meta.per_page + 1;
  const lastRow = Math.min(meta.total, meta.current_page * meta.per_page);

  // Central Paystack wallet handlers (UI-ready, awaiting client directive for live endpoints)
  const availableBalanceKobo = centralBalanceKobo ?? 0;
  const fundNaira = Number(fundAmount.replace(/[^\d.]/g, "")) || 0;
  const fundKobo = naira(fundNaira);
  const withdrawNaira = Number(withdrawAmount.replace(/[^\d.]/g, "")) || 0;
  const withdrawKobo = naira(withdrawNaira);
  const withdrawTooMuch = withdrawKobo > availableBalanceKobo;

  const handleFundCentral = () => {
    if (fundNaira <= 0) return;
    setCentralBalanceKobo((b) => (b ?? 0) + fundKobo);
    toast(`Paystack wallet funded with ${formatNaira(fundKobo)}.`);
    setFundOpen(false);
  };

  const handleWithdrawCentral = () => {
    if (withdrawNaira <= 0 || withdrawTooMuch) return;
    setCentralBalanceKobo((b) => Math.max(0, (b ?? 0) - withdrawKobo));
    toast(
      `Withdrew ${formatNaira(withdrawKobo)} to ${formatBank(bankAccount)}.`,
    );
    setWithdrawOpen(false);
  };

  const handleSaveBank = () => {
    const digits = acctNumDraft.replace(/\D/g, "");
    if (!bankNameDraft.trim() || digits.length !== 10 || !acctNameDraft.trim()) {
      return;
    }
    setBankAccount({
      bankName: bankNameDraft.trim(),
      accountNumber: digits,
      accountName: acctNameDraft.trim().toUpperCase(),
    });
    toast("Settlement bank account updated.");
    setBankOpen(false);
  };

  return (
    <>
      <AdminPageHeader
        title="Wallet"
        sub="Review and approve member bank withdrawals, release approved transfers via Paystack, and manage your central wallet."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={<RefreshCw size={15} />}
              disabled={loading || balanceLoading}
              onClick={() => {
                void loadPaystackBalance();
                void loadQueue();
              }}
            >
              Refresh
            </Button>
            <Button
              variant="outline"
              size="sm"
              icon={<Download size={16} />}
              disabled={rows.length === 0}
              onClick={exportCsv}
            >
              Export CSV
            </Button>
          </div>
        }
      />

      <div className="flex flex-col gap-5 px-4 py-5 sm:px-8 sm:py-6">
        {/* Central Admin Paystack Wallet + Local Bank Account */}
        <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
          <Card tone="night" className="flex flex-col justify-between gap-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-[13px] font-bold text-white/75">
                <Wallet size={16} />
                Central Paystack wallet balance
              </span>
              <Pill tone="ok" icon={<Check size={12} />}>
                Active
              </Pill>
            </div>
            <div className="flex min-h-[48px] items-center text-3xl font-extrabold tracking-tight tabular-nums sm:text-[42px]">
              {balanceLoading && centralBalanceKobo === null ? (
                <LoaderCircle
                  size={30}
                  className="animate-spin text-white/75"
                  aria-label="Loading balance"
                />
              ) : centralBalanceKobo === null ? (
                "—"
              ) : (
                formatNaira(centralBalanceKobo)
              )}
            </div>
            {balanceError && (
              <p className="text-xs font-semibold text-amber-200">
                {balanceError}{" "}
                <button
                  type="button"
                  onClick={() => void loadPaystackBalance()}
                  className="underline hover:text-white"
                >
                  Retry
                </button>
              </p>
            )}
            <p className="text-[13px] font-semibold leading-relaxed text-white/75">
              Fund your central Paystack wallet to cover member bank withdrawal
              releases, or withdraw available funds directly to your local bank
              account.
            </p>
            <div className="flex flex-wrap gap-2.5 pt-1">
              <Button
                size="md"
                variant="gold"
                icon={<Plus size={18} />}
                onClick={() => {
                  setFundAmount("");
                  setFundNote("");
                  setFundOpen(true);
                }}
              >
                Fund Paystack wallet
              </Button>
              <Button
                size="md"
                variant="outline"
                className="border-white/25 bg-white/10 text-white hover:bg-white/20"
                icon={<ArrowUpRight size={18} />}
                disabled={availableBalanceKobo <= 0}
                onClick={() => {
                  setWithdrawAmount("");
                  setWithdrawNote("");
                  setWithdrawOpen(true);
                }}
              >
                Withdraw to bank
              </Button>
            </div>
          </Card>

          <Card className="flex flex-col justify-between gap-4 p-6">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-extrabold">Local bank account</h2>
                <Pill tone="ok" icon={<Check size={12} />}>
                  Verified
                </Pill>
              </div>
              <div className="flex items-center gap-3 rounded-2xl bg-soft p-3.5">
                <span className="flex size-10.5 shrink-0 items-center justify-center rounded-input bg-white text-brand">
                  <Landmark size={20} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <b className="text-[15px]">{formatBank(bankAccount)}</b>
                  <span className="truncate text-xs font-semibold text-mute">
                    {bankAccount.accountName}
                  </span>
                </span>
              </div>
              <p className="text-[13px] font-semibold leading-relaxed text-mute">
                Admin withdrawals from your central Paystack wallet settle
                directly into this local bank account.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setBankNameDraft(bankAccount.bankName);
                setAcctNumDraft(bankAccount.accountNumber);
                setAcctNameDraft(bankAccount.accountName);
                setBankOpen(true);
              }}
              className="self-start text-sm font-bold text-brand hover:underline"
            >
              Change bank account
            </button>
          </Card>
        </div>

        {/* Summary KPIs */}
        <div className="grid gap-3.5 sm:grid-cols-3">
          <Kpi
            label="Awaiting review"
            value={String(counts.requestedCount)}
            note={
              counts.requestedCount > 0
                ? formatNaira(counts.requestedSum)
                : "No pending reviews"
            }
            tone={counts.requestedCount > 0 ? "warn" : "good"}
          />
          <Kpi
            label="Awaiting release"
            value={String(counts.approvedCount)}
            note={
              counts.approvedCount > 0
                ? `${formatNaira(counts.approvedSum)} · Super Admin`
                : "None awaiting release"
            }
          />
          <Kpi
            label="Total withdrawn"
            value={formatNaira(counts.paidSum)}
            note={
              counts.processingCount > 0
                ? `${counts.paidCount} paid · ${counts.processingCount} processing`
                : `${counts.paidCount} paid withdrawal${counts.paidCount === 1 ? "" : "s"}`
            }
          />
        </div>

        {/* Member withdrawal queue card */}
        <Card className="flex flex-col gap-4 overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-extrabold text-ink">
                Member withdrawal queue
              </h2>
              <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-brand-tint px-2 py-0.5 text-[11px] font-extrabold text-brand-dark">
                {summary?.counts[statusFilter] ?? meta.total}
              </span>
            </div>

            {!isSuper && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-mute">
                <Lock size={13} />
                Admins can approve, reject &amp; recheck. Only Super Admins can
                release payments.
              </span>
            )}
          </div>

          {/* Sleek segmented status filter + needs attention + search */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-5">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-soft p-1">
              {STATUS_FILTERS.map((opt) => {
                const active = statusFilter === opt.value;
                const badgeCount = summary?.counts[opt.value];
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setStatusFilter(opt.value);
                      setPage(1);
                    }}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition",
                      active
                        ? "bg-white text-brand shadow-xs"
                        : "text-mute hover:text-ink",
                    )}
                  >
                    <span>{opt.label}</span>
                    {badgeCount !== undefined && (
                      <span
                        className={cn(
                          "rounded-full px-1.5 py-0.2 text-[11px]",
                          active
                            ? "bg-brand-tint text-brand-dark"
                            : "bg-line/60 text-mute",
                        )}
                      >
                        {badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNeedsAttentionOnly((v) => !v);
                      setPage(1);
                    }}
                    className={cn(
                      "inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition",
                      needsAttentionOnly
                        ? "border-fail bg-fail-tint text-fail"
                        : "border-line bg-white text-mute hover:text-ink",
                    )}
                  >
                    <ShieldAlert size={14} />
                    Needs attention
                  </button>

                  <label className="flex h-10 w-full items-center gap-2 rounded-xl border border-line bg-soft/60 px-3 text-mute transition focus-within:border-brand focus-within:bg-white sm:w-60">
                    <Search size={16} />
                    <input
                      type="search"
                      name="withdrawal-queue-search"
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck={false}
                      data-lpignore="true"
                      data-1p-ignore="true"
                      data-form-type="other"
                      className="w-full bg-transparent text-sm font-semibold text-ink outline-none"
                      placeholder="Search member or ref…"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </label>
                </div>
              </div>

              <div className="px-5 pb-5">
                {loading ? (
                  <LoadingScreen label="Loading withdrawal queue…" />
                ) : error ? (
                  <Card className="mx-auto flex max-w-xl flex-col items-start gap-3 p-6">
                    <b className="text-base text-ink">
                      We couldn’t load withdrawal requests
                    </b>
                    <p className="text-sm font-semibold text-mute">{error}</p>
                    <Button size="md" onClick={() => void loadQueue()}>
                      Try again
                    </Button>
                  </Card>
                ) : (
                  <>
                    <DataTable<AdminWalletWithdrawal>
                      rows={rows}
                      rowKey={(w) => w.id}
                      onRowClick={(w) => void openDetail(w)}
                      empty="No withdrawal requests match these filters"
                      columns={[
                        {
                          header: "Member",
                          render: (w) => (
                            <span className="flex flex-col gap-0.5">
                              <b className="flex items-center gap-1.5">
                                {w.memberName}
                                {w.needsAttention && (
                                  <span
                                    title="Needs attention — investigate in Paystack"
                                    className="inline-flex items-center gap-1 rounded-full bg-fail-tint px-2 py-0.5 text-[10px] font-extrabold text-fail"
                                  >
                                    <AlertTriangle size={11} />
                                    Attention
                                  </span>
                                )}
                              </b>
                              <span className="font-mono text-xs text-mute">
                                {w.memberCode || w.memberId} · {w.reference}
                              </span>
                            </span>
                          ),
                        },
                        {
                          header: "Amount",
                          align: "right",
                          render: (w) => (
                            <b className="tabular-nums">
                              {formatNaira(w.amountKobo)}
                            </b>
                          ),
                        },
                        {
                          header: "Destination bank",
                          render: (w) => (
                            <span className="flex flex-col gap-0.5">
                              <span className="font-semibold text-ink">
                                {w.bankName} · {w.accountNumber}
                              </span>
                              <span className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-mute">
                                <span>{w.accountName}</span>
                                {w.nameMatches === false && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-pending-tint px-1.5 py-0.5 text-[10px] font-bold text-pending">
                                    Name mismatch
                                  </span>
                                )}
                                {isHoldActive(w.securityHoldUntil) && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-fail-tint px-1.5 py-0.5 text-[10px] font-bold text-fail">
                                    48h hold
                                  </span>
                                )}
                              </span>
                            </span>
                          ),
                        },
                        {
                          header: "Requested",
                          render: (w) => (
                            <span className="text-xs font-semibold text-mute">
                              {fmtDate(w.createdAt)}
                            </span>
                          ),
                        },
                        {
                          header: "Status",
                          render: (w) => (
                            <span className="flex flex-col items-start gap-1">
                              <Pill tone={STATUS_TONE[w.status]} icon={false}>
                                {w.statusLabel}
                              </Pill>
                              {w.rejectionReason && (
                                <span className="max-w-44 truncate text-xs font-semibold text-fail">
                                  {w.rejectionReason}
                                </span>
                              )}
                              {w.failureReason && (
                                <span className="max-w-44 truncate text-xs font-semibold text-fail">
                                  {w.failureReason}
                                </span>
                              )}
                            </span>
                          ),
                        },
                        {
                          header: "Action",
                          render: (w) => {
                            const isBusy = busyId === w.id;
                            if (w.status === "requested") {
                              return (
                                <span
                                  className="flex flex-wrap gap-1.5"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <Button
                                    size="sm"
                                    disabled={isBusy}
                                    onClick={() => setApproveTarget(w)}
                                  >
                                    Approve
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="text-fail"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setRejectTarget(w);
                                      setRejectReason("");
                                    }}
                                  >
                                    Reject
                                  </Button>
                                </span>
                              );
                            }
                            if (w.status === "approved") {
                              return (
                                <span
                                  className="flex flex-wrap items-center gap-1.5"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {isSuper ? (
                                    <Button
                                      size="sm"
                                      icon={<KeyRound size={14} />}
                                      disabled={isBusy}
                                      onClick={() => openReleaseModal(w)}
                                    >
                                      Release
                                    </Button>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-soft px-2.5 py-1 text-[11px] font-bold text-mute">
                                      <Clock size={12} />
                                      Super Admin release
                                    </span>
                                  )}
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="text-fail"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setRejectTarget(w);
                                      setRejectReason("");
                                    }}
                                  >
                                    Reject
                                  </Button>
                                </span>
                              );
                            }
                            if (w.status === "processing") {
                              return (
                                <span onClick={(e) => e.stopPropagation()}>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    icon={<RefreshCw size={13} />}
                                    disabled={isBusy}
                                    onClick={() => void handleVerify(w)}
                                  >
                                    {isBusy ? "Checking…" : "Recheck"}
                                  </Button>
                                </span>
                              );
                            }
                            return (
                              <span className="text-xs font-semibold text-mute">
                                View
                              </span>
                            );
                          },
                        },
                      ]}
                    />

                    {/* Pagination */}
                    {meta.total > 0 && (
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                        <p className="text-[13px] font-semibold text-mute">
                          Showing {firstRow}–{lastRow} of {meta.total}{" "}
                          withdrawal{meta.total === 1 ? "" : "s"}
                        </p>
                        {meta.last_page > 1 && (
                          <div className="flex items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              aria-label="Previous page"
                              icon={<ChevronLeft size={16} />}
                              disabled={page <= 1}
                              onClick={() => setPage((p) => Math.max(1, p - 1))}
                            >
                              <span className="sr-only">Previous page</span>
                            </Button>
                            <span className="text-xs font-bold text-mute">
                              Page {meta.current_page} of {meta.last_page}
                            </span>
                            <Button
                              variant="outline"
                              size="sm"
                              aria-label="Next page"
                              icon={<ChevronRight size={16} />}
                              disabled={page >= meta.last_page}
                              onClick={() =>
                                setPage((p) => Math.min(meta.last_page, p + 1))
                              }
                            >
                              <span className="sr-only">Next page</span>
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
        </Card>
      </div>

      {/* Withdrawal detail modal */}
      <Modal
        open={!!detail}
        title={`Withdrawal ${detail?.reference ?? ""}`}
        onClose={() => setDetail(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setDetail(null)}>
              Close
            </Button>
            {detail?.status === "requested" && (
              <>
                <Button
                  variant="outline"
                  className="text-fail"
                  onClick={() => {
                    const target = detail;
                    setDetail(null);
                    setRejectTarget(target);
                    setRejectReason("");
                  }}
                >
                  Reject
                </Button>
                <Button
                  onClick={() => {
                    const target = detail;
                    setDetail(null);
                    setApproveTarget(target);
                  }}
                >
                  Approve
                </Button>
              </>
            )}
            {detail?.status === "approved" && (
              <>
                <Button
                  variant="outline"
                  className="text-fail"
                  onClick={() => {
                    const target = detail;
                    setDetail(null);
                    setRejectTarget(target);
                    setRejectReason("");
                  }}
                >
                  Reject
                </Button>
                {isSuper && (
                  <Button
                    icon={<KeyRound size={15} />}
                    onClick={() => {
                      const target = detail;
                      setDetail(null);
                      openReleaseModal(target);
                    }}
                  >
                    Release payment
                  </Button>
                )}
              </>
            )}
            {detail?.status === "processing" && (
              <Button
                icon={<RefreshCw size={15} />}
                disabled={busyId === detail.id}
                onClick={() => void handleVerify(detail)}
              >
                Recheck Paystack status
              </Button>
            )}
          </>
        }
      >
        {detail && (
          <div className="flex flex-col gap-3">
            {detailLoading && (
              <p className="text-xs font-semibold text-mute">
                Refreshing latest details…
              </p>
            )}
            {detail.needsAttention && (
              <Banner tone="fail" icon={<AlertTriangle size={18} />}>
                <b>Needs attention:</b> Paystack reconciliation detected a
                mismatch. Investigate in the Paystack dashboard before taking
                further action.
              </Banner>
            )}
            {detail.nameMatches === false && (
              <Banner tone="warn" icon={<ShieldAlert size={18} />}>
                The bank account name does not match the member’s registered
                name. Verify carefully before approving or releasing.
              </Banner>
            )}
            {isHoldActive(detail.securityHoldUntil) && (
              <Banner tone="warn" icon={<Lock size={18} />}>
                Member is in a 48-hour security pause until{" "}
                <b>{fmtDate(detail.securityHoldUntil)}</b>.
              </Banner>
            )}
            <Card tone="soft" className="flex flex-col gap-1">
              <KeyValue
                label="Status"
                value={
                  <Pill tone={STATUS_TONE[detail.status]} icon={false}>
                    {detail.statusLabel}
                  </Pill>
                }
              />
              <KeyValue
                label="Amount"
                value={<b>{formatNaira(detail.amountKobo)}</b>}
              />
              <KeyValue
                label="Member"
                value={`${detail.memberName}${detail.memberCode ? ` (${detail.memberCode})` : ""}`}
              />
              <KeyValue
                label="Destination bank"
                value={`${detail.bankName} · ${detail.accountNumber}`}
              />
              <KeyValue label="Account name" value={detail.accountName} />
              {detail.nameMatches !== null &&
                detail.nameMatches !== undefined && (
                  <KeyValue
                    label="Name check"
                    value={
                      detail.nameMatches ? (
                        <Pill tone="ok" icon={<ShieldCheck size={12} />}>
                          Matches member name
                        </Pill>
                      ) : (
                        <Pill tone="pending" icon={<AlertTriangle size={12} />}>
                          Name mismatch
                        </Pill>
                      )
                    }
                  />
                )}
              {detail.note && <KeyValue label="Member note" value={detail.note} />}
              <KeyValue label="Requested" value={fmtDate(detail.createdAt)} />
              {detail.approvedAt && (
                <KeyValue
                  label="Approved"
                  value={`${detail.approvedBy ? `${detail.approvedBy} · ` : ""}${fmtDate(detail.approvedAt)}`}
                />
              )}
              {detail.releasedAt && (
                <KeyValue
                  label="Released"
                  value={`${detail.releasedBy ? `${detail.releasedBy} · ` : ""}${fmtDate(detail.releasedAt)}`}
                />
              )}
              {detail.paidAt && (
                <KeyValue label="Paid at" value={fmtDate(detail.paidAt)} />
              )}
              {detail.gatewayReference && (
                <KeyValue
                  label="Paystack reference"
                  value={detail.gatewayReference}
                />
              )}
              {detail.rejectionReason && (
                <KeyValue
                  label="Rejection reason"
                  value={
                    <span className="text-fail">{detail.rejectionReason}</span>
                  }
                />
              )}
              {detail.failureReason && (
                <KeyValue
                  label="Failure reason"
                  value={
                    <span className="text-fail">{detail.failureReason}</span>
                  }
                />
              )}
            </Card>
          </div>
        )}
      </Modal>

      {/* Approve confirmation modal */}
      <Modal
        open={!!approveTarget}
        title="Approve withdrawal request"
        onClose={() => setApproveTarget(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setApproveTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={busyId === approveTarget?.id}
              onClick={() => void handleApprove()}
            >
              {busyId === approveTarget?.id
                ? "Approving…"
                : "Approve for release"}
            </Button>
          </>
        }
      >
        {approveTarget && (
          <>
            <p className="text-sm font-semibold text-mute">
              Approving does not send money yet. It advances the request to{" "}
              <b className="text-ink">Awaiting release</b> and notifies Super
              Admins to release the Paystack transfer.
            </p>
            {approveTarget.nameMatches === false && (
              <Banner tone="warn" icon={<ShieldAlert size={18} />}>
                Bank account name (<b>{approveTarget.accountName}</b>) does not
                match <b>{approveTarget.memberName}</b>.
              </Banner>
            )}
            <Card tone="soft" className="flex flex-col gap-1">
              <KeyValue label="Member" value={approveTarget.memberName} />
              <KeyValue
                label="Amount"
                value={<b>{formatNaira(approveTarget.amountKobo)}</b>}
              />
              <KeyValue
                label="Destination"
                value={`${approveTarget.bankName} · ${approveTarget.accountNumber}`}
              />
              <KeyValue label="Account name" value={approveTarget.accountName} />
            </Card>
          </>
        )}
      </Modal>

      {/* Reject modal */}
      <Modal
        open={!!rejectTarget}
        title={`Reject withdrawal for ${rejectTarget?.memberName ?? ""}`}
        onClose={() => setRejectTarget(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setRejectTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={busyId === rejectTarget?.id}
              onClick={() => void handleReject()}
            >
              {busyId === rejectTarget?.id
                ? "Rejecting…"
                : "Reject & refund wallet"}
            </Button>
          </>
        }
      >
        <p className="text-sm font-semibold text-mute">
          Rejecting immediately returns{" "}
          <b className="text-ink">
            {rejectTarget ? formatNaira(rejectTarget.amountKobo) : ""}
          </b>{" "}
          to the member’s available wallet balance and notifies them.
        </p>
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          Reason (optional)
          <textarea
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="e.g. Account name does not match member record"
            className="w-full rounded-input border-[1.5px] border-line bg-white p-3.5 text-[15px] font-semibold outline-none focus:border-brand"
          />
        </label>
      </Modal>

      {/* Super Admin 2-step Release modal */}
      <Modal
        open={!!releaseTarget}
        title={
          releaseStep === 1
            ? "Release payment · Step 1 of 2"
            : "Release payment · Step 2 of 2"
        }
        onClose={() => !releaseBusy && setReleaseTarget(null)}
        footer={
          releaseStep === 1 ? (
            <>
              <Button
                variant="outline"
                disabled={releaseBusy}
                onClick={() => setReleaseTarget(null)}
              >
                Cancel
              </Button>
              <Button
                disabled={!releasePassword || releaseBusy}
                onClick={() => void handleRequestReleaseCode()}
              >
                {releaseBusy ? "Sending code…" : "Send 6-digit release code"}
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="outline"
                disabled={releaseBusy}
                onClick={() => {
                  setReleaseStep(1);
                  setReleaseError(null);
                }}
              >
                Back
              </Button>
              <Button
                disabled={releaseCode.trim().length !== 6 || releaseBusy}
                onClick={() => void handleConfirmRelease()}
              >
                {releaseBusy ? "Releasing transfer…" : "Confirm & release"}
              </Button>
            </>
          )
        }
      >
        {releaseTarget && (
          <div className="flex flex-col gap-3.5">
            <Card tone="soft" className="flex flex-col gap-1">
              <KeyValue label="Member" value={releaseTarget.memberName} />
              <KeyValue
                label="Amount"
                value={<b>{formatNaira(releaseTarget.amountKobo)}</b>}
              />
              <KeyValue
                label="Destination"
                value={`${releaseTarget.bankName} · ${releaseTarget.accountNumber}`}
              />
              <KeyValue label="Account name" value={releaseTarget.accountName} />
              <KeyValue label="Reference" value={releaseTarget.reference} />
            </Card>

            {releaseStep === 1 ? (
              <form
                autoComplete="off"
                className="flex flex-col gap-3.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (releasePassword.trim() && !releaseBusy) {
                    void handleRequestReleaseCode();
                  }
                }}
              >
                <p className="text-sm font-semibold leading-relaxed text-mute">
                  Re-enter your Super Admin password to receive a 6-digit
                  one-time release code at your email address.
                </p>
                <TextField
                  label="Your Super Admin password"
                  name="admin-release-password"
                  type={showPassword ? "text" : "password"}
                  value={releasePassword}
                  onChange={(e) => {
                    setReleasePassword(e.target.value);
                    setReleaseError(null);
                  }}
                  autoComplete="new-password"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  trailing={
                    <button
                      type="button"
                      aria-label={
                        showPassword ? "Hide password" : "Show password"
                      }
                      onClick={() => setShowPassword((v) => !v)}
                      className="flex size-9 items-center justify-center rounded-full text-mute hover:bg-soft hover:text-ink"
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  }
                />
              </form>
            ) : (
              <>
                {releaseInfo && (
                  <Banner tone="info" icon={<Check size={18} />}>
                    {releaseInfo}
                  </Banner>
                )}
                <p className="text-sm font-semibold leading-relaxed text-mute">
                  Review the member and bank details in the email, then enter
                  the 6-digit code below. Codes expire after 10 minutes (max 5
                  attempts).
                </p>
                <TextField
                  label="6-digit release code"
                  inputMode="numeric"
                  value={releaseCode}
                  onChange={(e) => {
                    setReleaseCode(
                      e.target.value.replace(/\D/g, "").slice(0, 6),
                    );
                    setReleaseError(null);
                  }}
                  placeholder="123456"
                />
                <div className="flex items-center justify-between text-xs font-semibold text-mute">
                  <span>Didn’t receive the email?</span>
                  <button
                    type="button"
                    disabled={cooldown > 0 || releaseBusy || !releasePassword}
                    onClick={() => void handleRequestReleaseCode()}
                    className="font-bold text-brand hover:underline disabled:opacity-45"
                  >
                    {cooldown > 0
                      ? `Resend in ${cooldown}s`
                      : "Resend release code"}
                  </button>
                </div>
              </>
            )}

            {releaseError && (
              <Banner tone="fail" icon={<X size={18} />}>
                {releaseError}
              </Banner>
            )}
          </div>
        )}
      </Modal>

      {/* Central Paystack Wallet Modals */}
      <Modal
        open={fundOpen}
        title="Fund central Paystack wallet"
        onClose={() => setFundOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setFundOpen(false)}>
              Cancel
            </Button>
            <Button disabled={fundNaira <= 0} onClick={handleFundCentral}>
              {fundNaira > 0
                ? `Fund ${formatNaira(fundKobo)}`
                : "Fund wallet"}
            </Button>
          </>
        }
      >
        <TextField
          label="Amount to fund (₦)"
          inputMode="numeric"
          value={fundAmount}
          onChange={(e) => setFundAmount(e.target.value.replace(/[^\d.]/g, ""))}
          placeholder="e.g. 500000"
        />
        <div className="flex flex-wrap gap-2">
          {QUICK_AMOUNTS.map((amt) => (
            <Button
              key={amt}
              size="sm"
              variant={fundNaira === amt ? "dark" : "outline"}
              onClick={() => setFundAmount(String(amt))}
            >
              {formatNaira(naira(amt))}
            </Button>
          ))}
        </div>
        <SelectField
          label="Payment channel"
          value={fundChannel}
          onChange={(e) => setFundChannel(e.target.value)}
          options={[
            "Paystack · Bank transfer",
            "Paystack · Card",
            "Paystack · Dedicated virtual account",
          ]}
        />
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          Note (optional)
          <textarea
            rows={2}
            value={fundNote}
            onChange={(e) => setFundNote(e.target.value)}
            placeholder="e.g. Funding for member withdrawals"
            className="w-full rounded-input border-[1.5px] border-line bg-white p-3.5 text-[15px] font-semibold outline-none focus:border-brand"
          />
        </label>
      </Modal>

      <Modal
        open={withdrawOpen}
        title="Withdraw to local bank account"
        onClose={() => setWithdrawOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setWithdrawOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={withdrawNaira <= 0 || withdrawTooMuch}
              onClick={handleWithdrawCentral}
            >
              {withdrawNaira > 0 && !withdrawTooMuch
                ? `Withdraw ${formatNaira(withdrawKobo)}`
                : "Withdraw"}
            </Button>
          </>
        }
      >
        <Card tone="soft" className="flex flex-col gap-1">
          <KeyValue
            label="Available balance"
            value={<b>{formatNaira(availableBalanceKobo)}</b>}
          />
          <KeyValue label="Sending to" value={formatBank(bankAccount)} />
          <KeyValue label="Account name" value={bankAccount.accountName} />
        </Card>
        <TextField
          label="Amount to withdraw (₦)"
          inputMode="numeric"
          value={withdrawAmount}
          onChange={(e) =>
            setWithdrawAmount(e.target.value.replace(/[^\d.]/g, ""))
          }
          placeholder="e.g. 250000"
          error={
            withdrawTooMuch
              ? `Amount exceeds available balance (${formatNaira(availableBalanceKobo)}).`
              : undefined
          }
        />
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          Note (optional)
          <textarea
            rows={2}
            value={withdrawNote}
            onChange={(e) => setWithdrawNote(e.target.value)}
            placeholder="Optional transfer note"
            className="w-full rounded-input border-[1.5px] border-line bg-white p-3.5 text-[15px] font-semibold outline-none focus:border-brand"
          />
        </label>
      </Modal>

      <Modal
        open={bankOpen}
        title="Update local bank account"
        onClose={() => setBankOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setBankOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={
                !bankNameDraft.trim() ||
                acctNumDraft.replace(/\D/g, "").length !== 10 ||
                !acctNameDraft.trim()
              }
              onClick={handleSaveBank}
            >
              Save bank account
            </Button>
          </>
        }
      >
        <TextField
          label="Bank name"
          value={bankNameDraft}
          onChange={(e) => setBankNameDraft(e.target.value)}
        />
        <TextField
          label="Account number"
          inputMode="numeric"
          value={acctNumDraft}
          onChange={(e) =>
            setAcctNumDraft(e.target.value.replace(/\D/g, "").slice(0, 10))
          }
        />
        <TextField
          label="Account name"
          value={acctNameDraft}
          onChange={(e) => setAcctNameDraft(e.target.value)}
        />
      </Modal>
    </>
  );
}
