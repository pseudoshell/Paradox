"use client";

import { memo, useEffect, useState } from 'react';
import { Globe } from 'lucide-react';
import { cn } from '@/lib/utils';

const MAX_MEMORY_FAVICONS = 200;
const memoryFaviconCache = new Map<string, string>();

function rememberFavicon(domain: string, value: string) {
  memoryFaviconCache.delete(domain);
  memoryFaviconCache.set(domain, value);
  while (memoryFaviconCache.size > MAX_MEMORY_FAVICONS) {
    const oldest = memoryFaviconCache.keys().next().value;
    if (oldest === undefined) break;
    memoryFaviconCache.delete(oldest);
  }
}
const pendingFavicons = new Map<string, Promise<string | null>>();

const getFavicon = (domain: string): Promise<string | null> => {
  const memCached = memoryFaviconCache.get(domain);
  if (memCached) {
    return Promise.resolve(memCached === 'FAILED' ? null : memCached);
  }

  const pending = pendingFavicons.get(domain);
  if (pending) {
    return pending;
  }

  const promise = (async () => {
    try {
      const googleFavicon = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;
      const proxiedFavicon = `/api/proxy-image?url=${encodeURIComponent(googleFavicon)}`;
      const res = await fetch(proxiedFavicon, {
        signal: AbortSignal.timeout(6000),
      });

      if (!res.ok) {
        rememberFavicon(domain, 'FAILED');
        return null;
      }

      const blob = await res.blob();
      const base64data = await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });

      if (!base64data) {
        rememberFavicon(domain, 'FAILED');
        return null;
      }

      rememberFavicon(domain, base64data);
      return base64data;
    } catch (err) {
      console.warn('Error fetching favicon for domain:', domain, err);
      rememberFavicon(domain, 'FAILED');
      return null;
    } finally {
      pendingFavicons.delete(domain);
    }
  })();

  pendingFavicons.set(domain, promise);
  return promise;
};

export const FaviconImage = memo(
  ({ className, domain }: { className?: string; domain: string }) => {
    const [src, setSrc] = useState<string | null>(() => {
      const cached = memoryFaviconCache.get(domain);
      return cached && cached !== 'FAILED' ? cached : null;
    });
    const [error, setError] = useState(
      () => memoryFaviconCache.get(domain) === 'FAILED',
    );

    useEffect(() => {
      const cached = memoryFaviconCache.get(domain);
      if (cached) {
        if (cached === 'FAILED') {
          setError(true);
        } else {
          setSrc(cached);
          setError(false);
        }
        return;
      }

      let active = true;
      getFavicon(domain).then((data) => {
        if (!active) return;
        if (data) {
          setSrc(data);
          setError(false);
        } else {
          setError(true);
        }
      });

      return () => {
        active = false;
      };
    }, [domain]);

    if (error || !src) {
      return <Globe className={cn('text-muted-foreground', className)} />;
    }

    return (
      <img
        alt=""
        className={cn('w-full h-full object-cover shrink-0 block', className)}
        onError={() => setError(true)}
        src={src}
        style={{ margin: 0 }}
      />
    );
  },
);

FaviconImage.displayName = 'FaviconImage';
