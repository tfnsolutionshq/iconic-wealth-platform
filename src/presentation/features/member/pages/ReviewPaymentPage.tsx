import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import {
  Check,
  ChevronLeft,
  Copy,
  CreditCard,
  Info,
  Landmark,
  Lock,
  RefreshCw,
  Timer,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import type {
  ContributionPaymentMethod,
  WalletSnapshot,
} from "@/domain/entities";
import type { BankTransferRecord } from "@/domain/repositories";
import { demoBankTransferService } from "@/data/demo/bankTransfers";
import { getPaymentChannels } from "@/data/demo/paymentChannels";
import { useAuth } from "../../../contexts/AuthContext";
import { useContributionDraft } from "../../../contexts/ContributionDraftContext";
import { useServices } from "../../../contexts/ServicesContext";
import { useToast } from "../../../contexts/ToastContext";
import { useSavingsDashboard } from "../../../hooks/useSavingsDashboard";
import {
  Banner,
  Button,
  ButtonLink,
  Card,
  KeyValue,
  LoadingScreen,
  OpenDecisionTag,
  Pill,
  cn,
} from "../../../design-system";
import {
  BANK_TRANSFER_WINDOW_MS,
  DEFAULT_SETTINGS,
  MONTHS,
  bankTransferFor,
  chargeBreakdown,
  formatNaira,
} from "@/domain/rules";
import { paths } from "../../../routes/paths";

const BANK_WINDOW_MINUTES = Math.round(BANK_TRANSFER_WINDOW_MS / 60_000);

/**
 * MEM-09/10 (v5): choose how to pay — bank transfer, wallet or online (Paystack).
 * Only the online method includes the platform charge; the bank method shows the platform account
 * and a timed window before the member confirms they have paid.
 */
export function ReviewPaymentPage() {
  const { session } = useAuth();
  const { repos } = useServices();
  const toast = useToast();
  const navigate = useNavigate();
  const draft = useContributionDraft();
  const member = session?.kind === "member" ? session.member : null;
  const { data, error: loadError, reload } = useSavingsDashboard(member);
  const [busy, setBusy] = useState(false);
  const [enabledChannels, setEnabledChannels] = useState(() =>
    getPaymentChannels(),
  );
  const [method, setMethod] = useState<ContributionPaymentMethod>(() => {
    const ch = getPaymentChannels();
    if (ch.Online) return "Online";
    if (ch["Bank Account"]) return "Bank Account";
    if (ch.Wallet) return "Wallet";
    return "Online";
  });
  const [wallet, setWallet] = useState<WalletSnapshot | null>(null);
  const [bankDeadline, setBankDeadline] = useState(
    () => Date.now() + BANK_TRANSFER_WINDOW_MS,
  );
  const [remaining, setRemaining] = useState(BANK_TRANSFER_WINDOW_MS);
  const [copied, setCopied] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [bankTransfer, setBankTransfer] = useState<BankTransferRecord | null>(
    null,
  );
  const [bankLoading, setBankLoading] = useState(false);
  const [bankError, setBankError] = useState<string | null>(null);
  const [cancellingBank, setCancellingBank] = useState(false);
  const [submittedTransfer, setSubmittedTransfer] =
    useState<BankTransferRecord | null>(null);

  useEffect(() => {
    if (!member) return;
    let active = true;
    repos.wallet
      .getSnapshot(member.id)
      .then((s) => {
        if (active) setWallet(s);
      })
      .catch(() => {
        if (active) setWallet(null);
      });
    return () => {
      active = false;
    };
  }, [repos, member]);

  useEffect(() => {
    const sync = () => {
      const next = getPaymentChannels();
      setEnabledChannels(next);
      setMethod((curr) => {
        if (next[curr]) return curr;
        if (next.Online) return "Online";
        if (next["Bank Account"]) return "Bank Account";
        if (next.Wallet) return "Wallet";
        return "Online";
      });
    };
    window.addEventListener("iwh:payment-channels-changed", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("iwh:payment-channels-changed", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  useEffect(() => {
    if (method !== "Bank Account") return;
    const tick = () => setRemaining(Math.max(0, bankDeadline - Date.now()));
    tick();
    const id = window.setInterval(tick, 1_000);
    return () => window.clearInterval(id);
  }, [method, bankDeadline]);

  const loadBankInstruction = async (amountKobo: number, targetLabel: string) => {
    setBankLoading(true);
    setBankError(null);
    try {
      let record: BankTransferRecord;
      if (repos.contribution.initiateBankTransfer) {
        record = await repos.contribution.initiateBankTransfer(amountKobo);
        if (!record.targetLabel || record.targetLabel === "Current savings") {
          record = { ...record, targetLabel };
        }
      } else {
        const inst = await demoBankTransferService.createInstruction({
          amountKobo,
          targetLabel,
        });
        record = {
          id: `demo-${Date.now()}`,
          narrationCode: inst.narrationCode,
          memberId: member?.id ?? "",
          memberName: member ? `${member.firstName} ${member.lastName}`.trim() : "",
          amountKobo: inst.amountKobo,
          targetLabel: inst.targetLabel,
          bankName: inst.bankName,
          accountNumber: inst.accountNumber,
          accountName: inst.accountName,
          status: "pending",
          submittedAt: new Date().toISOString(),
          expiresAt: inst.expiresAt,
        };
      }
      setBankTransfer(record);
      const expMs = record.expiresAt
        ? new Date(record.expiresAt).getTime()
        : Date.now() + BANK_TRANSFER_WINDOW_MS;
      const validExp = Number.isFinite(expMs) && expMs > Date.now()
        ? expMs
        : Date.now() + BANK_TRANSFER_WINDOW_MS;
      setBankDeadline(validExp);
      setRemaining(Math.max(0, validExp - Date.now()));
    } catch (e) {
      const msg =
        (e as Error).message || "Could not generate bank transfer details.";
      setBankError(msg);
      toast(msg);
    } finally {
      setBankLoading(false);
    }
  };

  if (submittedTransfer) {
    return (
      <div className="mx-auto flex max-w-140 flex-col gap-4">
        <Card className="flex flex-col items-center gap-3 p-6 text-center">
          <span className="flex size-14 items-center justify-center rounded-full bg-pending-tint text-pending">
            <Timer size={28} />
          </span>
          <h1 className="text-xl font-extrabold text-ink">
            Transfer submitted for confirmation
          </h1>
          <p className="text-sm font-semibold text-mute">
            We’ve recorded your bank transfer of{" "}
            <b className="text-ink">{formatNaira(submittedTransfer.amountKobo)}</b>{" "}
            for <b className="text-ink">{submittedTransfer.targetLabel}</b>. Once
            an admin confirms receipt in our bank account, your savings will
            update automatically.
          </p>
          <div className="mt-1 flex w-full flex-col gap-1.5 rounded-2xl border border-brand/25 bg-brand-tint/40 p-4 text-left">
            <span className="text-xs font-bold uppercase tracking-wider text-mute">
              Your narration reference code
            </span>
            <span className="font-narration-code text-xl font-extrabold text-brand-dark select-all">
              {submittedTransfer.narrationCode}
            </span>
            <span className="text-xs font-semibold text-mute">
              Keep this code handy in case support needs to trace your transfer.
            </span>
          </div>
          <div className="mt-2 flex w-full flex-col gap-2 sm:flex-row">
            <ButtonLink to={paths.member.home} full>
              Back to Home
            </ButtonLink>
            <ButtonLink to={paths.member.activity} variant="outline" full>
              View Activity
            </ButtonLink>
          </div>
        </Card>
      </div>
    );
  }

  if (!draft.amount) return <Navigate to={paths.member.contribute} replace />;
  if (loadError && !data) {
    return (
      <Card className="mx-auto flex max-w-xl flex-col items-start gap-3">
        <b>We couldn’t load your payment details</b>
        <p className="text-sm font-semibold text-mute">{loadError}</p>
        <Button onClick={() => void reload()}>Try again</Button>
      </Card>
    );
  }
  if (!member || !data) return <LoadingScreen />;

  const { dashboard, now, viewState } = data;
  const { activeMonth, summary, settings } = dashboard;
  const minimum = settings.minimumPerPayment;
  if (draft.amount < minimum) {
    return <Navigate to={paths.member.contribute} replace />;
  }

  const isCatchUpMode = viewState.isCatchUpMode;
  const effectiveOpenMonth = viewState.openPeriod ?? activeMonth;
  const activeMonthName =
    (isCatchUpMode ? viewState.activeCatchUpMonthName : null) ??
    effectiveOpenMonth?.monthName ??
    dashboard.nextPeriod?.monthName ??
    MONTHS[Math.min(now.getMonth(), 10)];
  const activeYear =
    effectiveOpenMonth?.year ??
    dashboard.nextPeriod?.year ??
    summary.year ??
    now.getFullYear();

  const goesTo = `${activeMonthName} ${activeYear}${isCatchUpMode ? " (catch-up)" : ""}`;
  const b = chargeBreakdown(
    draft.amount,
    settings.platformChargePerPayment ?? DEFAULT_SETTINGS.platformCharge,
    method,
  );
  const fallbackBank = bankTransferFor(DEFAULT_SETTINGS);
  const bank = {
    bankName: bankTransfer?.bankName || fallbackBank.bankName,
    accountNumber: bankTransfer?.accountNumber || fallbackBank.accountNumber,
    accountName: bankTransfer?.accountName || fallbackBank.accountName,
    narrationCode: bankTransfer?.narrationCode || "",
  };
  const walletBalance = wallet?.availableKobo ?? 0;
  const walletShortfall = Math.max(0, b.total - walletBalance);
  const walletUnavailable =
    method === "Wallet" && (!wallet || walletShortfall > 0);
  const bankExpired =
    method === "Bank Account" && Boolean(bankTransfer) && remaining <= 0;
  const canPay =
    !busy &&
    !cancellingBank &&
    !walletUnavailable &&
    (method !== "Bank Account" || Boolean(bankTransfer && !bankLoading));
  const minutes = Math.floor(remaining / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1_000);
  const countdown = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  const windowPct = Math.max(
    0,
    Math.min(100, (remaining / BANK_TRANSFER_WINDOW_MS) * 100),
  );

  const selectBankMethod = () => {
    setMethod("Bank Account");
    if (!bankTransfer) {
      void loadBankInstruction(b.amount, goesTo);
    }
  };

  const copyAccount = async () => {
    try {
      await navigator.clipboard.writeText(bank.accountNumber);
      setCopied(true);
      toast("Account number copied.");
      window.setTimeout(() => setCopied(false), 1_800);
    } catch {
      toast("Copy the account number manually.");
    }
  };

  const copyNarrationCode = async () => {
    if (!bankTransfer?.narrationCode) return;
    try {
      await navigator.clipboard.writeText(bankTransfer.narrationCode);
      setCopiedCode(true);
      toast("Narration reference code copied.");
      window.setTimeout(() => setCopiedCode(false), 1_800);
    } catch {
      toast("Copy the narration code manually.");
    }
  };

  const cancelBankTransfer = async () => {
    if (!bankTransfer || cancellingBank || busy) return;
    setCancellingBank(true);
    try {
      if (repos.contribution.cancelBankTransfer) {
        await repos.contribution.cancelBankTransfer(bankTransfer.id);
      }
      setBankTransfer(null);
      setBankError(null);
      setMethod("Online");
      toast("Bank transfer cancelled.");
    } catch (e) {
      toast((e as Error).message || "Could not cancel this bank transfer.");
    } finally {
      setCancellingBank(false);
    }
  };

  const pay = async () => {
    if (method === "Bank Account") {
      if (bankExpired || !bankTransfer) {
        void loadBankInstruction(b.amount, goesTo);
        return;
      }
      if (busy) return;
      setBusy(true);
      try {
        let confirmed: BankTransferRecord;
        if (repos.contribution.markBankTransferPaid) {
          confirmed = await repos.contribution.markBankTransferPaid(
            bankTransfer.id,
          );
          confirmed = {
            ...bankTransfer,
            ...confirmed,
            narrationCode: confirmed.narrationCode || bankTransfer.narrationCode,
            amountKobo: confirmed.amountKobo || bankTransfer.amountKobo,
            targetLabel:
              confirmed.targetLabel && confirmed.targetLabel !== "Current savings"
                ? confirmed.targetLabel
                : bankTransfer.targetLabel || goesTo,
          };
        } else {
          const demoRec = await demoBankTransferService.submitMemberTransfer({
            memberId: member.id,
            memberName:
              `${member.firstName} ${member.lastName}`.trim() || member.email,
            instruction: {
              bankName: bank.bankName,
              accountNumber: bank.accountNumber,
              accountName: bank.accountName,
              narrationCode: bank.narrationCode,
              amountKobo: bankTransfer.amountKobo,
              targetLabel: bankTransfer.targetLabel || goesTo,
              expiresAt: bankTransfer.expiresAt ?? new Date().toISOString(),
            },
          });
          confirmed = {
            ...bankTransfer,
            id: demoRec.id,
            status: "awaiting_approval",
          };
        }
        draft.setAmount(0);
        setSubmittedTransfer(confirmed);
        toast("Transfer submitted. An admin will confirm it shortly.");
      } catch (e) {
        toast((e as Error).message || "Could not submit your transfer.");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!canPay) return;
    setBusy(true);
    try {
      const intent = await repos.contribution.initiate(
        member.id,
        activeYear,
        draft.amount ?? b.amount,
        method,
      );

      if (!intent.accessCode && intent.authorizationUrl) {
        window.location.href = intent.authorizationUrl;
        return;
      }

      const outcome = await repos.gateway.checkout(intent);
      if (outcome === "closed") {
        setBusy(false);
        return;
      }

      draft.setResult(null);
      navigate(
        `${paths.member.result}?reference=${encodeURIComponent(intent.reference)}`,
      );
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };
  const methodTile = (selected: boolean) =>
    cn(
      "flex flex-col gap-2 rounded-card border p-3.5 text-left transition focus-visible:ring-[3px] focus-visible:ring-brand/25 focus-visible:outline-none",
      selected
        ? "border-brand bg-brand-tint"
        : "border-line bg-white hover:border-brand/60",
    );
  const methodIcon = (selected: boolean) =>
    cn(
      "flex size-9 shrink-0 items-center justify-center rounded-input",
      selected ? "bg-brand text-white" : "bg-soft text-brand-dark",
    );

  return (
    <div className="mx-auto flex max-w-140 flex-col gap-4">
      <div className="flex h-13 items-center gap-3">
        <Link
          to={paths.member.contribute}
          aria-label="Back"
          className="flex size-11 items-center justify-center rounded-full border-[1.5px] border-line bg-white"
        >
          <ChevronLeft size={20} />
        </Link>
        <h1 className="text-[19px] font-extrabold">Review payment</h1>
      </div>
      <div className="flex flex-col items-center gap-1 py-3">
        <span className="text-[13px] font-semibold text-mute">
          Total to pay
        </span>
        <span className="text-3xl font-extrabold break-words tabular-nums sm:text-[44px]">
          {formatNaira(b.total)}
        </span>
        <span className="text-[13px] font-semibold text-mute">
          {b.platformCharge > 0
            ? `Includes the ${formatNaira(b.platformCharge)} platform charge`
            : "No platform charge with this payment method"}
        </span>
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-bold">Payment method</span>
        <div
          className={cn(
            "grid grid-cols-1 gap-2.5",
            Object.values(enabledChannels).filter(Boolean).length === 2
              ? "sm:grid-cols-2"
              : Object.values(enabledChannels).filter(Boolean).length >= 3
                ? "sm:grid-cols-3"
                : "sm:grid-cols-1",
          )}
          role="radiogroup"
          aria-label="Payment method"
        >
          {enabledChannels["Bank Account"] && (
            <button
              type="button"
              role="radio"
              aria-checked={method === "Bank Account"}
              onClick={selectBankMethod}
              className={methodTile(method === "Bank Account")}
            >
              <div className="flex items-center justify-between">
                <span className={methodIcon(method === "Bank Account")}>
                  <Landmark size={20} />
                </span>
                <Pill tone="ok">Active</Pill>
              </div>
              <span className="flex min-w-0 flex-col gap-1">
                <b className="text-sm">Bank Account</b>
                <span className="text-[12px] leading-snug font-semibold text-mute">
                  Direct transfer with narration code.
                </span>
                <span className="text-[11px] leading-snug font-bold text-ok">
                  Confirms in 24–72 hrs · no gateway fee
                </span>
              </span>
            </button>
          )}
          {enabledChannels.Wallet && (
            <button
              type="button"
              role="radio"
              aria-checked={method === "Wallet"}
              onClick={() => setMethod("Wallet")}
              className={methodTile(method === "Wallet")}
            >
              <div className="flex items-center justify-between">
                <span className={methodIcon(method === "Wallet")}>
                  <Wallet size={20} />
                </span>
                <Pill tone="ok">Active</Pill>
              </div>
              <span className="flex min-w-0 flex-col gap-1">
                <b className="text-sm">Wallet</b>
                <span className="text-[12px] leading-snug font-semibold text-mute">
                  Pay from your wallet balance.
                </span>
                <span className="text-[11px] leading-snug font-bold text-ok">
                  Confirms instantly · no extra fee
                </span>
              </span>
            </button>
          )}
          {enabledChannels.Online && (
            <button
              type="button"
              role="radio"
              aria-checked={method === "Online"}
              onClick={() => setMethod("Online")}
              className={methodTile(method === "Online")}
            >
              <div className="flex items-center justify-between">
                <span className={methodIcon(method === "Online")}>
                  <CreditCard size={20} />
                </span>
                <Pill tone="ok">Active</Pill>
              </div>
              <span className="flex min-w-0 flex-col gap-1">
                <b className="text-sm">Online (Paystack)</b>
                <span className="text-[12px] leading-snug font-semibold text-mute">
                  Card, bank, or USSD payment.
                </span>
                <span className="text-[11px] leading-snug font-bold text-pending">
                  Confirms instantly · attracts a gateway charge
                </span>
              </span>
            </button>
          )}
        </div>
      </div>

      {method === "Bank Account" && (
        <div className="flex flex-col gap-3">
          <div
            role="alert"
            className="flex items-start gap-3 rounded-2xl border-2 border-fail/45 bg-fail-tint p-4 text-fail"
          >
            <TriangleAlert size={22} className="mt-0.5 shrink-0" />
            <div className="flex flex-col gap-1">
              <b className="text-sm font-extrabold">
                IMPORTANT: You must use the code below as your transfer narration
              </b>
              <p className="text-[13px] leading-relaxed font-semibold text-fail/90">
                Paste the exact reference code into the Narration / Reference
                field in your bank app before sending. Transfers sent without
                this exact code may be delayed, lost, or not matched to your
                savings.
              </p>
            </div>
          </div>

          {bankError ? (
            <Banner tone="fail" icon={<TriangleAlert size={20} />}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{bankError}</span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={bankLoading}
                  onClick={() => void loadBankInstruction(b.amount, goesTo)}
                >
                  Try again
                </Button>
              </div>
            </Banner>
          ) : (
            <Card className="flex flex-col gap-3 border-brand/35 bg-brand-tint/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-extrabold">
                  Transfer to this account
                </span>
                <Pill
                  tone={bankExpired ? "fail" : "pending"}
                  icon={<Timer size={12} />}
                >
                  {bankExpired ? "Window closed" : countdown}
                </Pill>
              </div>

              <div className="flex flex-col gap-2 rounded-2xl border-2 border-brand/35 bg-white p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-brand-dark">
                    Narration reference code (required)
                  </span>
                  <button
                    type="button"
                    onClick={copyNarrationCode}
                    disabled={!bankTransfer?.narrationCode}
                    aria-label="Copy narration reference code"
                    className="inline-flex items-center gap-1.5 rounded-full border border-brand/30 bg-brand-tint px-3 py-1 text-xs font-extrabold text-brand-dark transition hover:border-brand disabled:opacity-50"
                  >
                    {copiedCode ? <Check size={14} /> : <Copy size={14} />}
                    {copiedCode ? "Copied" : "Copy code"}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-narration-code text-xl font-extrabold text-ink select-all sm:text-2xl">
                    {bankLoading
                      ? "Generating code…"
                      : (bankTransfer?.narrationCode || "—")}
                  </span>
                </div>
              </div>

              <KeyValue label="Bank" value={bank.bankName} />
              <div className="flex items-center justify-between gap-3 text-[15px]">
                <span className="shrink-0 font-semibold text-mute">
                  Account number
                </span>
                <span className="flex min-w-0 items-center gap-2">
                  <b className="font-narration-code tracking-wider break-all">
                    {bank.accountNumber}
                  </b>
                  <button
                    type="button"
                    onClick={copyAccount}
                    aria-label="Copy account number"
                    className="flex size-8 shrink-0 items-center justify-center rounded-full border border-line bg-white text-brand-dark transition hover:border-brand"
                  >
                    {copied ? <Check size={15} /> : <Copy size={15} />}
                  </button>
                </span>
              </div>
              <KeyValue label="Account name" value={bank.accountName} />
              <KeyValue
                label="Amount to transfer"
                value={
                  <b className="text-brand-dark">{formatNaira(b.total)}</b>
                }
              />
              <div className="flex flex-col gap-1.5">
                <div className="h-1.5 overflow-hidden rounded-full bg-white">
                  <div
                    className={cn(
                      "h-full rounded-full",
                      bankExpired ? "bg-fail" : "bg-brand",
                    )}
                    style={{ width: `${windowPct}%` }}
                  />
                </div>
                <span className="text-[12px] font-semibold text-mute">
                  {bankExpired
                    ? `This ${BANK_WINDOW_MINUTES}-minute window has closed. Tap below to generate a fresh code.`
                    : `Transfer within ${countdown}. Tap “I have sent the money” once your transfer is complete.`}
                </span>
              </div>
            </Card>
          )}
        </div>
      )}

      <Card>
        <KeyValue label="Goes to" value={goesTo} />
        <KeyValue label="Amount saved" value={formatNaira(b.amount)} />
        <KeyValue
          label="Platform charge"
          value={b.platformCharge ? formatNaira(b.platformCharge) : "₦0"}
        />
        <KeyValue label="Total to pay" value={formatNaira(b.total)} />
      </Card>

      {method === "Bank Account" ? (
        bankExpired ? (
          <Banner tone="fail" icon={<Timer size={20} />}>
            <b>This transfer window has closed.</b> Start a new{" "}
            {BANK_WINDOW_MINUTES}-minute window to see the account details
            again.
          </Banner>
        ) : (
          <Banner tone="neutral" icon={<Info size={20} />}>
            Transfer the exact total with the narration code above, then tap “I
            have sent the money”. Bank transfers take 24–72 hours to confirm
            with no extra gateway fee.
          </Banner>
        )
      ) : method === "Wallet" ? (
        walletUnavailable ? (
          <Banner tone="fail" icon={<TriangleAlert size={20} />}>
            <b>
              {wallet
                ? "Your wallet balance is too low."
                : "We couldn’t load your wallet balance."}
            </b>{" "}
            {wallet
              ? `Top up at least ${formatNaira(walletShortfall)} or pay by bank transfer.`
              : "Try again or pay by bank transfer."}
          </Banner>
        ) : (
          <Banner tone="info" icon={<Wallet size={20} />}>
            {formatNaira(b.total)} will be debited from your wallet immediately.
            Your savings update right away.
          </Banner>
        )
      ) : (
        <Banner tone="info" icon={<Lock size={20} />}>
          You’ll pay {formatNaira(b.total)} on Paystack’s secure page (includes
          the {formatNaira(b.platformCharge)} platform charge; Paystack gateway
          charges also apply). Payment confirms instantly.
        </Banner>
      )}

      {method === "Wallet" && walletUnavailable && wallet && (
        <ButtonLink to={paths.member.wallet} variant="outline" full>
          Top up wallet
        </ButtonLink>
      )}
      <Button
        full
        icon={
          method === "Bank Account" ? (
            bankExpired ? (
              <RefreshCw size={18} />
            ) : (
              <Check size={18} />
            )
          ) : method === "Wallet" ? (
            <Wallet size={18} />
          ) : (
            <Lock size={18} />
          )
        }
        disabled={(!canPay && !(method === "Bank Account" && bankExpired)) || busy}
        onClick={pay}
      >
        {method === "Bank Account"
          ? busy
            ? "Submitting transfer…"
            : bankExpired
              ? "Generate new transfer code"
              : "I have sent the money"
          : busy
            ? "Opening Paystack…"
            : `Pay ${formatNaira(b.total)} with Paystack`}
      </Button>
      {method === "Bank Account" && bankTransfer && !bankExpired && (
        <Button
          variant="outline"
          full
          disabled={cancellingBank || busy}
          onClick={() => void cancelBankTransfer()}
        >
          {cancellingBank ? "Cancelling transfer…" : "Cancel this transfer"}
        </Button>
      )}
      <ButtonLink to={paths.member.contribute} variant="outline" full>
        Change amount
      </ButtonLink>
      <OpenDecisionTag code="OD-06/07">
        Gateway fee and platform charge treatment
      </OpenDecisionTag>
    </div>
  );
}
