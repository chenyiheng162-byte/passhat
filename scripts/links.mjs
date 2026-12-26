// Checks that links into this repository point at paths that exist: GitHub blob/tree URLs for
// chenyiheng162-byte/passhat in the README and the web app, and relative Markdown links in the README.
// A renamed file should fail `npm test` (which CI runs), not a reader's click. No network needed:
// a blob/tree path exists on GitHub exactly when it exists in this checkout.
const REPO_LINK = /https:\/\/github\.com\/chenyiheng162-byte\/passhat\/(?:blob|tree)\/[^/\s)"'<>]+\/([^\s)"'<>#]+)/g;
const RELATIVE_LINK = /\]\((?!https?:\/\/|#|mailto:)([^)\s#]+)(?:#[^)\s]*)?\)/g;

const clean = (path) => decodeURIComponent(path).replace(/[.,;:]+$/, '');

/** Repository paths named by GitHub blob/tree URLs in `text`. */
export function repoLinkPaths(text) {
  return [...text.matchAll(REPO_LINK)].map((m) => clean(m[1]));
}

/** Relative Markdown link targets in `text` (anchors stripped). */
export function relativeLinkPaths(text) {
  return [...text.matchAll(RELATIVE_LINK)].map((m) => clean(m[1]));
}

/**
 * `sources` is [{ name, text, relativeBase }] where relativeBase is the directory (from the repo root,
 * '' for the root) that relative Markdown links resolve against, or undefined to skip relative links.
 * `exists(path)` answers for a repo-relative path. Returns one string per missing target.
 */
export function missingLinks(sources, exists) {
  const missing = [];
  for (const { name, text, relativeBase } of sources) {
    for (const path of repoLinkPaths(text)) {
      if (!exists(path)) missing.push(`${name}: github link to missing path ${path}`);
    }
    if (relativeBase !== undefined) {
      for (const path of relativeLinkPaths(text)) {
        const resolved = relativeBase ? `${relativeBase}/${path}` : path;
        if (!exists(resolved)) missing.push(`${name}: relative link to missing path ${path}`);
      }
    }
  }
  return missing;
}
