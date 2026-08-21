import { NextResponse } from 'next/server';
import {
  mapRunErrorToErrorCode,
  mapRunErrorToStatusCode,
  requireSameOriginHeaders,
} from './http-protocol';
import type { GenerationRunRecord, RunTransitionReceipt } from './types';

export function runResponse(run: GenerationRunRecord, status: number = 200) {
  return NextResponse.json({ data: run }, { status });
}

export function runTransitionReceiptResponse(
  receipt: RunTransitionReceipt,
  status: number = 200,
) {
  return NextResponse.json({ data: receipt }, { status });
}

export function runApiErrorResponse(error: unknown) {
  const status = mapRunErrorToStatusCode(error);
  const code = mapRunErrorToErrorCode(error);
  const message =
    error instanceof Error ? error.message : 'An unexpected run error occurred.';

  return NextResponse.json(
    { error: { code, message } },
    { status },
  );
}

export function requireRunSameOrigin(request: Request): void {
  requireSameOriginHeaders(
    request.url,
    request.headers.get('host'),
    request.headers.get('origin'),
  );
}
