// babel-jest with a cache key that leaves out where the checkout lives, so every worktree on this host reuses the
// same transformed files (jest.config.js points them all at one cacheDirectory). babel-jest's own key hashes absolute
// paths (rootDir, Babel's resolved options), so each fresh worktree transformed all of React Native again: about 235
// CPU-seconds cold against 86 warm.
//
// The key covers the checkout-relative path, the source, the Babel config, jest-expo's Babel options, the jest config
// with rootDir and the settings that only pick or report tests taken out, bun.lock (so a worktree on other dependency versions keeps its own entries) and this file.
// Coverage-instrumented transforms keep babel-jest's per-checkout key: istanbul embeds the absolute path in them.
//
// Both keys also cover the files babel.config.js inlines into a module (drizzle/migrations.js carries its SQL): the
// importer's own source does not change when one of them does. A specifier written with a backslash escape is not seen.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
// The plugin's own rules for which imports it inlines and which file each one reads.
const inlineImport = require("babel-plugin-inline-import/build/helper").default;

const read = (file) => {
  try {
    return fs.readFileSync(file);
  } catch {
    return "";
  }
};

const portable = (text, rootDir) => String(text).split(rootDir).join("<rootDir>");

/** Settings that say which tests run and how they report, not what a file is transformed to: `--verbose` recompiled everything. */
const TEST_SETTINGS = new Set([
  "verbose",
  "testTimeout",
  "testMatch",
  "testRegex",
  "testPathIgnorePatterns",
  "setupFiles",
  "setupFilesAfterEnv",
]);
const transforming = (name, value) => (TEST_SETTINGS.has(name) ? undefined : value);

const inlinedExtensions = (rootDir) => {
  const file = path.join(rootDir, "babel.config.js");
  if (!fs.existsSync(file)) return [];
  const { plugins = [] } = require(file)({ cache: () => {} });
  return plugins.flatMap((p) => (Array.isArray(p) && p[0] === "inline-import" ? p[1].extensions : []));
};

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Each quoted string in the source that ends in an inlined extension, with the content the plugin would put there. */
const inlinedInputs = (sourceText, sourcePath, extensions) =>
  extensions.flatMap((extension) => {
    if (!sourceText.includes(extension)) return [];
    // A lookahead, so a stray quote earlier on the line cannot swallow the one that opens a specifier.
    const quoted = new RegExp(`(?=(["'])((?:(?!\\1)[^\\\\\\n])*?${escapeRegExp(extension)})\\1)`, "g");
    return [...sourceText.matchAll(quoted)].map(([, , specifier]) => {
      try {
        return [specifier, inlineImport.getContents(specifier, sourcePath)];
      } catch {
        return [specifier, null]; // not a file: either not an import, or the transform will fail on it
      }
    });
  });

module.exports = {
  createTransformer({ babelJestPath, babelOptions }) {
    const babelJest = require(babelJestPath);
    const inner = (babelJest.default ?? babelJest).createTransformer(babelOptions);
    const shared = new Map();
    const sharedInputs = (config, configString) => {
      const cached = shared.get(config.rootDir);
      if (cached) return cached;
      const digest = crypto
        .createHash("sha1")
        .update(read(__filename))
        .update("\0")
        .update(read(path.join(config.rootDir, "bun.lock")))
        .update("\0")
        .update(read(path.join(config.rootDir, "babel.config.js")))
        .update("\0")
        .update(portable(JSON.stringify(babelOptions), config.rootDir))
        .update("\0")
        .update(portable(JSON.stringify(JSON.parse(configString), transforming), config.rootDir))
        .digest("hex");
      shared.set(config.rootDir, digest);
      return digest;
    };
    const extensions = new Map();
    const withInlined = (base, sourceText, sourcePath, { config }) => {
      if (!extensions.has(config.rootDir)) extensions.set(config.rootDir, inlinedExtensions(config.rootDir));
      const inputs = inlinedInputs(sourceText, sourcePath, extensions.get(config.rootDir));
      if (inputs.length === 0) return base;
      return crypto.createHash("sha1").update(base).update(JSON.stringify(inputs)).digest("hex").slice(0, 32);
    };
    const key = (sourceText, sourcePath, options) =>
      crypto
        .createHash("sha1")
        .update(sharedInputs(options.config, options.configString))
        .update("\0")
        .update(path.relative(options.config.rootDir, sourcePath))
        .update("\0")
        .update(sourceText)
        .update("\0")
        .update(process.env.NODE_ENV ?? "")
        .update("\0")
        .update(process.env.BABEL_ENV ?? "")
        .update("\0")
        .update(process.version)
        .digest("hex")
        .slice(0, 32);
    return {
      ...inner,
      getCacheKey: (sourceText, sourcePath, options) => {
        const base = options.instrument ? inner.getCacheKey(sourceText, sourcePath, options) : key(sourceText, sourcePath, options);
        return withInlined(base, sourceText, sourcePath, options);
      },
      getCacheKeyAsync: async (sourceText, sourcePath, options) => {
        const base = options.instrument
          ? await inner.getCacheKeyAsync(sourceText, sourcePath, options)
          : key(sourceText, sourcePath, options);
        return withInlined(base, sourceText, sourcePath, options);
      },
    };
  },
};
