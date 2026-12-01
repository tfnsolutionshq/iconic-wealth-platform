import { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Clock,
  Download,
  Landmark,
  Plus,
  Search,
  Wallet,
  X,
} from "lucide-react";
import { formatNaira, naira } from "@/domain/rules";
import { useToast } from "../../../contexts/ToastContext";
import {
  Banner,
  Button,
  Card,
  DataTable,
  KeyValue,
  Kpi,
  Modal,
  Pill,
  SelectField,
  TextField,
  cn,
} from "../../../design-system";
import { AdminPageHeader } from "../../../layouts/AdminLayout";
import { downloadCsv } from "../../../utils/csv";

type MainSection = "withdrawals" | "ledger";
type WithdrawalStatus = "Pending" | "Paid" | "Rejected";
type WithdrawalFilter = "All" | WithdrawalStatus;
type LedgerTab =
  | "All"
  | "Funding"
  | "Member withdrawal"
  | "Admin withdrawal"
  | "Disbursement";
type TxStatus = "Successful" | "Pending" | "Failed";

interface MemberWithdrawalRequest {
  id: string;
  reference: string;
  memberId: string;
  memberName: string;
  amountKobo: number;
  bankName: string;
  accountMasked: string;
  accountName: string;
  requestedAt: string;
  status: WithdrawalStatus;
  proofRef?: string;
  rejectionReason?: string;
}

interface AdminWalletTx {
  id: string;
  reference: string;
  kind: "Funding" | "Member withdrawal" | "Admin withdrawal" | "Disbursement";
  direction: "Credit" | "Debit";
  amountKobo: number;
  channel: string;
  destination: string;
  status: TxStatus;
  createdAt: string;
  note: string;
}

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

const INITIAL_BALANCE_KOBO = naira(4_850_000);

const INITIAL_MEMBER_WITHDRAWALS: MemberWithdrawalRequest[] = [
  {
    id: "mwd-1",
    reference: "WDR-20261201-001",
    memberId: "DLRW7G",
    memberName: "Marycynthia Ezeanya",
    amountKobo: naira(154_220),
    bankName: "Access Bank",
    accountMasked: "Access Bank · 0085148566",
    accountName: "MARYCYNTHIA EZEANYA",
    requestedAt: "2026-12-01T10:15:00Z",
    status: "Pending",
  },
  {
    id: "mwd-2",
    reference: "WDR-20261201-002",
    memberId: "K2TGV3",
    memberName: "Funmilayo Adebayo",
    amountKobo: naira(246_750),
    bankName: "GTBank",
    accountMasked: "GTBank · 0123456789",
    accountName: "FUNMILAYO ADEBAYO",
    requestedAt: "2026-12-01T09:42:00Z",
    status: "Pending",
  },
  {
    id: "mwd-3",
    reference: "WDR-20261130-008",
    memberId: "M3JZLN",
    memberName: "Bisola Akande",
    amountKobo: naira(94_500),
    bankName: "First Bank",
    accountMasked: "First Bank · 3045674027",
    accountName: "BISOLA AKANDE",
    requestedAt: "2026-11-30T15:20:00Z",
    status: "Paid",
    proofRef: "TRF2026113000912",
  },
];

const INITIAL_TXS: AdminWalletTx[] = [
  {
    id: "awt-1",
    reference: "PSTK-FUND-20261201-01",
    kind: "Funding",
    direction: "Credit",
    amountKobo: naira(3_000_000),
    channel: "Paystack · Bank transfer",
    destination: "Central Admin Paystack wallet",
    status: "Successful",
    createdAt: "2026-12-01T09:15:00Z",
    note: "Paystack wallet top-up ahead of December 2026 payout disbursement",
  },
  {
    id: "awt-2",
    reference: "PB-2026-12",
    kind: "Disbursement",
    direction: "Debit",
    amountKobo: naira(154_220),
    channel: "Wallet payout credit",
    destination: "Member wallets (PB-2026-12)",
    status: "Successful",
    createdAt: "2026-12-01T09:30:00Z",
    note: "December 2026 savings & interest credited to member wallets",
  },
  {
    id: "awt-3",
    reference: "WDR-20261130-008",
    kind: "Member withdrawal",
    direction: "Debit",
    amountKobo: naira(94_500),
    channel: "Paystack transfer",
    destination: "Bisola Akande · First Bank · 3045674027",
    status: "Successful",
    createdAt: "2026-11-30T15:25:00Z",
    note: "Approved member withdrawal · Ref TRF2026113000912",
  },
  {
    id: "awt-4",
    reference: "ADM-WDR-20261129-04",
    kind: "Admin withdrawal",
    direction: "Debit",
    amountKobo: naira(500_000),
    channel: "Bank transfer",
    destination: "Zenith Bank · 1018473910",
    status: "Successful",
    createdAt: "2026-11-29T16:10:00Z",
    note: "Settlement withdrawal to cooperative local bank account",
  },
  {
    id: "awt-5",
    reference: "PSTK-FUND-20261120-02",
    kind: "Funding",
    direction: "Credit",
    amountKobo: naira(2_598_720),
    channel: "Paystack · Card",
    destination: "Central Admin Paystack wallet",
    status: "Successful",
    createdAt: "2026-11-20T11:45:00Z",
    note: "Wallet funding for operational reserve",
  },
];

const WD_TONE: Record<WithdrawalStatus, "pending" | "ok" | "fail"> = {
  Pending: "pending",
  Paid: "ok",
  Rejected: "fail",
};

const STATUS_TONE: Record<TxStatus, "ok" | "pending" | "fail"> = {
  Successful: "ok",
  Pending: "pending",
  Failed: "fail",
};

const QUICK_AMOUNTS = [100_000, 500_000, 1_000_000, 2_500_000] as const;

const fmtDate = (iso: string) => {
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

const maskAccount = (acct: AdminBankAccount) =>
  `${acct.bankName} · ${acct.accountNumber}`;

export function AdminWalletsPage() {
  const toast = useToast();

  const [balanceKobo, setBalanceKobo] = useState<number>(INITIAL_BALANCE_KOBO);
  const [bankAccount, setBankAccount] =
    useState<AdminBankAccount>(INITIAL_BANK);
  const [memberWithdrawals, setMemberWithdrawals] = useState<
    MemberWithdrawalRequest[]
  >(INITIAL_MEMBER_WITHDRAWALS);
  const [txs, setTxs] = useState<AdminWalletTx[]>(INITIAL_TXS);

  const [section, setSection] = useState<MainSection>("withdrawals");
  const [wdFilter, setWdFilter] = useState<WithdrawalFilter>("All");
  const [ledgerTab, setLedgerTab] = useState<LedgerTab>("All");
  const [search, setSearch] = useState("");
  const [viewingTx, setViewingTx] = useState<AdminWalletTx | null>(null);

  // Approve / reject member withdrawal modal state
  const [approveReq, setApproveReq] = useState<MemberWithdrawalRequest | null>(
    null,
  );
  const [approveProof, setApproveProof] = useState("");
  const [rejectReq, setRejectReq] = useState<MemberWithdrawalRequest | null>(
    null,
  );
  const [rejectReason, setRejectReason] = useState("");

  // Fund central Paystack wallet modal state
  const [fundOpen, setFundOpen] = useState(false);
  const [fundAmount, setFundAmount] = useState("");
  const [fundChannel, setFundChannel] = useState("Paystack · Bank transfer");
  const [fundNote, setFundNote] = useState("");

  // Admin withdraw to local bank modal state
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [withdrawNote, setWithdrawNote] = useState("");

  // Edit local bank account modal state
  const [bankOpen, setBankOpen] = useState(false);
  const [bankNameDraft, setBankNameDraft] = useState(INITIAL_BANK.bankName);
  const [acctNumDraft, setAcctNumDraft] = useState(INITIAL_BANK.accountNumber);
  const [acctNameDraft, setAcctNameDraft] = useState(INITIAL_BANK.accountName);

  const q = search.trim().toLowerCase();

  const filteredWithdrawals = useMemo(
    () =>
      memberWithdrawals.filter(
        (w) =>
          (wdFilter === "All" || w.status === wdFilter) &&
          (!q ||
            `${w.memberName} ${w.memberId} ${w.reference} ${w.bankName} ${w.accountMasked}`
              .toLowerCase()
              .includes(q)),
      ),
    [memberWithdrawals, wdFilter, q],
  );

  const filteredTxs = useMemo(
    () =>
      txs.filter(
        (t) =>
          (ledgerTab === "All" || t.kind === ledgerTab) &&
          (!q ||
            `${t.reference} ${t.kind} ${t.channel} ${t.destination} ${t.note}`
              .toLowerCase()
              .includes(q)),
      ),
    [txs, ledgerTab, q],
  );

  const pendingWithdrawals = memberWithdrawals.filter(
    (w) => w.status === "Pending",
  );
  const pendingWithdrawalsSum = pendingWithdrawals.reduce(
    (s, w) => s + w.amountKobo,
    0,
  );
  const totalFundedKobo = txs
    .filter((t) => t.kind === "Funding" && t.status === "Successful")
    .reduce((s, t) => s + t.amountKobo, 0);
  const memberWithdrawalsPaidKobo = txs
    .filter((t) => t.kind === "Member withdrawal" && t.status === "Successful")
    .reduce((s, t) => s + t.amountKobo, 0);
  const adminWithdrawalsKobo = txs
    .filter((t) => t.kind === "Admin withdrawal" && t.status === "Successful")
    .reduce((s, t) => s + t.amountKobo, 0);

  const fundNaira = Number(fundAmount.replace(/[^\d.]/g, "")) || 0;
  const fundKobo = naira(fundNaira);

  const withdrawNaira = Number(withdrawAmount.replace(/[^\d.]/g, "")) || 0;
  const withdrawKobo = naira(withdrawNaira);
  const withdrawTooMuch = withdrawKobo > balanceKobo;

  const approveExceedsBalance =
    Boolean(approveReq) && (approveReq?.amountKobo ?? 0) > balanceKobo;

  const openFund = () => {
    setFundAmount("");
    setFundChannel("Paystack · Bank transfer");
    setFundNote("");
    setFundOpen(true);
  };

  const openWithdraw = () => {
    setWithdrawAmount("");
    setWithdrawNote("");
    setWithdrawOpen(true);
  };

  const openBankModal = () => {
    setBankNameDraft(bankAccount.bankName);
    setAcctNumDraft(bankAccount.accountNumber);
    setAcctNameDraft(bankAccount.accountName);
    setBankOpen(true);
  };

  const handleApproveMemberWithdrawal = () => {
    if (!approveReq || !approveProof.trim() || approveExceedsBalance) return;
    const ref = approveProof.trim();
    const nowIso = new Date().toISOString();
    setBalanceKobo((prev) => Math.max(0, prev - approveReq.amountKobo));
    setMemberWithdrawals((prev) =>
      prev.map((w) =>
        w.id === approveReq.id ? { ...w, status: "Paid", proofRef: ref } : w,
      ),
    );
    setTxs((prev) => [
      {
        id: `awt-${Date.now()}`,
        reference: approveReq.reference,
        kind: "Member withdrawal",
        direction: "Debit",
        amountKobo: approveReq.amountKobo,
        channel: "Paystack transfer",
        destination: `${approveReq.memberName} · ${approveReq.accountMasked}`,
        status: "Successful",
        createdAt: nowIso,
        note: `Approved member withdrawal to ${approveReq.accountName} · Ref ${ref}`,
      },
      ...prev,
    ]);
    toast(
      `Approved and paid ${formatNaira(approveReq.amountKobo)} to ${approveReq.memberName} (${approveReq.accountMasked}).`,
    );
    setApproveReq(null);
    setApproveProof("");
  };

  const handleRejectMemberWithdrawal = () => {
    if (!rejectReq || !rejectReason.trim()) return;
    const reason = rejectReason.trim();
    setMemberWithdrawals((prev) =>
      prev.map((w) =>
        w.id === rejectReq.id
          ? { ...w, status: "Rejected", rejectionReason: reason }
          : w,
      ),
    );
    toast(`Rejected withdrawal request for ${rejectReq.memberName}.`);
    setRejectReq(null);
    setRejectReason("");
  };

  const handleFund = () => {
    if (fundNaira <= 0) return;
    const nowIso = new Date().toISOString();
    const ref = `PSTK-FUND-${Date.now().toString().slice(-6)}`;
    setBalanceKobo((prev) => prev + fundKobo);
    setTxs((prev) => [
      {
        id: `awt-${Date.now()}`,
        reference: ref,
        kind: "Funding",
        direction: "Credit",
        amountKobo: fundKobo,
        channel: fundChannel,
        destination: "Central Admin Paystack wallet",
        status: "Successful",
        createdAt: nowIso,
        note: fundNote.trim() || `Funded Paystack wallet via ${fundChannel}`,
      },
      ...prev,
    ]);
    toast(`Paystack wallet funded with ${formatNaira(fundKobo)}.`);
    setFundOpen(false);
  };

  const handleWithdraw = () => {
    if (withdrawNaira <= 0 || withdrawTooMuch) return;
    const nowIso = new Date().toISOString();
    const ref = `ADM-WDR-${Date.now().toString().slice(-6)}`;
    setBalanceKobo((prev) => Math.max(0, prev - withdrawKobo));
    setTxs((prev) => [
      {
        id: `awt-${Date.now()}`,
        reference: ref,
        kind: "Admin withdrawal",
        direction: "Debit",
        amountKobo: withdrawKobo,
        channel: "Bank transfer",
        destination: maskAccount(bankAccount),
        status: "Successful",
        createdAt: nowIso,
        note:
          withdrawNote.trim() ||
          `Admin withdrawal to ${maskAccount(bankAccount)} (${bankAccount.accountName})`,
      },
      ...prev,
    ]);
    toast(
      `Withdrew ${formatNaira(withdrawKobo)} to ${maskAccount(bankAccount)}.`,
    );
    setWithdrawOpen(false);
  };

  const handleSaveBank = () => {
    if (
      !bankNameDraft.trim() ||
      acctNumDraft.replace(/\D/g, "").length !== 10 ||
      !acctNameDraft.trim()
    ) {
      return;
    }
    setBankAccount({
      bankName: bankNameDraft.trim(),
      accountNumber: acctNumDraft.replace(/\D/g, ""),
      accountName: acctNameDraft.trim().toUpperCase(),
    });
    toast("Settlement bank account updated.");
    setBankOpen(false);
  };

  const exportCsv = () => {
    if (section === "withdrawals") {
      downloadCsv(
        "member-withdrawal-requests.csv",
        [
          "Reference",
          "Member ID",
          "Member",
          "Amount",
          "Bank account",
          "Status",
          "Requested",
        ],
        filteredWithdrawals.map((w) => [
          w.reference,
          w.memberId,
          w.memberName,
          formatNaira(w.amountKobo),
          w.accountMasked,
          w.status,
          fmtDate(w.requestedAt),
        ]),
      );
      toast("Member withdrawal requests exported.");
      return;
    }
    downloadCsv(
      "admin-paystack-wallet.csv",
      [
        "Reference",
        "Type",
        "Direction",
        "Amount",
        "Channel",
        "Destination",
        "Status",
        "Date",
      ],
      filteredTxs.map((t) => [
        t.reference,
        t.kind,
        t.direction,
        formatNaira(t.amountKobo),
        t.channel,
        t.destination,
        t.status,
        fmtDate(t.createdAt),
      ]),
    );
    toast("Wallet ledger exported.");
  };

  return (
    <>
      <AdminPageHeader
        title="Wallet"
        sub="Manage your central Paystack wallet, approve member bank withdrawals, and withdraw to your local bank account."
        actions={
          <Button
            variant="outline"
            size="sm"
            icon={<Download size={16} />}
            onClick={exportCsv}
          >
            Export CSV
          </Button>
        }
      />

      <div className="flex flex-col gap-5 px-4 py-5 sm:px-8 sm:py-6">
        {/* Central Admin Paystack wallet balance card + settlement bank card */}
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
            <div className="text-3xl font-extrabold tracking-tight tabular-nums sm:text-[42px]">
              {formatNaira(balanceKobo)}
            </div>
            <p className="text-[13px] font-semibold leading-relaxed text-white/75">
              Fund this central Paystack wallet to cover member bank withdrawal
              approvals, or withdraw available funds to your local bank account.
            </p>
            <div className="flex flex-wrap gap-2.5 pt-1">
              <Button
                size="md"
                variant="gold"
                icon={<Plus size={18} />}
                onClick={openFund}
              >
                Fund Paystack wallet
              </Button>
              <Button
                size="md"
                variant="outline"
                className="border-white/25 bg-white/10 text-white hover:bg-white/20"
                icon={<ArrowUpRight size={18} />}
                disabled={balanceKobo <= 0}
                onClick={openWithdraw}
              >
                Withdraw to bank
              </Button>
            </div>
          </Card>

          <Card className="flex flex-col justify-between gap-4 p-6">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-extrabold">
                  Local bank account
                </h2>
                <Pill tone="ok" icon={<Check size={12} />}>
                  Verified
                </Pill>
              </div>
              <div className="flex items-center gap-3 rounded-2xl bg-soft p-3.5">
                <span className="flex size-10.5 shrink-0 items-center justify-center rounded-input bg-white text-brand">
                  <Landmark size={20} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <b className="text-[15px]">{maskAccount(bankAccount)}</b>
                  <span className="truncate text-xs font-semibold text-mute">
                    {bankAccount.accountName}
                  </span>
                </span>
              </div>
              <p className="text-[13px] font-semibold leading-relaxed text-mute">
                Admin withdrawals from the central Paystack wallet settle
                directly into this local bank account.
              </p>
            </div>
            <button
              type="button"
              onClick={openBankModal}
              className="self-start text-sm font-bold text-brand hover:underline"
            >
              Change bank account
            </button>
          </Card>
        </div>

        {/* Summary KPIs */}
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <Kpi
            label="Pending member withdrawals"
            value={String(pendingWithdrawals.length)}
            note={formatNaira(pendingWithdrawalsSum)}
            tone={pendingWithdrawals.length > 0 ? "warn" : "good"}
          />
          <Kpi
            label="Total funded"
            value={formatNaira(totalFundedKobo)}
            note="Credits into Paystack wallet"
            tone="good"
          />
          <Kpi
            label="Member withdrawals paid"
            value={formatNaira(memberWithdrawalsPaidKobo)}
            note="Sent to members’ local banks"
          />
          <Kpi
            label="Admin withdrawals"
            value={formatNaira(adminWithdrawalsKobo)}
            note={`Sent to ${maskAccount(bankAccount)}`}
          />
        </div>

        {/* Tabbed Activity Card */}
        <Card className="flex flex-col gap-4 p-0 overflow-hidden">
          {/* Sleek underline main tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 pt-2">
            <div className="flex items-center gap-6" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={section === "withdrawals"}
                onClick={() => {
                  setSection("withdrawals");
                  setSearch("");
                }}
                className={cn(
                  "relative flex items-center gap-2 border-b-2 py-3.5 text-sm font-bold transition",
                  section === "withdrawals"
                    ? "border-brand text-brand"
                    : "border-transparent text-mute hover:text-ink",
                )}
              >
                <span>Member withdrawal requests</span>
                {pendingWithdrawals.length > 0 && (
                  <span
                    className={cn(
                      "inline-flex min-w-5 items-center justify-center rounded-full px-2 py-0.5 text-[11px] font-extrabold",
                      section === "withdrawals"
                        ? "bg-brand-tint text-brand-dark"
                        : "bg-pending-tint text-pending",
                    )}
                  >
                    {pendingWithdrawals.length} pending
                  </span>
                )}
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={section === "ledger"}
                onClick={() => {
                  setSection("ledger");
                  setSearch("");
                }}
                className={cn(
                  "relative flex items-center gap-2 border-b-2 py-3.5 text-sm font-bold transition",
                  section === "ledger"
                    ? "border-brand text-brand"
                    : "border-transparent text-mute hover:text-ink",
                )}
              >
                <span>Wallet ledger</span>
                <span
                  className={cn(
                    "inline-flex min-w-5 items-center justify-center rounded-full px-2 py-0.5 text-[11px] font-extrabold",
                    section === "ledger"
                      ? "bg-brand-tint text-brand-dark"
                      : "bg-soft text-mute",
                  )}
                >
                  {txs.length}
                </span>
              </button>
            </div>
          </div>

          {/* Sub-filter segmented control + search bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-5">
            {section === "withdrawals" ? (
              <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-soft p-1">
                {(
                  [
                    ["All", memberWithdrawals.length],
                    [
                      "Pending",
                      memberWithdrawals.filter((w) => w.status === "Pending")
                        .length,
                    ],
                    [
                      "Paid",
                      memberWithdrawals.filter((w) => w.status === "Paid")
                        .length,
                    ],
                    [
                      "Rejected",
                      memberWithdrawals.filter((w) => w.status === "Rejected")
                        .length,
                    ],
                  ] as [WithdrawalFilter, number][]
                ).map(([val, count]) => {
                  const active = wdFilter === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setWdFilter(val)}
                      className={cn(
                        "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition",
                        active
                          ? "bg-white text-brand shadow-xs"
                          : "text-mute hover:text-ink",
                      )}
                    >
                      <span>{val}</span>
                      <span
                        className={cn(
                          "rounded-full px-1.5 py-0.2 text-[11px]",
                          active
                            ? "bg-brand-tint text-brand-dark"
                            : "bg-line/60 text-mute",
                        )}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-soft p-1">
                {(
                  [
                    ["All", "All", txs.length],
                    [
                      "Funding",
                      "Funded",
                      txs.filter((t) => t.kind === "Funding").length,
                    ],
                    [
                      "Member withdrawal",
                      "Member withdrawals",
                      txs.filter((t) => t.kind === "Member withdrawal").length,
                    ],
                    [
                      "Admin withdrawal",
                      "Admin withdrawals",
                      txs.filter((t) => t.kind === "Admin withdrawal").length,
                    ],
                    [
                      "Disbursement",
                      "Disbursed",
                      txs.filter((t) => t.kind === "Disbursement").length,
                    ],
                  ] as [LedgerTab, string, number][]
                ).map(([val, label, count]) => {
                  const active = ledgerTab === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setLedgerTab(val)}
                      className={cn(
                        "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition",
                        active
                          ? "bg-white text-brand shadow-xs"
                          : "text-mute hover:text-ink",
                      )}
                    >
                      <span>{label}</span>
                      <span
                        className={cn(
                          "rounded-full px-1.5 py-0.2 text-[11px]",
                          active
                            ? "bg-brand-tint text-brand-dark"
                            : "bg-line/60 text-mute",
                        )}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <label className="flex h-10 w-full items-center gap-2 rounded-xl border border-line bg-soft/60 px-3 text-mute transition focus-within:border-brand focus-within:bg-white sm:w-64">
              <Search size={16} />
              <input
                className="w-full bg-transparent text-sm font-semibold text-ink outline-none"
                placeholder={
                  section === "withdrawals"
                    ? "Search member or bank…"
                    : "Search reference or note…"
                }
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
          </div>

          <div className="px-5 pb-5">
            {section === "withdrawals" ? (
              <DataTable<MemberWithdrawalRequest>
                rows={filteredWithdrawals}
                rowKey={(w) => w.id}
                empty="No member withdrawal requests match these filters"
                columns={[
                  {
                    header: "Member",
                    render: (w) => (
                      <span className="flex flex-col">
                        <b>{w.memberName}</b>
                        <span className="font-mono text-xs text-mute">
                          {w.memberId} · {w.reference}
                        </span>
                      </span>
                    ),
                  },
                  {
                    header: "Amount",
                    align: "right",
                    render: (w) => <b>{formatNaira(w.amountKobo)}</b>,
                  },
                  {
                    header: "Member’s local bank",
                    render: (w) => (
                      <span className="flex flex-col">
                        <span className="font-semibold text-ink">
                          {w.accountMasked}
                        </span>
                        <span className="text-xs font-semibold text-mute">
                          {w.accountName}
                        </span>
                      </span>
                    ),
                  },
                  {
                    header: "Requested",
                    render: (w) => (
                      <span className="text-xs font-semibold text-mute">
                        {fmtDate(w.requestedAt)}
                      </span>
                    ),
                  },
                  {
                    header: "Status",
                    render: (w) => (
                      <span className="flex flex-col items-start gap-1">
                        <Pill tone={WD_TONE[w.status]} icon={false}>
                          {w.status}
                        </Pill>
                        {w.proofRef && (
                          <span className="font-mono text-xs text-mute">
                            {w.proofRef}
                          </span>
                        )}
                        {w.rejectionReason && (
                          <span className="text-xs font-semibold text-fail">
                            {w.rejectionReason}
                          </span>
                        )}
                      </span>
                    ),
                  },
                  {
                    header: "Action",
                    render: (w) =>
                      w.status === "Pending" ? (
                        <span className="flex flex-wrap gap-1.5">
                          <Button
                            size="sm"
                            onClick={() => {
                              setApproveReq(w);
                              setApproveProof("");
                            }}
                          >
                            Approve & pay
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-fail"
                            onClick={() => {
                              setRejectReq(w);
                              setRejectReason("");
                            }}
                          >
                            Reject
                          </Button>
                        </span>
                      ) : (
                        <span className="text-xs font-semibold text-mute">
                          —
                        </span>
                      ),
                  },
                ]}
              />
            ) : (
              <DataTable<AdminWalletTx>
                rows={filteredTxs}
                rowKey={(t) => t.id}
                onRowClick={(t) => setViewingTx(t)}
                empty="No wallet transactions match these filters"
                columns={[
                  {
                    header: "Type",
                    render: (t) => (
                      <span className="inline-flex items-center gap-2 font-bold">
                        <span
                          className={`flex size-8 items-center justify-center rounded-xl ${
                            t.direction === "Credit"
                              ? "bg-ok-tint text-ok"
                              : "bg-soft text-ink"
                          }`}
                        >
                          {t.direction === "Credit" ? (
                            <ArrowDownLeft size={16} />
                          ) : (
                            <ArrowUpRight size={16} />
                          )}
                        </span>
                        <span className="flex flex-col">
                          <span>{t.kind}</span>
                          <span className="font-mono text-xs font-semibold text-mute">
                            {t.reference}
                          </span>
                        </span>
                      </span>
                    ),
                  },
                  {
                    header: "Channel",
                    render: (t) => (
                      <span className="text-sm font-semibold text-mute">
                        {t.channel}
                      </span>
                    ),
                  },
                  {
                    header: "Destination",
                    render: (t) => (
                      <span className="text-sm font-semibold text-ink">
                        {t.destination}
                      </span>
                    ),
                  },
                  {
                    header: "Amount",
                    align: "right",
                    render: (t) => (
                      <b
                        className={
                          t.direction === "Credit" ? "text-ok" : "text-ink"
                        }
                      >
                        {t.direction === "Credit" ? "+" : "−"}
                        {formatNaira(t.amountKobo)}
                      </b>
                    ),
                  },
                  {
                    header: "Status",
                    render: (t) => (
                      <Pill
                        tone={STATUS_TONE[t.status]}
                        icon={
                          t.status === "Successful" ? (
                            <Check size={12} />
                          ) : t.status === "Pending" ? (
                            <Clock size={12} />
                          ) : (
                            <X size={12} />
                          )
                        }
                      >
                        {t.status}
                      </Pill>
                    ),
                  },
                  {
                    header: "Date",
                    render: (t) => (
                      <span className="text-xs font-semibold text-mute">
                        {fmtDate(t.createdAt)}
                      </span>
                    ),
                  },
                ]}
              />
            )}
          </div>
        </Card>
      </div>

      {/* Approve & pay member withdrawal modal */}
      <Modal
        open={!!approveReq}
        title={`Approve withdrawal for ${approveReq?.memberName}`}
        onClose={() => setApproveReq(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setApproveReq(null)}>
              Cancel
            </Button>
            <Button
              disabled={!approveProof.trim() || approveExceedsBalance}
              onClick={handleApproveMemberWithdrawal}
            >
              Approve & send to bank
            </Button>
          </>
        }
      >
        {approveReq && (
          <>
            <Card tone="soft" className="flex flex-col gap-1">
              <KeyValue
                label="Amount"
                value={<b>{formatNaira(approveReq.amountKobo)}</b>}
              />
              <KeyValue label="Member bank" value={approveReq.accountMasked} />
              <KeyValue label="Account name" value={approveReq.accountName} />
              <KeyValue label="Reference" value={approveReq.reference} />
              <KeyValue
                label="Central Paystack balance"
                value={formatNaira(balanceKobo)}
              />
            </Card>
            {approveExceedsBalance && (
              <Banner tone="fail">
                Insufficient central Paystack wallet balance. Fund your Paystack
                wallet first before approving this withdrawal.
              </Banner>
            )}
            <TextField
              label="Transfer reference / proof"
              value={approveProof}
              onChange={(e) => setApproveProof(e.target.value)}
              placeholder="e.g. TRF20261201001"
            />
          </>
        )}
      </Modal>

      {/* Reject member withdrawal modal */}
      <Modal
        open={!!rejectReq}
        title={`Reject withdrawal for ${rejectReq?.memberName}`}
        onClose={() => setRejectReq(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setRejectReq(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={!rejectReason.trim()}
              onClick={handleRejectMemberWithdrawal}
            >
              Reject request
            </Button>
          </>
        }
      >
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          Reason for rejection
          <textarea
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="e.g. Bank account verification pending"
            className="w-full rounded-input border-[1.5px] border-line bg-white p-3.5 text-[15px] font-semibold outline-none focus:border-brand"
          />
        </label>
      </Modal>

      {/* Fund central Paystack wallet modal */}
      <Modal
        open={fundOpen}
        title="Fund central Paystack wallet"
        onClose={() => setFundOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setFundOpen(false)}>
              Cancel
            </Button>
            <Button disabled={fundNaira <= 0} onClick={handleFund}>
              {fundNaira > 0
                ? `Fund ${formatNaira(fundKobo)}`
                : "Fund wallet"}
            </Button>
          </>
        }
      >
        <p className="text-sm font-semibold text-mute">
          Add funds to your central Paystack wallet to cover member bank
          withdrawal approvals and disbursements.
        </p>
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
            placeholder="e.g. Funding for December 2026 member withdrawals"
            className="w-full rounded-input border-[1.5px] border-line bg-white p-3.5 text-[15px] font-semibold outline-none focus:border-brand"
          />
        </label>
      </Modal>

      {/* Admin withdraw to local bank modal */}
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
              onClick={handleWithdraw}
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
            value={<b>{formatNaira(balanceKobo)}</b>}
          />
          <KeyValue label="Sending to" value={maskAccount(bankAccount)} />
          <KeyValue label="Account name" value={bankAccount.accountName} />
          <KeyValue label="Transfer fee" value={formatNaira(0)} />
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
              ? `Amount exceeds available Paystack wallet balance (${formatNaira(balanceKobo)}).`
              : undefined
          }
        />
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          Note (optional)
          <textarea
            rows={2}
            value={withdrawNote}
            onChange={(e) => setWithdrawNote(e.target.value)}
            placeholder="e.g. Settlement transfer to cooperative bank account"
            className="w-full rounded-input border-[1.5px] border-line bg-white p-3.5 text-[15px] font-semibold outline-none focus:border-brand"
          />
        </label>
        <Banner tone="neutral" icon={<Landmark size={18} />}>
          Funds will be transferred from your central Paystack wallet to{" "}
          <b>{maskAccount(bankAccount)}</b>.
        </Banner>
      </Modal>

      {/* Change local bank account modal */}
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
          placeholder="e.g. Zenith Bank"
        />
        <TextField
          label="Account number"
          inputMode="numeric"
          value={acctNumDraft}
          onChange={(e) =>
            setAcctNumDraft(e.target.value.replace(/\D/g, "").slice(0, 10))
          }
          placeholder="10-digit account number"
          error={
            acctNumDraft && acctNumDraft.replace(/\D/g, "").length !== 10
              ? "Enter a 10-digit account number."
              : undefined
          }
        />
        <TextField
          label="Account name"
          value={acctNameDraft}
          onChange={(e) => setAcctNameDraft(e.target.value)}
          placeholder="e.g. ICONIC WEALTH HUB COOPERATIVE"
        />
      </Modal>

      {/* Transaction receipt preview modal */}
      <Modal
        open={!!viewingTx}
        title="Wallet transaction details"
        onClose={() => setViewingTx(null)}
        footer={
          <Button variant="outline" onClick={() => setViewingTx(null)}>
            Close
          </Button>
        }
      >
        {viewingTx && (
          <Card tone="soft" className="flex flex-col gap-1">
            <KeyValue label="Reference" value={viewingTx.reference} />
            <KeyValue
              label="Type"
              value={`${viewingTx.kind} (${viewingTx.direction})`}
            />
            <KeyValue
              label="Amount"
              value={<b>{formatNaira(viewingTx.amountKobo)}</b>}
            />
            <KeyValue label="Channel" value={viewingTx.channel} />
            <KeyValue label="Destination" value={viewingTx.destination} />
            <KeyValue label="Status" value={viewingTx.status} />
            <KeyValue label="Date" value={fmtDate(viewingTx.createdAt)} />
            <KeyValue label="Note" value={viewingTx.note} />
          </Card>
        )}
      </Modal>
    </>
  );
}
