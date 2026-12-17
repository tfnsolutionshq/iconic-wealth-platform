import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Banknote,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  Landmark,
  LogOut,
  MessageCircle,
  TriangleAlert,
} from "lucide-react";
import type { Bank } from "@/domain/entities";
import type { ChangeField } from "@/domain/repositories";
import { NG_STATES, isStrongPassword } from "@/domain/rules";
import { useAuth } from "../../../contexts/AuthContext";
import { useServices } from "../../../contexts/ServicesContext";
import { useToast } from "../../../contexts/ToastContext";
import {
  Button,
  Card,
  LoadingScreen,
  Modal,
  Pill,
  SelectField,
  TextField,
} from "../../../design-system";
import { paths } from "../../../routes/paths";
import { BankSelect } from "../components/BankSelect";

const CHANGE_OPTIONS: ChangeField[] = ["Phone number", "Email"];

function dob(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
}

/** MEM-15: state, address and next of kin are editable; name, DOB, phone, email and payout account are read-only with "Request a change". */
export function ProfilePage() {
  const { session, updateMember, logout } = useAuth();
  const { repos } = useServices();
  const toast = useToast();
  const member = session?.kind === "member" ? session.member : null;

  const [state, setState] = useState<string | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [nokName, setNokName] = useState<string | null>(null);
  const [nokPhone, setNokPhone] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [reqField, setReqField] = useState<ChangeField | null>(null);
  const [reqValue, setReqValue] = useState("");
  const [reqReason, setReqReason] = useState("");
  const [reqBankCode, setReqBankCode] = useState("");
  const [reqAccountNumber, setReqAccountNumber] = useState("");
  const [banks, setBanks] = useState<Bank[]>([]);
  const [banksLoading, setBanksLoading] = useState(false);
  const [banksError, setBanksError] = useState("");
  const [reqBusy, setReqBusy] = useState(false);

  useEffect(() => {
    if (reqField !== "Payout account" || banks.length > 0) return;
    let cancelled = false;
    setBanksLoading(true);
    setBanksError("");
    repos.payout
      .listBanks()
      .then((list) => {
        if (!cancelled) setBanks(list);
      })
      .catch((e: Error) => {
        if (!cancelled) {
          setBanksError(e.message || "We couldn’t load the bank list.");
        }
      })
      .finally(() => {
        if (!cancelled) setBanksLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reqField, banks.length, repos]);

  const memberId = member?.id;
  useEffect(() => {
    if (!member || !memberId || !repos.payout.getPayoutAccount) {
      return;
    }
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
    // Fetch fresh payout account on mount/member change so admin-approved updates reflect immediately.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId, repos.payout]);

  const [pwOpen, setPwOpen] = useState(false);
  const [pwCurrent, setPwCurrent] = useState("");
  const [pwNext, setPwNext] = useState("");
  const [pwConfirm, setPwConfirm] = useState("");
  const [showPwCurrent, setShowPwCurrent] = useState(false);
  const [showPwNext, setShowPwNext] = useState(false);
  const [showPwConfirm, setShowPwConfirm] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

  if (!member) return <LoadingScreen />;
  const curState = state ?? member.stateOfResidence;
  const curAddress = address ?? member.address;
  const curNokName = nokName ?? member.nextOfKin.name;
  const curNokPhone = nokPhone ?? member.nextOfKin.phone;
  const dirty =
    curState !== member.stateOfResidence ||
    curAddress !== member.address ||
    curNokName !== member.nextOfKin.name ||
    curNokPhone !== member.nextOfKin.phone;
  const nokPhoneError =
    curNokPhone.trim() && curNokPhone.replace(/\D/g, "").length < 11
      ? "Enter an 11-digit phone number."
      : undefined;
  const stateError = !curState ? "Select your state of residence." : undefined;
  const addressError =
    curAddress.trim().length < 5
      ? "Enter your residential address."
      : undefined;

  const save = async () => {
    if (
      saving ||
      stateError ||
      addressError ||
      nokPhoneError ||
      !curNokName.trim()
    )
      return;
    setSaving(true);
    try {
      let msg: string | void = undefined;
      if (repos.auth.updateProfile) {
        msg = await repos.auth.updateProfile({
          stateOfResidence: curState,
          residentialAddress: curAddress.trim(),
          nextOfKinName: curNokName.trim(),
          relationship: member.nextOfKin.relationship || undefined,
          nextOfKinPhone: curNokPhone.trim(),
        });
      }
      updateMember({
        ...member,
        stateOfResidence: curState,
        address: curAddress.trim(),
        nextOfKin: {
          ...member.nextOfKin,
          name: curNokName.trim(),
          phone: curNokPhone.trim(),
        },
      });
      toast(msg || "Profile updated.");
    } catch (e) {
      toast((e as Error).message || "Could not update your profile.");
    } finally {
      setSaving(false);
    }
  };

  const openRequest = (f: ChangeField) => {
    setReqField(f);
    setReqValue("");
    setReqReason("");
    setReqBankCode("");
    setReqAccountNumber("");
  };
  const isPayoutReq = reqField === "Payout account";
  const payoutReqValid =
    Boolean(reqBankCode) && reqAccountNumber.replace(/\D/g, "").length === 10;
  const canSendRequest = isPayoutReq
    ? payoutReqValid
    : Boolean(reqValue.trim());

  const sendRequest = async () => {
    if (!reqField || !canSendRequest) return;
    setReqBusy(true);
    try {
      if (isPayoutReq && repos.payout.requestChange) {
        await repos.payout.requestChange({
          accountNumber: reqAccountNumber.replace(/\D/g, ""),
          bankCode: reqBankCode,
          reason: reqReason.trim(),
        });
      } else {
        const value = isPayoutReq
          ? `${banks.find((b) => b.code === reqBankCode)?.name ?? reqBankCode} · ${reqAccountNumber}`
          : reqValue.trim();
        await repos.member.requestChange(
          member.id,
          reqField,
          value,
          reqReason.trim(),
        );
      }
      setReqField(null);
      toast("Request sent. We’ll be in touch to confirm.");
    } catch (e) {
      toast((e as Error).message || "Could not submit your request.");
    } finally {
      setReqBusy(false);
    }
  };

  const pwMismatch =
    pwConfirm && pwConfirm !== pwNext ? "Passwords don’t match." : undefined;
  const pwValid =
    pwCurrent.length > 0 && isStrongPassword(pwNext) && pwNext === pwConfirm;

  const handleChangePassword = async () => {
    if (!pwValid || pwBusy) return;
    setPwBusy(true);
    setPwError(null);
    try {
      const msg = repos.auth.changePassword
        ? await repos.auth.changePassword({
            currentPassword: pwCurrent,
            password: pwNext,
            passwordConfirmation: pwConfirm,
          })
        : undefined;
      setPwOpen(false);
      setPwCurrent("");
      setPwNext("");
      setPwConfirm("");
      toast(msg || "Password updated.");
    } catch (e) {
      setPwError((e as Error).message || "Could not update your password.");
    } finally {
      setPwBusy(false);
    }
  };

  const since = (() => {
    const d = new Date(member.joinedOn);
    return Number.isNaN(d.getTime())
      ? member.joinedOn
      : d.toLocaleDateString("en-GB", { month: "short", year: "numeric" });
  })();

  return (
    <div className="mx-auto flex max-w-140 flex-col gap-4">
      <h1 className="text-[28px] font-extrabold tracking-tight">Profile</h1>

      <Card className="flex items-center gap-3.5">
        <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-[#e4d7fb] text-lg font-extrabold text-[#3b1580]">
          {member.firstName[0]}
          {member.lastName[0]}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <b className="text-[17px]">
            {member.firstName} {member.lastName}
          </b>
          <span className="text-[13px] font-semibold text-mute">
            Member {member.id} · since {since}
          </span>
        </span>
        <Pill tone={member.status === "Active" ? "ok" : "fail"} icon={false}>
          {member.status}
        </Pill>
      </Card>

      <Card className="flex flex-col gap-3.5">
        <h2 className="text-base font-extrabold">Personal details</h2>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <TextField
            label="Full name"
            value={`${member.firstName} ${member.lastName}`}
            readOnly
          />
          <TextField
            label="Date of birth"
            value={dob(member.dateOfBirth)}
            readOnly
          />
        </div>
        <p className="-mt-2 text-[13px] font-semibold text-mute">
          To change your name or date of birth, contact Iconic Wealth Hub.
        </p>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <TextField label="Phone number" value={member.phone} readOnly />
          <TextField label="Email" value={member.email} readOnly />
        </div>
        <p className="-mt-2 text-[13px] font-semibold text-mute">
          Phone number and email are changed by Iconic Wealth Hub to protect your
          account. Contact support if you need to update them.
        </p>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <SelectField
            label="State of residence"
            value={curState}
            onChange={(e) => setState(e.target.value)}
            options={NG_STATES}
            placeholder="Select state"
            error={stateError}
          />
          <TextField
            label="Address"
            value={curAddress}
            onChange={(e) => setAddress(e.target.value)}
            error={addressError}
          />
        </div>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <TextField
            label="Next of kin"
            value={curNokName}
            onChange={(e) => setNokName(e.target.value)}
            error={
              !curNokName.trim() ? "Enter your next of kin’s name." : undefined
            }
          />
          <TextField
            label="Next of kin phone"
            value={curNokPhone}
            onChange={(e) =>
              setNokPhone(e.target.value.replace(/[^\d+\s]/g, ""))
            }
            error={nokPhoneError}
          />
        </div>
        <Button
          onClick={save}
          disabled={
            !dirty ||
            !!stateError ||
            !!addressError ||
            !!nokPhoneError ||
            !curNokName.trim() ||
            saving
          }
          className="w-full sm:w-auto sm:self-start"
        >
          {saving ? "Saving…" : "Save changes"}
        </Button>
      </Card>

      <Card className="flex flex-col gap-2.5">
        <h2 className="text-base font-extrabold">Payout account</h2>
        {member.payoutAccount ? (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex size-10.5 items-center justify-center rounded-input bg-soft">
                <Landmark size={20} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <b>
                  {member.payoutAccount.bankName} ••••{" "}
                  {member.payoutAccount.lastFour ??
                    member.payoutAccount.accountNumber.slice(-4)}
                </b>
                <span className="text-[13px] font-semibold text-mute">
                  {member.payoutAccount.accountName}
                </span>
              </span>
              <Pill tone="ok" icon={<Check size={12} />}>
                Verified
              </Pill>
            </div>
            <button
              className="self-start text-sm font-bold text-brand"
              onClick={() => openRequest("Payout account")}
            >
              Request a change
            </button>
          </>
        ) : member.isProfileComplete ? (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex size-10.5 items-center justify-center rounded-input bg-soft">
                <Landmark size={20} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <b>Payout account on file</b>
                <span className="text-[13px] font-semibold text-mute">
                  Your verified bank account for withdrawals.
                </span>
              </span>
              <Pill tone="ok" icon={<Check size={12} />}>
                Verified
              </Pill>
            </div>
            <button
              className="self-start text-sm font-bold text-brand"
              onClick={() => openRequest("Payout account")}
            >
              Request a change
            </button>
          </>
        ) : (
          <span className="text-[13px] font-semibold text-mute">
            Not set up yet.
          </span>
        )}
        <span className="text-[13px] font-semibold text-mute">
          To change your payout account, submit a change request to Iconic
          Wealth Hub.
        </span>
      </Card>

      <Card className="px-4.5 py-1">
        <button
          className="flex w-full items-center gap-3 border-b border-line py-3 text-left"
          onClick={() => setPwOpen(true)}
        >
          <KeyRound size={20} />
          <b className="flex-1">Change password</b>
          <ChevronRight size={18} />
        </button>
        <Link
          to={paths.member.payout}
          className="flex items-center gap-3 border-b border-line py-3 no-underline"
        >
          <Banknote size={20} />
          <b className="flex-1 text-ink">Year-end payout</b>
          <ChevronRight size={18} className="text-ink" />
        </Link>
        <Link
          to={paths.member.support}
          className="flex items-center gap-3 border-b border-line py-3 no-underline"
        >
          <MessageCircle size={20} />
          <b className="flex-1 text-ink">Support</b>
          <ChevronRight size={18} className="text-ink" />
        </Link>
        <button
          className="flex w-full items-center gap-3 py-3 text-left text-fail"
          onClick={() => logout()}
        >
          <LogOut size={20} />
          <b className="flex-1">Log out</b>
        </button>
      </Card>

      <Modal
        open={reqField !== null}
        title={isPayoutReq ? "Request payout account change" : "Request a change"}
        onClose={() => setReqField(null)}
        footer={
          <>
            <Button
              variant="outline"
              size="md"
              onClick={() => setReqField(null)}
            >
              Cancel
            </Button>
            <Button
              size="md"
              disabled={!canSendRequest || reqBusy}
              onClick={sendRequest}
            >
              {reqBusy ? "Sending…" : "Send request"}
            </Button>
          </>
        }
      >
        <p className="text-mute">
          For your security, these details are changed by Iconic Wealth Hub.
          We’ll confirm with you before updating them.
        </p>
        {!isPayoutReq && (
          <SelectField
            label="What do you want to change?"
            value={reqField ?? ""}
            onChange={(e) => setReqField(e.target.value as ChangeField)}
            options={CHANGE_OPTIONS}
          />
        )}
        {isPayoutReq ? (
          <>
            <BankSelect
              label="New bank"
              value={reqBankCode}
              onChange={setReqBankCode}
              banks={banks}
              placeholder={
                banks.length
                  ? "Select your bank"
                  : banksError
                    ? "Banks unavailable"
                    : banksLoading
                      ? "Loading banks…"
                      : "Select your bank"
              }
              disabled={!banks.length || banksLoading}
              error={banksError || undefined}
            />
            <TextField
              label="New account number"
              inputMode="numeric"
              maxLength={10}
              placeholder="10-digit account number"
              value={reqAccountNumber}
              onChange={(e) =>
                setReqAccountNumber(
                  e.target.value.replace(/\D/g, "").slice(0, 10),
                )
              }
              error={
                reqAccountNumber &&
                reqAccountNumber.replace(/\D/g, "").length !== 10
                  ? "Enter a 10-digit account number."
                  : undefined
              }
            />
          </>
        ) : (
          <TextField
            label={`New ${reqField?.toLowerCase() ?? ""}`}
            value={reqValue}
            onChange={(e) => setReqValue(e.target.value)}
          />
        )}
        <TextField
          label="Reason"
          optional
          value={reqReason}
          onChange={(e) => setReqReason(e.target.value)}
          hint={
            isPayoutReq
              ? "e.g. Switched primary salary account to Zenith Bank."
              : "e.g. I changed my phone number"
          }
        />
      </Modal>

      <Modal
        open={pwOpen}
        title="Change password"
        onClose={() => {
          if (pwBusy) return;
          setPwOpen(false);
          setPwError(null);
        }}
        footer={
          <>
            <Button
              variant="outline"
              size="md"
              disabled={pwBusy}
              onClick={() => {
                setPwOpen(false);
                setPwError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              size="md"
              disabled={!pwValid || pwBusy}
              onClick={() => void handleChangePassword()}
            >
              {pwBusy ? "Updating…" : "Update password"}
            </Button>
          </>
        }
      >
        <TextField
          label="Current password"
          type={showPwCurrent ? "text" : "password"}
          value={pwCurrent}
          disabled={pwBusy}
          onChange={(e) => {
            setPwCurrent(e.target.value);
            setPwError(null);
          }}
          trailing={
            <button
              type="button"
              aria-label={showPwCurrent ? "Hide password" : "Show password"}
              onClick={() => setShowPwCurrent((v) => !v)}
              className="flex size-9 items-center justify-center rounded-full text-mute hover:bg-soft hover:text-ink"
            >
              {showPwCurrent ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          }
        />
        <TextField
          label="New password"
          type={showPwNext ? "text" : "password"}
          value={pwNext}
          disabled={pwBusy}
          onChange={(e) => {
            setPwNext(e.target.value);
            setPwError(null);
          }}
          trailing={
            <button
              type="button"
              aria-label={showPwNext ? "Hide password" : "Show password"}
              onClick={() => setShowPwNext((v) => !v)}
              className="flex size-9 items-center justify-center rounded-full text-mute hover:bg-soft hover:text-ink"
            >
              {showPwNext ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          }
          error={
            pwNext && !isStrongPassword(pwNext)
              ? "Use at least 8 characters, with upper and lower case letters and a number."
              : undefined
          }
        />
        <TextField
          label="Confirm new password"
          type={showPwConfirm ? "text" : "password"}
          value={pwConfirm}
          disabled={pwBusy}
          onChange={(e) => {
            setPwConfirm(e.target.value);
            setPwError(null);
          }}
          trailing={
            <button
              type="button"
              aria-label={showPwConfirm ? "Hide password" : "Show password"}
              onClick={() => setShowPwConfirm((v) => !v)}
              className="flex size-9 items-center justify-center rounded-full text-mute hover:bg-soft hover:text-ink"
            >
              {showPwConfirm ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          }
          error={pwMismatch}
        />
        {pwError && (
          <p className="flex items-center gap-1.5 text-[13px] font-bold text-fail">
            <TriangleAlert size={14} />
            {pwError}
          </p>
        )}
        {pwNext && !isStrongPassword(pwNext) && (
          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-mute">
            <TriangleAlert size={14} />
            At least 8 characters, upper and lower case, and a number.
          </p>
        )}
      </Modal>
    </div>
  );
}
