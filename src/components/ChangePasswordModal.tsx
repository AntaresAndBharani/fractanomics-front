import { type FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Check, Loader2, X } from "lucide-react";
import { ApiError, type AuthUser } from "../api/client";
import { acquireBodyScrollLock } from "../utils/scrollLock";
import { PasswordField } from "./PasswordField";

interface ChangePasswordModalProps {
  open: boolean;
  onClose: () => void;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<AuthUser>;
}

export function ChangePasswordModal({
  open,
  onClose,
  onChangePassword,
}: ChangePasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setError(null);
    setSuccess(false);
    setSubmitting(false);

    const releaseScrollLock = acquireBodyScrollLock();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => {
      releaseScrollLock();
      window.removeEventListener("keydown", onKeyDown, { capture: true });
    };
  }, [open]);

  if (!open) return null;

  const okLength = newPassword.length >= 12;
  const okMix =
    /[a-z]/.test(newPassword) && /[A-Z]/.test(newPassword) && /\d/.test(newPassword);
  const okMatch = newPassword.length > 0 && newPassword === confirmPassword;
  const canSubmit = currentPassword.length > 0 && okLength && okMix && okMatch && !submitting;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    setSuccess(false);
    try {
      await onChangePassword(currentPassword, newPassword);
      setSuccess(true);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSubmitting(false);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Unable to update password right now.");
      }
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/60 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-password-title"
        className="w-full md:max-w-md rounded-t-2xl md:rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] shadow-xl max-h-[92dvh] md:max-h-[90vh] overflow-y-auto md:mx-4 pb-[max(16px,env(safe-area-inset-bottom))] md:pb-0"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-700">
          <h2
            id="change-password-title"
            className="text-sm font-semibold text-slate-900 dark:text-slate-100"
          >
            Change password
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:opacity-90 inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {success && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg border border-emerald-500/60 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2.5 text-xs text-emerald-800 dark:text-emerald-300"
            >
              <Check className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Password updated. All other devices have been signed out.</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-500/60 bg-rose-50 dark:bg-rose-950/30 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <PasswordField
            id="change-current-password"
            label="Current password"
            value={currentPassword}
            onChange={setCurrentPassword}
            placeholder="Enter current password"
            autoComplete="current-password"
            disabled={submitting}
            autoFocus
          />

          <PasswordField
            id="change-new-password"
            label="New password"
            value={newPassword}
            onChange={setNewPassword}
            placeholder="At least 12 characters"
            autoComplete="new-password"
            disabled={submitting}
          />

          <PasswordField
            id="change-confirm-password"
            label="Confirm new password"
            value={confirmPassword}
            onChange={setConfirmPassword}
            placeholder="Re-enter new password"
            autoComplete="new-password"
            disabled={submitting}
          />

          <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
            <div className={okLength ? "text-emerald-700 dark:text-emerald-400" : ""}>
              {okLength ? "✓" : "•"} At least 12 characters
            </div>
            <div className={okMix ? "text-emerald-700 dark:text-emerald-400" : ""}>
              {okMix ? "✓" : "•"} Upper &amp; lowercase letters plus a number
            </div>
            <div className={okMatch ? "text-emerald-700 dark:text-emerald-400" : ""}>
              {okMatch ? "✓" : "•"} Passwords match
            </div>
          </div>

          <div className="flex flex-col-reverse md:flex-row justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 min-h-[44px] md:min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-sm md:text-xs font-medium hover:opacity-90"
            >
              {success ? "Done" : "Cancel"}
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex items-center justify-center gap-2 px-4 min-h-[44px] md:min-h-[36px] rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm md:text-xs font-semibold disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Updating…</span>
                </>
              ) : (
                "Update password"
              )}
            </button>
          </div>
        </form>
      </div>
    </div>,
    window.document.body
  );
}
