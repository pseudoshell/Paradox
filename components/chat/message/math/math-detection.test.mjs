import test from 'node:test';
import assert from 'node:assert/strict';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import { visit } from 'unist-util-visit';
import { hasMathContent } from './math-detection.ts';
import { katexRemarkPlugins } from './katex-plugin-list.ts';

function render(markdown, remarkPlugins) {
  const processor = unified().use(remarkParse).use(remarkPlugins);
  const tree = processor.runSync(processor.parse(markdown));
  const names = new Set();
  visit(tree, (node) => names.add(node.type));
  return names;
}

const moneyTable = [
  '| Rank | Building | Cost |',
  '| --- | --- | --- |',
  '| 1 | Burj Khalifa | $1.5 billion |',
  '| 2 | Merdeka 118 | $1.2 billion |',
].join('\n');

test('a table containing prices still renders as a table when math is loaded', () => {
  const types = render(moneyTable, katexRemarkPlugins);
  assert.ok(types.has('table'), 'the table node must survive the math plugin set');
  assert.ok(types.has('tableRow'), 'rows must survive the math plugin set');
});

test('the math plugin set keeps every GFM feature a reply may use', () => {
  assert.ok(render('~~struck~~', katexRemarkPlugins).has('delete'));
  assert.ok(render('| a |\n| --- |\n| 1 |', katexRemarkPlugins).has('table'));
});

test('a reply that mentions money counts as math, which is why the plugin set must carry GFM', () => {
  assert.equal(hasMathContent(moneyTable), true);
  assert.ok(
    render(moneyTable, katexRemarkPlugins).has('table'),
    'the math plugin set must render tables even when a price triggered it',
  );
});

test('real math delimiters still route through the math renderer', () => {
  assert.equal(hasMathContent('$$ E = mc^2 $$'), true);
  assert.equal(hasMathContent('Inline \\(a^2 + b^2\\) here'), true);
  assert.equal(hasMathContent('Block \\[ x = 1 \\]'), true);
  assert.equal(hasMathContent('So $x^2$ grows fast.'), true);
});
