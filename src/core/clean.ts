import defaultRules from "./rules.json";

export interface PathReplace {
  pattern: string;
  with: string;
}

export interface HostRule {
  name?: string;
  /** Domains this rule covers, including their subdomains. */
  hosts: string[];
  /** Only apply when the URL path matches this regular expression. */
  pathMatch?: string;
  /** Extra parameters to remove (lowercase, exact match). */
  remove?: string[];
  /** Remove parameters starting with any of these (lowercase). */
  removePrefixes?: string[];
  /** Remove every parameter except these (lowercase). Overrides remove lists. */
  keepOnly?: string[];
  pathReplace?: PathReplace[];
}

export interface Rules {
  global: string[];
  globalPrefixes: string[];
  hosts: HostRule[];
}

export interface RemovedParam {
  key: string;
  value: string;
}

export interface CleanResult {
  /** The cleaned URL, or the input untouched when nothing changed or it is not a web URL. */
  url: string;
  original: string;
  removed: RemovedParam[];
  changed: boolean;
  /** False when the input is not an http(s) URL. */
  valid: boolean;
}

const DEFAULT_RULES = defaultRules as Rules;

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "));
  } catch {
    return s;
  }
}

/** A rule with a broken pattern is skipped instead of breaking every URL on its host. */
function safeRegExp(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern);
  } catch {
    return null;
  }
}

function hostMatches(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith("." + domain);
}

/**
 * Remove tracking parameters from a URL.
 *
 * The query string is edited in place rather than re-serialised, so the
 * encoding of the parameters that stay is never altered.
 */
export function cleanUrl(input: string, rules: Rules = DEFAULT_RULES): CleanResult {
  const original = input;
  const trimmed = input.trim();
  const invalid: CleanResult = {
    url: original,
    original,
    removed: [],
    changed: false,
    valid: false,
  };

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return invalid;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return invalid;

  const normalized = url.toString();
  const hostname = url.hostname.toLowerCase();

  const hostRules = rules.hosts.filter(
    (r) =>
      r.hosts.some((d) => hostMatches(hostname, d)) &&
      (!r.pathMatch || safeRegExp(r.pathMatch)?.test(url.pathname)),
  );

  for (const r of hostRules) {
    for (const rep of r.pathReplace ?? []) {
      const re = safeRegExp(rep.pattern);
      if (re) url.pathname = url.pathname.replace(re, rep.with);
    }
  }

  const keepOnly = hostRules.find((r) => r.keepOnly)?.keepOnly;
  const globalSet = new Set(rules.global);
  const removeSet = new Set(hostRules.flatMap((r) => r.remove ?? []));
  const prefixes = [
    ...rules.globalPrefixes,
    ...hostRules.flatMap((r) => r.removePrefixes ?? []),
  ];

  const kept: string[] = [];
  const removed: RemovedParam[] = [];
  const raw = url.search.startsWith("?") ? url.search.slice(1) : url.search;

  for (const part of raw ? raw.split("&") : []) {
    if (part === "") continue;
    const eq = part.indexOf("=");
    const rawKey = eq === -1 ? part : part.slice(0, eq);
    const rawValue = eq === -1 ? "" : part.slice(eq + 1);
    const key = safeDecode(rawKey).toLowerCase();

    const drop = keepOnly
      ? !keepOnly.includes(key)
      : globalSet.has(key) ||
        removeSet.has(key) ||
        prefixes.some((p) => key.startsWith(p));

    if (drop) removed.push({ key: safeDecode(rawKey), value: safeDecode(rawValue) });
    else kept.push(part);
  }

  url.search = kept.length ? "?" + kept.join("&") : "";

  const cleaned = url.toString();
  const changed = cleaned !== normalized;
  return {
    url: changed ? cleaned : trimmed,
    original,
    removed,
    changed,
    valid: true,
  };
}
