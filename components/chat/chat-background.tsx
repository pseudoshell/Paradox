'use client';

import { useTheme } from 'next-themes';
import { useAppearanceBackground } from '@/hooks/use-appearance-background';

/**
 * The image behind a new chat.
 *
 * No scrim and no dimming: the image shows at full strength in both themes.
 * Dark theme paints the rendition whose blur ramp and fade under the composer
 * were baked in at upload; light theme paints the plain image, nothing added.
 * Either way this layer is one element with one background paint, no runtime
 * blur, mask or stacked gradient over it.
 *
 * Fixed and inert, so nothing below it shifts or takes a pointer.
 */
export function ChatBackground() {
  const { background } = useAppearanceBackground();
  const { resolvedTheme } = useTheme();
  if (!background) return null;

  const url = resolvedTheme === 'dark' ? background.urls.dark : background.urls.light;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 select-none overflow-hidden [transform:translateZ(0)]"
    >
      <div
        className="absolute inset-0 bg-cover bg-center"
        style={{ backgroundImage: `url("${url}")` }}
      />
    </div>
  );
}
