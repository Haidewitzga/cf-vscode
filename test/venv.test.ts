import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { STANDARD_COMMANDS, cfclientCommand, flashCommand, toolCommand } from "../src/core/commands.ts";
import { commandPath, shQuote, which } from "../src/core/shell.ts";
import { expandSettingPath, findVenvUpwards, resolveTools } from "../src/core/venv.ts";

function exe(file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "#!/bin/sh\n");
  fs.chmodSync(file, 0o755);
}

/** crazyflie/{.venv/bin/{cfloader,cfclient,python}, workspace/apps/myapp} in a temp folder. */
function tree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cfv-"));
  const venv = path.join(root, ".venv");
  const app = path.join(root, "workspace", "apps", "myapp");
  for (const name of ["cfloader", "cfclient", "python"]) {
    exe(path.join(venv, "bin", name));
  }
  fs.mkdirSync(app, { recursive: true });
  return { root, venv, app, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test("findVenvUpwards: finds crazyflie/.venv from workspace/apps/myapp", () => {
  const t = tree();
  try {
    assert.equal(findVenvUpwards(t.app), t.venv);
    assert.equal(findVenvUpwards(t.venv), t.venv); // from <root>/.venv: looks at <root>/.venv/.venv, then <root>/.venv
  } finally {
    t.cleanup();
  }
});

test("findVenvUpwards: the nearest .venv wins; .venv without cfloader is ignored", () => {
  const t = tree();
  try {
    fs.mkdirSync(path.join(t.root, "workspace", ".venv", "bin"), { recursive: true }); // no cfloader
    assert.equal(findVenvUpwards(t.app), t.venv);
    exe(path.join(t.root, "workspace", "apps", ".venv", "bin", "cfloader"));
    assert.equal(findVenvUpwards(t.app), path.join(t.root, "workspace", "apps", ".venv"));
  } finally {
    t.cleanup();
  }
});

test("findVenvUpwards: none", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cfv-"));
  try {
    // (assumes no .venv/bin/cfloader in the temp folder's parents)
    assert.equal(findVenvUpwards(dir), undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("resolveTools: venv found upwards", () => {
  const t = tree();
  try {
    const tools = resolveTools(t.app, "", "");
    assert.equal(tools.venv, t.venv);
    assert.equal(tools.venvSource, "venv");
    assert.deepEqual(tools.cfloader, { file: path.join(t.venv, "bin", "cfloader"), source: "venv" });
    assert.deepEqual(tools.cfclient, { file: path.join(t.venv, "bin", "cfclient"), source: "venv" });
    assert.equal(tools.python, path.join(t.venv, "bin", "python"));
  } finally {
    t.cleanup();
  }
});

test("resolveTools: setting overrides; invalid setting falls back", () => {
  const t = tree();
  const other = fs.mkdtempSync(path.join(os.tmpdir(), "cfv-"));
  try {
    exe(path.join(other, "env", "bin", "cfloader"));
    const tools = resolveTools(t.app, path.join(other, "env"), "");
    assert.equal(tools.venvSource, "setting");
    assert.equal(tools.cfloader.file, path.join(other, "env", "bin", "cfloader"));
    assert.equal(tools.cfclient.source, "missing"); // not in that venv, not on PATH

    const bad = resolveTools(t.app, "/nonexistent/venv", "");
    assert.equal(bad.settingInvalid, true);
    assert.equal(bad.venv, t.venv);
  } finally {
    t.cleanup();
    fs.rmSync(other, { recursive: true, force: true });
  }
});

test("resolveTools: falls back to PATH, then missing", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cfv-"));
  try {
    const bin = path.join(dir, "bin");
    exe(path.join(bin, "cfclient"));
    const app = path.join(dir, "app");
    fs.mkdirSync(app);
    const tools = resolveTools(app, "", `/nonexistent${path.delimiter}${bin}`);
    assert.equal(tools.venv, undefined);
    assert.deepEqual(tools.cfclient, { file: path.join(bin, "cfclient"), source: "path" });
    assert.deepEqual(tools.cfloader, { source: "missing" });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("expandSettingPath", () => {
  assert.equal(expandSettingPath("~/cf/.venv", "/app", "/home/u"), "/home/u/cf/.venv");
  assert.equal(expandSettingPath("${workspaceFolder}/../.venv", "/x/app", "/home/u"), "/x/.venv");
  assert.equal(expandSettingPath("../.venv", "/x/app", "/home/u"), "/x/.venv");
});

test("which", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cfv-"));
  try {
    exe(path.join(dir, "tool"));
    fs.writeFileSync(path.join(dir, "notexec"), "");
    assert.equal(which("tool", dir), path.join(dir, "tool"));
    assert.equal(which("notexec", dir), undefined);
    assert.equal(which("tool", undefined), undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("commands: the standard commands with the venv path relative to the app", () => {
  const app = "/home/user/crazyflie/workspace/apps/myapp";
  const cfloader = { file: "/home/user/crazyflie/.venv/bin/cfloader", source: "venv" as const };
  assert.equal(commandPath(app, cfloader.file), "../../../.venv/bin/cfloader");
  assert.equal(flashCommand(app, cfloader), "make -j$(nproc) && ../../../.venv/bin/cfloader flash build/cf2.bin stm32-fw");
  assert.equal(toolCommand(app, "cfloader", { file: "/usr/bin/cfloader", source: "path" }), "cfloader");
  assert.equal(toolCommand(app, "cfclient", { file: `${app}/.venv/bin/cfclient`, source: "venv" }), "./.venv/bin/cfclient");
  assert.equal(commandPath("/a/b/c/d/e/f", "/x/y/.venv/bin/cfclient"), "/x/y/.venv/bin/cfclient"); // far away: absolute
  assert.equal(commandPath("/app", "/my venv/bin/cfclient"), "'../my venv/bin/cfclient'");
  assert.equal(cfclientCommand(app, { file: "/home/user/crazyflie/.venv/bin/cfclient", source: "venv" }, {}), "../../../.venv/bin/cfclient");
});

test("shQuote", () => {
  assert.equal(shQuote("/usr/share:/usr/local/share"), "/usr/share:/usr/local/share");
  assert.equal(shQuote("a b"), "'a b'");
  assert.equal(shQuote("it's"), "'it'\\''s'");
  assert.equal(shQuote(""), "''");
});

test("STANDARD_COMMANDS: the short standard commands (tooltips)", () => {
  assert.equal(STANDARD_COMMANDS.build, "make -j$(nproc)");
  assert.equal(STANDARD_COMMANDS.flash, "make -j$(nproc)\ncfloader flash build/cf2.bin stm32-fw");
  assert.equal(STANDARD_COMMANDS.cfclient, "cfclient");
  assert.equal(STANDARD_COMMANDS.clean, "make clean");
});
