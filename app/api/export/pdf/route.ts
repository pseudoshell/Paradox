import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { generateArtifactPdfBuffer } from '@/lib/export/pdf-generator.server';
import { getExportFilename, isSafeHttpUrl } from '@/lib/export/utils';
import type { ExportDocumentData } from '@/lib/export/types';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import { readBoundedJson } from '@/lib/chats/bounded-json';
import { ChatApiRequestError } from '@/lib/chats/pagination';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 45;

const MAX_EXPORT_JSON_BYTES = 3 * 1024 * 1024; // 3MB

const exportSourceSchema = z.object({
  title: z.string().max(500).optional(),
  url: z.string().max(2048),
  domain: z.string().max(255).optional(),
  snippet: z.string().max(2000).optional(),
});

const exportPdfSchema = z.object({
  title: z.string().max(500).optional().default('Paradox Document'),
  markdown: z.string().max(2 * 1024 * 1024).optional().default(''),
  content: z.string().max(2 * 1024 * 1024).optional(),
  sources: z.array(exportSourceSchema).max(100).optional().default([]),
  date: z.union([z.string().max(100), z.number(), z.date()]).optional(),
  kind: z.string().max(100).optional().default('deep-research-report'),
  meta: z.object({
    modelLabel: z.string().max(200).optional(),
    createdAt: z.union([z.string().max(100), z.number(), z.date()]).optional(),
  }).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const security = await enforceRequestSecurity(req, {
      bucketPrefix: 'api.export.pdf',
      maxHits: 20,
      windowType: '1m',
      requireSameOrigin: true,
    });
    if (security instanceof Response) {
      return security;
    }

    let rawBody: unknown;
    try {
      rawBody = await readBoundedJson(req, MAX_EXPORT_JSON_BYTES);
    } catch (err) {
      if (err instanceof ChatApiRequestError) {
        return NextResponse.json(
          { error: 'Payload exceeds maximum allowed size (3MB) or is invalid JSON' },
          { status: 400 },
        );
      }
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }

    const parseResult = exportPdfSchema.safeParse(rawBody);
    if (!parseResult.success) {
      return NextResponse.json(
        { error: 'Invalid export request payload', details: parseResult.error.format() },
        { status: 400 },
      );
    }

    const body = parseResult.data;
    const markdownContent = body.markdown || body.content || '';
    if (!markdownContent.trim()) {
      return NextResponse.json({ error: 'Missing document content to export' }, { status: 400 });
    }

    // Filter and sanitize sources
    const validSources = body.sources
      .filter((s) => s && isSafeHttpUrl(s.url))
      .map((s) => ({
        ...s,
        title: s.title?.trim() || undefined,
        domain: s.domain?.trim() || undefined,
      }));

    const docData: ExportDocumentData = {
      title: body.title || 'Paradox Document',
      markdown: markdownContent,
      sources: validSources,
      date: body.date || new Date().toISOString(),
      kind: body.kind || 'deep-research-report',
      meta: body.meta,
    };

    const pdfBytes = await generateArtifactPdfBuffer(docData);
    const filename = getExportFilename(docData.title, 'pdf', docData.date);

    // Create an ArrayBuffer to satisfy standard BodyInit typing
    const ab = new ArrayBuffer(pdfBytes.byteLength);
    const view = new Uint8Array(ab);
    view.set(pdfBytes);

    return new Response(ab, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        Pragma: 'no-cache',
      },
    });
  } catch (error: any) {
    console.error('[Export PDF Route] Generation error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to generate PDF' }, { status: 500 });
  }
}
