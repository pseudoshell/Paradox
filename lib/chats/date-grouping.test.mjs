import assert from 'node:assert/strict';
import test from 'node:test';

import { groupChatsByDate, parseTimestampMs } from './date-grouping.ts';

test('parseTimestampMs parses numeric epoch and ISO date strings', () => {
  const epoch = 1724000000000;
  assert.equal(parseTimestampMs(epoch), epoch);

  const iso = '2026-08-19T10:00:00.000Z';
  assert.equal(parseTimestampMs(iso), Date.parse(iso));

  assert.equal(parseTimestampMs(undefined), 0);
  assert.equal(parseTimestampMs('not-a-date'), 0);
});

test('groupChatsByDate buckets items into Today, Yesterday, and Earlier', () => {
  const referenceNow = new Date('2026-08-19T12:00:00.000Z');

  const todayChat = {
    createdAt: '2026-08-19T08:00:00.000Z',
    id: 'chat-today-1',
    title: 'Today Chat',
  };

  const yesterdayChat = {
    createdAt: '2026-08-18T14:00:00.000Z',
    id: 'chat-yesterday-1',
    title: 'Yesterday Chat',
  };

  const earlierChat = {
    createdAt: '2026-08-10T10:00:00.000Z',
    id: 'chat-earlier-1',
    title: 'Earlier Chat',
  };

  const groups = groupChatsByDate(
    [todayChat, yesterdayChat, earlierChat],
    referenceNow,
  );

  assert.equal(groups.Today.length, 1);
  assert.equal(groups.Today[0].id, 'chat-today-1');

  assert.equal(groups.Yesterday.length, 1);
  assert.equal(groups.Yesterday[0].id, 'chat-yesterday-1');

  assert.equal(groups.Earlier.length, 1);
  assert.equal(groups.Earlier[0].id, 'chat-earlier-1');
});
