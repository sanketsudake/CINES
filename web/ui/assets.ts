// The script and its lazy dependencies must use the same offline release.
// The build adds the version to the module URL in index.html.
export const revision = new URL(import.meta.url).search;
export const rulesUrl = "/rules.wasm" + revision;
export const computerUrl = "/computer.js" + revision;
