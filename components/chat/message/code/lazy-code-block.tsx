"use client";

import { Suspense, lazy } from 'react';
import { CodeBlockFrame } from './code-block-frame';
import { PlainCodeBody } from './plain-code-body';

const HighlightedCodeBody = lazy(() => import('./highlighted-code-body'));

let requested = false;

/** Starts fetching the highlighter before a reply's first code block finishes streaming. */
export function prefetchCodeBlock() {
  if (requested) return;
  requested = true;
  void import('./highlighted-code-body').catch(() => {
    requested = false;
  });
}

export interface LazyCodeBlockProps {
  language: string;
  codeString: string;
  isStreaming?: boolean;
}

export function LazyCodeBlock({ language, codeString, isStreaming }: LazyCodeBlockProps) {
  const languageLabel = language || 'text';

  return (
    <CodeBlockFrame
      language={language}
      codeString={codeString}
      renderBody={({ layoutClass }) => {
        const plainBody = (
          <PlainCodeBody
            languageLabel={languageLabel}
            codeString={codeString}
            layoutClass={layoutClass}
          />
        );

        if (isStreaming) return plainBody;

        return (
          <Suspense fallback={plainBody}>
            <HighlightedCodeBody
              languageLabel={languageLabel}
              codeString={codeString}
              layoutClass={layoutClass}
            />
          </Suspense>
        );
      }}
    />
  );
}
