import type { ChatRequestMessage } from './types.ts';
import { modelSupportsModality } from '../../../../lib/models.ts';
import { formatInlinedTextAttachment } from '../../../../lib/attachments/text-file-reader.ts';

export function normalizeMessages(messages: ChatRequestMessage[]): ChatRequestMessage[] {
  if (!messages || messages.length === 0) return [];

  const normalized: ChatRequestMessage[] = [];
  for (const message of messages) {
    if (normalized.length === 0) {
      if (message.role !== 'user') {
        continue;
      }
      normalized.push({ ...message });
      continue;
    }

    const last = normalized[normalized.length - 1];
    if (last.role === message.role) {
      if (typeof last.content === 'string' && typeof message.content === 'string') {
        last.content = `${last.content}\n\n${message.content}`.trim();
      } else {
        const lastParts = Array.isArray(last.content)
          ? last.content
          : [{ type: 'text', text: last.content || '' }];
        const newParts = Array.isArray(message.content)
          ? message.content
          : [{ type: 'text', text: message.content || '' }];
        last.content = [...lastParts, ...newParts];
      }
      if (message.images?.length) {
        last.images = [...(last.images || []), ...message.images];
      }
      if (message.pdfs?.length) {
        last.pdfs = [...(last.pdfs || []), ...message.pdfs];
      }
      if (message.attachments?.length) {
        last.attachments = [...(last.attachments || []), ...message.attachments];
      }
    } else {
      normalized.push({ ...message });
    }
  }

  return normalized;
}

export function formatMessagesForModel(messages: ChatRequestMessage[], modelId?: string): any[] {
  const supportsImage = !modelId || modelSupportsModality(modelId, 'image');
  const supportsPdf = !modelId || modelSupportsModality(modelId, 'pdf');
  const supportsVideo = Boolean(modelId && modelSupportsModality(modelId, 'video'));
  const supportsAudio = Boolean(modelId && modelSupportsModality(modelId, 'audio'));

  return normalizeMessages(messages).map((message) => {
    if (message.role === 'tool') {
      return {
        role: 'tool' as const,
        content: message.content,
      } as any;
    }

    let content = message.content || '';

    // If attachments contain inlined text/code, format into text
    if (message.attachments && Array.isArray(message.attachments)) {
      for (const att of message.attachments) {
        if (att.inlinedText && typeof content === 'string' && !content.includes(att.inlinedText)) {
          content = formatInlinedTextAttachment(content, att.name, att.inlinedText);
        }
      }
    }

    if (message.role === 'assistant' && !content.trim()) {
      content = '...';
    }

    const isSafeUrl = (url?: string): boolean =>
      typeof url === 'string' &&
      (url.startsWith('data:') || url.startsWith('http://') || url.startsWith('https://'));

    const rawImages = message.images ? [...message.images] : [];
    const images = rawImages.filter(isSafeUrl);
    const rawPdfs = message.pdfs ? [...message.pdfs] : [];
    const pdfs = rawPdfs.filter((p) => p && isSafeUrl(p.data));
    const videoParts: Array<{ data: string; mediaType: string; filename: string }> = [];
    const audioParts: Array<{ data: string; mediaType: string; filename: string }> = [];

    // Extract media attachments
    if (message.attachments && Array.isArray(message.attachments)) {
      for (const att of message.attachments) {
        if (!isSafeUrl(att.url)) {
          continue;
        }
        if (att.category === 'image' && !images.includes(att.url!)) {
          images.push(att.url!);
        } else if (att.category === 'pdf' && !pdfs.some((p) => p.name === att.name)) {
          pdfs.push({ name: att.name, data: att.url! });
        } else if (att.category === 'video') {
          if (supportsVideo) {
            videoParts.push({
              data: att.url!,
              mediaType: att.mimeType || 'video/mp4',
              filename: att.name,
            });
          } else if (typeof content === 'string' && !content.includes(att.name)) {
            content = `${content}\n[Attached Video: ${att.name} (${att.mimeType || 'video/mp4'}) - note: active model does not support video tokens]`.trim();
          }
        } else if (att.category === 'audio') {
          if (supportsAudio) {
            audioParts.push({
              data: att.url!,
              mediaType: att.mimeType || 'audio/mp3',
              filename: att.name,
            });
          } else if (typeof content === 'string' && !content.includes(att.name)) {
            content = `${content}\n[Attached Audio: ${att.name} (${att.mimeType || 'audio/mp3'}) - note: active model does not support audio tokens]`.trim();
          }
        }
      }
    }

    // Capability check: if model does not support images or pdfs, inline textual notes instead of crashing
    let effectiveImages = images;
    if (!supportsImage && images.length > 0) {
      if (typeof content === 'string') {
        content = `${content}\n[Attached ${images.length} image(s) - note: active model does not support visual input]`.trim();
      }
      effectiveImages = [];
    }

    let effectivePdfs = pdfs;
    if (!supportsPdf && pdfs.length > 0) {
      if (typeof content === 'string') {
        const pdfNames = pdfs.map((p) => p.name).join(', ');
        content = `${content}\n[Attached PDF(s): ${pdfNames} - note: active model does not support PDF input]`.trim();
      }
      effectivePdfs = [];
    }

    const hasMultiParts = Boolean(
      effectiveImages.length || effectivePdfs.length || videoParts.length || audioParts.length
    );

    if (hasMultiParts) {
      const parts: any[] = [{ type: 'text', text: content }];

      effectiveImages.forEach((image) => {
        parts.push({ type: 'image', image });
      });

      effectivePdfs.forEach((pdf) => {
        parts.push({
          type: 'file',
          data: pdf.data,
          mediaType: 'application/pdf',
          filename: pdf.name,
        });
      });

      videoParts.forEach((video) => {
        parts.push({
          type: 'file',
          data: video.data,
          mediaType: video.mediaType,
          filename: video.filename,
        });
      });

      audioParts.forEach((audio) => {
        parts.push({
          type: 'file',
          data: audio.data,
          mediaType: audio.mediaType,
          filename: audio.filename,
        });
      });

      return {
        role: message.role === 'user' ? 'user' : message.role === 'assistant' ? 'assistant' : message.role,
        content: parts,
        toolCalls: message.toolCalls,
      } as any;
    }

    return {
      role: message.role === 'user' ? 'user' : message.role === 'assistant' ? 'assistant' : message.role,
      content,
      toolCalls: message.toolCalls,
    } as any;
  });
}
