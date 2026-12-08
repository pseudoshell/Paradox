"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { ThemeProvider as NextThemesProvider, type ThemeProviderProps } from "next-themes";

/** Routes that are dark regardless of the reader's theme preference. */
const DARK_ONLY_PREFIXES = ["/login", "/signup", "/forgot-password", "/reset-password", "/auth/product"];

function isDarkOnlyRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  return DARK_ONLY_PREFIXES.some(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function ThemeProvider({ children, ...props }: ThemeProviderProps) {
  const pathname = usePathname();
  // Auth screens are part of the first impression, so they are dark-only. The
  // provider resolves this before paint through its own script, which keeps the
  // app's own theme preference untouched everywhere else.
  return (
    <NextThemesProvider
      {...props}
      forcedTheme={isDarkOnlyRoute(pathname) ? "dark" : undefined}
    >
      {children}
    </NextThemesProvider>
  );
}
