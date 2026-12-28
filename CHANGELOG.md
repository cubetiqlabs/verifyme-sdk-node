# Changelog

## Unreleased

- `otp.verify` accepts an optional `period`, for authenticator secrets that were
  not generated at 30 seconds. An API that predates the field ignores it.

## 0.0.1 — 2026-09-22

Full rewrite. Breaking: the client now throws `VerifymeError` instead of
returning `{ error }`, and the builder classes are gone in favour of plain
objects.

- Zero runtime dependencies: `fetch` and Web Crypto only, so the same build
  runs on Node 20+, Bun, Deno, Cloudflare Workers and the browser.
- Dual ESM + CommonJS output with types for every entry point.
- `verifyme.widget` (sessions, proof redemption), `verifyme.otp` (TOTP) and
  `verifyme.botauth` alongside `send` / `check` / `status`.
- `verifyWebhook` / `parseWebhook` for signed widget and platform callbacks.
- `@cubis/verifyme/browser` mounts the hosted widget; `@cubis/verifyme/react`
  adds `useVerifyWidget` and `<VerifyWidget />`.
- Defaults to `https://verifyme.cubis.tech`; `Verifyme.fromEnv()` reads
  `VERIFYME_API_KEY` and `VERIFYME_URL`.
- Per-request timeouts, `AbortSignal` support, and `Retry-After` and `trace_id`
  surfaced on every error.
