import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Build-time index of the repository's own documentation for /docs: titles,
 * categories, last commit dates, word counts, the verified stages and how
 * many OpenAPI paths the API guide describes. Contents load lazily from the
 * files themselves (import.meta.glob), so nothing here is invented.
 */
export const DOCS = [
  ["README.md", "Protocol Overview", "Guide"],
  ["docs/README.md", "Documentation Index", "Guide"],
  ["docs/operations/README.md", "Operations Guide", "Guide"],
  ["docs/operations/configuration.md", "Configuration Guide", "Guide"],
  ["docs/operations/environment.md", "Development Environment", "Guide"],
  ["docs/operations/preprod.md", "Preprod Deployment", "Guide"],
  ["docs/operations/direct-exit.md", "Direct Exit Guide", "Guide"],
  ["docs/operations/fixtures.md", "Reproducible Fixtures", "Guide"],
  ["docs/architecture/README.md", "Architecture", "Technical"],
  ["spec/PROTOCOL_SPEC.md", "Protocol Specification v1", "Technical"],
  ["spec/PRODUCT_SPEC.md", "Product Scope", "Technical"],
  ["MCP.md", "Master Specification", "Technical"],
  ["spec/ECONOMICS.md", "Economic Calculator", "Technical"],
  ["spec/TRANSACTION_KERNEL.md", "Transaction Kernel", "Technical"],
  ["spec/LIBRARY_INTEGRATION.md", "Integration Guide", "Technical"],
  ["spec/COMPATIBILITY.md", "Compatibility", "Technical"],
  ["docs/operations/indexer.md", "Chain Indexer", "Technical"],
  ["spec/README.md", "Specification Index", "Technical"],
  ["docs/api/README.md", "Read API Reference", "API"],
  ["spec/REPAYMENT_CLI.md", "Exit CLI Reference", "API"],
  ["spec/THREAT_MODEL.md", "Threat Model", "Compliance"],
  ["docs/limitations/README.md", "Limitations and Risks", "Compliance"],
  ["docs/provenance/README.md", "Provenance", "Compliance"],
  ["docs/operations/quality.md", "Quality and Scans", "Compliance"],
  ["spec/DECISIONS.md", "Engineering Decisions", "Governance"],
  ["spec/RELEASE.md", "Release Process", "Governance"],
];

function git(root, args) {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

export function buildIndex(root) {
  const docs = DOCS.map(([path, title, category]) => {
    const text = readFileSync(join(root, path), "utf8");
    const committed = git(root, ["log", "-1", "--format=%cI", "--", path]);
    // A file changed since its last commit is dated by its working copy.
    const dirty = git(root, ["status", "--porcelain", "--", path]) !== "";
    const updated =
      !committed || dirty
        ? statSync(join(root, path)).mtime.toISOString()
        : committed;
    return {
      id: path.replace(/\.md$/, "").replace(/\/README$/, "").toLowerCase(),
      path,
      title,
      category,
      updated,
      words: text.split(/\s+/).filter(Boolean).length,
    };
  });
  // The latest commits of the repository (empty outside a git checkout).
  const commits = git(root, ["log", "-8", "--no-merges", "--format=%h%x09%s"])
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [commit, ...subject] = line.split("\t");
      return { commit, subject: subject.join("\t") };
    });
  const openapi = JSON.parse(
    readFileSync(join(root, "docs/api/openapi.json"), "utf8"),
  );
  const guide = readFileSync(join(root, "docs/api/README.md"), "utf8");
  const paths = Object.keys(openapi.paths ?? {});
  const described = paths.filter((p) => guide.includes(p)).length;
  return {
    docs,
    commits,
    api: { paths: paths.length, described },
  };
}

/** Where the documents are served: plain files, never part of the JS bundle. */
export const DOCS_BASE = "/docs-files/";

/**
 * Vite plugin: `virtual:docs-index` is the index above, built per build. The
 * listed documents are published as static Markdown files under DOCS_BASE
 * (emitted at build, served from the checkout in development), so their
 * prose never enters the code bundle.
 */
export function docsIndex(root) {
  const id = "virtual:docs-index";
  const allowed = new Set(DOCS.map(([path]) => path));
  return {
    name: "shield-docs-index",
    resolveId: (source) => (source === id ? `\0${id}` : null),
    load: (resolved) =>
      resolved === `\0${id}`
        ? `export default ${JSON.stringify(buildIndex(root))};`
        : null,
    configureServer(server) {
      server.middlewares.use(DOCS_BASE, (req, res, next) => {
        const path = decodeURIComponent((req.url ?? "").replace(/^\//, "").split("?")[0]);
        if (!allowed.has(path)) return next();
        res.setHeader("Content-Type", "text/markdown; charset=utf-8");
        res.end(readFileSync(join(root, path)));
      });
    },
    generateBundle() {
      for (const path of allowed)
        this.emitFile({
          type: "asset",
          fileName: `${DOCS_BASE.slice(1)}${path}`,
          source: readFileSync(join(root, path), "utf8"),
        });
    },
  };
}
