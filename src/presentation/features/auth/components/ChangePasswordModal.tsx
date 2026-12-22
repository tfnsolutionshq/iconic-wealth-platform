import { useState } from "react";
import { Eye, EyeOff, TriangleAlert } from "lucide-react";
import { isStrongPassword } from "@/domain/rules";
import { useServices } from "../../../contexts/ServicesContext";
import { useToast } from "../../../contexts/ToastContext";
import { Button, Modal, TextField } from "../../../design-system";

function PasswordField({
  label,
  value,
  autoComplete,
  disabled,
  error,
  onChange,
}: {
  label: string;
  value: string;
  autoComplete: "current-password" | "new-password";
  disabled: boolean;
  error?: string;
  onChange: (value: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <TextField
      label={label}
      type={visible ? "text" : "password"}
      value={value}
      autoComplete={autoComplete}
      disabled={disabled}
      error={error}
      onChange={(e) => onChange(e.target.value)}
      trailing={
        <button
          type="button"
          aria-label={visible ? "Hide password" : "Show password"}
          onClick={() => setVisible((v) => !v)}
          className="flex size-9 items-center justify-center rounded-full text-mute hover:bg-soft hover:text-ink"
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      }
    />
  );
}

/** Changes the signed-in user's own password. Shared by members and admins. */
export function ChangePasswordModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { repos } = useServices();
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const valid = current.length > 0 && isStrongPassword(next) && next === confirm;

  const close = () => {
    setCurrent("");
    setNext("");
    setConfirm("");
    setError(null);
    onClose();
  };

  const edit = (set: (value: string) => void) => (value: string) => {
    set(value);
    setError(null);
  };

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!repos.auth.changePassword)
        throw new Error("Changing your password is not available right now.");
      const message = await repos.auth.changePassword({
        currentPassword: current,
        password: next,
        passwordConfirmation: confirm,
      });
      close();
      toast(message || "Password updated.");
    } catch (e) {
      setError((e as Error).message || "Could not update your password.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Change password"
      onClose={() => {
        if (!busy) close();
      }}
      footer={
        <>
          <Button variant="outline" size="md" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button
            size="md"
            disabled={!valid || busy}
            onClick={() => void submit()}
          >
            {busy ? "Updating…" : "Update password"}
          </Button>
        </>
      }
    >
      <PasswordField
        label="Current password"
        value={current}
        autoComplete="current-password"
        disabled={busy}
        onChange={edit(setCurrent)}
      />
      <PasswordField
        label="New password"
        value={next}
        autoComplete="new-password"
        disabled={busy}
        onChange={edit(setNext)}
        error={
          next && !isStrongPassword(next)
            ? "Use at least 8 characters, with upper and lower case letters and a number."
            : undefined
        }
      />
      <PasswordField
        label="Confirm new password"
        value={confirm}
        autoComplete="new-password"
        disabled={busy}
        onChange={edit(setConfirm)}
        error={
          confirm && confirm !== next ? "Passwords don’t match." : undefined
        }
      />
      {error && (
        <p
          role="alert"
          className="flex items-center gap-1.5 text-[13px] font-bold text-fail"
        >
          <TriangleAlert size={14} />
          {error}
        </p>
      )}
    </Modal>
  );
}
