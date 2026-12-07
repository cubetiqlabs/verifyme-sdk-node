/** Client-side entry: mounts the hosted Verifyme widget.
 *
 *  Nothing here needs an API key. Your server creates the session and the page
 *  only ever holds the `vw_…` widget token, which is bound to one origin.
 *  The `proof` the widget returns must be redeemed on your server. */

import { DEFAULT_BASE_URL } from "./verifyme.js"

export interface WidgetTheme {
  mode?: "auto" | "light" | "dark"
  font?: "system" | "serif" | "mono" | "rounded"
  density?: "comfortable" | "compact"
  align?: "center" | "left"
  /** `plain` drops the border and background so the widget blends into the page. */
  surface?: "card" | "plain"
  /** `false` hides the "Powered by Verifyme" mark. */
  poweredBy?: boolean
  radius?: number
  logo?: string
  primary?: string
  primaryText?: string
  background?: string
  foreground?: string
  muted?: string
  border?: string
  danger?: string
  success?: string
}

export interface WidgetLabels {
  title?: string
  /** Supports `{target}` and `{length}`. */
  subtitle?: string
  submit?: string
  resend?: string
  /** Supports `{seconds}`. */
  resendIn?: string
  success?: string
  /** Supports `{attempts}`. */
  invalid?: string
  expired?: string
  sessionOver?: string
  testBanner?: string
}

export interface WidgetSuccess {
  /** Single-use proof. Send it to your server and redeem it there. */
  proof: string
  expiresIn: number
}

export interface WidgetFailure {
  code: string
  message: string
}

/** How the loader script is fetched. All optional. */
export interface LoadWidgetOptions {
  /** Pin `loader.js?v=<version>` (served immutable) — from `GET /widget/v1/integrity`. */
  version?: string
  /** Subresource Integrity hash (`sha384-…`) for the pinned loader. */
  integrity?: string
  /** CSP nonce for pages with a strict `script-src`. */
  nonce?: string
}

export interface OpenWidgetOptions extends LoadWidgetOptions {
  /** The `widget_token` your server created. */
  token: string
  /** Where the Verifyme instance is hosted. Defaults to the public cloud. */
  baseUrl?: string
  /** A selector or element to render into. Omit for a modal. */
  container?: string | Element
  theme?: WidgetTheme
  labels?: WidgetLabels
  /** iframe title, read by screen readers. */
  title?: string
  /** Initial iframe height in px (120–720, default 320); it then fits its content. */
  height?: number
  /** Modal width in px (280–640). */
  width?: number
  /** Modal backdrop color. */
  overlay?: string
  closeColor?: string
  /** Modal only: close automatically after success (default true). */
  autoClose?: boolean
  onReady?: () => void
  onSuccess?: (result: WidgetSuccess) => void
  onError?: (error: WidgetFailure) => void
  onClose?: () => void
}

export interface WidgetHandle {
  close(): void
  update(next: { theme?: WidgetTheme; labels?: WidgetLabels }): void
}

interface VerifymeGlobal {
  version: string
  open(options: Record<string, unknown>): WidgetHandle | null
}

const loaders = new Map<string, Promise<VerifymeGlobal>>()

/**
 * Loads `<baseUrl>/widget/v1/loader.js` once per origin. Call it early (on page
 * mount, before your server has returned the token) so opening is instant.
 * Loading it also defines the `<verifyme-widget>` custom element.
 */
export function loadWidgetScript(
  baseUrl: string = DEFAULT_BASE_URL,
  options: LoadWidgetOptions = {}
): Promise<VerifymeGlobal> {
  if (typeof document === "undefined") {
    return Promise.reject(new Error("the Verifyme widget needs a browser"))
  }
  const base = baseUrl.replace(/\/+$/, "")
  const existing = loaders.get(base)
  if (existing) return existing

  const promise = new Promise<VerifymeGlobal>((resolve, reject) => {
    const ready = () => {
      const global = (window as unknown as { Verifyme?: VerifymeGlobal }).Verifyme
      if (global) resolve(global)
      else reject(new Error("the Verifyme widget loader did not initialise"))
    }
    const global = (window as unknown as { Verifyme?: VerifymeGlobal }).Verifyme
    if (global) return resolve(global)

    const src = `${base}/widget/v1/loader.js${options.version ? `?v=${encodeURIComponent(options.version)}` : ""}`
    const existingTag = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`)
    const script = existingTag ?? document.createElement("script")
    script.addEventListener("load", ready, { once: true })
    script.addEventListener(
      "error",
      () => reject(new Error(`unable to load ${src}`)),
      { once: true }
    )
    if (!existingTag) {
      script.src = src
      script.async = true
      if (options.integrity) {
        script.integrity = options.integrity
        script.crossOrigin = "anonymous"
      }
      if (options.nonce) script.nonce = options.nonce
      document.head.appendChild(script)
    }
  })
  // A failed load must not be cached: the next call should try again.
  loaders.set(base, promise)
  promise.catch(() => loaders.delete(base))
  return promise
}

/**
 * Opens the widget and resolves with a handle to close or restyle it.
 *
 * ```ts
 * const widget = await openWidget({
 *   token: widgetToken,
 *   container: "#verify",
 *   onSuccess: ({ proof }) => fetch("/api/verified", { method: "POST", body: proof }),
 * })
 * ```
 */
export async function openWidget(options: OpenWidgetOptions): Promise<WidgetHandle> {
  const { baseUrl, version, integrity, nonce, ...rest } = options
  const global = await loadWidgetScript(baseUrl ?? DEFAULT_BASE_URL, { version, integrity, nonce })
  const handle = global.open(rest as Record<string, unknown>)
  if (!handle) throw new Error("the Verifyme widget could not be opened; check the token")
  return handle
}

/**
 * The synchronous form of `openWidget`, for framework bindings: the handle is
 * usable at once, `update` calls made while the script loads are applied when it
 * opens, and `close` before then cancels it cleanly. A failed script load is
 * reported through `onError` as `load_failed`.
 */
export function mountWidget(options: OpenWidgetOptions): WidgetHandle {
  const { baseUrl, version, integrity, nonce, ...rest } = options
  let handle: WidgetHandle | null = null
  let closed = false
  let pending: { theme?: WidgetTheme; labels?: WidgetLabels } | null = null
  loadWidgetScript(baseUrl ?? DEFAULT_BASE_URL, { version, integrity, nonce }).then(
    (global) => {
      if (closed) return
      // An invalid token is reported by the loader itself, through onError.
      handle = global.open(rest as Record<string, unknown>)
      if (handle && pending) handle.update(pending)
    },
    (cause: Error) => {
      if (!closed) options.onError?.({ code: "load_failed", message: cause.message })
    }
  )
  return {
    close() {
      closed = true
      handle?.close()
      handle = null
    },
    update(next) {
      if (handle) handle.update(next)
      else pending = { ...pending, ...next }
    },
  }
}
