import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import {
  Ban,
  Check,
  CreditCard,
  Landmark,
  LoaderCircle,
  Search,
  Shield,
  User,
  Users,
  Wallet,
} from "lucide-react";
import {
  getPaymentChannels,
  savePaymentChannels,
  type PaymentChannelsConfig,
} from "@/data/demo/paymentChannels";
import type {
  AdminListItem,
  AdminRoleDefinition,
  MonthIndex,
  NotificationSettings,
  RuleChangeRequest,
} from "@/domain/entities";
import { MONTHS, formatNaira, naira } from "@/domain/rules";
import type {
  CompanyBankAccount,
  NumericSavingsRule,
  SavingsRuleChangeInput,
  SavingsRuleCode,
} from "@/domain/repositories";
import { useServices } from "../../../contexts/ServicesContext";
import { useToast } from "../../../contexts/ToastContext";
import { useAuth } from "../../../contexts/AuthContext";
import {
  Banner,
  Button,
  Card,
  Chips,
  DataTable,
  EmptyState,
  LoadingScreen,
  Modal,
  OpenDecisionTag,
  Pill,
  Select,
  SelectField,
  Switch,
  TextField,
} from "../../../design-system";
import { AdminPageHeader } from "../../../layouts/AdminLayout";

type Tab =
  | "roles"
  | "platform"
  | "bank"
  | "admins"
  | "notifications"
  | "ruleRequests";

/** Groups permission codes by their namespace, in the order used by the API. */
const PERMISSION_NAMESPACES = [
  "announcements",
  "audit-logs",
  "interest",
  "members",
  "notification-settings",
  "notifications",
  "payout-account",
  "profile",
  "reports",
  "roles",
  "savings-settings",
  "savings",
  "staff",
  "testimonials",
  "transactions",
  "wallet",
] as const;

const NAMESPACE_LABELS: Record<string, string> = {
  announcements: "Announcements",
  "audit-logs": "Audit log",
  interest: "Interest",
  members: "Members",
  "notification-settings": "Notification settings",
  notifications: "Notifications",
  "payout-account": "Payout account",
  profile: "Profile",
  reports: "Reports",
  roles: "Roles",
  "savings-settings": "Savings settings",
  savings: "Savings",
  staff: "Staff",
  testimonials: "Testimonials",
  transactions: "Transactions",
  wallet: "Wallet",
};

/** User-friendly captions for known permission codes. */
const PERMISSION_CAPTIONS: Record<string, string> = {
  "announcements:delete": "Delete Announcements",
  "announcements:view-any": "View All Announcements",
  "audit-logs:view-any": "View All Audit Logs",
  "interest:approve": "Approve Interest",
  "interest:configure": "Configure Interest",
  "interest:disburse": "Disburse Interest",
  "members:approve": "Approve Members",
  "members:reject": "Reject Members",
  "members:suspend": "Suspend Members",
  "members:view": "View Members",
  "members:view-any": "View All Members",
  "notification-settings:update": "Update Notification Settings",
  "notification-settings:view": "View Notification Settings",
  "notifications:announce": "Make Announcements",
  "notifications:manage-own": "Manage Own Notifications",
  "notifications:view-own": "View Own Notifications",
  "payout-account:approve-change": "Approve Payout Account Changes",
  "payout-account:reject-change": "Reject Payout Account Changes",
  "payout-account:request-change": "Request Payout Account Changes",
  "payout-account:setup": "Set Up Payout Account",
  "payout-account:verify": "Verify Payout Account",
  "payout-account:view-any": "View All Payout Accounts",
  "payout-account:view-own": "View Own Payout Account",
  "profile:change-password": "Change Password",
  "profile:update": "Update Profile",
  "reports:view-any": "View All Reports",
  "roles:manage-permissions": "Manage Role Permissions",
  "savings-settings:approve": "Approve Savings Settings Changes",
  "savings-settings:request-change": "Request Savings Settings Changes",
  "savings-settings:view": "View Global Savings Settings",
  "savings:contribute": "Make Savings Contributions",
  "savings:lock-month": "Lock Savings Month",
  "savings:set-target": "Set Savings Target",
  "savings:view-any": "View All Members' Savings",
  "savings:view-own": "View Own Savings",
  "staff:assign-role": "Assign Staff Roles",
  "staff:create": "Create Staff Accounts",
  "staff:view-any": "View All Staff",
  "testimonials:create": "Create Testimonials",
  "testimonials:delete": "Delete Testimonials",
  "testimonials:publish": "Publish Testimonials",
  "testimonials:update": "Update Testimonials",
  "testimonials:view-any": "View All Testimonials",
  "transactions:view-any": "View All Transactions",
  "wallet:fund": "Fund Wallet",
  "wallet:manage-withdrawals": "Manage Withdrawals",
  "wallet:view": "View Wallet",
  "wallet:withdraw": "Withdraw from Wallet",
};

const roleKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Groups the union of both roles' server-provided permission codes. */
function groupPermissions(permissions: string[]): [string, string[]][] {
  const grouped = new Map<string, string[]>();
  for (const permission of permissions) {
    const namespace = permission.split(":")[0];
    grouped.set(namespace, [...(grouped.get(namespace) ?? []), permission]);
  }
  const ordered = PERMISSION_NAMESPACES.filter((namespace) =>
    grouped.has(namespace),
  ).map(
    (namespace) =>
      [NAMESPACE_LABELS[namespace], grouped.get(namespace)!.sort()] as [
        string,
        string[],
      ],
  );
  const extras = [...grouped.keys()]
    .filter(
      (namespace) =>
        !(PERMISSION_NAMESPACES as readonly string[]).includes(namespace),
    )
    .map(
      (namespace) =>
        [namespace, grouped.get(namespace)!.sort()] as [string, string[]],
    );
  return [...ordered, ...extras];
}

const RULE_OPTIONS: { value: SavingsRuleCode; label: string }[] = [
  { value: "minimum_per_payment", label: "Minimum per payment" },
  {
    value: "mid_year_joining_cutoff",
    label: "Mid-year joining cut-off",
  },
  { value: "payout_date", label: "Payout date" },
  {
    value: "platform_charge_per_payment",
    label: "Platform charge per payment",
  },
];

const isNumericRule = (rule: SavingsRuleCode): rule is NumericSavingsRule =>
  rule === "minimum_per_payment" || rule === "platform_charge_per_payment";

/** ADM-24 to ADM-27: roles, platform settings, admin users and notifications. */
export function SettingsPage() {
  const { repos } = useServices();
  const toast = useToast();
  const { session } = useAuth();
  const admin = session?.kind === "admin" ? session.admin : null;
  const sup = admin?.role === "SuperAdmin";
  const actor = admin?.name ?? "You";

  const [tab, setTab] = useState<Tab>("roles");
  const [busy, setBusy] = useState(false);
  const [roles, setRoles] = useState<AdminRoleDefinition[]>([]);
  const [rolesLoading, setRolesLoading] = useState(true);
  const [tabDirty, setTabDirty] = useState(false);
  const [pendingTab, setPendingTab] = useState<Tab | null>(null);
  const saveCurrentTabRef = useRef<(() => Promise<boolean>) | null>(null);

  const handleDirtyState = useCallback(
    (dirty: boolean, saveFn: (() => Promise<boolean>) | null) => {
      setTabDirty(dirty);
      saveCurrentTabRef.current = saveFn;
    },
    [],
  );

  const requestTabChange = (nextTab: Tab) => {
    if (nextTab === tab) return;
    if (tabDirty) {
      setPendingTab(nextTab);
      return;
    }
    setTab(nextTab);
  };

  useEffect(() => {
    if (!tabDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [tabDirty]);

  useEffect(() => {
    if (!sup && tab === "ruleRequests") setTab("roles");
  }, [sup, tab]);

  useEffect(() => {
    let live = true;
    setRolesLoading(true);
    repos.admin
      .listRoles()
      .then((definitions) => {
        if (live) setRoles(definitions);
      })
      .catch((error: unknown) => {
        if (live) toast((error as Error).message);
      })
      .finally(() => {
        if (live) setRolesLoading(false);
      });
    return () => {
      live = false;
    };
  }, [repos, toast]);

  const adminPermissions = new Set(
    roles.find((role) =>
      ["admin", "administrator"].includes(roleKey(role.name)),
    )?.permissions ?? [],
  );
  const superPermissions = new Set(
    roles.find((role) => roleKey(role.name) === "superadmin")?.permissions ??
      [],
  );
  const permissionGroups = groupPermissions([
    ...new Set([...adminPermissions, ...superPermissions]),
  ]);

  return (
    <>
      <AdminPageHeader
        title="Settings"
        sub="Roles, platform settings, admin users, notifications and rule change requests"
      />
      <div className="flex flex-col gap-5 px-4 py-5 sm:px-8 sm:py-6">
        <Chips<Tab>
          variant="underline"
          value={tab}
          onChange={requestTabChange}
          options={[
            { value: "roles", label: "Roles and permissions" },
            { value: "platform", label: "Platform settings" },
            { value: "bank", label: "Payments & bank" },
            { value: "admins", label: "Admin users" },
            { value: "notifications", label: "Notifications" },
            ...(sup
              ? [
                  {
                    value: "ruleRequests" as const,
                    label: "Rule change requests",
                  },
                ]
              : []),
          ]}
        />

        {tab === "roles" && (
          <>
            <div className="grid gap-3.5 md:grid-cols-3">
              {[
                {
                  icon: <User size={20} />,
                  title: "Member",
                  note: "Uses the member portal: saves, pays, sees own records and payout.",
                },
                {
                  icon: <Users size={20} />,
                  title: "Administrator",
                  note: "Maker. Runs daily operations, prepares interest and payout batches. Can’t approve their own work.",
                },
                {
                  icon: <Shield size={20} />,
                  title: "Super Admin",
                  note: "Checker. Approves interest and payouts, manages admin users and roles.",
                },
              ].map(({ icon, title, note }) => (
                <Card key={title} className="flex flex-col gap-2">
                  <span className="flex size-10 items-center justify-center rounded-xl bg-brand-tint text-brand">
                    {icon}
                  </span>
                  <b className="text-base font-extrabold">{title}</b>
                  <span className="text-xs leading-relaxed text-mute">
                    {note}
                  </span>
                </Card>
              ))}
            </div>
            {rolesLoading ? (
              <LoadingScreen label="Loading roles and permissions…" />
            ) : (
              <div className="max-w-full overflow-x-auto rounded-2xl border border-line bg-white [-webkit-overflow-scrolling:touch]">
                <table className="w-full min-w-140 border-collapse text-sm">
                  <thead>
                    <tr>
                      {["Permission", "Administrator", "Super Admin"].map(
                        (h) => (
                          <th
                            key={h}
                            className="whitespace-nowrap border-b border-line bg-soft px-3.5 py-2.5 text-left text-xs font-bold text-mute"
                          >
                            {h}
                          </th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {permissionGroups.length === 0 && (
                      <tr>
                        <td
                          colSpan={3}
                          className="px-3.5 py-6 text-center text-sm font-semibold text-mute"
                        >
                          No permissions were returned by the server.
                        </td>
                      </tr>
                    )}
                    {permissionGroups.map(([group, permissions]) => (
                      <Fragment key={group}>
                        <tr className="bg-soft">
                          <td
                            colSpan={3}
                            className="border-b border-line px-3.5 py-2.5 text-xs font-extrabold text-ink"
                          >
                            {group}
                          </td>
                        </tr>
                        {permissions.map((permission) => (
                          <tr
                            key={permission}
                            className="border-b border-line last:border-b-0"
                          >
                            <td className="px-3.5 py-3 pl-7 text-xs">
                              <span
                                className={
                                  PERMISSION_CAPTIONS[permission]
                                    ? "font-semibold"
                                    : "font-mono"
                                }
                              >
                                {PERMISSION_CAPTIONS[permission] ?? permission}
                              </span>
                            </td>
                            {[adminPermissions, superPermissions].map(
                              (granted, i) => (
                                <td key={i} className="px-3.5 py-3">
                                  <Pill
                                    tone={
                                      granted.has(permission) ? "ok" : "mute"
                                    }
                                    icon={
                                      granted.has(permission) ? undefined : (
                                        <Ban size={12} />
                                      )
                                    }
                                  >
                                    {granted.has(permission)
                                      ? "Granted"
                                      : "No access"}
                                  </Pill>
                                </td>
                              ),
                            )}
                          </tr>
                        ))}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-mute">
                <Pill tone="ok">Granted</Pill> assigned to the role ·{" "}
                <Pill tone="mute" icon={<Ban size={12} />}>
                  No access
                </Pill>{" "}
                not assigned
              </span>
              <OpenDecisionTag code="OD-05">
                Final roles and permissions
              </OpenDecisionTag>
            </div>
          </>
        )}

        {tab === "platform" && (
          <PlatformTab
            sup={sup}
            busy={busy}
            setBusy={setBusy}
            toast={toast}
            onDirtyChange={handleDirtyState}
          />
        )}
        {tab === "bank" && (
          <CompanyBankAccountTab
            toast={toast}
            onDirtyChange={handleDirtyState}
          />
        )}
        {tab === "admins" && <AdminsTab sup={sup} self={actor} toast={toast} />}
        {tab === "notifications" && (
          <NotificationsTab sup={sup} toast={toast} />
        )}
        {tab === "ruleRequests" && sup && (
          <RuleChangeRequestsTab toast={toast} />
        )}
      </div>

      <Modal
        open={pendingTab !== null}
        title="Unsaved changes"
        onClose={() => setPendingTab(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setPendingTab(null)}>
              Stay here
            </Button>
            <Button
              variant="outline"
              className="text-fail"
              onClick={() => {
                const target = pendingTab;
                setTabDirty(false);
                saveCurrentTabRef.current = null;
                setPendingTab(null);
                if (target) setTab(target);
              }}
            >
              Discard changes
            </Button>
            <Button
              disabled={busy}
              onClick={async () => {
                const target = pendingTab;
                const saveFn = saveCurrentTabRef.current;
                if (!saveFn) {
                  setTabDirty(false);
                  setPendingTab(null);
                  if (target) setTab(target);
                  return;
                }
                const ok = await saveFn();
                if (ok) {
                  setTabDirty(false);
                  saveCurrentTabRef.current = null;
                  setPendingTab(null);
                  if (target) setTab(target);
                }
              }}
            >
              {busy ? "Saving…" : "Save changes"}
            </Button>
          </>
        }
      >
        <p className="text-sm font-semibold text-mute">
          You have unsaved changes on this tab. Would you like to save them
          before switching?
        </p>
      </Modal>
    </>
  );
}

function CompanyBankAccountTab({
  toast,
  onDirtyChange,
}: {
  toast: (m: string) => void;
  onDirtyChange?: (
    dirty: boolean,
    saveFn: (() => Promise<boolean>) | null,
  ) => void;
}) {
  const { repos } = useServices();
  const [saved, setSaved] = useState<CompanyBankAccount | null>(null);
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [channels, setChannels] = useState<PaymentChannelsConfig>(() =>
    getPaymentChannels(),
  );

  const toggleChannel = (key: keyof PaymentChannelsConfig, nextVal: boolean) => {
    const updated: PaymentChannelsConfig = { ...channels, [key]: nextVal };
    if (!updated.Online && !updated["Bank Account"] && !updated.Wallet) {
      toast("At least one payment method must remain enabled.");
      return;
    }
    try {
      savePaymentChannels(updated);
      setChannels(updated);
      const label =
        key === "Online"
          ? "Paystack"
          : key === "Bank Account"
            ? "Bank transfer"
            : "Wallet";
      toast(`${label} contributions ${nextVal ? "enabled" : "disabled"}.`);
    } catch (e: unknown) {
      toast(
        e instanceof Error ? e.message : "Could not update payment methods.",
      );
    }
  };

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    const load = repos.admin.getCompanyBankAccount
      ? repos.admin.getCompanyBankAccount()
      : Promise.resolve(null);
    load
      .then((acc) => {
        if (!live) return;
        setSaved(acc);
        setBankName(acc?.bankName ?? "");
        setAccountNumber(acc?.accountNumber ?? "");
        setAccountName(acc?.accountName ?? "");
      })
      .catch((e: unknown) => {
        if (!live) return;
        setError(
          e instanceof Error && e.message
            ? e.message
            : "Could not load company bank account details.",
        );
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [repos, attempt]);

  const acctDigits = accountNumber.replace(/\D/g, "");
  const isValid =
    bankName.trim().length >= 2 &&
    acctDigits.length === 10 &&
    accountName.trim().length >= 2;
  const isDirty =
    bankName.trim() !== (saved?.bankName ?? "") ||
    acctDigits !== (saved?.accountNumber ?? "") ||
    accountName.trim() !== (saved?.accountName ?? "");

  const save = useCallback(async (): Promise<boolean> => {
    if (!isValid || saving) {
      if (!isValid) {
        toast("Please enter a valid bank name, 10-digit account number, and account name.");
      }
      return false;
    }
    if (!repos.admin.saveCompanyBankAccount) {
      toast("Please refresh the page to load the updated bank account service.");
      return false;
    }
    setSaving(true);
    try {
      const updated = await repos.admin.saveCompanyBankAccount({
        bankName: bankName.trim(),
        accountNumber: acctDigits,
        accountName: accountName.trim(),
      });
      setSaved(updated);
      setBankName(updated.bankName);
      setAccountNumber(updated.accountNumber);
      setAccountName(updated.accountName);
      toast("Company bank account saved.");
      return true;
    } catch (e: unknown) {
      toast(
        e instanceof Error && e.message
          ? e.message
          : "Could not save company bank account.",
      );
      return false;
    } finally {
      setSaving(false);
    }
  }, [
    isValid,
    saving,
    repos.admin,
    bankName,
    acctDigits,
    accountName,
    toast,
  ]);

  useEffect(() => {
    onDirtyChange?.(!loading && isDirty, isDirty ? save : null);
    return () => onDirtyChange?.(false, null);
  }, [loading, isDirty, save, onDirtyChange]);

  if (loading) {
    return <LoadingScreen label="Loading company bank account…" />;
  }

  if (error) {
    return (
      <Card className="flex max-w-xl flex-col items-start gap-3 p-6">
        <b className="text-base text-ink">
          We couldn’t load the company bank account
        </b>
        <p className="text-sm font-semibold text-mute">{error}</p>
        <Button size="md" onClick={() => setAttempt((a) => a + 1)}>
          Try again
        </Button>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h2 className="text-base font-extrabold text-ink">
              Member contribution payment methods
            </h2>
            <p className="text-sm font-semibold text-mute">
              Choose which payment channels members can use when contributing.
              You can enable one, two, or all three methods at the same time.
            </p>
          </div>
          <Pill tone="info">
            {[channels.Online, channels["Bank Account"]].filter(Boolean).length}{" "}
            of 2 active
          </Pill>
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          {[
            {
              key: "Online" as const,
              title: "Online (Paystack)",
              desc: "Card, bank, or USSD payments via Paystack.",
              icon: <CreditCard size={18} />,
              comingSoon: false,
            },
            {
              key: "Bank Account" as const,
              title: "Bank transfer",
              desc: "Direct transfer to the company bank account using a narration code.",
              icon: <Landmark size={18} />,
              comingSoon: false,
            },
            {
              key: "Wallet" as const,
              title: "Wallet",
              desc: "Allow members to contribute directly from their wallet balance.",
              icon: <Wallet size={18} />,
              comingSoon: true,
            },
          ].map(({ key, title, desc, icon, comingSoon }) => {
            const on = comingSoon ? false : channels[key];
            return (
              <div
                key={key}
                className={`flex items-start justify-between gap-3 rounded-2xl border border-line p-4 ${
                  comingSoon ? "bg-soft/60 opacity-75" : "bg-soft/40"
                }`}
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${
                      on
                        ? "bg-brand-tint text-brand-dark"
                        : "bg-white text-mute"
                    }`}
                  >
                    {icon}
                  </span>
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <b className="text-sm font-extrabold text-ink">{title}</b>
                      {comingSoon && <Pill tone="mute">Coming soon</Pill>}
                    </div>
                    <span className="text-xs leading-snug font-semibold text-mute">
                      {desc}
                    </span>
                  </div>
                </div>
                <Switch
                  checked={on}
                  disabled={comingSoon}
                  onChange={(e) => toggleChannel(key, e.target.checked)}
                  aria-label={`Toggle ${title}`}
                />
              </div>
            );
          })}
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-[1.2fr_0.9fr]">
      <Card className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-tint text-brand">
            <Landmark size={20} />
          </span>
          <div className="flex flex-col gap-0.5">
            <h2 className="text-base font-extrabold text-ink">
              Bank transfer destination account
            </h2>
            <p className="text-sm font-semibold text-mute">
              Members who choose Bank Account contributions will see these exact
              details alongside their unique narration reference code.
            </p>
          </div>
        </div>

        <TextField
          label="Bank name"
          placeholder="e.g. Access Bank"
          value={bankName}
          onChange={(e) => setBankName(e.target.value)}
        />
        <TextField
          label="Account number"
          placeholder="10-digit NUBAN account number"
          inputMode="numeric"
          maxLength={10}
          value={accountNumber}
          onChange={(e) =>
            setAccountNumber(e.target.value.replace(/\D/g, "").slice(0, 10))
          }
          error={
            accountNumber.length > 0 && acctDigits.length !== 10
              ? "Account number must be exactly 10 digits."
              : undefined
          }
        />
        <TextField
          label="Account name"
          placeholder="e.g. Iconic Wealth Hub"
          value={accountName}
          onChange={(e) => setAccountName(e.target.value)}
        />

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <Button
            size="md"
            disabled={!isValid || !isDirty || saving}
            onClick={() => void save()}
          >
            {saving ? "Saving…" : "Save bank account"}
          </Button>
        </div>
      </Card>

      <Card tone="soft" className="flex flex-col gap-3 self-start">
        <div className="flex items-center justify-between gap-2">
          <b className="text-sm font-extrabold text-ink">
            Currently shown to members
          </b>
          {saved ? (
            <Pill tone="ok" icon={<Check size={12} />}>
              Active
            </Pill>
          ) : (
            <Pill tone="pending">Not configured</Pill>
          )}
        </div>
        {saved ? (
          <div className="flex flex-col gap-2 rounded-2xl border border-line bg-white p-4 text-sm">
            <div className="flex justify-between gap-3">
              <span className="font-semibold text-mute">Bank</span>
              <b className="text-right text-ink">{saved.bankName}</b>
            </div>
            <div className="flex justify-between gap-3 border-t border-line pt-2">
              <span className="font-semibold text-mute">Account number</span>
              <b className="font-narration-code text-right text-ink">
                {saved.accountNumber}
              </b>
            </div>
            <div className="flex justify-between gap-3 border-t border-line pt-2">
              <span className="font-semibold text-mute">Account name</span>
              <b className="text-right text-ink">{saved.accountName}</b>
            </div>
          </div>
        ) : (
          <Banner tone="warn">
            No company bank account is configured yet. Add one on the left so
            members can pay via Bank Account transfer.
          </Banner>
        )}
      </Card>
    </div>
    </div>
  );
}

function ordinalDay(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const mod10 = n % 10;
  if (mod10 === 1) return `${n}st`;
  if (mod10 === 2) return `${n}nd`;
  if (mod10 === 3) return `${n}rd`;
  return `${n}th`;
}

function PlatformTab({
  sup,
  busy,
  setBusy,
  toast,
  onDirtyChange,
}: {
  sup: boolean;
  busy: boolean;
  setBusy: (b: boolean) => void;
  toast: (m: string) => void;
  onDirtyChange?: (
    dirty: boolean,
    saveFn: (() => Promise<boolean>) | null,
  ) => void;
}) {
  const { repos, clock } = useServices();
  const currentYear = clock.now().getFullYear();
  const [year, setYear] = useState(String(currentYear));
  const [minimum, setMinimum] = useState("10000");
  const [cutoff, setCutoff] = useState("8");
  const [lockDay, setLockDay] = useState("5");
  const [interestDefaultLimit, setInterestDefaultLimit] = useState("");
  const [interestLastMonth, setInterestLastMonth] = useState("");
  const [interestDaysPerMonth, setInterestDaysPerMonth] = useState("");
  const [interestDaysPerYear, setInterestDaysPerYear] = useState("");
  const [payout, setPayout] = useState("");
  const [charge, setCharge] = useState("");
  const [baseline, setBaseline] = useState<{
    year: number;
    minimum: string;
    cutoff: string;
    lockDay: string;
    interestDefaultLimit: string;
    interestLastMonth: string;
    interestDaysPerMonth: string;
    interestDaysPerYear: string;
    payout: string;
  } | null>(null);
  const [ruleOpen, setRuleOpen] = useState(false);
  const [rule, setRule] = useState<SavingsRuleCode>(RULE_OPTIONS[0].value);
  const [proposal, setProposal] = useState("");
  const [why, setWhy] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const proposedValue = proposal.trim();
  const numericValue = isNumericRule(rule);
  const valueIsValid = numericValue
    ? proposedValue !== "" &&
      Number.isFinite(Number(proposedValue)) &&
      Number(proposedValue) >= 0
    : proposedValue !== "";

  useEffect(() => {
    let live = true;
    setLoading(true);
    setLoadError(null);
    repos.settings
      .get()
      .then((s) => {
        if (!live) return;
        const y = Number(year);
        // Left blank when the year has not been set up yet.
        const minStr = s.minimumByYear[y]
          ? String(Math.round(s.minimumByYear[y] / 100))
          : "";
        const cutoffStr = String(s.cutoffMonth);
        const lockDayStr = String(s.lockDayByYear?.[y] ?? 5);
        const rules = s.interestRulesByYear?.[y];
        const limitStr =
          rules?.defaultLimit !== null && rules?.defaultLimit !== undefined
            ? String(rules.defaultLimit)
            : "";
        const lastMonthStr =
          rules?.lastMonth !== null && rules?.lastMonth !== undefined
            ? String(rules.lastMonth)
            : "";
        const dpmStr =
          rules?.daysPerMonth !== null && rules?.daysPerMonth !== undefined
            ? String(rules.daysPerMonth)
            : "";
        const dpyStr =
          rules?.daysPerYear !== null && rules?.daysPerYear !== undefined
            ? String(rules.daysPerYear)
            : "";
        const payoutStr = s.payoutDates[y] ?? `${year}-12-14`;
        setMinimum(minStr);
        setCutoff(cutoffStr);
        setLockDay(lockDayStr);
        setInterestDefaultLimit(limitStr);
        setInterestLastMonth(lastMonthStr);
        setInterestDaysPerMonth(dpmStr);
        setInterestDaysPerYear(dpyStr);
        setPayout(payoutStr);
        setCharge(formatNaira(s.platformCharge));
        setBaseline({
          year: y,
          minimum: minStr,
          cutoff: cutoffStr,
          lockDay: lockDayStr,
          interestDefaultLimit: limitStr,
          interestLastMonth: lastMonthStr,
          interestDaysPerMonth: dpmStr,
          interestDaysPerYear: dpyStr,
          payout: payoutStr,
        });
      })
      .catch((e: unknown) => {
        if (live) setLoadError((e as Error).message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [repos, year]);

  const isDirty = Boolean(
    sup &&
      baseline &&
      baseline.year === Number(year) &&
      (baseline.minimum !== minimum ||
        baseline.cutoff !== cutoff ||
        baseline.lockDay !== lockDay ||
        baseline.interestDefaultLimit !== interestDefaultLimit ||
        baseline.interestLastMonth !== interestLastMonth ||
        baseline.interestDaysPerMonth !== interestDaysPerMonth ||
        baseline.interestDaysPerYear !== interestDaysPerYear ||
        baseline.payout !== payout),
  );

  const save = useCallback(async (): Promise<boolean> => {
    const y = Number(year);
    const min = Number(minimum.replace(/\D/g, ""));
    const parsedLockDay = Number(lockDay.replace(/\D/g, ""));
    const parsedDefaultLimit =
      interestDefaultLimit.trim() !== ""
        ? Number(interestDefaultLimit.replace(/\D/g, ""))
        : undefined;
    const parsedLastMonth =
      interestLastMonth.trim() !== ""
        ? Number(interestLastMonth.replace(/\D/g, ""))
        : undefined;
    const parsedDaysPerMonth =
      interestDaysPerMonth.trim() !== ""
        ? Number(interestDaysPerMonth.replace(/\D/g, ""))
        : undefined;
    const parsedDaysPerYear =
      interestDaysPerYear.trim() !== ""
        ? Number(interestDaysPerYear.replace(/\D/g, ""))
        : undefined;

    if (!min || min < 1000) {
      toast("Minimum must be at least ₦1,000.");
      return false;
    }
    if (!parsedLockDay || parsedLockDay < 1 || parsedLockDay > 28) {
      toast("Savings lock day must be a day of the month between 1 and 28.");
      return false;
    }
    if (
      parsedDefaultLimit !== undefined &&
      (parsedDefaultLimit < 0 || parsedDefaultLimit > 12)
    ) {
      toast("Interest default limit must be between 0 and 12 months.");
      return false;
    }
    if (
      parsedDaysPerMonth !== undefined &&
      (parsedDaysPerMonth < 1 || parsedDaysPerMonth > 31)
    ) {
      toast("Interest days per month must be between 1 and 31.");
      return false;
    }
    if (
      parsedDaysPerYear !== undefined &&
      (parsedDaysPerYear < 1 || parsedDaysPerYear > 366)
    ) {
      toast("Interest days per year must be between 1 and 366.");
      return false;
    }
    if (
      !/^\d{4}-12-(0[1-9]|1[0-4])$/.test(payout) ||
      !payout.startsWith(`${year}-12`)
    ) {
      toast(`Choose a date in December ${y}, on or before the 14th.`);
      return false;
    }
    setBusy(true);
    try {
      const before = await repos.settings.get();
      const beforeRules = before.interestRulesByYear?.[y];
      const changes: string[] = [];
      if (Math.round((before.minimumByYear[y] ?? 0) / 100) !== min)
        changes.push(
          `minimum ${formatNaira(before.minimumByYear[y] ?? 0)} → ${formatNaira(naira(min))}`,
        );
      if (before.cutoffMonth !== Number(cutoff))
        changes.push(
          `cut-off ${MONTHS[before.cutoffMonth]} → ${MONTHS[Number(cutoff)]}`,
        );
      if ((before.lockDayByYear?.[y] ?? 5) !== parsedLockDay)
        changes.push(
          `lock day ${ordinalDay(before.lockDayByYear?.[y] ?? 5)} → ${ordinalDay(parsedLockDay)}`,
        );
      if ((beforeRules?.defaultLimit ?? undefined) !== parsedDefaultLimit)
        changes.push(
          `interest default limit → ${parsedDefaultLimit ?? "default"}`,
        );
      if ((beforeRules?.lastMonth ?? undefined) !== parsedLastMonth)
        changes.push(
          `interest last month → ${parsedLastMonth ? MONTHS[parsedLastMonth - 1] : "default"}`,
        );
      if ((beforeRules?.daysPerMonth ?? undefined) !== parsedDaysPerMonth)
        changes.push(
          `interest days/month → ${parsedDaysPerMonth ?? "default"}`,
        );
      if ((beforeRules?.daysPerYear ?? undefined) !== parsedDaysPerYear)
        changes.push(
          `interest days/year → ${parsedDaysPerYear ?? "default"}`,
        );
      if (before.payoutDates[y] !== payout)
        changes.push(`payout date → ${payout}`);
      if (!changes.length) {
        toast("No changes to save.");
        return true;
      }
      const chargeNaira = Number(charge.replace(/\D/g, "")) || 0;
      await repos.settings.save({
        year: y,
        minimumPerPayment: naira(min),
        platformChargePerPayment: naira(chargeNaira),
        cutoffMonth: Number(cutoff) as MonthIndex,
        payoutDate: payout,
        savingsLockDay: parsedLockDay,
        interestDefaultLimit: parsedDefaultLimit,
        interestLastMonth: parsedLastMonth,
        interestDaysPerMonth: parsedDaysPerMonth,
        interestDaysPerYear: parsedDaysPerYear,
      });
      setBaseline({
        year: y,
        minimum,
        cutoff,
        lockDay,
        interestDefaultLimit,
        interestLastMonth,
        interestDaysPerMonth,
        interestDaysPerYear,
        payout,
      });
      toast("Platform settings saved.");
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, [
    year,
    minimum,
    lockDay,
    interestDefaultLimit,
    interestLastMonth,
    interestDaysPerMonth,
    interestDaysPerYear,
    payout,
    cutoff,
    charge,
    repos.settings,
    setBusy,
    toast,
  ]);

  useEffect(() => {
    onDirtyChange?.(!loading && isDirty, isDirty ? save : null);
    return () => onDirtyChange?.(false, null);
  }, [loading, isDirty, save, onDirtyChange]);

  const requestRule = async () => {
    if (busy || !valueIsValid || !why.trim()) return;
    setBusy(true);
    try {
      const input: SavingsRuleChangeInput = {
        rule,
        proposedValue,
        reason: why.trim(),
      };
      const message = await repos.settings.requestRuleChange(input);
      setRuleOpen(false);
      setProposal("");
      setWhy("");
      toast(message);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (loading)
    return <LoadingScreen label="Loading platform settings…" />;
  if (loadError)
    return (
      <Banner tone="fail">Could not load platform settings: {loadError}</Banner>
    );

  const dpmVal = Number(interestDaysPerMonth) || 30;
  const dpyVal = Number(interestDaysPerYear) || 365;
  const lastMonthNum = Number(interestLastMonth) || 10;
  const examplePayment = 25_000;
  const exampleMonthsHeld = Math.max(1, lastMonthNum - 1);
  const exampleAnnualRatePct = 3;
  const exampleInterest =
    (examplePayment *
      exampleMonthsHeld *
      (exampleAnnualRatePct / 100) *
      dpmVal) /
    dpyVal;

  return (
    <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
      <div className="flex min-w-0 flex-col gap-6">
        <Card className="flex flex-col gap-5">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-extrabold">Cycle &amp; payment rules</h2>
            <Select
              aria-label="Settings year"
              className="ml-auto w-auto min-w-28"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              options={[currentYear - 1, currentYear, currentYear + 1].map(String)}
            />
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField
              label="Minimum per payment (₦)"
              inputMode="numeric"
              value={minimum}
              disabled={!sup}
              hint="Applies to months that have not started"
              onChange={(e) => setMinimum(e.target.value)}
            />
            <SelectField
              label="Mid-year joining cut-off"
              value={cutoff}
              disabled={!sup}
              hint="Approved after this month → savings start next January"
              options={MONTHS.slice(0, 12).map((m, i) => ({
                value: String(i),
                label: m,
              }))}
              onChange={(e) => setCutoff(e.target.value)}
            />
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField
              label="Savings lock day"
              inputMode="numeric"
              placeholder="e.g. 5"
              maxLength={2}
              value={lockDay}
              disabled={!sup}
              hint={
                Number(lockDay) >= 1 && Number(lockDay) <= 28
                  ? `Closes end of the ${ordinalDay(Number(lockDay))} of the next month`
                  : "Enter a day of the month (1–28)"
              }
              error={
                lockDay.length > 0 &&
                (Number(lockDay) < 1 || Number(lockDay) > 28)
                  ? "Enter a valid day between 1 and 28."
                  : undefined
              }
              onChange={(e) =>
                setLockDay(e.target.value.replace(/\D/g, "").slice(0, 2))
              }
            />
            <TextField
              label="Payout date"
              type="date"
              value={payout}
              disabled={!sup}
              hint={`On or before 14 Dec ${year}; members are notified`}
              onChange={(e) => setPayout(e.target.value)}
            />
          </div>
          <TextField
            label="Platform charge (online payments)"
            value={charge}
            readOnly
            hint="Fixed by policy; request a rule change to revisit it"
          />
        </Card>

        <Card className="flex flex-col gap-5">
          <h2 className="text-base font-extrabold text-ink">
            Interest eligibility &amp; formula
          </h2>
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField
              label="Interest default limit (missed months)"
              inputMode="numeric"
              placeholder="e.g. 2"
              maxLength={2}
              value={interestDefaultLimit}
              disabled={!sup}
              hint="0 or higher; members who miss this many months are ineligible"
              error={
                interestDefaultLimit.length > 0 &&
                (Number(interestDefaultLimit) < 0 ||
                  Number(interestDefaultLimit) > 12)
                  ? "Enter a value between 0 and 12 months."
                  : undefined
              }
              onChange={(e) =>
                setInterestDefaultLimit(
                  e.target.value.replace(/\D/g, "").slice(0, 2),
                )
              }
            />
            <SelectField
              label="Interest last month"
              value={interestLastMonth}
              disabled={!sup}
              hint="Last month included in interest accrual (e.g. October = 10)"
              options={[
                { value: "", label: "Use system default" },
                ...MONTHS.slice(0, 12).map((m, i) => ({
                  value: String(i + 1),
                  label: `${m} (${i + 1})`,
                })),
              ]}
              onChange={(e) => setInterestLastMonth(e.target.value)}
            />
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField
              label="Days per month"
              inputMode="numeric"
              placeholder="e.g. 30"
              maxLength={2}
              value={interestDaysPerMonth}
              disabled={!sup}
              hint="Used in interest formula (optional)"
              error={
                interestDaysPerMonth.length > 0 &&
                (Number(interestDaysPerMonth) < 1 ||
                  Number(interestDaysPerMonth) > 31)
                  ? "Enter 1–31 days."
                  : undefined
              }
              onChange={(e) =>
                setInterestDaysPerMonth(
                  e.target.value.replace(/\D/g, "").slice(0, 2),
                )
              }
            />
            <TextField
              label="Days per year"
              inputMode="numeric"
              placeholder="e.g. 365"
              maxLength={3}
              value={interestDaysPerYear}
              disabled={!sup}
              hint="Used in interest formula (optional)"
              error={
                interestDaysPerYear.length > 0 &&
                (Number(interestDaysPerYear) < 1 ||
                  Number(interestDaysPerYear) > 366)
                  ? "Enter 1–366 days."
                  : undefined
              }
              onChange={(e) =>
                setInterestDaysPerYear(
                  e.target.value.replace(/\D/g, "").slice(0, 3),
                )
              }
            />
          </div>

          <div className="flex flex-col gap-2 rounded-2xl border border-brand/20 bg-brand-tint/35 p-4 text-xs">
            <span className="font-extrabold uppercase tracking-wider text-brand-dark">
              Interest formula
            </span>
            <code className="font-mono text-[13px] font-bold text-ink">
              Interest = Σ (payment × months held) × annual rate × {dpmVal} ÷{" "}
              {dpyVal}
            </code>
            <p className="leading-relaxed font-semibold text-mute">
              <b className="text-ink">Example:</b> A ₦
              {examplePayment.toLocaleString("en-NG")} payment made in January
              (held for {exampleMonthsHeld} month
              {exampleMonthsHeld === 1 ? "" : "s"} up to{" "}
              {MONTHS[lastMonthNum - 1] ?? "October"}) at {exampleAnnualRatePct}%
              annual rate:{" "}
              <b className="text-ink">
                ₦{examplePayment.toLocaleString("en-NG")} × {exampleMonthsHeld}{" "}
                × {exampleAnnualRatePct}% × {dpmVal} ÷ {dpyVal} = ₦
                {exampleInterest.toLocaleString("en-NG", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </b>
              .
            </p>
          </div>

          {!sup && (
            <Banner tone="neutral">
              Only a Super Admin can edit these settings.
            </Banner>
          )}
          {sup && (
            <div className="flex items-center justify-between gap-3 pt-1">
              {isDirty ? (
                <span className="text-xs font-bold text-pending">
                  You have unsaved changes.
                </span>
              ) : (
                <span />
              )}
              <Button size="md" disabled={busy} onClick={() => void save()}>
                {busy ? "Saving…" : "Save changes"}
              </Button>
            </div>
          )}
        </Card>
      </div>
      <Card className="flex w-full flex-col gap-1 lg:sticky lg:top-6">
        <h2 className="mb-1.5 text-base font-extrabold">How savings work</h2>
        {(() => {
          const minDisplay = formatNaira(
            naira(Number(minimum.replace(/\D/g, "")) || 10000),
          );
          const lockDayNum =
            Number(lockDay) >= 1 && Number(lockDay) <= 28 ? Number(lockDay) : 5;
          const cutoffLabel = MONTHS[Number(cutoff)] ?? "December";
          const lastMonthLabel = interestLastMonth
            ? MONTHS[Number(interestLastMonth) - 1]
            : null;
          return [
            [
              "Savings months",
              payout
                ? `January to November; payout on or before ${payout}`
                : "January to November; December is payout month",
            ],
            [
              "Payments",
              `Any number per month; each at least ${minDisplay}`,
            ],
            ["Monthly target", "Set by each member; optional, never enforced"],
            [
              "Month closes",
              `End of the ${ordinalDay(lockDayNum)} of the next month, or earlier when the member locks it (needs at least ${minDisplay})`,
            ],
            [
              "Mid-year joiners",
              `Cut-off ${cutoffLabel}; clear catch-up months (${minDisplay} each) before the current month counts`,
            ],
            [
              "Platform charge",
              `${charge || "₦0"} per payment, shown in the member’s total`,
            ],
            [
              "Missed month",
              interestDefaultLimit.trim() !== ""
                ? Number(interestDefaultLimit) === 0
                  ? "Ineligible for interest if any month is missed (0 allowed); exceptions need Super Admin approval"
                  : `Ineligible for interest after ${interestDefaultLimit} missed month${Number(interestDefaultLimit) === 1 ? "" : "s"}; exceptions need Super Admin approval`
                : "Interest affected by default; exceptions need Super Admin approval",
            ],
            [
              "Interest last month",
              lastMonthLabel
                ? `Interest accrues up to ${lastMonthLabel}`
                : "Uses default savings cycle end month",
            ],
            [
              "Interest day count",
              interestDaysPerMonth.trim() || interestDaysPerYear.trim()
                ? `${interestDaysPerMonth.trim() || "—"} days/month · ${interestDaysPerYear.trim() || "—"} days/year`
                : "Uses default system day count",
            ],
            [
              "Community access",
              `After the first confirmed payment of at least ${minDisplay}`,
            ],
          ];
        })().map(([label, detail]) => (
          <div
            key={label}
            className="flex items-start justify-between gap-3 border-b border-line py-[9px] text-sm"
          >
            <span className="shrink-0 font-semibold text-mute">{label}</span>
            <span className="max-w-[58%] text-right font-extrabold">
              {detail}
            </span>
          </div>
        ))}
        <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
          <Button
            variant="outline"
            size="md"
            onClick={() => setRuleOpen(true)}
          >
            Request a rule change
          </Button>
          <OpenDecisionTag code="OD-06/07/08">
            Charge and gateway fee treatment
          </OpenDecisionTag>
        </div>
      </Card>

      <Modal
        open={ruleOpen}
        title="Request a rule change"
        onClose={() => setRuleOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setRuleOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={busy || !valueIsValid || !why.trim()}
              onClick={requestRule}
            >
              Submit request
            </Button>
          </>
        }
      >
        <SelectField
          label="Rule"
          options={RULE_OPTIONS}
          value={rule}
          onChange={(e) => {
            setRule(e.target.value as SavingsRuleCode);
            setProposal("");
          }}
        />
        <TextField
          label="Proposed change"
          type={numericValue ? "number" : "date"}
          inputMode={numericValue ? "numeric" : undefined}
          min={numericValue ? 0 : undefined}
          value={proposal}
          onChange={(e) => setProposal(e.target.value)}
          placeholder={numericValue ? "Enter the proposed amount" : undefined}
          hint={
            numericValue
              ? "Enter the amount in naira."
              : "Choose the proposed date."
          }
        />
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          Why
          <textarea
            rows={3}
            value={why}
            onChange={(e) => setWhy(e.target.value)}
            placeholder="Required"
            className="w-full rounded-input border-[1.5px] border-line bg-white p-3.5 text-[15px] font-semibold outline-none focus:border-brand"
          />
        </label>
      </Modal>
    </div>
  );
}

function AdminsTab({
  sup,
  self,
  toast,
}: {
  sup: boolean;
  self: string;
  toast: (m: string) => void;
}) {
  const { repos } = useServices();
  const [admins, setAdmins] = useState<AdminListItem[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AdminListItem["role"]>("Administrator");
  const [busy, setBusy] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const reload = async () => setAdmins(await repos.admin.listAdmins());
  useEffect(() => {
    let live = true;
    setLoading(true);
    setLoadError(null);
    repos.admin
      .listAdmins()
      .then((rows) => {
        if (live) setAdmins(rows);
      })
      .catch((e: unknown) => {
        if (live) setLoadError((e as Error).message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [repos]);

  const invite = async () => {
    if (!name.trim() || !/^\S+@\S+\.\S+$/.test(email)) {
      toast("Add a name and a valid work email.");
      return;
    }
    setBusy(true);
    try {
      await repos.admin.inviteAdmin({
        name: name.trim(),
        email: email.trim(),
        role,
      });
      setOpen(false);
      setName("");
      setEmail("");
      await reload();
      toast(`Invite sent to ${email.trim()}.`);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (a: AdminListItem) => {
    if (pendingId) return;
    const activating = a.status !== "Active";
    const next: AdminListItem["status"] = activating ? "Active" : "Deactivated";
    setPendingId(a.id);
    try {
      await repos.admin.setAdminStatus(a.id, next);
      await reload();
      toast(
        activating
          ? a.status === "Deactivated"
            ? `${a.name} is active again.`
            : `${a.name} is now active.`
          : `${a.name} has been deactivated.`,
      );
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setPendingId(null);
    }
  };

  if (loading)
    return <LoadingScreen label="Loading admin users…" />;
  if (loadError)
    return <Banner tone="fail">Could not load admin users: {loadError}</Banner>;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold text-mute">
          {sup
            ? "Invite and manage who can work in the admin portal."
            : "Only a Super Admin can invite or deactivate admins."}
        </p>
        {sup && (
          <span className="ml-auto">
            <Button size="md" onClick={() => setOpen(true)}>
              Invite admin
            </Button>
          </span>
        )}
      </div>
      <DataTable<AdminListItem>
        rows={admins}
        rowKey={(r) => r.id}
        columns={[
          { header: "Name", render: (a) => <b>{a.name}</b> },
          {
            header: "Email",
            render: (a) => <span className="text-mute">{a.email}</span>,
          },
          {
            header: "Role",
            render: (a) => (
              <Pill tone={a.role === "SuperAdmin" ? "gold" : "brand"}>
                {a.role === "SuperAdmin" ? "Super Admin" : "Administrator"}
              </Pill>
            ),
          },
          {
            header: "Status",
            render: (a) => (
              <Pill
                tone={
                  a.status === "Active"
                    ? "ok"
                    : a.status === "Invited"
                      ? "pending"
                      : "mute"
                }
              >
                {a.status}
              </Pill>
            ),
          },
          {
            header: "Last active",
            render: (a) => <span className="text-mute">{a.lastActive}</span>,
          },
          {
            header: "",
            render: (a) => {
              if (!sup || a.name === self) return null;
              const pending = pendingId === a.id;
              const label = pending
                ? a.status === "Active"
                  ? "Deactivating..."
                  : a.status === "Deactivated"
                    ? "Reactivating..."
                    : "Activating..."
                : a.status === "Active"
                  ? "Deactivate"
                  : a.status === "Deactivated"
                    ? "Reactivate"
                    : "Activate";
              return (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pendingId !== null}
                  icon={
                    pending ? (
                      <LoaderCircle className="animate-spin" size={14} />
                    ) : undefined
                  }
                  onClick={() => toggle(a)}
                >
                  {label}
                </Button>
              );
            },
          },
        ]}
      />
      <Modal
        open={open}
        title="Invite admin"
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={invite}>
              Send invite
            </Button>
          </>
        }
      >
        <TextField
          label="Full name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <TextField
          label="Work email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <SelectField
          label="Role"
          options={[
            { value: "Administrator", label: "Administrator · maker" },
            { value: "SuperAdmin", label: "Super Admin · checker" },
          ]}
          value={role}
          onChange={(e) => setRole(e.target.value as AdminListItem["role"])}
        />
      </Modal>
    </div>
  );
}

function NotificationsTab({
  sup,
  toast,
}: {
  sup: boolean;
  toast: (m: string) => void;
}) {
  const { repos } = useServices();
  const [s, setS] = useState<NotificationSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    repos.admin
      .getNotifications()
      .then((settings) => {
        if (live) setS(settings);
      })
      .catch((e: unknown) => {
        if (live) setError((e as Error).message);
      });
    return () => {
      live = false;
    };
  }, [repos]);

  const flip = (ev: string, ch: string) => {
    if (!s || !sup) return;
    setS({
      ...s,
      matrix: {
        ...s.matrix,
        [ev]: { ...s.matrix[ev], [ch]: !s.matrix[ev][ch] },
      },
    });
  };

  const save = async () => {
    if (!s) return;
    setBusy(true);
    try {
      await repos.admin.saveNotifications(s);
      await repos.admin.saveReminderDays(s.reminderDays);
      toast("Notification settings saved.");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (error)
    return (
      <Banner tone="fail">Could not load notification settings: {error}</Banner>
    );
  if (!s)
    return <LoadingScreen label="Loading notification settings…" />;
  const visibleChannels = s.channels.filter((c) => c !== "SMS");

  return (
    <div className="flex flex-col gap-4">
      <DataTable
        rows={s.events}
        rowKey={(ev) => ev.key}
        columns={[
          {
            header: "Event",
            render: (ev) => <b>{ev.label}</b>,
          },
          ...visibleChannels.map((channel) => ({
            header: channel,
            render: (ev: { key: string; label: string }) => (
              <Switch
                aria-label={`${ev.label} via ${channel}`}
                disabled={!sup}
                checked={s.matrix[ev.key]?.[channel] ?? false}
                onChange={() => flip(ev.key, channel)}
              />
            ),
          })),
        ]}
      />
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-56">
          <SelectField
            label="Send deadline reminders"
            options={s.availableReminderDays.map((day) => ({
              value: String(day),
              label: `${day} day${day === 1 ? "" : "s"} before`,
            }))}
            value={String(s.reminderDays)}
            disabled={!sup}
            onChange={(e) =>
              setS({ ...s, reminderDays: Number(e.target.value) })
            }
          />
        </div>
        <Button size="md" disabled={busy || !sup} onClick={save}>
          Save notification settings
        </Button>
        {!sup && (
          <p className="text-sm font-semibold text-mute">
            Only a Super Admin can edit these settings.
          </p>
        )}
        <OpenDecisionTag code="OD-20">Notification channels</OpenDecisionTag>
      </div>
    </div>
  );
}

const requestStatusTone = (status: string): "ok" | "fail" | "pending" =>
  status === "approved" ? "ok" : status === "rejected" ? "fail" : "pending";

const isMonetaryRule = (rule: string) =>
  rule === "minimum_per_payment" || rule === "platform_charge_per_payment";

/** API values are plain naira strings; show the ₦ sign for money rules only. */
const formatRuleValue = (rule: string, value: string) => {
  const trimmed = value.trim();
  if (!trimmed || !isMonetaryRule(rule) || trimmed.startsWith("₦")) return value;
  return `₦${trimmed}`;
};

const formatRequestDate = (iso: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return `${date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })} · ${date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
};

/** Super Admin review queue for submitted savings-rule change requests. */
function RuleChangeRequestsTab({ toast }: { toast: (m: string) => void }) {
  const { repos } = useServices();
  const [requests, setRequests] = useState<RuleChangeRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [action, setAction] = useState<"approve" | "reject" | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState("");

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    repos.settings
      .listRuleChangeRequests()
      .then((rows) => {
        if (!live) return;
        setRequests(rows);
        setSelectedId(rows[0]?.id);
      })
      .catch((e: unknown) => {
        if (live) setError((e as Error).message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [repos]);

  const selected = requests.find((r) => r.id === selectedId) ?? requests[0];

  const reload = async () => {
    const rows = await repos.settings.listRuleChangeRequests();
    setRequests(rows);
    setSelectedId((current) =>
      rows.some((r) => r.id === current) ? current : rows[0]?.id,
    );
  };

  const decide = async (decision: "approve" | "reject") => {
    if (!selected) return;
    setAction(decision);
    try {
      if (decision === "approve") {
        await repos.settings.approveRuleChangeRequest(selected.id);
      } else {
        await repos.settings.rejectRuleChangeRequest(
          selected.id,
          reason.trim(),
        );
      }
      await reload();
      setRejectOpen(false);
      setReason("");
      toast(
        `Rule change request ${decision === "approve" ? "approved" : "rejected"}.`,
      );
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setAction(null);
    }
  };

  if (error)
    return (
      <Banner tone="fail">Could not load rule change requests: {error}</Banner>
    );
  if (loading)
    return <LoadingScreen label="Loading rule change requests…" />;

  return (
    <>
      <div className="flex h-125 flex-col gap-5 lg:flex-row lg:items-start">
        <div className="h-full w-full min-h-0 flex-1 overflow-y-auto lg:w-60">
          <div className="rounded-card border border-line bg-white p-2.5 lg:h-full lg:overflow-y-auto">
            {requests.length === 0 ? (
              <EmptyState
                icon={<Search size={24} />}
                title="No rule change requests"
              >
                Submitted requests will appear here for review.
              </EmptyState>
            ) : (
              requests.map((request) => (
                <button
                  key={request.id}
                  onClick={() => setSelectedId(request.id)}
                  aria-current={selected?.id === request.id}
                  className={`flex w-full items-center gap-2.5 rounded-2xl p-3 text-left transition hover:bg-[#faf7fe] ${
                    selected?.id === request.id ? "bg-[#fffaF0]" : ""
                  }`}
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <b className="text-sm">{request.ruleLabel}</b>
                    <span className="text-xs font-semibold text-mute">
                      {formatRequestDate(request.createdAt)}
                    </span>
                  </span>
                  <Pill tone={requestStatusTone(request.status)}>
                    {request.status.charAt(0).toUpperCase() +
                      selected.status.slice(1)}
                  </Pill>
                </button>
              ))
            )}
          </div>
        </div>

        {selected && (
          <Card className="flex h-full w-full min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-[19px] font-extrabold">
                  {selected.ruleLabel}
                </h2>
                <p className="text-[13px] font-semibold text-mute">
                  Requested by {selected.requestedBy} ·{" "}
                  {formatRequestDate(selected.createdAt)}
                </p>
              </div>
              <Pill tone={requestStatusTone(selected.status)}>
                {selected.status.charAt(0).toUpperCase() +
                  selected.status.slice(1)}
              </Pill>
            </div>

            <dl className="grid gap-x-14 md:grid-cols-2">
              {[
                [
                  "Current value",
                  formatRuleValue(selected.rule, selected.currentValue),
                ],
                [
                  "Proposed value",
                  formatRuleValue(selected.rule, selected.proposedValue),
                ],
                ["Requested by", selected.requestedBy],
                ["Reviewed by", selected.reviewedBy ?? "—"],
                [
                  "Reviewed at",
                  selected.reviewedAt
                    ? formatRequestDate(selected.reviewedAt)
                    : "—",
                ],
                ["Decision reason", selected.decisionReason ?? "—"],
                ["Created", formatRequestDate(selected.createdAt)],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="flex flex-col gap-1 border-b border-line py-3"
                >
                  <dt className="text-[13px] font-semibold text-mute">
                    {label}
                  </dt>
                  <dd className="break-words font-bold">{value}</dd>
                </div>
              ))}
            </dl>

            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-semibold text-mute">
                Reason
              </span>
              <p className="rounded-input border border-line bg-soft p-3.5 text-[15px] font-semibold leading-relaxed">
                {selected.reason || "—"}
              </p>
            </div>

            {selected.status === "pending" ? (
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  size="md"
                  disabled={action !== null}
                  icon={
                    action === "approve" ? (
                      <LoaderCircle className="animate-spin" size={16} />
                    ) : undefined
                  }
                  onClick={() => decide("approve")}
                >
                  {action === "approve" ? "Approving..." : "Approve request"}
                </Button>
                <Button
                  size="md"
                  variant="outline"
                  className="text-fail"
                  disabled={action !== null}
                  onClick={() => {
                    setReason("");
                    setRejectOpen(true);
                  }}
                >
                  Reject
                </Button>
              </div>
            ) : (
              <Banner tone={selected.status === "approved" ? "info" : "fail"}>
                <b>
                  {selected.status === "approved" ? "Approved" : "Rejected"}
                </b>
                {selected.decisionReason
                  ? ` · ${selected.decisionReason}`
                  : "."}
              </Banner>
            )}
          </Card>
        )}
      </div>

      <Modal
        open={rejectOpen}
        title="Reject rule change request"
        onClose={() => setRejectOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setRejectOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={!reason.trim() || action !== null}
              icon={
                action === "reject" ? (
                  <LoaderCircle className="animate-spin" size={16} />
                ) : undefined
              }
              onClick={() => decide("reject")}
            >
              {action === "reject" ? "Rejecting..." : "Reject request"}
            </Button>
          </>
        }
      >
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          Reason
          <textarea
            rows={4}
            autoFocus
            placeholder="Explain why this change is being rejected"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="min-h-28 w-full rounded-input border-[1.5px] border-line bg-white p-3.5 text-[15px] font-semibold text-ink outline-none focus:border-brand"
          />
        </label>
      </Modal>
    </>
  );
}
