import { type FormEvent, useEffect, useState } from "react";
import { AlertCircle, Check, Loader2 } from "lucide-react";
import { ApiError, confirmPasswordReset } from "../api/client";
import type { ThemeMode } from "../types/market";
import { AuthLayout } from "./AuthLayout";
import { PasswordField } from "./PasswordField";

interface ResetPasswordViewProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  initialToken: string;
  onResetSuccess: () => void;
  onRequestNewLink: () => void;
  onBackToLogin: () => void;
}

function RuleRow({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div
      className={`flex items-center gap-2 text-xs ${
        ok ? "text-emerald-700 dark:text-emerald-400" : "text-slate-500 dark:text-slate-400"
      }`}
    >
      <span
        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
          ok
            ? "border-emerald-500 bg-emerald-500/10"
            : "border-slate-300 dark:border-slate-600"
        }`}
      >
        {ok && <Check className="w-2.5 h-2.5" />}
      </span>
      <span>{label}</span>
    </div>
  );
}

export function ResetPasswordView({
  theme,
  onToggleTheme,
  initialToken,
  onResetSuccess,
  onRequestNewLink,
  onBackToLogin,
}: ResetPasswordViewProps) {
  const [token] = useState(initialToken.trim());
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [tokenInvalid, setTokenInvalid] = useState(initialToken.trim().length < 16);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Strip the reset token from the URL bar promptly so it does not linger in browser history.
    if (window.location.search.includes("token=")) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  const okLength = newPassword.length >= 12;
  const okMix =
    /[a-z]/.test(newPassword) && /[A-Z]/.test(newPassword) && /\d/.test(newPassword);
  const okMatch = newPassword.length > 0 && newPassword === confirmPassword;
  const canSubmit = okLength && okMix && okMatch && !submitting;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      await confirmPasswordReset(token, newPassword);
      onResetSuccess();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "INVALID_RESET_TOKEN" || err.status === 400) {
          setTokenInvalid(true);
        }
        setError(err.message);
      } else {
        setError("Unable to update your password right now. Please try again.");
      }
      setSubmitting(false);
    }
  };

  if (tokenInvalid) {
    return (
      <AuthLayout
        theme={theme}
        onToggleTheme={onToggleTheme}
        title="Reset link unavailable"
        subtitle="For your security, password reset links expire after 30 minutes and can only be used once."
      >
        <div
          role="alert"
          className="rounded-lg border border-rose-500/60 bg-rose-50 dark:bg-rose-950/30 p-4 space-y-2"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>This reset link has expired or was already used</span>
          </div>
          <p className="text-xs text-slate-700 dark:text-slate-300">
            {error ?? "Request a fresh link to set a new password for your account."}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={onRequestNewLink}
            className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 min-h-[44px] md:min-h-[38px] text-sm md:text-xs font-semibold transition-colors"
          >
            Request a new reset link
          </button>
          <button
            type="button"
            onClick={onBackToLogin}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 px-4 min-h-[44px] md:min-h-[38px] text-sm md:text-xs font-medium hover:opacity-90 transition-opacity"
          >
            Back to Sign in
          </button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      theme={theme}
      onToggleTheme={onToggleTheme}
      title="Set a new password"
      subtitle="Updating your password will sign out all other active devices."
    >
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-500/60 bg-rose-50 dark:bg-rose-950/30 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <PasswordField
          id="reset-new-password"
          label="New password"
          value={newPassword}
          onChange={setNewPassword}
          placeholder="Create a strong password"
          autoComplete="new-password"
          disabled={submitting}
          autoFocus
        />

        <PasswordField
          id="reset-confirm-password"
          label="Confirm new password"
          value={confirmPassword}
          onChange={setConfirmPassword}
          placeholder="Re-enter your new password"
          autoComplete="new-password"
          disabled={submitting}
        />

        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] p-3 space-y-1.5">
          <div className="text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
            Password requirements
          </div>
          <RuleRow ok={okLength} label="At least 12 characters" />
          <RuleRow ok={okMix} label="Upper & lowercase letters plus a number" />
          <RuleRow ok={okMatch} label="Passwords match" />
        </div>

        <button
          type="submit"
          disabled={!canSubmit}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 min-h-[44px] md:min-h-[38px] text-sm md:text-xs font-semibold transition-colors disabled:opacity-50"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Saving password…</span>
            </>
          ) : (
            "Save new password"
          )}
        </button>
      </form>
    </AuthLayout>
  );
}
