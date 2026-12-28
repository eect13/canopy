import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const PORT = 1420;
const URL = `http://127.0.0.1:${PORT}/`;
const NO_OPEN = process.argv.includes("--no-open");
const ROOT = resolve(import.meta.dirname, "..");
const VITE_BIN = resolve(ROOT, "node_modules", "vite", "bin", "vite.js");

async function isUp() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 800);
    const response = await fetch(URL, { signal: controller.signal });
    clearTimeout(timer);
    return response.ok || response.status < 500;
  } catch {
    return false;
  }
}

function openBrowser() {
  if (NO_OPEN) return;
  if (process.platform === "win32") {
    spawn("cmd.exe", ["/c", "start", "", URL], { detached: true, stdio: "ignore" }).unref();
  } else if (process.platform === "darwin") {
    spawn("open", [URL], { detached: true, stdio: "ignore" }).unref();
  } else {
    spawn("xdg-open", [URL], { detached: true, stdio: "ignore" }).unref();
  }
}

function runInstall() {
  return new Promise((resolvePromise, rejectPromise) => {
    console.log("Installing Canopy dependencies (first run)...");
    const cmd = process.platform === "win32" ? "cmd.exe" : "npm";
    const args = process.platform === "win32" ? ["/d", "/s", "/c", "npm install"] : ["install"];
    const child = spawn(cmd, args, { cwd: ROOT, stdio: "inherit", shell: false });
    child.on("error", rejectPromise);
    child.on("exit", (code) => {
      if (code === 0) resolvePromise();
      else rejectPromise(new Error(`npm install exited with code ${code ?? "unknown"}`));
    });
  });
}

async function waitForServer(timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isUp()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

async function main() {
  if (!existsSync(VITE_BIN)) {
    await runInstall();
  }

  if (await isUp()) {
    console.log(`Canopy preview is already running at ${URL}`);
    openBrowser();
    return;
  }

  console.log(`Starting Canopy local preview at ${URL}...`);
  const dev = spawn(process.execPath, [VITE_BIN], { cwd: ROOT, stdio: "inherit", shell: false });

  const shutdown = () => {
    if (!dev.killed) dev.kill("SIGINT");
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  dev.on("exit", (code) => {
    process.exit(code ?? 0);
  });

  const ready = await waitForServer();
  if (ready) {
    console.log(`\nCanopy preview running at ${URL} — close this window or press Ctrl+C to stop.`);
    openBrowser();
  } else {
    console.error(`\nTimed out waiting for Canopy preview at ${URL}.`);
    shutdown();
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
