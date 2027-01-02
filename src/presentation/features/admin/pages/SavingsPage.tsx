import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Download, Landmark, Search, ShieldCheck } from "lucide-react";
import type {
  AdminSavingsDashboard,
  AdminSavingsMember,
} from "@/domain/entities";
import type { ContributionExtremes } from "@/domain/repositories";
import { formatNaira, MONTHS, MONTHS_SHORT, recentYears } from "@/domain/rules";
import { useServices } from "../../../contexts/ServicesContext";
import { useToast } from "../../../contexts/ToastContext";
import { useAuth } from "../../../contexts/AuthContext";
import {
  Banner,
  Button,
  Card,
  Chips,
  DataTable,
  Kpi,
  LoadingScreen,
  LoadingSpinner,
  Pill,
  SelectField,
} from "../../../design-system";
import { hasStartedYear, isMonthClosed, savingsStatusMeta } from "../memberYear";
import { AdminPageHeader } from "../../../layouts/AdminLayout";
import { paths } from "../../../routes/paths";
import { downloadCsv } from "../../../utils/csv";

type Tab = "saving" | "up_to_date" | "due" | "late" | "not_started";

/** ADM-13: savings dashboard with the prototype's monthly bars and member table. */
export function AdminSavingsPage() {
  const { repos, clock } = useServices();
  const toast = useToast();
  const { session } = useAuth();
  const navigate = useNavigate();
  const yearOptions = recentYears(clock.now());
  const [year, setYear] = useState(yearOptions[0]);
  const yearClosed = Number(year) < clock.now().getFullYear();
  const [tab, setTab] = useState<Tab>("saving");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<AdminSavingsDashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pendingBankCount, setPendingBankCount] = useState(0);
  const [extremes, setExtremes] = useState<ContributionExtremes | null>(null);

  useEffect(() => {
    if (!repos.admin.getContributionExtremes) return;
    let live = true;
    void repos.admin
      .getContributionExtremes(Number(year))
      .then((res) => {
        if (live) setExtremes(res);
      })
      .catch(() => {
        if (live) setExtremes(null);
      });
    return () => {
      live = false;
    };
  }, [repos, year, attempt]);

  useEffect(() => {
    if (!repos.admin.listBankTransfers) return;
    let live = true;
    void repos.admin
      .listBankTransfers({ status: "awaiting_approval", per_page: 1 })
      .then((res) => {
        if (!live) return;
        const count =
          typeof res.meta.counts?.awaiting_approval === "number"
            ? res.meta.counts.awaiting_approval
            : res.meta.total;
        setPendingBankCount(count);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [repos]);
  /** Table refreshes on every fetch; the chart only reloads on initial/year change. */
  const [loading, setLoading] = useState(true);
  const [chartLoading, setChartLoading] = useState(true);
  const lastFetchedYear = useRef<number | null>(null);

  /** The API returns every member in one list, so tabs and search filter it here. */
  const query = useMemo(() => ({ year: Number(year), search: "" }), [year]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    // Only a new year (or the first load) invalidates the monthly bars; status
    // and search only change the member table, so keep the chart visible.
    if (lastFetchedYear.current !== query.year) setChartLoading(true);
    const timer = window.setTimeout(() => {
      repos.admin
        .getSavingsDashboard(query)
        .then((d) => {
          if (live) {
            setData(d);
            setError(null);
            lastFetchedYear.current = query.year;
          }
        })
        .catch((e) => {
          if (live) {
            const msg =
              e instanceof Error && e.message
                ? e.message
                : "Could not load savings data. Please check your connection and try again.";
            setError(msg);
            toast(msg);
          }
        })
        .finally(() => {
          if (live) {
            setLoading(false);
            setChartLoading(false);
          }
        });
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [repos, query, toast, attempt]);

  const defaultFocusMonth = Math.min(11, clock.now().getMonth() + 1);
  const focusMonth = data?.focus_month ?? defaultFocusMonth;
  const focusName = MONTHS[focusMonth - 1] ?? MONTHS[defaultFocusMonth - 1];
  const nextName = MONTHS_SHORT[focusMonth % 12] ?? MONTHS_SHORT[defaultFocusMonth % 12];
  const chart = data?.monthly_chart ?? [];
  const monthClosed = isMonthClosed(Number(year), focusMonth, clock.now());
  const everyone = data?.members ?? [];
  const started = everyone.filter(hasStartedYear);
  const notStarted = everyone.filter((m) => !hasStartedYear(m));
  const withStatus = (status: AdminSavingsMember["focus_month_status"]) =>
    started.filter((m) => m.focus_month_status === status);
  const lists: Record<Tab, AdminSavingsMember[]> = {
    saving: started,
    up_to_date: withStatus("up_to_date"),
    due: withStatus("due"),
    late: withStatus("late"),
    not_started: notStarted,
  };
  const tabOptions: { value: Tab; label: string }[] = (
    [
      ["saving", yearClosed ? `Saved in ${year}` : `Saving in ${year}`],
      // The month tabs only make sense while the year is running.
      ...(yearClosed
        ? []
        : ([["up_to_date", "Up to date"], ["due", "Due"], ["late", "Late"]] as [Tab, string][])),
      ["not_started", yearClosed ? "No savings" : "Not started"],
    ] as [Tab, string][]
  ).map(([value, label]) => ({ value, label: `${label} ${lists[value].length}` }));
  const activeTab = tabOptions.some((t) => t.value === tab) ? tab : "saving";
  const term = search.trim().toLowerCase();
  const members = lists[activeTab].filter((m) =>
    `${m.name} ${m.member_id}`.toLowerCase().includes(term),
  );
  const fullYear = started.filter((m) => m.months_saved >= m.total_months).length;
  const maxCount = data?.summary.member_count || 1;

  const exportCsv = async () => {
    downloadCsv(
      `iwh-savings-${year}.csv`,
      ["Member ID", "Name", "Monthly target", "Months saved", "Saved", ...(yearClosed ? [] : [focusName]), "Interest"],
      members.map((m) => [
        m.member_id,
        m.name,
        m.monthly_target == null ? "Not set" : formatNaira(m.monthly_target),
        `${m.months_saved} of ${m.total_months}`,
        formatNaira(m.total_saved),
        ...(yearClosed ? [] : [savingsStatusMeta(m.focus_month_status, monthClosed).label]),
        m.interest_eligible == null
          ? "Not calculated"
          : m.interest_eligible
            ? "Eligible"
            : "Forfeited",
      ]),
    );
    if (session?.kind === "admin") {
      await repos.admin.logAudit({
        at: clock.now().toISOString(),
        actor: session.admin.name,
        role: session.admin.role === "SuperAdmin" ? "Super Admin" : "Administrator",
        action: "Exported savings list",
        entity: `Savings ${year}`,
        change: `CSV, ${members.length} rows`,
        category: "Access",
      });
    }
    toast("Savings exported.");
  };

  return (
    <>
      <AdminPageHeader
        title="Savings"
        sub={`Monthly savings across members · ${year}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-full sm:w-40">
              <SelectField aria-label="Savings year" options={yearOptions} value={year} onChange={(e) => setYear(e.target.value)} />
            </div>
            <Button variant="outline" size="md" icon={<Download size={18} />} onClick={exportCsv}>Export</Button>
          </div>
        }
      />
      <div className="flex flex-col gap-3.5 px-4 py-5 sm:px-8 sm:py-6">
        {pendingBankCount > 0 && (
          <Banner tone="warn" icon={<Landmark size={18} />}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <b>
                  {pendingBankCount} bank transfer contribution
                  {pendingBankCount === 1 ? "" : "s"}
                </b>{" "}
                awaiting bank confirmation.
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  navigate(`${paths.admin.transactions}?view=bank-transfers`)
                }
              >
                Review bank transfers
              </Button>
            </div>
          </Banner>
        )}
        {error && !data && !loading ? (
          <Card className="mx-auto flex max-w-xl flex-col items-start gap-3 p-6">
            <b className="text-base text-ink">We couldn’t load savings data</b>
            <p className="text-sm font-semibold text-mute">{error}</p>
            <Button size="md" onClick={() => setAttempt((a) => a + 1)}>
              Try again
            </Button>
          </Card>
        ) : (
          <>
            {error && (
              <Banner tone="fail">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{error}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setAttempt((a) => a + 1)}
                  >
                    Try again
                  </Button>
                </div>
              </Banner>
            )}
            <div className="grid gap-3.5 md:grid-cols-4">
          <Kpi
            label="Total saved"
            value={formatNaira(data?.summary.total_saved ?? 0)}
            note={`${started.length} member${started.length === 1 ? "" : "s"}`}
          />
          {yearClosed ? (
            <>
              <Kpi label="Saved every month" value={fullYear} note="All 11 months" tone="good" />
              <Kpi label="Saved some months" value={started.length - fullYear} note="Fewer than 11 months" />
              <Kpi label="No savings" value={notStarted.length} note={`Active members with nothing in ${year}`} />
            </>
          ) : (
            <>
              <Kpi
                label="Up to date"
                value={lists.up_to_date.length}
                note={`Paid ${focusName}`}
                tone="good"
              />
              <Kpi
                label="Months locked early"
                value={data?.summary.locked_early ?? 0}
                note="200%–500% of baseline"
              />
              <Kpi
                label="Not started"
                value={notStarted.length}
                note={`No savings yet in ${year}`}
                tone={notStarted.length ? "warn" : undefined}
              />
            </>
          )}
        </div>

        {(extremes?.minimum || extremes?.maximum) && (
          <div className="grid gap-3.5 sm:grid-cols-2">
            <Kpi
              label={`Lowest member savings · ${year}`}
              value={
                extremes?.minimum
                  ? formatNaira(extremes.minimum.amountKobo)
                  : "—"
              }
              note={
                extremes?.minimum?.memberName
                  ? `${extremes.minimum.memberName}${extremes.minimum.memberId ? ` (${extremes.minimum.memberId})` : ""}`
                  : "Lowest confirmed total for the year"
              }
            />
            <Kpi
              label={`Highest member savings · ${year}`}
              value={
                extremes?.maximum
                  ? formatNaira(extremes.maximum.amountKobo)
                  : "—"
              }
              note={
                extremes?.maximum?.memberName
                  ? `${extremes.maximum.memberName}${extremes.maximum.memberId ? ` (${extremes.maximum.memberId})` : ""}`
                  : "Highest confirmed total for the year"
              }
              tone="good"
            />
          </div>
        )}

        <Card className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-extrabold">Members who have saved each month</h2>
            <p className="text-[13px] font-semibold text-mute">
              {yearClosed
                ? `All ${year} months are closed`
                : `${focusName} in gold: open until 5 ${nextName}`}
            </p>
          </div>
          {chartLoading ? (
            <div className="flex h-40 flex-col items-center justify-center gap-2" role="status" aria-live="polite">
              <LoadingSpinner size="sm" />
              <p className="text-sm font-semibold text-mute">Loading savings…</p>
            </div>
          ) : !data ? (
            <div className="flex h-40 flex-col items-center justify-center gap-2 text-center">
              <p className="text-sm font-semibold text-mute">
                {error || "Monthly savings chart is unavailable right now."}
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setAttempt((a) => a + 1)}
              >
                Try again
              </Button>
            </div>
          ) : (
            <div className="flex h-40 items-end gap-1.5 sm:gap-2.5">
              {chart.map((m) => {
                // The API's "late" months closed below the minimum, so they don't count as saved.
                const count = m.up_to_date + m.paid;
                return (
                  <div key={m.month} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                    <span className="text-[11px] font-bold text-mute">{count}</span>
                    <div
                      className="w-full rounded-lg"
                      style={{
                        height: `${Math.max(4, (count / maxCount) * 120)}px`,
                        background:
                          !yearClosed && m.month === focusMonth
                            ? "#f2a93b"
                            : yearClosed || m.month < focusMonth
                              ? "#0e7a5c"
                              : "#e7e3ec",
                      }}
                    />
                    <span className="text-[11px] font-semibold text-mute">
                      {MONTHS_SHORT[m.month - 1] ?? m.month}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <div className="flex flex-wrap items-center gap-2">
          <Chips<Tab> value={activeTab} onChange={setTab} options={tabOptions} />
          <label className="flex h-10.5 w-full items-center gap-2 rounded-xl border-[1.5px] border-line bg-white px-3 text-mute focus-within:border-brand sm:ml-auto sm:w-72">
            <Search size={18} />
            <input
              className="w-full bg-transparent text-sm font-semibold text-ink outline-none"
              placeholder="Search member"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        </div>

        {loading ? (
          <LoadingScreen label="Loading members…" />
        ) : (
          <DataTable<AdminSavingsMember>
            rows={members}
            rowKey={(r) => r.id || r.member_id}
            onRowClick={(r) => navigate(paths.admin.member(r.id || r.member_id))}
            columns={[
              {
                header: "Member",
                render: (r) => (
                  <span className="flex flex-col">
                    <b>{r.name}</b>
                    <span className="font-mono text-xs text-mute">{r.member_id}</span>
                  </span>
                ),
              },
              {
                header: "Monthly target",
                align: "right",
                render: (r) =>
                  r.monthly_target == null ? "Not set" : formatNaira(r.monthly_target),
              },
              {
                header: "Months saved",
                align: "right",
                render: (r) => `${r.months_saved} of ${r.total_months}`,
              },
              {
                header: "Saved",
                align: "right",
                render: (r) => <b>{formatNaira(r.total_saved)}</b>,
              },
              // The API always reports January for past years, so the month is hidden there.
              ...(yearClosed
                ? []
                : [
                    {
                      header: focusName,
                      render: (r: AdminSavingsMember) => {
                        const meta = savingsStatusMeta(r.focus_month_status, monthClosed);
                        return <Pill tone={meta.tone}>{meta.label}</Pill>;
                      },
                    },
                  ]),
              {
                header: "Interest",
                render: (r) =>
                  r.interest_eligible == null ? (
                    <Pill tone="mute" icon={false}>Not calculated</Pill>
                  ) : r.interest_eligible ? (
                    <Pill tone="ok" icon={<ShieldCheck size={12} />}>Eligible</Pill>
                  ) : (
                    <Pill tone="fail">Forfeited</Pill>
                  ),
              },
            ]}
            empty="No members match these filters"
          />
        )}
          </>
        )}
      </div>
    </>
  );
}
