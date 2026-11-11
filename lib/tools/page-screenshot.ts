import { tool } from 'ai';
import { z } from 'zod';
import { createTimeoutSignal } from '../http/timeout-signal.ts';
import { isPublicWebUrl } from '../research/source-normalization.ts';
import { MAX_SHARE_BYTES, SCREENSHOT_FILE_NAME, SCREENSHOT_MIME_TYPE } from '../sandbox/attachments.ts';
import type { ShareFileRequest } from '../sandbox/tools';
import type { SharedFileDescriptor } from '../sandbox/attachments';

type ToolExecution = { abortSignal?: AbortSignal };

export interface ScreenshotError {
  error: string;
  errorCode: string;
}

interface ScreenshotKeys {
  firecrawlKey?: string | null;
}

type ShareScreenshot = (file: ShareFileRequest) => Promise<SharedFileDescriptor | null>;

/** A capture is a scrape: Firecrawl renders the page, so it takes seconds. */
const CAPTURE_TIMEOUT_MS = 25_000;
const DOWNLOAD_TIMEOUT_MS = 15_000;

const DEFAULT_WIDTH = 1280;
const DEFAULT_HEIGHT = 800;
const WIDTH_RANGE = [320, 1920] as const;
const HEIGHT_RANGE = [240, 2160] as const;
/** Enough to keep text legible without inflating the bytes we store. */
const QUALITY = 75;

interface ScreenshotRequestInput {
  url: string;
  fullPage: boolean;
  width?: number;
  height?: number;
}

const clamp = (value: number, [min, max]: readonly [number, number]) =>
  Math.min(max, Math.max(min, Math.round(value)));

/** The Firecrawl scrape that asks for a screenshot instead of markdown. */
export function screenshotRequest({ url, fullPage, width, height }: ScreenshotRequestInput) {
  return {
    url,
    formats: [{
      type: 'screenshot',
      fullPage,
      quality: QUALITY,
      viewport: {
        width: clamp(width ?? DEFAULT_WIDTH, WIDTH_RANGE),
        height: clamp(height ?? DEFAULT_HEIGHT, HEIGHT_RANGE),
      },
    }],
  };
}

/**
 * The result carries a signed link that expires within a day, which is why the
 * bytes are copied into our storage before anything links to them.
 */
export function screenshotUrlFrom(payload: unknown): string | null {
  const url = (payload as { data?: { screenshot?: unknown } } | null)?.data?.screenshot;
  return typeof url === 'string' && url.startsWith('https://') ? url : null;
}

/** What Firecrawl said went wrong, for the model to read instead of a stack. */
export function screenshotFailureReason(payload: unknown): string | null {
  const body = payload as { error?: unknown; data?: { metadata?: { error?: unknown } } } | null;
  const reason = body?.error ?? body?.data?.metadata?.error;
  return typeof reason === 'string' && reason.trim() ? reason.trim() : null;
}

/** Reads a downloaded capture, refusing anything that is not an image we can share. */
export async function readImageResponse(response: Response): Promise<Uint8Array | ScreenshotError> {
  if (!response.ok) {
    return { error: `The capture could not be downloaded (${response.status}).`, errorCode: 'download_failed' };
  }
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (!contentType.startsWith('image/')) {
    return { error: 'The capture came back as something other than an image.', errorCode: 'capture_failed' };
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0) {
    return { error: 'The capture came back empty.', errorCode: 'capture_failed' };
  }
  if (bytes.byteLength > MAX_SHARE_BYTES) {
    return { error: 'The capture is too large to share.', errorCode: 'capture_failed' };
  }
  return bytes;
}

async function capturePage(
  firecrawlKey: string,
  request: ReturnType<typeof screenshotRequest>,
  signal?: AbortSignal,
): Promise<Uint8Array | ScreenshotError> {
  const response = await fetch('https://api.firecrawl.dev/v2/scrape', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${firecrawlKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(request),
    signal: createTimeoutSignal(CAPTURE_TIMEOUT_MS, signal),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    return {
      error: screenshotFailureReason(payload) ?? `The page could not be captured (${response.status}).`,
      errorCode: 'capture_failed',
    };
  }

  const shotUrl = screenshotUrlFrom(payload);
  if (!shotUrl) {
    return {
      error: screenshotFailureReason(payload) ?? 'Firecrawl returned no screenshot for that page.',
      errorCode: 'capture_failed',
    };
  }

  const image = await fetch(shotUrl, { signal: createTimeoutSignal(DOWNLOAD_TIMEOUT_MS, signal) });
  return readImageResponse(image);
}

const isError = (value: Uint8Array | ScreenshotError): value is ScreenshotError => !(value instanceof Uint8Array);

/**
 * A page's appearance as an image, rendered by Firecrawl rather than by a
 * computer, so it works in any chat and survives our own proxy rules.
 */
export const createScreenshotPageTool = ({
  keys,
  shareFile,
}: {
  keys: ScreenshotKeys;
  shareFile?: ShareScreenshot;
}) => {
  return tool({
    description: [
      'Capture what a public web page looks like and share the picture in the chat.',
      'Use it when seeing the page is the answer: a layout, a chart, a pricing table, a product page, a design to review.',
      'Firecrawl renders the page, so it needs no computer and works for any public URL, but it takes several seconds and costs a scrape, so do not call it to check that a page exists.',
      'If the page needs you to log in, click, or type before it shows what matters, or you are capturing your own desktop or work in progress, use the computer screenshot tool instead.',
    ].join(' '),
    inputSchema: z.object({
      url: z.string().min(1).max(2_000).describe('The public http or https page to capture.'),
      fullPage: z
        .boolean()
        .optional()
        .default(false)
        .describe('Capture the whole page instead of the first screen. Defaults to false.'),
      width: z
        .number()
        .int()
        .min(WIDTH_RANGE[0])
        .max(WIDTH_RANGE[1])
        .optional()
        .describe('Viewport width in pixels. Defaults to 1280.'),
      height: z
        .number()
        .int()
        .min(HEIGHT_RANGE[0])
        .max(HEIGHT_RANGE[1])
        .optional()
        .describe('Viewport height in pixels. Defaults to 800; raise it to show more of a tall layout.'),
    }),
    execute: async (
      { url, fullPage, width, height }: { url: string; fullPage: boolean; width?: number; height?: number },
      { abortSignal }: ToolExecution,
    ) => {
      if (!keys.firecrawlKey) {
        return { error: 'Page screenshots are not configured for this workspace.', errorCode: 'unavailable' };
      }
      if (!shareFile) {
        return { error: 'Sharing images is not available in this chat.', errorCode: 'sharing_unavailable' };
      }
      if (!isPublicWebUrl(url)) {
        return { error: 'Only public http and https pages can be captured.', errorCode: 'invalid_url', url };
      }

      const request = screenshotRequest({ url, fullPage, width, height });

      try {
        const capture = await capturePage(keys.firecrawlKey, request, abortSignal);
        if (isError(capture)) return { ...capture, url };

        const descriptor = await shareFile({
          bytes: capture,
          filename: SCREENSHOT_FILE_NAME,
          metadata: { provider: 'firecrawl', source: 'page', url, fullPage },
          mimeType: SCREENSHOT_MIME_TYPE,
          source: 'screenshot',
        });
        if (!descriptor) {
          return { error: 'The screenshot could not be added to the chat.', errorCode: 'share_failed', url };
        }

        return {
          url,
          fullPage,
          width: request.formats[0].viewport.width,
          height: request.formats[0].viewport.height,
          name: descriptor.name,
          mimeType: descriptor.mimeType,
          size: descriptor.size,
          shared: true,
        };
      } catch (error) {
        if (abortSignal?.aborted) throw error;
        console.error('Page screenshot failed:', error);
        return {
          error: 'The page could not be captured. Check the URL and try again.',
          errorCode: 'capture_failed',
          url,
        };
      }
    },
  } as any);
};
