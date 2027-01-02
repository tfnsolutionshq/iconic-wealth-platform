import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff, TriangleAlert } from "lucide-react";
import { AccountNotActiveError, ValidationError } from "@/domain/errors";
import { mapLoginErrors, type LoginErrors } from "@/domain/rules";
import { useAuth } from "../../../contexts/AuthContext";
import { useServices } from "../../../contexts/ServicesContext";
import { Banner, Button, ButtonLink, Logo, TextField } from "../../../design-system";
import { YearCard } from "../../website/components/HomePageComponents/YearCard";
import { paths } from "../../../routes/paths";

/** Someone already signed in goes to their own home page, not the log in form. */
export function LoginPage() {
  const { session } = useAuth();
  if (session?.kind === "admin")
    return <Navigate to={paths.admin.home} replace />;
  if (session?.kind === "member")
    return <Navigate to={paths.member.home} replace />;
  return <LoginForm />;
}

function LoginForm() {
  const { login } = useAuth();
  const [sessionExpired] = useState(
    () => new URLSearchParams(window.location.search).get("expired") === "1",
  );
  const navigate = useNavigate();
  const { repos } = useServices();
  // Someone who chose "Log in" on the register page stays here; otherwise a
  // registration left unfinished in this browser goes back to its last step.
  const arrival = useLocation().state as {
    stay?: boolean;
    registrationEnded?: boolean;
    email?: string;
  } | null;
  const choseLogin = !!arrival?.stay;
  const [hasUnfinished] = useState(
    () => !choseLogin && repos.registration.resumeProgress() !== null,
  );
  const [identifier, setIdentifier] = useState(arrival?.email ?? "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<LoginErrors>({});
  const [inactive, setInactive] = useState<AccountNotActiveError | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const errorMessage = [errors.login, errors.password, errors.form]
    .filter(Boolean)
    .join(" ");
  const submit = async () => {
    setBusy(true);
    setErrors({});
    setInactive(null);
    try {
      const s = await login(identifier, password);
      navigate(
        s.kind === "admin"
          ? paths.admin.home
          : s.kind === "pending"
            ? paths.pending
            : paths.member.home,
      );
    } catch (e) {
      if (e instanceof AccountNotActiveError) {
        setInactive(e);
      } else if (e instanceof ValidationError) {
        const mapped = mapLoginErrors(e.fields);
        setErrors(Object.keys(mapped).length ? mapped : { form: e.message });
      } else {
        setErrors({
          form:
            e instanceof Error
              ? e.message
              : "We couldn’t log you in. Please try again.",
        });
      }
    } finally {
      setBusy(false);
    }
  };
  if (hasUnfinished) return <Navigate to={paths.register} replace />;
  return (
    <div className="flex min-h-screen">
      <div className="flex flex-1 flex-col px-5 py-10 lg:px-16">
        <Logo />
        <form
          className="m-auto flex w-full max-w-110 flex-col gap-5 py-10"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <h1 className="font-display text-4xl sm:text-5xl">Welcome back</h1>
          <p className="text-mute">Log in to your member or admin account.</p>
          {sessionExpired && !inactive && !errorMessage && (
            <Banner>Your session has ended. Please log in again.</Banner>
          )}
          {arrival?.registrationEnded && !inactive && (
            <Banner>
              The registration saved in this browser was finished or continued
              somewhere else. If you’ve created your password, log in. If not,
              choose “Continue your registration” below.
            </Banner>
          )}
          <TextField
            label="Email or phone number"
            value={identifier}
            onChange={(e) => {
              setIdentifier(e.target.value);
              setErrors((current) => ({
                ...current,
                login: undefined,
                form: undefined,
              }));
            }}
            autoComplete="username"
            aria-invalid={!!errorMessage}
            aria-describedby={errorMessage ? "login-error" : undefined}
          />
          <TextField
            label="Password"
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setErrors((current) => ({
                ...current,
                password: undefined,
                form: undefined,
              }));
            }}
            autoComplete="current-password"
            aria-invalid={!!errorMessage}
            aria-describedby={errorMessage ? "login-error" : undefined}
            trailing={
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((current) => !current)}
                className="flex size-9 items-center justify-center rounded-full text-mute transition hover:bg-soft hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
              >
                {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            }
          />
          {errorMessage && (
            <p
              id="login-error"
              role="alert"
              className="flex items-start gap-1.5 text-[13px] font-bold text-fail"
            >
              <TriangleAlert size={16} className="mt-0.5 shrink-0" />
              {errorMessage}
            </p>
          )}
          {inactive && (
            <div role="alert">
              <Banner tone="warn" icon={<TriangleAlert size={18} />}>
                {inactive.message}
              </Banner>
            </div>
          )}
          {inactive?.unfinishedRegistration && (
            <ButtonLink
              to={paths.register}
              state={{
                resume: true,
                email: identifier.includes("@") ? identifier.trim() : "",
              }}
              variant="outline"
              full
            >
              Finish your registration
            </ButtonLink>
          )}
          <Link
            to={
              identifier.includes("@")
                ? `${paths.forgotPassword}?email=${encodeURIComponent(identifier.trim())}`
                : paths.forgotPassword
            }
            className="self-end text-sm font-bold text-brand hover:underline"
          >
            Forgot password?
          </Link>
          <Button full type="submit" disabled={busy}>
            {busy ? "Logging in…" : "Log in"}
          </Button>
          <p className="text-center text-[13px] font-semibold text-mute">
            New here?{" "}
            <Link className="font-bold text-brand" to={paths.register}>
              Become a member
            </Link>
          </p>
          <p className="-mt-3 text-center text-[13px] font-semibold text-mute">
            Didn’t finish registering?{" "}
            <Link
              className="font-bold text-brand"
              to={paths.register}
              state={{ resume: true }}
            >
              Continue your registration
            </Link>
          </p>
        </form>
      </div>
      <div className="hidden w-155 flex-col justify-center bg-brand-tint p-14 lg:flex">
        <YearCard />
      </div>
    </div>
  );
}
