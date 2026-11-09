import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(
  resolve(process.cwd(), 'components/chat/integrations/TemplateConnectorDialog.tsx'),
  'utf8',
);

test('the connector dialog retains its content as one pair', () => {
  assert.match(
    source,
    /useMemo\(\(\) => \(\{ template, connection \}\), \[template, connection\]\)/,
    'template and connection are captured together',
  );
  assert.match(
    source,
    /useRetainedValue\(template \? frozenContent : null\)/,
    'the pair is what gets retained',
  );
});

test('closing cannot swap in another provider connection', () => {
  assert.doesNotMatch(
    source,
    /template \? connection : retainedConnection/,
    'that fallback pulled the previous provider connection into the closing dialog',
  );
  assert.doesNotMatch(source, /const retainedConnection =/, 'no separately retained connection');
});

test('the closing dialog renders only the frozen pair', () => {
  assert.match(source, /const renderedTemplate = retainedContent\?\.template \?\? null;/);
  assert.match(source, /const renderedConnection = retainedContent\?\.connection;/);
});

test('the custom connector form is reset when it opens, not while it closes', () => {
  const custom = readFileSync(
    resolve(process.cwd(), 'components/chat/integrations/CustomConnectorDialog.tsx'),
    'utf8',
  );
  const resetEffect = custom.slice(custom.indexOf('inspectionSequence.current += 1') - 400, custom.indexOf('inspectionSequence.current += 1'));
  assert.match(resetEffect, /if \(!open\) return;/, 'the reset runs on open');
  assert.doesNotMatch(resetEffect, /if \(open\) return;/, 'a close no longer empties the form mid-fade');
});
