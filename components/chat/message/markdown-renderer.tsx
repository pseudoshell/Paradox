"use client";

import { memo, useEffect, useMemo, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { TableWrapper } from '../TableWrapper';
import { LazyCodeBlock, prefetchCodeBlock } from './code/lazy-code-block';
import { useKatexPlugins } from './math/use-katex-plugins';
import { normalizeMathDelimiters } from './math/math-detection';
import { GenerativeUIRegistry } from '../generative-ui/registry';
import { parseGenerativeUIContent } from '@/utils/generative-ui-parser';
import { groupCitationChildren, MarkdownLink } from './citation-pills';
import { MessageMarkdownContext, useMessageMarkdownContext } from './markdown-context';
import { cn } from '@/lib/utils';

const MarkdownParagraph = memo(({ children }: { children?: ReactNode }) => {
  const context = useMessageMarkdownContext();
  return <p>{groupCitationChildren(children, context?.searchMap ?? null)}</p>;
});
MarkdownParagraph.displayName = 'MarkdownParagraph';

const MarkdownListItem = memo(({ children }: { children?: ReactNode }) => {
  const context = useMessageMarkdownContext();
  return <li>{groupCitationChildren(children, context?.searchMap ?? null)}</li>;
});
MarkdownListItem.displayName = 'MarkdownListItem';

const MarkdownTable = memo(({ children }: { children?: ReactNode }) => {
  const context = useMessageMarkdownContext();
  return (
    <TableWrapper isStreaming={context?.isStreaming ?? false}>
      {children}
    </TableWrapper>
  );
});
MarkdownTable.displayName = 'MarkdownTable';

const MarkdownCode = memo(({ className, children, ...props }: any) => {
  const context = useMessageMarkdownContext();
  const match = /language-(\w+)/.exec(className || '');
  if (!match) {
    return <code {...props} className="rounded-md bg-zinc-500/[0.12] px-1.5 py-0.5 text-[0.9em] dark:bg-secondary/30">{children}</code>;
  }
  return (
    <LazyCodeBlock
      language={match[1]}
      codeString={String(children).replace(/\n$/, '')}
      isStreaming={context?.isStreaming ?? false}
    />
  );
});
MarkdownCode.displayName = 'MarkdownCode';

const MarkdownPre = memo(({ children }: { children?: ReactNode }) => <>{children}</>);
MarkdownPre.displayName = 'MarkdownPre';

const MarkdownTableHead = memo(({ children }: { children?: ReactNode }) => (
  <thead>{children}</thead>
));
MarkdownTableHead.displayName = 'MarkdownTableHead';

const MarkdownTableBody = memo(({ children }: { children?: ReactNode }) => (
  <tbody>{children}</tbody>
));
MarkdownTableBody.displayName = 'MarkdownTableBody';

const MarkdownTableRow = memo(({ children }: { children?: ReactNode }) => (
  <tr className="border-b border-zinc-200/60 transition-colors last:border-b-0 hover:bg-zinc-500/[0.03] dark:border-white/[0.07] dark:hover:bg-white/[0.02]">
    {children}
  </tr>
));
MarkdownTableRow.displayName = 'MarkdownTableRow';

const MarkdownTableHeaderCell = memo(({ children, style, align, node, ...props }: any) => {
  const textAlign = align || style?.textAlign || props.style?.textAlign || 'left';
  return (
    <th
      scope="col"
      className={cn(
        'whitespace-nowrap border-b border-zinc-300/70 pb-2.5 pt-1 pr-8 text-left align-bottom text-[14px] font-normal leading-[1.4] text-zinc-900 dark:border-white/[0.13] dark:text-zinc-100',
        textAlign === 'right' ? 'text-right tabular-nums' : textAlign === 'center' ? 'text-center' : 'text-left'
      )}
      style={{ ...style, ...props.style, textAlign }}
      {...props}
    >
      {children}
    </th>
  );
});
MarkdownTableHeaderCell.displayName = 'MarkdownTableHeaderCell';

const MarkdownTableCell = memo(({ children, style, align, node, ...props }: any) => {
  const textAlign = align || style?.textAlign || props.style?.textAlign || 'left';
  return (
    <td
      className={cn(
        'break-words py-3 pr-8 align-middle text-[14px] leading-[1.55] text-zinc-800 dark:text-zinc-100',
        textAlign === 'right' ? 'text-right tabular-nums' : textAlign === 'center' ? 'text-center' : 'text-left'
      )}
      style={{ ...style, ...props.style, textAlign }}
      {...props}
    >
      {children}
    </td>
  );
});
MarkdownTableCell.displayName = 'MarkdownTableCell';

const markdownComponents = {
  a: MarkdownLink,
  p: MarkdownParagraph,
  li: MarkdownListItem,
  pre: MarkdownPre,
  table: MarkdownTable,
  thead: MarkdownTableHead,
  tbody: MarkdownTableBody,
  tr: MarkdownTableRow,
  th: MarkdownTableHeaderCell,
  td: MarkdownTableCell,
  code: MarkdownCode,
};

interface MessageMarkdownProps {
  content: string;
  searchMap: Map<string, { title: string; content: string }> | null;
  isStreaming: boolean;
  messageContent?: string;
}

const REMARK_PLUGINS_BASIC = [remarkGfm];
const REHYPE_PLUGINS_BASIC: any[] = [];

function hasCodeFence(text: string): boolean {
  return text.includes('```') || text.includes('~~~');
}

export const MessageMarkdown = memo((props: MessageMarkdownProps) => {
  const context = useMemo(() => ({
    searchMap: props.searchMap,
    isStreaming: props.isStreaming,
  }), [props.isStreaming, props.searchMap]);
  const groups = useMemo(() => {
    const { blocks } = parseGenerativeUIContent(props.content);
    const output: Array<
      | { type: 'markdown'; content: string; hasMath: boolean }
      | { type: 'components'; items: Array<{ componentName: string; props: any }> }
    > = [];
    blocks.forEach(block => {
      if (block.type === 'component' && block.componentName) {
        const last = output[output.length - 1];
        const item = { componentName: block.componentName, props: block.props };
        if (last?.type === 'components') last.items.push(item);
        else output.push({ type: 'components', items: [item] });
      } else if (!block.content || block.content.trim() !== '') {
        // Dollar signs that mean money must not reach remark-math as delimiters.
        const prepared = normalizeMathDelimiters(block.content);
        output.push({ type: 'markdown', content: prepared.markdown, hasMath: prepared.hasMath });
      }
    });
    return output;
  }, [props.content]);

  const needsMath = useMemo(
    () => groups.some(group => group.type === 'markdown' && group.hasMath),
    [groups],
  );
  const needsHighlight = useMemo(
    () => groups.some(group => group.type === 'markdown' && hasCodeFence(group.content)),
    [groups],
  );
  const katex = useKatexPlugins(needsMath);

  useEffect(() => {
    if (needsHighlight) prefetchCodeBlock();
  }, [needsHighlight]);

  return (
    <MessageMarkdownContext.Provider value={context}>
      {groups.map((group, index) => {
        if (group.type === 'components') {
          return (
            <div key={index} className="flex flex-wrap gap-3.5 items-stretch my-4 animate-in fade-in-50 duration-200">
              {group.items.map((item, itemIndex) => {
                const Component = GenerativeUIRegistry[item.componentName as keyof typeof GenerativeUIRegistry] as React.ComponentType<any>;
                return Component ? <Component key={itemIndex} {...item.props} /> : null;
              })}
            </div>
          );
        }
        const math = group.hasMath ? katex : null;
        return (
          <ReactMarkdown
            key={index}
            remarkPlugins={math ? math.remarkPlugins : REMARK_PLUGINS_BASIC}
            rehypePlugins={math ? math.rehypePlugins : REHYPE_PLUGINS_BASIC}
            className="typeset typeset-chat max-w-none"
            components={markdownComponents}
          >
            {group.content}
          </ReactMarkdown>
        );
      })}
    </MessageMarkdownContext.Provider>
  );
});
MessageMarkdown.displayName = 'MessageMarkdown';
