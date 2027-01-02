import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ChevronLeft, Download, Shield, TriangleAlert } from "lucide-react";
import type { Transaction } from "@/domain/entities";
import { MONTHS, formatNaira } from "@/domain/rules";
import { useAuth } from "../../../contexts/AuthContext";
import { useServices } from "../../../contexts/ServicesContext";
import { useToast } from "../../../contexts/ToastContext";
import { Banner, Button, Card, KeyValue, LoadingScreen, Pill } from "../../../design-system";
import { paths } from "../../../routes/paths";
import { fetchAllPages } from "../../../utils/pages";
import {
  TX_STATUS_TONE,
  describeTx,
  downloadReceiptPdf,
  fmtDateTime,
  totalPaid,
} from "../components/TransactionParts";

/** MEM-13: receipt for one contribution or payout, with download. */
export function ReceiptPage() {
  const { id } = useParams();
  const { session } = useAuth();
  const { repos } = useServices();
  const toast = useToast();
  const member = session?.kind === "member" ? session.member : null;
  const memberId = member?.id;
  const [tx, setTx] = useState<Transaction | null | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!memberId || !id) return;
    let active = true;
    setLoadError(null);
    const find = async () => {
      const recent = await repos.member.listTransactions(memberId);
      const match = recent.find((t) => t.id === id);
      if (match) return match;
      // Payouts and older payments are only in the full activity list.
      const all = await fetchAllPages(async (page) => {
        const res = await repos.member.listActivity({ per_page: 50, page });
        return { data: res.data, lastPage: res.meta.last_page };
      });
      return all.find((t) => t.id === id) ?? null;
    };
    find()
      .then((found) => {
        if (active) setTx(found);
      })
      .catch((e: Error) => {
        if (active) setLoadError(e.message || "Please try again.");
      });
    return () => {
      active = false;
    };
  }, [repos, memberId, id, attempt]);

  if (loadError)
    return (
      <Card className="mx-auto flex max-w-xl flex-col items-start gap-3">
        <b>We couldn’t load this receipt</b>
        <p className="text-sm font-semibold text-mute">{loadError}</p>
        <Button onClick={() => setAttempt((a) => a + 1)}>Try again</Button>
      </Card>
    );

  if (!member || tx === undefined) return <LoadingScreen />;
  if (tx === null) {
    return (
      <div className="mx-auto flex max-w-140 flex-col gap-4">
        <div className="flex h-13 items-center gap-3">
          <Link
            to={paths.member.activity}
            aria-label="Back"
            className="flex size-11 items-center justify-center rounded-full border-[1.5px] border-line bg-white"
          >
            <ChevronLeft size={20} />
          </Link>
          <h1 className="text-[19px] font-extrabold">Receipt</h1>
        </div>
        <Card>
          <b>We couldn’t find that receipt.</b>
          <p className="text-sm text-mute">
            It may belong to a different account.
          </p>
        </Card>
      </div>
    );
  }

  const applied =
    tx.kind === "Payout"
      ? `Year ${tx.year}`
      : `${tx.allocations.map((a) => MONTHS[a.month]).join(", ")} ${tx.year}`;
  const payoutTo =
    tx.payoutDestination === "Wallet"
      ? "Iconic Wealth Hub wallet"
      : tx.payoutDestination === "Bank account"
        ? member.payoutAccount
          ? `${member.payoutAccount.bankName} •••• ${member.payoutAccount.accountNumber.slice(-4)}`
          : "Bank account"
        : null;

  const download = () => {
    downloadReceiptPdf(tx, `${member.firstName} ${member.lastName}`);
    toast("Receipt downloaded.");
  };

  return (
    <div className="mx-auto flex max-w-140 flex-col gap-4">
      <div className="flex h-13 items-center gap-3">
        <Link
          to={paths.member.activity}
          aria-label="Back"
          className="flex size-11 items-center justify-center rounded-full border-[1.5px] border-line bg-white"
        >
          <ChevronLeft size={20} />
        </Link>
        <h1 className="text-[19px] font-extrabold">Receipt</h1>
      </div>

      <Card className="flex flex-col items-center gap-2 p-6">
        <span className="text-[13px] font-semibold text-mute">
          {describeTx(tx)}
        </span>
        <span className="text-2xl font-extrabold break-words tabular-nums sm:text-[34px]">
          {formatNaira(tx.amountKobo)}
        </span>
        <span className="flex flex-wrap justify-center gap-2">
          <Pill tone={TX_STATUS_TONE[tx.status]}>{tx.status}</Pill>
          {tx.kind === "Contribution" && tx.status === "Successful" && (
            <Pill tone={tx.late ? "pending" : "ok"} icon={<Shield size={12} />}>
              {tx.late ? "Late" : "On time"}
            </Pill>
          )}
        </span>
      </Card>

      <Card>
        <KeyValue
          label="Member"
          value={`${member.firstName} ${member.lastName} · ${member.id}`}
        />
        <KeyValue label="Applied to" value={applied} />
        {payoutTo && <KeyValue label="Paid to" value={payoutTo} />}
        <KeyValue
          label={tx.kind === "Payout" ? "Amount paid out" : "Amount saved"}
          value={formatNaira(tx.amountKobo)}
        />
        <KeyValue
          label="Platform charge"
          value={formatNaira(tx.platformChargeKobo)}
        />
        <KeyValue label="Total paid" value={formatNaira(totalPaid(tx))} />
        {tx.paymentMethod && (
          <KeyValue label="Paid with" value={tx.paymentMethod} />
        )}
        <KeyValue
          label="Date"
          value={`${fmtDateTime(tx.createdAt)} ${new Date(tx.createdAt).getFullYear()}`}
        />
        <KeyValue
          label="Our reference"
          value={<span className="font-mono text-sm">{tx.reference}</span>}
        />
        <KeyValue
          label="Gateway reference"
          value={
            <span className="font-mono text-sm">
              {tx.gatewayReference ?? "—"}
            </span>
          }
        />
        {tx.failureReason && (
          <Banner tone="fail" icon={<TriangleAlert size={20} />}>
            <b>Reason:</b> {tx.failureReason}
          </Banner>
        )}
      </Card>

      <Button
        variant="outline"
        full
        icon={<Download size={18} />}
        onClick={download}
      >
        Download receipt
      </Button>
    </div>
  );
}
