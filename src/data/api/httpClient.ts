/** The API wraps every response in this envelope. */
export interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data: T | null;
  errors: Record<string, string[]> | null;
  meta: unknown;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly errors: Record<string, string[]> = {},
    readonly payload?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function normalizeErrors(errors: unknown): Record<string, string[]> {
  if (!errors || typeof errors !== "object") return {};
  const out: Record<string, string[]> = {};
  for (const [field, value] of Object.entries(
    errors as Record<string, unknown>,
  )) {
    if (typeof value === "string") out[field] = [value];
    else if (Array.isArray(value))
      out[field] = value.map(String).filter(Boolean);
  }
  return out;
}

/**
 * Maps machine-readable backend error codes (e.g. `withdrawal_already_open`)
 * to clear, user-friendly explanations so raw codes never surface in toasts or banners.
 */
const FRIENDLY_ERROR_CODES: Record<string, string> = {
  withdrawal_already_open:
    "You already have an open withdrawal request. You can’t have two open withdrawals at the same time — please wait for the current one to finish before requesting another.",
  insufficient_balance:
    "Your available balance isn’t enough to cover this amount and its charges.",
  insufficient_funds:
    "Your available balance isn’t enough to cover this amount and its charges.",
  payout_account_required:
    "Please add and verify a payout bank account in your Profile before requesting a withdrawal.",
  bank_account_required:
    "Please add and verify a payout bank account in your Profile before requesting a withdrawal.",
  savings_contribution_not_found:
    "We couldn’t find a payment with that reference.",
  season_closed:
    "This savings season is closed. Contributions will reopen for the next savings season.",
  savings_season_closed:
    "This savings season is closed. Contributions will reopen for the next savings season.",
  month_locked:
    "This savings month is already locked and can no longer accept contributions.",
  month_closed:
    "This savings month is closed and can no longer accept contributions.",
  self_approval_not_allowed:
    "You can’t approve a request you created. A different Super Admin must approve it.",
  maker_cannot_approve:
    "You can’t approve a request you created. A different Super Admin must approve it.",
  duplicate_request:
    "This request has already been submitted. Please refresh to see the latest status.",
  already_processed:
    "This request has already been processed. Please refresh to see the latest status.",
  verification_code_throttled:
    "We sent you a code recently. Check your inbox, or wait a minute before asking for a new one.",
  unauthenticated: "Your session has expired. Please log in again.",
  token_expired: "Your session has expired. Please log in again.",
  forbidden: "You don’t have permission to perform this action.",
  unauthorized: "You don’t have permission to perform this action.",
};

export function humanizeApiMessage(message: string): string {
  const trimmed = message.trim();
  if (!trimmed) return trimmed;
  const lower = trimmed.toLowerCase();
  if (FRIENDLY_ERROR_CODES[lower]) return FRIENDLY_ERROR_CODES[lower];
  // If the backend returned an unmapped snake_case machine code (e.g. "something_failed"),
  // convert it to a readable sentence instead of showing raw underscores.
  if (/^[a-z0-9]+(?:_[a-z0-9]+)+$/.test(trimmed)) {
    const words = trimmed.replace(/_/g, " ");
    return `${words.charAt(0).toUpperCase()}${words.slice(1)}. Please try again or contact support if this continues.`;
  }
  return trimmed;
}

function resolveErrorMessage(
  rawMessage: string | undefined,
  normalizedErrors: Record<string, string[]>,
  fallback: string,
): string {
  const firstFieldErrors = Object.values(normalizedErrors)
    .flat()
    .filter(Boolean)
    .map(humanizeApiMessage);
  if (firstFieldErrors.length > 0) {
    return firstFieldErrors.join(" ");
  }
  return rawMessage ? humanizeApiMessage(rawMessage) : fallback;
}

function fallbackMessage(status: number): string {
  if (status === 401) return "Your session has expired. Please log in again.";
  if (status >= 500)
    return "The server is unavailable right now. Please try again.";
  return `Request failed (${status}).`;
}

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/**
 * Thin fetch wrapper. The configured base URL is applied here once, so repositories only ever
 * declare relative endpoint paths. Auth token is sent as a Bearer header; API errors are
 * normalised to `ApiError` so the layer above can read field-level validation errors.
 */
export class HttpClient {
  private readonly baseUrl: string;

  constructor(
    baseUrl: string,
    private readonly getToken: () => string | null,
    private readonly onUnauthorized?: () => void,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  async request<T>(
    method: HttpMethod,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const token = this.getToken();
    const url = `${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;

    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: "omit",
      });
    } catch {
      throw new ApiError(
        "We couldn’t reach the server. Check your connection and try again.",
        0,
      );
    }

    const text = await res.text();
    let payload: unknown;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = text;
      }
    }

    if (!res.ok) {
      const normalizedPath = path.startsWith("/") ? path : `/${path}`;
      const isPublicAuthPath =
        normalizedPath.startsWith("/auth/login") ||
        normalizedPath.startsWith("/auth/logout") ||
        normalizedPath.startsWith("/auth/member/register") ||
        normalizedPath.startsWith("/auth/forgot-password") ||
        normalizedPath.startsWith("/auth/reset-password");
      if (res.status === 401 && token && !isPublicAuthPath) {
        this.onUnauthorized?.();
      }
      const envelope = payload as
        | Partial<ApiEnvelope<unknown>>
        | null
        | undefined;
      const errors = normalizeErrors(envelope?.errors);
      throw new ApiError(
        resolveErrorMessage(
          envelope?.message,
          errors,
          fallbackMessage(res.status),
        ),
        res.status,
        errors,
        payload,
      );
    }

    // A 200 response can still report a failed operation.
    if (
      payload &&
      typeof payload === "object" &&
      (payload as { success?: unknown }).success === false
    ) {
      const envelope = payload as ApiEnvelope<unknown>;
      const errors = normalizeErrors(envelope.errors);
      throw new ApiError(
        resolveErrorMessage(
          envelope.message,
          errors,
          "The request could not be completed.",
        ),
        res.status,
        errors,
        payload,
      );
    }

    return (
      res.status === 204 || payload === undefined ? undefined : payload
    ) as T;
  }

  get<T>(path: string) {
    return this.request<T>("GET", path);
  }

  post<T>(path: string, body?: unknown) {
    return this.request<T>("POST", path, body);
  }

  put<T>(path: string, body?: unknown) {
    return this.request<T>("PUT", path, body);
  }

  patch<T>(path: string, body?: unknown) {
    return this.request<T>("PATCH", path, body);
  }

  delete<T>(path: string) {
    return this.request<T>("DELETE", path);
  }
}
