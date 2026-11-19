import test from 'node:test';
import assert from 'node:assert/strict';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import { visit } from 'unist-util-visit';
import { hasMathContent, normalizeMathDelimiters } from './math-detection.ts';
import { katexRemarkPlugins } from './katex-plugin-list.ts';

function render(markdown, remarkPlugins) {
  const processor = unified().use(remarkParse).use(remarkPlugins);
  const tree = processor.runSync(processor.parse(markdown));
  const names = new Set();
  visit(tree, (node) => names.add(node.type));
  return { names, tree };
}

function nodeTypes(tree) {
  const names = new Set();
  visit(tree, (node) => names.add(node.type));
  return names;
}

const moneyTable = [
  '| Rank | Building | Cost |',
  '| --- | --- | --- |',
  '| 1 | Burj Khalifa | $1.5 billion |',
  '| 2 | Merdeka 118 | $1.2 billion |',
  '---',
].join('\n');

// The reply that produced a long italic line outside the transcript: a list of
// IPO prices where every `$` was read as a math delimiter.
const ipoReply = [
  "**First, an important practical point: you're not actually buying at 83.**",
  'That price is what the institutional investor who got IPO allocation paid. ' +
    "If you're rebuying on the open market today, you're paying around 95-100 — already a big premium over $83.",
  '',
  '- **Meta (Facebook)** IPO’d at $38 in May 2012 and fell to roughly half that within a few months — it didn’t recover above $38 for over a year.',
  '- **Uber** IPO’d at $45 in 2019 and spent much of the following year below it.',
  '- **Rivian** IPO’d at $78 in Nov 2021, hit $179, then collapsed.',
  '',
].join('\n');

test('prices are not delimiters, so a reply about money stays prose', () => {
  const { markdown, hasMath } = normalizeMathDelimiters(ipoReply);
  assert.equal(hasMath, false, 'a list of prices must not route through the math renderer');
  assert.ok(!/(^|[^\\])\$/.test(markdown.replace(/\\\$/g, '')), 'every money dollar sign must be escaped');

  const types = nodeTypes(render(markdown, katexRemarkPlugins).tree);
  assert.ok(!types.has('inlineMath'), 'no money text may become an inline math node');
  assert.ok(types.has('list'), 'the list still renders');
});

test('prices in a table keep the table', () => {
  const { markdown, hasMath } = normalizeMathDelimiters(moneyTable);
  assert.equal(hasMath, false);
  assert.ok(render(markdown, katexRemarkPlugins).names.has('table'));
});

test('real math still renders as math', () => {
  const inline = normalizeMathDelimiters('The series $a^2 + b^2$ converges.');
  assert.equal(inline.hasMath, true);
  assert.equal(nodeTypes(render(inline.markdown, katexRemarkPlugins).tree).has('inlineMath'), true);

  const display = normalizeMathDelimiters('$$\nE = mc^2\n$$');
  assert.equal(display.hasMath, true);
  assert.equal(nodeTypes(render(display.markdown, katexRemarkPlugins).tree).has('math'), true);
});

test('money and math in one reply each keep their own meaning', () => {
  const mixed = 'It costs $38, and the identity $a^2 + b^2 = c^2$ holds.';
  const { markdown, hasMath } = normalizeMathDelimiters(mixed);
  assert.equal(hasMath, true);
  const mathNodes = [];
  visit(render(markdown, katexRemarkPlugins).tree, (node) => {
    if (node.type === 'inlineMath') mathNodes.push(node.value);
  });
  assert.deepEqual(mathNodes, ['a^2 + b^2 = c^2']);
  assert.ok(markdown.includes('\\$38'), 'the price keeps its dollar sign as text');
});

test('code is never rewritten', () => {
  const fenced = '```js\nconst cost = "$38";\n```';
  assert.equal(normalizeMathDelimiters(fenced).markdown, fenced);
  assert.equal(normalizeMathDelimiters('use `$PATH` here').markdown, 'use `$PATH` here');
});

test('the math plugin set stays a superset of the basic one', () => {
  assert.ok(render('~~struck~~', katexRemarkPlugins).names.has('delete'));
  assert.ok(render('| a |\n| --- |\n| 1 |', katexRemarkPlugins).names.has('table'));
});

test('hasMathContent follows the same decision as the normaliser', () => {
  assert.equal(hasMathContent('It costs $5 and $10 respectively.'), false);
  assert.equal(hasMathContent('So $x^2$ grows fast.'), true);
  assert.equal(hasMathContent('Display \\[ x = 1 \\] block'), true);
});
