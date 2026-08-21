import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createPinnedLookup,
  EgressPolicyError,
  isBlockedAddress,
  isEgressPolicyError,
  resolveMcpEgressTarget,
  validateMcpEndpointUrl,
} from './egress-policy.ts';


test('adapts a pinned address to modern and legacy Node lookup callbacks', () => {
  const lookup = createPinnedLookup('8.8.8.8', 4);
  let allResult;
  lookup('example.com', { all: true }, (...args) => { allResult = args; });
  assert.deepEqual(allResult, [null, [{ address: '8.8.8.8', family: 4 }]]);

  let scalarResult;
  lookup('example.com', { all: false }, (...args) => { scalarResult = args; });
  assert.deepEqual(scalarResult, [null, '8.8.8.8', 4]);
});

test('accepts valid public https endpoint URLs', () => {
  const parsed = validateMcpEndpointUrl('https://api.github.com/mcp');
  assert.equal(parsed.protocol, 'https:');
  assert.equal(parsed.hostname, 'api.github.com');
});

test('rejects malformed and unsupported protocol URLs', () => {
  assert.throws(
    () => validateMcpEndpointUrl('not-a-url'),
    (err) => err instanceof EgressPolicyError && err.code === 'INVALID_ENDPOINT_URL',
  );
  assert.throws(
    () => validateMcpEndpointUrl('ftp://example.com/mcp'),
    (err) => err instanceof EgressPolicyError && err.code === 'UNSUPPORTED_PROTOCOL',
  );
  assert.throws(
    () => validateMcpEndpointUrl('http://example.com/mcp'),
    (err) => err instanceof EgressPolicyError && err.code === 'UNSUPPORTED_PROTOCOL',
  );
});

test('blocks reserved IPv4 and IPv6 ranges comprehensively', () => {
  for (const address of [
    '100.64.0.1', '192.0.2.1', '198.18.0.1', '198.51.100.2',
    '203.0.113.4', '224.0.0.1', '::', '::1', 'fc00::1', 'fe80::1',
    '2001:db8::1', 'ff00::1', '::ffff:127.0.0.1', '64:ff9b::1',
  ]) {
    assert.equal(isBlockedAddress(address), true, address);
  }
  assert.equal(isBlockedAddress('8.8.8.8'), false);
  assert.equal(isBlockedAddress('2606:4700:4700::1111'), false);
});

test('normalizes trailing-dot hostnames before applying host policy', () => {
  assert.throws(
    () => validateMcpEndpointUrl('https://localhost./mcp'),
    (error) => error instanceof EgressPolicyError
      && error.code === 'FORBIDDEN_EGRESS_TARGET',
  );
});

test('rejects DNS answers containing any private address', async () => {
  await assert.rejects(
    resolveMcpEgressTarget('https://connector.example/mcp', {
      lookup: async () => [
        { address: '8.8.8.8', family: 4 },
        { address: '10.0.0.5', family: 4 },
      ],
    }),
    (err) => err instanceof EgressPolicyError && err.code === 'FORBIDDEN_EGRESS_TARGET',
  );
});

test('returns one validated address for request-time DNS pinning', async () => {
  const target = await resolveMcpEgressTarget('https://connector.example/mcp', {
    lookup: async () => [{ address: '8.8.8.8', family: 4 }],
  });
  assert.equal(target.address, '8.8.8.8');
  assert.equal(target.family, 4);
  assert.equal(target.url.hostname, 'connector.example');
});

test('blocks loopback and private IP addresses by default', () => {
  assert.throws(
    () => validateMcpEndpointUrl('https://127.0.0.1:8080/mcp'),
    (err) => err instanceof EgressPolicyError && err.code === 'FORBIDDEN_EGRESS_TARGET',
  );
  assert.throws(
    () => validateMcpEndpointUrl('https://localhost:3000/sse'),
    (err) => err instanceof EgressPolicyError && err.code === 'FORBIDDEN_EGRESS_TARGET',
  );
  assert.throws(
    () => validateMcpEndpointUrl('https://192.168.1.1/mcp'),
    (err) => err instanceof EgressPolicyError && err.code === 'FORBIDDEN_EGRESS_TARGET',
  );
  assert.throws(
    () => validateMcpEndpointUrl('https://10.0.0.5/mcp'),
    (err) => err instanceof EgressPolicyError && err.code === 'FORBIDDEN_EGRESS_TARGET',
  );
});

test('allows localhost when explicit allowLocalhost flag is set', () => {
  const parsed = validateMcpEndpointUrl('http://localhost:3000/sse', {
    allowLocalhost: true,
  });
  assert.equal(parsed.hostname, 'localhost');
  assert.equal(parsed.port, '3000');
});

test('isEgressPolicyError correctly recognizes EgressPolicyError instances', () => {
  const policyErr = new EgressPolicyError('FORBIDDEN_EGRESS_TARGET', 'Target forbidden');
  assert.equal(isEgressPolicyError(policyErr), true);

  const genericErr = new Error('Some other error');
  assert.equal(isEgressPolicyError(genericErr), false);

  assert.equal(isEgressPolicyError(null), false);
  assert.equal(isEgressPolicyError(undefined), false);
  assert.equal(isEgressPolicyError({ code: 'FORBIDDEN' }), false);
});

