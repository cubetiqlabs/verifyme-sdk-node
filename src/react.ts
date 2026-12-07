/** React entry: the widget as a hook and a component.
 *
 *  `react` is an optional peer dependency — importing `@cubis/verifyme/react`
 *  is what pulls it in, so server-only users never pay for it. */

import {
  createElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
  type RefObject,
} from "react"

import {
  loadWidgetScript,
  mountWidget,
  type OpenWidgetOptions,
  type WidgetFailure,
  type WidgetHandle,
  type WidgetSuccess,
} from "./browser.js"

export type VerifyWidgetStatus = "idle" | "loading" | "ready" | "success" | "error"

export interface UseVerifyWidgetOptions extends Omit<OpenWidgetOptions, "container" | "token"> {
  /** The `widget_token` from your server. Render before it arrives: the loader
   *  script is fetched on mount, and the widget opens once this is set. */
  token: string | null | undefined
  /** Set false to keep the widget unmounted until the token is ready. */
  enabled?: boolean
}

export interface UseVerifyWidgetResult<T extends HTMLElement> {
  /** Attach to the element the widget renders into. */
  ref: RefObject<T | null>
  status: VerifyWidgetStatus
  result: WidgetSuccess | null
  error: WidgetFailure | null
  /** Closes the widget; it re-opens if the token changes. */
  close: () => void
}

/**
 * Mounts the widget into the returned ref.
 *
 * ```tsx
 * const { ref, status } = useVerifyWidget({
 *   token,
 *   onSuccess: ({ proof }) => redeemOnServer(proof),
 * })
 * return <div ref={ref} />
 * ```
 */
export function useVerifyWidget<T extends HTMLElement = HTMLDivElement>(
  options: UseVerifyWidgetOptions
): UseVerifyWidgetResult<T> {
  const { token, baseUrl, enabled = true, theme, labels, version, integrity, nonce } = options
  const ref = useRef<T | null>(null)
  const handle = useRef<WidgetHandle | null>(null)
  const [status, setStatus] = useState<VerifyWidgetStatus>("idle")
  const [result, setResult] = useState<WidgetSuccess | null>(null)
  const [error, setError] = useState<WidgetFailure | null>(null)

  // Callbacks and styling live in a ref, so a parent re-render with new
  // closures never tears the iframe down and restarts the verification.
  const latest = useRef(options)
  latest.current = options

  // Serialised so an inline object literal does not count as a change.
  const style = useMemo(() => JSON.stringify({ theme, labels }), [theme, labels])

  // Fetch the loader on mount, in parallel with your server creating the
  // session, so the widget opens as soon as the token arrives.
  useEffect(() => {
    loadWidgetScript(baseUrl, { version, integrity, nonce }).catch(() => {})
  }, [baseUrl, version, integrity, nonce])

  useEffect(() => {
    if (!enabled || !token || !ref.current) return
    let cancelled = false
    setStatus("loading")
    setResult(null)
    setError(null)

    const opened = mountWidget({
      ...latest.current,
      token,
      container: ref.current,
      onReady: () => {
        if (!cancelled) setStatus("ready")
        latest.current.onReady?.()
      },
      onSuccess: (success) => {
        if (!cancelled) {
          setStatus("success")
          setResult(success)
        }
        latest.current.onSuccess?.(success)
      },
      onError: (failure) => {
        if (!cancelled) {
          setStatus("error")
          setError(failure)
        }
        latest.current.onError?.(failure)
      },
      onClose: () => latest.current.onClose?.(),
    })
    handle.current = opened

    return () => {
      cancelled = true
      opened.close()
      if (handle.current === opened) handle.current = null
    }
    // theme/labels changes go through update() below, not a remount.
  }, [token, baseUrl, enabled])

  useEffect(() => {
    const next = JSON.parse(style) as { theme?: OpenWidgetOptions["theme"]; labels?: OpenWidgetOptions["labels"] }
    handle.current?.update(next)
  }, [style])

  return {
    ref,
    status,
    result,
    error,
    close: () => {
      handle.current?.close()
      handle.current = null
    },
  }
}

export interface VerifyWidgetProps extends UseVerifyWidgetOptions {
  className?: string
  style?: CSSProperties
  /** Called with the hook's state on every change, for custom chrome. */
  onStatusChange?: (status: VerifyWidgetStatus) => void
}

/**
 * The same thing as an element:
 *
 * ```tsx
 * <VerifyWidget token={token} onSuccess={({ proof }) => redeem(proof)} />
 * ```
 */
export function VerifyWidget({
  className,
  style,
  onStatusChange,
  ...options
}: VerifyWidgetProps): ReactElement {
  const { ref, status } = useVerifyWidget<HTMLDivElement>(options)
  const notify = useRef(onStatusChange)
  notify.current = onStatusChange
  useEffect(() => {
    notify.current?.(status)
  }, [status])
  return createElement("div", { ref, className, style, "data-verifyme-status": status })
}

export type { WidgetFailure, WidgetSuccess, WidgetHandle, OpenWidgetOptions }
export { loadWidgetScript }
