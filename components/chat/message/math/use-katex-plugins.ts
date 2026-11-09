"use client";

import { useEffect, useState } from 'react';
import type { KatexPlugins } from './katex-plugins';

let cached: KatexPlugins | null = null;
let inFlight: Promise<KatexPlugins> | null = null;

/** Loads the math renderer once per session; every later caller reuses the result. */
export function loadKatexPlugins(): Promise<KatexPlugins> {
  if (cached) return Promise.resolve(cached);
  if (!inFlight) {
    inFlight = import('./katex-plugins').then(
      (module) => {
        cached = module.katexPlugins;
        inFlight = null;
        return cached;
      },
      (error) => {
        inFlight = null;
        throw error;
      },
    );
  }
  return inFlight;
}

/**
 * Returns the math plugins for a reply that contains math, and null for every
 * reply that does not — which is what keeps the math renderer out of the common
 * reply's bundle. While the chunk is in flight the caller renders with the basic
 * plugins, then re-renders typeset.
 */
export function useKatexPlugins(enabled: boolean): KatexPlugins | null {
  const [plugins, setPlugins] = useState<KatexPlugins | null>(cached);

  useEffect(() => {
    if (!enabled || plugins) return;
    let active = true;
    loadKatexPlugins().then(
      (loaded) => {
        if (active) setPlugins(loaded);
      },
      (error) => {
        console.error('Failed to load the math renderer:', error);
      },
    );
    return () => {
      active = false;
    };
  }, [enabled, plugins]);

  return enabled ? plugins ?? cached : null;
}
