import assert from 'node:assert/strict';
import test from 'node:test';

import { generatePkcePair, verifyPkceChallenge } from './pkce.ts';

test('generatePkcePair generates compliant S256 PKCE pairs', () => {
  const pair = generatePkcePair();
  assert.equal(pair.codeChallengeMethod, 'S256');
  assert.equal(pair.codeVerifier.length, 64);
  assert.ok(pair.codeChallenge.length >= 43);
  assert.equal(verifyPkceChallenge(pair.codeVerifier, pair.codeChallenge), true);
});

test('verifyPkceChallenge rejects mismatched code verifier', () => {
  const pair = generatePkcePair();
  assert.equal(verifyPkceChallenge('invalid-verifier', pair.codeChallenge), false);
  assert.equal(verifyPkceChallenge('', pair.codeChallenge), false);
});
