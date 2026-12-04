import { useState } from "react";
import { Link } from "react-router-dom";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  Shield,
  Wallet,
} from "lucide-react";
import type { PayoutDestination, Transaction } from "@/domain/entities";
import { formatNaira, payoutProjection } from "@/domain/rules";
import { useAuth } from "../../../contexts/AuthContext";
import { useSavings } from "../../../hooks/useSavings";
import { useServices } from "../../../contexts/ServicesContext";
import { useToast } from "../../../contexts/ToastContext";
import {
  Banner,
  Button,
  Card,
  LoadingScreen,
  OpenDecisionTag,
  Pill,
} from "../../../design-system";
import { OtpModal } from "../../auth/components/AuthModals";
import { PayoutStatusView } from "../components/PayoutStatus";
import { paths } from "../../../routes/paths";

/** MEM-18/19: payout day — preview the year-end figure, choose a destination, confirm with OTP and track the payout. */
export function PayoutDayPage() {
  const { session } = useAuth();
  const { repos } = useServices();
  const toast = useToast();
  const member = session?.kind === "member" ? session.member : null;
  const { data, reload } = useSavings(member);
  const [otpOpen, setOtpOpen] = useState(false);
  const [completed, setCompleted] = useState<Transaction | null>(null);
  const [busy, setBusy] = useState(false);

  if (!member || !data) return <LoadingScreen />;

  const { year, txs, now, settings } = data;
  const payoutDate = new Date(
    `${settings.payoutDates[year.year] ?? `${year.year}-12-14`}T10:00`,
  );
  const projection = payoutProjection(year, txs, now, settings);
  const selected: PayoutDestination = "Wallet";
  const canWithdraw = projection.totalKobo > 0;

  const latestPayout = [...txs]
    .filter(
      (t) =>
        t.kind === "Payout" && t.year === year.year && t.status !== "Failed",
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const payout = completed ?? latestPayout;
  if (payout) {
    return <PayoutStatusView payout={payout} onUpdated={reload} />;
  }

  const maskedPhone = member.phone.replace(
    /(\d{3})\s?(\d{3})\s?(\d{4})$/,
    "$1 ••• $3",
  );

  const requestPayout = async (): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      const tx = await repos.member.requestPayout(
        member.id,
        year.year,
        selected,
      );
      setCompleted(tx);
      setOtpOpen(false);
      toast(
        selected === "Wallet"
          ? "Payout added to your wallet."
          : "Withdrawal confirmed.",
      );
      void reload();
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const summary: [string, string][] = [
    [
      `${year.year} savings · ${projection.months} month${projection.months === 1 ? "" : "s"}`,
      formatNaira(projection.savingsKobo),
    ],
    [
      "Interest",
      projection.interestKobo
        ? formatNaira(projection.interestKobo)
        : "Not applicable",
    ],
    ["Charges deducted", formatNaira(0)],
  ];

  return (
    <div className="mx-auto flex max-w-140 flex-col gap-4">
      <div className="flex h-13 items-center gap-3">
        <Link
          to={paths.member.payout}
          aria-label="Back"
          className="flex size-11 items-center justify-center rounded-full border-[1.5px] border-line bg-white"
        >
          <ChevronLeft size={20} />
        </Link>
        <h1 className="text-[19px] font-extrabold">Payout day</h1>
      </div>

      <div>
        <Pill tone="gold" icon={<CalendarDays size={14} />}>
          {payoutDate.toLocaleDateString("en-GB", {
            day: "numeric",
            month: "short",
            year: "numeric",
          })}
        </Pill>
      </div>

      <Card tone="night" className="flex flex-col gap-2 p-5.5">
        <span className="text-[13px] font-bold text-white/70">
          Ready to withdraw
        </span>
        <div className="text-3xl font-extrabold wrap-break-word tabular-nums sm:text-[40px]">
          {formatNaira(projection.totalKobo)}
        </div>
        <div className="mt-2 h-px w-full bg-white/15" />
        {summary.map(([label, value]) => (
          <div
            key={label}
            className="flex items-center justify-between gap-3 py-1.5 text-[15px]"
          >
            <span className="font-semibold text-white/70">{label}</span>
            <span className="font-extrabold tabular-nums">{value}</span>
          </div>
        ))}
      </Card>

      <Banner
        tone={projection.interestIncluded ? "info" : "warn"}
        icon={<Shield size={20} />}
      >
        {projection.interestIncluded
          ? "Every month had savings before it closed, so your interest is included."
          : "Interest isn’t included this year because a month closed with nothing saved."}
      </Banner>

      <div className="flex flex-col gap-2.5">
        <h2 className="text-base font-extrabold">Payout destination</h2>

        <div className="flex items-center gap-3 rounded-card border-2 border-brand bg-white p-4 text-left ring-2 ring-brand/15">
          <span className="flex size-10.5 shrink-0 items-center justify-center rounded-input bg-soft">
            <Wallet size={20} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <b>Iconic Wealth Hub wallet</b>
            <span className="text-[13px] font-semibold text-mute">
              Credited to your wallet — request a withdrawal to your personal
              bank account anytime.
            </span>
          </span>
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-brand bg-brand text-white">
            <Check size={14} strokeWidth={3} />
          </span>
        </div>
      </div>

      <p className="text-[13px] font-semibold leading-relaxed text-mute">
        The full amount is credited to your wallet in one go. Figures assume all
        remaining months are paid on time.
      </p>

      <Button
        full
        disabled={!canWithdraw || busy}
        onClick={() => setOtpOpen(true)}
      >
        {projection.totalKobo > 0
          ? `Withdraw ${formatNaira(projection.totalKobo)}`
          : "Nothing to withdraw yet"}
      </Button>

      <OpenDecisionTag code="OD-01/02">
        Interest eligibility and calculation
      </OpenDecisionTag>

      <OtpModal
        open={otpOpen}
        destination={maskedPhone}
        title="Confirm withdrawal"
        confirmLabel={`Withdraw ${formatNaira(projection.totalKobo)}`}
        onCancel={() => setOtpOpen(false)}
        onConfirm={async (code) => {
          if (!/^\d{6}$/.test(code)) return false;
          return requestPayout();
        }}
      />
    </div>
  );
}
