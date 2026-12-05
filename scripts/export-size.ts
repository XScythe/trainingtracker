import fs from "node:fs";
import path from "node:path";

export type ExportSize = { bundleBytes: number; bundles: number; assetBytes: number; assets: number };

export const measureExport = (dir: string, platform = "android"): ExportSize => {
  const metadata = JSON.parse(fs.readFileSync(path.join(dir, "metadata.json"), "utf8"));
  const meta = metadata.fileMetadata?.[platform];
  if (!meta) throw new Error(`metadata.json has no ${platform} export`);
  const bytes = (files: Iterable<string>) => [...files].reduce((sum, file) => sum + fs.statSync(path.join(dir, file)).size, 0);
  const bundles = new Set<string>([meta.bundle].filter(Boolean));
  const assets = new Set<string>((meta.assets ?? []).map((a: { path: string }) => a.path));
  return { bundleBytes: bytes(bundles), bundles: bundles.size, assetBytes: bytes(assets), assets: assets.size };
};

export const summarize = ({ bundleBytes, bundles, assetBytes, assets }: ExportSize): string[] => [
  `summary: android bundle ${bundleBytes.toLocaleString("en-US")} bytes (${bundles} bundle)`,
  `summary: android assets ${assetBytes.toLocaleString("en-US")} bytes across ${assets} distinct assets`,
];
