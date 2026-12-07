import { afterEach, expect, test } from "bun:test"

import { mountWidget } from "../src/browser.js"

// A fake loader global: records what the SDK asks of it.
function fakeLoader() {
  const calls: string[] = []
  const g = globalThis as Record<string, unknown>
  g.document = {}
  g.window = {
    Verifyme: {
      version: "1",
      open: (o: { theme?: unknown }) => {
        calls.push("open:" + JSON.stringify(o.theme ?? null))
        return {
          close: () => calls.push("close"),
          update: (n: { theme?: unknown }) => calls.push("update:" + JSON.stringify(n.theme)),
        }
      },
    },
  }
  return calls
}

afterEach(() => {
  const g = globalThis as Record<string, unknown>
  delete g.document
  delete g.window
})

test("mountWidget applies updates made while the loader is loading", async () => {
  const calls = fakeLoader()
  const handle = mountWidget({ token: "vw_x", baseUrl: "https://a.test", theme: { radius: 4 } })
  handle.update({ theme: { radius: 8 } })
  await Promise.resolve()
  await Promise.resolve()
  expect(calls).toEqual(['open:{"radius":4}', 'update:{"radius":8}'])
  handle.close()
  expect(calls.at(-1)).toBe("close")
})

test("mountWidget closed before load never opens", async () => {
  const calls = fakeLoader()
  mountWidget({ token: "vw_x", baseUrl: "https://b.test" }).close()
  await Promise.resolve()
  await Promise.resolve()
  expect(calls).toEqual([])
})
