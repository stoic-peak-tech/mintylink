/** Provided by scripts/build-rule-builder.mjs: the exact text of src/core/rules.json. */
declare module "virtual:rules-text" {
  const text: string;
  export default text;
}

/** Vite (and so vitest) imports a file's text with the ?raw suffix. */
declare module "*?raw" {
  const text: string;
  export default text;
}
