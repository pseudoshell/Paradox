import test from 'node:test';
import assert from 'node:assert/strict';
import { streamLogger, isVerboseStreamLoggingEnabled } from './stream-logger.ts';

function captureConsole(fn) {
  const originalLog = console.log;
  const originalWarn = console.warn;
  const originalError = console.error;
  const logs = [];
  const warns = [];
  const errors = [];

  console.log = (...args) => logs.push(args.map(String).join(' '));
  console.warn = (...args) => warns.push(args.map(String).join(' '));
  console.error = (...args) => errors.push(args.map(String).join(' '));

  try {
    fn();
    return { logs, warns, errors };
  } finally {
    console.log = originalLog;
    console.warn = originalWarn;
    console.error = originalError;
  }
}

test('isVerboseStreamLoggingEnabled respects environment and override flag', () => {
  const origEnv = process.env.NODE_ENV;
  const origVerbose = process.env.CHAT_STREAM_VERBOSE;

  try {
    // Production default
    process.env.NODE_ENV = 'production';
    delete process.env.CHAT_STREAM_VERBOSE;
    assert.equal(isVerboseStreamLoggingEnabled(), false);

    // Production with explicit verbose override ('true' or '1')
    process.env.CHAT_STREAM_VERBOSE = 'true';
    assert.equal(isVerboseStreamLoggingEnabled(), true);
    process.env.CHAT_STREAM_VERBOSE = '1';
    assert.equal(isVerboseStreamLoggingEnabled(), true);

    // Development default
    process.env.NODE_ENV = 'development';
    delete process.env.CHAT_STREAM_VERBOSE;
    assert.equal(isVerboseStreamLoggingEnabled(), true);

    // Development with explicit verbose suppression ('false' or '0')
    process.env.CHAT_STREAM_VERBOSE = 'false';
    assert.equal(isVerboseStreamLoggingEnabled(), false);
    process.env.CHAT_STREAM_VERBOSE = '0';
    assert.equal(isVerboseStreamLoggingEnabled(), false);
  } finally {
    process.env.NODE_ENV = origEnv;
    if (origVerbose !== undefined) {
      process.env.CHAT_STREAM_VERBOSE = origVerbose;
    } else {
      delete process.env.CHAT_STREAM_VERBOSE;
    }
  }
});

test('Production mode: suppresses per-token stream deltas and reasoning traces', () => {
  const origEnv = process.env.NODE_ENV;
  const origVerbose = process.env.CHAT_STREAM_VERBOSE;

  try {
    process.env.NODE_ENV = 'production';
    delete process.env.CHAT_STREAM_VERBOSE;

    const { logs } = captureConsole(() => {
      streamLogger.logPartType('reasoning-delta');
      streamLogger.logReasoningDelta('Private internal reasoning trace that must not leak');
      streamLogger.logPartType('text-delta');
      streamLogger.logTextDelta('User private response content token');
      streamLogger.logToolInputDelta('{"query": "sensitive credit card or ssn"}');
    });

    assert.equal(logs.length, 0, 'Production must emit 0 per-token / delta stream logs');
  } finally {
    process.env.NODE_ENV = origEnv;
    if (origVerbose !== undefined) {
      process.env.CHAT_STREAM_VERBOSE = origVerbose;
    } else {
      delete process.env.CHAT_STREAM_VERBOSE;
    }
  }
});

test('Production mode: sanitizes tool calls, tool results, enqueuing, and empty queries', () => {
  const origEnv = process.env.NODE_ENV;
  const origVerbose = process.env.CHAT_STREAM_VERBOSE;

  try {
    process.env.NODE_ENV = 'production';
    delete process.env.CHAT_STREAM_VERBOSE;

    const { logs, warns } = captureConsole(() => {
      // Tool call with sensitive query args
      streamLogger.logToolCall('webSearch', { complex: 'internal structure' }, { query: 'confidential acquisition details' });
      
      // Tool result with large scraped confidential webpage
      streamLogger.logToolResult('browsePage', { html: '<html><body>Secret internal intranet</body></html>' }, 1);

      // Search enqueuing with private URL
      streamLogger.logEnqueuedSearch('browsePage', 'https://internal-auth.corp.com/keys');
      streamLogger.logEnqueuedSearch('webSearch', 'private diagnosis symptom search');

      // Empty tool query warning
      streamLogger.logWarnEmptyToolQuery({ secretKey: 'sensitive payload' });
    });

    const joinedLogs = logs.join('\n');
    const joinedWarns = warns.join('\n');

    // Asserts clean metadata logging
    assert.match(joinedLogs, /\[CHAT\] Tool call: name=webSearch/);
    assert.match(joinedLogs, /\[CHAT\] Tool result: name=browsePage, count=1/);
    assert.match(joinedLogs, /\[CHAT\] Enqueuing tool execution: browsePage/);
    assert.match(joinedLogs, /\[CHAT\] Enqueuing tool execution: webSearch/);
    assert.match(joinedWarns, /\[CHAT\] Tool call query is empty!/);

    // Asserts ABSENCE of sensitive content
    assert.doesNotMatch(joinedLogs, /confidential acquisition details/);
    assert.doesNotMatch(joinedLogs, /complex/);
    assert.doesNotMatch(joinedLogs, /Secret internal intranet/);
    assert.doesNotMatch(joinedLogs, /internal-auth\.corp\.com/);
    assert.doesNotMatch(joinedLogs, /private diagnosis symptom search/);
    assert.doesNotMatch(joinedWarns, /sensitive payload/);
  } finally {
    process.env.NODE_ENV = origEnv;
    if (origVerbose !== undefined) {
      process.env.CHAT_STREAM_VERBOSE = origVerbose;
    } else {
      delete process.env.CHAT_STREAM_VERBOSE;
    }
  }
});

test('Production mode: formattedMessages logs counts and roles only, never content snippets', () => {
  const origEnv = process.env.NODE_ENV;
  const origVerbose = process.env.CHAT_STREAM_VERBOSE;

  try {
    process.env.NODE_ENV = 'production';
    delete process.env.CHAT_STREAM_VERBOSE;

    const messages = [
      { role: 'user', content: 'What is my secret medical condition password123?' },
      { role: 'assistant', content: 'You should consult your physician immediately.' },
    ];

    const { logs } = captureConsole(() => {
      streamLogger.logFormattedMessages(messages);
    });

    assert.equal(logs.length, 1);
    assert.match(logs[0], /\[CHAT formattedMessages\] count=2, roles=user,assistant/);
    assert.doesNotMatch(logs[0], /secret medical condition/);
    assert.doesNotMatch(logs[0], /password123/);
    assert.doesNotMatch(logs[0], /snippet/);
  } finally {
    process.env.NODE_ENV = origEnv;
    if (origVerbose !== undefined) {
      process.env.CHAT_STREAM_VERBOSE = origVerbose;
    } else {
      delete process.env.CHAT_STREAM_VERBOSE;
    }
  }
});

test('Production mode: research planning logs counts only, never user prompts or planned queries', () => {
  const origEnv = process.env.NODE_ENV;
  const origVerbose = process.env.CHAT_STREAM_VERBOSE;

  try {
    process.env.NODE_ENV = 'production';
    delete process.env.CHAT_STREAM_VERBOSE;

    const { logs } = captureConsole(() => {
      streamLogger.logResearchPlanning('Resolving pronouns for query', 'private user query string');
      streamLogger.logResearchPlanning('Planned', JSON.stringify([{ query: 'confidential topic' }]), 1);
      streamLogger.logResearchPlanning('Cleaned plan queries', JSON.stringify([{ query: 'confidential topic' }]), 1);
    });

    const joined = logs.join('\n');
    assert.match(joined, /\[DEEP RESEARCH PLANNER\] Resolving pronouns for query/);
    assert.match(joined, /\[DEEP RESEARCH PLANNER\] Planned \(count=1\)/);
    assert.match(joined, /\[DEEP RESEARCH PLANNER\] Cleaned plan queries \(count=1\)/);
    assert.doesNotMatch(joined, /private user query string/);
    assert.doesNotMatch(joined, /confidential topic/);
  } finally {
    process.env.NODE_ENV = origEnv;
    if (origVerbose !== undefined) {
      process.env.CHAT_STREAM_VERBOSE = origVerbose;
    } else {
      delete process.env.CHAT_STREAM_VERBOSE;
    }
  }
});

test('Development mode: preserves full terminal detail for the author', () => {
  const origEnv = process.env.NODE_ENV;
  const origVerbose = process.env.CHAT_STREAM_VERBOSE;

  try {
    process.env.NODE_ENV = 'development';
    delete process.env.CHAT_STREAM_VERBOSE;

    const { logs } = captureConsole(() => {
      streamLogger.logPartType('reasoning-delta');
      streamLogger.logReasoningDelta('Thinking step live');
      streamLogger.logPartType('text-delta');
      streamLogger.logTextDelta('Live answer word');
      streamLogger.logToolCall('webSearch', { arg: 1 }, { query: 'author test search' });
      streamLogger.logToolResult('webSearch', { results: ['test result'] });
      streamLogger.logFormattedMessages([{ role: 'user', content: 'author live prompt' }]);
    });

    const joined = logs.join('\n');
    assert.match(joined, /\[CHAT\] Part type: reasoning-delta/);
    assert.match(joined, /\[CHAT reasoning-delta\] text: "Thinking step live"/);
    assert.match(joined, /\[CHAT\] Part type: text-delta/);
    assert.match(joined, /\[CHAT text-delta\] text: "Live answer word"/);
    assert.match(joined, /\[CHAT\] Tool call part object keys:/);
    assert.match(joined, /author test search/);
    assert.match(joined, /\[CHAT\] Tool result part object JSON:/);
    assert.match(joined, /\[CHAT formattedMessages\]/);
    assert.match(joined, /author live prompt/);
  } finally {
    process.env.NODE_ENV = origEnv;
    if (origVerbose !== undefined) {
      process.env.CHAT_STREAM_VERBOSE = origVerbose;
    } else {
      delete process.env.CHAT_STREAM_VERBOSE;
    }
  }
});

test('Falsification check: proves production assertions fail if verbose mode is accidentally active in prod', () => {
  // Simulate the defect: verbose logging occurring while inspecting production assertions
  const leakCapture = captureConsole(() => {
    // If the old code ran in prod, it called console.log directly
    console.log('[CHAT text-delta] text: "leaked private token"');
    console.log('[CHAT] Tool call: name=webSearch, input= {"query":"leaked secret"}');
  });

  const joined = leakCapture.logs.join('\n');

  // Verify that our leak detection patterns actually catch this
  assert.throws(() => {
    assert.equal(leakCapture.logs.length, 0, 'Should have had 0 logs in prod');
  }, /Should have had 0 logs in prod/);

  assert.throws(() => {
    assert.doesNotMatch(joined, /leaked private token/);
  }, /The input was expected to not match/);

  assert.throws(() => {
    assert.doesNotMatch(joined, /leaked secret/);
  }, /The input was expected to not match/);
});
