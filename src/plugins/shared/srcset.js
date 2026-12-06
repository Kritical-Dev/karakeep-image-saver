/**
 * Parse an HTML `srcset` / `data-lazy-srcset` attribute into candidate URLs
 * with optional width (`w`) or pixel-density (`x`) descriptors.
 */
export function parseSrcset(srcset) {
  if (!srcset) return [];

  return String(srcset)
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [url, descriptor] = part.split(/\s+/);
      const width = descriptor ? /^([\d.]+)w$/i.exec(descriptor) : null;
      const density = descriptor ? /^([\d.]+)x$/i.exec(descriptor) : null;
      return {
        url,
        width: width ? Number(width[1]) : undefined,
        density: density ? Number(density[1]) : undefined,
      };
    })
    .filter((entry) => Boolean(entry.url));
}
