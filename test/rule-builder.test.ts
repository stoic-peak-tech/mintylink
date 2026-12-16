import { describe, expect, it } from "vitest";
import { cleanUrl, type Rules } from "../src/core/clean";
import rulesText from "../src/core/rules.json?raw";
import {
  buildRules,
  checkDraft,
  defaultPrefix,
  draftToRule,
  emptyDraft,
  formatRule,
  formatTestCase,
  hostCandidates,
  hostSpans,
  parseExample,
  parseParams,
  pathRegexFromSegments,
  ruleToDraft,
  spliceRule,
} from "../tools/rule-builder/logic";

const rules = JSON.parse(rulesText) as Rules;

describe("rule builder: reading the example", () => {
  it("decodes and lowercases keys like cleanUrl does", () => {
    const url = parseExample("https://x.com/a?UTM_Source=a%20b&flag&q=1+2")!;
    expect(parseParams(url)).toEqual([
      { rawKey: "UTM_Source", key: "utm_source", value: "a b" },
      { rawKey: "flag", key: "flag", value: "" },
      { rawKey: "q", key: "q", value: "1 2" },
    ]);
  });

  it("rejects non-web links", () => {
    expect(parseExample("mailto:a@b.com")).toBeNull();
    expect(parseExample("nope")).toBeNull();
  });

  it("suggests domains from most to least specific", () => {
    expect(hostCandidates("www.shop.example.co.uk")).toEqual([
      "www.shop.example.co.uk",
      "shop.example.co.uk",
      "example.co.uk",
      "co.uk",
    ]);
  });

  it("guesses a sensible prefix", () => {
    expect(defaultPrefix("utm_source")).toBe("utm_");
    expect(defaultPrefix("__cft__[0]")).toBe("__cft__");
    expect(defaultPrefix("fbclid")).toBe("fbclid");
  });

  it("builds path patterns from segments", () => {
    const segs = ["Some-Product", "dp", "B0ABC", "ref=x"];
    expect(pathRegexFromSegments(segs, [1], false)).toBe("/dp(/|$)");
    expect(pathRegexFromSegments(segs, [1], true)).toBe("^/[^/]+/dp(/|$)");
    expect(pathRegexFromSegments(segs, [1, 3], false)).toBe("/dp/[^/]+/ref=x(/|$)");
    expect(pathRegexFromSegments(segs, [], false)).toBe("");
    expect(new RegExp(pathRegexFromSegments(segs, [1], false)).test("/x/dp/B0")).toBe(true);
    expect(new RegExp(pathRegexFromSegments(segs, [1], false)).test("/x/dpx/B0")).toBe(false);
  });
});

describe("rule builder: drafts", () => {
  it("round-trips every existing rule", () => {
    for (const r of rules.hosts) expect(draftToRule(ruleToDraft(r))).toEqual(r);
  });

  it("produces a rule that cleanUrl applies", () => {
    const d = { ...emptyDraft(), name: "Example", hosts: ["example.org"], remove: ["ref_"] };
    const out = cleanUrl("https://www.example.org/p?ref_=1&id=2", buildRules(rules, draftToRule(d), null));
    expect(out.url).toBe("https://www.example.org/p?id=2");
  });

  it("flags bad regexes, capitals and unmatched hosts", () => {
    const d = {
      ...emptyDraft(),
      hosts: ["example.org"],
      pathMatch: "(",
      remove: ["Ref"],
    };
    const levels = checkDraft(d, rules, null, parseExample("https://other.net/")).map(
      (c) => c.level + ": " + c.text.slice(0, 20),
    );
    expect(levels.filter((l) => l.startsWith("error")).length).toBe(2);
    expect(levels.some((l) => l.includes("None of the hosts"))).toBe(true);
  });

  it("warns when another rule's keepOnly overrides the draft", () => {
    const d = { ...emptyDraft(), hosts: ["amazon.com"], remove: ["foo"] };
    const checks = checkDraft(d, rules, null, parseExample("https://www.amazon.com/x/dp/B0?foo=1"));
    expect(checks.some((c) => c.level === "warn" && c.text.includes("keep-only"))).toBe(true);
  });
});

describe("rule builder: output", () => {
  it("finds every rule in rules.json", () => {
    const spans = hostSpans(rulesText)!;
    expect(spans.length).toBe(rules.hosts.length);
    spans.forEach((s, i) => expect(JSON.parse(rulesText.slice(s.start, s.end))).toEqual(rules.hosts[i]));
  });

  it("formats rules close to the hand-written style", () => {
    const spans = hostSpans(rulesText)!;
    const same = spans.filter((s, i) => formatRule(rules.hosts[i]!).trimStart() === rulesText.slice(s.start, s.end));
    // Short rules match exactly; long wrapped lists may break lines differently.
    expect(same.length).toBeGreaterThanOrEqual(rules.hosts.length - 3);
  });

  it("appends a rule without touching the rest of the file", () => {
    const rule = { name: "Example", hosts: ["example.org"], remove: ["ref_"] };
    const out = spliceRule(rulesText, rule, null);
    expect(JSON.parse(out)).toEqual({ ...rules, hosts: [...rules.hosts, rule] });
    expect(out.startsWith(rulesText.slice(0, hostSpans(rulesText)!.at(-1)!.end))).toBe(true);
  });

  it("replaces a rule in place", () => {
    const rule = { name: "YouTube", hosts: ["youtube.com", "youtu.be"], remove: ["si"] };
    const out = spliceRule(rulesText, rule, 0);
    expect(JSON.parse(out).hosts[0]).toEqual(rule);
    expect(JSON.parse(out).hosts.slice(1)).toEqual(rules.hosts.slice(1));
  });

  it("lays out test cases like the existing ones", () => {
    expect(formatTestCase("Short", "https://a.com/?si=1", "https://a.com/")).toBe(
      '  it("Short", () => {\n    expect(clean("https://a.com/?si=1")).toBe("https://a.com/");\n  });',
    );
    const t = formatTestCase(
      "Spotify",
      "https://open.spotify.com/track/1hhZ?si=abc&utm_source=copy-link",
      "https://open.spotify.com/track/1hhZ",
    );
    expect(t).toContain('toBe(\n      "https://open.spotify.com/track/1hhZ",\n    );');
  });
});
