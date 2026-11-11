import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceHosts } from './source-normalization.ts';

test('one row per site, in the search ranking order', () => {
  const sites = sourceHosts([
    'https://eur-lex.europa.eu/eli/reg/2024/1689',
    'https://www.ey.com/en/ai/ai-act',
    'https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=OJ:L_202401689',
  ]);

  assert.deepEqual(sites, [
    { host: 'eur-lex.europa.eu', url: 'https://eur-lex.europa.eu/eli/reg/2024/1689' },
    { host: 'ey.com', url: 'https://www.ey.com/en/ai/ai-act' },
  ]);
});

test('drops pages a link could never open', () => {
  const sites = sourceHosts([
    'http://localhost:3000/private',
    'https://192.168.1.10/admin',
    'not a url',
    'https://eur-lex.europa.eu/eli/reg/2024/1689',
  ]);

  assert.deepEqual(sites.map((site) => site.host), ['eur-lex.europa.eu']);
});
