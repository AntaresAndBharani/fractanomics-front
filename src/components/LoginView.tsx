import { type FormEvent, useState } from "react";
import { AlertCircle, Check, Loader2 } from "lucide-react";
import { ApiError, type AuthUser } from "../api/client";
import type { ThemeMode } from "../types/market";
import { AuthLayout } from "./AuthLayout";
import { PasswordField } from "./PasswordField";

interface LoginViewProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  returnTo: string;
  notice?: "reset" | "expired" | null;
  onSignIn: (username: string, password: string, rememberMe: boolean) => Promise<AuthUser>;
  onNavigateForgot: () => void;
}

export function LoginView({
  theme,
  onToggleTheme,
  returnTo,
  notice,
  onSignIn,
  onNavigateForgot,
}: LoginViewProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setError("Enter both your username and password.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onSignIn(trimmedUser, password, rememberMe);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Unable to sign in right now. Please try again.");
      }
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      theme={theme}
      onToggleTheme={onToggleTheme}
      title="Sign in to Fractanomics"
      subtitle="Enter your portal credentials to access market charts, strategy tools, and your synced portfolio."
    >
      {notice === "reset" && !error && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-emerald-500/60 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2.5 text-xs text-emerald-800 dark:text-emerald-300"
        >
          <Check className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Password updated. Sign in with your new password.</span>
        </div>
      )}

      {notice === "expired" && !error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-amber-500/60 bg-amber-50 dark:bg-amber-950/30 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-300"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Your session expired. Sign in again to continue.</span>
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

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="login-username"
            className="block text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            Username
          </label>
          <input
            id="login-username"
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Enter your username"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            disabled={submitting}
            required
            autoFocus
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0b0f17] px-3 py-2.5 md:py-2 text-base md:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
          />
        </div>

        <PasswordField
          id="login-password"
          label="Password"
          value={password}
          onChange={setPassword}
          placeholder="Enter your password"
          autoComplete="current-password"
          disabled={submitting}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              disabled={submitting}
              className="rounded border-slate-300 dark:border-slate-600 accent-blue-600 w-3.5 h-3.5"
            />
            <span>Keep me signed in (30 days)</span>
          </label>
          <button
            type="button"
            onClick={onNavigateForgot}
            className="font-medium text-blue-600 dark:text-blue-400 hover:underline"
          >
            Forgot your password?
          </button>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 min-h-[44px] md:min-h-[38px] text-sm md:text-xs font-semibold transition-colors disabled:opacity-60"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Signing in…</span>
            </>
          ) : (
            "Sign in"
          )}
        </button>
      </form>

      {returnTo !== "/" && (
        <div className="pt-3 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>After sign in:</span>
          <code className="font-mono text-slate-700 dark:text-slate-300 truncate max-w-[220px]">
            {returnTo}
          </code>
        </div>
      )}
    </AuthLayout>
  );
}
