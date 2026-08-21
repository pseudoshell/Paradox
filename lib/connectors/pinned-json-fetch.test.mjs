import assert from 'node:assert/strict';
import test from 'node:test';

import { EgressPolicyError } from './egress-policy.ts';
import {
  fetchPinnedJson,
  postPinnedForm,
  postPinnedJson,
} from './pinned-json-fetch.server.ts';

const publicLookup = async () => [{ address: '8.8.8.8', family: 4 }];

test('revalidates and DNS-pins every redirect target', async () => {
  const targets = [];
  const response = await fetchPinnedJson('https://one.example/metadata', {
    lookup: publicLookup,
    requestTarget: async (target) => {
      targets.push({ address: target.address, url: target.url.toString() });
      return targets.length === 1
        ? { body: null, location: 'https://two.example/final', status: 302 }
        : { body: { ok: true }, location: null, status: 200 };
    },
  });

  assert.deepEqual(targets, [
    { address: '8.8.8.8', url: 'https://one.example/metadata' },
    { address: '8.8.8.8', url: 'https://two.example/final' },
  ]);
  assert.deepEqual(response.body, { ok: true });
});

test('blocks a redirect that resolves to a private target before requesting it', async () => {
  let requests = 0;
  await assert.rejects(
    fetchPinnedJson('https://public.example/metadata', {
      lookup: async (hostname) => [{
        address: hostname === 'private.example' ? '10.0.0.2' : '8.8.8.8',
        family: 4,
      }],
      requestTarget: async () => {
        requests += 1;
        return { body: null, location: 'https://private.example/metadata', status: 302 };
      },
    }),
    (error) => error instanceof EgressPolicyError
      && error.code === 'FORBIDDEN_EGRESS_TARGET',
  );
  assert.equal(requests, 1);
});

test('enforces a bounded redirect chain and successful status', async () => {
  await assert.rejects(
    fetchPinnedJson('https://public.example/metadata', {
      lookup: publicLookup,
      maxRedirects: 0,
      requestTarget: async () => ({ body: null, location: '/again', status: 302 }),
    }),
    (error) => error instanceof EgressPolicyError
      && error.code === 'EGRESS_REDIRECT_REJECTED',
  );
  await assert.rejects(
    fetchPinnedJson('https://public.example/metadata', {
      lookup: publicLookup,
      requestTarget: async () => ({ body: {}, location: null, status: 404 }),
    }),
    (error) => error instanceof EgressPolicyError
      && error.code === 'EGRESS_UPSTREAM_REJECTED',
  );
});

test('posts bounded JSON through a pinned address and refuses redirects', async () => {
  let observed;
  const response = await postPinnedJson(
    'https://auth.example/register',
    { redirect_uris: ['https://paradox.example/auth/connectors/callback'] },
    {
      lookup: publicLookup,
      requestTarget: async (target, limits, request) => {
        observed = { target, limits, request };
        return { body: { client_id: 'paradox' }, location: null, status: 201 };
      },
    },
  );
  assert.equal(observed.target.address, '8.8.8.8');
  assert.equal(observed.request.method, 'POST');
  assert.deepEqual(JSON.parse(observed.request.body), {
    redirect_uris: ['https://paradox.example/auth/connectors/callback'],
  });
  assert.equal(response.status, 201);

  await assert.rejects(
    postPinnedJson('https://auth.example/register', {}, {
      lookup: publicLookup,
      requestTarget: async () => ({
        body: null,
        location: 'https://other.example/register',
        status: 307,
      }),
    }),
    (error) => error instanceof EgressPolicyError
      && error.code === 'EGRESS_REDIRECT_REJECTED',
  );
});

test('posts token forms without following redirects or exposing credentials in URLs', async () => {
  let observed;
  const response = await postPinnedForm(
    'https://auth.example/token',
    new URLSearchParams({ code: 'authorization-code', grant_type: 'authorization_code' }),
    {
      authorization: 'Basic Y2xpZW50OnNlY3JldA==',
      lookup: publicLookup,
      requestTarget: async (target, _limits, request) => {
        observed = { request, url: target.url.toString() };
        return { body: { access_token: 'token' }, location: null, status: 200 };
      },
    },
  );
  assert.equal(observed.url, 'https://auth.example/token');
  assert.equal(observed.request.contentType, 'application/x-www-form-urlencoded');
  assert.equal(observed.request.authorization, 'Basic Y2xpZW50OnNlY3JldA==');
  assert.equal(observed.request.body.includes('authorization-code'), true);
  assert.equal(response.status, 200);

  await assert.rejects(
    postPinnedForm('https://auth.example/token', new URLSearchParams(), {
      lookup: publicLookup,
      requestTarget: async () => ({ body: {}, location: '/other', status: 302 }),
    }),
    (error) => error instanceof EgressPolicyError
      && error.code === 'EGRESS_REDIRECT_REJECTED',
  );
});
