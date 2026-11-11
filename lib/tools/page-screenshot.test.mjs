import assert from 'node:assert/strict';
import test from 'node:test';
import {
  readImageResponse,
  screenshotFailureReason,
  screenshotRequest,
  screenshotUrlFrom,
} from './page-screenshot.ts';

test('asks Firecrawl for a screenshot at the size it was told', () => {
  assert.deepEqual(screenshotRequest({ url: 'https://example.com', fullPage: true, width: 900, height: 600 }), {
    url: 'https://example.com',
    formats: [{
      type: 'screenshot',
      fullPage: true,
      quality: 75,
      viewport: { width: 900, height: 600 },
    }],
  });
});

test('falls back to a readable viewport and keeps extremes inside the range', () => {
  const defaults = screenshotRequest({ url: 'https://example.com', fullPage: false });
  assert.deepEqual(defaults.formats[0].viewport, { width: 1280, height: 800 });

  const tiny = screenshotRequest({ url: 'https://example.com', fullPage: false, width: 10, height: 10 });
  assert.deepEqual(tiny.formats[0].viewport, { width: 320, height: 240 });

  const huge = screenshotRequest({ url: 'https://example.com', fullPage: false, width: 5000, height: 5000 });
  assert.deepEqual(huge.formats[0].viewport, { width: 1920, height: 2160 });
});

test('reads the signed capture link out of a Firecrawl result', () => {
  assert.equal(
    screenshotUrlFrom({ data: { screenshot: 'https://storage.googleapis.com/firecrawl-scrape-media/a.png?sig=1' } }),
    'https://storage.googleapis.com/firecrawl-scrape-media/a.png?sig=1',
  );
  assert.equal(screenshotUrlFrom({ data: { screenshot: 'http://insecure.example/a.png' } }), null);
  assert.equal(screenshotUrlFrom({ data: {} }), null);
  assert.equal(screenshotUrlFrom(null), null);
});

test('surfaces what Firecrawl said went wrong', () => {
  assert.equal(screenshotFailureReason({ error: 'Page timed out.' }), 'Page timed out.');
  assert.equal(screenshotFailureReason({ data: { metadata: { error: 'Blocked by robots.' } } }), 'Blocked by robots.');
  assert.equal(screenshotFailureReason({ data: {} }), null);
  assert.equal(screenshotFailureReason('nope'), null);
});

test('refuses a download that is not an image we can share', async () => {
  const notAnImage = new Response('<html>blocked</html>', { headers: { 'content-type': 'text/html' } });
  assert.deepEqual(await readImageResponse(notAnImage), {
    error: 'The capture came back as something other than an image.',
    errorCode: 'capture_failed',
  });

  const empty = new Response(new Uint8Array(0), { headers: { 'content-type': 'image/png' } });
  assert.deepEqual(await readImageResponse(empty), {
    error: 'The capture came back empty.',
    errorCode: 'capture_failed',
  });

  const failed = new Response('gone', { status: 404, headers: { 'content-type': 'image/png' } });
  assert.deepEqual(await readImageResponse(failed), {
    error: 'The capture could not be downloaded (404).',
    errorCode: 'download_failed',
  });
});

test('returns the bytes of a real png', async () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const bytes = await readImageResponse(
    new Response(png, { headers: { 'content-type': 'image/png; charset=binary' } }),
  );

  assert.ok(bytes instanceof Uint8Array);
  assert.deepEqual([...bytes], [...png]);
});
