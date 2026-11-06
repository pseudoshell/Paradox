import assert from 'node:assert/strict';
import byteTest from 'node:test';

import {
  DEFAULT_SHARE_MIME_TYPE,
  MAX_SHARE_BYTES,
  attachmentCategory,
  describeSharedFile,
  extensionOf,
  fileNameFromPath,
  formatByteSize,
  inferMimeType,
  isCapturableUrl,
} from './attachments.ts';

const test = byteTest;

test('Shared files: a filename is taken from the end of the path', () => {
  assert.equal(fileNameFromPath('/data/home/report.csv'), 'report.csv');
  assert.equal(fileNameFromPath('notes.md'), 'notes.md');
  assert.equal(fileNameFromPath('/data/home/'), 'home');
  assert.equal(fileNameFromPath('/'), 'file');
  assert.equal(fileNameFromPath('/data/home/a\u0000b.png'), 'ab.png');
  assert.equal(fileNameFromPath(`/data/home/${'x'.repeat(400)}.txt`).length, 255);
});

test('Shared files: the extension picks the MIME type', () => {
  assert.equal(extensionOf('chart.PNG'), 'png');
  assert.equal(extensionOf('no-extension'), '');
  assert.equal(extensionOf('trailing.'), '');
  assert.equal(inferMimeType('chart.png'), 'image/png');
  assert.equal(inferMimeType('data.CSV'), 'text/csv');
  assert.equal(inferMimeType('report.pdf'), 'application/pdf');
  assert.equal(inferMimeType('archive.unknown'), DEFAULT_SHARE_MIME_TYPE);
});

test('Shared files: the category decides how the chat shows the file', () => {
  assert.equal(attachmentCategory('image/png'), 'image');
  assert.equal(attachmentCategory('image/PNG; charset=binary'), 'image');
  assert.equal(attachmentCategory('application/pdf'), 'pdf');
  assert.equal(attachmentCategory('video/mp4'), 'video');
  assert.equal(attachmentCategory('audio/mpeg'), 'audio');
  assert.equal(attachmentCategory('text/csv'), 'document');
  assert.equal(attachmentCategory('application/json'), 'code');
  assert.equal(attachmentCategory('application/vnd.ms-excel'), 'document');
});

test('Shared files: a descriptor keys the chat renderer and the stored file', () => {
  const descriptor = describeSharedFile({
    fileId: '11111111-1111-4111-8111-111111111111',
    mimeType: 'image/PNG',
    name: 'chart.png',
    size: 2048,
  });

  assert.equal(descriptor.id, descriptor.fileId);
  assert.equal(descriptor.fileId, '11111111-1111-4111-8111-111111111111');
  assert.equal(descriptor.category, 'image');
  assert.equal(descriptor.mimeType, 'image/png');
  assert.equal(descriptor.name, 'chart.png');
  assert.equal(descriptor.size, 2048);
  assert.equal(descriptor.source, 'computer');
});

test('Shared files: sizes read the way a person would say them', () => {
  assert.equal(formatByteSize(0), '0 B');
  assert.equal(formatByteSize(999), '999 B');
  assert.equal(formatByteSize(1536), '1.5 KB');
  assert.equal(formatByteSize(5 * 1024 * 1024), '5 MB');
  assert.equal(formatByteSize(Number.NaN), '0 B');
});

test('Shared files: only http pages are offered to the browser', () => {
  assert.equal(isCapturableUrl('https://example.com/page'), true);
  assert.equal(isCapturableUrl('http://localhost:3000'), true);
  assert.equal(isCapturableUrl('file:///etc/passwd'), false);
  assert.equal(isCapturableUrl('javascript:alert(1)'), false);
  assert.equal(isCapturableUrl('data:text/html,<h1>x</h1>'), false);
  assert.equal(isCapturableUrl('not a url'), false);
});

test('Shared files: the cap matches what one provider read can carry', () => {
  assert.equal(MAX_SHARE_BYTES, 10 * 1024 * 1024);
});
