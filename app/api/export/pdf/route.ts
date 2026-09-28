import { NextRequest, NextResponse } from 'next/server';
import { generateArtifactPdfBuffer } from '@/lib/export/pdf-generator.server';
import { getExportFilename } from '@/lib/export/utils';
import type { ExportDocumentData } from '@/lib/export/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (!body || (!body.markdown && !body.content)) {
      return NextResponse.json({ error: 'Missing document content to export' }, { status: 400 });
    }

    const docData: ExportDocumentData = {
      title: body.title || 'Paradox Document',
      markdown: body.markdown || body.content || '',
      sources: Array.isArray(body.sources) ? body.sources : [],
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
