import assert from 'node:assert/strict';
import test from 'node:test';
import { renderPrintableMarkdown } from './markdown.ts';

test('drops raw html blocks instead of passing them through', () => {
  const html = renderPrintableMarkdown('# Report\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(2)>');
  assert.match(html, /<h1>Report<\/h1>/);
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /onerror/i);
});

test('keeps the text of inline html but not the tags', () => {
  const html = renderPrintableMarkdown('Inline <b onclick="steal()">bold</b> here.');
  assert.match(html, /Inline bold here\./);
  assert.doesNotMatch(html, /<b /);
  assert.doesNotMatch(html, /onclick/i);
});

test('still renders the markdown constructs a report relies on', () => {
  const html = renderPrintableMarkdown(
    '## Heading\n\n- one\n- two\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```js\nconst x = 1;\n```\n',
  );
  assert.match(html, /<h2>Heading<\/h2>/);
  assert.match(html, /<ul>/);
  assert.match(html, /<table>/);
  assert.match(html, /<pre><code class="language-js">/);
});

test('escapes markup that appears inside code instead of executing it', () => {
  const html = renderPrintableMarkdown('text with `<div>` code');
  assert.match(html, /<code>&lt;div&gt;<\/code>/);
  assert.doesNotMatch(html, /<div>/);
});

test('neutralises dangerous link schemes that markdown emits', () => {
  const html = renderPrintableMarkdown('[bad](javascript:alert(1)) [ok](https://example.com)');
  assert.doesNotMatch(html, /javascript:/i);
  assert.match(html, /href="https:\/\/example\.com"/);
});

test('empty and missing input produce no output', () => {
  assert.equal(renderPrintableMarkdown(''), '');
  assert.equal(renderPrintableMarkdown(null), '');
  assert.equal(renderPrintableMarkdown(undefined), '');
});
