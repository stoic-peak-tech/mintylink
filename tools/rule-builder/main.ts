import RULES_TEXT from "virtual:rules-text";
import type { HostRule, Rules } from "../../src/core/clean";
import {
  buildRules,
  checkDraft,
  defaultHost,
  defaultPrefix,
  draftToRule,
  emptyDraft,
  existingRemovalReason,
  formatRule,
  formatTestCase,
  hostCandidates,
  matchingRules,
  parseExample,
  parseParams,
  pathRegexFromSegments,
  pathSegments,
  regexError,
  ruleToDraft,
  spliceRule,
  tryClean,
  type Check,
  type Draft,
  type Mode,
} from "./logic";

// RULES_TEXT is the file's exact text (not parsed JSON) so splicing can keep its formatting.
const BASE = JSON.parse(RULES_TEXT) as Rules;

type Output = "rule" | "file" | "test";

interface State {
  url: string;
  /** Index into BASE.hosts of the rule being edited, or null for a new rule. */
  editIndex: number | null;
  draft: Draft;
  selectedSegments: number[];
  anchored: boolean;
  out: Output;
}

const STORAGE_KEY = "mintylink-rule-builder";

function freshState(): State {
  return { url: "", editIndex: null, draft: emptyDraft(), selectedSegments: [], anchored: false, out: "rule" };
}

function loadState(): State {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const s = { ...freshState(), ...(JSON.parse(saved) as Partial<State>) };
      if (s.editIndex !== null && !BASE.hosts[s.editIndex]) s.editIndex = null;
      return s;
    }
  } catch {
    // Storage unavailable or corrupt: start fresh.
  }
  return freshState();
}

function saveState(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Not essential.
  }
}

let state = loadState();

// ---------------------------------------------------------------------------
// DOM helpers

type Child = Node | string | null | undefined | false;

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
    else if (k === "class") el.className = String(v);
    else if (k === "value" || k === "checked" || k === "disabled" || k === "title") {
      (el as unknown as Record<string, unknown>)[k] = v;
    } else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function fill(el: HTMLElement, ...children: Child[]): void {
  el.replaceChildren(...children.filter((c): c is Node | string => !!c));
}

const ruleLabel = (r: HostRule) => r.name ?? r.hosts.join(", ");
const uniq = <T>(xs: T[]) => [...new Set(xs)];
const without = <T>(xs: T[], x: T) => xs.filter((y) => y !== x);

// ---------------------------------------------------------------------------
// Derived values

function example(): URL | null {
  return state.url.trim() ? parseExample(state.url) : null;
}

/** Example parameters, one per key, with whether they are already removed without the draft. */
function exampleParams(url: URL) {
  const others = matchingRules(BASE.hosts, url, state.editIndex).map((m) => m.rule);
  const seen = new Set<string>();
  return parseParams(url)
    .filter((p) => (seen.has(p.key) ? false : (seen.add(p.key), true)))
    .map((p) => ({
      ...p,
      // Keep-only overrides the global lists, so nothing is locked in that mode.
      lockedBy: state.draft.mode === "remove" ? existingRemovalReason(p.key, BASE, others) : null,
    }));
}

// ---------------------------------------------------------------------------
// Rendering

function renderAll(): void {
  renderStart();
  renderExisting();
  renderHosts();
  renderSegments();
  renderMode();
  renderParams();
  renderRewrites();
  renderResults();
}

function syncInputs(): void {
  $<HTMLTextAreaElement>("url").value = state.url;
  $<HTMLInputElement>("name").value = state.draft.name;
  $<HTMLInputElement>("pathMatch").value = state.draft.pathMatch;
  $<HTMLInputElement>("anchored").checked = state.anchored;
}

function renderStart(): void {
  const sel = $<HTMLSelectElement>("start");
  fill(
    sel,
    h("option", { value: "new" }, "New rule"),
    h(
      "optgroup",
      { label: "Edit an existing rule" },
      ...BASE.hosts.map((r, i) => h("option", { value: String(i) }, ruleLabel(r))),
    ),
  );
  sel.value = state.editIndex === null ? "new" : String(state.editIndex);
}

function renderExisting(): void {
  const box = $("existing");
  const url = example();
  const matches = url && state.editIndex === null ? matchingRules(BASE.hosts, url) : [];
  box.hidden = matches.length === 0;
  if (!matches.length) return;
  fill(
    box,
    "Already applies to this link: ",
    ...matches.flatMap((m, i) => [
      i > 0 ? ", " : null,
      h("button", { type: "button", class: "link", onclick: () => startFrom(m.index) }, `edit "${ruleLabel(m.rule)}"`),
    ]),
    ". Or keep going to add a separate rule.",
  );
}

function renderHosts(): void {
  const url = example();
  const d = state.draft;
  const candidates = url ? hostCandidates(url.hostname).filter((c) => !d.hosts.includes(c)) : [];
  fill(
    $("hostCandidates"),
    candidates.length ? h("span", { class: "chip-label" }, "Suggestions:") : null,
    ...candidates.map((c) =>
      h(
        "button",
        {
          type: "button",
          class: "chip",
          title: `Match ${c} and its subdomains`,
          onclick: () => {
            d.hosts = uniq([...d.hosts, c]);
            update();
          },
        },
        "+ " + c,
      ),
    ),
  );
  fill(
    $("hosts"),
    ...d.hosts.map((host) =>
      h(
        "span",
        { class: "chip on mono" },
        host,
        h(
          "button",
          {
            type: "button",
            class: "x",
            "aria-label": `Remove ${host}`,
            onclick: () => {
              d.hosts = without(d.hosts, host);
              update();
            },
          },
          "×",
        ),
      ),
    ),
  );
}

function renderSegments(): void {
  const url = example();
  const segs = url ? pathSegments(url) : [];
  fill(
    $("segments"),
    ...segs.flatMap((seg, i) => [
      h("span", { class: "chip-label" }, "/"),
      h(
        "button",
        {
          type: "button",
          class: "chip" + (state.selectedSegments.includes(i) ? " on" : ""),
          "aria-pressed": String(state.selectedSegments.includes(i)),
          onclick: () => {
            state.selectedSegments = state.selectedSegments.includes(i)
              ? without(state.selectedSegments, i)
              : [...state.selectedSegments, i];
            applySegments();
          },
        },
        seg,
      ),
    ]),
  );
  renderPathStatus();
}

function renderPathStatus(): void {
  const pill = $("pathStatus");
  const input = $<HTMLInputElement>("pathMatch");
  const pm = state.draft.pathMatch;
  const url = example();
  const err = pm ? regexError(pm) : null;
  input.classList.toggle("bad", !!err);
  if (!pm) {
    pill.textContent = "";
  } else if (err) {
    pill.className = "pill bad";
    pill.textContent = "invalid regex";
  } else if (url) {
    const ok = new RegExp(pm).test(url.pathname);
    pill.className = "pill " + (ok ? "ok" : "bad");
    pill.textContent = ok ? "matches example" : "no match";
  } else pill.textContent = "";
}

function applySegments(): void {
  const url = example();
  if (!url) return;
  state.draft.pathMatch = pathRegexFromSegments(pathSegments(url), state.selectedSegments, state.anchored);
  $<HTMLInputElement>("pathMatch").value = state.draft.pathMatch;
  update();
}

function renderMode(): void {
  document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((b) => {
    b.setAttribute("aria-checked", String(b.dataset.mode === state.draft.mode));
  });
  $("modeHelp").textContent =
    state.draft.mode === "remove"
      ? "Pick what to strip. Anything not listed is kept, so unknown parameters stay safe."
      : "Everything is stripped except what you keep, including parameters you have never seen. Good for sites with lots of junk; this also overrides the global lists.";
}

function renderParams(): void {
  const url = example();
  const box = $("params");
  const d = state.draft;
  if (!url) {
    fill(box, h("p", { class: "empty" }, "Paste an example link to see its parameters."));
  } else {
    const params = exampleParams(url);
    if (!params.length) {
      fill(box, h("p", { class: "empty" }, "This link has no query parameters."));
    } else {
      fill(
        box,
        h(
          "table",
          {},
          h("thead", {}, h("tr", {}, h("th", {}, "Parameter"), h("th", {}, "Value"), h("th", {}, ""))),
          h("tbody", {}, ...params.map((p) => (d.mode === "remove" ? removeRow(p) : keepRow(p)))),
        ),
      );
    }
  }
  renderExtra(url);
}

type Param = ReturnType<typeof exampleParams>[number];

function actionButtons<T extends string>(
  options: { value: T; label: string }[],
  current: T,
  onPick: (v: T) => void,
): HTMLElement {
  return h(
    "span",
    { class: "seg small", role: "radiogroup" },
    ...options.map((o) =>
      h(
        "button",
        { type: "button", role: "radio", "aria-checked": String(o.value === current), onclick: () => onPick(o.value) },
        o.label,
      ),
    ),
  );
}

function removeRow(p: Param): HTMLElement {
  const d = state.draft;
  const prefix = d.removePrefixes.find((x) => p.key.startsWith(x));
  const action: "keep" | "remove" | "prefix" = d.remove.includes(p.key) ? "remove" : prefix ? "prefix" : "keep";
  const gone = !!p.lockedBy || action !== "keep";

  let cell: HTMLElement;
  if (p.lockedBy) {
    cell = h("span", { class: "locked" }, `already removed by ${p.lockedBy}`);
  } else {
    const prefixInput =
      action === "prefix" && prefix !== undefined
        ? h("input", {
            type: "text",
            class: "mono prefix-input",
            value: prefix,
            "aria-label": `Prefix for ${p.key}`,
            "data-prev": prefix,
            oninput: (e: Event) => {
              const el = e.target as HTMLInputElement;
              const next = el.value.toLowerCase().replace(/\*$/, "");
              const prev = el.dataset.prev ?? "";
              d.removePrefixes = uniq(d.removePrefixes.map((x) => (x === prev ? next : x)).filter(Boolean));
              el.dataset.prev = next;
              renderResults();
            },
            onchange: () => update(),
          })
        : null;
    cell = h(
      "span",
      {},
      actionButtons(
        [
          { value: "keep", label: "Keep" },
          { value: "remove", label: "Remove" },
          { value: "prefix", label: `${defaultPrefix(p.key) === p.key ? p.key : defaultPrefix(p.key)}*` },
        ],
        action,
        (v) => setRemoveAction(p.key, v),
      ),
      prefixInput,
    );
  }
  return h(
    "tr",
    { class: gone ? "gone" : "" },
    h("td", { class: "key mono" }, p.key),
    h("td", { class: "val mono", title: p.value }, p.value || "—"),
    h("td", { class: "act" }, cell),
  );
}

function setRemoveAction(key: string, action: "keep" | "remove" | "prefix"): void {
  const d = state.draft;
  d.remove = without(d.remove, key);
  d.removePrefixes = d.removePrefixes.filter((x) => !key.startsWith(x));
  if (action === "remove") d.remove.push(key);
  if (action === "prefix") d.removePrefixes.push(defaultPrefix(key));
  update();
}

function keepRow(p: Param): HTMLElement {
  const d = state.draft;
  const kept = d.keepOnly.includes(p.key);
  return h(
    "tr",
    { class: kept ? "" : "gone" },
    h("td", { class: "key mono" }, p.key),
    h("td", { class: "val mono", title: p.value }, p.value || "—"),
    h(
      "td",
      { class: "act" },
      actionButtons(
        [
          { value: "keep", label: "Keep" },
          { value: "drop", label: "Strip" },
        ],
        kept ? "keep" : "drop",
        (v) => {
          d.keepOnly = v === "keep" ? uniq([...d.keepOnly, p.key]) : without(d.keepOnly, p.key);
          update();
        },
      ),
    ),
  );
}

/** Entries in the draft that no row of the example shows. */
function renderExtra(url: URL | null): void {
  const d = state.draft;
  const shown = url ? exampleParams(url).filter((p) => !p.lockedBy).map((p) => p.key) : [];
  const chips: HTMLElement[] = [];
  const chip = (text: string, onRemove: () => void, cls = "") =>
    h(
      "span",
      { class: "chip " + cls },
      text,
      h("button", { type: "button", class: "x", "aria-label": `Remove ${text}`, onclick: onRemove }, "×"),
    );

  if (d.mode === "remove") {
    for (const k of d.remove.filter((k) => !shown.includes(k))) {
      chips.push(chip(k, () => ((d.remove = without(d.remove, k)), update()), "remove"));
    }
    for (const p of d.removePrefixes.filter((p) => !shown.some((k) => k.startsWith(p)))) {
      chips.push(chip(p + "*", () => ((d.removePrefixes = without(d.removePrefixes, p)), update()), "remove"));
    }
    $("extraLabel").textContent = "Also remove (not in the example)";
    $<HTMLInputElement>("extraInput").placeholder = "parameter, or prefix ending in *";
  } else {
    for (const k of d.keepOnly.filter((k) => !shown.includes(k))) {
      chips.push(chip(k, () => ((d.keepOnly = without(d.keepOnly, k)), update()), "on"));
    }
    $("extraLabel").textContent = "Also keep (not in the example)";
    $<HTMLInputElement>("extraInput").placeholder = "parameter to keep";
  }
  fill($("extra"), ...chips);
}

function renderRewrites(): void {
  const d = state.draft;
  fill(
    $("rewrites"),
    ...d.pathReplace.map((rep, i) => {
      const err = rep.pattern ? regexError(rep.pattern) : null;
      return h(
        "div",
        { class: "rewrite" },
        h("input", {
          type: "text",
          class: "mono" + (err ? " bad" : ""),
          placeholder: "pattern, e.g. /ref=[^/]*$",
          value: rep.pattern,
          "aria-label": `Rewrite ${i + 1} pattern`,
          oninput: (e: Event) => {
            const el = e.target as HTMLInputElement;
            rep.pattern = el.value;
            el.classList.toggle("bad", !!(el.value && regexError(el.value)));
            renderResults();
          },
        }),
        h("input", {
          type: "text",
          class: "mono",
          placeholder: "replace with (often empty)",
          value: rep.with,
          "aria-label": `Rewrite ${i + 1} replacement`,
          oninput: (e: Event) => {
            rep.with = (e.target as HTMLInputElement).value;
            renderResults();
          },
        }),
        h(
          "button",
          {
            type: "button",
            onclick: () => {
              d.pathReplace.splice(i, 1);
              update();
            },
          },
          "Remove",
        ),
      );
    }),
  );
}

/** The example URL with removed parameters struck through. */
function markedUrl(url: URL, removedKeys: Set<string>, newKeys: Set<string>): HTMLElement {
  const parts = parseParams(url);
  const raw = url.search.slice(1).split("&").filter((s) => s !== "");
  const nodes: Child[] = [url.origin + url.pathname];
  raw.forEach((part, i) => {
    nodes.push(i === 0 ? "?" : "&");
    const key = parts[i]?.key ?? "";
    nodes.push(removedKeys.has(key) ? h("mark", { class: newKeys.has(key) ? "new" : "" }, part) : part);
  });
  nodes.push(url.hash);
  return h("div", { class: "pv-url mono" }, ...nodes);
}

function renderResults(): void {
  const d = state.draft;
  const url = example();
  const rule = draftToRule(d);
  const rules = buildRules(BASE, rule, state.editIndex);
  const checks: Check[] = checkDraft(d, BASE, state.editIndex, url);
  const hasErrors = checks.some((c) => c.level === "error");

  // Preview
  const preview = $("preview");
  let finalUrl: string | null = null;
  if (!state.url.trim()) {
    fill(preview, h("p", { class: "empty" }, "Paste an example link to preview the result."));
  } else if (!url) {
    fill(preview, h("p", { class: "pv-error" }, "That is not an http(s) link."));
  } else {
    const before = tryClean(state.url, BASE);
    const after = tryClean(state.url, rules);
    if ("error" in after || "error" in before) {
      const msg = "error" in after ? after.error : (before as { error: string }).error;
      fill(preview, h("p", { class: "pv-error" }, `Cannot run the rule: ${msg}`));
    } else {
      finalUrl = after.url;
      const was = new Set(before.removed.map((r) => r.key.toLowerCase()));
      const now = new Set(after.removed.map((r) => r.key.toLowerCase()));
      const added = new Set([...now].filter((k) => !was.has(k)));
      const restored = [...was].filter((k) => !now.has(k));
      fill(
        preview,
        h("div", { class: "pv" }, h("div", { class: "pv-label" }, "Example"), markedUrl(url, now, added)),
        h(
          "div",
          { class: "pv" },
          h("div", { class: "pv-label" }, state.editIndex === null ? "With current rules" : "With the rule as it is now"),
          h("div", { class: "pv-url mono" }, before.url),
        ),
        h(
          "div",
          { class: "pv" },
          h("div", { class: "pv-label" }, "With your rule"),
          h("div", { class: "pv-url final mono" }, after.url),
        ),
        h(
          "p",
          { class: "legend" },
          `${after.removed.length} removed`,
          added.size ? `, ${added.size} of them only because of your rule (outlined)` : "",
          restored.length ? `. Kept now that were removed before: ${restored.join(", ")}` : "",
          after.url === before.url ? ". Same result as before." : ".",
        ),
      );
    }
  }

  // Checks
  fill(
    $("checks"),
    ...(checks.length
      ? checks.map((c) => h("li", { class: c.level }, c.text))
      : [h("li", { class: "ok" }, "No problems found.")]),
  );

  // Output
  document.querySelectorAll<HTMLButtonElement>("[data-out]").forEach((b) => {
    b.setAttribute("aria-selected", String(b.dataset.out === state.out));
  });
  const out = $("output");
  const help = $("outHelp");
  const editing = state.editIndex === null ? null : BASE.hosts[state.editIndex];
  let text = "";
  if (state.out === "rule") {
    text = formatRule(rule);
    help.textContent = editing
      ? `Replace the "${ruleLabel(editing)}" entry in the hosts array of src/core/rules.json.`
      : "Paste at the end of the hosts array in src/core/rules.json (add a comma after the previous entry).";
  } else if (state.out === "file") {
    try {
      text = spliceRule(RULES_TEXT, rule, state.editIndex);
      help.textContent = "The whole of src/core/rules.json with your rule in it. Every other line is unchanged.";
    } catch (e) {
      text = "";
      help.textContent = e instanceof Error ? e.message : String(e);
    }
  } else {
    const name = rule.name || rule.hosts[0] || "New site";
    if (url && finalUrl !== null) {
      text = formatTestCase(name, state.url.trim(), finalUrl);
      help.textContent = 'Add inside describe("site rules") in test/clean.test.ts, then run npm test.';
    } else {
      help.textContent = "Paste a valid example link to generate a test.";
    }
  }
  if (hasErrors && text) help.textContent = "Fix the errors under Checks first. " + help.textContent;
  out.textContent = text;
  $<HTMLButtonElement>("copy").disabled = !text || hasErrors;

  saveState();
}

/** Re-render after a change that can alter the editor's structure. */
function update(): void {
  renderAll();
}

// ---------------------------------------------------------------------------
// Actions

function startFrom(index: number | null): void {
  state.editIndex = index;
  state.selectedSegments = [];
  state.anchored = false;
  if (index === null) {
    state.draft = emptyDraft();
    const url = example();
    if (url) state.draft.hosts = [defaultHost(url.hostname)];
  } else {
    state.draft = ruleToDraft(BASE.hosts[index]!);
  }
  syncInputs();
  update();
}

function setMode(mode: Mode): void {
  const d = state.draft;
  if (mode === d.mode) return;
  const url = example();
  const params = url ? exampleParams(url) : [];
  if (mode === "keepOnly") {
    // Keep what currently survives on the example.
    d.keepOnly = params
      .filter((p) => !p.lockedBy && !d.remove.includes(p.key) && !d.removePrefixes.some((x) => p.key.startsWith(x)))
      .map((p) => p.key);
  } else {
    d.remove = params.filter((p) => !d.keepOnly.includes(p.key)).map((p) => p.key);
    d.removePrefixes = [];
  }
  d.mode = mode;
  // Recompute locks for the new mode before pruning keys the global lists already cover.
  if (mode === "remove" && url) {
    const locked = new Set(exampleParams(url).filter((p) => p.lockedBy).map((p) => p.key));
    d.remove = d.remove.filter((k) => !locked.has(k));
  }
  update();
}

async function copyOutput(): Promise<void> {
  const text = $("output").textContent ?? "";
  const btn = $<HTMLButtonElement>("copy");
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = h("textarea", { value: text });
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  btn.textContent = "Copied";
  setTimeout(() => (btn.textContent = "Copy"), 1200);
}

// ---------------------------------------------------------------------------
// Wiring

function init(): void {
  $<HTMLTextAreaElement>("url").addEventListener("input", (e) => {
    const prev = example();
    state.url = (e.target as HTMLTextAreaElement).value;
    const url = example();
    if (url && state.editIndex === null && state.draft.hosts.length === 0) {
      state.draft.hosts = [defaultHost(url.hostname)];
    }
    if (!url || !prev || url.pathname !== prev.pathname) state.selectedSegments = [];
    update();
  });

  document.querySelectorAll<HTMLButtonElement>("[data-sample]").forEach((b) => {
    b.addEventListener("click", () => {
      state.url = b.dataset.sample ?? "";
      startFrom(null);
    });
  });

  $<HTMLSelectElement>("start").addEventListener("change", (e) => {
    const v = (e.target as HTMLSelectElement).value;
    startFrom(v === "new" ? null : Number(v));
  });

  $<HTMLInputElement>("name").addEventListener("input", (e) => {
    state.draft.name = (e.target as HTMLInputElement).value;
    renderResults();
  });

  $<HTMLFormElement>("hostForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $<HTMLInputElement>("hostInput");
    const host = input.value
      .trim()
      .toLowerCase()
      .replace(/^[a-z]+:\/\//, "")
      .replace(/[/:?#].*$/, "");
    if (!host) return;
    state.draft.hosts = uniq([...state.draft.hosts, host]);
    input.value = "";
    update();
  });

  $<HTMLInputElement>("anchored").addEventListener("change", (e) => {
    state.anchored = (e.target as HTMLInputElement).checked;
    if (state.selectedSegments.length) applySegments();
  });

  $<HTMLInputElement>("pathMatch").addEventListener("input", (e) => {
    state.draft.pathMatch = (e.target as HTMLInputElement).value;
    state.selectedSegments = [];
    renderSegments();
    renderResults();
  });

  document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((b) => {
    b.addEventListener("click", () => setMode(b.dataset.mode as Mode));
  });

  $<HTMLFormElement>("extraForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $<HTMLInputElement>("extraInput");
    const raw = input.value.trim().toLowerCase();
    const d = state.draft;
    const isPrefix = raw.endsWith("*");
    const key = raw.replace(/\*+$/, "");
    const bad = !key || (isPrefix && d.mode === "keepOnly");
    input.classList.toggle("bad", bad);
    if (bad) return;
    if (d.mode === "keepOnly") d.keepOnly = uniq([...d.keepOnly, key]);
    else if (isPrefix) d.removePrefixes = uniq([...d.removePrefixes, key]);
    else d.remove = uniq([...d.remove, key]);
    input.value = "";
    update();
  });
  $<HTMLInputElement>("extraInput").addEventListener("input", (e) =>
    (e.target as HTMLInputElement).classList.remove("bad"),
  );

  $("addRewrite").addEventListener("click", () => {
    state.draft.pathReplace.push({ pattern: "", with: "" });
    update();
    const inputs = $("rewrites").querySelectorAll("input");
    (inputs[inputs.length - 2] as HTMLInputElement | undefined)?.focus();
  });

  document.querySelectorAll<HTMLButtonElement>("[data-out]").forEach((b) => {
    b.addEventListener("click", () => {
      state.out = b.dataset.out as Output;
      renderResults();
    });
  });
  $("copy").addEventListener("click", () => void copyOutput());

  $("reset").addEventListener("click", () => {
    state = freshState();
    syncInputs();
    update();
  });

  syncInputs();
  update();
}

init();
