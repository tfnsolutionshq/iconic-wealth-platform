import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Check, TriangleAlert } from "lucide-react";
import { UnauthorizedError, ValidationError } from "@/domain/errors";
import { useAuth } from "../../../contexts/AuthContext";
import { useServices } from "../../../contexts/ServicesContext";
import { useToast } from "../../../contexts/ToastContext";
import {
  Banner,
  Button,
  ButtonLink,
  Checkbox,
  LoadingScreen,
  Logo,
  SelectField,
  TextField,
  cn,
} from "../../../design-system";
import {
  HEARD_OPTIONS,
  MIN_AGE,
  NG_STATE_OPTIONS,
  REFERRAL_OPTION,
  ageOn,
  isPhone,
  mapRegistrationErrors,
  validateDetails,
  type FieldErrors,
  type RegistrationDetails,
} from "@/domain/rules";
import {
  CreatePasswordModal,
  OtpModal,
  PolicyModal,
} from "../components/AuthModals";
import type { PolicyKey } from "../components/policies";
import { paths } from "../../../routes/paths";

const EMPTY: RegistrationDetails = {
  firstName: "",
  lastName: "",
  dateOfBirth: "",
  email: "",
  phone: "",
  stateOfResidence: "",
  address: "",
  heardAboutUs: "",
  referredBy: "",
};
const STEPS = ["Your details", "Verify your email", "Next of kin and password"];

/** WEB-09 to WEB-12: details → email code → next of kin + agreement → create password (modal) → submit. */
/** Registering would replace the signed-in account's session, so send them home instead. */
export function RegisterPage() {
  const { session } = useAuth();
  if (session?.kind === "admin")
    return <Navigate to={paths.admin.home} replace />;
  if (session?.kind === "member")
    return <Navigate to={paths.member.home} replace />;
  return <RegisterForm />;
}

function RegisterForm() {
  const { repos, clock } = useServices();
  const toast = useToast();
  const navigate = useNavigate();
  // Set when the member comes from log in or password reset to finish signing up.
  const resumeRequest = useLocation().state as {
    resume?: boolean;
    email?: string;
  } | null;
  const [savedEmail] = useState(() => repos.registration.resumeProgress());
  const [checkingSaved, setCheckingSaved] = useState(!!savedEmail);
  const [step, setStep] = useState<1 | 2 | 3>(savedEmail ? 3 : 1);
  const [d, setD] = useState({
    ...EMPTY,
    email: savedEmail ?? resumeRequest?.email ?? "",
  });
  const [errors, setErrors] = useState<FieldErrors<RegistrationDetails>>({});
  const [kin, setKin] = useState({
    name: "",
    relationship: "Spouse",
    phone: "",
  });
  const [kinErr, setKinErr] = useState<{
    name?: string;
    phone?: string;
    agree?: string;
  }>({});
  const [agree, setAgree] = useState(false);
  const askForCode = !savedEmail && !!resumeRequest?.resume;
  const [otpOpen, setOtpOpen] = useState(askForCode);
  const [otpRequireEmail, setOtpRequireEmail] = useState(askForCode);
  const [pwOpen, setPwOpen] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [policy, setPolicy] = useState<PolicyKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const [started, setStarted] = useState(false);
  const [verified, setVerified] = useState(!!savedEmail);
  const [formError, setFormError] = useState<string | null>(null);
  // Which detail the API says already belongs to an account, finished or not.
  const [alreadyUsed, setAlreadyUsed] = useState<"email" | "phone" | null>(null);
  const [resendSeconds, setResendSeconds] = useState(60);
  // Step 1 is empty when someone comes back later, so there is nothing to go back to.
  const resumed = verified && !d.firstName;
  const set = (k: keyof RegistrationDetails) => (v: string) => {
    setD({
      ...d,
      [k]: v,
      ...(k === "heardAboutUs" && v !== REFERRAL_OPTION
        ? { referredBy: "" }
        : {}),
    });
    setErrors({ ...errors, [k]: undefined });
    setFormError(null);
    setAlreadyUsed(null);
  };

  const leaveEndedRegistration = (email: string) =>
    navigate(paths.login, {
      replace: true,
      state: { stay: true, registrationEnded: true, email },
    });

  // This browser's saved progress goes stale when the member finishes on another device.
  useEffect(() => {
    if (!savedEmail) return;
    let active = true;
    repos.registration.confirmProgress().then((valid) => {
      if (!active) return;
      if (valid) setCheckingSaved(false);
      else leaveEndedRegistration(savedEmail);
    });
    return () => {
      active = false;
    };
  }, [savedEmail, repos]);

  const continueStep1 = async () => {
    if (verified) {
      setStep(3);
      return;
    }
    if (started) {
      // The account already exists; re-submitting would create a duplicate registration.
      setStep(2);
      setOtpRequireEmail(false);
      setOtpOpen(true);
      return;
    }

    const e = validateDetails(d, clock.now());
    setErrors(e);
    setFormError(null);
    setAlreadyUsed(null);
    if (Object.keys(e).length) return;

    setStarting(true);
    try {
      const result = await repos.registration.start(d);
      if (!result.emailSent) {
        setFormError(
          result.message ||
            "We couldn’t send the verification code. Please try again.",
        );
        return;
      }
      setStarted(true);
      setStep(2);
      setOtpRequireEmail(false);
      setOtpOpen(true);
      if (result.verification?.resendAvailableInSeconds) {
        setResendSeconds(result.verification.resendAvailableInSeconds);
      }
    } catch (error) {
      if (error instanceof ValidationError) {
        const fieldErrors = mapRegistrationErrors(error.fields);
        setErrors((current) => ({ ...current, ...fieldErrors }));
        const isTaken = (field: string) =>
          !!error.fields[field]?.some((m) => /already been taken/i.test(m));
        if (isTaken("email")) setAlreadyUsed("email");
        else if (isTaken("phone")) setAlreadyUsed("phone");
        else {
          const detailed = Object.values(error.fields).flat().filter(Boolean).join(" ");
          setFormError(detailed || error.message);
        }
      } else {
        setFormError(
          error instanceof Error
            ? error.message
            : "We couldn’t start your registration. Please try again.",
        );
      }
    } finally {
      setStarting(false);
    }
  };
  const continueWithCode = () => {
    setOtpRequireEmail(true);
    setOtpOpen(true);
  };
  const startOver = () => {
    repos.registration.discardProgress();
    setD(EMPTY);
    setVerified(false);
    setStarted(false);
    setFormError(null);
    setStep(1);
  };
  const continueStep3 = () => {
    const e: typeof kinErr = {};
    if (!kin.name.trim()) e.name = "Enter your next of kin’s name.";
    if (!isPhone(kin.phone)) e.phone = "Enter an 11-digit phone number.";
    if (!agree)
      e.agree = "Please accept the terms and conditions (community guidelines) and privacy policy.";
    setKinErr(e);
    if (Object.keys(e).length) return;
    setPwError(null);
    setPwOpen(true);
  };
  const submit = async (password: string) => {
    setBusy(true);
    setPwError(null);
    try {
      const r = await repos.registration.submit({
        ...d,
        nextOfKin: kin,
        password,
      });
      navigate(paths.registerDone, { state: { registration: r } });
    } catch (error) {
      // The verification token has expired (or was never stored): send a fresh code and
      // take the member back through verification instead of leaving them stuck here.
      if (error instanceof UnauthorizedError) {
        setPwOpen(false);
        setVerified(false);
        setStep(2);
        setOtpOpen(true);
        try {
          const resent = await repos.registration.resendEmailCode(d.email);
          if (!resent.emailSent) {
            leaveEndedRegistration(d.email);
            return;
          }
          const notice =
            "Your email verification expired. Enter the new code we’ve sent to continue.";
          setFormError(notice);
          toast(notice);
        } catch (resendError) {
          const notice =
            resendError instanceof Error
              ? resendError.message
              : "We couldn’t send a new code. Please try again.";
          setFormError(notice);
          toast(notice);
        }
        return;
      }
      const message =
        error instanceof ValidationError
          ? [error.message, ...Object.values(error.fields).flat()].join(" ")
          : error instanceof Error
            ? error.message
            : "We couldn’t finish your registration. Please try again.";
      // The modal stays open for the member to correct the password and retry.
      setPwError(message);
    } finally {
      setBusy(false);
    }
  };

  if (checkingSaved)
    return <LoadingScreen label="Checking your registration…" />;
  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <aside className="flex flex-col gap-6 bg-night px-5 py-6 text-white lg:w-125 lg:px-14 lg:py-12">
        <Logo white className="h-14.5 w-auto" />
        <h1 className="font-display text-3xl lg:mt-auto lg:text-5xl">
          Join our savings community
        </h1>
        <p className="hidden leading-relaxed text-white/75 lg:block">
          Membership is open to women. Your details are reviewed by an admin
          before your account opens.
        </p>
        <ol className="mb-auto hidden flex-col gap-3 lg:flex">
          {STEPS.map((s, i) => {
            const n = i + 1;
            const done = n < step;
            const cur = n === step;
            return (
              <li key={s} className="flex items-center gap-3">
                <span
                  className={cn(
                    "flex size-7 items-center justify-center rounded-full border-[1.5px] text-[13px] font-extrabold",
                    done
                      ? "border-[#9b6bf2] bg-[#9b6bf2]"
                      : cur
                        ? "border-white bg-white text-night"
                        : "border-white/45",
                  )}
                >
                  {done ? <Check size={14} /> : n}
                </span>
                <b className={cn(!done && !cur && "opacity-60")}>{s}</b>
              </li>
            );
          })}
        </ol>
      </aside>
      <div className="flex max-w-215 flex-1 flex-col gap-5 px-5 py-6 lg:px-24 lg:py-12">
        <div className="flex justify-between text-[13px] font-semibold text-mute">
          <span>Step {step} of 3</span>
          <span>
            Already a member?{" "}
            <Link
              to={paths.login}
              state={{ stay: true }}
              className="font-bold text-brand"
            >
              Log in
            </Link>
          </span>
        </div>
        <div className="flex gap-1.5">
          {[1, 2, 3].map((n) => (
            <i
              key={n}
              className={cn(
                "h-1 flex-1 rounded-full",
                n <= step ? "bg-brand" : "bg-line",
              )}
            />
          ))}
        </div>
        {step !== 3 ? (
          <>
            {formError && (
              <Banner tone="fail" icon={<TriangleAlert size={18} />}>
                {formError}
              </Banner>
            )}
            <h2 className="text-[28px] font-extrabold">Your details</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="First name"
                value={d.firstName}
                onChange={(e) => set("firstName")(e.target.value)}
                error={errors.firstName}
              />
              <TextField
                label="Last name"
                value={d.lastName}
                onChange={(e) => set("lastName")(e.target.value)}
                error={errors.lastName}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Date of birth"
                type="date"
                value={d.dateOfBirth}
                onChange={(e) => set("dateOfBirth")(e.target.value)}
                error={errors.dateOfBirth}
                hint={
                  d.dateOfBirth && ageOn(d.dateOfBirth, clock.now()) < MIN_AGE ? (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-yellow-300 bg-yellow-50 px-2.5 py-1 font-bold text-yellow-600">
                      <TriangleAlert
                        size={15}
                        className="shrink-0 text-yellow-500"
                      />
                      You must be {MIN_AGE} or older.
                    </span>
                  ) : undefined
                }
              />
              <SelectField
                label="Gender"
                options={["Female"]}
                value="Female"
                onChange={() => {}}
                hint="Membership is open to women only."
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Email"
                type="email"
                value={d.email}
                onChange={(e) => set("email")(e.target.value)}
                error={errors.email}
                hint="We’ll send a code to verify it."
              />
              <TextField
                label="Phone number"
                inputMode="tel"
                placeholder="0803 000 0000"
                value={d.phone}
                onChange={(e) => set("phone")(e.target.value)}
                error={errors.phone}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                label="State of residence"
                options={NG_STATE_OPTIONS}
                placeholder="Select your state"
                value={d.stateOfResidence}
                onChange={(e) => set("stateOfResidence")(e.target.value)}
                error={errors.stateOfResidence}
              />
              <TextField
                label="Residential address"
                placeholder="House number, street, area"
                value={d.address}
                onChange={(e) => set("address")(e.target.value)}
                error={errors.address}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                label="How did you hear about us?"
                options={HEARD_OPTIONS}
                placeholder="Select an option"
                value={d.heardAboutUs}
                onChange={(e) => set("heardAboutUs")(e.target.value)}
                error={errors.heardAboutUs}
              />
              {d.heardAboutUs === REFERRAL_OPTION && (
                <TextField
                  label="Who referred you?"
                  placeholder="Member ID or phone number"
                  value={d.referredBy}
                  onChange={(e) => set("referredBy")(e.target.value)}
                  error={errors.referredBy}
                  hint="We record the referral. There’s no reward in this phase."
                />
              )}
            </div>
            {alreadyUsed && (
              <Banner tone="warn" icon={<TriangleAlert size={18} />}>
                <b>
                  {alreadyUsed === "email"
                    ? "This email is already registered."
                    : "This phone number is already registered."}
                </b>{" "}
                {alreadyUsed === "email"
                  ? "If you didn’t finish registering, you can continue where you stopped."
                  : "If you didn’t finish registering, continue with the email you used the first time."}
                <span className="mt-3 flex flex-wrap gap-2.5">
                  <Button size="sm" onClick={continueWithCode}>
                    Continue registration
                  </Button>
                  <ButtonLink
                    size="sm"
                    variant="outline"
                    to={paths.login}
                    state={{ stay: true }}
                  >
                    Log in instead
                  </ButtonLink>
                </span>
              </Banner>
            )}
            <Button
              className="self-start"
              onClick={continueStep1}
              disabled={starting}
            >
              {starting ? "Sending code…" : "Continue"}
            </Button>
            <button
              type="button"
              className="self-start text-sm font-semibold text-brand hover:underline"
              onClick={continueWithCode}
            >
              Already started? Continue your registration
            </button>
          </>
        ) : (
          <>
            <Banner icon={<Check size={20} />}>
              <b>{d.email}</b> is verified.
              {resumed && " Add your next of kin and a password to finish."}
            </Banner>
            <h2 className="text-[28px] font-extrabold">Next of kin</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Next of kin name"
                value={kin.name}
                onChange={(e) => setKin({ ...kin, name: e.target.value })}
                error={kinErr.name}
              />
              <SelectField
                label="Relationship"
                options={["Spouse", "Parent", "Sibling", "Child", "Other"]}
                value={kin.relationship}
                onChange={(e) =>
                  setKin({ ...kin, relationship: e.target.value })
                }
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Next of kin phone"
                inputMode="tel"
                value={kin.phone}
                onChange={(e) => setKin({ ...kin, phone: e.target.value })}
                error={kinErr.phone}
              />
            </div>
            <Checkbox checked={agree} onChange={setAgree}>
              I agree to Iconic Wealth Hub’s{" "}
              <button
                type="button"
                className="font-bold text-brand underline"
                onClick={(e) => {
                  e.preventDefault();
                  setPolicy("guidelines");
                }}
              >
                terms and conditions (community guidelines)
              </button>{" "}
              and{" "}
              <button
                type="button"
                className="font-bold text-brand underline"
                onClick={(e) => {
                  e.preventDefault();
                  setPolicy("privacy");
                }}
              >
                privacy policy
              </button>
              .
            </Checkbox>
            {kinErr.agree && (
              <p className="text-[13px] font-bold text-fail">{kinErr.agree}</p>
            )}
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap [&>button]:shrink-0">
              {resumed ? (
                <Button variant="outline" onClick={startOver}>
                  Use a different email
                </Button>
              ) : (
                <Button variant="outline" onClick={() => setStep(1)}>
                  Back
                </Button>
              )}
              <Button onClick={continueStep3}>
                Continue to create password
              </Button>
            </div>
          </>
        )}
      </div>
      <OtpModal
        open={otpOpen}
        // A reused phone number says nothing about which email came with it.
        destination={alreadyUsed === "phone" ? "" : d.email}
        title="Verify your email"
        confirmLabel="Verify email"
        // No code was sent on this path, so a resend is available straight away.
        initialSeconds={otpRequireEmail ? 0 : resendSeconds}
        requireEmail={otpRequireEmail}
        onCancel={() => {
          setOtpOpen(false);
          setStep(1);
        }}
        onResend={async (email) => {
          const resent = await repos.registration.resendEmailCode(email);
          if (!resent.emailSent) return false;
          toast("We’ve sent you a new code.");
          return resent.verification?.resendAvailableInSeconds;
        }}
        notSentHelp={
          <Banner tone="warn" icon={<TriangleAlert size={18} />}>
            <b>
              No code was sent, because there’s no unfinished registration for
              this email.
            </b>
            <span className="mt-1.5 block">
              If you’ve already created your password, you’ve finished
              registering. Log in to see whether an admin has approved your
              account. Otherwise, check that the email is spelled correctly.
            </span>
            <ButtonLink
              size="sm"
              className="mt-3"
              to={paths.login}
              state={{ stay: true }}
            >
              Log in to check my status
            </ButtonLink>
          </Banner>
        }
        onConfirm={async (code, email) => {
          try {
            const ok = await repos.registration.verifyEmailCode(email, code);
            if (ok) {
              setOtpOpen(false);
              setOtpRequireEmail(false);
              setD((current) => ({ ...current, email }));
              setVerified(true);
              setStep(3);
              toast("Email verified.");
            }
            return ok;
          } catch (error) {
            toast(
              error instanceof Error
                ? error.message
                : "We couldn’t verify that code. Please try again.",
            );
            return false;
          }
        }}
      />
      <CreatePasswordModal
        open={pwOpen}
        busy={busy}
        error={pwError}
        onBack={() => {
          setPwOpen(false);
          setPwError(null);
        }}
        onSubmit={submit}
      />
      <PolicyModal policy={policy} onClose={() => setPolicy(null)} />
    </div>
  );
}
