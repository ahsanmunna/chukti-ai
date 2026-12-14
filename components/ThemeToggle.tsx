"use client";

import { useSyncExternalStore } from "react";
import {
  getServerThemeSnapshot,
  getThemeSnapshot,
  setUserTheme,
  subscribeToTheme,
} from "@/lib/ui/theme";

interface ThemeToggleProps {
  toDarkLabel: string;
  toLightLabel: string;
}

export function ThemeToggle({ toDarkLabel, toLightLabel }: ThemeToggleProps) {
  const theme = useSyncExternalStore(
    subscribeToTheme,
    getThemeSnapshot,
    getServerThemeSnapshot,
  );

  const isDark = theme === "dark";
  const label = isDark ? toLightLabel : toDarkLabel;

  return (
    <button
      type="button"
      onClick={() => setUserTheme(isDark ? "light" : "dark")}
      aria-label={label}
      title={label}
      className="inline-flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-md border border-border-default bg-surface-subtle text-text-secondary hover:border-border-strong hover:text-text-primary tab-transition focus-visible:ring-2 focus-visible:ring-accent-primary focus:outline-none"
    >
      {/* Sun icon shown in dark mode (click switches to light mode) */}
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="hidden h-4 w-4 dark:block"
      >
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2" />
        <path d="M12 20v2" />
        <path d="m4.93 4.93 1.41 1.41" />
        <path d="m17.66 17.66 1.41 1.41" />
        <path d="M2 12h2" />
        <path d="M20 12h2" />
        <path d="m6.34 17.66-1.41 1.41" />
        <path d="m19.07 4.93-1.41 1.41" />
      </svg>

      {/* Moon icon shown in light mode (click switches to dark mode) */}
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="block h-4 w-4 dark:hidden"
      >
        <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
      </svg>
    </button>
  );
}
