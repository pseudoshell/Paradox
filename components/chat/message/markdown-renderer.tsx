"use client";

import { memo, useMemo, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { TableWrapper } from '../TableWrapper';
import { CodeBlock } from '../CodeBlock';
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
    <CodeBlock
      language={match[1]}
      codeString={String(children).replace(/\n$/, '')}
      index={context?.messageIndex ?? 0}
      isStreaming={context?.isStreaming ?? false}
    />
  );
});
MarkdownCode.displayName = 'MarkdownCode';

const MarkdownPre = memo(({ children }: { children?: ReactNode }) => <>{children}</>);
MarkdownPre.displayName = 'MarkdownPre';

const MarkdownTableHead = memo(({ children }: { children?: ReactNode }) => (
  <thead className="bg-zinc-50/90 dark:bg-white/[0.045]">
    {children}
  </thead>
));
MarkdownTableHead.displayName = 'MarkdownTableHead';

const MarkdownTableBody = memo(({ children }: { children?: ReactNode }) => (
  <tbody className="divide-y divide-zinc-200/50 bg-white dark:divide-white/[0.055] dark:bg-transparent">
    {children}
  </tbody>
));
MarkdownTableBody.displayName = 'MarkdownTableBody';

const MarkdownTableRow = memo(({ children }: { children?: ReactNode }) => (
  <tr className="transition-colors hover:bg-zinc-500/[0.045] dark:hover:bg-white/[0.03]">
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
        'whitespace-nowrap border-b border-zinc-200/70 px-2.5 py-2 align-bottom text-left text-[11.5px] font-medium leading-[1.45] text-zinc-500 sm:px-3.5 sm:text-[12px] dark:border-white/[0.07] dark:text-zinc-400',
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
        'min-w-[6.5rem] break-words px-2.5 py-2 align-top text-[13px] leading-[1.55] text-zinc-700 sm:min-w-[7rem] sm:px-3.5 sm:text-[13.5px] dark:text-zinc-300',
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
  messageIndex: number;
}

const REMARK_PLUGINS_BASIC = [remarkGfm];
const REMARK_PLUGINS_MATH = [remarkGfm, remarkMath];
const REHYPE_PLUGINS_BASIC: any[] = [];
const REHYPE_PLUGINS_MATH = [rehypeKatex];

function hasMathContent(text: string): boolean {
  return text.includes('$') || text.includes('\\(') || text.includes('\\[');
}

export const MessageMarkdown = memo((props: MessageMarkdownProps) => {
  const context = useMemo(() => ({
    searchMap: props.searchMap,
    isStreaming: props.isStreaming,
    messageIndex: props.messageIndex,
  }), [props.isStreaming, props.messageIndex, props.searchMap]);
  const groups = useMemo(() => {
    const { blocks } = parseGenerativeUIContent(props.content);
    const output: Array<
      | { type: 'markdown'; content: string }
      | { type: 'components'; items: Array<{ componentName: string; props: any }> }
    > = [];
    blocks.forEach(block => {
      if (block.type === 'component' && block.componentName) {
        const last = output[output.length - 1];
        const item = { componentName: block.componentName, props: block.props };
        if (last?.type === 'components') last.items.push(item);
        else output.push({ type: 'components', items: [item] });
      } else if (!block.content || block.content.trim() !== '') {
        output.push({ type: 'markdown', content: block.content });
      }
    });
    return output;
  }, [props.content]);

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
        const hasMath = hasMathContent(group.content);
        return (
          <ReactMarkdown
            key={index}
            remarkPlugins={hasMath ? REMARK_PLUGINS_MATH : REMARK_PLUGINS_BASIC}
            rehypePlugins={hasMath ? REHYPE_PLUGINS_MATH : REHYPE_PLUGINS_BASIC}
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
