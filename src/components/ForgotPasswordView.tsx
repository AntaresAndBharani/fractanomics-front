import { type FormEvent, useState } from "react";
import { AlertCircle, Loader2, Mail } from "lucide-react";
import { ApiError, requestPasswordReset } from "../api/client";
import type { ThemeMode } from "../types/market";
import { AuthLayout } from "./AuthLayout";

interface ForgotPasswordViewProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onBackToLogin: () => void;
}

export function ForgotPasswordView({
  theme,
  onToggleTheme,
  onBackToLogin,
}: ForgotPasswordViewProps) {
  const [identifier, setIdentifier] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = identifier.trim();
    if (!cleaned) {
      setError("Enter your username or email address.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await requestPasswordReset(cleaned);
      setSubmitted(true);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Unable to send a reset link right now. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <AuthLayout
        theme={theme}
        onToggleTheme={onToggleTheme}
        title="Check your email"
        subtitle="Password reset instructions are on the way if an account matches."
      >
        <div
          role="status"
          className="rounded-lg border border-emerald-500/60 bg-emerald-50 dark:bg-emerald-950/30 p-4 space-y-2"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
            <Mail className="w-4 h-4 shrink-0" />
            <span>Reset link requested</span>
          </div>
          <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
            If an account exists for{" "}
            <code className="font-mono text-slate-900 dark:text-slate-100">
              {identifier.trim()}
            </code>
            , we sent a single-use password reset link valid for{" "}
            <strong>30 minutes</strong>.
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Didn&apos;t receive it? Check your spam folder or wait 60 seconds before requesting
            another link.
          </p>
        </div>

        <button
          type="button"
          onClick={onBackToLogin}
          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 px-4 min-h-[44px] md:min-h-[38px] text-sm md:text-xs font-medium hover:opacity-90 transition-opacity"
        >
          Back to Sign in
        </button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      theme={theme}
      onToggleTheme={onToggleTheme}
      title="Forgot your password?"
      subtitle="Enter your username or email address and we'll send you a one-time link to set a new password."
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
        <div className="space-y-1.5">
          <label
            htmlFor="forgot-identifier"
            className="block text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            Username or email
          </label>
          <input
            id="forgot-identifier"
            type="text"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="Enter your username or email"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            disabled={submitting}
            required
            autoFocus
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0b0f17] px-3 py-2.5 md:py-2 text-base md:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 min-h-[44px] md:min-h-[38px] text-sm md:text-xs font-semibold transition-colors disabled:opacity-60"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Sending link…</span>
            </>
          ) : (
            "Send reset link"
          )}
        </button>
      </form>

      <div className="text-center pt-1">
        <button
          type="button"
          onClick={onBackToLogin}
          className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
        >
          Back to Sign in
        </button>
      </div>
    </AuthLayout>
  );
}
