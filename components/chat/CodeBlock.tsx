"use client";

import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Check, Code2, Copy, Download, WrapText } from 'lucide-react';
import { Highlight, themes, type PrismTheme } from 'prism-react-renderer';
import { useTheme } from 'next-themes';
import { cn } from '@/lib/utils';
import { useCustomToast } from '@/components/ui/custom-toast';

interface CodeBlockProps {
  language: string;
  codeString: string;
  index: number;
  isStreaming?: boolean;
}



const LANGUAGE_EXTENSIONS: Record<string, string> = {
  javascript: 'js',
  typescript: 'ts',
  jsx: 'jsx',
  tsx: 'tsx',
  python: 'py',
  java: 'java',
  cpp: 'cpp',
  'c++': 'cpp',
  c: 'c',
  csharp: 'cs',
  'c#': 'cs',
  ruby: 'rb',
  go: 'go',
  rust: 'rs',
  php: 'php',
  swift: 'swift',
  kotlin: 'kt',
  scala: 'scala',
  html: 'html',
  css: 'css',
  scss: 'scss',
  sass: 'sass',
  less: 'less',
  xml: 'xml',
  json: 'json',
  yaml: 'yml',
  yml: 'yml',
  markdown: 'md',
  md: 'md',
  sql: 'sql',
  shell: 'sh',
  bash: 'sh',
  zsh: 'zsh',
  powershell: 'ps1',
  dockerfile: 'Dockerfile',
  docker: 'Dockerfile',
  env: 'env',
  gitignore: 'gitignore',
  ini: 'ini',
  toml: 'toml',
  lua: 'lua',
  perl: 'pl',
  r: 'r',
  dart: 'dart',
  vue: 'vue',
  svelte: 'svelte',
  graphql: 'graphql',
  gql: 'graphql',
  terraform: 'tf',
  tf: 'tf',
  hcl: 'hcl',
  puppet: 'pp',
  handlebars: 'hbs',
  hbs: 'hbs',
  maxscript: 'ms',
  arduino: 'ino',
  cairo: 'cairo',
  apl: 'apl',
  malbolge: 'mal',
  brainfuck: 'bf',
  lolcode: 'lol',
  intercal: 'i',
  spl: 'spl',
  chef: 'chef',
  unlambda: 'unl',
  varfuck: 'vf',
  whitespace: 'ws',
  prolog: 'pl',
  forth: 'fth',
  ceylon: 'ceylon',
  clarity: 'clar',
  crystal: 'cr',
  gherkin: 'feature',
  cucumber: 'feature',
  nginx: 'nginx.conf',
  apache: 'htaccess',
  properties: 'properties',
  config: 'config',
  conf: 'conf',
  rc: 'rc',
  editorconfig: 'editorconfig',
  npmrc: 'npmrc',
  yarnrc: 'yarnrc',
  log: 'log',
};

const SPECIAL_FILENAMES: Record<string, string> = {
  dockerfile: 'Dockerfile',
  env: '.env',
  gitignore: '.gitignore',
  editorconfig: '.editorconfig',
  npmrc: '.npmrc',
  yarnrc: '.yarnrc',
  nginx: 'nginx.conf',
  apache: '.htaccess',
};

const ACTION_CLASS =
  'flex h-7 w-7 shrink-0 cursor-pointer select-none items-center justify-center rounded-md text-zinc-500 transition-colors duration-[var(--motion-duration-fast)] ease-[var(--motion-ease-out)] hover:bg-black/[0.055] hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/15 dark:text-zinc-400 dark:hover:bg-white/[0.07] dark:hover:text-zinc-100';

function getCodeFilename(language: string) {
  const normalizedLanguage = language.toLowerCase() || 'text';
  if (SPECIAL_FILENAMES[normalizedLanguage]) {
    return SPECIAL_FILENAMES[normalizedLanguage];
  }

  const extension = LANGUAGE_EXTENSIONS[normalizedLanguage] || normalizedLanguage;
  return `code.${extension}`;
}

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

const CodeBlockComponent = ({ language, codeString, isStreaming = false }: CodeBlockProps) => {
  const [copied, setCopied] = useState(false);
  const [wrapLines, setWrapLines] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { resolvedTheme } = useTheme();
  const { showToast } = useCustomToast();
  const isDark = resolvedTheme === 'dark';
  const codeTheme = isDark ? themes.vsDark : deepseekLightTheme;
  const languageLabel = language || 'text';
  const codeLayoutClass = wrapLines
    ? 'overflow-x-hidden whitespace-pre-wrap break-words [overflow-wrap:anywhere]'
    : 'overflow-x-auto whitespace-pre';

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const handleCopyClick = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(codeString);
      setCopied(true);
      showToast({
        message: 'Code copied to clipboard',
        type: 'success',
        mode: 'capsule',
      });

      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      console.error('Failed to copy code:', error);
    }
  }, [codeString, showToast]);

  const handleDownloadClick = useCallback(() => {
    const blob = new Blob([codeString], { type: 'text/plain;charset=utf-8' });
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = getCodeFilename(languageLabel);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.URL.revokeObjectURL(url);
  }, [codeString, languageLabel]);

  return (
      <div data-not-typeset className="code-block my-6 font-mono text-[13px]">
        <div className="overflow-hidden rounded-[10px] border border-transparent bg-[#f0f1f3] dark:border-transparent dark:bg-[hsl(var(--surface-panel))]">
          <div className="flex h-11 items-center justify-between border-b border-transparent bg-black/[0.045] px-3.5 dark:border-transparent dark:bg-white/[0.06]">
            <div className="flex min-w-0 select-none items-center gap-2">
              <Code2 className="h-3.5 w-3.5 shrink-0 text-zinc-500 dark:text-zinc-500" strokeWidth={1.8} />
              <span className="truncate text-[12px] font-medium text-zinc-600 dark:text-zinc-300">
                {languageLabel}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setWrapLines(!wrapLines)}
                className={cn(
                  'flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 transition-colors',
                  'hover:bg-black/[0.05] hover:text-zinc-800 dark:hover:bg-white/[0.06] dark:hover:text-zinc-100',
                  wrapLines && 'bg-black/[0.07] text-zinc-900 dark:bg-white/[0.08] dark:text-zinc-100',
                )}
                title={wrapLines ? 'Unwrap lines' : 'Wrap lines'}
                aria-label={wrapLines ? 'Unwrap lines' : 'Wrap lines'}
              >
                <WrapText className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleDownloadClick}
                className={cn(
                  'flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 transition-colors',
                  'hover:bg-black/[0.05] hover:text-zinc-800 dark:hover:bg-white/[0.06] dark:hover:text-zinc-100',
                )}
                title={`Download as ${getCodeFilename(languageLabel)}`}
                aria-label={`Download as ${getCodeFilename(languageLabel)}`}
              >
                <Download className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleCopyClick}
                className={cn(
                  'flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 transition-colors',
                  'hover:bg-black/[0.05] hover:text-zinc-800 dark:hover:bg-white/[0.06] dark:hover:text-zinc-100',
                  copied && 'text-emerald-600 hover:text-emerald-600 dark:text-emerald-400 dark:hover:text-emerald-300',
                )}
                title={copied ? 'Copied' : 'Copy code'}
                aria-label={copied ? 'Copied' : 'Copy code'}
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
          {isStreaming ? (
            <pre
              className={cn(
                codeLayoutClass,
                'm-0 bg-transparent p-4 font-mono text-[13px] leading-[1.65] text-zinc-800 custom-scrollbar dark:text-zinc-100',
              )}
            style={{
              tabSize: 2,
              fontFamily: 'var(--font-jetbrains-mono), monospace',
            }}
            tabIndex={0}
            aria-label={`${languageLabel} code`}
          >
            <code>{codeString}</code>
          </pre>
        ) : (
          <Highlight
            theme={codeTheme}
            code={codeString}
            language={languageLabel}
          >
            {({ className, style, tokens, getLineProps, getTokenProps }) => (
              <pre
                className={cn(
                  className,
                  codeLayoutClass,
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
        )}
      </div>
    </div>
  );
};

export const CodeBlock = memo(CodeBlockComponent, (prev, next) => (
  prev.language === next.language &&
  prev.codeString === next.codeString &&
  prev.isStreaming === next.isStreaming
));
