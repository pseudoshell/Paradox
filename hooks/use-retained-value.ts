"use client";

import { useState } from "react";

/**
 * Keeps the last non-null value of `value`, so a dialog that is closing can
 * finish its exit animation with real content instead of collapsing to empty.
 *
 * This replaces writing a ref during render, which is what the previous
 * pattern did and what React forbids: a render-time ref write is not safe
 * under StrictMode's double render or concurrent rendering. Adjusting state
 * during render is the supported equivalent — React re-renders this component
 * immediately, before committing, so the returned value is never stale.
 */
export function useRetainedValue<T>(value: T | null | undefined): T | null {
  const [retained, setRetained] = useState<T | null>(value ?? null);

  if (value != null && value !== retained) {
    setRetained(value);
  }

  return value ?? retained;
}
