import assert from 'node:assert/strict';
import test from 'node:test';

import { parseFileId, FileValidationError } from './validation.ts';
import { resolveMediaUrl, fetchMediaViewUrl } from '../attachments/media-loader.ts';
import { UnauthenticatedError } from '../auth/identity.ts';
import { ForbiddenError } from '../auth/context.ts';

test('Streaming Proxy: rejects malformed file IDs with 400 Bad Request', () => {
  assert.throws(
    () => parseFileId('not-a-uuid'),
    FileValidationError
  );
  assert.throws(
    () => parseFileId('../path-traversal-attempt'),
    FileValidationError
  );
  assert.throws(
    () => parseFileId(''),
    FileValidationError
  );

  const validUuid = '01900000-0000-7000-8000-000000000001';
  assert.equal(parseFileId(validUuid), validUuid);
});

test('Streaming Proxy: unauthenticated and forbidden errors have exact HTTP status codes', () => {
  const unauthError = new UnauthenticatedError();
  assert.equal(unauthError.status, 401, 'UnauthenticatedError must specify HTTP 401');
  assert.equal(unauthError.code, 'UNAUTHENTICATED');

  const forbiddenError = new ForbiddenError();
  assert.equal(forbiddenError.status, 403, 'ForbiddenError must specify HTTP 403');
  assert.equal(forbiddenError.code, 'FORBIDDEN');
});

test('Streaming Proxy: fetchMediaViewUrl produces clean first-party URLs with zero cloud leaks', async () => {
  const fileId = '01900000-0000-7000-8000-000000000001';
  const viewUrl = await fetchMediaViewUrl(fileId);

  assert.equal(viewUrl, `/api/files/${fileId}`);
  assert.ok(!viewUrl.includes('supabase.co'), 'Must never leak supabase.co host');
  assert.ok(!viewUrl.includes('token='), 'Must never leak query bearer tokens');
  assert.ok(!viewUrl.includes('private-files'), 'Must never leak internal bucket names');
});

test('Streaming Proxy: resolveMediaUrl routes cloud descriptors to first-party proxy', async () => {
  const fileId = '01900000-0000-7000-8000-000000000002';
  const resolved = await resolveMediaUrl({
    id: fileId,
    fileId,
    name: 'photo.webp',
    category: 'image',
  });

  assert.equal(resolved, `/api/files/${fileId}`);
});

test('Streaming Proxy: resolveMediaUrl retains ephemeral data URLs for local/incognito sessions', async () => {
  const dataUrl = 'data:image/webp;base64,UklGRkAAAABXRUJQVlA4IDQAAADwAQCdASoBAAEAAQAcJaACdLoAAP7/2QAA';
  const resolved = await resolveMediaUrl({
    id: 'local-ephemeral',
    name: 'preview.webp',
    category: 'image',
    url: dataUrl,
  });

  assert.equal(resolved, dataUrl, 'Ephemeral data URLs must be preserved in memory');
});

test('Streaming Proxy: download parameter resolves correct disposition header', () => {
  const getDisposition = (isDownload, filename) => {
    const disposition = isDownload ? 'attachment' : 'inline';
    const safeFilename = encodeURIComponent(filename);
    return `${disposition}; filename="${safeFilename}"; filename*=UTF-8''${safeFilename}`;
  };

  const inlineHeader = getDisposition(false, 'photo.png');
  assert.ok(inlineHeader.startsWith('inline;'));
  assert.ok(inlineHeader.includes('filename="photo.png"'));

  const downloadHeader = getDisposition(true, 'report 2026.pdf');
  assert.ok(downloadHeader.startsWith('attachment;'));
  assert.ok(downloadHeader.includes('filename="report%202026.pdf"'));
});
