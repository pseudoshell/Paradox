/**
 * Reads text and code files directly in the browser and formats them
 * into clean markdown code blocks for universal LLM context injection.
 */

const MAX_TEXT_FILE_BYTES = 1024 * 1024; // 1 MB limit for inline text

const KNOWN_CODE_EXTENSIONS: Record<string, string> = {
  py: 'python',
  js: 'javascript',
  jsx: 'jsx',
  ts: 'typescript',
  tsx: 'tsx',
  json: 'json',
  csv: 'csv',
  md: 'markdown',
  txt: 'text',
  sql: 'sql',
  yaml: 'yaml',
  yml: 'yaml',
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'scss',
  xml: 'xml',
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  env: 'text',
  rs: 'rust',
  go: 'go',
  c: 'c',
  cpp: 'cpp',
  h: 'c',
  hpp: 'cpp',
  java: 'java',
  kt: 'kotlin',
  swift: 'swift',
  php: 'php',
  rb: 'ruby',
  lua: 'lua',
  toml: 'toml',
  ini: 'ini',
  log: 'text',
  diff: 'diff',
  patch: 'diff',
};

export function isTextOrCodeFile(
  fileOrName: File | { name?: string; size?: number; type?: string } | string,
  optionalMimeType?: string,
  optionalSize?: number
): boolean {
  const name = typeof fileOrName === 'string' ? fileOrName : fileOrName.name || '';
  const mimeType = typeof fileOrName === 'string' ? (optionalMimeType || '') : (fileOrName.type || '');
  const size = typeof fileOrName === 'string' ? (optionalSize ?? 0) : (fileOrName.size ?? 0);

  if (size > MAX_TEXT_FILE_BYTES) return false;

  const lowerName = name.toLowerCase();
  const ext = lowerName.split('.').pop() || '';

  if (KNOWN_CODE_EXTENSIONS[ext]) return true;

  if (
    mimeType.startsWith('text/') ||
    mimeType === 'application/json' ||
    mimeType === 'application/javascript' ||
    mimeType === 'application/typescript' ||
    mimeType === 'application/xml' ||
    mimeType === 'application/x-yaml' ||
    mimeType === 'application/x-sh'
  ) {
    return true;
  }

  // Arbitrary custom extensions (like .xyz, .conf, .log, etc) that are not known binaries
  const knownBinaries = new Set([
    'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'bmp', 'tiff',
    'mp4', 'webm', 'mov', 'avi', 'mkv',
    'mp3', 'wav', 'ogg', 'm4a', 'flac',
    'pdf', 'zip', 'tar', 'gz', '7z', 'rar', 'exe', 'bin', 'dmg', 'iso',
  ]);

  if (ext && ext.length <= 8 && !knownBinaries.has(ext)) {
    return true;
  }

  return false;
}

export function getFileLanguage(filename: string): string {
  const ext = filename.toLowerCase().split('.').pop() || '';
  return KNOWN_CODE_EXTENSIONS[ext] || ext || 'text';
}

export async function readTextFileContent(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result;
      if (typeof content === 'string') {
        resolve(content);
      } else {
        reject(new Error('Failed to read file as text'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader error'));
    reader.readAsText(file, 'utf-8');
  });
}

export function formatInlinedTextAttachment(
  first: string,
  second: string,
  third?: string
): string {
  if (typeof third === 'string') {
    const baseText = first;
    const filename = second;
    const content = third;
    const language = getFileLanguage(filename);
    const prefix = baseText.trim() ? `${baseText.trim()}\n\n` : '';
    return `${prefix}[Attached File: ${filename}]\n\`\`\`${language}\n${content}\n\`\`\`\n`;
  }
  const filename = first;
  const content = second;
  const language = getFileLanguage(filename);
  return `\n\n[Attached File: ${filename}]\n\`\`\`${language}\n${content}\n\`\`\`\n`;
}
