/** Webhook signature verification, on Web Crypto only — so it works the same in
 *  Node, Bun, Deno and Workers. Verifyme signs `"<t>.<body>"` with HMAC-SHA256
 *  and sends `X-Verifyme-Signature: t=<unix>,v1=<hex>`. */

import { VerifymeError } from "./http.js"

export interface VerifyWebhookInput {
  /** The raw request body, exactly as received — not a re-serialised object. */
  payload: string | Uint8Array
  /** The `X-Verifyme-Signature` header. */
  signature: string
  /** The `whsec_…` secret from the console. */
  secret: string
  /** How far the signed timestamp may drift, in seconds (default 300). */
  toleranceSeconds?: number
  /** Overrides "now" in tests, in seconds. */
  now?: number
}

const encoder = new TextEncoder()

function bytes(payload: string | Uint8Array): Uint8Array {
  return typeof payload === "string" ? encoder.encode(payload) : payload
}

/** Length-independent comparison, so a mismatch leaks no prefix timing. */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function parse(signature: string): { t: number; v1: string } | null {
  let t = NaN
  let v1 = ""
  for (const part of signature.split(",")) {
    const [key, value] = part.trim().split("=", 2)
    if (key === "t") t = Number(value)
    else if (key === "v1" && value) v1 = value
  }
  return Number.isFinite(t) && v1 ? { t, v1 } : null
}

async function hmac(secret: string, message: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  )
  const mac = await crypto.subtle.sign("HMAC", key, message as BufferSource)
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("")
}

/** Signs a body the way Verifyme does. Exported for tests and for fixtures. */
export async function signWebhook(
  secret: string,
  atSeconds: number,
  payload: string | Uint8Array
): Promise<string> {
  const body = bytes(payload)
  const prefix = encoder.encode(`${Math.floor(atSeconds)}.`)
  const message = new Uint8Array(prefix.length + body.length)
  message.set(prefix)
  message.set(body, prefix.length)
  return `t=${Math.floor(atSeconds)},v1=${await hmac(secret, message)}`
}

/**
 * True when the signature matches the body and is within the tolerance window.
 * Never throws on a bad signature — a forged request is an ordinary `false`.
 */
export async function verifyWebhook(input: VerifyWebhookInput): Promise<boolean> {
  const parsed = parse(input.signature ?? "")
  if (!parsed || !input.secret) return false

  const tolerance = input.toleranceSeconds ?? 300
  const now = input.now ?? Date.now() / 1000
  if (tolerance > 0 && Math.abs(now - parsed.t) > tolerance) return false

  const expected = await signWebhook(input.secret, parsed.t, input.payload)
  return timingSafeEqual(expected, `t=${parsed.t},v1=${parsed.v1}`)
}

/**
 * Verifies and parses in one step: the shape most handlers want.
 * Throws a `VerifymeError` when the signature does not hold, so a caller
 * cannot use the payload by accident.
 */
export async function parseWebhook<T = unknown>(input: VerifyWebhookInput): Promise<T> {
  if (!(await verifyWebhook(input))) {
    throw new VerifymeError("webhook signature is invalid or expired")
  }
  const text =
    typeof input.payload === "string"
      ? input.payload
      : new TextDecoder().decode(input.payload)
  try {
    return JSON.parse(text) as T
  } catch (cause) {
    throw new VerifymeError("webhook payload is not valid JSON", { cause })
  }
}
