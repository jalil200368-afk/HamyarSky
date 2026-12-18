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
// The 26.18.x compiled resolver lives in windows.js (not nsis.js).
const nsis = require(path.join(libDir, "out", "toolsets", "windows.js"));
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

 // Preflight invokes the real pinned bundle before the costly server compilation.
if (require.main === module) {
  (async () => {
    const os = require("node:os");
    const { spawnSync } = require("node:child_process");
    const resolved = await nsis.getMakeNsisPath(config.build.toolsets.nsis);
    const dir = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), "hamyarsky-nsis-check-"));
    try {
      const input = path.join(dir, "check.nsi");
      const output = path.join(dir, "check.exe");
      fs.writeFileSync(input, 'OutFile "check.exe"\nSection\nSectionEnd\n');
      const result = spawnSync(resolved.path, ['-XName "HamyarSky Build Test"', input], {
        cwd: dir,
        env: { ...process.env, ...resolved.env },
        stdio: "inherit",
        shell: false,
      });
      if (result.error) throw result.error;
      if (result.status !== 0 || !fs.existsSync(output)) {
        throw new Error("NSIS quoted argument preflight failed: " + result.status);
      }
      console.log("NSIS native compiler successfully built a quoted-argument test installer.");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  })().catch(error => { console.error(error); process.exitCode = 1; });
}
