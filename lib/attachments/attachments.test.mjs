import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isTextOrCodeFile,
  formatInlinedTextAttachment,
} from './text-file-reader.ts';
import {
  MODELS_REGISTRY,
  getModelModalities,
  modelSupportsModality,
} from '../models.ts';
import {
  formatMessagesForModel,
  normalizeMessages,
} from '../../app/api/chat/_lib/messages.ts';
import { pruneChatHistory } from '../../utils/chat-context.ts';

test('Attachment Engine: isTextOrCodeFile recognizes standard and arbitrary text/code extensions', () => {
  // Common programming languages
  assert.equal(isTextOrCodeFile('index.ts', 'video/mp4'), true);
  assert.equal(isTextOrCodeFile('server.py', 'application/octet-stream'), true);
  assert.equal(isTextOrCodeFile('styles.css', 'text/css'), true);
  assert.equal(isTextOrCodeFile('data.json', 'application/json'), true);
  assert.equal(isTextOrCodeFile('table.csv', 'text/csv'), true);
  assert.equal(isTextOrCodeFile('README.md', 'text/markdown'), true);
  assert.equal(isTextOrCodeFile('query.sql', 'text/plain'), true);
  assert.equal(isTextOrCodeFile('script.sh', 'application/x-sh'), true);

  // User requirement: arbitrary .xyz or novel text extensions
  assert.equal(isTextOrCodeFile('custom_model.xyz', 'application/octet-stream'), true);
  assert.equal(isTextOrCodeFile('config.env', 'text/plain'), true);
  assert.equal(isTextOrCodeFile('notes.txt', 'text/plain'), true);

  // Non-text binary files
  assert.equal(isTextOrCodeFile('picture.png', 'image/png'), false);
  assert.equal(isTextOrCodeFile('movie.mp4', 'video/mp4'), false);
  assert.equal(isTextOrCodeFile('song.mp3', 'audio/mpeg'), false);
  assert.equal(isTextOrCodeFile('document.pdf', 'application/pdf'), false);
});

test('Attachment Engine: formatInlinedTextAttachment produces readable fenced code blocks', () => {
  const basePrompt = 'Please review this code:';
  const filename = 'math_utils.py';
  const code = 'def add(a, b):\n    return a + b\n';

  const inlined = formatInlinedTextAttachment(basePrompt, filename, code);
  assert.ok(inlined.includes('[Attached File: math_utils.py]'));
  assert.ok(inlined.includes('```python'));
  assert.ok(inlined.includes('def add(a, b):'));
  assert.ok(inlined.startsWith(basePrompt));

  // Custom extension fallback
  const customInlined = formatInlinedTextAttachment('Analyze this', 'data.xyz', 'KEY=VALUE');
  assert.ok(customInlined.includes('[Attached File: data.xyz]'));
  assert.ok(customInlined.includes('```xyz'));
  assert.ok(customInlined.includes('KEY=VALUE'));
});

test('Attachment Engine: model modality detection correctly differentiates model capabilities', () => {
  // Gemini 3 Flash Preview: Full multimodal (image, pdf, video, audio)
  assert.equal(modelSupportsModality('gemini-3-flash-preview', 'text'), true);
  assert.equal(modelSupportsModality('gemini-3-flash-preview', 'image'), true);
  assert.equal(modelSupportsModality('gemini-3-flash-preview', 'pdf'), true);
  assert.equal(modelSupportsModality('gemini-3-flash-preview', 'video'), true);
  assert.equal(modelSupportsModality('gemini-3-flash-preview', 'audio'), true);

  // Perplexity Sonar: Text only
  assert.equal(modelSupportsModality('sonar', 'text'), true);
  assert.equal(modelSupportsModality('sonar', 'image'), false);
  assert.equal(modelSupportsModality('sonar', 'video'), false);
  assert.equal(modelSupportsModality('sonar', 'audio'), false);
  assert.equal(modelSupportsModality('sonar', 'pdf'), false);

  // Codestral: Text only
  assert.equal(modelSupportsModality('codestral-latest', 'text'), true);
  assert.equal(modelSupportsModality('codestral-latest', 'image'), false);
  assert.equal(modelSupportsModality('codestral-latest', 'video'), false);

  // Pixtral 12B: Vision model (image, text)
  assert.equal(modelSupportsModality('pixtral-12b-2409', 'text'), true);
  assert.equal(modelSupportsModality('pixtral-12b-2409', 'image'), true);
  assert.equal(modelSupportsModality('pixtral-12b-2409', 'video'), false);
});

test('Attachment Engine: normalizeMessages preserves attachments when merging consecutive turns', () => {
  const inputMessages = [
    {
      role: 'user',
      content: 'First turn with image',
      images: ['data:image/png;base64,aaa'],
      attachments: [{ id: '1', name: 'img1.png', category: 'image', size: 100, mimeType: 'image/png' }],
    },
    {
      role: 'user',
      content: 'Second turn with code',
      attachments: [{ id: '2', name: 'script.py', category: 'code', size: 200, mimeType: 'text/x-python', inlinedText: 'print(1)' }],
    },
  ];

  const normalized = normalizeMessages(inputMessages);
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].role, 'user');
  assert.ok(normalized[0].content.includes('First turn with image'));
  assert.ok(normalized[0].content.includes('Second turn with code'));
  assert.equal(normalized[0].images?.length, 1);
  assert.equal(normalized[0].attachments?.length, 2);
  assert.equal(normalized[0].attachments[0].name, 'img1.png');
  assert.equal(normalized[0].attachments[1].name, 'script.py');
});

test('Attachment Engine: formatMessagesForModel safely handles multimodal and text-only models', () => {
  // Case A: Multimodal model (Gemini) with image and video
  const multimodalMessages = [
    {
      role: 'user',
      content: 'Describe these files',
      attachments: [
        {
          id: 'att-1',
          name: 'photo.jpg',
          category: 'image',
          mimeType: 'image/jpeg',
          size: 1000,
          url: 'https://storage.paradox.ai/photo.jpg',
        },
        {
          id: 'att-2',
          name: 'clip.mp4',
          category: 'video',
          mimeType: 'video/mp4',
          size: 50000,
          url: 'https://storage.paradox.ai/clip.mp4',
        },
      ],
    },
  ];

  const formattedGemini = formatMessagesForModel(multimodalMessages, 'gemini-3-flash-preview');
  assert.equal(formattedGemini.length, 1);
  assert.equal(Array.isArray(formattedGemini[0].content), true);
  const geminiParts = formattedGemini[0].content;
  const imagePart = geminiParts.find(p => p.type === 'image');
  const videoPart = geminiParts.find(p => p.type === 'file' && p.mediaType === 'video/mp4');
  assert.ok(imagePart, 'Gemini must receive image part');
  assert.ok(videoPart, 'Gemini must receive video file part');

  // Case B: Text-only model (Sonar) with image attachment
  // Must NOT send { type: 'image' } part that crashes the provider API!
  const formattedSonar = formatMessagesForModel(multimodalMessages, 'sonar');
  assert.equal(formattedSonar.length, 1);
  assert.equal(typeof formattedSonar[0].content, 'string');
  assert.ok(formattedSonar[0].content.includes('Describe these files'));
  assert.ok(formattedSonar[0].content.includes('Attached 1 image(s) - note: active model does not support visual input'));
  assert.ok(formattedSonar[0].content.includes('Attached Video: clip.mp4'));

  // Case C: Code attachment inlined for text model
  const codeMessages = [
    {
      role: 'user',
      content: 'Explain what this function does',
      attachments: [
        {
          id: 'att-3',
          name: 'helper.ts',
          category: 'code',
          mimeType: 'text/typescript',
          size: 120,
          inlinedText: 'export const hello = () => "world";',
        },
      ],
    },
  ];
  const formattedCode = formatMessagesForModel(codeMessages, 'sonar');
  assert.equal(formattedCode.length, 1);
  assert.ok(formattedCode[0].content.includes('[Attached File: helper.ts]'));
  assert.ok(formattedCode[0].content.includes('export const hello = () => "world";'));
});

test('Attachment Engine: pruneChatHistory optimizes multi-turn payload while preserving semantic context', () => {
  const history = [
    {
      role: 'user',
      content: 'What is this diagram?',
      images: ['data:image/png;base64,verylongbase64payload12345'],
      attachments: [
        {
          id: 'att-old',
          name: 'architecture.png',
          category: 'image',
          size: 500000,
          mimeType: 'image/png',
          url: 'data:image/png;base64,verylongbase64payload12345',
        },
      ],
    },
    {
      role: 'assistant',
      content: '<think>Analyzing diagram</think>This is a microservices architecture.',
    },
    {
      role: 'user',
      content: 'What database does it use?',
    },
    {
      role: 'assistant',
      content: 'It uses PostgreSQL.',
    },
    {
      role: 'user',
      content: 'And what cache?',
    },
    {
      role: 'assistant',
      content: 'It uses Redis.',
    },
  ];

  // With recentWindow = 2:
  // The first turn (idx 0) is older than recentThreshold (6 - 2 = 4)
  const pruned = pruneChatHistory(history, 20, 2);

  const olderUserTurn = pruned[0];
  assert.equal(olderUserTurn.images, undefined, 'Heavy base64 images must be stripped from older history');
  assert.ok(olderUserTurn.content.includes('[Attached image: architecture.png]'), 'Must provide textual continuity marker');
  assert.equal(olderUserTurn.attachments?.[0].url, undefined, 'Base64 data URL stripped from older descriptor');
  assert.equal(olderUserTurn.attachments?.[0].name, 'architecture.png', 'Descriptor metadata preserved');

  const olderAssistantTurn = pruned[1];
  assert.ok(!olderAssistantTurn.content.includes('<think>'), 'Thinking block stripped from older assistant turn');
  assert.ok(olderAssistantTurn.content.includes('This is a microservices architecture.'));
});

test('Attachment Engine: formatMessagesForModel rejects blob: URLs and prevents AI_DownloadError', () => {
  const messagesWithBlobUrl = [
    {
      role: 'user',
      content: 'Look at this image',
      images: [
        'blob:http://localhost:3000/1111-2222-3333',
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      ],
      attachments: [
        {
          id: 'att-blob',
          name: 'bad_blob.png',
          category: 'image',
          mimeType: 'image/png',
          size: 500,
          url: 'blob:http://localhost:3000/4444-5555',
        },
        {
          id: 'att-valid',
          name: 'good.png',
          category: 'image',
          mimeType: 'image/png',
          size: 500,
          url: 'https://example.com/good.png',
        },
      ],
    },
  ];

  const formatted = formatMessagesForModel(messagesWithBlobUrl, 'gemini-2.5-flash');
  assert.equal(formatted.length, 1);
  assert.equal(Array.isArray(formatted[0].content), true);

  const parts = formatted[0].content;
  const imageParts = parts.filter(p => p.type === 'image');

  // Should only have the data: URL and the https: URL, NEVER the blob: URLs!
  for (const part of imageParts) {
    assert.ok(!part.image.startsWith('blob:'), `Image part must never be a blob URL, got: ${part.image}`);
    assert.ok(part.image.startsWith('data:') || part.image.startsWith('https://'));
  }
  assert.equal(imageParts.length, 2, 'Only the 2 valid (data: and https:) images should be passed to model');
});

test('Attachment Engine: cloud persistence descriptors are lightweight and pass 64KB Postgres constraints', () => {
  const isUuid = (val) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

  // Simulating user attaching a 10MB photo that gets compressed into a 150KB data URL
  const promptAttachments = [
    {
      id: '01900000-0000-7000-8000-000000000001',
      name: 'large_photo.png',
      size: 1048576,
      mimeType: 'image/png',
      category: 'image',
      previewUrl: 'blob:http://localhost:3000/preview-1',
      dataUrl: 'data:image/webp;base64,' + 'A'.repeat(120_000), // 120KB data URL
      descriptor: {
        id: '01900000-0000-7000-8000-000000000001',
        fileId: '01900000-0000-7000-8000-000000000001',
        name: 'large_photo.png',
        size: 1048576,
        mimeType: 'image/png',
        category: 'image',
        storageObjectKey: 'chat-attachment/1111/photo.png',
      },
    },
  ];

  // Cloud mode: strictly strip data: and blob: URLs
  const isIncognito = false;
  const promptDescriptors = promptAttachments.map((a) => {
    const fileId = a.descriptor?.fileId
      || (isUuid(a.descriptor?.id) ? a.descriptor?.id : undefined)
      || (isUuid(a.id) ? a.id : undefined);

    const safeDescriptorUrl = isIncognito
      ? (a.dataUrl || (a.previewUrl?.startsWith('data:') ? a.previewUrl : a.descriptor?.url))
      : (a.descriptor?.url && !a.descriptor.url.startsWith('data:') && !a.descriptor.url.startsWith('blob:')
          ? a.descriptor.url
          : undefined);

    return {
      id: a.descriptor?.id || a.id,
      fileId,
      name: a.name,
      size: a.size,
      mimeType: a.mimeType,
      category: a.category,
      storageObjectKey: a.descriptor?.storageObjectKey,
      url: safeDescriptorUrl,
    };
  });

  const serialized = JSON.stringify(promptDescriptors);
  const byteLength = new TextEncoder().encode(serialized).byteLength;

  // Stored descriptor must be lightweight (< 500 bytes) and well under 64KB (65536 bytes)
  assert.ok(byteLength < 500, `Stored descriptor must be tiny (< 500 B), got ${byteLength} bytes`);
  assert.equal(promptDescriptors[0].url, undefined, 'data: URL must NOT be stored in cloud descriptor');
  assert.equal(promptDescriptors[0].fileId, '01900000-0000-7000-8000-000000000001');
  assert.equal(promptDescriptors[0].storageObjectKey, 'chat-attachment/1111/photo.png');
});

test('Attachment Engine: resolveMediaUrl resolves ephemeral data URLs immediately', async () => {
  const { resolveMediaUrl } = await import('./media-loader.ts');

  // 1. Ephemeral data URL (incognito / local)
  const ephemeralDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ';
  const resolvedDirect = await resolveMediaUrl({
    id: 'local-id',
    name: 'test.png',
    url: ephemeralDataUrl,
  });
  assert.equal(resolvedDirect, ephemeralDataUrl);

  // 2. Cloud file with UUID (even if legacy Supabase URL was passed) routes to first-party proxy
  const legacySupabaseUrl = 'https://storage.supabase.co/object/sign/private-files/photo.png?token=123';
  const resolvedCloud = await resolveMediaUrl({
    id: '01900000-0000-7000-8000-000000000002',
    name: 'photo.png',
    url: legacySupabaseUrl,
  });
  assert.equal(resolvedCloud, '/api/files/01900000-0000-7000-8000-000000000002', 'Cloud files must route to first-party proxy');

  // 3. External web URL (non-UUID id)
  const externalUrl = 'https://images.unsplash.com/photo-123';
  const resolvedExternal = await resolveMediaUrl({
    id: 'external-image-1',
    name: 'photo.png',
    url: externalUrl,
  });
  assert.equal(resolvedExternal, externalUrl, 'External non-cloud URLs should be preserved');
});

