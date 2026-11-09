import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path) => readFileSync(resolve(process.cwd(), path), 'utf8');

test('a message row re-renders when only its shared files change', () => {
  const source = read('app/(main)/chat/[[...chatId]]/_components/chat-page-content.tsx');
  const comparator = source.slice(source.indexOf('const ChatMessageRow = memo'), source.indexOf('interface Props {'));
  assert.match(
    comparator,
    /prev\.message\.attachments === next\.message\.attachments/,
    'the row must compare attachments, or a live file is invisible until the next token',
  );
});

test('a resumed stream keeps the files it replays', () => {
  const source = read('app/(main)/chat/[[...chatId]]/_hooks/use-paradox-auto-resume.ts');
  assert.match(source, /event\.type === 'attachment'[\s\S]{0,80}applyAttachment\(event\.attachment\)/,
    'replayed attachment frames reach the message');
  assert.match(source, /const streamedAttachments: SharedFileDescriptor\[\] = \[\];/,
    'the resumed turn collects them');
  assert.match(source, /streamedAttachments\.length > 0\s*\?\s*\{ attachments: \[\.\.\.streamedAttachments\] \}/,
    'the finished message carries them');
  assert.match(source, /attachmentDescriptors: \[\.\.\.streamedAttachments\]/,
    'and the cloud append carries them when the server did not save the message');
});

test('a resumed stream keeps the documents it replays', () => {
  const source = read('app/(main)/chat/[[...chatId]]/_hooks/use-paradox-auto-resume.ts');
  assert.match(source, /createArtifactStreamProjector\(\{/, 'a replayed document still checkpoints itself');
  assert.match(source, /event\.type === 'artifact'[\s\S]{0,80}handleArtifactEvent\(event\.artifact\)/,
    'replayed artifact frames reach the projector');
  assert.match(source, /accumulatedContent = ensureArtifactReferences\(accumulatedContent, streamedArtifactIds\)/,
    'the marker that renders the card is added as the document starts');
  assert.match(source, /const capturedContent = ensureArtifactReferences\(accumulatedContent, streamedArtifactIds\)/,
    'the finished message carries the reference');
  assert.match(source, /documentProjector\.settle\('failed'\)/,
    'an interrupted replay closes the documents it started');
});
