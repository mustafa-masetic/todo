import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const serverDir = fileURLToPath(new URL("..", import.meta.url));
const compiled = fileURLToPath(new URL("../dist/setup-owner.js", import.meta.url));
const useCompiled = existsSync(compiled);
const args = useCompiled
  ? [compiled, ...process.argv.slice(2)]
  : ["--import", "tsx", "src/setup-owner.ts", ...process.argv.slice(2)];

const result = spawnSync(process.execPath, args, {
  cwd: serverDir,
  env: process.env,
  stdio: "inherit"
});

process.exitCode = result.status ?? 1;
