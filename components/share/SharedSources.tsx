'use client';

import { ArrowUpRight, Globe } from 'lucide-react';
import { safeExternalHref } from '@/utils/safe-external-url';
import type { AnswerSource } from '@/components/chat/SourceList';

interface SharedSourcesProps {
  sources: AnswerSource[];
}

/**
 * The sources block on a shared page. The in-app list is built to sit inside a
 * panel that owns its own padding and dividers, so reusing it here left the
 * rows flush against a second border. This keeps the same title-and-domain
 * language with the spacing a standalone page needs, and drops the citation
 * numbers, which mean nothing outside the conversation. Favicons are skipped
 * on purpose: their proxy is session-authenticated, so a visitor without an
 * account would only ever see a broken image.
 */
export function SharedSources({ sources }: SharedSourcesProps) {
  if (sources.length === 0) return null;

  return (
    <section className="mt-7" aria-label="Sources">
      <p className="mb-2.5 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
        Sources
      </p>
      <ul className="overflow-hidden rounded-2xl bg-black/[0.02] ring-1 ring-black/[0.06] dark:bg-white/[0.02] dark:ring-white/[0.06]">
        {sources.map((source, index) => {
          const domain = domainOf(source.url);
          return (
            <li
              className="border-t border-black/[0.06] first:border-t-0 dark:border-white/[0.06]"
              key={`${source.url}-${index}`}
            >
              <a
                className="group flex items-center gap-3 px-4 py-3 no-underline transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.03]"
                href={safeExternalHref(source.url)}
                rel="noopener noreferrer"
                target="_blank"
              >
                <Globe aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium leading-5 text-foreground/90 group-hover:text-foreground">
                    {source.title || domain}
                  </span>
                  <span className="block truncate text-[11px] leading-4 text-muted-foreground">
                    {domain}
                  </span>
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-50 transition-opacity group-hover:opacity-90" />
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
