export function getGrandstreamInternalExtensions(): ReadonlySet<string> {
  return new Set(
    (process.env.GRANDSTREAM_INTERNAL_EXTENSIONS ?? '')
      .split(',')
      .map((extension) => extension.trim())
      .filter(Boolean),
  );
}