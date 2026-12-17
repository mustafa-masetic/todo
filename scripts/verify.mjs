import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";

const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const ownerEmail = "owner@example.com";
const ownerPassword = `verify-${randomBytes(12).toString("hex")}`;

function run(command, args, options = {}) {
  console.log(`\n$ ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, {
    stdio: "inherit",
    env: { ...process.env, ...options.env },
    cwd: options.cwd ?? process.cwd(),
    shell: false
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed with exit code ${result.status}`);
}

function windowsCommandQuote(value) {
  return /^[^\s"]+$/.test(value) ? value : `"${value.replaceAll('"', '\\"')}"`;
}

function runPnpm(args, options = {}) {
  if (process.platform === "win32") {
    const commandLine = [pnpm, ...args].map(windowsCommandQuote).join(" ");
    run(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", commandLine], options);
    return;
  }
  run(pnpm, args, options);
}

async function freePort() {
  const server = net.createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  server.close();
  await once(server, "close");
  return port;
}

async function waitForHealth(baseUrl, child) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`The app exited before becoming healthy with code ${child.exitCode}.`);
    const healthy = await fetch(`${baseUrl}/health`)
      .then((response) => response.ok)
      .catch(() => false);
    if (healthy) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Timed out waiting for the app health endpoint.");
}

async function stopProcess(child) {
  if (child.exitCode !== null) return;
  child.kill("SIGTERM");
  const exited = await Promise.race([
    once(child, "exit").then(() => true),
    new Promise((resolve) => setTimeout(() => resolve(false), 5_000))
  ]);
  if (!exited && child.exitCode === null) {
    child.kill("SIGKILL");
    await once(child, "exit");
  }
}

const tempDirectory = mkdtempSync(join(tmpdir(), "veritygate-verify-"));
let appProcess;

try {
  runPnpm(["install", "--frozen-lockfile"]);
  runPnpm(["typecheck"]);
  runPnpm(["lint"]);
  runPnpm(["--filter", "@veritygate/domain", "test:node"]);
  runPnpm(
    process.platform === "linux"
      ? ["exec", "playwright", "install", "--with-deps", "chromium"]
      : ["exec", "playwright", "install", "chromium"]
  );
  runPnpm(["--filter", "@veritygate/domain", "test:browser"]);
  runPnpm(["--filter", "server", "test"]);
  runPnpm(["build"]);

  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const databasePath = join(tempDirectory, "verify.db");
  const appEnv = {
    ...process.env,
    DATABASE_PATH: databasePath,
    OWNER_PASSWORD: ownerPassword,
    PORT: String(port),
    SEED_API_BASE_URL: baseUrl,
    SEED_EMAIL: ownerEmail,
    SEED_PASSWORD: ownerPassword,
    PLAYWRIGHT_BASE_URL: baseUrl,
    E2E_OWNER_EMAIL: ownerEmail,
    E2E_OWNER_PASSWORD: ownerPassword
  };

  console.log("\n$ create owner through the setup command");
  runPnpm(["--filter", "server", "setup:owner", "--email", ownerEmail, "--name", "Verifier"], { env: appEnv });

  console.log("\n$ verify idempotent owner provisioning");
  runPnpm(["--filter", "server", "setup:owner", "--email", ownerEmail, "--name", "Verifier", "--ensure-owner"], {
    env: { ...appEnv, OWNER_PASSWORD: "" }
  });

  console.log(`\n$ start app on ${baseUrl}`);
  appProcess = spawn(process.execPath, ["server/dist/index.js"], {
    cwd: process.cwd(),
    env: appEnv,
    stdio: ["ignore", "inherit", "inherit"]
  });
  await waitForHealth(baseUrl, appProcess);

  run("node", ["scripts/seed.mjs"], { env: appEnv });
  runPnpm(["exec", "playwright", "test"], { env: appEnv });
  console.log("\nVerification passed.");
} finally {
  if (appProcess) await stopProcess(appProcess);
  rmSync(tempDirectory, { recursive: true, force: true });
}
