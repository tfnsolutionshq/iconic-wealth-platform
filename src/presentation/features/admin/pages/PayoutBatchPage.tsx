import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Check, Download, Search } from "lucide-react";
import type {
  AuditCategory,
  PayoutBatch,
  PayoutBatchStatus,
  PayoutRow,
} from "@/domain/entities";
import { formatNaira } from "@/domain/rules";
import { useServices } from "../../../contexts/ServicesContext";
import { useToast } from "../../../contexts/ToastContext";
import { useAuth } from "../../../contexts/AuthContext";
import {
  Banner,
  Button,
  Card,
  Checkbox,
  Chips,
  DataTable,
  Kpi,
  LoadingScreen,
  Modal,
  Pill,
  type Tone,
  Select,
  SelectField,
  TextField,
} from "../../../design-system";
import { AdminPageHeader } from "../../../layouts/AdminLayout";
import { paths } from "../../../routes/paths";
import { downloadCsv } from "../../../utils/csv";

const ROW_TONE = {
  Paid: "ok",
  "Paid manually": "ok",
  Failed: "fail",
  Retrying: "info",
  Pending: "mute",
} as const;
const BATCH_TONE: Record<PayoutBatchStatus, Tone> = {
  "Awaiting approval": "pending",
  "Returned to maker": "fail",
  Approved: "info",
  Processing: "info",
  Partial: "gold",
  Completed: "ok",
};
type Tab = "All" | "Paid" | "Failed" | "Pending";
type Sort = "failed" | "name" | "amount";

/** ADM-19, ADM-20: payout batch detail with maker-checker approval and disbursement. */
export function PayoutBatchPage() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const { repos, clock } = useServices();
  const toast = useToast();
  const { session } = useAuth();
  const admin = session?.kind === "admin" ? session.admin : null;
  const adminName = admin?.name ?? "You";
  const isSuper = admin?.role === "SuperAdmin";

  /** The workflow links to this page with the config id; list links use the legacy batch lookup. */
  const interestConfig = searchParams.get("interestConfig");
  const yearParam = searchParams.get("year");
  const monthParam = searchParams.get("month");
  const yearFromId = Number(id?.match(/^PB-(\d{4})-/)?.[1]);
  const year = (yearParam ? Number(yearParam) : yearFromId) || undefined;
  const monthNames = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  const monthFromId = monthNames[Number(id?.match(/-(\d{2})$/)?.[1]) - 1];
  const month = monthParam ?? monthFromId;

  const [b, setB] = useState<PayoutBatch | null>(null);
  const [missing, setMissing] = useState(false);
  const [tab, setTab] = useState<Tab>("All");
  const [sort, setSort] = useState<Sort>("failed");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [approveOpen, setApproveOpen] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [manual, setManual] = useState<PayoutRow | null>(null);
  const [method, setMethod] = useState("Bank transfer");
  const [proof, setProof] = useState("");
  const [note, setNote] = useState("");
  const [failRow, setFailRow] = useState<PayoutRow | null>(null);
  const [failReason, setFailReason] = useState("");
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [bulkPaidOpen, setBulkPaidOpen] = useState(false);
  const [bulkFailedOpen, setBulkFailedOpen] = useState(false);

  const reload = async () => {
    if (!id) return;
    setB(
      interestConfig
        ? await repos.admin.getInterestPayouts(interestConfig, {
            id,
            ...(year ? { year } : {}),
            ...(month ? { month } : {}),
          })
        : await repos.admin.getPayoutBatch(id),
    );
  };
  useEffect(() => {
    reload().catch(() => setMissing(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repos, id, interestConfig, year, month]);

  const audit = (
    action: string,
    entity: string,
    change: string,
    category: AuditCategory = "Financial",
  ) =>
    admin
      ? repos.admin.logAudit({
          at: clock.now().toISOString(),
          actor: admin.name,
          role: admin.role === "SuperAdmin" ? "Super Admin" : "Administrator",
          action,
          entity,
          change,
          category,
        })
      : Promise.resolve();

  const act = async (
    fn: () => Promise<PayoutBatch>,
    done: string,
    after?: (nb: PayoutBatch) => void,
  ) => {
    setBusy(true);
    try {
      const nb = await fn();
      setB(nb);
      after?.(nb);
      toast(done);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const rows = useMemo(() => {
    if (!b) return [];
    const q = search.trim().toLowerCase();
    const list = b.rows.filter(
      (r) =>
        (tab === "All" ||
          (tab === "Paid"
            ? r.status === "Paid" || r.status === "Paid manually"
            : tab === "Failed"
              ? r.status === "Failed" || r.status === "Retrying"
              : r.status === "Pending")) &&
        (!q || `${r.memberName} ${r.memberId}`.toLowerCase().includes(q)),
    );
    const failFirst = (r: PayoutRow) =>
      r.status === "Failed" || r.status === "Retrying" ? 0 : 1;
    return [...list].sort((a, z) =>
      sort === "name"
        ? a.memberName.localeCompare(z.memberName)
        : sort === "amount"
          ? z.totalKobo - a.totalKobo
          : failFirst(a) - failFirst(z) || z.totalKobo - a.totalKobo,
    );
  }, [b, tab, sort, search]);

  if (missing || (!b && missing)) {
    return (
      <>
        <AdminPageHeader title="Batch not found" back={paths.admin.payouts} />
        <p className="p-8 text-mute">No payout batch with this ID.</p>
      </>
    );
  }
  if (!b)
    return (
      <>
        <AdminPageHeader title="Payout batch" back={paths.admin.payouts} />
        <div className="px-4 py-5 sm:px-8 sm:py-6">
          <LoadingScreen label="Loading payout batch…" />
        </div>
      </>
    );

  const failed = b.rows.filter((r) => r.status === "Failed").length;
  const normalizedMaker = (b.maker ?? "").trim().toLowerCase();
  const normalizedAdmin = adminName.trim().toLowerCase();
  const isMaker =
    Boolean(normalizedMaker) &&
    normalizedMaker !== "—" &&
    normalizedMaker === normalizedAdmin;
  /** ADM-19/20: A different Super Admin must approve or reject payout batches. */
  const canCheck = isSuper && !isMaker;
  const assertCanCheck = () => {
    if (!isSuper) throw new Error("Only a Super Admin can approve a batch.");
    if (isMaker) {
      throw new Error(
        "You can’t approve or reject a payout batch you created. A different Super Admin must approve it.",
      );
    }
  };
  const batchLabel =
    b.batchCode ??
    (b.id.startsWith("PB-") ? b.id : `PB-${b.year || new Date().getFullYear()}-12`);
  const configKey = interestConfig || b.interestConfigId || b.id;
  const count = (t: Tab) =>
    t === "All"
      ? b.rows.length
      : t === "Paid"
        ? b.rows.filter(
            (r) => r.status === "Paid" || r.status === "Paid manually",
          ).length
        : t === "Failed"
          ? b.rows.filter(
              (r) => r.status === "Failed" || r.status === "Retrying",
            ).length
          : b.rows.filter((r) => r.status === "Pending").length;

  const rowKeyOf = (r: PayoutRow) => r.id || r.memberId;
  const visibleKeys = rows.map(rowKeyOf);
  const selectedSet = new Set(selectedKeys);
  const selectedRows = b.rows.filter((r) => selectedSet.has(rowKeyOf(r)));
  const allVisibleSelected =
    visibleKeys.length > 0 && visibleKeys.every((k) => selectedSet.has(k));
  const toggleRow = (key: string) =>
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  const toggleAllVisible = () =>
    setSelectedKeys((prev) =>
      allVisibleSelected
        ? prev.filter((k) => !visibleKeys.includes(k))
        : Array.from(new Set([...prev, ...visibleKeys])),
    );

  const canMarkPaidSelected = selectedRows.filter(
    (r) => r.status === "Pending" || r.status === "Failed",
  );
  const canMarkFailedSelected = selectedRows.filter(
    (r) => r.status === "Pending",
  );
  const canRetrySelected = selectedRows.filter((r) => r.status === "Failed");

  const exportRowsCsv = (targetRows: PayoutRow[], suffix = "") => {
    downloadCsv(
      `${batchLabel}${suffix}.csv`,
      [
        "Member ID",
        "Name",
        "Savings",
        "Interest",
        "Payout",
        "Status",
        "Reason",
      ],
      targetRows.map((r) => [
        r.memberId,
        r.memberName,
        formatNaira(r.savingsKobo),
        formatNaira(r.interestKobo),
        formatNaira(r.totalKobo),
        r.status,
        r.reason ?? "—",
      ]),
    );
    toast(
      suffix
        ? `Exported ${targetRows.length} selected member${targetRows.length === 1 ? "" : "s"}.`
        : "Batch exported.",
    );
  };

  const exportCsv = () => exportRowsCsv(b.rows);

  const runBulkAction = async (
    targetRows: PayoutRow[],
    worker: (r: PayoutRow) => Promise<PayoutBatch>,
    doneLabel: string,
  ) => {
    if (!targetRows.length) return;
    setBusy(true);
    try {
      let latest = b;
      for (const r of targetRows) {
        latest = await worker(r);
      }
      setB(latest);
      setSelectedKeys([]);
      toast(doneLabel);
    } catch (e) {
      toast((e as Error).message);
      await reload().catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <AdminPageHeader
        title={`Payout batch ${batchLabel}`}
        sub={
          <span className="flex items-center gap-2">
            {b.month.includes(String(b.year))
              ? b.month
              : `${b.month} ${b.year}`.trim()}{" "}
            disbursement ·{" "}
            <Pill tone={BATCH_TONE[b.status]} icon={false}>
              {b.status}
            </Pill>
          </span>
        }
        back={paths.admin.payouts}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {b.status === "Awaiting approval" && canCheck && (
              <>
                <Button
                  size="sm"
                  onClick={() => {
                    setApproveOpen(true);
                    setReviewed(false);
                  }}
                >
                  Approve batch
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="text-fail"
                  onClick={() => {
                    setRejectOpen(true);
                    setReason("");
                  }}
                >
                  Reject
                </Button>
              </>
            )}
            {b.status === "Awaiting approval" && !canCheck && (
              <Pill tone="pending">Waiting for a Super Admin</Pill>
            )}
            {b.status === "Returned to maker" && !isSuper && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  act(
                    () =>
                      repos.admin.resubmitBatch(b.id, adminName).then((nb) => {
                        audit(
                          "Resubmitted payout batch",
                          b.id,
                          "Returned → Awaiting approval",
                        );
                        return nb;
                      }),
                    "Resubmitted for approval.",
                  )
                }
              >
                Resubmit for approval
              </Button>
            )}
            {b.status === "Approved" && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  act(
                    () => repos.admin.startDisbursement(configKey, adminName),
                    "Disbursement started.",
                  )
                }
              >
                Start disbursement
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              icon={<Download size={18} />}
              onClick={exportCsv}
            >
              Export
            </Button>
          </div>
        }
      />
      <div className="flex flex-col gap-5 px-4 py-5 sm:px-8 sm:py-6">
        {b.status === "Awaiting approval" && !canCheck && (
          <Banner tone="neutral">
            {isMaker
              ? "You created this payout batch. A different Super Admin must approve or reject it."
              : `Prepared by ${b.maker}. Only a different Super Admin can approve or reject this payout batch.`}
          </Banner>
        )}
        {b.status === "Returned to maker" && (
          <Banner tone="fail">
            Returned by {b.checker}: {b.returnReason}
          </Banner>
        )}
        {b.status === "Processing" && (
          <Banner tone="info">
            Disbursement in progress — mark transfers as paid or failed as they
            settle.
          </Banner>
        )}
        {b.status === "Partial" && (
          <Banner tone="warn">
            {failed} transfer{failed === 1 ? "" : "s"} failed. Retry them below,
            or mark as paid with proof.
          </Banner>
        )}

        <div className="grid gap-3.5 md:grid-cols-4">
          <Kpi
            label="Members in batch"
            value={b.count.toLocaleString()}
            note={`Sample of ${b.rows.length.toLocaleString()} shown`}
          />
          <Kpi label="Savings" value={formatNaira(b.savingsKobo)} />
          <Kpi label="Interest" value={formatNaira(b.interestKobo)} />
          <Kpi
            label="Total payout"
            value={formatNaira(b.savingsKobo + b.interestKobo)}
            note={
              b.status === "Completed"
                ? "All paid"
                : failed
                  ? `${failed} failed`
                  : undefined
            }
            tone={
              b.status === "Completed" ? "good" : failed ? "warn" : undefined
            }
          />
        </div>

        <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Chips<Tab>
                value={tab}
                onChange={setTab}
                options={[
                  { value: "All", label: `All ${count("All")}` },
                  { value: "Paid", label: `Paid ${count("Paid")}` },
                  { value: "Failed", label: `Failed ${count("Failed")}` },
                  { value: "Pending", label: `Pending ${count("Pending")}` },
                ]}
              />
              <div className="ml-auto flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                <label className="flex h-10 w-full sm:w-56 items-center gap-2 rounded-xl border-[1.5px] border-line bg-white px-3 text-mute focus-within:border-brand">
                  <Search size={16} />
                  <input
                    className="w-full bg-transparent text-sm font-semibold text-ink outline-none"
                    placeholder="Search member"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
                <Select
                  aria-label="Sort rows"
                  value={sort}
                  onChange={(e) => setSort(e.target.value as Sort)}
                  options={[
                    { value: "failed", label: "Failed first" },
                    { value: "name", label: "Name A–Z" },
                    { value: "amount", label: "Largest amount" },
                  ]}
                />
              </div>
            </div>
            {selectedRows.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-brand/25 bg-brand-tint/60 px-4 py-2.5">
                <span className="text-sm font-extrabold text-brand-dark">
                  {selectedRows.length} member
                  {selectedRows.length === 1 ? "" : "s"} selected
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<Download size={15} />}
                    onClick={() => exportRowsCsv(selectedRows, "-selected")}
                  >
                    Export selected
                  </Button>
                  {canRetrySelected.length > 0 && (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void runBulkAction(
                          canRetrySelected,
                          (r) =>
                            repos.admin.retryPayout(
                              configKey,
                              rowKeyOf(r),
                              adminName,
                            ),
                          `Retried ${canRetrySelected.length} failed transfer${canRetrySelected.length === 1 ? "" : "s"}.`,
                        )
                      }
                    >
                      Retry ({canRetrySelected.length})
                    </Button>
                  )}
                  {canMarkPaidSelected.length > 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => {
                        setMethod("Bank transfer");
                        setProof("");
                        setNote("");
                        setBulkPaidOpen(true);
                      }}
                    >
                      Mark paid ({canMarkPaidSelected.length})
                    </Button>
                  )}
                  {canMarkFailedSelected.length > 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-fail"
                      disabled={busy}
                      onClick={() => {
                        setFailReason("");
                        setBulkFailedOpen(true);
                      }}
                    >
                      Mark failed ({canMarkFailedSelected.length})
                    </Button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedKeys([])}
                    className="px-2 text-xs font-bold text-mute hover:text-ink"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}
            <DataTable<PayoutRow>
              rows={rows}
              rowKey={rowKeyOf}
              columns={[
                {
                  header: (
                    <input
                      type="checkbox"
                      aria-label="Select all visible members"
                      checked={allVisibleSelected}
                      onChange={toggleAllVisible}
                      className="size-4 cursor-pointer accent-brand"
                    />
                  ),
                  render: (r) => {
                    const key = rowKeyOf(r);
                    return (
                      <input
                        type="checkbox"
                        aria-label={`Select ${r.memberName}`}
                        checked={selectedSet.has(key)}
                        onChange={() => toggleRow(key)}
                        onClick={(e) => e.stopPropagation()}
                        className="size-4 cursor-pointer accent-brand"
                      />
                    );
                  },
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
                  header: "Savings",
                  align: "right",
                  render: (r) => formatNaira(r.savingsKobo),
                },
                {
                  header: "Interest",
                  align: "right",
                  render: (r) => formatNaira(r.interestKobo),
                },
                {
                  header: "Payout",
                  align: "right",
                  render: (r) => <b>{formatNaira(r.totalKobo)}</b>,
                },
                {
                  header: "Status",
                  render: (r) => (
                    <span className="flex flex-col items-start gap-1">
                      <Pill tone={ROW_TONE[r.status]} icon={false}>
                        {r.status}
                      </Pill>
                      {r.status === "Failed" && r.reason && (
                        <span className="text-xs font-semibold text-fail">
                          {r.reason}
                        </span>
                      )}
                      {r.proof && (
                        <span className="text-xs font-semibold text-mute">
                          {r.proof}
                        </span>
                      )}
                    </span>
                  ),
                },
                {
                  header: "Action",
                  render: (r) => {
                    const rowId = r.id || r.memberId;
                    if (r.status === "Failed") {
                      return (
                        <span className="flex flex-wrap gap-1.5">
                          <Button
                            size="sm"
                            disabled={busy}
                            onClick={() =>
                              act(
                                () =>
                                  repos.admin.retryPayout(
                                    configKey,
                                    rowId,
                                    adminName,
                                  ),
                                `Transfer to ${r.memberName} retried.`,
                              )
                            }
                          >
                            Retry
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setManual(r);
                              setMethod("Bank transfer");
                              setProof("");
                              setNote("");
                            }}
                          >
                            Mark paid
                          </Button>
                        </span>
                      );
                    }
                    if (r.status === "Pending") {
                      return (
                        <span className="flex flex-wrap gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setManual(r);
                              setMethod("Bank transfer");
                              setProof("");
                              setNote("");
                            }}
                          >
                            Mark paid
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-fail"
                            onClick={() => {
                              setFailRow(r);
                              setFailReason("");
                            }}
                          >
                            Mark failed
                          </Button>
                        </span>
                      );
                    }
                    return <span className="text-xs font-semibold text-mute">—</span>;
                  },
                },
              ]}
            />
          </div>
          <Card className="flex w-full shrink-0 flex-col gap-1 lg:w-80">
            <h2 className="mb-1 text-base font-extrabold">History</h2>
            {[...b.history].reverse().map(([at, ev, who], i) => (
              <div
                key={i}
                className="flex items-center gap-2.5 border-b border-line py-2.5 text-sm last:border-b-0"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-tint text-brand-dark">
                  <Check size={14} />
                </span>
                <span className="flex-1 font-semibold">
                  {ev}
                  <span className="block text-xs font-semibold text-mute">
                    {who} · {at.slice(0, 16).replace("T", " ")}
                  </span>
                </span>
              </div>
            ))}
          </Card>
        </div>
        <p className="text-[13px] font-semibold text-mute">
          Interest approved in{" "}
          <Link
            to={paths.admin.interestConfig(
              interestConfig || b.interestConfigId || b.year,
            )}
            className="font-bold text-brand underline underline-offset-2"
          >
            savings year {b.year}
          </Link>
        </p>
      </div>

      <Modal
        open={approveOpen}
        title={`Approve batch ${batchLabel}`}
        onClose={() => setApproveOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setApproveOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!reviewed || busy || !canCheck}
              title={
                !canCheck
                  ? isMaker
                    ? "You can’t approve a payout batch you created"
                    : "Only a different Super Admin can approve this batch"
                  : reviewed
                    ? undefined
                    : "Tick the review box first"
              }
              onClick={() =>
                act(
                  () => {
                    assertCanCheck();
                    return repos.admin
                      .decideBatch(configKey, "Approved", {
                        by: adminName,
                        role: admin?.role,
                      })
                      .then((nb) => {
                        audit(
                          "Approved payout batch",
                          batchLabel,
                          `${formatNaira(b.savingsKobo + b.interestKobo)} · ${b.count} members`,
                        );
                        return nb;
                      });
                  },
                  "Batch approved and disbursement started.",
                  () => setApproveOpen(false),
                )
              }
            >
              Approve
            </Button>
          </>
        }
      >
        <p className="leading-relaxed text-[#474252]">
          {formatNaira(b.savingsKobo + b.interestKobo)} to{" "}
          {b.count.toLocaleString()} members. Prepared by {b.maker}.
        </p>
        <Checkbox checked={reviewed} onChange={setReviewed}>
          I’ve reviewed the batch totals and member rows.
        </Checkbox>
      </Modal>

      <Modal
        open={rejectOpen}
        title="Return batch to maker"
        onClose={() => setRejectOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setRejectOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={!reason.trim() || busy || !canCheck}
              onClick={() =>
                act(
                  () => {
                    assertCanCheck();
                    return repos.admin
                      .decideBatch(configKey, "Returned", {
                        by: adminName,
                        role: admin?.role,
                        reason,
                      })
                      .then((nb) => {
                        audit("Returned payout batch", batchLabel, reason);
                        return nb;
                      });
                  },
                  `Batch returned to ${b.maker}.`,
                  () => {
                    setRejectOpen(false);
                    setReason("");
                  },
                )
              }
            >
              Return to maker
            </Button>
          </>
        }
      >
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          Reason (sent to the maker)
          <textarea
            rows={4}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Required"
            className="w-full rounded-input border-[1.5px] border-line bg-white p-3.5 text-[15px] font-semibold outline-none focus:border-brand"
          />
        </label>
      </Modal>

      <Modal
        open={!!manual}
        title={`Mark ${manual?.memberName} as paid`}
        onClose={() => setManual(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setManual(null)}>
              Cancel
            </Button>
            <Button
              disabled={(!proof.trim() && !note.trim()) || busy}
              onClick={() =>
                manual &&
                act(
                  () =>
                    repos.admin
                      .markPayoutPaid(
                        configKey,
                        manual.id || manual.memberId,
                        {
                          method,
                          proof: proof.trim() || note.trim(),
                          note: note.trim() || proof.trim(),
                          by: adminName,
                        },
                      )
                      .then((nb) => {
                        audit(
                          "Marked payout as paid manually",
                          manual.reference || manual.memberId,
                          `${method} · ${proof || note}`,
                        );
                        return nb;
                      }),
                  `${manual.memberName} marked as paid.`,
                  () => setManual(null),
                )
              }
            >
              Confirm
            </Button>
          </>
        }
      >
        {manual && (
          <>
            <Card tone="soft">
              <p className="text-sm font-semibold">
                {formatNaira(manual.totalKobo)}
                {manual.reason ? ` · failed because: ${manual.reason}` : ""}
              </p>
            </Card>
            <SelectField
              label="Method"
              options={[
                "Bank transfer",
                "Cheque",
                "Cash (with signed receipt)",
              ]}
              value={method}
              onChange={(e) => setMethod(e.target.value)}
            />
            <label className="flex flex-col gap-1.5 text-sm font-bold">
              Proof reference (e.g. TRF2026101500123456)
              <input
                type="text"
                value={proof}
                onChange={(e) => setProof(e.target.value)}
                placeholder="Enter transfer reference or upload receipt below"
                className="h-12 w-full rounded-input border-[1.5px] border-line bg-white px-3.5 text-[15px] font-semibold outline-none focus:border-brand"
              />
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 rounded-input border-[1.5px] border-dashed border-line bg-white px-3.5 py-3 text-sm font-semibold text-mute">
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                className="hidden"
                onChange={(e) =>
                  setProof(e.target.files?.[0]?.name ?? proof)
                }
              />
              {proof ? (
                <b className="text-ink">{proof}</b>
              ) : (
                "Or upload proof (PDF, JPG or PNG)"
              )}
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-bold">
              Note
              <textarea
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Optional note for the audit log"
                className="w-full rounded-input border-[1.5px] border-line bg-white p-3.5 text-[15px] font-semibold outline-none focus:border-brand"
              />
            </label>
          </>
        )}
      </Modal>

      <Modal
        open={!!failRow}
        title={`Mark ${failRow?.memberName} payout as failed`}
        onClose={() => setFailRow(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setFailRow(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={!failReason.trim() || busy}
              onClick={() =>
                failRow &&
                act(
                  () =>
                    repos.admin.markPayoutFailed(
                      configKey,
                      failRow.id || failRow.memberId,
                      {
                        reason: failReason.trim(),
                        by: adminName,
                      },
                    ),
                  `${failRow.memberName} marked as failed.`,
                  () => {
                    setFailRow(null);
                    setFailReason("");
                  },
                )
              }
            >
              Mark as failed
            </Button>
          </>
        }
      >
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          Failure reason
          <textarea
            rows={3}
            value={failReason}
            onChange={(e) => setFailReason(e.target.value)}
            placeholder="e.g. Beneficiary account closed"
            className="w-full rounded-input border-[1.5px] border-line bg-white p-3.5 text-[15px] font-semibold outline-none focus:border-brand"
          />
        </label>
      </Modal>
      <Modal
        open={bulkPaidOpen}
        title={`Mark ${canMarkPaidSelected.length} selected payout${canMarkPaidSelected.length === 1 ? "" : "s"} as paid`}
        onClose={() => setBulkPaidOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setBulkPaidOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={(!proof.trim() && !note.trim()) || busy}
              onClick={() => {
                setBulkPaidOpen(false);
                void runBulkAction(
                  canMarkPaidSelected,
                  (r) =>
                    repos.admin.markPayoutPaid(configKey, rowKeyOf(r), {
                      method,
                      proof: proof.trim() || note.trim(),
                      note: note.trim() || proof.trim(),
                      by: adminName,
                    }),
                  `Marked ${canMarkPaidSelected.length} member${canMarkPaidSelected.length === 1 ? "" : "s"} as paid.`,
                );
              }}
            >
              Confirm
            </Button>
          </>
        }
      >
        <p className="text-sm font-semibold text-mute">
          This will mark {canMarkPaidSelected.length} selected member payout
          {canMarkPaidSelected.length === 1 ? "" : "s"} as paid using the
          reference below.
        </p>
        <SelectField
          label="Transfer method"
          value={method}
          onChange={(e) => setMethod(e.target.value)}
          options={["Bank transfer", "Paystack manual", "Other"]}
        />
        <TextField
          label="Transfer reference / proof"
          value={proof}
          onChange={(e) => setProof(e.target.value)}
          placeholder="e.g. TRF20261201001"
        />
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          Note
          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional note"
            className="w-full rounded-input border-[1.5px] border-line bg-white p-3.5 text-[15px] font-semibold outline-none focus:border-brand"
          />
        </label>
      </Modal>

      <Modal
        open={bulkFailedOpen}
        title={`Mark ${canMarkFailedSelected.length} selected payout${canMarkFailedSelected.length === 1 ? "" : "s"} as failed`}
        onClose={() => setBulkFailedOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setBulkFailedOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={!failReason.trim() || busy}
              onClick={() => {
                setBulkFailedOpen(false);
                void runBulkAction(
                  canMarkFailedSelected,
                  (r) =>
                    repos.admin.markPayoutFailed(configKey, rowKeyOf(r), {
                      reason: failReason.trim(),
                      by: adminName,
                    }),
                  `Marked ${canMarkFailedSelected.length} member${canMarkFailedSelected.length === 1 ? "" : "s"} as failed.`,
                );
              }}
            >
              Mark as failed
            </Button>
          </>
        }
      >
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          Failure reason
          <textarea
            rows={3}
            value={failReason}
            onChange={(e) => setFailReason(e.target.value)}
            placeholder="e.g. Beneficiary account closed"
            className="w-full rounded-input border-[1.5px] border-line bg-white p-3.5 text-[15px] font-semibold outline-none focus:border-brand"
          />
        </label>
      </Modal>
    </>
  );
}
