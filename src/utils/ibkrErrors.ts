export interface IbkrErrorPresentation {
  title: string;
  description: string;
  hint?: string;
  tone: "error" | "warning";
  primaryAction: "retry" | "token";
}

const TOKEN_ERROR_CODES = new Set([
  "IBKR_TOKEN_INVALID",
  "IBKR_QUERY_INVALID",
  "IBKR_REQUEST_INVALID",
  "IBKR_NOT_CONNECTED",
]);

const RATE_LIMIT_ERROR_CODES = new Set(["IBKR_RATE_LIMITED", "RATE_LIMITED"]);

export function describeIbkrError(
  errorCode: string | null | undefined,
  errorMessage: string
): IbkrErrorPresentation {
  const code = (errorCode ?? "").trim().toUpperCase();
  const message = errorMessage.trim() || "IBKR sync failed. Please try again.";

  if (TOKEN_ERROR_CODES.has(code)) {
    const title =
      code === "IBKR_TOKEN_INVALID"
        ? "IBKR Flex token is invalid or expired"
        : code === "IBKR_NOT_CONNECTED"
          ? "IBKR Flex account is not connected"
          : "IBKR Flex query configuration is invalid";
    return {
      title,
      description: message,
      tone: "error",
      primaryAction: "token",
    };
  }

  if (code === "IBKR_UPSTREAM_UNAVAILABLE" && /\b403\b/.test(message)) {
    return {
      title: "IBKR temporarily blocked or rejected the sync request (HTTP 403)",
      description:
        "Your Flex token is likely still valid. IBKR's web service occasionally rejects cloud server requests or blocks them when an IP restriction is enabled.",
      hint: 'Retry in a moment, upload an XML fallback, or verify "Valid For IP Address" is blank in IBKR Flex Web Service Configuration.',
      tone: "warning",
      primaryAction: "retry",
    };
  }

  if (RATE_LIMIT_ERROR_CODES.has(code)) {
    return {
      title: "IBKR sync rate limit reached",
      description: message,
      tone: "warning",
      primaryAction: "retry",
    };
  }

  if (code === "IBKR_STATEMENT_TIMEOUT") {
    return {
      title: "IBKR statement generation timed out",
      description: message,
      tone: "warning",
      primaryAction: "retry",
    };
  }

  return {
    title: code ? `Sync failed (${code})` : "Sync failed",
    description: message,
    tone: "warning",
    primaryAction: "retry",
  };
}
