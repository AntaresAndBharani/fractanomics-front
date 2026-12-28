import type { ReactNode } from "react";
import { Moon, Sun } from "lucide-react";
import type { ThemeMode } from "../types/market";

interface AuthLayoutProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  title: string;
  subtitle: string;
  children: ReactNode;
}

export function AuthLayout({
  theme,
  onToggleTheme,
  title,
  subtitle,
  children,
}: AuthLayoutProps) {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 flex flex-col items-center justify-center px-4 py-8 transition-colors">
      <div className="w-full max-w-md flex items-center justify-between mb-5 px-0.5">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-blue-600 text-white font-bold text-sm flex items-center justify-center shadow-sm">
            F
          </div>
          <div>
            <div className="text-sm font-semibold leading-tight text-slate-900 dark:text-slate-100">
              Fractanomics
            </div>
            <div className="text-[11px] leading-tight text-slate-500 dark:text-slate-400">
              Market Terminal
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          className="min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-slate-700 dark:text-slate-200 hover:opacity-90 inline-flex items-center justify-center transition-opacity"
        >
          {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>

      <main className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] shadow-sm p-5 md:p-6 space-y-5">
        <div className="space-y-1">
          <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            {title}
          </h1>
          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {subtitle}
          </p>
        </div>
        {children}
      </main>

      <p className="mt-4 text-xs text-slate-500 dark:text-slate-400 text-center">
        Private portal · Invite-only access
      </p>
    </div>
  );
}
