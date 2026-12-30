import { useEffect, useRef, useState } from "react";
import { ChevronDown, KeyRound, Landmark, Loader2, LogOut, Smartphone, User } from "lucide-react";
import type { AuthUser } from "../api/client";

interface AccountMenuProps {
  user: AuthUser;
  compact?: boolean;
  onOpenIbkr?: () => void;
  ibkrConnected?: boolean;
  ibkrHasError?: boolean;
  onOpenChangePassword: () => void;
  onSignOut: () => Promise<void>;
  onSignOutAll: () => Promise<void>;
}

export function AccountMenu({
  user,
  compact = false,
  onOpenIbkr,
  ibkrConnected = false,
  ibkrHasError = false,
  onOpenChangePassword,
  onSignOut,
  onSignOutAll,
}: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<"single" | "all" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleKey, { capture: true });
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleKey, { capture: true });
    };
  }, [open]);

  const handleSignOut = async (mode: "single" | "all") => {
    setBusyAction(mode);
    setActionError(null);
    try {
      if (mode === "all") {
        await onSignOutAll();
      } else {
        await onSignOut();
      }
      setOpen(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Sign out failed. Please try again.");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      {compact ? (
        <button
          type="button"
          onClick={() => {
            setActionError(null);
            setOpen((prev) => !prev);
          }}
          aria-label="Account menu"
          aria-haspopup="menu"
          aria-expanded={open}
          data-testid="account-menu-trigger"
          className={`min-w-[44px] min-h-[44px] rounded-lg border flex items-center justify-center transition-colors ${
            open
              ? "border-blue-500 bg-blue-600 text-white"
              : "border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:opacity-90"
          }`}
        >
          <User className="w-4 h-4" />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => {
            setActionError(null);
            setOpen((prev) => !prev);
          }}
          aria-haspopup="menu"
          aria-expanded={open}
          data-testid="account-menu-trigger"
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
            open
              ? "border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300"
              : "border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:opacity-90"
          }`}
        >
          <User className="w-3.5 h-3.5" />
          <span className="max-w-[120px] truncate">{user.username}</span>
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
      )}

      {open && (
        <div
          role="menu"
          aria-label="Account menu"
          className="absolute right-0 mt-2 w-60 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] shadow-lg overflow-hidden z-50"
        >
          <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17]">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {user.username}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {user.email}
            </div>
          </div>

          {actionError && (
            <div
              role="alert"
              className="px-3.5 py-2 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/30 border-b border-rose-200 dark:border-rose-900/50"
            >
              {actionError}
            </div>
          )}

          <div className="p-1.5 space-y-0.5 text-xs">
            {onOpenIbkr && (
              <button
                type="button"
                role="menuitem"
                disabled={busyAction !== null}
                onClick={() => {
                  setOpen(false);
                  onOpenIbkr();
                }}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 text-left disabled:opacity-50"
              >
                <span className="flex items-center gap-2.5">
                  <Landmark className="w-3.5 h-3.5 shrink-0 text-indigo-500" />
                  <span>IBKR Account</span>
                </span>
                <span
                  className={`font-mono text-[10px] ${
                    ibkrHasError
                      ? "text-rose-500"
                      : ibkrConnected
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-slate-400"
                  }`}
                >
                  {ibkrHasError ? "Error" : ibkrConnected ? "Connected" : "Connect"}
                </span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              disabled={busyAction !== null}
              onClick={() => {
                setOpen(false);
                onOpenChangePassword();
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 text-left disabled:opacity-50"
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span>Change password</span>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={busyAction !== null}
              onClick={() => void handleSignOut("single")}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 text-left disabled:opacity-50"
            >
              {busyAction === "single" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <LogOut className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{busyAction === "single" ? "Signing out…" : "Sign out"}</span>
            </button>

            <div className="my-1 border-t border-slate-200 dark:border-slate-700" />

            <button
              type="button"
              role="menuitem"
              disabled={busyAction !== null}
              onClick={() => void handleSignOut("all")}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-left disabled:opacity-50"
            >
              {busyAction === "all" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Smartphone className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {busyAction === "all" ? "Signing out…" : "Sign out of all devices"}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
