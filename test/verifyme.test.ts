import { describe, expect, test } from "bun:test"

import { Verifyme, VerifymeError, parseWebhook, verifyWebhook } from "../src/index.js"

const API_KEY = "vm_test_key"

type Call = { url: string; init: RequestInit }

/** A fetch stub that records the call and replays one canned response. */
function stub(
  status: number,
  body: unknown,
  headers: Record<string, string> = {}
): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = []
  const fetchStub = (async (url: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(url), init })
    return new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json", ...headers },
    })
  }) as unknown as typeof fetch
  return { fetch: fetchStub, calls }
}

function client(fetchStub: typeof fetch, baseUrl = "https://verifyme.cubis.tech") {
  return new Verifyme({ apiKey: API_KEY, baseUrl, fetch: fetchStub })
}

describe("construction", () => {
  test("requires an api key", () => {
    expect(() => new Verifyme({ apiKey: "  " })).toThrow(VerifymeError)
  })

  test("defaults to the public cloud and strips trailing slashes", () => {
    expect(new Verifyme({ apiKey: API_KEY }).baseUrl).toBe("https://verifyme.cubis.tech")
    expect(new Verifyme({ apiKey: API_KEY, baseUrl: "http://localhost:8080/" }).baseUrl).toBe(
      "http://localhost:8080"
    )
  })

  test("refuses a base URL without a scheme", () => {
    expect(() => new Verifyme({ apiKey: API_KEY, baseUrl: "verifyme.local" })).toThrow(
      VerifymeError
    )
  })
})

describe("send", () => {
  test("posts to /api/v1/verify with the key header", async () => {
    const { fetch: f, calls } = stub(200, { token: "tok", exp: 1, trace_id: "t1" })
    const sent = await client(f).send({ target: "+85512345678", provider: "sms" })

    expect(sent.token).toBe("tok")
    expect(calls[0]!.url).toBe("https://verifyme.cubis.tech/api/v1/verify")
    expect(calls[0]!.init.method).toBe("POST")
    const headers = calls[0]!.init.headers as Record<string, string>
    expect(headers["x-api-key"]).toBe(API_KEY)
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      target: "+85512345678",
      provider: "sms",
    })
  })

  test("refuses an empty target before calling out", async () => {
    const { fetch: f, calls } = stub(200, {})
    await expect(client(f).send({ target: "" })).rejects.toThrow(VerifymeError)
    expect(calls).toHaveLength(0)
  })

  test("raises the problem document, with its trace id", async () => {
    const { fetch: f } = stub(403, {
      title: "Forbidden",
      status: 403,
      detail: "blocked by a firewall rule",
      trace_id: "trace-123",
    })
    const error = (await client(f)
      .send({ target: "+85512345678" })
      .catch((e: unknown) => e)) as VerifymeError

    expect(error).toBeInstanceOf(VerifymeError)
    expect(error.status).toBe(403)
    expect(error.message).toBe("blocked by a firewall rule")
    expect(error.traceId).toBe("trace-123")
    expect(error.retryable).toBe(false)
  })

  test("carries Retry-After from a 429", async () => {
    const { fetch: f } = stub(429, { detail: "Too many requests" }, { "retry-after": "42" })
    const error = (await client(f)
      .send({ target: "+85512345678" })
      .catch((e: unknown) => e)) as VerifymeError

    expect(error.retryAfter).toBe(42)
    expect(error.retryable).toBe(true)
  })

  test("wraps a transport failure as status 0", async () => {
    const f = (async () => {
      throw new Error("ECONNREFUSED")
    }) as unknown as typeof fetch
    const error = (await client(f)
      .send({ target: "+85512345678" })
      .catch((e: unknown) => e)) as VerifymeError

    expect(error.status).toBe(0)
    expect(error.message).toContain("ECONNREFUSED")
  })
})

describe("check", () => {
  test("returns the verdict on success", async () => {
    const { fetch: f, calls } = stub(200, { success: true, message: "success" })
    const result = await client(f).check({ token: "tok", code: "1234" })

    expect(result.success).toBe(true)
    expect(calls[0]!.url).toBe("https://verifyme.cubis.tech/api/v1/verify/check")
  })

  test("turns a refused code into success:false instead of throwing", async () => {
    const { fetch: f } = stub(400, { detail: "code is invalid or expired", trace_id: "t9" })
    const result = await client(f).check({ token: "tok", code: "0000" })

    expect(result.success).toBe(false)
    expect(result.message).toBe("code is invalid or expired")
    expect(result.trace_id).toBe("t9")
  })

  test("still throws when the key is rejected", async () => {
    const { fetch: f } = stub(401, { detail: "invalid api key" })
    await expect(client(f).check({ token: "tok", code: "0000" })).rejects.toThrow(VerifymeError)
  })
})

describe("status, widget and otp", () => {
  test("encodes the token in the status path", async () => {
    const { fetch: f, calls } = stub(200, { status: "pending", target: "a", created_at: 1 })
    await client(f).status("to/ken")

    expect(calls[0]!.url).toBe("https://verifyme.cubis.tech/api/v1/verify/to%2Fken")
    expect(calls[0]!.init.method).toBe("GET")
    expect(calls[0]!.init.body).toBeUndefined()
  })

  test("creates a widget session", async () => {
    const { fetch: f, calls } = stub(201, {
      session_id: "s",
      widget_token: "vw_x",
      expires_at: 2,
      trace_id: "t",
    })
    const session = await client(f).widget.createSession({
      target: "a@b.co",
      origin: "https://app.example.com",
    })

    expect(session.widget_token).toBe("vw_x")
    expect(calls[0]!.url).toBe("https://verifyme.cubis.tech/api/v1/widget/sessions")
  })

  test("needs an origin for a widget session", async () => {
    const { fetch: f, calls } = stub(201, {})
    await expect(
      client(f).widget.createSession({ target: "a@b.co", origin: "" })
    ).rejects.toThrow(VerifymeError)
    expect(calls).toHaveLength(0)
  })

  test("redeems a proof", async () => {
    const { fetch: f, calls } = stub(200, { verified: true })
    await client(f).widget.redeem("vp_abc")

    expect(calls[0]!.url).toBe("https://verifyme.cubis.tech/api/v1/widget/redeem")
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ proof: "vp_abc" })
  })

  test("generates and verifies a totp secret", async () => {
    const generate = stub(200, { secret: "BASE32", url: "otpauth://x" })
    const generated = await client(generate.fetch).otp.generate({
      issuer: "Acme",
      account_name: "a@b.co",
    })
    expect(generated.secret).toBe("BASE32")
    expect(generate.calls[0]!.url).toBe("https://verifyme.cubis.tech/api/v1/otp/generate")

    const check = stub(200, { valid: true })
    const verified = await client(check.fetch).otp.verify({ secret: "BASE32", code: "123456" })
    expect(verified.valid).toBe(true)
  })

  test("sends the totp period only when the caller gives one", async () => {
    const { fetch: f, calls } = stub(200, { valid: true })
    await client(f).otp.verify({ secret: "BASE32", code: "123456", period: 90 })
    await client(f).otp.verify({ secret: "BASE32", code: "123456" })

    expect(calls.map((call) => JSON.parse(String(call.init.body)))).toEqual([
      { secret: "BASE32", code: "123456", period: 90 },
      { secret: "BASE32", code: "123456" },
    ])
  })

  test("starts and polls a bot auth", async () => {
    const created = stub(200, { state: "st", exp: 1 })
    await client(created.fetch).botauth.create({ target: "+85512345678", type: "telegram_bot" })
    expect(created.calls[0]!.url).toBe("https://verifyme.cubis.tech/api/v1/verify/botauth")

    const state = stub(200, { target: "+85512345678", status: "pending" })
    await client(state.fetch).botauth.state("st")
    expect(state.calls[0]!.url).toBe("https://verifyme.cubis.tech/api/v1/verify/botauth/st")
  })
})

describe("webhooks", () => {
  // Fixture produced by the Go signer (pkg/hooks.Sign) for the same inputs.
  const secret = "whsec_test"
  const payload = '{"event":"verification.succeeded","session_id":"s1"}'
  const signature =
    "t=1700000000,v1=1b3e421bf4d1061b0a7b279443ee49c7db8274051bf992ed642793ef08b2c9a0"
  const now = 1_700_000_060

  test("accepts the signature the server produces", async () => {
    expect(await verifyWebhook({ payload, signature, secret, now })).toBe(true)
  })

  test("rejects a tampered body, a wrong secret and a malformed header", async () => {
    expect(
      await verifyWebhook({ payload: payload.replace("s1", "s2"), signature, secret, now })
    ).toBe(false)
    expect(await verifyWebhook({ payload, signature, secret: "whsec_other", now })).toBe(false)
    expect(await verifyWebhook({ payload, signature: "v1=deadbeef", secret, now })).toBe(false)
  })

  test("rejects a replay outside the tolerance window", async () => {
    expect(await verifyWebhook({ payload, signature, secret, now: now + 3600 })).toBe(false)
    expect(
      await verifyWebhook({ payload, signature, secret, now: now + 3600, toleranceSeconds: 7200 })
    ).toBe(true)
  })

  test("parseWebhook returns the event, or throws", async () => {
    const event = await parseWebhook<{ session_id: string }>({ payload, signature, secret, now })
    expect(event.session_id).toBe("s1")
    await expect(
      parseWebhook({ payload, signature, secret: "whsec_other", now })
    ).rejects.toThrow(VerifymeError)
  })

  test("verifies a raw body given as bytes", async () => {
    const bytes = new TextEncoder().encode(payload)
    expect(await verifyWebhook({ payload: bytes, signature, secret, now })).toBe(true)
  })
})

describe("react entry", () => {
  test("renders without a DOM and stays idle until it mounts", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server")
    const { createElement } = await import("react")
    const { VerifyWidget } = await import("../src/react.js")

    expect(renderToStaticMarkup(createElement(VerifyWidget, { token: "vw_x" }))).toBe(
      '<div data-verifyme-status="idle"></div>'
    )
  })
})
