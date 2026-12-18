// Build-only compatibility shim for electron-builder 26.18.1 / NSIS 1.2.1.
// Adaptation of upstream electron-builder PR #10676 (MIT):
// https://github.com/electron-userland/electron-builder/pull/10676
// Keep cross-spawn's security fix; launch the same verified bundled binary directly.
const path = require("node:path");
const fs = require("node:fs");
const root = path.resolve(__dirname, "..");
const libDir = path.join(root, "node_modules", "app-builder-lib");
const version = require(path.join(libDir, "package.json")).version;
const config = require(path.join(root, "package.json"));
if (process.platform !== "win32" || version !== "26.18.1" ||
    config.build.toolsets.nsis !== "1.2.1") {
  throw new Error("Review compatibility shim before changing build tool versions.");
}
const nsis = require(path.join(libDir, "out", "toolsets", "nsis.js"));
const original = nsis.getMakeNsisPath;
if (typeof original !== "function") {
  throw new Error("Expected NSIS compiler resolver was not found.");
}
nsis.getMakeNsisPath = async function (...args) {
  const resolved = await original.apply(this, args);
  if (!resolved || path.basename(resolved.path).toLowerCase() !== "makensis.cmd") {
    throw new Error("Unexpected NSIS compiler resolver result.");
  }
  const nsisDir = path.resolve(path.dirname(resolved.path), "windows");
  const compiler = path.join(nsisDir, "Bin", "makensis.exe");
  if (!fs.statSync(compiler).isFile()) {
    throw new Error("Verified NSIS bundle compiler missing.");
  }
  console.log("Using verified NSIS 1.2.1 compiler directly:", compiler);
  return { ...resolved, path: compiler, env: { ...resolved.env, NSISDIR: nsisDir } };
};
if (nsis.getMakeNsisPath === original) {
  throw new Error("Could not install build-only NSIS compatibility shim.");
}
console.log("NSIS compatibility shim loaded.");
