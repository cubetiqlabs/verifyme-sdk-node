/** Request and response shapes of the Verifyme public API (`/api/v1`). */

/** A channel (`sms`, `email`, `telegram`) or one pinned profile (`sms:twilio`). */
export type Provider = "sms" | "email" | "telegram" | "whatsapp" | "voice" | "verifybot" | (string & {})

export type Mode = "live" | "test"

export interface SendInput {
  /** Phone number, email address or Telegram chat id. */
  target: string
  /** Channel or `channel:profile-slug`. Defaults to the business's channel default. */
  provider?: Provider
  /** Code lifetime in seconds (10–300). */
  timeout?: number
  /** Code length (4–8). */
  length?: number
  /** Message template; `{{code}}` is replaced with the code. */
  template?: string
  /** A saved template's id or slug (e.g. `"sign-in"`); without it (or `template`) the channel default is used. */
  template_id?: string
  /** URL called after a successful verification. */
  callback?: string
  /**
   * Message language, a BCP 47 tag such as `"es"` or `"pt-BR"`. Omitted, a
   * phone number's country picks it; built-in wording covers 20+ languages.
   */
  locale?: string
  /**
   * `"code"` (default) sends a code to type in. `"link"` sends a magic link to
   * `link_url` carrying `verifyme_token` and `verifyme_code` query parameters
   * for that page to pass to `check()`.
   */
  method?: "code" | "link"
  /** For `method: "link"`: an https URL on one of your allowed origins (Widget settings). */
  link_url?: string
  /**
   * Email only: the canonical origin the code is bound to. Adds the
   * `OTP-Token` email header (draft-goto-otp-token) so a password manager or
   * browser can hand the code to that origin. Plain HTTP is refused except on
   * loopback. Omitted, no header is sent.
   */
  origin?: string
  /**
   * Deliver your own code (4–12 letters or digits) instead of a generated one —
   * for auth platforms that generate and check codes themselves. Verifyme
   * delivers and records it. Once your system accepts the code, confirm it
   * with `check()` (the same token and code) so it counts as verified.
   */
  code?: string
  /** With `code`: deliver without tracking. The verification closes as `sent` and cannot be checked. */
  send_only?: boolean
  /**
   * The end user this send is for, when your server calls on their behalf.
   * Your firewall's end-user rules, per-IP send limits, AI detection and the
   * verification record then see them instead of your server. It only ever
   * adds checks: your API-scope rules still judge your server.
   */
  client?: ClientInfo
}

export interface ClientInfo {
  /** The end user's IP address, as your own trusted proxy setup resolved it. */
  ip?: string
  /** The end user's User-Agent. */
  user_agent?: string
}

export interface Sent {
  /** Pass this back to `check()`. It is a bearer credential — keep it server-side. */
  token: string
  /** Unix seconds at which the code expires. */
  exp: number
  /** Quote this when reporting an undelivered code. */
  trace_id: string
}

export interface CheckInput {
  token: string
  code: string
}

export interface CheckResult {
  success: boolean
  /** `"success"`, or why the code was refused. */
  message: string
  token?: string
  trace_id?: string
}

export interface VerificationStatus {
  status: "pending" | "verified" | "expired" | "failed" | "sent" | (string & {})
  target: string
  created_at: number
}

// ------------------------------------------------------------------ widget

export interface CreateWidgetSessionInput {
  target: string
  /** The exact origin that will frame the widget, or `"native"` for a WebView. */
  origin: string
  provider?: Provider
  length?: number
  timeout?: number
  template?: string
  /** https URL for the signed `verification.succeeded` callback. */
  callback_url?: string
  /** Your own id for this session, returned on redeem (≤128 ASCII characters). */
  client_reference?: string
}

export interface WidgetSession {
  session_id: string
  /** Hand this to the browser; it is scoped to the one origin and expires. */
  widget_token: string
  expires_at: number
  trace_id: string
}

export interface RedeemedWidgetSession {
  verified: boolean
  session_id: string
  verification_id: string
  target: string
  client_reference?: string
  mode: Mode
  verified_at: number
}

// --------------------------------------------------------------------- otp

export interface GenerateTotpInput {
  issuer: string
  account_name: string
  secret?: string
  secret_size?: number
  period?: number
  digits?: number
}

export interface GeneratedTotp {
  /** Base32 secret to store against the user. */
  secret: string
  /** `otpauth://` URL for a QR code. */
  url: string
}

export interface VerifyTotpInput {
  secret: string
  code: string
  /**
   * Seconds each code lasts, at least 1. Defaults to 30. Send it when the secret
   * was generated with another period: use the `period` in its `otpauth://` URL.
   */
  period?: number
}

export interface VerifiedTotp {
  valid: boolean
}

// ---------------------------------------------------------------- bot auth

export type BotAuthType = "telegram_bot" | "qr_code"
export type BotAuthStatus = "pending" | "verified" | "expired" | "rejected"

export interface CreateBotAuthInput {
  target: string
  type?: BotAuthType
}

export interface BotAuthCreated {
  state: string
  exp: number
  link?: string
  qr_link?: string
}

export interface BotAuthState {
  target: string
  status: BotAuthStatus | (string & {})
  data?: unknown
}

// ---------------------------------------------------------------- webhooks

/** The signed body Verifyme POSTs to a widget callback URL. */
export interface WidgetCallbackEvent {
  event: "verification.succeeded" | (string & {})
  session_id: string
  verification_id: string
  business_id: string
  mode: Mode
  target: string
  client_reference?: string
  /** RFC 3339 timestamp. */
  verified_at: string
}
