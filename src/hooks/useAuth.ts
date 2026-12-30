import { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  type AuthUser,
  changePassword as apiChangePassword,
  fetchCurrentUser,
  login as apiLogin,
  logout as apiLogout,
  logoutAll as apiLogoutAll,
  setUnauthorizedHandler,
} from "../api/client";
import { SIDEBAR_STATE_STORAGE_KEY } from "../components/sidebar/types";
import {
  ACTIVE_WATCHLIST_STORAGE_KEY,
  CUSTOM_INSTRUMENTS_STORAGE_KEY,
  PINNED_WATCHLIST_STORAGE_KEY,
  WATCHLISTS_STORAGE_KEY,
} from "./usePinnedWatchlist";
import { IBKR_LIVE_OVERLAY_KEY, IBKR_MASK_IDS_KEY } from "./useIbkrAccount";
import { PORTFOLIO_KEY_STORAGE_KEY } from "./usePortfolioSync";
import { clearRecentEntriesMemoryCache } from "./useRecentEntries";

export type AuthStatus = "checking" | "authenticated" | "unauthenticated" | "error";

const USER_LOCAL_STORAGE_KEYS = [
  PORTFOLIO_KEY_STORAGE_KEY,
  WATCHLISTS_STORAGE_KEY,
  ACTIVE_WATCHLIST_STORAGE_KEY,
  PINNED_WATCHLIST_STORAGE_KEY,
  CUSTOM_INSTRUMENTS_STORAGE_KEY,
  SIDEBAR_STATE_STORAGE_KEY,
  IBKR_LIVE_OVERLAY_KEY,
  IBKR_MASK_IDS_KEY,
];

const CACHE_IDB_NAME = "fractanomics-cache-v1";

export function clearUserLocalCaches(): void {
  clearRecentEntriesMemoryCache();
  try {
    for (const key of USER_LOCAL_STORAGE_KEYS) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors in restricted environments.
  }
  try {
    if (
      typeof window.indexedDB !== "undefined" &&
      typeof window.indexedDB.deleteDatabase === "function"
    ) {
      window.indexedDB.deleteDatabase(CACHE_IDB_NAME);
    }
  } catch {
    // Ignore IndexedDB cleanup errors.
  }
}

export interface UseAuthResult {
  status: AuthStatus;
  user: AuthUser | null;
  error: string | null;
  sessionExpired: boolean;
  retryCheck: () => void;
  signIn: (username: string, password: string, rememberMe: boolean) => Promise<AuthUser>;
  signOut: () => Promise<void>;
  signOutAll: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<AuthUser>;
  clearLocalSession: () => void;
  clearSessionExpired: () => void;
}

export function useAuth(): UseAuthResult {
  const [status, setStatus] = useState<AuthStatus>("checking");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [checkNonce, setCheckNonce] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setStatus("checking");
    setError(null);

    fetchCurrentUser(controller.signal)
      .then((me) => {
        if (!active) return;
        setUser(me);
        setStatus("authenticated");
        setSessionExpired(false);
      })
      .catch((err: unknown) => {
        if (!active || controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) {
          setUser(null);
          setStatus("unauthenticated");
          return;
        }
        setUser(null);
        setError(
          err instanceof Error
            ? err.message
            : "Unable to verify session status right now."
        );
        setStatus("error");
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [checkNonce]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      setStatus("unauthenticated");
      setSessionExpired(true);
    });
    return () => {
      setUnauthorizedHandler(null);
    };
  }, []);

  const retryCheck = useCallback(() => {
    setCheckNonce((n) => n + 1);
  }, []);

  const signIn = useCallback(
    async (username: string, password: string, rememberMe: boolean): Promise<AuthUser> => {
      const authed = await apiLogin(username, password, rememberMe);
      setUser(authed);
      setStatus("authenticated");
      setError(null);
      setSessionExpired(false);
      return authed;
    },
    []
  );

  const clearLocalSession = useCallback(() => {
    clearUserLocalCaches();
    setUser(null);
    setStatus("unauthenticated");
    setSessionExpired(false);
  }, []);

  const signOut = useCallback(async (): Promise<void> => {
    await apiLogout();
    clearLocalSession();
  }, [clearLocalSession]);

  const signOutAll = useCallback(async (): Promise<void> => {
    await apiLogoutAll();
    clearLocalSession();
  }, [clearLocalSession]);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<AuthUser> => {
      const updated = await apiChangePassword(currentPassword, newPassword);
      setUser(updated);
      setStatus("authenticated");
      return updated;
    },
    []
  );

  const clearSessionExpired = useCallback(() => {
    setSessionExpired(false);
  }, []);

  return {
    status,
    user,
    error,
    sessionExpired,
    retryCheck,
    signIn,
    signOut,
    signOutAll,
    changePassword,
    clearLocalSession,
    clearSessionExpired,
  };
}
