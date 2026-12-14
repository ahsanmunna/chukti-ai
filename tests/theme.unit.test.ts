import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThemeToggle } from "@/components/ThemeToggle";
import bn from "@/lib/i18n/bn.json";
import en from "@/lib/i18n/en.json";
import {
  THEME_INIT_SCRIPT,
  THEME_STORAGE_KEY,
  readStoredTheme,
  resetMemoryThemeForTests,
  resolveEffectiveTheme,
  setUserTheme,
} from "@/lib/ui/theme";

function createFakeDom({
  prefersDark,
  initialStorage = {},
  blockStorage = false,
}: {
  prefersDark: boolean;
  initialStorage?: Record<string, string>;
  blockStorage?: boolean;
}) {
  const classes = new Set<string>();
  const store = new Map<string, string>(Object.entries(initialStorage));

  const documentElement = {
    classList: {
      add: (c: string) => classes.add(c),
      remove: (c: string) => classes.delete(c),
      contains: (c: string) => classes.has(c),
    },
    dataset: {} as Record<string, string>,
    style: { colorScheme: "" },
  };

  const localStorageMock = {
    getItem: (key: string) => {
      if (blockStorage) throw new Error("SecurityError: storage blocked");
      return store.has(key) ? store.get(key)! : null;
    },
    setItem: (key: string, val: string) => {
      if (blockStorage) throw new Error("SecurityError: storage blocked");
      store.set(key, val);
    },
  };

  const windowMock = {
    localStorage: localStorageMock,
    matchMedia: (query: string) => ({
      matches: query.includes("prefers-color-scheme: dark") ? prefersDark : false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  return { classes, store, documentElement, windowMock, localStorageMock };
}

describe("Phase 9: Theme management, anti-flash script, and storage fallback", () => {
  afterEach(() => {
    resetMemoryThemeForTests();
    vi.unstubAllGlobals();
  });

  it("THEME_INIT_SCRIPT defaults to prefers-color-scheme when localStorage has no value", () => {
    const darkDom = createFakeDom({ prefersDark: true });
    const runInit = new Function("window", "document", "localStorage", THEME_INIT_SCRIPT);
    runInit(darkDom.windowMock, { documentElement: darkDom.documentElement }, darkDom.localStorageMock);

    expect(darkDom.classes.has("dark")).toBe(true);
    expect(darkDom.documentElement.dataset.theme).toBe("dark");
    expect(darkDom.documentElement.style.colorScheme).toBe("dark");

    const lightDom = createFakeDom({ prefersDark: false });
    runInit(lightDom.windowMock, { documentElement: lightDom.documentElement }, lightDom.localStorageMock);

    expect(lightDom.classes.has("dark")).toBe(false);
    expect(lightDom.documentElement.dataset.theme).toBe("light");
    expect(lightDom.documentElement.style.colorScheme).toBe("light");
  });

  it("THEME_INIT_SCRIPT lets stored preference override system setting", () => {
    const dom = createFakeDom({
      prefersDark: true,
      initialStorage: { [THEME_STORAGE_KEY]: "light" },
    });
    const runInit = new Function("window", "document", "localStorage", THEME_INIT_SCRIPT);
    runInit(dom.windowMock, { documentElement: dom.documentElement }, dom.localStorageMock);

    expect(dom.classes.has("dark")).toBe(false);
    expect(dom.documentElement.dataset.theme).toBe("light");
  });

  it("THEME_INIT_SCRIPT does not throw when localStorage is blocked and falls back to system setting", () => {
    const dom = createFakeDom({ prefersDark: true, blockStorage: true });
    const runInit = new Function("window", "document", "localStorage", THEME_INIT_SCRIPT);

    expect(() =>
      runInit(dom.windowMock, { documentElement: dom.documentElement }, dom.localStorageMock),
    ).not.toThrow();

    expect(dom.classes.has("dark")).toBe(true);
    expect(dom.documentElement.dataset.theme).toBe("dark");
  });

  it("setUserTheme and readStoredTheme still work in-memory if localStorage throws", () => {
    const dom = createFakeDom({ prefersDark: false, blockStorage: true });
    vi.stubGlobal("window", dom.windowMock);
    vi.stubGlobal("document", { documentElement: dom.documentElement });
    vi.stubGlobal("Event", class { constructor(public type: string) {} });

    expect(readStoredTheme()).toBeNull();
    expect(resolveEffectiveTheme()).toBe("light");

    expect(() => setUserTheme("dark")).not.toThrow();
    expect(dom.classes.has("dark")).toBe(true);
    expect(dom.documentElement.dataset.theme).toBe("dark");
    expect(readStoredTheme()).toBe("dark");
    expect(resolveEffectiveTheme()).toBe("dark");
  });

  it("ThemeToggle renders accessible labels in English and Bangla", () => {
    const enHtml = renderToStaticMarkup(
      React.createElement(ThemeToggle, {
        toDarkLabel: en.header.themeToggleToDark,
        toLightLabel: en.header.themeToggleToLight,
      }),
    );
    expect(enHtml).toContain(`aria-label="${en.header.themeToggleToDark}"`);

    const bnHtml = renderToStaticMarkup(
      React.createElement(ThemeToggle, {
        toDarkLabel: bn.header.themeToggleToDark,
        toLightLabel: bn.header.themeToggleToLight,
      }),
    );
    expect(bnHtml).toContain(`aria-label="${bn.header.themeToggleToDark}"`);
  });

  it("globals.css defines matching design tokens for :root and .dark plus prefers-reduced-motion overrides", () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), "app/globals.css"), "utf8");
    const rootBlock = css.match(/:root\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
    const darkBlock = css.match(/\n\.dark\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";

    const extractVars = (block: string) =>
      Array.from(block.matchAll(/(--[a-z0-9-]+)\s*:/g))
        .map((m) => m[1])
        .sort();

    const rootVars = extractVars(rootBlock);
    const darkVars = extractVars(darkBlock);

    expect(rootVars.length).toBeGreaterThan(25);
    expect(darkVars).toEqual(rootVars);

    expect(css).toContain("@custom-variant dark");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain("animation-delay: 0s !important;");
    expect(css).toContain("transition-delay: 0s !important;");
  });
});
