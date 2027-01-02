import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useSearchParams } from "react-router-dom";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Info,
  Landmark,
  LoaderCircle,
  TriangleAlert,
  Wallet,
  X,
} from "lucide-react";
import type {
  WalletEntry,
  WalletEntryKind,
  WalletSnapshot,
} from "@/domain/entities";
import type {
  PageMeta,
  WalletFilter,
  WalletWithdrawalFee,
} from "@/domain/repositories";
import {
  formatNaira,
  formatNairaInput,
  parseNairaInput,
  sanitizeNairaInput,
} from "@/domain/rules";
import { useAuth } from "../../../contexts/AuthContext";
import { useServices } from "../../../contexts/ServicesContext";
import { useToast } from "../../../contexts/ToastContext";
import {
  Banner,
  Button,
  ButtonLink,
  Card,
  Chips,
  EmptyState,
  KeyValue,
  LoadingScreen,
  LoadingSpinner,
  Modal,
  Pill,
  SelectField,
  TextField,
  cn,
} from "../../../design-system";
import { downloadCsv } from "../../../utils/csv";
import { fetchAllPages } from "../../../utils/pages";
import { paths } from "../../../routes/paths";
import { fmtDateTime } from "../components/TransactionParts";

type Tab = "All" | "Money in" | "Money out" | "Pending" | "Failed";

const PER_PAGE = 15;

const INITIAL_META: PageMeta = {
  current_page: 1,
  per_page: PER_PAGE,
  last_page: 1,
  total: 0,
};

const TAB_TO_FILTER: Record<Tab, WalletFilter | undefined> = {
  All: undefined,
  "Money in": "money_in",
  "Money out": "money_out",
  Pending: "pending",
  Failed: "failed",
};

type StatementType = "All" | WalletEntryKind;

const STATEMENT_TYPES: { value: StatementType; label: string }[] = [
  { value: "All", label: "All transactions" },
  { value: "TopUp", label: "Top-ups" },
  { value: "Withdrawal", label: "Withdrawals" },
  { value: "Contribution", label: "Contributions" },
  { value: "Payout", label: "Year-end payouts" },
];

const ENTRY_STATUS_TONE = {
  Successful: "ok",
  Pending: "pending",
  Failed: "fail",
  Processing: "info",
} as const;

const describeEntry = (e: WalletEntry) =>
  e.kind === "TopUp"
    ? "Wallet top-up"
    : e.kind === "Withdrawal"
      ? "Wallet withdrawal"
      : e.kind === "Contribution"
        ? "Contribution to savings"
        : e.kind === "Payout"
          ? "Year-end payout"
          : "Wallet adjustment";

function tileFor(e: WalletEntry): { cls: string; icon: ReactNode } {
  if (e.status === "Failed")
    return { cls: "bg-fail-tint text-fail", icon: <X size={20} /> };
  if (e.status === "Pending" || e.status === "Processing")
    return { cls: "bg-pending-tint text-pending", icon: <Clock size={20} /> };
  if (e.direction === "Credit")
    return { cls: "bg-ok-tint text-ok", icon: <ArrowDownLeft size={20} /> };
  return { cls: "bg-soft text-ink", icon: <ArrowUpRight size={20} /> };
}

function WalletRow({ e }: { e: WalletEntry }) {
  const tile = tileFor(e);
  return (
    <div className="flex items-center gap-3 border-b border-line py-3 last:border-b-0">
      <span
        className={`flex size-10.5 shrink-0 items-center justify-center rounded-input ${tile.cls}`}
      >
        {tile.icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <b className="text-[15px] wrap-break-word text-ink">
          {describeEntry(e)}
        </b>
        <span className="text-[13px] font-semibold wrap-break-word text-mute">
          {fmtDateTime(e.createdAt)} · {e.reference}
          {e.note ? ` · ${e.note}` : ""}
          {e.failureReason ? ` · ${e.failureReason}` : ""}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <b className="text-[15px] tabular-nums text-ink">
          {e.direction === "Credit" ? "+" : "−"}
          {formatNaira(e.amountKobo)}
        </b>
        <Pill tone={ENTRY_STATUS_TONE[e.status]}>{e.status}</Pill>
      </span>
    </div>
  );
}

function AmountField({
  text,
  setText,
  error,
  hint,
}: {
  text: string;
  setText: (v: string) => void;
  error?: string;
  hint?: ReactNode;
}) {
  return (
    <div>
      <label htmlFor="wallet-amount" className="mb-2 block text-sm font-bold">
        Amount
      </label>
      <div
        className={cn(
          "flex min-h-16 items-center gap-2 rounded-2xl border-2 bg-white px-4 py-2 text-2xl font-extrabold",
          error ? "border-fail" : "border-brand",
        )}
      >
        <span className="shrink-0 text-mute">₦</span>
        <input
          id="wallet-amount"
          inputMode="decimal"
          className="w-full min-w-0 bg-transparent tabular-nums outline-none"
          value={formatNairaInput(text)}
          onChange={(e) => setText(sanitizeNairaInput(e.target.value))}
        />
      </div>
      {error ? (
        <p className="mt-1.5 flex items-center gap-1.5 text-[13px] font-bold text-fail">
          <TriangleAlert size={16} />
          {error}
        </p>
      ) : (
        <p className="mt-1.5 text-[13px] font-semibold leading-snug text-mute">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Wallet: spendable balance plus a financial overview — top-ups, withdrawals and a filterable ledger. */
export function WalletPage() {
  const { session, updateMember } = useAuth();
  const { repos } = useServices();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const member = session?.kind === "member" ? session.member : null;
  const [snap, setSnap] = useState<WalletSnapshot | null>(null);
  const [snapError, setSnapError] = useState<string | null>(null);
  const [entries, setEntries] = useState<WalletEntry[]>([]);
  const [meta, setMeta] = useState<PageMeta>(INITIAL_META);
  const [page, setPage] = useState(1);
  const [txLoading, setTxLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("All");
  const [amountText, setAmountText] = useState("");
  const [busy, setBusy] = useState(false);
  const [verifyingRef, setVerifyingRef] = useState<string | null>(null);
  const [fundOpen, setFundOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [feeQuote, setFeeQuote] = useState<WalletWithdrawalFee | null>(null);
  const [feeLoading, setFeeLoading] = useState(false);
  const [feeError, setFeeError] = useState<string | null>(null);
  const [withdrawSubmitError, setWithdrawSubmitError] = useState<string | null>(
    null,
  );
  const feeReqIdRef = useRef(0);
  const [statementOpen, setStatementOpen] = useState(false);
  /** Every wallet entry, loaded when the statement opens; the page itself shows one page. */
  const [allEntries, setAllEntries] = useState<WalletEntry[] | null>(null);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [statementType, setStatementType] = useState<StatementType>("All");

  const reloadWallet = useCallback(async () => {
    if (!member) return;
    try {
      setSnap(await repos.wallet.getSnapshot(member.id));
      setSnapError(null);
    } catch (e) {
      // Never show a ₦0 balance just because it couldn't be loaded.
      setSnapError((e as Error).message || "Please try again.");
    }
  }, [repos, member]);

  const reloadTransactions = useCallback(async () => {
    if (!member) return;
    setTxLoading(true);
    try {
      if (repos.wallet.listTransactions) {
        const res = await repos.wallet.listTransactions({
          filter: TAB_TO_FILTER[tab],
          per_page: PER_PAGE,
          page,
        });
        setEntries(res.data);
        setMeta(res.meta);
      } else {
        const fallback = await repos.wallet.getSnapshot(member.id);
        setEntries(fallback.entries);
        setMeta({
          current_page: 1,
          per_page: PER_PAGE,
          last_page: 1,
          total: fallback.entries.length,
        });
      }
    } catch (e) {
      toast((e as Error).message || "Could not load wallet transactions.");
    } finally {
      setTxLoading(false);
    }
  }, [repos, member, tab, page, toast]);

  const reloadAll = useCallback(async () => {
    await Promise.all([reloadWallet(), reloadTransactions()]);
  }, [reloadWallet, reloadTransactions]);

  useEffect(() => {
    void reloadWallet();
  }, [reloadWallet]);

  const memberId = member?.id;
  useEffect(() => {
    if (!member || !memberId || !repos.payout.getPayoutAccount) return;
    let cancelled = false;
    repos.payout
      .getPayoutAccount(memberId)
      .then((acct) => {
        if (cancelled || !acct) return;
        const curr = member.payoutAccount;
        const changed =
          !curr ||
          curr.bankCode !== acct.bankCode ||
          curr.bankName !== acct.bankName ||
          curr.accountNumber !== acct.accountNumber ||
          curr.accountName !== acct.accountName;
        if (changed) {
          updateMember({ ...member, payoutAccount: acct });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId, repos.payout]);

  useEffect(() => {
    void reloadTransactions();
  }, [reloadTransactions]);

  // Verify redirect callback if Paystack returned ?reference=... to /member/wallet
  useEffect(() => {
    const ref = searchParams.get("reference") || searchParams.get("trxref");
    if (!ref || !member || !repos.wallet.verifyFund) return;
    const storedAmt = Number(sessionStorage.getItem(`iwh.wal.amt.${ref}`) || 0);
    setVerifyingRef(ref);
    repos.wallet
      .verifyFund(ref, storedAmt)
      .then((res) => {
        sessionStorage.removeItem(`iwh.wal.amt.${ref}`);
        if (res.transaction.status === "Successful") {
          toast(`${formatNaira(res.transaction.amountKobo)} added to your wallet.`);
        } else if (res.transaction.status === "Failed") {
          toast("Wallet funding did not go through.");
        } else {
          toast("Payment is being confirmed. Your balance will update shortly.");
        }
        void reloadAll();
      })
      .catch((e) => {
        toast((e as Error).message || "Could not verify wallet funding.");
      })
      .finally(() => {
        setVerifyingRef(null);
        setSearchParams({}, { replace: true });
      });
  }, [searchParams, setSearchParams, member, repos, toast, reloadAll]);

  // Live withdrawal fee calculation (GET /wallet/withdrawals/fee?amount=...)
  const parsedAmountKobo = amountText ? parseNairaInput(amountText) : 0;
  useEffect(() => {
    if (!withdrawOpen || parsedAmountKobo <= 0 || !repos.wallet.getWithdrawalFee) {
      feeReqIdRef.current++;
      setFeeQuote(null);
      setFeeLoading(false);
      setFeeError(null);
      return;
    }
    const reqId = ++feeReqIdRef.current;
    setFeeLoading(true);
    setFeeError(null);
    const timer = window.setTimeout(() => {
      repos.wallet
        .getWithdrawalFee!(parsedAmountKobo)
        .then((res) => {
          if (reqId !== feeReqIdRef.current) return;
          setFeeQuote(res);
        })
        .catch((e: Error) => {
          if (reqId !== feeReqIdRef.current) return;
          setFeeQuote(null);
          setFeeError(e.message || "Could not calculate withdrawal fee.");
        })
        .finally(() => {
          if (reqId === feeReqIdRef.current) setFeeLoading(false);
        });
    }, 300);
    return () => {
      window.clearTimeout(timer);
    };
  }, [withdrawOpen, parsedAmountKobo, repos.wallet]);

  useEffect(() => {
    const listTransactions = repos.wallet.listTransactions?.bind(repos.wallet);
    if (!statementOpen || !listTransactions) return;
    let active = true;
    setAllEntries(null);
    fetchAllPages(async (next) => {
      const res = await listTransactions({ per_page: 50, page: next });
      return { data: res.data, lastPage: res.meta.last_page };
    })
      .then((rows) => {
        if (active) setAllEntries(rows);
      })
      .catch((e: Error) => {
        if (!active) return;
        setStatementOpen(false);
        toast(e.message || "Could not load your statement.");
      });
    return () => {
      active = false;
    };
  }, [statementOpen, repos, toast]);

  const statementEntries = useMemo(() => {
    return (allEntries ?? []).filter((e) => {
      if (statementType !== "All" && e.kind !== statementType) return false;
      const day = e.createdAt.slice(0, 10);
      return (!dateFrom || day >= dateFrom) && (!dateTo || day <= dateTo);
    });
  }, [allEntries, statementType, dateFrom, dateTo]);

  if (member && !snap && snapError && !verifyingRef) {
    return (
      <Card className="mx-auto flex max-w-xl flex-col items-start gap-3">
        <b>We couldn’t load your wallet</b>
        <p className="text-sm font-semibold text-mute">{snapError}</p>
        <Button onClick={() => void reloadAll()}>Try again</Button>
      </Card>
    );
  }

  if (!member || !snap || verifyingRef) {
    return (
      <LoadingScreen
        label={verifyingRef ? "Confirming your wallet payment…" : undefined}
      />
    );
  }

  const dateError =
    dateFrom && dateTo && dateFrom > dateTo
      ? "The start date must be on or before the end date."
      : undefined;

  const amount = parsedAmountKobo;
  const openWithdraw = () => {
    setAmountText("");
    setFeeQuote(null);
    setFeeError(null);
    setWithdrawSubmitError(null);
    setWithdrawOpen(true);
  };
  const effectiveAvailableKobo =
    feeQuote?.availableBalanceKobo ?? snap.availableKobo;
  const withdrawalFeeKobo = feeQuote?.feeKobo ?? 0;
  const totalDeductedKobo = feeQuote?.totalKobo ?? amount + withdrawalFeeKobo;
  const fundError =
    amountText !== "" && amount <= 0
      ? "Enter an amount greater than ₦0."
      : undefined;
  const withdrawError =
    amountText !== "" && amount <= 0
      ? "Enter an amount greater than ₦0."
      : feeQuote && !feeQuote.sufficient
        ? `Insufficient balance for withdrawal + fee (${formatNaira(feeQuote.totalKobo)} total; available ${formatNaira(feeQuote.availableBalanceKobo)}).`
        : amountText !== "" && amount > snap.availableKobo
          ? `Cannot be more than your available balance of ${formatNaira(snap.availableKobo)}.`
          : feeError ?? undefined;

  const fund = async () => {
    if (amount <= 0 || fundError || busy) return;
    setBusy(true);
    try {
      if (repos.wallet.initiateFund && repos.wallet.verifyFund) {
        const { intent } = await repos.wallet.initiateFund(amount);
        sessionStorage.setItem(`iwh.wal.amt.${intent.reference}`, String(amount));

        if (!intent.accessCode && intent.authorizationUrl) {
          window.location.href = intent.authorizationUrl;
          return;
        }

        setFundOpen(false);
        const outcome = await repos.gateway.checkout(intent);
        if (outcome === "closed") {
          setBusy(false);
          toast("Payment cancelled.");
          return;
        }

        setVerifyingRef(intent.reference);
        const verified = await repos.wallet.verifyFund(intent.reference, amount);
        sessionStorage.removeItem(`iwh.wal.amt.${intent.reference}`);
        setVerifyingRef(null);
        setAmountText("");

        if (verified.transaction.status === "Successful") {
          toast(`${formatNaira(amount)} added to your wallet.`);
        } else if (verified.transaction.status === "Failed") {
          toast("Wallet funding did not go through.");
        } else {
          toast("Payment is being confirmed. Your balance will update shortly.");
        }
        await reloadAll();
      } else {
        await repos.wallet.requestTopUp(member.id, amount);
        toast(
          `${formatNaira(amount)} top-up started. It will show in your balance once confirmed.`,
        );
        setFundOpen(false);
        setAmountText("");
        await reloadAll();
      }
    } catch (e) {
      setVerifyingRef(null);
      toast((e as Error).message || "Could not complete wallet funding.");
    } finally {
      setBusy(false);
    }
  };

  const canWithdrawAccount = Boolean(
    member.payoutAccount || member.isProfileComplete,
  );

  const withdraw = async () => {
    if (amount <= 0 || withdrawError || busy) return;
    setBusy(true);
    setWithdrawSubmitError(null);
    try {
      await repos.wallet.requestWithdrawal(member.id, amount);
      toast(
        `Withdrawal of ${formatNaira(amount)} submitted. It will be processed once approved by an admin.`,
      );
      setWithdrawOpen(false);
      setAmountText("");
      await reloadAll();
    } catch (e) {
      const msg =
        (e as Error).message || "Could not submit withdrawal request.";
      setWithdrawSubmitError(msg);
      toast(msg);
    } finally {
      setBusy(false);
    }
  };

  const statement = () => {
    if (dateError || !statementEntries.length) return;
    downloadCsv(
      `IWH-wallet-statement-${member.id}.csv`,
      [
        "Date",
        "Description",
        "Reference",
        "Direction",
        "Amount (Naira)",
        "Status",
      ],
      statementEntries.map((e) => [
        e.createdAt.slice(0, 10),
        describeEntry(e),
        e.reference,
        e.direction === "Credit" ? "Money in" : "Money out",
        Math.round(e.amountKobo / 100),
        e.status,
      ]),
    );
    setStatementOpen(false);
    toast("Statement downloaded.");
  };

  const openStatement = () => {
    setDateFrom("");
    setDateTo("");
    setStatementType("All");
    setStatementOpen(true);
  };

  return (
    <div className="mx-auto flex max-w-245 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[28px] font-extrabold tracking-tight">Wallet</h1>
        <Button
          variant="outline"
          size="md"
          icon={<Download size={18} />}
          onClick={openStatement}
        >
          Statement
        </Button>
      </div>

      <Card
        tone="night"
        className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex flex-col gap-1">
          <span className="text-xs font-bold text-white/70">
            Available balance
          </span>
          <b className="text-3xl wrap-break-word tabular-nums">
            {formatNaira(snap.availableKobo)}
          </b>
          <span className="text-[13px] font-semibold text-white/70">
            Confirmed money you can spend or withdraw.
          </span>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button
            size="md"
            icon={<ArrowUpRight size={18} />}
            disabled={snap.availableKobo <= 0}
            onClick={openWithdraw}
          >
            Withdraw
          </Button>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <Card className="flex flex-col gap-1 bg-soft">
          <span className="text-xs font-bold text-mute">Pending deposits</span>
          <b className="text-xl wrap-break-word tabular-nums">
            {formatNaira(snap.pendingDepositKobo)}
          </b>
          <span className="text-[13px] font-semibold text-mute">
            Top-ups awaiting confirmation.
          </span>
        </Card>
        <Card className="flex flex-col gap-1 bg-soft">
          <span className="text-xs font-bold text-mute">
            Pending withdrawals
          </span>
          <b className="text-xl wrap-break-word tabular-nums">
            {formatNaira(snap.pendingWithdrawalKobo)}
          </b>
          <span className="text-[13px] font-semibold text-mute">
            On the way to your bank account.
          </span>
        </Card>
      </div>

      <div className="overflow-x-auto">
        <Chips<Tab>
          value={tab}
          onChange={(next) => {
            setTab(next);
            setPage(1);
          }}
          options={(
            ["All", "Money in", "Money out", "Pending", "Failed"] as Tab[]
          ).map((t) => ({ value: t, label: t }))}
        />
      </div>
      <Card>
        {txLoading ? (
          <div className="flex min-h-48 items-center justify-center py-8">
            <LoadingSpinner size="sm" label="Loading transactions…" />
          </div>
        ) : entries.length ? (
          entries.map((e) => <WalletRow key={e.id} e={e} />)
        ) : (
          <EmptyState
            icon={<Wallet size={28} />}
            title={tab === "All" ? "No wallet activity yet" : "Nothing here"}
          >
            {tab === "All"
              ? "Your payouts and withdrawals will appear here."
              : "Try another filter."}
          </EmptyState>
        )}
      </Card>

      {meta.last_page > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="font-semibold text-mute">
            Page {meta.current_page} of {meta.last_page} ({meta.total} total)
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={txLoading || meta.current_page <= 1}
              icon={<ChevronLeft size={16} />}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={txLoading || meta.current_page >= meta.last_page}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
              <ChevronRight size={16} />
            </Button>
          </div>
        </div>
      )}

      <Modal
        open={statementOpen}
        title="Export statement"
        onClose={() => setStatementOpen(false)}
        footer={
          <>
            <Button
              variant="outline"
              size="md"
              onClick={() => setStatementOpen(false)}
            >
              Cancel
            </Button>
            <Button
              size="md"
              icon={<Download size={18} />}
              disabled={!!dateError || !statementEntries.length}
              onClick={statement}
            >
              Download CSV
            </Button>
          </>
        }
      >
        <p className="text-sm font-semibold text-mute">
          Choose a date range and transaction type for your wallet statement.
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField
            label="Start date"
            type="date"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={(e) => setDateFrom(e.target.value)}
          />
          <TextField
            label="End date"
            type="date"
            value={dateTo}
            min={dateFrom || undefined}
            error={dateError}
            onChange={(e) => setDateTo(e.target.value)}
          />
        </div>
        <SelectField
          label="Transaction type"
          options={STATEMENT_TYPES}
          value={statementType}
          onChange={(e) => setStatementType(e.target.value as StatementType)}
        />
        <p className="text-[13px] font-semibold text-mute">
          {allEntries === null
            ? "Loading your transactions…"
            : statementEntries.length
            ? `${statementEntries.length} transaction${statementEntries.length === 1 ? "" : "s"} will be exported.`
            : "No transactions match these filters."}
        </p>
      </Modal>

      <Modal
        open={fundOpen}
        title="Fund wallet"
        onClose={() => setFundOpen(false)}
        footer={
          <>
            <Button
              variant="outline"
              size="md"
              onClick={() => setFundOpen(false)}
            >
              Cancel
            </Button>
            <Button
              size="md"
              disabled={!!fundError || !amount || busy}
              onClick={fund}
            >
              {amount > 0 ? `Fund ${formatNaira(amount)}` : "Fund wallet"}
            </Button>
          </>
        }
      >
        <AmountField
          text={amountText}
          setText={setAmountText}
          error={fundError}
          hint={`Available balance ${formatNaira(snap.availableKobo)}.`}
        />
        {amount > 0 && !fundError && (
          <Card tone="soft" className="flex flex-col">
            <KeyValue
              label="Available balance"
              value={formatNaira(snap.availableKobo)}
            />
            <KeyValue
              label="After this top-up"
              value={formatNaira(snap.availableKobo + amount)}
            />
          </Card>
        )}
        <Banner tone="info" icon={<Info size={20} />}>
          You’ll complete the payment securely on Paystack. Your wallet balance
          updates once the payment is verified.
        </Banner>
      </Modal>

      <Modal
        open={withdrawOpen}
        title="Withdraw"
        onClose={() => setWithdrawOpen(false)}
        footer={
          canWithdrawAccount ? (
            <>
              <Button
                variant="outline"
                size="md"
                onClick={() => setWithdrawOpen(false)}
              >
                Cancel
              </Button>
              <Button
                size="md"
                disabled={
                  !!withdrawError ||
                  !amount ||
                  busy ||
                  feeLoading ||
                  (feeQuote !== null && !feeQuote.sufficient)
                }
                onClick={withdraw}
              >
                {busy
                  ? "Submitting…"
                  : feeLoading
                    ? "Calculating fee…"
                    : amount > 0
                      ? `Withdraw ${formatNaira(amount)}`
                      : "Withdraw"}
              </Button>
            </>
          ) : (
            <ButtonLink to={paths.member.profile} size="md">
              Set up payout account
            </ButtonLink>
          )
        }
      >
        {!canWithdrawAccount ? (
          <Banner tone="warn" icon={<Landmark size={20} />}>
            You need a verified bank account before you can withdraw. Set up
            your payout account in Profile — it takes a minute.
          </Banner>
        ) : (
          <>
            {withdrawSubmitError && (
              <Banner tone="fail" icon={<TriangleAlert size={20} />}>
                {withdrawSubmitError}
              </Banner>
            )}
            <AmountField
              text={amountText}
              setText={(v) => {
                setAmountText(v);
                if (withdrawSubmitError) setWithdrawSubmitError(null);
              }}
              error={withdrawError}
              hint={`Available balance ${formatNaira(snap.availableKobo)}.`}
            />
            <Card tone="soft" className="flex flex-col">
              <KeyValue
                label="Sending to"
                value={
                  member.payoutAccount
                    ? `${member.payoutAccount.bankName} •••• ${member.payoutAccount.accountNumber.slice(-4)}`
                    : "Your verified payout account"
                }
              />
              {member.payoutAccount?.accountName && (
                <KeyValue
                  label="Account name"
                  value={member.payoutAccount.accountName}
                />
              )}
              <KeyValue
                label="Paystack withdrawal charges"
                value={
                  feeLoading ? (
                    <LoaderCircle
                      size={16}
                      className="inline animate-spin text-mute"
                      aria-label="Calculating fee"
                    />
                  ) : feeQuote ? (
                    formatNaira(feeQuote.feeKobo)
                  ) : (
                    "—"
                  )
                }
              />
              {amount > 0 && feeQuote && !feeLoading && (
                <KeyValue
                  label="Total deducted"
                  value={<b>{formatNaira(totalDeductedKobo)}</b>}
                />
              )}
              {amount > 0 && !withdrawError && !feeLoading && (
                <KeyValue
                  label="Balance after withdrawal"
                  value={formatNaira(
                    Math.max(0, effectiveAvailableKobo - totalDeductedKobo),
                  )}
                />
              )}
            </Card>
            <Banner tone="info" icon={<Info size={20} />}>
              Withdrawals are sent to your bank account once approved by an
              admin. You will see it here as pending until it is completed.
            </Banner>
          </>
        )}
      </Modal>
    </div>
  );
}
