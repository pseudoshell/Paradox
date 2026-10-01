import test from 'node:test';
import assert from 'node:assert/strict';
import { Packer } from 'docx';
import {
  sanitizeFilename,
  getExportFilename,
  formatExportDate,
  escapeHtml,
  isSafeHttpUrl,
  sanitizeHtmlForPrint,
} from './utils.ts';
import { compileEnhancedMarkdown } from './markdown-export.ts';
import { buildDocxDocument } from './docx-export.ts';
import { buildDocumentHtml } from './pdf-export.ts';

test('Export Utils: sanitizes filenames safely and produces valid extensions', () => {
  assert.equal(
    sanitizeFilename('Quantum Computing: A State-of-the-Art Review!'),
    'quantum-computing-a-state-of-the-art-review',
  );
  assert.equal(sanitizeFilename('   '), 'deep-research-report');

  const filename = getExportFilename('Market Analysis 2026', 'docx', '2026-09-28');
  assert.equal(filename, 'paradox-market-analysis-2026-2026-09-28.docx');

  const pdfFilename = getExportFilename('Clean Report', '.pdf', '2026-09-28');
  assert.equal(pdfFilename, 'paradox-clean-report-2026-09-28.pdf');
});

test('Export Security: escapeHtml neutralizes HTML characters', () => {
  assert.equal(escapeHtml('<script>alert("XSS")</script>'), '&lt;script&gt;alert(&quot;XSS&quot;)&lt;/script&gt;');
  assert.equal(escapeHtml("Tom & 'Jerry'"), 'Tom &amp; &#39;Jerry&#39;');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(undefined), '');
});

test('Export Security: isSafeHttpUrl strictly allows http/https only', () => {
  assert.equal(isSafeHttpUrl('https://example.com'), true);
  assert.equal(isSafeHttpUrl('http://localhost:3000/report'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeHttpUrl('file:///etc/passwd'), false);
  assert.equal(isSafeHttpUrl('vbscript:msgbox(1)'), false);
  assert.equal(isSafeHttpUrl(''), false);
  assert.equal(isSafeHttpUrl(null), false);
  assert.equal(isSafeHttpUrl(undefined), false);
});

test('Export Security: sanitizeHtmlForPrint eliminates dangerous tags and event handlers', () => {
  const dirty = `
    <div>Safe text</div>
    <script>alert('pwned')</script>
    <iframe src="https://evil.com"></iframe>
    <img src="valid.png" onerror="alert(1)" onload="evil()" />
    <a href="javascript:alert('click')">Malicious Link</a>
    <a href="https://paradox.ai">Safe Link</a>
  `;
  const clean = sanitizeHtmlForPrint(dirty);

  assert.ok(!clean.includes('<script>'));
  assert.ok(!clean.includes('alert(\'pwned\')'));
  assert.ok(!clean.includes('<iframe'));
  assert.ok(!clean.includes('onerror'));
  assert.ok(!clean.includes('onload'));
  assert.ok(!clean.includes('href="javascript:'));
  assert.ok(clean.includes('Safe text'));
  assert.ok(clean.includes('Safe Link'));
  assert.ok(clean.includes('https://paradox.ai'));
});

test('Markdown Export: compiles enhanced markdown with YAML frontmatter and sources appendix', () => {
  const data = {
    title: 'Autonomous AI Agents',
    markdown: 'Here is the summary of autonomous agents.\n\n### Core Insights\n- Scalable memory\n- Multi-turn loops',
    sources: [
      { title: 'Trigger.dev Agents', url: 'https://trigger.dev', domain: 'trigger.dev' },
      { title: 'Vercel AI SDK', url: 'https://sdk.vercel.ai', domain: 'sdk.vercel.ai' },
      { title: 'Unsafe Source', url: 'javascript:alert(1)', domain: 'evil.com' },
    ],
    date: '2026-09-28',
    kind: 'deep-research-report',
  };

  const compiled = compileEnhancedMarkdown(data);

  // YAML Frontmatter check
  assert.ok(compiled.startsWith('---'));
  assert.ok(compiled.includes('title: "Autonomous AI Agents"'));
  assert.ok(compiled.includes('type: "Deep Research Report"'));
  assert.ok(compiled.includes('sources_count: 3'));
  assert.ok(compiled.includes('exported_by: "Paradox AI"'));

  // Content check
  assert.ok(compiled.includes('# Autonomous AI Agents'));
  assert.ok(compiled.includes('### Core Insights'));

  // Sources Appendix check
  assert.ok(compiled.includes('## References & Verified Sources'));
  assert.ok(compiled.includes('[Trigger.dev Agents](https://trigger.dev)'));
  assert.ok(compiled.includes('sdk.vercel.ai'));
  // Unsafe link scheme should NOT be rendered as a markdown link
  assert.ok(!compiled.includes('](javascript:alert(1))'));
});

test('Word (.docx) Export: compiles markdown AST into valid OpenXML docx binary buffer with sanitized links', async () => {
  const data = {
    title: 'Deep Research on Quantum Hardware',
    markdown: `
# Executive Summary
Quantum supremacy requires high-fidelity qubits with minimal decoherence.

## Key Findings
- Superconducting qubits are advancing rapidly.
- Ion trap systems boast high coherence times.

> "Quantum computing will reshape cryptography and material science."

### Technical Comparison
| Architecture | Coherence Time | Error Rate |
|---|---|---|
| Superconducting | 100 µs | 0.1% |
| Trapped Ion | 10 s | 0.01% |

\`\`\`python
def simulate_qubit():
    return "entangled"
\`\`\`
`,
    sources: [
      { title: 'IBM Quantum', url: 'https://ibm.com/quantum', domain: 'ibm.com' },
      { title: 'Google Quantum AI', url: 'https://quantumai.google', domain: 'quantumai.google' },
      { title: 'Unsafe Link', url: 'javascript:void(0)', domain: 'unsafe.com' },
    ],
    date: '2026-09-28',
    kind: 'deep-research-report',
  };

  const doc = buildDocxDocument(data);
  const buffer = await Packer.toBuffer(doc);

  assert.ok(buffer instanceof Buffer);
  assert.ok(buffer.length > 5000, `Expected buffer > 5000 bytes, got ${buffer.length}`);

  // DOCX files are zip archives starting with PK signature (0x50, 0x4B)
  assert.equal(buffer[0], 0x50);
  assert.equal(buffer[1], 0x4b);
});

test('PDF Export: builds clean publication-grade HTML document with styles and sources', () => {
  const data = {
    title: 'Financial Analysis Q3 & "Projections"',
    markdown: 'Analysis of market trends.\n\n| Sector | Growth |\n|---|---|\n| Tech | +14% |\n\n<script>alert("attack")</script>',
    sources: [
      { title: 'SEC Filings', url: 'https://sec.gov', domain: 'sec.gov' },
      { title: 'Malicious Source', url: 'javascript:alert(1)', domain: 'evil.com' },
    ],
    date: '2026-09-28',
    kind: 'deep-research-report',
  };

  const html = buildDocumentHtml(data);

  assert.ok(html.includes('<!DOCTYPE html>'));
  assert.ok(html.includes('&amp; &quot;Projections&quot;'));
  assert.ok(html.includes('Paradox AI • Deep Research Report'));
  assert.ok(html.includes('<table>'));
  assert.ok(html.includes('Tech</td>'));
  assert.ok(html.includes('References &amp; Verified Sources'));
  assert.ok(html.includes('https://sec.gov'));

  // Attack vectors must be neutralized
  assert.ok(!html.includes('<script>alert("attack")</script>'));
  assert.ok(!html.includes('href="javascript:alert(1)"'));
});

test('Vector PDF Server Generator: produces valid, vector-crisp PDF binary buffer', async () => {
  const { generateArtifactPdfBuffer } = await import('./pdf-generator.server.ts');

  const data = {
    title: 'Report: Current Roles of the Authors of "Attention Is All You Need"',
    markdown: `
# Executive Summary
The paper "Attention Is All You Need" introduced the Transformer architecture.

## Authors and Contributions
- **Ashish Vaswani**: Co-founder of Essential AI.
- **Noam Shazeer**: Co-founder of Character.AI, now leading models at Google.
- **Niki Parmar**: Co-founder of Essential AI.

### Architectural Metrics
| Author | Current Role | Current Organization |
|---|---|---|
| Ashish Vaswani | CEO & Co-founder | Essential AI |
| Noam Shazeer | VP of Engineering | Google DeepMind |
| Niki Parmar | CTO & Co-founder | Essential AI |

> "Attention is all you need, but scale makes it fly."

\`\`\`python
def compute_attention(Q, K, V):
    scores = (Q @ K.T) / (d_k ** 0.5)
    return softmax(scores) @ V
\`\`\`

Here is the famous equation:
$$E = mc^2$$
And an inline formula: $P(A|B) = \\frac{P(B|A)P(A)}{P(B)}$.
`,
    sources: [
      { title: 'Attention Is All You Need - arXiv', url: 'https://arxiv.org/abs/1706.03762', domain: 'arxiv.org' },
      { title: 'Essential AI Launch', url: 'https://essential.ai', domain: 'essential.ai' },
      { title: 'Unsafe Target', url: 'javascript:alert(1)', domain: 'evil.com' },
    ],
    date: '2026-09-28',
    kind: 'deep-research-report',
    meta: {
      modelLabel: 'Claude 3.5 Sonnet',
      createdAt: '2026-09-28',
    },
  };

  const pdfBytes = await generateArtifactPdfBuffer(data);

  assert.ok(pdfBytes instanceof Uint8Array);
  assert.ok(pdfBytes.byteLength > 10000, `Expected PDF buffer > 10000 bytes, got ${pdfBytes.byteLength}`);

  // PDF magic header: %PDF- (0x25, 0x50, 0x44, 0x46, 0x2D)
  assert.equal(pdfBytes[0], 0x25); // %
  assert.equal(pdfBytes[1], 0x50); // P
  assert.equal(pdfBytes[2], 0x44); // D
  assert.equal(pdfBytes[3], 0x46); // F
  assert.equal(pdfBytes[4], 0x2D); // -
});
