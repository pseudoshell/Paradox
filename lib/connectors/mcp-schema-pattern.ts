const MAX_PATTERN_STATES = 512;

type PatternState =
  | { kind: 'start' }
  | { kind: 'end' }
  | { kind: 'atom'; matcher: RegExp; optional: boolean; repeat: boolean };

export class McpSchemaPatternLimitError extends Error {}

export function compileBoundedSchemaPattern(pattern: string): {
  test(value: string, budget?: { remaining: number }): boolean;
} {
  if (pattern.length > 256) throw new Error('Unsupported schema pattern.');
  const states: PatternState[] = [];
  let index = 0;
  while (index < pattern.length) {
    const character = pattern[index];
    if (character === '^' || character === '$') {
      states.push({ kind: character === '^' ? 'start' : 'end' });
      if (states.length > MAX_PATTERN_STATES) throw new Error('Unsupported schema pattern.');
      index += 1;
      continue;
    }
    const start = index;
    if (character === '[') {
      index += 1;
      while (index < pattern.length && pattern[index] !== ']') {
        if (pattern[index] === '\\') index = consumeEscape(pattern, index);
        else index += 1;
      }
      if (index === pattern.length) throw new Error('Unsupported schema pattern.');
      index += 1;
    } else if (character === '\\') {
      index = consumeEscape(pattern, index);
    } else {
      if ('()*+?{}|]'.includes(character)) throw new Error('Unsupported schema pattern.');
      index += 1;
    }
    const atom = pattern.slice(start, index);
    const matcher = new RegExp(`^(?:${atom})$`);
    let minimum = 1;
    let maximum = 1;
    const quantifier = pattern[index];
    if (quantifier === '*' || quantifier === '+' || quantifier === '?') {
      minimum = quantifier === '+' ? 1 : 0;
      maximum = quantifier === '?' ? 1 : Infinity;
      index += 1;
    } else if (quantifier === '{') {
      const end = pattern.indexOf('}', index);
      if (end === -1) throw new Error('Unsupported schema pattern.');
      const repetition = pattern.slice(index + 1, end);
      if (!/^[0-9]+(?:,[0-9]*)?$/.test(repetition)) throw new Error('Unsupported schema pattern.');
      const [lower, upper] = repetition.split(',');
      minimum = Number(lower);
      maximum = upper === undefined ? minimum : upper === '' ? Infinity : Number(upper);
      if (!Number.isSafeInteger(minimum)
        || (upper !== '' && !Number.isSafeInteger(maximum))) throw new Error('Unsupported schema pattern.');
      index = end + 1;
    }
    if (minimum > MAX_PATTERN_STATES || (Number.isFinite(maximum) && maximum > MAX_PATTERN_STATES)
      || minimum > maximum) throw new Error('Unsupported schema pattern.');
    const count = Number.isFinite(maximum) ? maximum : minimum + 1;
    if (states.length + count > MAX_PATTERN_STATES) throw new Error('Unsupported schema pattern.');
    for (let offset = 0; offset < count; offset += 1) {
      states.push({ kind: 'atom', matcher, optional: offset >= minimum, repeat: maximum === Infinity && offset === minimum });
    }
  }

  return {
    test(value, budget = { remaining: 1_000_000 }) {
      if (value.length > 64 * 1024) throw new McpSchemaPatternLimitError();
      let active = new Set<number>();
      for (let position = 0; position <= value.length; position += 1) {
        active.add(0);
        const pending = Array.from(active);
        while (pending.length > 0) {
          const current = pending.pop();
          if (current === undefined) break;
          if (budget.remaining-- <= 0) throw new McpSchemaPatternLimitError();
          if (current === states.length) return true;
          const state = states[current];
          const epsilon = state.kind === 'start' ? position === 0
            : state.kind === 'end' ? position === value.length
              : state.optional;
          if (epsilon && !active.has(current + 1)) {
            active.add(current + 1);
            pending.push(current + 1);
          }
        }
        const next = new Set<number>();
        if (position < value.length) {
          for (const current of Array.from(active)) {
            if (budget.remaining-- <= 0) throw new McpSchemaPatternLimitError();
            const state = states[current];
            if (state.kind === 'atom' && state.matcher.test(value[position])) {
              next.add(state.repeat ? current : current + 1);
            }
          }
        }
        active = next;
      }
      return false;
    },
  };
}

function consumeEscape(pattern: string, index: number): number {
  const escaped = pattern[index + 1];
  if (!escaped || !'dDsSwWnrtfv\\.^$[]{}()*+?|/-'.includes(escaped)) {
    throw new Error('Unsupported schema pattern.');
  }
  return index + 2;
}
