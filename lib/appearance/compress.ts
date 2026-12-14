'use client';

import { backgroundOpacities, type Rgb } from './contrast';
import { MAX_BACKGROUND_BYTES, MAX_BACKGROUND_EDGE_PX } from './types';

export interface PreparedBackground {
  /** The plain rendition, for light theme: no blur, no fade, nothing added. */
  light: Blob;
  /** The rendition that melts into the composer at the bottom, for dark theme. */
  dark: Blob;
  /** The opacity this image can take in each theme, measured from its pixels. */
  opacity: { dark: number; light: number };
}

/**
 * Turns whatever was picked into the one file the page paints.
 *
 * The browser does the expensive part once, at upload: downscale to a screen
 * sized edge, blur the bottom ramp into the pixels themselves, and dissolve the
 * last sliver to transparency. What is stored is therefore a single static
 * image, and the page shows it with one element and no runtime blur, mask or
 * stacked gradient to composite on every frame.
 */
export async function prepareBackgroundImage(file: File): Promise<PreparedBackground> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) {
    // The browser could not decode it (a HEIC on most desktops, a corrupt
    // file). Sending the original would only hit the size limit, so say so.
    throw new Error('That image could not be read. Try a JPEG, PNG, or WebP.');
  }

  const edge = Math.min(1, MAX_BACKGROUND_EDGE_PX / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * edge));
  const height = Math.max(1, Math.round(bitmap.height * edge));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close();
    throw new Error('This browser could not prepare that image. Try another one.');
  }

  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const capacity = sampleBehindText(canvas, width, height);
  const plain = await encode(canvas, width, height);

  bakeBottomRamp(context, width, height);
  const ramped = await encode(canvas, width, height);

  return {
    dark: ramped ?? plain ?? file,
    light: plain ?? file,
    opacity: capacity,
  };
}

/**
 * Reads the pixels the headline and composer sit over, at a thumbnail size so
 * the read is a few thousand samples rather than a few million.
 */
function sampleBehindText(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
): { dark: number; light: number } {
  const thumbWidth = Math.min(96, width);
  const thumbHeight = Math.max(1, Math.round((height / width) * thumbWidth));
  const thumb = document.createElement('canvas');
  thumb.width = thumbWidth;
  thumb.height = thumbHeight;
  const thumbContext = thumb.getContext('2d', { willReadFrequently: true });
  if (!thumbContext) return { dark: 0.6, light: 0.35 };

  thumbContext.drawImage(canvas, 0, 0, thumbWidth, thumbHeight);
  const regionHeight = Math.max(1, Math.round(thumbHeight * 0.62));
  const pixels = thumbContext.getImageData(0, 0, thumbWidth, regionHeight).data;

  const samples: Rgb[] = [];
  for (let index = 0; index < pixels.length; index += 4) {
    samples.push({ b: pixels[index + 2], g: pixels[index + 1], r: pixels[index] });
  }
  return backgroundOpacities(samples);
}

/**
 * Blur strengthens toward the bottom edge and the last sliver fades to nothing,
 * so the surface behind the image takes over under the composer. Baking it here
 * keeps `backdrop-filter` out of the background layer entirely.
 */
function bakeBottomRamp(context: CanvasRenderingContext2D, width: number, height: number) {
  const rampHeight = Math.max(1, Math.round(height * 0.42));
  const rampTop = height - rampHeight;
  const blur = Math.max(2, Math.round(Math.min(width, height) * 0.014));

  const blurred = document.createElement('canvas');
  blurred.width = width;
  blurred.height = height;
  const blurredContext = blurred.getContext('2d');
  if (!blurredContext) return;

  blurredContext.filter = `blur(${blur}px)`;
  blurredContext.drawImage(context.canvas, 0, 0, width, height);
  blurredContext.filter = 'none';

  blurredContext.globalCompositeOperation = 'destination-in';
  const rampMask = blurredContext.createLinearGradient(0, rampTop, 0, height);
  rampMask.addColorStop(0, 'rgba(0, 0, 0, 0)');
  rampMask.addColorStop(1, 'rgba(0, 0, 0, 1)');
  blurredContext.fillStyle = rampMask;
  blurredContext.fillRect(0, rampTop, width, rampHeight);

  context.drawImage(blurred, 0, 0);

  const fadeHeight = Math.max(1, Math.round(height * 0.14));
  context.globalCompositeOperation = 'destination-out';
  const fade = context.createLinearGradient(0, height - fadeHeight, 0, height);
  fade.addColorStop(0, 'rgba(0, 0, 0, 0)');
  fade.addColorStop(1, 'rgba(0, 0, 0, 1)');
  context.fillStyle = fade;
  context.fillRect(0, height - fadeHeight, width, fadeHeight);
  context.globalCompositeOperation = 'source-over';
}

/**
 * WebP first because it halves the bytes at the same look. If the result is
 * still heavier than a background should be, it is re-encoded smaller rather
 * than shipped: a wallpaper is decoration, not a file worth a long download.
 */
async function encode(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
): Promise<Blob | null> {
  const attempts: Array<{ quality: number; scale: number }> = [
    { quality: 0.82, scale: 1 },
    { quality: 0.76, scale: 1 },
    { quality: 0.72, scale: 0.8 },
  ];

  for (const attempt of attempts) {
    const blob = await encodeOnce(canvas, width, height, attempt.scale, attempt.quality);
    if (blob && blob.size <= MAX_BACKGROUND_BYTES / 2) return blob;
    if (blob && attempt === attempts[attempts.length - 1]) return blob;
  }

  return null;
}

function encodeOnce(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  scale: number,
  quality: number,
): Promise<Blob | null> {
  if (scale >= 1) {
    return toBlob(canvas, quality);
  }

  const scaled = document.createElement('canvas');
  scaled.width = Math.max(1, Math.round(width * scale));
  scaled.height = Math.max(1, Math.round(height * scale));
  const scaledContext = scaled.getContext('2d');
  if (!scaledContext) return toBlob(canvas, quality);
  scaledContext.drawImage(canvas, 0, 0, scaled.width, scaled.height);
  return toBlob(scaled, quality);
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise(resolve => {
    canvas.toBlob(blob => {
      if (blob && blob.type === 'image/webp') {
        resolve(blob);
        return;
      }
      canvas.toBlob(jpeg => resolve(jpeg ?? blob), 'image/jpeg', quality + 0.04);
    }, 'image/webp', quality);
  });
}
