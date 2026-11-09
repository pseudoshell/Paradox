"use client";

import { memo } from 'react';
import { Highlight, themes, type PrismTheme } from 'prism-react-renderer';
import { useTheme } from 'next-themes';
import { cn } from '@/lib/utils';

const deepseekLightTheme: PrismTheme = {
  plain: {
    color: '#1f2937',
    backgroundColor: 'transparent',
  },
  styles: [
    {
      types: ['comment', 'prolog', 'doctype', 'cdata'],
      style: {
        color: '#9ca3af',
        fontStyle: 'italic',
      },
    },
    {
      types: ['namespace'],
      style: {
        opacity: 0.7,
      },
    },
    {
      types: ['string', 'attr-value', 'regex'],
      style: {
        color: '#16a34a',
      },
    },
    {
      types: ['punctuation', 'operator'],
      style: {
        color: '#4b5563',
      },
    },
    {
      types: ['number', 'boolean', 'constant', 'symbol', 'inserted'],
      style: {
        color: '#d97706',
      },
    },
    {
      types: ['keyword', 'atrule', 'selector'],
      style: {
        color: '#3b82f6',
        fontWeight: '500',
      },
    },
    {
      types: ['function', 'class-name', 'builtin'],
      style: {
        color: '#3b82f6',
      },
    },
    {
      types: ['variable', 'property', 'tag'],
      style: {
        color: '#1f2937',
      },
    },
    {
      types: ['deleted'],
      style: {
        color: '#ef4444',
      },
    },
    {
      types: ['italic'],
      style: {
        fontStyle: 'italic',
      },
    },
    {
      types: ['important', 'bold'],
      style: {
        fontWeight: 'bold',
      },
    },
  ],
};

export interface HighlightedCodeBodyProps {
  languageLabel: string;
  codeString: string;
  layoutClass: string;
}

function HighlightedCodeBodyComponent({ languageLabel, codeString, layoutClass }: HighlightedCodeBodyProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const codeTheme = isDark ? themes.vsDark : deepseekLightTheme;

  return (
    <Highlight theme={codeTheme} code={codeString} language={languageLabel}>
      {({ className, style, tokens, getLineProps, getTokenProps }) => (
        <pre
          className={cn(
            className,
            layoutClass,
            'm-0 p-4 text-[13px] leading-[1.65] custom-scrollbar',
          )}
          style={{
            ...style,
            backgroundColor: 'transparent',
            fontFamily: 'var(--font-jetbrains-mono), monospace',
          }}
          tabIndex={0}
          aria-label={`${languageLabel} code`}
        >
          {tokens.map((line, lineIndex) => (
            <div key={lineIndex} {...getLineProps({ line })}>
              {line.map((token, tokenIndex) => (
                <span key={tokenIndex} {...getTokenProps({ token })} />
              ))}
            </div>
          ))}
        </pre>
      )}
    </Highlight>
  );
}

const HighlightedCodeBody = memo(HighlightedCodeBodyComponent);

HighlightedCodeBody.displayName = 'HighlightedCodeBody';

export default HighlightedCodeBody;
