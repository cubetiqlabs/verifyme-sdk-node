import { Http, VerifymeError, normalizeBaseUrl, required, type CallOptions, type FetchLike } from "./http.js"
import type {
  BotAuthCreated,
  BotAuthState,
  CheckInput,
  CheckResult,
  CreateBotAuthInput,
  CreateWidgetSessionInput,
  GeneratedTotp,
  GenerateTotpInput,
  RedeemedWidgetSession,
  SendInput,
  Sent,
  VerificationStatus,
  VerifiedTotp,
  VerifyTotpInput,
  WidgetSession,
} from "./types.js"

export const DEFAULT_BASE_URL = "https://verifyme.cubis.tech"

export interface VerifymeOptions {
  /** The `vm_…` key from Console → API keys. Never ship it to a browser. */
  apiKey: string
  /** Defaults to `https://verifyme.cubis.tech`, or `VERIFYME_URL`. */
  baseUrl?: string
  /** Per-request timeout in milliseconds (default 15000). */
  timeout?: number
  /** Swap the fetch implementation (tests, proxies, instrumentation). */
  fetch?: FetchLike
  /** Extra headers on every request. */
  headers?: Record<string, string>
}

/**
 * The Verifyme API client.
 *
 * ```ts
 * const verifyme = new Verifyme({ apiKey: process.env.VERIFYME_API_KEY! })
 * const { token } = await verifyme.send({ target: "+85512345678", provider: "sms" })
 * const { success } = await verifyme.check({ token, code: "123456" })
 * ```
 *
 * Server-side only: the API key grants sending, and a leaked key is a bill.
 * In a browser use the widget (`@cubis/verifyme/browser`), which carries a
 * per-session token instead.
 */
export class Verifyme {
  static readonly DEFAULT_BASE_URL = DEFAULT_BASE_URL

  private readonly http: Http

  /** Widget sessions and proof redemption. */
  readonly widget: WidgetApi
  /** TOTP (authenticator app) secrets and checks. */
  readonly otp: OtpApi
  /** Telegram bot login flow (legacy API keys only). */
  readonly botauth: BotAuthApi

  constructor(options: VerifymeOptions) {
    this.http = new Http({
      apiKey: required(options.apiKey, "apiKey"),
      baseUrl: normalizeBaseUrl(options.baseUrl ?? DEFAULT_BASE_URL),
      timeout: options.timeout ?? 15_000,
      fetch: options.fetch ?? globalThis.fetch?.bind(globalThis),
      ...(options.headers ? { headers: options.headers } : {}),
    })
    this.widget = new WidgetApi(this.http)
    this.otp = new OtpApi(this.http)
    this.botauth = new BotAuthApi(this.http)
  }

  /** Reads `VERIFYME_API_KEY` and, when set, `VERIFYME_URL`. */
  static fromEnv(overrides: Partial<VerifymeOptions> = {}): Verifyme {
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
    return new Verifyme({
      apiKey: overrides.apiKey ?? env.VERIFYME_API_KEY ?? "",
      ...(env.VERIFYME_URL ? { baseUrl: env.VERIFYME_URL } : {}),
      ...overrides,
    })
  }

  /** The API base URL in use. */
  get baseUrl(): string {
    return this.http.baseUrl
  }

  /** Creates a code and delivers it. The token it returns is a credential. */
  async send(input: SendInput, options?: CallOptions): Promise<Sent> {
    required(input?.target, "target")
    return this.http.call<Sent>("POST", "/api/v1/verify", input, options)
  }

  /**
   * Checks a code. A wrong, spent or expired code resolves with
   * `{ success: false }` — every other failure (auth, rate limit, outage)
   * throws a `VerifymeError`.
   */
  async check(input: CheckInput, options?: CallOptions): Promise<CheckResult> {
    required(input?.token, "token")
    required(input?.code, "code")
    try {
      return await this.http.call<CheckResult>("POST", "/api/v1/verify/check", input, options)
    } catch (error) {
      if (error instanceof VerifymeError && error.status === 400) {
        return {
          success: false,
          message: error.message,
          ...(error.traceId ? { trace_id: error.traceId } : {}),
        }
      }
      throw error
    }
  }

  /** The state of a verification, without spending an attempt. */
  async status(token: string, options?: CallOptions): Promise<VerificationStatus> {
    return this.http.call<VerificationStatus>(
      "GET",
      `/api/v1/verify/${encodeURIComponent(required(token, "token"))}`,
      undefined,
      options
    )
  }
}

class WidgetApi {
  constructor(private readonly http: Http) {}

  /** Creates a session on your server; hand `widget_token` to the browser. */
  async createSession(input: CreateWidgetSessionInput, options?: CallOptions): Promise<WidgetSession> {
    required(input?.target, "target")
    required(input?.origin, "origin")
    return this.http.call<WidgetSession>("POST", "/api/v1/widget/sessions", input, options)
  }

  /**
   * Turns the browser's proof into a verdict, once. This — not the browser's
   * `onSuccess` — is what your backend should trust.
   */
  async redeem(proof: string, options?: CallOptions): Promise<RedeemedWidgetSession> {
    return this.http.call<RedeemedWidgetSession>(
      "POST",
      "/api/v1/widget/redeem",
      { proof: required(proof, "proof") },
      options
    )
  }
}

class OtpApi {
  constructor(private readonly http: Http) {}

  /** Creates a TOTP secret and its `otpauth://` enrolment URL. */
  async generate(input: GenerateTotpInput, options?: CallOptions): Promise<GeneratedTotp> {
    required(input?.issuer, "issuer")
    required(input?.account_name, "account_name")
    return this.http.call<GeneratedTotp>("POST", "/api/v1/otp/generate", input, options)
  }

  /** Checks a 6-digit authenticator code against a stored secret. */
  async verify(input: VerifyTotpInput, options?: CallOptions): Promise<VerifiedTotp> {
    required(input?.secret, "secret")
    required(input?.code, "code")
    return this.http.call<VerifiedTotp>("POST", "/api/v1/otp/verify", input, options)
  }
}

class BotAuthApi {
  constructor(private readonly http: Http) {}

  /** Starts a Telegram bot login and returns the link or QR to show. */
  async create(input: CreateBotAuthInput, options?: CallOptions): Promise<BotAuthCreated> {
    required(input?.target, "target")
    return this.http.call<BotAuthCreated>("POST", "/api/v1/verify/botauth", input, options)
  }

  /** Polls one login attempt. */
  async state(state: string, options?: CallOptions): Promise<BotAuthState> {
    return this.http.call<BotAuthState>(
      "GET",
      `/api/v1/verify/botauth/${encodeURIComponent(required(state, "state"))}`,
      undefined,
      options
    )
  }
}
