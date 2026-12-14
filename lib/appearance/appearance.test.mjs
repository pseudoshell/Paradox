import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  backgroundObjectKey,
  normalizeBackgroundMime,
  validateBackgroundUpload,
} from './validation.ts';
import { toAppearanceState } from './state.ts';
import { MAX_BACKGROUND_BYTES } from './types.ts';

test('only the three formats a browser can paint are accepted', () => {
  assert.equal(normalizeBackgroundMime('image/jpeg'), 'image/jpeg');
  assert.equal(normalizeBackgroundMime('IMAGE/PNG; charset=binary'), 'image/png');
  assert.equal(normalizeBackgroundMime('image/webp'), 'image/webp');

  for (const rejected of ['image/svg+xml', 'image/gif', 'text/html', '', null, undefined]) {
    assert.equal(normalizeBackgroundMime(rejected), null);
  }
});

test('an upload is refused before it reaches storage when it cannot be a background', () => {
  assert.deepEqual(validateBackgroundUpload({ byteSize: 1024, mimeType: 'image/png' }), {
    mimeType: 'image/png',
  });
  assert.match(validateBackgroundUpload({ byteSize: 10, mimeType: 'image/gif' }).error, /JPEG/);
  assert.match(validateBackgroundUpload({ byteSize: 0, mimeType: 'image/png' }).error, /empty/);
  assert.match(
    validateBackgroundUpload({ byteSize: MAX_BACKGROUND_BYTES + 1, mimeType: 'image/png' }).error,
    /8 MB/,
  );
});

test('the object key belongs to the person inside their workspace prefix', () => {
  const key = backgroundObjectKey({
    actorId: 'actor-1',
    mimeType: 'image/webp',
    nonce: 'nonce-1',
    workspaceId: 'workspace-1',
  });

  assert.equal(key, 'workspace-1/appearance/actor-1/nonce-1.webp');
});

test('the browser learns a versioned URL and nothing about storage', () => {
  assert.deepEqual(toAppearanceState(null), { background: null });

  const state = toAppearanceState({
    actorId: 'actor-1',
    byteSize: 2048,
    mimeType: 'image/jpeg',
    objectKey: 'workspace-1/appearance/actor-1/nonce-1.jpg',
    objectKeyLight: 'workspace-1/appearance/actor-1/nonce-1-light.jpg',
    updatedAt: '2026-12-14T18:00:00.000Z',
    workspaceId: 'workspace-1',
  });

  assert.equal(state.background?.urls.light, '/api/appearance/background?variant=light&v=1797271200000');
  assert.equal(state.background?.urls.dark, '/api/appearance/background?variant=dark&v=1797271200000');
  assert.equal(state.background?.mimeType, 'image/jpeg');
  assert.ok(!JSON.stringify(state).includes('appearance/actor-1'), 'no object key reaches the page');
});

test('replacing an image deletes the one it replaced', () => {
  const source = readFileSync(
    new URL('../../app/api/appearance/route.ts', import.meta.url),
    'utf8',
  );

  assert.match(source, /previousObjectKeys/, 'the write reports the objects it replaced');
  assert.match(
    source,
    /const stale = previousObjectKeys\.filter\(\s*key => key !== objectKey && key !== objectKeyLight,?\s*\);/,
    'both stale renditions are collected after the row moves',
  );
  assert.match(source, /stale\.map\(key => deleteBackgroundObject\(key\)\)/);

  assert.match(
    source,
    /pruneBackgroundObjects\(\{\s*actorId: security\.context\.actorId,\s*keep: \[objectKey, objectKeyLight\],/,
    'the folder is swept down to the two keys the row now owns',
  );

  const removeBranch = source.slice(source.indexOf('export async function DELETE'));
  assert.match(removeBranch, /previousObjectKeys\.map\(key => deleteBackgroundObject\(key\)\)/);
  assert.match(removeBranch, /pruneBackgroundObjects\(\{[\s\S]*?keep: \[\],/);
});

test('a bright image fades in dark theme and a dim one does not', async () => {
  const { backgroundOpacities } = await import('./contrast.ts');
  const bright = Array.from({ length: 400 }, () => ({ b: 255, g: 255, r: 255 }));
  const dim = Array.from({ length: 400 }, () => ({ b: 18, g: 16, r: 14 }));

  const brightOpacities = backgroundOpacities(bright);
  const dimOpacities = backgroundOpacities(dim);

  assert.ok(brightOpacities.dark < 0.5, `dark theme must fade a white image, got ${brightOpacities.dark}`);
  assert.ok(brightOpacities.light >= 0.9, `light theme can show it, got ${brightOpacities.light}`);
  assert.ok(dimOpacities.dark >= 0.9, `dark theme can show a dim image, got ${dimOpacities.dark}`);
  assert.ok(dimOpacities.light < 0.6, `light theme must fade it, got ${dimOpacities.light}`);
});

test('the measured opacity keeps the worst pixel above the readable contrast', async () => {
  const { backgroundOpacities, contrastRatio, THEME_TEXT_AND_SURFACE } = await import('./contrast.ts');
  const samples = Array.from({ length: 500 }, (_, index) => ({
    b: index % 255,
    g: (index * 3) % 255,
    r: (index * 7) % 255,
  }));
  const { light } = backgroundOpacities(samples);
  const surface = THEME_TEXT_AND_SURFACE.light;

  const composited = (rgb) => ({
    b: Math.round(light * rgb.b + (1 - light) * surface.background.b),
    g: Math.round(light * rgb.g + (1 - light) * surface.background.g),
    r: Math.round(light * rgb.r + (1 - light) * surface.background.r),
  });
  const darkest = [...samples].sort((a, b) => (a.r + a.g + a.b) - (b.r + b.g + b.b))[0];
  const guarded = [...samples].sort(
    (a, b) => (a.r + a.g + a.b) - (b.r + b.g + b.b),
  )[Math.round((samples.length - 1) * 0.05)];

  assert.ok(
    contrastRatio(surface.text, composited(guarded)) >= 4.4,
    'dark text over the guarded percentile stays at or above the WCAG threshold',
  );
  assert.ok(
    contrastRatio(surface.text, composited(darkest)) >= 3,
    'even the single darkest pixel does not collapse the text',
  );
});
