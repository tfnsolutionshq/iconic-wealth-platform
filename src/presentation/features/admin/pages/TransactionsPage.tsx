import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Landmark,
  Search,
} from "lucide-react";
import type { Transaction } from "@/domain/entities";
import type {
  BankTransferApiStatus,
  BankTransferRecord,
  TransactionPageMeta,
  TransactionQuery,
} from "@/domain/repositories";
import { MONTHS, formatNaira, recentYears } from "@/domain/rules";
import { useServices } from "../../../contexts/ServicesContext";
import { useToast } from "../../../contexts/ToastContext";
import { useAuth } from "../../../contexts/AuthContext";
import {
  Banner,
  Button,
  Card,
  Chips,
  DataTable,
  LoadingScreen,
  Modal,
  Pill,
  Select,
  TextField,
  cn,
} from "../../../design-system";
import { AdminPageHeader } from "../../../layouts/AdminLayout";
import { downloadCsv } from "../../../utils/csv";
import { fetchAllPages } from "../../../utils/pages";

const STATUS_TONE = { Successful: "ok", Pending: "pending", Failed: "fail", Processing: "info" } as const;
const BT_STATUS_META: Record<
  BankTransferApiStatus,
  { label: string; tone: "pending" | "info" | "ok" | "fail" | "mute" }
> = {
  awaiting_approval: { label: "Awaiting confirmation", tone: "pending" },
  pending: { label: "Pending transfer", tone: "info" },
  paid: { label: "Paid", tone: "ok" },
  rejected: { label: "Rejected", tone: "fail" },
  cancelled: { label: "Cancelled", tone: "mute" },
};
type PageView = "all" | "bank-transfers";
type BankTab = "awaiting_approval" | "pending" | "paid" | "rejected" | "cancelled" | "all";
type Tab = "All" | "Successful" | "Pending" | "Failed" | "Late";
type Kind = "All" | "Contribution" | "Payout";
type Range = "all" | "today" | "7" | "30";
interface QueryState {
  tab: Tab;
  kind: Kind;
  range: Range;
  year: YearFilter;
  search: string;
  page: number;
}

const fmtDateTime = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
};

const describe = (t: Transaction) => {
  // Wallet entries such as withdrawals and top-ups are not for a savings month.
  if (t.typeLabel && !/contribution/i.test(t.typeLabel)) return t.typeLabel;
  if (t.kind === "Payout") return `${t.year} year-end payout`;
  const ms = [...new Set(t.allocations.map((a) => a.month))].sort((a, b) => a - b);
  return ms.length > 1
    ? `${MONTHS[ms[0]]} – ${MONTHS[ms[ms.length - 1]]} ${t.year} contribution`
    : `${MONTHS[ms[0]]} ${t.year} contribution`;
};

/** "all", or the calendar year a payment was made in. */
type YearFilter = string;
const PAGE_SIZE = 20;

const inTab = (t: Transaction, tab: Tab) =>
  tab === "All" ||
  (tab === "Late" ? t.late : t.status === tab && !t.late);

const downloadText = (filename: string, text: string) => {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};

/** ADM-14: all contributions and payouts with receipt preview. */
export function AdminTransactionsPage() {
  const { repos, clock } = useServices();
  const [exporting, setExporting] = useState(false);
  const toast = useToast();
  const { session } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const view: PageView =
    searchParams.get("view") === "bank-transfers" ? "bank-transfers" : "all";
  const setView = (next: PageView) => {
    if (next === "bank-transfers") {
      setSearchParams({ view: "bank-transfers" }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  };
  const yearOptions = useMemo(
    () => [
      { value: "all", label: "Any year" },
      ...recentYears(clock.now()).map((y) => ({ value: y, label: y })),
    ],
    [clock],
  );
  const [q, setQ] = useState<QueryState>({
    tab: "All",
    kind: "All",
    range: "all",
    year: "all",
    search: "",
    page: 1,
  });
  const [rows, setRows] = useState<Transaction[]>([]);
  const [meta, setMeta] = useState<TransactionPageMeta>({
    current_page: 1,
    per_page: 20,
    last_page: 1,
    total: 0,
    counts: { all: 0, successful: 0, pending: 0, failed: 0, late: 0 },
  });
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<Transaction | null>(null);

  // Bank transfer contributions queue (live GET /admin/bank-transfers)
  const [btTab, setBtTab] = useState<BankTab>("awaiting_approval");
  const [btSearch, setBtSearch] = useState("");
  const [btYear, setBtYear] = useState<YearFilter>("all");
  const [btPage, setBtPage] = useState(1);
  const [btRows, setBtRows] = useState<BankTransferRecord[]>([]);
  const [btMeta, setBtMeta] = useState({
    current_page: 1,
    per_page: 20,
    last_page: 1,
    total: 0,
  });
  const [btAwaitingCount, setBtAwaitingCount] = useState(0);
  const [btCounts, setBtCounts] = useState<{
    all?: number;
    pending?: number;
    awaiting_approval?: number;
    paid?: number;
    rejected?: number;
    cancelled?: number;
  }>({});
  const [btLoading, setBtLoading] = useState(false);
  const [btError, setBtError] = useState<string | null>(null);
  const [btBusy, setBtBusy] = useState(false);
  const [confirmRow, setConfirmRow] = useState<BankTransferRecord | null>(null);
  const [rejectRow, setRejectRow] = useState<BankTransferRecord | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const btFilters = useMemo(
    () => ({
      status: btTab,
      search: btSearch,
      ...(btYear === "all"
        ? {}
        : { from: `${btYear}-01-01`, to: `${btYear}-12-31` }),
    }),
    [btTab, btSearch, btYear],
  );
  /** The tab badge counts every waiting transfer, so a filtered list must not change it. */
  const btUnfiltered = btYear === "all" && !btSearch.trim();

  const loadBankTransfers = useCallback(async () => {
    if (!repos.admin.listBankTransfers) return;
    setBtLoading(true);
    setBtError(null);
    try {
      const res = await repos.admin.listBankTransfers({
        ...btFilters,
        per_page: 20,
        page: btPage,
      });
      setBtRows(res.data);
      setBtMeta({
        current_page: res.meta.current_page,
        per_page: res.meta.per_page,
        last_page: res.meta.last_page,
        total: res.meta.total,
      });
      if (res.meta.counts) {
        setBtCounts(res.meta.counts);
        if (btUnfiltered && typeof res.meta.counts.awaiting_approval === "number") {
          setBtAwaitingCount(res.meta.counts.awaiting_approval);
        }
      } else if (btTab === "awaiting_approval" && btUnfiltered) {
        setBtAwaitingCount(res.meta.total);
      }
    } catch (e) {
      const msg =
        (e as Error).message || "Could not load bank transfer contributions.";
      setBtError(msg);
    } finally {
      setBtLoading(false);
    }
  }, [repos, btFilters, btUnfiltered, btTab, btPage]);

  useEffect(() => {
    void loadBankTransfers();
  }, [loadBankTransfers]);

  const copyCode = async (row: BankTransferRecord) => {
    try {
      await navigator.clipboard.writeText(row.narrationCode);
      setCopiedId(row.id);
      toast("Narration code copied.");
      window.setTimeout(() => setCopiedId((prev) => (prev === row.id ? null : prev)), 1_500);
    } catch {
      toast("Copy the narration code manually.");
    }
  };

  const handleMarkPaid = async () => {
    if (!confirmRow || btBusy || !repos.admin.approveBankTransfer) return;
    setBtBusy(true);
    try {
      await repos.admin.approveBankTransfer(confirmRow.id);
      toast(
        `Marked ${confirmRow.memberName}’s ${formatNaira(confirmRow.amountKobo)} transfer as paid.`,
      );
      setConfirmRow(null);
      setBtAwaitingCount((n) => Math.max(0, n - 1));
      await loadBankTransfers();
    } catch (e) {
      toast((e as Error).message || "Could not approve bank transfer.");
    } finally {
      setBtBusy(false);
    }
  };

  const handleReject = async () => {
    if (
      !rejectRow ||
      !rejectReason.trim() ||
      btBusy ||
      !repos.admin.rejectBankTransfer
    ) {
      return;
    }
    setBtBusy(true);
    try {
      await repos.admin.rejectBankTransfer(rejectRow.id, rejectReason.trim());
      toast(`Rejected ${rejectRow.memberName}’s bank transfer.`);
      setRejectRow(null);
      setRejectReason("");
      setBtAwaitingCount((n) => Math.max(0, n - 1));
      await loadBankTransfers();
    } catch (e) {
      toast((e as Error).message || "Could not reject bank transfer.");
    } finally {
      setBtBusy(false);
    }
  };

  /** Every transaction matching the filters. The API has no year filter, so that is done here. */
  const loadAll = useCallback(
    async (status: Tab) => {
      const all = await fetchAllPages(async (page) => {
        const res = await repos.admin.listTransactions({
          page,
          per_page: 100,
          status,
          kind: q.kind,
          range: q.range,
          search: q.search,
        });
        return { data: res.data, lastPage: res.meta.last_page };
      });
      return q.year === "all"
        ? all
        : all.filter((t) => String(new Date(t.createdAt).getFullYear()) === q.year);
    },
    [repos, q.kind, q.range, q.search, q.year],
  );

  const loadPage = useCallback(async () => {
    if (q.year === "all") {
      const query: TransactionQuery = {
        page: q.page,
        status: q.tab,
        kind: q.kind,
        range: q.range,
        search: q.search,
      };
      return repos.admin.listTransactions(query);
    }
    const year = await loadAll("All");
    const shown = year.filter((t) => inTab(t, q.tab));
    const tally = (tab: Tab) => year.filter((t) => inTab(t, tab)).length;
    return {
      data: shown.slice((q.page - 1) * PAGE_SIZE, q.page * PAGE_SIZE),
      meta: {
        current_page: q.page,
        per_page: PAGE_SIZE,
        last_page: Math.max(1, Math.ceil(shown.length / PAGE_SIZE)),
        total: shown.length,
        counts: {
          all: year.length,
          successful: tally("Successful"),
          pending: tally("Pending"),
          failed: tally("Failed"),
          late: tally("Late"),
        },
      },
    };
  }, [repos, q, loadAll]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    loadPage()
      .then((page) => {
        if (!live) return;
        setRows(page.data);
        setMeta(page.meta);
      })
      .catch((error) => {
        if (live) toast((error as Error).message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [loadPage, toast]);

  /** Any filter change starts again from the first page. */
  const updateQuery = (patch: Partial<QueryState>) =>
    setQ((prev) => ({ ...prev, ...patch, page: 1 }));

  const count = (t: Tab) =>
    t === "All"
      ? meta.counts.all
      : t === "Late"
        ? meta.counts.late
        : t === "Successful"
          ? meta.counts.successful
          : t === "Pending"
            ? meta.counts.pending
            : meta.counts.failed;
  const firstRow =
    meta.total === 0 ? 0 : (meta.current_page - 1) * meta.per_page + 1;
  const lastRow = meta.total === 0 ? 0 : firstRow + rows.length - 1;

  const exportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    let all: Transaction[];
    try {
      all = (await loadAll(q.tab)).filter((t) => inTab(t, q.tab));
    } catch (e) {
      toast((e as Error).message || "Could not export transactions.");
      return;
    } finally {
      setExporting(false);
    }
    downloadCsv("iwh-transactions.csv",
      ["Date", "Member ID", "Member", "Type", "Description", "Amount", "Charge", "Reference", "Paystack ref", "Status", "Reason"],
      all.map((t) => [t.createdAt.slice(0, 10), t.memberId, t.memberName, t.typeLabel ?? t.kind, describe(t), formatNaira(t.amountKobo),
        formatNaira(t.platformChargeKobo), t.reference, t.gatewayReference ?? "—", t.status, t.failureReason ?? "—"]));
    if (session?.kind === "admin") {
      await repos.admin.logAudit({ at: clock.now().toISOString(), actor: session.admin.name,
        role: session.admin.role === "SuperAdmin" ? "Super Admin" : "Administrator",
        action: "Exported transactions", entity: "Transactions", change: `CSV, ${all.length} rows`, category: "Access" });
    }
    toast(`Exported ${all.length} transactions.`);
  };

  const exportBankTransfers = async () => {
    const list = repos.admin.listBankTransfers?.bind(repos.admin);
    if (exporting || !list) return;
    setExporting(true);
    try {
      const all = await fetchAllPages(async (page) => {
        const res = await list({ ...btFilters, per_page: 100, page });
        return { data: res.data, lastPage: res.meta.last_page };
      });
      downloadCsv("iwh-bank-transfers.csv",
        ["Submitted", "Member ID", "Member", "Narration code", "For month", "Amount", "Status"],
        all.map((r) => [r.submittedAt.slice(0, 10), r.memberId, r.memberName, r.narrationCode,
          r.targetLabel, formatNaira(r.amountKobo), BT_STATUS_META[r.status].label]));
      toast(`Exported ${all.length} bank transfers.`);
    } catch (e) {
      toast((e as Error).message || "Could not export bank transfers.");
    } finally {
      setExporting(false);
    }
  };

  const receipt = (t: Transaction) =>
    [`Iconic Wealth Hub — ${t.kind} receipt`, `Member: ${t.memberName} (${t.memberId})`, `Description: ${describe(t)}`,
      `Amount: ${formatNaira(t.amountKobo)}`, `Platform charge: ${formatNaira(t.platformChargeKobo)}`, `Reference: ${t.reference}`,
      `Paystack ref: ${t.gatewayReference ?? "—"}`, `Date: ${fmtDateTime(t.createdAt)}`, `Status: ${t.status}${t.late ? " · Late" : ""}`,
      ...(t.failureReason ? [`Reason: ${t.failureReason}`] : [])].join("\n");

  return (
    <>
      <AdminPageHeader
        title="Transactions"
        sub="All contributions and payouts · click a row to preview the receipt"
        actions={<Button variant="outline" size="md" icon={<Download size={18} />} disabled={exporting} onClick={() => void (view === "bank-transfers" ? exportBankTransfers() : exportCsv())}>{exporting ? "Exporting…" : "Export"}</Button>}
      />
      <div className="flex flex-col gap-4 px-4 py-5 sm:px-8 sm:py-6">
        <div className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
          <button
            type="button"
            onClick={() => setView("all")}
            className={cn(
              "inline-flex items-center gap-2 rounded-pill px-4 py-2 text-sm font-extrabold transition",
              view === "all"
                ? "bg-brand text-white"
                : "bg-soft text-mute hover:text-ink",
            )}
          >
            All transactions
          </button>
          <button
            type="button"
            onClick={() => setView("bank-transfers")}
            className={cn(
              "inline-flex items-center gap-2 rounded-pill px-4 py-2 text-sm font-extrabold transition",
              view === "bank-transfers"
                ? "bg-brand text-white"
                : "bg-soft text-mute hover:text-ink",
            )}
          >
            <Landmark size={15} />
            Bank transfers
            {btAwaitingCount > 0 && (
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-xs font-extrabold tabular-nums",
                  view === "bank-transfers"
                    ? "bg-white/20 text-white"
                    : "bg-pending-tint text-pending",
                )}
              >
                {btAwaitingCount}
              </span>
            )}
          </button>
        </div>

        {view === "bank-transfers" ? (
          <>
            <Banner tone="info" icon={<Landmark size={18} />}>
              Confirm incoming member bank-transfer contributions by matching the{" "}
              <b>narration reference code</b> against your bank statement, then
              click <b>Mark as paid</b>.
            </Banner>

            <div className="flex flex-wrap items-center gap-2">
              <Chips<BankTab>
                value={btTab}
                onChange={(next) => {
                  setBtTab(next);
                  setBtPage(1);
                }}
                options={[
                  {
                    value: "awaiting_approval",
                    label:
                      typeof btCounts.awaiting_approval === "number"
                        ? `Awaiting confirmation ${btCounts.awaiting_approval}`
                        : "Awaiting confirmation",
                  },
                  {
                    value: "pending",
                    label:
                      typeof btCounts.pending === "number"
                        ? `Pending ${btCounts.pending}`
                        : "Pending",
                  },
                  {
                    value: "paid",
                    label:
                      typeof btCounts.paid === "number"
                        ? `Paid ${btCounts.paid}`
                        : "Paid",
                  },
                  {
                    value: "rejected",
                    label:
                      typeof btCounts.rejected === "number"
                        ? `Rejected ${btCounts.rejected}`
                        : "Rejected",
                  },
                  {
                    value: "cancelled",
                    label:
                      typeof btCounts.cancelled === "number"
                        ? `Cancelled ${btCounts.cancelled}`
                        : "Cancelled",
                  },
                  {
                    value: "all",
                    label:
                      typeof btCounts.all === "number"
                        ? `All ${btCounts.all}`
                        : "All",
                  },
                ]}
              />
              <Select
                className="ml-auto w-full sm:w-36"
                aria-label="Filter by year"
                value={btYear}
                onChange={(e) => {
                  setBtYear(e.target.value);
                  setBtPage(1);
                }}
                options={yearOptions}
              />
              <label className="flex h-10.5 w-full sm:w-72 items-center gap-2 rounded-xl border-[1.5px] border-line bg-white px-3 text-mute focus-within:border-brand">
                <Search size={18} />
                <input
                  className="w-full bg-transparent text-sm font-semibold text-ink outline-none"
                  placeholder="Search narration code or member"
                  value={btSearch}
                  onChange={(e) => {
                    setBtSearch(e.target.value);
                    setBtPage(1);
                  }}
                />
              </label>
            </div>

            {btLoading ? (
              <LoadingScreen label="Loading bank transfers…" />
            ) : btError ? (
              <Card className="mx-auto flex max-w-xl flex-col items-start gap-3 p-6">
                <b className="text-base text-ink">
                  We couldn’t load bank transfers
                </b>
                <p className="text-sm font-semibold text-mute">{btError}</p>
                <Button size="md" onClick={() => void loadBankTransfers()}>
                  Try again
                </Button>
              </Card>
            ) : (
              <>
                <DataTable<BankTransferRecord>
                  rows={btRows}
                  rowKey={(r) => r.id}
                  empty="No bank transfer contributions match these filters."
                  columns={[
                    {
                      header: "Submitted",
                      render: (r) => (
                        <span className="text-mute">
                          {fmtDateTime(r.submittedAt)}
                        </span>
                      ),
                    },
                    {
                      header: "Member",
                      render: (r) => (
                        <span className="flex flex-col">
                          <b>{r.memberName}</b>
                          <span className="font-mono text-xs text-mute">
                            {r.memberId}
                          </span>
                        </span>
                      ),
                    },
                    {
                      header: "Narration code",
                      render: (r) => (
                        <span className="inline-flex items-center gap-1.5">
                          <b className="font-narration-code rounded-lg bg-brand-tint/60 px-2 py-1 text-xs font-extrabold text-brand-dark select-all">
                            {r.narrationCode || "—"}
                          </b>
                          {r.narrationCode && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void copyCode(r);
                              }}
                              aria-label={`Copy ${r.narrationCode}`}
                              className="flex size-7 items-center justify-center rounded-full border border-line bg-white text-mute transition hover:border-brand hover:text-brand-dark"
                            >
                              {copiedId === r.id ? (
                                <Check size={13} />
                              ) : (
                                <Copy size={13} />
                              )}
                            </button>
                          )}
                        </span>
                      ),
                    },
                    {
                      header: "For month",
                      render: (r) => r.targetLabel,
                    },
                    {
                      header: "Amount",
                      align: "right",
                      render: (r) => <b>{formatNaira(r.amountKobo)}</b>,
                    },
                    {
                      header: "Status",
                      render: (r) => {
                        const meta = BT_STATUS_META[r.status];
                        return (
                          <span className="flex flex-col items-start gap-1">
                            <Pill tone={meta.tone}>
                              {r.statusLabel || meta.label}
                            </Pill>
                            {r.status === "paid" && r.confirmedBy && (
                              <span className="text-xs font-semibold text-mute">
                                By {r.confirmedBy}
                              </span>
                            )}
                            {r.status === "rejected" && r.rejectionReason && (
                              <span className="text-xs font-semibold text-fail">
                                {r.rejectionReason}
                              </span>
                            )}
                          </span>
                        );
                      },
                    },
                    {
                      header: "Action",
                      render: (r) =>
                        r.status === "awaiting_approval" ||
                        r.status === "pending" ? (
                          <span className="flex flex-wrap gap-1.5">
                            <Button
                              size="sm"
                              onClick={() => setConfirmRow(r)}
                            >
                              Mark as paid
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-fail"
                              onClick={() => {
                                setRejectRow(r);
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
                {btMeta.last_page > 1 && (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-[13px] font-semibold text-mute">
                      Page {btMeta.current_page} of {btMeta.last_page} ·{" "}
                      {btMeta.total} total
                    </p>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        icon={<ChevronLeft size={16} />}
                        disabled={btMeta.current_page <= 1}
                        onClick={() => setBtPage((p) => Math.max(1, p - 1))}
                      >
                        <span className="sr-only">Previous page</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        icon={<ChevronRight size={16} />}
                        disabled={btMeta.current_page >= btMeta.last_page}
                        onClick={() =>
                          setBtPage((p) => Math.min(btMeta.last_page, p + 1))
                        }
                      >
                        <span className="sr-only">Next page</span>
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
          <Chips<Tab>
            value={q.tab}
            onChange={(tab) => updateQuery({ tab })}
            options={[
              { value: "All", label: `All ${count("All")}` },
              { value: "Successful", label: `Successful ${count("Successful")}` },
              { value: "Pending", label: `Pending ${count("Pending")}` },
              { value: "Failed", label: `Failed ${count("Failed")}` },
              { value: "Late", label: `Late ${count("Late")}` },
            ]}
          />
          <div className="ml-auto flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <label className="flex h-10.5 w-full sm:w-64 items-center gap-2 rounded-xl border-[1.5px] border-line bg-white px-3 text-mute focus-within:border-brand">
              <Search size={18} />
              <input
                className="w-full bg-transparent text-sm font-semibold text-ink outline-none"
                placeholder="Member, reference or amount"
                value={q.search}
                onChange={(e) => updateQuery({ search: e.target.value })}
              />
            </label>
            <Select aria-label="Transaction type" value={q.kind} onChange={(e) => updateQuery({ kind: e.target.value as Kind })} options={[{ value: "All", label: "All types" }, { value: "Contribution", label: "Contributions" }, { value: "Payout", label: "Payouts" }]} />
            <Select aria-label="Filter by year" value={q.year} onChange={(e) => updateQuery({ year: e.target.value })} options={yearOptions} />
            <Select aria-label="Filter by date" value={q.range} onChange={(e) => updateQuery({ range: e.target.value as Range })} options={[{ value: "all", label: "Any date" }, { value: "today", label: "Today" }, { value: "7", label: "Last 7 days" }, { value: "30", label: "Last 30 days" }]} />
          </div>
        </div>
        {loading ? (
          <LoadingScreen label="Loading transactions…" />
        ) : (
          <DataTable<Transaction>
            rows={rows}
            rowKey={(r) => r.id}
            onRowClick={setOpen}
            columns={[
              { header: "Date", render: (t) => <span className="text-mute">{fmtDateTime(t.createdAt)}</span> },
              { header: "Member", render: (t) => <b>{t.memberName}</b> },
              { header: "Description", render: (t) => (<span className="flex items-center gap-2">{describe(t)}{t.late && <Pill tone="pending" icon={<Clock size={12} />}>Late</Pill>}</span>) },
              { header: "Amount", align: "right", render: (t) => <b>{formatNaira(t.amountKobo)}</b> },
              { header: "Platform charge", align: "right", render: (t) => formatNaira(t.platformChargeKobo) },
              { header: "Reference", render: (t) => <span className="font-mono text-xs">{t.reference}</span> },
              { header: "Status", render: (t) => <Pill tone={STATUS_TONE[t.status]}>{t.status}</Pill> },
              { header: "Reason", render: (t) => <span className="text-sm text-mute">{t.failureReason ?? "—"}</span> },
            ]}
          />
        )}
        {!loading && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] font-semibold text-mute">
              {meta.total === 0
                ? "No transactions match these filters"
                : `Showing ${firstRow}–${lastRow} of ${meta.total} transactions`}
            </p>
          {meta.last_page > 1 && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                aria-label="Previous page"
                icon={<ChevronLeft size={16} />}
                disabled={loading || meta.current_page <= 1}
                onClick={() =>
                  setQ((prev) => ({
                    ...prev,
                    page: Math.max(1, meta.current_page - 1),
                  }))
                }
              >
                <span className="sr-only">Previous page</span>
              </Button>
              <span className="text-[13px] font-semibold text-mute">
                Page {meta.current_page} of {meta.last_page}
              </span>
              <Button
                variant="outline"
                size="sm"
                aria-label="Next page"
                icon={<ChevronRight size={16} />}
                disabled={loading || meta.current_page >= meta.last_page}
                onClick={() =>
                  setQ((prev) => ({
                    ...prev,
                    page: Math.min(meta.last_page, meta.current_page + 1),
                  }))
                }
              >
                <span className="sr-only">Next page</span>
              </Button>
            </div>
          )}
          </div>
        )}
        <Banner tone="neutral">
          Status comes from server-side verification with Paystack. Each payment must be at least the platform minimum (₦10,000); online payments carry a ₦100 platform charge.
        </Banner>
          </>
        )}
      </div>

      <Modal
        open={!!confirmRow}
        title="Confirm bank transfer as paid"
        onClose={() => setConfirmRow(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmRow(null)}>
              Cancel
            </Button>
            <Button disabled={btBusy} onClick={() => void handleMarkPaid()}>
              {btBusy ? "Confirming…" : "Confirm & mark as paid"}
            </Button>
          </>
        }
      >
        {confirmRow && (
          <div className="flex flex-col gap-3">
            <Card tone="soft" className="flex flex-col gap-1.5">
              <div className="flex justify-between text-sm">
                <span className="font-semibold text-mute">Member</span>
                <b>
                  {confirmRow.memberName} ({confirmRow.memberId})
                </b>
              </div>
              <div className="flex justify-between text-sm">
                <span className="font-semibold text-mute">Amount</span>
                <b>{formatNaira(confirmRow.amountKobo)}</b>
              </div>
              <div className="flex justify-between text-sm">
                <span className="font-semibold text-mute">For month</span>
                <b>{confirmRow.targetLabel}</b>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="font-semibold text-mute">Narration code</span>
                <b className="font-narration-code text-brand-dark">
                  {confirmRow.narrationCode}
                </b>
              </div>
            </Card>
            <p className="text-xs font-semibold text-mute">
              Confirming this transfer credits the member’s savings immediately.
            </p>
          </div>
        )}
      </Modal>

      <Modal
        open={!!rejectRow}
        title="Decline bank transfer"
        onClose={() => setRejectRow(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setRejectRow(null)}>
              Cancel
            </Button>
            <Button
              disabled={btBusy || !rejectReason.trim()}
              onClick={() => void handleReject()}
            >
              {btBusy ? "Declining…" : "Decline transfer"}
            </Button>
          </>
        }
      >
        {rejectRow && (
          <div className="flex flex-col gap-3">
            <p className="text-sm font-semibold text-mute">
              Declining{" "}
              <b className="text-ink">{rejectRow.memberName}</b>’s{" "}
              <b className="text-ink">{formatNaira(rejectRow.amountKobo)}</b>{" "}
              transfer (
              <span className="font-narration-code font-bold text-ink">
                {rejectRow.narrationCode}
              </span>
              ).
            </p>
            <TextField
              label="Reason"
              placeholder="e.g. No matching credit found on bank statement"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
          </div>
        )}
      </Modal>

      <Modal
        open={!!open}
        title="Receipt preview"
        onClose={() => setOpen(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(null)}>Close</Button>
            <Button icon={<Download size={18} />} onClick={() => open && (downloadText(`receipt-${open.reference}.txt`, receipt(open)), toast("Receipt downloaded."))}>
              Download receipt
            </Button>
          </>
        }
      >
        {open && (
          <Card tone="soft" className="flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <b>{describe(open)}</b>
              <Pill tone={STATUS_TONE[open.status]}>{open.status}</Pill>
            </div>
            {[["Member", `${open.memberName} (${open.memberId})`], ["Amount", formatNaira(open.amountKobo)],
              ["Platform charge", formatNaira(open.platformChargeKobo)], ["Reference", open.reference],
              ["Paystack ref", open.gatewayReference ?? "—"], ["Date", fmtDateTime(open.createdAt)],
              ...(open.failureReason ? [["Reason", open.failureReason] as [string, string]] : [])].map(([k, v]) => (
              <div key={k} className="flex flex-col gap-1 border-t border-line py-2 text-sm first:border-t-0 sm:flex-row sm:justify-between sm:gap-3">
                <span className="shrink-0 font-semibold text-mute">{k}</span>
                <span className="min-w-0 font-bold break-all sm:text-right">{v}</span>
              </div>
            ))}
          </Card>
        )}
      </Modal>
    </>
  );
}
