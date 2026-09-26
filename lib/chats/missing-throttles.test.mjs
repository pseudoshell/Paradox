import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const rootDir = resolve(process.cwd());

test('Slice 05: app/api/chats/route.ts enforces rate limiting on both GET and POST', () => {
  const filePath = resolve(rootDir, 'app/api/chats/route.ts');
  const source = readFileSync(filePath, 'utf-8');

  // Verify import
  assert.ok(
    source.includes("import { enforceRequestSecurity } from '@/lib/security/request-guard.server'"),
    'app/api/chats/route.ts must import enforceRequestSecurity',
  );

  // Verify GET handler rate limiting
  assert.match(
    source,
    /export async function GET[\s\S]*?enforceRequestSecurity[\s\S]*?api\.chats\.list/,
    'app/api/chats/route.ts GET must enforce rate limiting with api.chats.list bucket',
  );

  // Verify POST handler rate limiting
  assert.match(
    source,
    /export async function POST[\s\S]*?enforceRequestSecurity[\s\S]*?api\.chats\.create/,
    'app/api/chats/route.ts POST must enforce rate limiting with api.chats.create bucket',
  );
});

test('Slice 05: app/api/chats/[chatId]/route.ts enforces rate limiting on PATCH and DELETE', () => {
  const filePath = resolve(rootDir, 'app/api/chats/[chatId]/route.ts');
  const source = readFileSync(filePath, 'utf-8');

  // Verify import
  assert.ok(
    source.includes("import { enforceRequestSecurity } from '@/lib/security/request-guard.server'"),
    'app/api/chats/[chatId]/route.ts must import enforceRequestSecurity',
  );

  // Verify PATCH handler rate limiting
  assert.match(
    source,
    /export async function PATCH[\s\S]*?enforceRequestSecurity[\s\S]*?api\.chats\.rename/,
    'app/api/chats/[chatId]/route.ts PATCH must enforce rate limiting with api.chats.rename bucket',
  );

  // Verify DELETE handler rate limiting
  assert.match(
    source,
    /export async function DELETE[\s\S]*?enforceRequestSecurity[\s\S]*?api\.chats\.delete/,
    'app/api/chats/[chatId]/route.ts DELETE must enforce rate limiting with api.chats.delete bucket',
  );
});

test('Slice 05: app/api/chats/[chatId]/branches/route.ts enforces rate limiting on POST', () => {
  const filePath = resolve(rootDir, 'app/api/chats/[chatId]/branches/route.ts');
  const source = readFileSync(filePath, 'utf-8');

  // Verify import
  assert.ok(
    source.includes("import { enforceRequestSecurity } from '@/lib/security/request-guard.server'"),
    'app/api/chats/[chatId]/branches/route.ts must import enforceRequestSecurity',
  );

  // Verify POST handler rate limiting
  assert.match(
    source,
    /export async function POST[\s\S]*?enforceRequestSecurity[\s\S]*?api\.chats\.branch/,
    'app/api/chats/[chatId]/branches/route.ts POST must enforce rate limiting with api.chats.branch bucket',
  );
});

test('Slice 05: app/api/chats/[chatId]/messages/route.ts enforces rate limiting on both GET and POST', () => {
  const filePath = resolve(rootDir, 'app/api/chats/[chatId]/messages/route.ts');
  const source = readFileSync(filePath, 'utf-8');

  // Verify GET handler rate limiting
  assert.match(
    source,
    /export async function GET[\s\S]*?enforceRequestSecurity[\s\S]*?api\.chats\.messages\.list/,
    'app/api/chats/[chatId]/messages/route.ts GET must enforce rate limiting with api.chats.messages.list bucket',
  );

  // Verify POST handler rate limiting
  assert.match(
    source,
    /export async function POST[\s\S]*?enforceRequestSecurity[\s\S]*?api\.chats\.messages/,
    'app/api/chats/[chatId]/messages/route.ts POST must enforce rate limiting with api.chats.messages bucket',
  );
});

test('Slice 05: all chat endpoint handlers fail closed on security denial', () => {
  const chatRoutePaths = [
    'app/api/chats/route.ts',
    'app/api/chats/[chatId]/route.ts',
    'app/api/chats/[chatId]/branches/route.ts',
    'app/api/chats/[chatId]/messages/route.ts',
  ];

  for (const relPath of chatRoutePaths) {
    const fullPath = resolve(rootDir, relPath);
    const source = readFileSync(fullPath, 'utf-8');

    assert.ok(
      source.includes('if (security instanceof Response) return security;'),
      `${relPath} must halt execution and immediately return response when enforceRequestSecurity denies`,
    );
  }
});
