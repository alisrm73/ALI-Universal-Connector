import { build } from "esbuild";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const entryPoint = path.join(
  repositoryRoot,
  "android-host/node24-runtime/src/main/assets/node24-entry.mjs"
);
const outputDirectory = path.join(
  repositoryRoot,
  "android-host/node24-runtime/build/generated/mcpRuntimeAssets"
);
const bundlePath = path.join(outputDirectory, "node24-entry.bundle.mjs");
const licensesPath = path.join(outputDirectory, "THIRD_PARTY_LICENSES.txt");

await mkdir(outputDirectory, { recursive: true });

const result = await build({
  entryPoints: [entryPoint],
  outfile: bundlePath,
  bundle: true,
  packages: "bundle",
  platform: "node",
  format: "esm",
  target: "node24",
  treeShaking: true,
  minify: false,
  sourcemap: false,
  legalComments: "inline",
  metafile: true,
  logLevel: "info"
});

const inputs = Object.keys(result.metafile.inputs);
if (!inputs.some(input => input.includes("src/transports/mcp-streamable-http-adapter.js"))) {
  throw new Error("The Android bundle does not include the remote MCP transport adapter.");
}
if (!inputs.some(input => input.includes("node_modules/@modelcontextprotocol/client/"))) {
  throw new Error("The Android bundle does not include the official MCP client SDK.");
}
if (!inputs.some(input => input.includes("src/transports/secure-https-fetch.js"))) {
  throw new Error("The Android bundle does not include the pinned public-DNS HTTPS transport.");
}

async function findPackageRoot(filePath) {
  let directory = path.resolve(repositoryRoot, filePath);
  try {
    if (!(await stat(directory)).isDirectory()) directory = path.dirname(directory);
  } catch {
    directory = path.dirname(directory);
  }
  while (directory.startsWith(repositoryRoot)) {
    try {
      const metadata = JSON.parse(await readFile(path.join(directory, "package.json"), "utf8"));
      if (typeof metadata.name === "string") return { directory, metadata };
    } catch {
      // Continue walking toward the repository root.
    }
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return null;
}

const packages = new Map();
for (const input of inputs) {
  if (!input.includes("node_modules/")) continue;
  const found = await findPackageRoot(input);
  if (found) packages.set(found.metadata.name + "@" + found.metadata.version, found);
}

const licenseSections = [];
for (const [id, item] of [...packages.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  const names = await readdir(item.directory);
  const candidates = names.filter(name => /^(license|copying|notice)(\.|$)/i.test(name));
  const licenseFiles = [];
  for (const name of candidates) {
    const fullPath = path.join(item.directory, name);
    if ((await stat(fullPath)).isFile()) {
      licenseFiles.push({ name, content: await readFile(fullPath, "utf8") });
    }
  }
  if (licenseFiles.length === 0) {
    throw new Error(`No license/notice text found for bundled package ${id}.`);
  }
  licenseSections.push(
    `PACKAGE: ${id}\nDECLARED LICENSE: ${item.metadata.license ?? "See included license text"}\n` +
    licenseFiles.map(file => `FILE: ${file.name}\n${file.content.trim()}\n`).join("\n")
  );
}

if (licenseSections.length === 0) {
  throw new Error("No third-party package licenses were collected for the Android bundle.");
}
const licenseDocument = [
  "Third-party notices for the bundled Android Node.js runtime.",
  ...licenseSections
].join("\n\n========================================\n\n");
await writeFile(licensesPath, licenseDocument + "\n", "utf8");

const bundleBytes = (await stat(bundlePath)).size;
const licenseBytes = (await stat(licensesPath)).size;
console.log(`Android Node runtime bundle: ${bundleBytes} bytes`);
console.log(`Bundled third-party packages: ${packages.size}`);
console.log(`Third-party license notices: ${licenseBytes} bytes`);
console.log(`Bundle input modules: ${inputs.length}`);
