// Finds cfloader / cfclient: a shared .venv (searched upwards
// from the app folder), a venv set in the settings, or the PATH.

import * as os from "node:os";
import * as path from "node:path";
import { isExecutable, which } from "./shell.ts";

/**
 * Walks from `startDir` up to the filesystem root and returns the first
 * folder `<dir>/.venv` that contains bin/cfloader.
 */
export function findVenvUpwards(startDir: string): string | undefined {
  let dir = path.resolve(startDir);
  for (;;) {
    const venv = path.join(dir, ".venv");
    if (isExecutable(path.join(venv, "bin", "cfloader"))) {
      return venv;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return undefined;
    }
    dir = parent;
  }
}

/** Expands "~" and "${workspaceFolder}" in the venvPath setting. */
export function expandSettingPath(value: string, appDir: string, home: string = os.homedir()): string {
  let v = value.trim().replace(/\$\{workspaceFolder\}/g, appDir);
  if (v === "~" || v.startsWith("~/")) {
    v = home + v.slice(1);
  }
  return path.resolve(appDir, v);
}

export type ToolSource = "setting" | "venv" | "path" | "missing";

export interface Tool {
  /** Absolute path of the executable (undefined if not found). */
  file?: string;
  source: ToolSource;
}

export interface Tools {
  /** The venv folder in use (setting or found upwards), if any. */
  venv?: string;
  /** venv source: from the setting or found upwards. */
  venvSource?: "setting" | "venv";
  /** True if the setting points to a folder without bin/cfloader or bin/cfclient. */
  settingInvalid?: boolean;
  cfloader: Tool;
  cfclient: Tool;
  /** <venv>/bin/python, if it exists. */
  python?: string;
}

/**
 * Resolves cfloader and cfclient:
 * 1. setting cfVscode.venvPath (if not empty)
 * 2. .venv found upwards from the app folder
 * 3. cfloader / cfclient on PATH
 */
export function resolveTools(appDir: string, venvSetting: string, envPath: string | undefined): Tools {
  let venv: string | undefined;
  let venvSource: "setting" | "venv" | undefined;
  let settingInvalid = false;

  if (venvSetting.trim() !== "") {
    const dir = expandSettingPath(venvSetting, appDir);
    if (isExecutable(path.join(dir, "bin", "cfloader")) || isExecutable(path.join(dir, "bin", "cfclient"))) {
      venv = dir;
      venvSource = "setting";
    } else {
      settingInvalid = true;
    }
  }
  if (!venv) {
    venv = findVenvUpwards(appDir);
    venvSource = venv ? "venv" : undefined;
  }

  const tool = (name: string): Tool => {
    if (venv && venvSource) {
      const file = path.join(venv, "bin", name);
      if (isExecutable(file)) {
        return { file, source: venvSource };
      }
    }
    const onPath = which(name, envPath);
    return onPath ? { file: onPath, source: "path" } : { source: "missing" };
  };

  let python: string | undefined;
  if (venv) {
    for (const name of ["python", "python3"]) {
      const file = path.join(venv, "bin", name);
      if (isExecutable(file)) {
        python = file;
        break;
      }
    }
  }

  return { venv, venvSource, settingInvalid, cfloader: tool("cfloader"), cfclient: tool("cfclient"), python };
}
