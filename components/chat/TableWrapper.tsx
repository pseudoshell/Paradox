"use client";

import { memo, useRef, type ReactNode } from 'react';
import { TableActions } from './table/TableActions';
import { TableScrollArea } from './table/TableScrollArea';
import { useTableActions } from './table/use-table-actions';

interface TableWrapperProps {
  children: ReactNode;
  isStreaming: boolean;
}

export const TableWrapper = memo(function TableWrapper({
  children,
  isStreaming,
}: TableWrapperProps) {
  const tableRef = useRef<HTMLTableElement>(null);
  const { copied, copy, download } = useTableActions(tableRef);

  return (
    <div data-not-typeset className="table-container my-3 max-w-full sm:my-4">
      {!isStreaming && (
        <TableActions copied={copied} onCopy={copy} onDownload={download} />
      )}
      <TableScrollArea>
        <table
          ref={tableRef}
          className="answer-table-content border-collapse text-sm"
        >
          {children}
        </table>
      </TableScrollArea>
    </div>
  );
});
