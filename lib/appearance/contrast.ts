/**
 * How much of a background image a theme can take.
 *
 * Ported from the approach Zeron uses for its wallpaper: the image is not
 * veiled by a scrim, its own opacity is capped so the worst pixel behind the
 * text still clears WCAG contrast against the app surface. A bright image in
 * dark theme fades hard; a dim one can show at full strength, and the same
 * holds inverted in light theme. One number per theme, computed once at upload.
 */

export interface Rgb {
  b: number;
  g: number;
  r: number;
}

export const THEME_TEXT_AND_SURFACE: Record<'dark' | 'light', { background: Rgb; text: Rgb }> = {
  dark: { background: hslToRgb(240, 6, 6.5), text: hslToRgb(240, 5, 92) },
  light: { background: hslToRgb(45, 35, 97), text: hslToRgb(45, 10, 3.9) },
};

/** Opacity bounds, so the image is neither invisible nor past its readable cap. */
export const MIN_BACKGROUND_OPACITY = 0.2;
export const MAX_BACKGROUND_OPACITY = 1;
export const MIN_BACKGROUND_CONTRAST = 4.5;

export function hslToRgb(h: number, s: number, l: number): Rgb {
  const hue = ((h % 360) + 360) % 360;
  const saturation = s / 100;
  const lightness = l / 100;
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lightness - chroma / 2;
  const [r, g, b] =
    hue < 60 ? [chroma, x, 0]
      : hue < 120 ? [x, chroma, 0]
        : hue < 180 ? [0, chroma, x]
          : hue < 240 ? [0, x, chroma]
            : hue < 300 ? [x, 0, chroma]
              : [chroma, 0, x];

  return {
    b: Math.round((b + m) * 255),
    g: Math.round((g + m) * 255),
    r: Math.round((r + m) * 255),
  };
}

/** WCAG relative luminance from gamma-encoded sRGB. */
export function relativeLuminance({ b, g, r }: Rgb): number {
  const channel = (value: number) => {
    const normalized = value / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(first: Rgb, second: Rgb): number {
  const a = relativeLuminance(first);
  const b = relativeLuminance(second);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * The largest opacity at which the image, composited over the surface, keeps the
 * text readable. Worst case is the brightest sampled pixel when the text is
 * light, the darkest when it is dark, so one blown highlight cannot pass for a
 * whole photograph.
 */
export function safeOpacity(input: {
  background: Rgb;
  maxOpacity?: number;
  minContrast?: number;
  samples: Rgb[];
  text: Rgb;
}): number {
  const maxOpacity = input.maxOpacity ?? MAX_BACKGROUND_OPACITY;
  const minContrast = input.minContrast ?? MIN_BACKGROUND_CONTRAST;
  if (input.samples.length === 0) return 0;

  const sorted = [...input.samples].sort(
    (first, second) => relativeLuminance(first) - relativeLuminance(second),
  );
  const lightText = relativeLuminance(input.text) > relativeLuminance(input.background);
  const worst = lightText
    ? sorted[Math.round((sorted.length - 1) * 0.95)]
    : sorted[Math.round((sorted.length - 1) * 0.05)];

  const composite = (alpha: number): Rgb => ({
    b: Math.round(alpha * worst.b + (1 - alpha) * input.background.b),
    g: Math.round(alpha * worst.g + (1 - alpha) * input.background.g),
    r: Math.round(alpha * worst.r + (1 - alpha) * input.background.r),
  });
  const readable = (alpha: number) => contrastRatio(input.text, composite(alpha)) >= minContrast;

  if (readable(maxOpacity)) return maxOpacity;

  let low = 0;
  let high = maxOpacity;
  for (let step = 0; step < 20; step += 1) {
    const mid = (low + high) / 2;
    if (readable(mid)) low = mid;
    else high = mid;
  }
  return low;
}

/** The two opacities a stored background carries, as 0-1 fractions. */
export function backgroundOpacities(samples: Rgb[]): { dark: number; light: number } {
  const clamp = (value: number) =>
    Math.min(MAX_BACKGROUND_OPACITY, Math.max(MIN_BACKGROUND_OPACITY, value));

  return {
    dark: Number(
      clamp(safeOpacity({
        background: THEME_TEXT_AND_SURFACE.dark.background,
        samples,
        text: THEME_TEXT_AND_SURFACE.dark.text,
      })).toFixed(2),
    ),
    light: Number(
      clamp(safeOpacity({
        background: THEME_TEXT_AND_SURFACE.light.background,
        samples,
        text: THEME_TEXT_AND_SURFACE.light.text,
      })).toFixed(2),
    ),
  };
}
