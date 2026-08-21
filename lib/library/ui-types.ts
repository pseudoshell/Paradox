export interface LibraryFile {
  chatId: string;
  createdAt: number;
  data?: string;
  id?: number | string;
  messageId?: number | string;
  mimeType?: string;
  name: string;
  type: 'image' | 'other' | 'pdf';
}
