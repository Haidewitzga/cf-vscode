// VS Code installed as a snap starts with GTK/GLib variables pointing into the
// snap (GSETTINGS_SCHEMA_DIR, GTK_PATH, GIO_MODULE_DIR, XDG_DATA_DIRS, ...).
// Programs started from its terminals inherit them; cfclient (Qt) then loads the
// snap's old GTK/GIO modules and settings schemas and crashes:
//   "Settings schema ... does not contain a key named 'antialiasing'"
// Removing only GSETTINGS_SCHEMA_DIR is NOT enough (tested in 0.1.3-0.1.5).
//
// The snap's launcher saves the original value of each one as
// <NAME>_VSCODE_SNAP_ORIG (empty if the variable was not set). The extension
// cannot look at the terminal's environment: VS Code already undoes the snap
// variables for the extension, but not for its terminals. So inside the snap
// the command always restores every saved variable, taking the value from the
// terminal itself when it runs:
//   env -u GSETTINGS_SCHEMA_DIR … XDG_DATA_DIRS="$XDG_DATA_DIRS_VSCODE_SNAP_ORIG" cfclient

const SUFFIX = "_VSCODE_SNAP_ORIG";

/** Variables the VS Code snap launcher (electron-launch) saves with copy_env_variable. */
export const SNAP_VARIABLES = [
  "XDG_CONFIG_DIRS",
  "XDG_DATA_DIRS",
  "LOCPATH",
  "GIO_MODULE_DIR",
  "GSETTINGS_SCHEMA_DIR",
  "GDK_PIXBUF_MODULE_FILE",
  "GDK_PIXBUF_MODULEDIR",
  "GDK_BACKEND",
  "GTK_PATH",
  "GTK_EXE_PREFIX",
  "GTK_IM_MODULE_FILE",
];

/**
 * For these an empty value means "use the default" (XDG Base Directory spec),
 * so `NAME="$NAME_VSCODE_SNAP_ORIG"` is right even when the original is unknown.
 */
const EMPTY_IS_DEFAULT = new Set(["XDG_CONFIG_DIRS", "XDG_DATA_DIRS"]);

function savedNames(env: NodeJS.ProcessEnv): string[] {
  return Object.keys(env)
    .filter((k) => k.endsWith(SUFFIX) && k.length > SUFFIX.length)
    .map((k) => k.slice(0, -SUFFIX.length))
    .filter((name) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name));
}

/** True if VS Code runs as a snap (then its terminals have the snap's variables). */
export function isVsCodeSnap(env: NodeJS.ProcessEnv, execPath: string = process.execPath): boolean {
  return (
    savedNames(env).length > 0 ||
    /^code(-insiders)?$/.test(env.SNAP_NAME ?? "") ||
    /^\/snap\/code(-insiders)?\//.test(execPath)
  );
}

export interface SnapRestore {
  /** Variables to remove (they were not set before the snap changed them). */
  unset: string[];
  /** Variables to set back to $<NAME>_VSCODE_SNAP_ORIG. */
  restore: string[];
}

/** What the command must undo. Empty outside the snap. */
export function snapRestore(env: NodeJS.ProcessEnv, execPath: string = process.execPath): SnapRestore {
  if (!isVsCodeSnap(env, execPath)) {
    return { unset: [], restore: [] };
  }
  const names = new Set([...SNAP_VARIABLES, ...savedNames(env)]);
  const unset: string[] = [];
  const restore: string[] = [];
  for (const name of [...names].sort()) {
    const orig = env[name + SUFFIX];
    if (orig === undefined) {
      // original unknown here
      (EMPTY_IS_DEFAULT.has(name) ? restore : unset).push(name);
    } else if (orig === "" || orig === "''") {
      unset.push(name);
    } else {
      restore.push(name);
    }
  }
  return { unset, restore };
}

/**
 * The command line for `program` with the snap variables restored, using env(1):
 *   env -u GSETTINGS_SCHEMA_DIR -u GTK_PATH … XDG_DATA_DIRS="$XDG_DATA_DIRS_VSCODE_SNAP_ORIG" ../../../.venv/bin/cfclient
 * Outside the snap this is just `program`.
 */
export function withSnapEnvRestored(program: string, env: NodeJS.ProcessEnv, execPath: string = process.execPath): string {
  const r = snapRestore(env, execPath);
  if (r.unset.length === 0 && r.restore.length === 0) {
    return program;
  }
  const parts = ["env"];
  r.unset.forEach((name) => parts.push("-u", name));
  r.restore.forEach((name) => parts.push(`${name}="$${name}${SUFFIX}"`));
  parts.push(program);
  return parts.join(" ");
}
