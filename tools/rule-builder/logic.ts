/**
 * Pure helpers behind the rule builder: no DOM access, so they can be unit-tested.
 */
import { cleanUrl, type HostRule, type PathReplace, type Rules } from "../../src/core/clean";

export type Mode = "remove" | "keepOnly";

/** The rule being edited, in a shape that is convenient for the form. */
export interface Draft {
  name: string;
  hosts: string[];
  pathMatch: string;
  mode: Mode;
  remove: string[];
  removePrefixes: string[];
  keepOnly: string[];
  pathReplace: PathReplace[];
}

export function emptyDraft(): Draft {
  return {
    name: "",
    hosts: [],
    pathMatch: "",
    mode: "remove",
    remove: [],
    removePrefixes: [],
    keepOnly: [],
    pathReplace: [],
  };
}

export function ruleToDraft(r: HostRule): Draft {
  return {
    name: r.name ?? "",
    hosts: [...r.hosts],
    pathMatch: r.pathMatch ?? "",
    mode: r.keepOnly ? "keepOnly" : "remove",
    remove: [...(r.remove ?? [])],
    removePrefixes: [...(r.removePrefixes ?? [])],
    keepOnly: [...(r.keepOnly ?? [])],
    pathReplace: (r.pathReplace ?? []).map((p) => ({ ...p })),
  };
}

/** Convert the draft to a HostRule, leaving out empty fields. Key order follows rules.json. */
export function draftToRule(d: Draft): HostRule {
  const rule: HostRule = { hosts: [...d.hosts] };
  const out: HostRule = d.name.trim() ? { name: d.name.trim(), ...rule } : rule;
  if (d.pathMatch) out.pathMatch = d.pathMatch;
  if (d.mode === "keepOnly") {
    out.keepOnly = [...d.keepOnly];
  } else {
    if (d.remove.length) out.remove = [...d.remove];
    if (d.removePrefixes.length) out.removePrefixes = [...d.removePrefixes];
  }
  const reps = d.pathReplace.filter((p) => p.pattern !== "");
  if (reps.length) out.pathReplace = reps.map((p) => ({ ...p }));
  return out;
}

/** The rules with the draft added at the end, or in place of the rule at `editIndex`. */
export function buildRules(base: Rules, rule: HostRule, editIndex: number | null): Rules {
  const hosts = [...base.hosts];
  if (editIndex === null) hosts.push(rule);
  else hosts[editIndex] = rule;
  return { ...base, hosts };
}

// ---------------------------------------------------------------------------
// Reading an example URL

export interface ParsedParam {
  /** As written in the URL. */
  rawKey: string;
  /** Decoded and lowercased: the form rules match against. */
  key: string;
  value: string;
}

export function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "));
  } catch {
    return s;
  }
}

export function parseExample(input: string): URL | null {
  try {
    const url = new URL(input.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** Split the query string the same way cleanUrl does. */
export function parseParams(url: URL): ParsedParam[] {
  const raw = url.search.startsWith("?") ? url.search.slice(1) : url.search;
  const out: ParsedParam[] = [];
  for (const part of raw ? raw.split("&") : []) {
    if (part === "") continue;
    const eq = part.indexOf("=");
    const rawKey = eq === -1 ? part : part.slice(0, eq);
    out.push({
      rawKey,
      key: safeDecode(rawKey).toLowerCase(),
      value: eq === -1 ? "" : safeDecode(part.slice(eq + 1)),
    });
  }
  return out;
}

export function pathSegments(url: URL): string[] {
  return url.pathname.split("/").filter((s) => s !== "");
}

export function hostMatches(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith("." + domain);
}

/** Domains a rule could target for this hostname, most specific first (at least two labels). */
export function hostCandidates(hostname: string): string[] {
  const labels = hostname.toLowerCase().split(".");
  const out: string[] = [];
  for (let i = 0; i <= labels.length - 2; i++) out.push(labels.slice(i).join("."));
  return out;
}

/** The domain to suggest first: the hostname without a leading "www." or "m.". */
export function defaultHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^(www|m)\./, "");
}

/** A prefix that groups related parameters: utm_source → utm_, __cft__[0] → __cft__. */
export function defaultPrefix(key: string): string {
  const m = /^[_\-.]*[^_\-.]+[_\-.]+/.exec(key);
  return m && m[0].length < key.length ? m[0] : key;
}

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Build a pathMatch regex from chosen path segments. Segments between the
 * first and last chosen one become wildcards. With `anchored`, the match is
 * tied to the start of the path and earlier segments become wildcards too.
 */
export function pathRegexFromSegments(
  segments: string[],
  selected: number[],
  anchored: boolean,
): string {
  if (selected.length === 0) return "";
  const lo = Math.min(...selected);
  const hi = Math.max(...selected);
  const parts: string[] = [];
  for (let i = anchored ? 0 : lo; i <= hi; i++) {
    parts.push(selected.includes(i) ? escapeRegex(segments[i] ?? "") : "[^/]+");
  }
  return (anchored ? "^/" : "/") + parts.join("/") + "(/|$)";
}

export function regexError(pattern: string): string | null {
  try {
    new RegExp(pattern);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** The existing rules that would apply to this URL, with their indexes. */
export function matchingRules(
  rules: HostRule[],
  url: URL,
  skip: number | null = null,
): { rule: HostRule; index: number }[] {
  const hostname = url.hostname.toLowerCase();
  return rules
    .map((rule, index) => ({ rule, index }))
    .filter(
      ({ rule, index }) =>
        index !== skip &&
        rule.hosts.some((d) => hostMatches(hostname, d)) &&
        (!rule.pathMatch || (regexError(rule.pathMatch) === null && new RegExp(rule.pathMatch).test(url.pathname))),
    );
}

/** Why a parameter is already removed without the draft, or null if it survives. */
export function existingRemovalReason(
  key: string,
  base: Rules,
  others: HostRule[],
): string | null {
  if (base.global.includes(key)) return "global list";
  const gp = base.globalPrefixes.find((p) => key.startsWith(p));
  if (gp) return `global prefix ${gp}*`;
  for (const r of others) {
    const label = r.name ?? r.hosts[0] ?? "another rule";
    if (r.keepOnly && !r.keepOnly.includes(key)) return `keep-only in "${label}"`;
    if (r.remove?.includes(key)) return `"${label}"`;
    const p = r.removePrefixes?.find((x) => key.startsWith(x));
    if (p) return `"${label}" (${p}*)`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Checks

export interface Check {
  level: "error" | "warn" | "info";
  text: string;
}

export function checkDraft(
  draft: Draft,
  base: Rules,
  editIndex: number | null,
  example: URL | null,
): Check[] {
  const checks: Check[] = [];
  const label = (r: HostRule) => r.name ?? r.hosts.join(", ");

  if (draft.hosts.length === 0) checks.push({ level: "error", text: "Add at least one host." });
  for (const h of draft.hosts) {
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h)) {
      checks.push({
        level: "error",
        text: `"${h}" is not a bare domain. Use lowercase, no scheme, path or port.`,
      });
    } else if (/^www\./.test(h)) {
      checks.push({
        level: "warn",
        text: `"${h}" will not match the bare domain. Hosts already cover subdomains, so drop "www.".`,
      });
    }
  }

  if (draft.pathMatch) {
    const err = regexError(draft.pathMatch);
    if (err) checks.push({ level: "error", text: `Path pattern is not a valid regex: ${err}` });
  }
  draft.pathReplace.forEach((p, i) => {
    if (!p.pattern) return;
    const err = regexError(p.pattern);
    if (err) checks.push({ level: "error", text: `Path rewrite ${i + 1} is not a valid regex: ${err}` });
  });

  const keys = draft.mode === "keepOnly" ? draft.keepOnly : [...draft.remove, ...draft.removePrefixes];
  for (const k of keys) {
    if (k !== k.toLowerCase()) {
      checks.push({ level: "error", text: `"${k}" has capitals. Rules must be lowercase to match.` });
    }
  }
  for (const p of draft.removePrefixes) {
    if (p.length < 3) {
      checks.push({ level: "warn", text: `Prefix "${p}*" is short and may remove real parameters.` });
    }
  }
  if (draft.mode === "remove") {
    for (const k of draft.remove) {
      if (base.global.includes(k)) {
        checks.push({ level: "info", text: `"${k}" is already removed everywhere by the global list.` });
      }
    }
    if (!draft.remove.length && !draft.removePrefixes.length && !draft.pathReplace.some((p) => p.pattern)) {
      checks.push({ level: "warn", text: "This rule does not remove anything yet." });
    }
  } else if (draft.keepOnly.length === 0) {
    checks.push({ level: "info", text: "Keep-only with no parameters strips the whole query string." });
  }

  const others = base.hosts
    .map((rule, index) => ({ rule, index }))
    .filter(
      ({ rule, index }) =>
        index !== editIndex &&
        rule.hosts.some((a) => draft.hosts.some((b) => hostMatches(a, b) || hostMatches(b, a))),
    );
  for (const { rule } of others) {
    checks.push({
      level: "info",
      text: `"${label(rule)}" also covers ${rule.hosts.filter((a) => draft.hosts.some((b) => hostMatches(a, b) || hostMatches(b, a))).join(", ")}. Both rules apply where they overlap.`,
    });
  }

  if (example) {
    const hostname = example.hostname.toLowerCase();
    if (draft.hosts.length && !draft.hosts.some((d) => hostMatches(hostname, d))) {
      checks.push({ level: "warn", text: `None of the hosts match the example link (${hostname}).` });
    }
    if (draft.pathMatch && regexError(draft.pathMatch) === null && !new RegExp(draft.pathMatch).test(example.pathname)) {
      checks.push({ level: "warn", text: `The path pattern does not match the example path (${example.pathname}).` });
    }
    // Only the first matching rule's keepOnly is used, and it overrides every remove list.
    const ourIndex = editIndex ?? base.hosts.length;
    const firstKeepOnly = matchingRules(base.hosts, example, editIndex).find(
      ({ rule, index }) => rule.keepOnly && (draft.mode !== "keepOnly" || index < ourIndex),
    );
    if (firstKeepOnly) {
      checks.push({
        level: "warn",
        text:
          draft.mode === "keepOnly"
            ? `"${label(firstKeepOnly.rule)}" comes first and has its own keep-only list, so this one is ignored for the example link.`
            : `"${label(firstKeepOnly.rule)}" uses keep-only on the example link, which overrides this rule's remove list.`,
      });
    }
    draft.pathReplace.forEach((p, i) => {
      if (p.pattern && regexError(p.pattern) === null && !new RegExp(p.pattern).test(example.pathname)) {
        checks.push({ level: "info", text: `Path rewrite ${i + 1} does not change the example path.` });
      }
    });
  }
  return checks;
}

/** Run cleanUrl without letting a bad regex take down the page. */
export function tryClean(url: string, rules: Rules): ReturnType<typeof cleanUrl> | { error: string } {
  try {
    return cleanUrl(url, rules);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

// ---------------------------------------------------------------------------
// Output formatting

const WIDTH = 80;
const str = (s: string) => JSON.stringify(s);

/** A string array, inline when it fits, otherwise packed onto wrapped lines. */
function formatStringArray(items: string[], indent: number, lead: string): string {
  const inline = `[${items.map(str).join(", ")}]`;
  if (indent + lead.length + inline.length + 1 <= WIDTH) return inline;
  const pad = " ".repeat(indent + 2);
  const lines: string[] = [];
  let line = "";
  items.forEach((item, i) => {
    const piece = str(item) + (i < items.length - 1 ? "," : "");
    if (line && pad.length + line.length + 1 + piece.length > WIDTH) {
      lines.push(pad + line);
      line = piece;
    } else {
      line = line ? `${line} ${piece}` : piece;
    }
  });
  if (line) lines.push(pad + line);
  return `[\n${lines.join("\n")}\n${" ".repeat(indent)}]`;
}

/** A host rule in the hand-formatted style of rules.json, indented as an element of "hosts". */
export function formatRule(rule: HostRule, indent = 4): string {
  const inner = indent + 2;
  const pad = " ".repeat(inner);
  const lines: string[] = [];
  for (const [k, v] of Object.entries(rule)) {
    const lead = `${str(k)}: `;
    let value: string;
    if (typeof v === "string") value = str(v);
    else if (k === "pathReplace") {
      const objs = (v as PathReplace[]).map((p) => `{ "pattern": ${str(p.pattern)}, "with": ${str(p.with)} }`);
      const inline = `[${objs.join(", ")}]`;
      value =
        inner + lead.length + inline.length + 1 <= WIDTH
          ? inline
          : `[\n${objs.map((o) => " ".repeat(inner + 2) + o).join(",\n")}\n${pad}]`;
    } else value = formatStringArray(v as string[], inner, lead);
    lines.push(pad + lead + value);
  }
  return `${" ".repeat(indent)}{\n${lines.join(",\n")}\n${" ".repeat(indent)}}`;
}

/**
 * Find the text span of each element of the top-level "hosts" array, so a
 * single rule can be swapped without reformatting the rest of the file.
 */
export function hostSpans(text: string): { start: number; end: number }[] | null {
  let depth = 0;
  let i = 0;
  let inHosts = false;
  let hostsDepth = -1;
  let elemStart = -1;
  const spans: { start: number; end: number }[] = [];
  let lastString = "";
  while (i < text.length) {
    const c = text[i]!;
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      lastString = text.slice(i + 1, j);
      i = j + 1;
      continue;
    }
    if (c === "{" || c === "[") {
      if (!inHosts && c === "[" && depth === 1 && lastString === "hosts") {
        inHosts = true;
        hostsDepth = depth + 1;
      } else if (inHosts && depth === hostsDepth && c === "{") {
        elemStart = i;
      }
      depth++;
    } else if (c === "}" || c === "]") {
      depth--;
      if (inHosts && depth === hostsDepth && c === "}" && elemStart >= 0) {
        spans.push({ start: elemStart, end: i + 1 });
        elemStart = -1;
      } else if (inHosts && depth === hostsDepth - 1) {
        return spans;
      }
    }
    i++;
  }
  return null;
}

/** rules.json with the rule appended or replaced, leaving every other byte as it was. */
export function spliceRule(fileText: string, rule: HostRule, editIndex: number | null): string {
  const spans = hostSpans(fileText);
  const ruleText = formatRule(rule).trimStart();
  if (!spans) throw new Error("Could not find the hosts array in rules.json");
  if (editIndex !== null) {
    const span = spans[editIndex];
    if (!span) throw new Error(`No rule at index ${editIndex}`);
    return fileText.slice(0, span.start) + ruleText + fileText.slice(span.end);
  }
  const last = spans[spans.length - 1];
  if (!last) throw new Error("Appending to an empty hosts array is not supported");
  return fileText.slice(0, last.end) + ",\n    " + ruleText + fileText.slice(last.end);
}

/** A test case for test/clean.test.ts, laid out the way Prettier would at width 100. */
export function formatTestCase(name: string, input: string, output: string): string {
  const W = 100;
  const i = str(input);
  const o = str(output);
  let body: string;
  if (`    expect(clean(${i})).toBe(${o});`.length <= W) {
    body = `    expect(clean(${i})).toBe(${o});`;
  } else if (`    expect(clean(${i})).toBe(`.length <= W && `      ${o},`.length <= W) {
    body = `    expect(clean(${i})).toBe(\n      ${o},\n    );`;
  } else if (`      clean(${i}),`.length <= W && `    ).toBe(${o});`.length <= W) {
    body = `    expect(\n      clean(${i}),\n    ).toBe(${o});`;
  } else {
    body = `    expect(\n      clean(\n        ${i},\n      ),\n    ).toBe(${o});`;
  }
  return `  it(${str(name)}, () => {\n${body}\n  });`;
}
