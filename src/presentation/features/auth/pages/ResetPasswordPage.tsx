import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  TriangleAlert,
} from "lucide-react";
import { PASSWORD_RULES, isStrongPassword } from "@/domain/rules";
import { useAuth } from "../../../contexts/AuthContext";
import { useServices } from "../../../contexts/ServicesContext";
import { useToast } from "../../../contexts/ToastContext";
import {
  Banner,
  Button,
  ButtonLink,
  Logo,
  TextField,
  cn,
} from "../../../design-system";
import { YearCard } from "../../website/components/HomePageComponents/YearCard";
import { paths } from "../../../routes/paths";

export function ResetPasswordPage() {
  const { repos } = useServices();
  const { session, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const token = (params.get("token") ?? "").trim();
  const email = (params.get("email") ?? "").trim();
  const missingLinkParams = !token || !email;

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const mismatch =
    confirm.length > 0 && confirm !== password
      ? "Passwords don’t match."
      : undefined;
  const canSubmit =
    !missingLinkParams &&
    !busy &&
    isStrongPassword(password) &&
    password === confirm;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      if (!repos.auth.resetPassword) {
        throw new Error(
          "Password reset is not enabled yet. Please contact support.",
        );
      }
      const msg = await repos.auth.resetPassword({
        token,
        email,
        password,
        passwordConfirmation: confirm,
      });
      setDone(true);
      // End any existing session, which may belong to a different account.
      if (session) await logout();
      // A reset cancels any registration pass, so saved progress would no longer work.
      repos.registration.discardProgress();
      toast(msg || "Password reset successful. You can now log in.");
      navigate(paths.login, { replace: true });
    } catch (e) {
      setError(
        e instanceof Error && e.message
          ? e.message
          : "We couldn’t reset your password. Your reset link may have expired.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen">
      <div className="flex flex-1 flex-col px-5 py-10 lg:px-16">
        <Logo />

        {done ? (
          <div className="m-auto flex w-full max-w-110 flex-col gap-5 py-10">
            <span className="flex size-14 items-center justify-center rounded-2xl bg-ok-tint text-ok">
              <Check size={28} />
            </span>
            <h1 className="font-display text-4xl sm:text-5xl">
              Password updated
            </h1>
            <p className="text-mute">
              Your new password is saved. Log in to continue to your account.
            </p>
            <ButtonLink to={paths.login} full>
              Go to log in
            </ButtonLink>
          </div>
        ) : (
          <form
            className="m-auto flex w-full max-w-110 flex-col gap-5 py-10"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <Link
              to={paths.login}
              className="inline-flex w-max items-center gap-1.5 text-sm font-bold text-mute transition hover:text-ink"
            >
              <ArrowLeft size={16} />
              Back to log in
            </Link>

            <span className="flex size-12 items-center justify-center rounded-2xl bg-brand-tint text-brand">
              <KeyRound size={24} />
            </span>
            <h1 className="font-display text-4xl sm:text-5xl">
              Set a new password
            </h1>
            <p className="text-mute">
              {email ? (
                <>
                  Choose a strong new password for{" "}
                  <b className="text-ink">{email}</b>.
                </>
              ) : (
                "Choose a strong new password for your Iconic Wealth Hub account."
              )}
            </p>

            {missingLinkParams && (
              <Banner tone="warn" icon={<TriangleAlert size={18} />}>
                This password reset link is incomplete or expired.{" "}
                <Link
                  to={paths.forgotPassword}
                  className="font-bold text-brand underline underline-offset-2"
                >
                  Request a new reset link
                </Link>
                .
              </Banner>
            )}

            <TextField
              label="New password"
              type={showPassword ? "text" : "password"}
              value={password}
              disabled={missingLinkParams}
              onChange={(e) => {
                setPassword(e.target.value);
                setError(null);
              }}
              autoComplete="new-password"
              trailing={
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((v) => !v)}
                  className="flex size-9 items-center justify-center rounded-full text-mute transition hover:bg-soft hover:text-ink"
                >
                  {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
                </button>
              }
            />

            <ul className="-mt-2 flex flex-col gap-1.5">
              {PASSWORD_RULES.map((rule) => {
                const ok = rule.test(password);
                return (
                  <li
                    key={rule.label}
                    className={cn(
                      "flex items-center gap-2 text-xs font-semibold",
                      ok ? "text-ok" : "text-mute",
                    )}
                  >
                    <Check size={14} strokeWidth={ok ? 3 : 2} />
                    {rule.label}
                  </li>
                );
              })}
            </ul>

            <TextField
              label="Confirm new password"
              type={showConfirm ? "text" : "password"}
              value={confirm}
              disabled={missingLinkParams}
              onChange={(e) => {
                setConfirm(e.target.value);
                setError(null);
              }}
              autoComplete="new-password"
              error={mismatch}
              trailing={
                <button
                  type="button"
                  aria-label={showConfirm ? "Hide password" : "Show password"}
                  onClick={() => setShowConfirm((v) => !v)}
                  className="flex size-9 items-center justify-center rounded-full text-mute transition hover:bg-soft hover:text-ink"
                >
                  {showConfirm ? <EyeOff size={19} /> : <Eye size={19} />}
                </button>
              }
            />

            {error && (
              <p
                role="alert"
                className="flex items-start gap-1.5 text-[13px] font-bold text-fail"
              >
                <TriangleAlert size={16} className="mt-0.5 shrink-0" />
                {error}
              </p>
            )}

            {/* The API refuses resets for accounts that aren't active, and most of those are unfinished sign-ups. */}
            {error && /not active/i.test(error) && (
              <p className="text-sm font-semibold text-mute">
                Didn’t finish registering?{" "}
                <Link
                  to={paths.register}
                  state={{ resume: true, email }}
                  className="font-bold text-brand"
                >
                  Continue your registration
                </Link>
              </p>
            )}

            <Button full type="submit" disabled={!canSubmit}>
              {busy ? "Updating password…" : "Reset password"}
            </Button>
          </form>
        )}
      </div>

      <div className="hidden w-155 flex-col justify-center bg-brand-tint p-14 lg:flex">
        <YearCard />
      </div>
    </div>
  );
}
