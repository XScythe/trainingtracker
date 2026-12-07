// babel-jest with a cache key that leaves out where the checkout lives, so every worktree on this host reuses the
// same transformed files (jest.config.js points them all at one cacheDirectory). babel-jest's own key hashes absolute
// paths (rootDir, Babel's resolved options), so each fresh worktree transformed all of React Native again: about 235
// CPU-seconds cold against 86 warm.
//
// The key covers the checkout-relative path, the source, the Babel config, jest-expo's Babel options, the jest config
// with rootDir taken out, bun.lock (so a worktree on other dependency versions keeps its own entries) and this file.
// Coverage-instrumented transforms keep babel-jest's per-checkout key: istanbul embeds the absolute path in them.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const read = (file) => {
  try {
    return fs.readFileSync(file);
  } catch {
    return "";
  }
};

const portable = (text, rootDir) => String(text).split(rootDir).join("<rootDir>");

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
        .update(portable(configString, config.rootDir))
        .digest("hex");
      shared.set(config.rootDir, digest);
      return digest;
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
      getCacheKey: (sourceText, sourcePath, options) =>
        options.instrument ? inner.getCacheKey(sourceText, sourcePath, options) : key(sourceText, sourcePath, options),
      getCacheKeyAsync: async (sourceText, sourcePath, options) =>
        options.instrument ? inner.getCacheKeyAsync(sourceText, sourcePath, options) : key(sourceText, sourcePath, options),
    };
  },
};
