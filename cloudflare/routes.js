/**
 * Reads the page rules in vercel.json, so both hosts follow one list.
 * Only the rule shapes vercel.json uses today are understood; anything else stops the build.
 */

/** "/landing.html" when "/" should open the public home page, otherwise null. */
export function findRedirect(url, redirects = []) {
  for (const rule of redirects) {
    if (rule.source !== url.pathname) continue;
    const blocked = (rule.missing || []).some(({ key, value }) =>
      value === undefined ? url.searchParams.has(key) : url.searchParams.getAll(key).includes(value),
    );
    if (!blocked) return rule.destination + url.search;
  }
  return null;
}

/** Applies a rewrite such as /api/usage -> /api/config?usage=1, keeping the caller's own query. */
export function applyRewrite(url, rewrites = []) {
  const rule = rewrites.find((r) => r.source === url.pathname);
  if (!rule) return url;
  const target = new URL(rule.destination, url);
  for (const [key, value] of url.searchParams) {
    if (!target.searchParams.has(key)) target.searchParams.append(key, value);
  }
  return target;
}

/** "/(a|b)/(.*)" -> ["/a/*", "/b/*"] */
export function expandSource(source) {
  const group = source.match(/\(([^()]*)\)/);
  if (!group) {
    if (/[:*?+\\[\]{}]/.test(source.replace(/\*$/, ''))) throw new Error(`Unsupported header rule: ${source}`);
    return [source];
  }
  const options = group[1] === '.*' ? ['*'] : group[1].split('|');
  return options.flatMap((option) => expandSource(source.replace(group[0], () => option)));
}

/** The text of Cloudflare's _headers file. */
export function buildHeadersFile(headers = [], extra = []) {
  const blocks = [];
  for (const rule of headers) {
    // Cloudflare already sends this rule's value for every file, and it joins (not replaces)
    // values when two rules match, so the catch-all must be left out.
    if (rule.source === '/(.*)') continue;
    for (const path of expandSource(rule.source)) {
      blocks.push([path, ...rule.headers.map((h) => `  ${h.key}: ${h.value}`)].join('\n'));
    }
  }
  return [...blocks, ...extra].join('\n\n') + '\n';
}
