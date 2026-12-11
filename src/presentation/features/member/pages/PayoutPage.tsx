import { Link } from "react-router-dom";
import {
  Check,
  ChevronLeft,
  Lock,
  RefreshCw,
  Shield,
  Wallet,
  X,
} from "lucide-react";
import { formatNaira, formatShortDate } from "@/domain/rules";
import { useAuth } from "../../../contexts/AuthContext";
import { useSavingsDashboard } from "../../../hooks/useSavingsDashboard";
import {
  Banner,
  Button,
  Card,
  KeyValue,
  LoadingScreen,
  Pill,
} from "../../../design-system";
import { TxRow } from "../components/TransactionParts";
import { PayoutStatusView } from "../components/PayoutStatus";
import { paths } from "../../../routes/paths";

/** Parses the date-only payout date and ISO timestamps returned by GET /savings. */
function parseDate(value?: string | null): Date | null {
  if (!value) return null;
  const d =
    value.length === 10 ? new Date(`${value}T12:00:00`) : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** MEM-17: where the payout is, eligibility, wallet payout destination and date. */
export function PayoutPage() {
  const { session } = useAuth();
  const member = session?.kind === "member" ? session.member : null;
  const { data, error, loading, reload } = useSavingsDashboard(member);

  if (!member) return <LoadingScreen />;
  if (error && !data)
    return (
      <Card className="mx-auto flex max-w-xl flex-col items-start gap-3">
        <b>We couldn’t load your payout details</b>
        <p className="text-sm font-semibold text-mute">{error}</p>
        <Button onClick={() => void reload()}>Try again</Button>
      </Card>
    );
  if (!data) return <LoadingScreen />;

  const { dashboard, recent, viewState } = data;
  const { summary, activeMonth, payoutJourney } = dashboard;
  const year = payoutJourney.year ?? activeMonth?.year ?? summary.year;
  const displaySavedTotal =
    summary.savedThisYear ||
    summary.totalSaved ||
    (activeMonth?.savedAmount ?? 0);

  const payout = parseDate(payoutJourney.payoutDate);
  const eligibility = dashboard.interestEligibility ?? null;
  const fallbackEligible =
    viewState.isCatchUpMode || summary.defaultedMonths === 0;
  const isEligible =
    eligibility !== null ? eligibility.eligible : fallbackEligible;
  const eligibilityLabel =
    eligibility?.label ||
    (isEligible === true
      ? "Eligible"
      : isEligible === false
        ? "Not eligible"
        : "Pending");
  const eligibilityReason =
    eligibility !== null
      ? eligibility.reason
      : !fallbackEligible
        ? "Interest isn’t included this year because a month closed with nothing saved. Your savings are paid out in full."
        : null;
  const steps = [...(payoutJourney.steps ?? [])].sort(
    (a, b) => a.step - b.step,
  );
  const step2 = steps.find((s) => s.step === 2);
  const step3 = steps.find((s) => s.step === 3);
  const step4 = steps.find((s) => s.step === 4);
  const heroBadge = step4?.completed
    ? { label: "Paid out", tone: "ok" as const, icon: <Check size={12} /> }
    : step4?.active
      ? {
          label: "Payout day open",
          tone: "ok" as const,
          icon: <Check size={12} />,
        }
      : step3?.completed
        ? { label: "Approved", tone: "ok" as const, icon: <Check size={12} /> }
        : step2?.completed
          ? {
              label: "Interest calculated",
              tone: "info" as const,
              icon: <Check size={12} />,
            }
          : {
              label: "Opens on payout day",
              tone: "mute" as const,
              icon: <Lock size={12} />,
            };
  const totalMonths = summary.totalMonths || 11;

  const past = [...recent]
    .filter((t) => t.kind === "Payout")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const thisYearPayout = past.find(
    (t) => t.year === year && t.status !== "Failed",
  );

  if (thisYearPayout) {
    return <PayoutStatusView payout={thisYearPayout} onUpdated={reload} />;
  }

  return (
    <div className="mx-auto flex max-w-140 flex-col gap-4">
      <div className="flex h-13 items-center gap-3">
        <Link
          to={paths.member.home}
          aria-label="Back"
          className="flex size-11 items-center justify-center rounded-full border-[1.5px] border-line bg-white"
        >
          <ChevronLeft size={20} />
        </Link>
        <h1 className="flex-1 text-[19px] font-extrabold">Year-end payout</h1>
        <Button
          variant="outline"
          size="sm"
          icon={<RefreshCw size={14} />}
          disabled={loading}
          onClick={() => void reload()}
        >
          Refresh
        </Button>
      </div>

      <Card tone="night" className="flex flex-col gap-2.5 p-5.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[13px] font-bold text-white/70">
            Saved so far in {year}
          </span>
          <Pill tone={heroBadge.tone} icon={heroBadge.icon}>
            {heroBadge.label}
          </Pill>
        </div>
        <div className="text-3xl font-extrabold break-words tabular-nums sm:text-4xl">
          {formatNaira(displaySavedTotal)}
        </div>
        <span className="text-[13px] font-semibold leading-relaxed text-white/75">
          Your full-year savings, plus interest if you stay eligible, are paid
          out on payout day.
        </span>
      </Card>

      <Card className="flex flex-col gap-1">
        <h2 className="mb-2.5 text-base font-extrabold">
          Where your payout is
        </h2>
        {steps.map((s) => (
          <div key={s.step} className="flex items-center gap-3 py-1.5">
            <span
              className={`flex size-8 shrink-0 items-center justify-center rounded-full text-[13px] font-extrabold ${
                s.completed
                  ? "bg-ok-tint text-ok"
                  : s.active
                    ? "bg-gold text-[#2a1a00]"
                    : "bg-soft text-mute"
              }`}
            >
              {s.completed ? <Check size={15} /> : s.step}
            </span>
            <span className="flex flex-col gap-0.5">
              <b>{s.title}</b>
              <span className="text-[13px] font-semibold text-mute">
                {s.description}
              </span>
            </span>
          </div>
        ))}
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-[15px]">
          <span className="font-semibold text-mute">Interest eligibility</span>
          {isEligible === true ? (
            <Pill tone="ok" icon={<Shield size={12} />}>
              {eligibilityLabel}
            </Pill>
          ) : isEligible === false ? (
            <Pill tone="fail" icon={<X size={12} />}>
              {eligibilityLabel}
            </Pill>
          ) : (
            <Pill tone="pending" icon={<Shield size={12} />}>
              {eligibilityLabel}
            </Pill>
          )}
        </div>
        <KeyValue
          label="Months saved"
          value={`${summary.monthsTargetMet} of ${totalMonths} months`}
        />
        <KeyValue label="Paid to" value="Iconic Wealth Hub wallet" />
        <KeyValue
          label="Payout day"
          value={payout ? `On or before ${formatShortDate(payout)}` : "—"}
        />
      </Card>

      {(isEligible === false || eligibilityReason) && (
        <Banner tone="warn" icon={<Shield size={20} />}>
          {eligibilityReason ||
            "Interest isn’t included this year. Your savings are paid out in full."}
        </Banner>
      )}

      <Banner tone="neutral" icon={<Lock size={20} />}>
        On payout day, your savings and interest are credited directly to your
        Iconic Wealth Hub wallet. From there, you can withdraw to your personal
        bank account anytime.
      </Banner>

      {past.length > 0 && (
        <Card className="flex flex-col">
          <h2 className="mb-1 text-base font-extrabold">Past payouts</h2>
          {past.map((t) => (
            <TxRow key={t.id} t={t} />
          ))}
        </Card>
      )}

      <Card className="flex items-center gap-3">
        <span className="flex size-10.5 items-center justify-center rounded-input bg-soft">
          <Wallet size={20} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <b>Iconic Wealth Hub wallet</b>
          <span className="text-[13px] font-semibold text-mute">
            Your year-end payout goes to your wallet by default. Withdraw to
            your personal bank account anytime from{" "}
            <Link
              to={paths.member.wallet}
              className="font-bold text-brand hover:underline"
            >
              Wallet
            </Link>
            .
          </span>
        </span>
        <Pill tone="ok" icon={<Check size={12} />}>
          Default
        </Pill>
      </Card>
    </div>
  );
}
