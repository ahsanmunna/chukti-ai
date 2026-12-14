export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "chukti-theme";
const THEME_CHANGE_EVENT = "chukti-theme-change";

/**
 * Synchronous inline script injected into <head> before first paint so the
 * initial theme matches localStorage (if saved and accessible) or the user's
 * system prefers-color-scheme with zero flash of the wrong theme.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var k="${THEME_STORAGE_KEY}";var t=null;try{t=localStorage.getItem(k)}catch(e){}if(t!=="light"&&t!=="dark"){t=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}var r=document.documentElement;if(t==="dark"){r.classList.add("dark");r.dataset.theme="dark";r.style.colorScheme="dark"}else{r.classList.remove("dark");r.dataset.theme="light";r.style.colorScheme="light"}}catch(e){}})();`;

let memoryThemeOverride: Theme | null = null;

export function readStoredTheme(): Theme | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === "light" || raw === "dark") {
      return raw;
    }
  } catch {
    // Storage may be blocked in private/sandboxed contexts; fall back to in-memory/system.
  }
  return memoryThemeOverride;
}

export function getSystemTheme(): Theme {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "light";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function resolveEffectiveTheme(): Theme {
  return readStoredTheme() ?? getSystemTheme();
}

export function applyThemeToDocument(theme: Theme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (theme === "dark") {
    root.classList.add("dark");
    root.dataset.theme = "dark";
    root.style.colorScheme = "dark";
  } else {
    root.classList.remove("dark");
    root.dataset.theme = "light";
    root.style.colorScheme = "light";
  }
}

export function setUserTheme(theme: Theme): void {
  memoryThemeOverride = theme;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Storage blocked — in-memory override keeps the toggle working for this session.
    }
    applyThemeToDocument(theme);
    window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
  }
}

export function getThemeSnapshot(): Theme {
  if (typeof document === "undefined") return "light";
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

export function getServerThemeSnapshot(): Theme {
  return "light";
}

export function subscribeToTheme(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const handleThemeEvent = () => callback();

  const handleStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY || event.key === null) {
      applyThemeToDocument(resolveEffectiveTheme());
      callback();
    }
  };

  const mediaQuery =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-color-scheme: dark)")
      : null;

  const handleSystemChange = () => {
    if (!readStoredTheme()) {
      applyThemeToDocument(getSystemTheme());
      callback();
    }
  };

  window.addEventListener(THEME_CHANGE_EVENT, handleThemeEvent);
  window.addEventListener("storage", handleStorage);
  mediaQuery?.addEventListener?.("change", handleSystemChange);

  return () => {
    window.removeEventListener(THEME_CHANGE_EVENT, handleThemeEvent);
    window.removeEventListener("storage", handleStorage);
    mediaQuery?.removeEventListener?.("change", handleSystemChange);
  };
}

export function resetMemoryThemeForTests(): void {
  memoryThemeOverride = null;
}
