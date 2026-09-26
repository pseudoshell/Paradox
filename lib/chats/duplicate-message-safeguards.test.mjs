import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeDoneFrame } from '../streaming/paradox-resumable-stream.server.ts';
import { ChatStreamDecoder } from '../streaming/chat-stream-protocol.ts';

// Replicate the pure deduplication logic applied in use-chat-history-state
function deduplicateConsecutiveAssistantMessages(messages) {
  const result = [];
  for (const msg of messages) {
    const prev = result[result.length - 1];
    if (prev) {
      if (prev.id && msg.id && prev.id === msg.id) {
        continue;
      }
      if (
        prev.role === 'assistant' &&
        msg.role === 'assistant' &&
        (prev.content || '').trim() === (msg.content || '').trim()
      ) {
        continue;
      }
    }
    result.push(msg);
  }
  return result;
}

test('deduplicateConsecutiveAssistantMessages: removes duplicate consecutive assistant messages', () => {
  const raw = [
    { id: '1', role: 'user', content: 'hello' },
    { id: '2', role: 'assistant', content: 'Hi there!' },
    { id: '3', role: 'assistant', content: 'Hi there!' },
  ];
  const deduplicated = deduplicateConsecutiveAssistantMessages(raw);
  assert.equal(deduplicated.length, 2);
  assert.equal(deduplicated[0].role, 'user');
  assert.equal(deduplicated[1].id, '2');
  assert.equal(deduplicated[1].content, 'Hi there!');
});

test('deduplicateConsecutiveAssistantMessages: removes duplicate message with same id', () => {
  const raw = [
    { id: '1', role: 'user', content: 'hello' },
    { id: '2', role: 'assistant', content: 'First message' },
    { id: '2', role: 'assistant', content: 'Updated or identical id' },
  ];
  const deduplicated = deduplicateConsecutiveAssistantMessages(raw);
  assert.equal(deduplicated.length, 2);
  assert.equal(deduplicated[1].content, 'First message');
});

test('deduplicateConsecutiveAssistantMessages: preserves separate turns even with identical content', () => {
  const raw = [
    { id: '1', role: 'user', content: 'What is 2+2?' },
    { id: '2', role: 'assistant', content: '4' },
    { id: '3', role: 'user', content: 'Are you sure?' },
    { id: '4', role: 'assistant', content: '4' },
  ];
  const deduplicated = deduplicateConsecutiveAssistantMessages(raw);
  assert.equal(deduplicated.length, 4);
  assert.equal(deduplicated[1].content, '4');
  assert.equal(deduplicated[3].content, '4');
});

test('deduplicateConsecutiveAssistantMessages: preserves different consecutive assistant messages if intentional', () => {
  const raw = [
    { id: '1', role: 'user', content: 'give me 2 points' },
    { id: '2', role: 'assistant', content: 'Point 1' },
    { id: '3', role: 'assistant', content: 'Point 2' },
  ];
  const deduplicated = deduplicateConsecutiveAssistantMessages(raw);
  assert.equal(deduplicated.length, 3);
});

test('encodeDoneFrame: produces valid SSE frame with messageId and position', () => {
  const frame = encodeDoneFrame({ messageId: 'msg-1234', position: 1 });
  assert.match(frame, /^event: done\r?\ndata: /);
  assert.match(frame, /"messageId":"msg-1234"/);
  assert.match(frame, /"position":1/);

  // Verify ChatStreamDecoder correctly extracts event: done with messageId and position
  const decoder = new ChatStreamDecoder();
  const events = decoder.push(frame);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'done');
  assert.equal(events[0].messageId, 'msg-1234');
  assert.equal(events[0].position, 1);
});
