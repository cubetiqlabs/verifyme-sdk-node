/** Vue 3 entry: the widget as a composable and a component.
 *
 *  `vue` is an optional peer dependency — importing `@cubis/verifyme/vue` is
 *  what pulls it in. Nuxt: render it client-side only (`<ClientOnly>`). */

import {
  defineComponent,
  h,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  toValue,
  watch,
  type MaybeRefOrGetter,
  type PropType,
  type Ref,
} from "vue"

import {
  loadWidgetScript,
  mountWidget,
  type OpenWidgetOptions,
  type WidgetFailure,
  type WidgetHandle,
  type WidgetLabels,
  type WidgetSuccess,
  type WidgetTheme,
} from "./browser.js"

export type VerifyWidgetStatus = "idle" | "loading" | "ready" | "success" | "error"

export interface UseVerifyWidgetOptions extends Omit<OpenWidgetOptions, "container" | "token" | "theme" | "labels"> {
  /** The `widget_token` from your server; a ref or getter, so it can arrive later. */
  token: MaybeRefOrGetter<string | null | undefined>
  theme?: MaybeRefOrGetter<WidgetTheme | undefined>
  labels?: MaybeRefOrGetter<WidgetLabels | undefined>
}

export interface UseVerifyWidgetResult {
  /** Bind to the element the widget renders into: `<div ref="el" />`. */
  el: Ref<HTMLElement | null>
  status: Ref<VerifyWidgetStatus>
  result: Ref<WidgetSuccess | null>
  error: Ref<WidgetFailure | null>
  close: () => void
}

/**
 * Mounts the widget into `el`, re-opening when the token changes.
 *
 * ```vue
 * <script setup>
 * const token = ref(null) // set once your server answers
 * const { el, status } = useVerifyWidget({ token, onSuccess: ({ proof }) => redeem(proof) })
 * </script>
 * <template><div ref="el" /></template>
 * ```
 */
export function useVerifyWidget(options: UseVerifyWidgetOptions): UseVerifyWidgetResult {
  const el = ref<HTMLElement | null>(null)
  const status = ref<VerifyWidgetStatus>("idle")
  const result = shallowRef<WidgetSuccess | null>(null)
  const error = shallowRef<WidgetFailure | null>(null)
  let handle: WidgetHandle | null = null

  const close = () => {
    handle?.close()
    handle = null
  }

  const start = () => {
    close()
    const token = toValue(options.token)
    if (!token || !el.value) return
    status.value = "loading"
    result.value = null
    error.value = null
    handle = mountWidget({
      ...options,
      token,
      theme: toValue(options.theme),
      labels: toValue(options.labels),
      container: el.value,
      onReady: () => {
        status.value = "ready"
        options.onReady?.()
      },
      onSuccess: (success) => {
        status.value = "success"
        result.value = success
        options.onSuccess?.(success)
      },
      onError: (failure) => {
        status.value = "error"
        error.value = failure
        options.onError?.(failure)
      },
    })
  }

  onMounted(() => {
    // Warm the loader while your server is still creating the session.
    loadWidgetScript(options.baseUrl, options).catch(() => {})
    watch([() => toValue(options.token), el], start, { immediate: true })
  })
  watch(
    () => [toValue(options.theme), toValue(options.labels)] as const,
    ([theme, labels]) => handle?.update({ theme, labels }),
    { deep: true }
  )
  onBeforeUnmount(close)

  return { el, status, result, error, close }
}

/**
 * The same thing as a component:
 *
 * ```vue
 * <VerifyWidget :token="token" :theme="{ primary: '#4f46e5' }" @success="({ proof }) => redeem(proof)" />
 * ```
 */
export const VerifyWidget = defineComponent({
  name: "VerifyWidget",
  props: {
    token: { type: String as PropType<string | null>, default: null },
    baseUrl: String,
    theme: Object as PropType<WidgetTheme>,
    labels: Object as PropType<WidgetLabels>,
    title: String,
    height: Number,
    version: String,
    integrity: String,
    nonce: String,
  },
  emits: {
    ready: () => true,
    success: (_: WidgetSuccess) => true,
    error: (_: WidgetFailure) => true,
    close: () => true,
  },
  setup(props, { emit }) {
    const { el, status } = useVerifyWidget({
      token: () => props.token,
      theme: () => props.theme,
      labels: () => props.labels,
      ...(props.baseUrl ? { baseUrl: props.baseUrl } : {}),
      ...(props.title ? { title: props.title } : {}),
      ...(props.height ? { height: props.height } : {}),
      ...(props.version ? { version: props.version } : {}),
      ...(props.integrity ? { integrity: props.integrity } : {}),
      ...(props.nonce ? { nonce: props.nonce } : {}),
      onReady: () => emit("ready"),
      onSuccess: (r) => emit("success", r),
      onError: (e) => emit("error", e),
      onClose: () => emit("close"),
    })
    return () => h("div", { ref: el, "data-verifyme-status": status.value })
  },
})

export type { WidgetFailure, WidgetSuccess, WidgetHandle, WidgetTheme, WidgetLabels, OpenWidgetOptions }
export { loadWidgetScript }
