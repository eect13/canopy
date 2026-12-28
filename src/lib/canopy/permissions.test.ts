import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

function extractRustCommands(source: string): string[] {
  const out: string[] = [];
  const re = /#\[tauri::command\][\s\S]{0,120}?\bfn\s+([a-zA-Z0-9_]+)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) {
    out.push(match[1]);
  }
  return out;
}

function extractTomlAllowedCommands(toml: string): string[] {
  const match = toml.match(/commands\.allow\s*=\s*\[([\s\S]*?)\]/);
  if (!match) return [];
  const out: string[] = [];
  const itemRe = /"([a-zA-Z0-9_]+)"/g;
  let item: RegExpExecArray | null;
  while ((item = itemRe.exec(match[1])) !== null) {
    out.push(item[1]);
  }
  return out;
}

test("every #[tauri::command] in Rust is permitted in src-tauri/permissions/canopy.toml and vice versa", () => {
  const root = process.cwd();
  const mainRs = readFileSync(resolve(root, "src-tauri/src/main.rs"), "utf8");
  const shellRs = readFileSync(resolve(root, "src-tauri/src/shell_menu.rs"), "utf8");
  const canopyToml = readFileSync(resolve(root, "src-tauri/permissions/canopy.toml"), "utf8");

  const rustCmds = new Set([...extractRustCommands(mainRs), ...extractRustCommands(shellRs)]);
  const tomlCmds = new Set(extractTomlAllowedCommands(canopyToml));

  assert.ok(rustCmds.size >= 40, `Expected >= 40 Rust commands, found ${rustCmds.size}`);

  const missingFromToml = [...rustCmds].filter((cmd) => !tomlCmds.has(cmd)).sort();
  const extraInToml = [...tomlCmds].filter((cmd) => !rustCmds.has(cmd)).sort();

  assert.deepEqual(missingFromToml, [], `Commands missing from canopy.toml: ${missingFromToml.join(", ")}`);
  assert.deepEqual(extraInToml, [], `Commands in canopy.toml not found in Rust: ${extraInToml.join(", ")}`);
});
