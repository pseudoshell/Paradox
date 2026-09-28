import test from 'node:test';
import assert from 'node:assert/strict';

function formatArtifactTime(timestamp) {
  try {
    if (!timestamp || Number.isNaN(timestamp)) return '';
    const diffSec = Math.floor((Date.now() - timestamp) / 1000);
    if (diffSec < 60) return `${Math.max(1, diffSec)} seconds ago`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} minutes ago`;
    const diffHr = Math.floor(diffMin / 60);
    return `${diffHr} hours ago`;
  } catch {
    return '';
  }
}

function getArtifactKindLabel(kind) {
  switch (kind) {
    case 'deep-research-report':
      return 'Research report';
    case 'markdown-document':
    default:
      return 'Document';
  }
}

function resolveItemClasses({ isActive }) {
  return [
    'group flex w-full min-w-0 flex-col items-start rounded-lg px-3 py-2.5 text-left transition-colors duration-150',
    'hover:bg-foreground/[0.045] active:bg-foreground/[0.07]',
    isActive ? 'bg-foreground/[0.06] text-foreground' : null,
  ].filter(Boolean).join(' ');
}

test('ArtifactList: kind label correctly identifies research reports vs documents', () => {
  assert.equal(getArtifactKindLabel('deep-research-report'), 'Research report');
  assert.equal(getArtifactKindLabel('markdown-document'), 'Document');
  assert.equal(getArtifactKindLabel('unknown-future-kind'), 'Document');
});

test('ArtifactList: time formatting handles normal, zero, and NaN timestamps gracefully', () => {
  const now = Date.now();
  assert.match(formatArtifactTime(now - 15000), /seconds ago/);
  assert.match(formatArtifactTime(now - 120000), /minutes ago/);
  assert.equal(formatArtifactTime(0), '');
  assert.equal(formatArtifactTime(NaN), '');
  assert.equal(formatArtifactTime(null), '');
});

test('ArtifactList: lightweight item styling maintains minimal aesthetic without heavy borders', () => {
  const normal = resolveItemClasses({ isActive: false });
  assert.ok(normal.includes('rounded-lg'));
  assert.ok(normal.includes('hover:bg-foreground/[0.045]'));
  assert.ok(!normal.includes('border-foreground'));

  const active = resolveItemClasses({ isActive: true });
  assert.ok(active.includes('bg-foreground/[0.06]'));
});
