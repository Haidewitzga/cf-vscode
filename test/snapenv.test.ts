import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { SNAP_EXPLANATION, cfclientCommand, cfclientTask } from "../src/core/commands.ts";
import { SNAP_VARIABLES, isVsCodeSnap, snapRestore, withSnapEnvRestored } from "../src/core/snapenv.ts";

const NODE = "/usr/bin/node"; // execPath outside the snap
const SNAP_CODE = "/snap/code/123/usr/share/code/code";

// What the snap launcher saves: unset before -> "", set before -> original value
const ORIG = Object.fromEntries(SNAP_VARIABLES.map((n) => [`${n}_VSCODE_SNAP_ORIG`, ""]));
ORIG.XDG_DATA_DIRS_VSCODE_SNAP_ORIG = "/usr/share/ubuntu:/usr/share";
ORIG.XDG_CONFIG_DIRS_VSCODE_SNAP_ORIG = "/etc/xdg/xdg-ubuntu:/etc/xdg";

/** A terminal of the VS Code snap: snap values + saved originals. */
const TERMINAL_ENV = {
  PATH: "/usr/bin:/bin",
  SNAP_NAME: "code",
  ...ORIG,
  GSETTINGS_SCHEMA_DIR: "/home/u/snap/code/123/.local/share/glib-2.0/schemas",
  GTK_PATH: "/snap/code/123/usr/lib/x86_64-linux-gnu/gtk-3.0",
  GIO_MODULE_DIR: "/home/u/snap/code/common/.cache/gio-modules",
  XDG_DATA_DIRS: "/home/u/snap/code/123/.local/share:/snap/code/123/usr/share:/usr/share/ubuntu:/usr/share",
  XDG_CONFIG_DIRS: "/snap/code/123/etc/xdg:/etc/xdg/xdg-ubuntu:/etc/xdg",
};

/** What the extension host sees: VS Code already put the originals back (why 0.1.0 failed). */
const EXTHOST_ENV = {
  PATH: "/usr/bin:/bin",
  SNAP_NAME: "code",
  ...ORIG,
  XDG_DATA_DIRS: "/usr/share/ubuntu:/usr/share",
  XDG_CONFIG_DIRS: "/etc/xdg/xdg-ubuntu:/etc/xdg",
};

const EXPECTED =
  "env -u GDK_BACKEND -u GDK_PIXBUF_MODULEDIR -u GDK_PIXBUF_MODULE_FILE -u GIO_MODULE_DIR -u GSETTINGS_SCHEMA_DIR " +
  "-u GTK_EXE_PREFIX -u GTK_IM_MODULE_FILE -u GTK_PATH -u LOCPATH " +
  'XDG_CONFIG_DIRS="$XDG_CONFIG_DIRS_VSCODE_SNAP_ORIG" XDG_DATA_DIRS="$XDG_DATA_DIRS_VSCODE_SNAP_ORIG" ' +
  "../../../.venv/bin/cfclient";

test("isVsCodeSnap", () => {
  assert.equal(isVsCodeSnap(TERMINAL_ENV, NODE), true);
  assert.equal(isVsCodeSnap({ SNAP_NAME: "code" }, NODE), true);
  assert.equal(isVsCodeSnap({}, SNAP_CODE), true);
  assert.equal(isVsCodeSnap({ PATH: "/usr/bin" }, "/usr/share/code/code"), false);
  assert.equal(isVsCodeSnap({ SNAP_NAME: "firefox" }, NODE), false);
});

test("snapRestore: unset the ones that were empty, restore the others", () => {
  assert.deepEqual(snapRestore(TERMINAL_ENV, NODE), {
    unset: ["GDK_BACKEND", "GDK_PIXBUF_MODULEDIR", "GDK_PIXBUF_MODULE_FILE", "GIO_MODULE_DIR", "GSETTINGS_SCHEMA_DIR", "GTK_EXE_PREFIX", "GTK_IM_MODULE_FILE", "GTK_PATH", "LOCPATH"],
    restore: ["XDG_CONFIG_DIRS", "XDG_DATA_DIRS"],
  });
});

test("snapRestore: same result when the extension already sees clean values", () => {
  assert.deepEqual(snapRestore(EXTHOST_ENV, NODE), snapRestore(TERMINAL_ENV, NODE));
});

test("snapRestore: snap detected but no *_VSCODE_SNAP_ORIG visible", () => {
  const r = snapRestore({ SNAP_NAME: "code" }, NODE);
  assert.ok(r.unset.includes("GSETTINGS_SCHEMA_DIR") && r.unset.includes("GTK_PATH") && r.unset.includes("GIO_MODULE_DIR"));
  assert.deepEqual(r.restore, ["XDG_CONFIG_DIRS", "XDG_DATA_DIRS"]);
});

test("nothing outside the snap", () => {
  assert.deepEqual(snapRestore({ PATH: "/usr/bin", GSETTINGS_SCHEMA_DIR: "/usr/share/glib-2.0/schemas" }, NODE), { unset: [], restore: [] });
  assert.equal(withSnapEnvRestored("cfclient", { PATH: "/usr/bin" }, NODE), "cfclient");
});

test("withSnapEnvRestored / cfclientCommand: readable env(1) command", () => {
  assert.equal(withSnapEnvRestored("../../../.venv/bin/cfclient", EXTHOST_ENV, NODE), EXPECTED);
  assert.equal(cfclientCommand("/cf/workspace/apps/myapp", { file: "/cf/.venv/bin/cfclient", source: "venv" }, EXTHOST_ENV), EXPECTED);
});

/** Runs the generated command (built from `seenEnv`) in a shell whose environment is `shellEnv`. */
function runIn(seenEnv: NodeJS.ProcessEnv, shellEnv: NodeJS.ProcessEnv, shell: string): Record<string, string> {
  const cmd = withSnapEnvRestored("printenv", seenEnv, NODE);
  const out = execFileSync(shell, ["-c", cmd], { env: shellEnv, encoding: "utf8" });
  return Object.fromEntries(out.trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
}

for (const shell of ["/bin/sh", "/bin/bash"]) {
  test(`the command really restores the variables (${shell}, built from the extension host's view)`, () => {
    const vars = runIn(EXTHOST_ENV, TERMINAL_ENV, shell);
    for (const name of SNAP_VARIABLES.filter((n) => !n.startsWith("XDG_"))) {
      assert.equal(vars[name], undefined, name);
    }
    assert.equal(vars.XDG_DATA_DIRS, "/usr/share/ubuntu:/usr/share");
    assert.equal(vars.XDG_CONFIG_DIRS, "/etc/xdg/xdg-ubuntu:/etc/xdg");
    assert.equal(vars.PATH, "/usr/bin:/bin");
  });
}

test("cfclientTask: in the snap it prints the explanation and the command, then runs it", () => {
  const tool = { file: "/cf/.venv/bin/cfclient", source: "venv" as const };
  const t = cfclientTask("/cf/workspace/apps/myapp", tool, EXTHOST_ENV);
  assert.equal(t.print, true);
  assert.ok(t.command.startsWith("printf '%s\\n' "));
  assert.ok(t.command.endsWith(` && ${EXPECTED}`));

  // run it with printenv instead of cfclient: same printed lines, same environment fix
  const out = execFileSync("/bin/sh", ["-c", t.command.replace(/\.\.\/\.\.\/\.\.\/\.venv\/bin\/cfclient$/, "printenv XDG_DATA_DIRS")], {
    env: TERMINAL_ENV,
    encoding: "utf8",
  }).split("\n");
  const n = SNAP_EXPLANATION.length;
  assert.deepEqual(out.slice(0, n), SNAP_EXPLANATION);
  assert.equal(out[n], "env \\");
  assert.equal(out[n + 1], "    -u GDK_BACKEND \\");
  assert.equal(out[n + 11], '    XDG_DATA_DIRS="$XDG_DATA_DIRS_VSCODE_SNAP_ORIG" \\');
  assert.equal(out[n + 12], "    ../../../.venv/bin/cfclient");
  assert.equal(out[n + 13], "/usr/share/ubuntu:/usr/share"); // restored by the env part

  // the printed lines, copied into a shell as they are, do the same
  const printed = out.slice(n, n + 13).join("\n").replace("../../../.venv/bin/cfclient", "printenv XDG_DATA_DIRS GTK_PATH");
  const again = execFileSync("/bin/sh", ["-c", `${printed} || true`], { env: TERMINAL_ENV, encoding: "utf8" });
  assert.equal(again, "/usr/share/ubuntu:/usr/share\n"); // GTK_PATH removed: printenv prints nothing for it
});

test("cfclientTask: outside the snap just the command, echoed by the task", () => {
  const t = cfclientTask("/cf/workspace/apps/myapp", { file: "/cf/.venv/bin/cfclient", source: "venv" }, { PATH: "/usr/bin" });
  assert.deepEqual(t, { command: "../../../.venv/bin/cfclient", print: false });
});
