import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, Check, Mail, TriangleAlert } from "lucide-react";
import { isEmail } from "@/domain/rules";
import { useServices } from "../../../contexts/ServicesContext";
import { useToast } from "../../../contexts/ToastContext";
import {
  Banner,
  Button,
  ButtonLink,
  Logo,
  TextField,
} from "../../../design-system";
import { YearCard } from "../../website/components/HomePageComponents/YearCard";
import { paths } from "../../../routes/paths";

const DEFAULT_SUCCESS =
  "If the email is registered, a password reset link has been sent.";

export function ForgotPasswordPage() {
  const { repos } = useServices();
  const toast = useToast();
  const [params] = useSearchParams();
  const [email, setEmail] = useState(() => params.get("email") ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentMessage, setSentMessage] = useState<string | null>(null);

  const submit = async () => {
    const trimmed = email.trim();
    if (!isEmail(trimmed)) {
      setError("Enter a valid email address.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const msg = await repos.auth.requestPasswordReset(trimmed);
      const finalMsg = msg || DEFAULT_SUCCESS;
      setSentMessage(finalMsg);
      toast(finalMsg);
    } catch (e) {
      setError(
        e instanceof Error && e.message
          ? e.message
          : "We couldn’t send the reset link right now. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen">
      <div className="flex flex-1 flex-col px-5 py-10 lg:px-16">
        <Logo />

        {sentMessage ? (
          <div className="m-auto flex w-full max-w-110 flex-col gap-5 py-10">
            <span className="flex size-14 items-center justify-center rounded-2xl bg-brand-tint text-brand">
              <Mail size={28} />
            </span>
            <h1 className="font-display text-4xl sm:text-5xl">
              Check your email
            </h1>
            <Banner tone="info" icon={<Check size={18} />}>
              {sentMessage}
            </Banner>
            <p className="text-sm font-semibold leading-relaxed text-mute">
              We sent instructions to <b className="text-ink">{email.trim()}</b>
              . Open the link in your email to choose a new password. Don’t
              forget to check your spam folder if you don’t see it within a few
              minutes.
            </p>
            <div className="flex flex-col gap-2.5">
              <ButtonLink to={paths.login} full>
                Back to log in
              </ButtonLink>
              <Button
                variant="outline"
                full
                disabled={busy}
                onClick={() => void submit()}
              >
                {busy ? "Sending…" : "Resend reset link"}
              </Button>
            </div>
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
            <h1 className="font-display text-4xl sm:text-5xl">
              Forgot password?
            </h1>
            <p className="text-mute">
              Enter the email address on your Iconic Wealth Hub account and
              we’ll send you a link to reset your password.
            </p>
            <TextField
              label="Email address"
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError(null);
              }}
              placeholder="you@example.com"
              autoComplete="email"
              error={error ?? undefined}
            />
            {error && (
              <p
                role="alert"
                className="-mt-2 flex items-start gap-1.5 text-[13px] font-bold text-fail sr-only"
              >
                <TriangleAlert size={16} />
                {error}
              </p>
            )}
            <Button full type="submit" disabled={busy || !email.trim()}>
              {busy ? "Sending reset link…" : "Send reset link"}
            </Button>
            <p className="text-center text-[13px] font-semibold text-mute">
              Remembered your password?{" "}
              <Link className="font-bold text-brand" to={paths.login}>
                Log in
              </Link>
            </p>
            <p className="-mt-3 text-center text-[13px] font-semibold text-mute">
              Never created a password?{" "}
              <Link
                className="font-bold text-brand"
                to={paths.register}
                state={{ resume: true, email: email.trim() }}
              >
                Continue your registration
              </Link>
            </p>
          </form>
        )}
      </div>

      <div className="hidden w-155 flex-col justify-center bg-brand-tint p-14 lg:flex">
        <YearCard />
      </div>
    </div>
  );
}
