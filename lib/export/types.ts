export interface ExportSource {
  title?: string;
  url: string;
  domain?: string;
  snippet?: string;
}

export interface ExportDocumentData {
  title: string;
  markdown: string;
  sources?: ExportSource[];
  kind?: string;
  date?: string | number | Date;
  meta?: {
    modelLabel?: string;
    createdAt?: string | number | Date;
  };
}

export type ExportFormat = 'markdown' | 'docx' | 'pdf' | 'print';
