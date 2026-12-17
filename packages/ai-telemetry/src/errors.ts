import type { ErrorCategory, Outcome } from "./contract.js";

const BY_STATUS: Record<number, ErrorCategory> = { 401: "authentication", 403: "permission", 408: "timeout", 429: "rate_limited", 503: "overloaded", 504: "timeout", 529: "overloaded" };
/** Codes and class names of Node, undici, the DOM and the provider SDKs. */
const BY_NAME: Record<string, ErrorCategory> = {
  AbortError: "cancelled", APIUserAbortError: "cancelled", ABORT_ERR: "cancelled",
  TimeoutError: "timeout", APIConnectionTimeoutError: "timeout", ETIMEDOUT: "timeout", UND_ERR_CONNECT_TIMEOUT: "timeout", UND_ERR_HEADERS_TIMEOUT: "timeout", UND_ERR_BODY_TIMEOUT: "timeout",
  APIConnectionError: "network", ECONNRESET: "network", ECONNREFUSED: "network", ENOTFOUND: "network", EAI_AGAIN: "network", EPIPE: "network", UND_ERR_SOCKET: "network",
  context_length_exceeded: "context_length", content_filter: "content_filter", rate_limit_exceeded: "rate_limited", overloaded_error: "overloaded", rate_limit_error: "rate_limited", api_error: "provider_error", timeout_error: "timeout", authentication_error: "authentication", permission_error: "permission", invalid_request_error: "invalid_request", server_error: "provider_error",
};

/**
 * What kind of failure this was, from the status, code and name only. The message is never read: providers repeat
 * parts of the prompt in it.
 */
export function categorize(error: unknown, otherwise: ErrorCategory = "other"): { outcome: Outcome; errorCategory: ErrorCategory } {
  let errorCategory = otherwise;
  try {
    const e = Object(error) as Record<string, unknown>, cause = Object(e.cause) as Record<string, unknown>;
    const names = [e.code, e.type, e.name, e.constructor?.name, cause.code, cause.name];
    const name = names.find((n): n is string => typeof n === "string" && Object.hasOwn(BY_NAME, n));
    const status = [e.status, e.statusCode, e.code].find((n): n is number => typeof n === "number" && n >= 400 && n < 600);
    errorCategory = name ? BY_NAME[name] : status ? BY_STATUS[status] ?? (status >= 500 ? "provider_error" : "invalid_request") : otherwise;
  } catch { /* an error object that can't be read stays "other" */ }
  return { outcome: errorCategory === "timeout" || errorCategory === "cancelled" ? errorCategory : "error", errorCategory };
}
