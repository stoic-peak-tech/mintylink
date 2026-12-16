import { describe, expect, it } from "vitest";
import { cleanUrl } from "../src/core/clean";

const clean = (u: string) => cleanUrl(u).url;

describe("generic tracking parameters", () => {
  it("removes utm_* and keeps real parameters", () => {
    expect(clean("https://example.com/post?utm_source=x&utm_medium=y&id=5")).toBe(
      "https://example.com/post?id=5",
    );
  });

  it("removes fbclid and keeps the fragment", () => {
    expect(clean("https://example.com/a?fbclid=abc#section")).toBe(
      "https://example.com/a#section",
    );
  });

  it("matches parameter names case-insensitively", () => {
    expect(clean("https://example.com/?UTM_Source=x&FBCLID=1")).toBe("https://example.com/");
  });

  it("preserves the encoding of parameters it keeps", () => {
    expect(clean("https://example.com/s?q=a%20b%26c&utm_campaign=z")).toBe(
      "https://example.com/s?q=a%20b%26c",
    );
  });

  it("returns the input untouched when nothing needs removing", () => {
    const r = cleanUrl("https://example.com");
    expect(r.changed).toBe(false);
    expect(r.url).toBe("https://example.com");
  });

  it("does not touch ?ref= on GitHub, where it is a real branch parameter", () => {
    expect(clean("https://github.com/o/r/tree/x?ref=main&utm_source=t")).toBe(
      "https://github.com/o/r/tree/x?ref=main",
    );
  });
});

describe("site rules", () => {
  it("YouTube: drops si, keeps v and t", () => {
    expect(clean("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s&si=abc123")).toBe(
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
    );
  });

  it("youtu.be: drops si, keeps t", () => {
    expect(clean("https://youtu.be/dQw4w9WgXcQ?si=abc&t=10")).toBe(
      "https://youtu.be/dQw4w9WgXcQ?t=10",
    );
  });

  it("Spotify", () => {
    expect(clean("https://open.spotify.com/track/1hhZ?si=abc&utm_source=copy-link")).toBe(
      "https://open.spotify.com/track/1hhZ",
    );
  });

  it("X / Twitter: drops s and t", () => {
    expect(clean("https://x.com/user/status/123?s=20&t=abc")).toBe(
      "https://x.com/user/status/123",
    );
  });

  it("LinkedIn", () => {
    expect(
      clean("https://www.linkedin.com/posts/abc?utm_source=share&utm_medium=member_desktop&rcm=ACoAAA"),
    ).toBe("https://www.linkedin.com/posts/abc");
  });

  it("Medium: drops source but keeps the sk friend-link token", () => {
    expect(clean("https://medium.com/@a/post-123?source=rss-1&sk=abcdef")).toBe(
      "https://medium.com/@a/post-123?sk=abcdef",
    );
  });

  it("Amazon product page: strips parameters and the /ref= path segment", () => {
    expect(
      clean(
        "https://www.amazon.com/Some-Product/dp/B0ABC12345/ref=sr_1_1?crid=XYZ&keywords=foo&qid=1&sr=1-1",
      ),
    ).toBe("https://www.amazon.com/Some-Product/dp/B0ABC12345");
  });

  it("Amazon search page: keeps the search term", () => {
    expect(clean("https://www.amazon.com/s?k=usb+cable&utm_source=x")).toBe(
      "https://www.amazon.com/s?k=usb+cable",
    );
  });
});

describe("broken rules", () => {
  it("skips a rule with an invalid regex and still applies the others", () => {
    const rules = {
      global: ["fbclid"],
      globalPrefixes: ["utm_"],
      hosts: [
        { hosts: ["example.com"], pathMatch: "([", remove: ["a"] },
        { hosts: ["example.com"], remove: ["b"], pathReplace: [{ pattern: "(", with: "" }] },
      ],
    };
    expect(cleanUrl("https://example.com/p?a=1&b=2&fbclid=3", rules).url).toBe(
      "https://example.com/p?a=1",
    );
  });
});

describe("result details", () => {
  it("reports what was removed", () => {
    const r = cleanUrl("https://example.com/?utm_source=news&id=1&fbclid=zzz");
    expect(r.changed).toBe(true);
    expect(r.removed).toEqual([
      { key: "utm_source", value: "news" },
      { key: "fbclid", value: "zzz" },
    ]);
  });

  it("flags non-web input as invalid and returns it unchanged", () => {
    for (const s of ["not a url", "mailto:a@b.com", "javascript:alert(1)"]) {
      const r = cleanUrl(s);
      expect(r.valid).toBe(false);
      expect(r.url).toBe(s);
    }
  });
});
