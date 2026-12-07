/** The transport: one fetch call, one error type. Nothing platform-specific,
 *  so the same code runs on Node, Bun, Deno, Workers and the browser. */

export const VERSION = "1.0.0"

export type FetchLike = typeof globalThis.fetch

/** An RFC 9457 problem document, as every Verifyme endpoint returns on failure. */
export interface ProblemBody {
  title?: string
  status?: number
  detail?: string
  trace_id?: string
}

/**
 * Every failure the SDK raises. `status` is 0 when the request never reached
 * the API (bad input, network error, timeout), so a caller can tell "we did
 * not ask" from "the API said no".
 */
export class VerifymeError extends Error {
  readonly name = "VerifymeError"
  /** HTTP status, or 0 when the request was never made. */
  readonly status: number
  /** Quote this when reporting a problem; it matches the console's audit row. */
  readonly traceId?: string
  /** Seconds to wait, from Retry-After on a 429. */
  readonly retryAfter?: number
  readonly body?: unknown

  constructor(
    message: string,
    init: {
      status?: number
      traceId?: string
      retryAfter?: number
      body?: unknown
      cause?: unknown
    } = {}
  ) {
    super(message, init.cause === undefined ? undefined : { cause: init.cause })
    this.status = init.status ?? 0
    if (init.traceId) this.traceId = init.traceId
    if (init.retryAfter !== undefined) this.retryAfter = init.retryAfter
    if (init.body !== undefined) this.body = init.body
  }

  /** True while retrying the same call could still succeed. */
  get retryable(): boolean {
    return this.status === 429 || this.status >= 500 || this.status === 0
  }
}

export interface HttpConfig {
  baseUrl: string
  apiKey: string
  /** Per-request timeout in milliseconds. */
  timeout: number
  fetch: FetchLike
  headers?: Record<string, string>
}

export interface CallOptions {
  /** Aborts the call; combined with the configured timeout. */
  signal?: AbortSignal
}

/** Set only off-browser: browsers forbid it and warn on every request. */
const isBrowser = typeof document !== "undefined"

function required(value: string | undefined, name: string): string {
  const trimmed = (value ?? "").trim()
  if (!trimmed) throw new VerifymeError(`${name} is required`)
  return trimmed
}

export class Http {
  private readonly config: HttpConfig

  constructor(config: HttpConfig) {
    this.config = config
  }

  get baseUrl(): string {
    return this.config.baseUrl
  }

  async call<T>(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
    options: CallOptions = {}
  ): Promise<T> {
    const url = this.config.baseUrl + path
    const headers: Record<string, string> = {
      accept: "application/json",
      "x-api-key": this.config.apiKey,
      ...this.config.headers,
    }
    if (body !== undefined) headers["content-type"] = "application/json"
    if (!isBrowser) headers["user-agent"] = `verifyme-sdk-node/${VERSION}`

    const timeout = AbortSignal.timeout(this.config.timeout)
    const signal = options.signal
      ? AbortSignal.any([timeout, options.signal])
      : timeout

    let response: Response
    try {
      response = await this.config.fetch(url, {
        method,
        headers,
        signal,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    } catch (cause) {
      const timedOut = timeout.aborted
      throw new VerifymeError(
        timedOut
          ? `Verifyme request timed out after ${this.config.timeout}ms`
          : `Verifyme request failed: ${(cause as Error)?.message ?? "network error"}`,
        { cause }
      )
    }

    const text = await response.text()
    let data: unknown = undefined
    if (text) {
      try {
        data = JSON.parse(text)
      } catch {
        data = text
      }
    }

    if (!response.ok) {
      const problem = (typeof data === "object" && data !== null ? data : {}) as ProblemBody
      const retryAfter = Number(response.headers.get("retry-after"))
      throw new VerifymeError(
        problem.detail || problem.title || `Verifyme returned HTTP ${response.status}`,
        {
          status: response.status,
          traceId: problem.trace_id ?? response.headers.get("x-request-id") ?? undefined,
          ...(Number.isFinite(retryAfter) && retryAfter > 0 ? { retryAfter } : {}),
          body: data,
        }
      )
    }
    return data as T
  }
}

/** Trailing slashes are stripped so path joining stays predictable. */
export function normalizeBaseUrl(raw: string): string {
  const url = required(raw, "baseUrl").replace(/\/+$/, "")
  if (!/^https?:\/\//i.test(url)) {
    throw new VerifymeError("baseUrl must start with http:// or https://")
  }
  return url
}

export { required }
