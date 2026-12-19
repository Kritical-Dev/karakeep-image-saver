export const domains = {
  reddit: ["reddit.com"],
  x: ["x.com", "twitter.com"],
  instagram: ["instagram.com"],
  pinterest: [
    "pinterest.com",
    "pinterest.ca",
    "pinterest.co.uk",
    "pinterest.com.au",
    "pinterest.de",
    "pinterest.fr",
    "pinterest.es",
    "pinterest.it",
    "pinterest.jp",
    "pinterest.co.kr",
    "pinterest.ch",
    "pinterest.co.nz",
    "pinterest.pt",
    "pinterest.se",
    "pinterest.at",
    "pinterest.ph",
    "pinterest.co.in",
    "pinterest.cl",
    "pinterest.com.mx",
    "pinterest.com.br",
  ],
};
export const names = {
  reddit: "Reddit",
  x: "X",
  instagram: "Instagram",
  pinterest: "Pinterest",
};
export function asURL(value) {
  if (!value) return;
  try {
    const url = value instanceof URL ? value : new URL(value);
    if (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port
    )
      return url;
  } catch {
    /* Unknown placeholders and relative paths are never download targets. */
  }
}
export function siteOf(value) {
  const host = asURL(value)?.hostname;
  if (!host) return;
  return Object.keys(domains).find((site) =>
    domains[site].some((d) => host === d || host.endsWith("." + d)),
  );
}
export const cdns = {
  reddit: [
    "i.redd.it",
    "preview.redd.it",
    "v.redd.it",
    "packaged-media.redd.it",
    "media.redgifs.com",
    "files.redgifs.com",
  ],
  pinterest: ["*.pinimg.com"],
  instagram: ["*.cdninstagram.com", "*.fbcdn.net"],
  x: ["pbs.twimg.com", "video.twimg.com"],
};
export const matches = Object.values(domains)
  .flat()
  .map((host) => "https://*." + host + "/*");
export const resolvers = ["api.redgifs.com", "cdn.syndication.twimg.com"];
export function kindOf(site, value) {
  const url = asURL(value);
  if (!url || !Object.hasOwn(cdns, site)) return;
  const { hostname: host, pathname: path } = url;
  if (
    !cdns[site].some((d) =>
      d.startsWith("*.") ? host.endsWith(d.slice(1)) : host === d,
    )
  )
    return;
  if (
    host.endsWith(".fbcdn.net") &&
    !/^(?:scontent|video|instagram)/.test(host)
  )
    return;
  if (site === "x" && host === "pbs.twimg.com" && !path.startsWith("/media/"))
    return;
  if (/\.(?:m3u8|mpd|m4s|ts)$/i.test(path)) return;
  if (
    /\.(?:mp4|webm|m4v|mov)$/i.test(path) ||
    url.searchParams.get("format") === "mp4" ||
    /\/m2-res_/.test(path)
  )
    return "video";
  if (
    ["v.redd.it", "packaged-media.redd.it", "video.twimg.com"].includes(host) ||
    host.endsWith(".redgifs.com")
  )
    return;
  if (
    /\.(?:jpe?g|avif|png|webp|gif)$/i.test(path) ||
    (host === "pbs.twimg.com" && /^\/media\/[\w-]+$/.test(path))
  )
    return "image";
}
