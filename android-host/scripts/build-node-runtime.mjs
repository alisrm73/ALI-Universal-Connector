import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(projectRoot, "app", "src", "main", "assets", "connector-entry.mjs");

await mkdir(path.dirname(output), { recursive: true });
await build({
  entryPoints: [path.join(projectRoot, "app", "node", "connector-entry.mjs")],
  outfile: output,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "es2022",
  nodePaths: [path.join(projectRoot, "node_modules")],
  sourcemap: false,
  minify: false,
  logLevel: "info"
});
