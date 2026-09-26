const ARTIFACT_REFERENCE_PATTERN = /<artifact-ref\s+id="([^"]+)"\s*\/>/g;

export function serializeArtifactReference(artifactId: string): string {
  return `<artifact-ref id="${artifactId}" />`;
}

export function parseArtifactReferences(content: string): {
  artifactIds: string[];
  cleanContent: string;
} {
  const artifactIds = Array.from(content.matchAll(ARTIFACT_REFERENCE_PATTERN), match => match[1]);

  return {
    artifactIds: Array.from(new Set(artifactIds)),
    cleanContent: content.replace(ARTIFACT_REFERENCE_PATTERN, '').trim(),
  };
}

export function ensureArtifactReferences(
  content: string,
  artifactIds: Iterable<string>,
): string {
  if (!content) return '';
  if (!artifactIds) return content;

  const idArray = Array.isArray(artifactIds)
    ? artifactIds
    : Array.from(artifactIds);
  if (idArray.length === 0) return content;

  const hasRefMarker = content.includes('<artifact-ref');
  const existingIds = hasRefMarker
    ? new Set(
        Array.from(content.matchAll(ARTIFACT_REFERENCE_PATTERN), match => match[1]),
      )
    : new Set<string>();
  let nextContent = content;

  for (const artifactId of idArray) {
    if (!artifactId || existingIds.has(artifactId)) continue;
    nextContent += serializeArtifactReference(artifactId);
    existingIds.add(artifactId);
  }

  return nextContent;
}

export function remapArtifactReferences(
  content: string,
  artifactIdMap: ReadonlyMap<string, string>,
): string {
  return content.replace(ARTIFACT_REFERENCE_PATTERN, (reference, artifactId: string) => {
    const targetId = artifactIdMap.get(artifactId);
    return targetId ? serializeArtifactReference(targetId) : reference;
  });
}
