import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountMenu } from "./components/AccountMenu";
import { ChangePasswordModal } from "./components/ChangePasswordModal";
import { ForgotPasswordView } from "./components/ForgotPasswordView";
import { LoginView } from "./components/LoginView";
import { ResetPasswordView } from "./components/ResetPasswordView";
import { buildLoginHref, parseAuthRoute, sanitizeReturnTo } from "./utils/urlState";
import type { AuthUser } from "./api/client";

const TEST_USER: AuthUser = {
  user_id: "usr_1",
  username: "testuser",
  email: "testuser@example.com",
  session_expires_at: "2026-12-29T12:00:00Z",
  remember_me: true,
};

describe("auth url helpers", () => {
  it("parses auth routes and sanitizes returnTo against open redirects", () => {
    expect(parseAuthRoute("/login")).toBe("login");
    expect(parseAuthRoute("/forgot-password/")).toBe("forgot-password");
    expect(parseAuthRoute("/reset-password")).toBe("reset-password");
    expect(parseAuthRoute("/entries")).toBeNull();

    expect(sanitizeReturnTo("/entries?window=1Y")).toBe("/entries?window=1Y");
    expect(sanitizeReturnTo("https://evil.example.com")).toBe("/");
    expect(sanitizeReturnTo("//evil.example.com")).toBe("/");
    expect(sanitizeReturnTo("/\\evil")).toBe("/");
    expect(sanitizeReturnTo("/login")).toBe("/");
    expect(sanitizeReturnTo("/reset-password?token=abc")).toBe("/");

    expect(sanitizeReturnTo("/comparator?base=US500&assets=BTC,ETH#x")).toBe(
      "/comparator?base=US500&assets=BTC,ETH#x"
    );
    expect(buildLoginHref("/comparator", "expired")).toBe(
      "/login?returnTo=%2Fcomparator&notice=expired"
    );
    expect(buildLoginHref("/", "reset")).toBe("/login?notice=reset");
  });

  it("rejects returnTo values the URL parser would normalize off-origin", () => {
    // Tab/newline/CR are stripped by the WHATWG URL parser -> "//evil.example".
    for (const payload of [
      "/\t/evil.example",
      "/\n/evil.example",
      "/\r/evil.example",
      "/\u0000/evil.example",
      "/ /evil.example",
      "/\u007f/evil.example",
    ]) {
      expect(sanitizeReturnTo(payload)).toBe("/");
    }
    // Dot-segments that resolve into an auth screen are rejected too.
    expect(sanitizeReturnTo("/entries/../login")).toBe("/");
    expect(sanitizeReturnTo("/./reset-password?token=abc")).toBe("/");
    // Decoded tab from a ?returnTo=%2F%09%2Fevil.example login link.
    const params = new URLSearchParams("returnTo=%2F%09%2Fevil.example");
    expect(sanitizeReturnTo(params.get("returnTo"))).toBe("/");
    expect(buildLoginHref("/\t/evil.example")).toBe("/login");
  });
});

describe("auth screens & account menu", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/login");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.style.overflow = "";
  });

  it("LoginView submits credentials with remember_me, toggles password visibility, and shows errors", async () => {
    const user = userEvent.setup();
    const onSignIn = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce(TEST_USER);

    render(
      <LoginView
        theme="dark"
        onToggleTheme={vi.fn()}
        returnTo="/entries"
        notice="reset"
        onSignIn={onSignIn}
        onNavigateForgot={vi.fn()}
      />
    );

    expect(screen.getByText(/Password updated/i)).toBeInTheDocument();
    expect(screen.getByText("/entries")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Username"), "testuser");
    const pwdInput = screen.getByLabelText("Password");
    await user.type(pwdInput, "StrongPass123");
    expect(pwdInput).toHaveAttribute("type", "password");

    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(pwdInput).toHaveAttribute("type", "text");

    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() =>
      expect(onSignIn).toHaveBeenLastCalledWith("testuser", "StrongPass123", true)
    );
  });

  it("ForgotPasswordView uses a generic placeholder with no hardcoded identifiers", () => {
    render(
      <ForgotPasswordView
        theme="dark"
        onToggleTheme={vi.fn()}
        onBackToLogin={vi.fn()}
      />
    );

    const input = screen.getByLabelText("Username or email") as HTMLInputElement;
    expect(input.placeholder).toBe("Enter your username or email");
    expect(input.value).toBe("");
    const leaked = new RegExp(["frct" + "trdr", "fractanomics@" + "gmail\\.com"].join("|"), "i");
    expect(document.body.innerHTML).not.toMatch(leaked);
  });

  it("ForgotPasswordView submits identifier and renders non-enumerating confirmation", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ ok: true, message: "sent" }), { status: 200 })
      )
    );

    render(
      <ForgotPasswordView
        theme="dark"
        onToggleTheme={vi.fn()}
        onBackToLogin={vi.fn()}
      />
    );

    await user.type(screen.getByLabelText("Username or email"), "testuser");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    await waitFor(() => expect(screen.getByText(/Reset link requested/i)).toBeInTheDocument());
  });

  it("ResetPasswordView strips token from URL bar, validates policy, and submits", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/reset-password?token=valid_token_1234567890");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, message: "updated" }), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);
    const onResetSuccess = vi.fn();

    render(
      <ResetPasswordView
        theme="dark"
        onToggleTheme={vi.fn()}
        initialToken="valid_token_1234567890"
        onResetSuccess={onResetSuccess}
        onRequestNewLink={vi.fn()}
        onBackToLogin={vi.fn()}
      />
    );

    expect(window.location.search).toBe("");
    const submit = screen.getByRole("button", { name: "Save new password" });
    expect(submit).toBeDisabled();

    await user.type(screen.getByLabelText("New password"), "StrongPass123");
    await user.type(screen.getByLabelText("Confirm new password"), "StrongPass123");
    expect(submit).not.toBeDisabled();

    await user.click(submit);
    await waitFor(() => expect(onResetSuccess).toHaveBeenCalledTimes(1));
  });

  it("ResetPasswordView shows expired/invalid state for short token", () => {
    render(
      <ResetPasswordView
        theme="dark"
        onToggleTheme={vi.fn()}
        initialToken="bad"
        onResetSuccess={vi.fn()}
        onRequestNewLink={vi.fn()}
        onBackToLogin={vi.fn()}
      />
    );
    expect(screen.getByRole("alert")).toHaveTextContent(/expired or was already used/i);
  });

  it("AccountMenu opens dropdown, invokes Change password, Sign out, and Sign out of all devices", async () => {
    const user = userEvent.setup();
    const onOpenChangePassword = vi.fn();
    const onSignOut = vi.fn().mockResolvedValue(undefined);
    const onSignOutAll = vi.fn().mockResolvedValue(undefined);

    render(
      <AccountMenu
        user={TEST_USER}
        onOpenChangePassword={onOpenChangePassword}
        onSignOut={onSignOut}
        onSignOutAll={onSignOutAll}
      />
    );

    await user.click(screen.getByTestId("account-menu-trigger"));
    expect(screen.getByText("testuser@example.com")).toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Change password" }));
    expect(onOpenChangePassword).toHaveBeenCalledTimes(1);

    await user.click(screen.getByTestId("account-menu-trigger"));
    await user.click(screen.getByRole("menuitem", { name: "Sign out" }));
    await waitFor(() => expect(onSignOut).toHaveBeenCalledTimes(1));

    await user.click(screen.getByTestId("account-menu-trigger"));
    await user.click(screen.getByRole("menuitem", { name: "Sign out of all devices" }));
    await waitFor(() => expect(onSignOutAll).toHaveBeenCalledTimes(1));
  });

  it("ChangePasswordModal validates matching strong password and supports Escape close", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onChangePassword = vi.fn().mockResolvedValue(TEST_USER);

    render(
      <ChangePasswordModal
        open={true}
        onClose={onClose}
        onChangePassword={onChangePassword}
      />
    );

    await user.type(screen.getByLabelText("Current password"), "OldPassword123");
    await user.type(screen.getByLabelText("New password"), "NewPassword456");
    await user.type(screen.getByLabelText("Confirm new password"), "NewPassword456");
    await user.click(screen.getByRole("button", { name: "Update password" }));
    await waitFor(() =>
      expect(onChangePassword).toHaveBeenCalledWith("OldPassword123", "NewPassword456")
    );
    expect(screen.getByRole("status")).toHaveTextContent(/all other devices/i);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("ChangePasswordModal keeps typed input when the parent re-renders with a new onClose", async () => {
    const user = userEvent.setup();
    const onChangePassword = vi.fn().mockResolvedValue(TEST_USER);
    const { rerender } = render(
      <ChangePasswordModal
        open={true}
        onClose={() => undefined}
        onChangePassword={onChangePassword}
      />
    );

    await user.type(screen.getByLabelText("Current password"), "OldPassword123");
    rerender(
      <ChangePasswordModal
        open={true}
        onClose={() => undefined}
        onChangePassword={onChangePassword}
      />
    );
    expect(screen.getByLabelText("Current password")).toHaveValue("OldPassword123");
  });

  it("clearUserLocalCaches clears all real user-scoped localStorage keys and IndexedDB while preserving theme", async () => {
    const { clearUserLocalCaches } = await import("./hooks/useAuth");
    const deleteDatabase = vi.fn();
    Object.defineProperty(window, "indexedDB", {
      value: { deleteDatabase },
      configurable: true,
    });

    window.localStorage.setItem("fractanomics.theme", "light");
    window.localStorage.setItem("fractanomics.portfolio.key", "secret");
    window.localStorage.setItem("fractanomics.watchlists", "[]");
    window.localStorage.setItem("fractanomics.watchlist.activeId", "wl-1");
    window.localStorage.setItem("fractanomics.watchlist.pinned", '["US500"]');
    window.localStorage.setItem("fractanomics.watchlist.custom", "[]");
    window.localStorage.setItem("fractanomics.sidebar.state", '{"tab":"pinned"}');

    clearUserLocalCaches();

    expect(window.localStorage.getItem("fractanomics.theme")).toBe("light");
    expect(window.localStorage.getItem("fractanomics.portfolio.key")).toBeNull();
    expect(window.localStorage.getItem("fractanomics.watchlists")).toBeNull();
    expect(window.localStorage.getItem("fractanomics.watchlist.activeId")).toBeNull();
    expect(window.localStorage.getItem("fractanomics.watchlist.pinned")).toBeNull();
    expect(window.localStorage.getItem("fractanomics.watchlist.custom")).toBeNull();
    expect(window.localStorage.getItem("fractanomics.sidebar.state")).toBeNull();
    expect(deleteDatabase).toHaveBeenCalledWith("fractanomics-cache-v1");
  });

  it("App clears stale authenticated session when completing /reset-password and shows reset banner", async () => {
    const user = userEvent.setup();
    const { default: App } = await import("./App");
    window.history.replaceState(null, "", "/reset-password?token=valid_token_1234567890");
    window.localStorage.setItem("fractanomics.watchlist.activeId", "wl-stale");

    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url === "/api/v1/auth/me") {
          return Promise.resolve(new Response(JSON.stringify(TEST_USER), { status: 200 }));
        }
        if (url === "/api/v1/auth/reset-password") {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, message: "updated" }), { status: 200 })
          );
        }
        return Promise.resolve(new Response("{}", { status: 404 }));
      })
    );

    render(<App />);
    await user.type(screen.getByLabelText("New password"), "StrongPass123");
    await user.type(screen.getByLabelText("Confirm new password"), "StrongPass123");
    await user.click(screen.getByRole("button", { name: "Save new password" }));

    await waitFor(() =>
      expect(screen.getByText(/Password updated\. Sign in with your new password\./i)).toBeInTheDocument()
    );
    expect(window.location.pathname).toBe("/login");
    expect(window.location.search).toBe("?notice=reset");
    expect(window.localStorage.getItem("fractanomics.watchlist.activeId")).toBeNull();
  });
});
