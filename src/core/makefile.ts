// Reads the app's Makefile (typically 3 lines):
//   CRAZYFLIE_BASE := ../../../crazyflie-firmware
//   OOT_CONFIG := $(PWD)/app-config
//   include $(CRAZYFLIE_BASE)/tools/make/oot.mk

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

/** Makefile names GNU make looks for, in its order. */
export const MAKEFILE_NAMES = ["GNUmakefile", "makefile", "Makefile"];

/** Logical lines of a Makefile: comments removed, "\" continuations joined. */
export function makefileLines(text: string): string[] {
  const joined = text.replace(/\\\r?\n/g, " ");
  return joined
    .split(/\r?\n/)
    .map((line) => line.replace(/(^|[^\\])#.*$/, "$1").trim())
    .filter((line) => line !== "");
}

/** True if the Makefile includes tools/make/oot.mk (a Crazyflie out-of-tree app). */
export function isOotMakefile(text: string): boolean {
  return makefileLines(text).some((line) =>
    /^(?:-|s)?include\s+.*tools\/make\/oot\.mk(?:\s|$)/.test(line),
  );
}

/** Raw value of CRAZYFLIE_BASE (last assignment wins, like make), or undefined. */
export function crazyflieBaseValue(text: string): string | undefined {
  let value: string | undefined;
  for (const line of makefileLines(text)) {
    const m = /^(?:(?:export|override)\s+)*CRAZYFLIE_BASE\s*(?::{1,3}=|\?=|=|\+=)\s*(.*)$/.exec(line);
    if (m) {
      value = m[1].trim();
    }
  }
  return value;
}

/**
 * Expands the make variables that make sense in CRAZYFLIE_BASE:
 * $(PWD), $(CURDIR) -> the app folder (make is always run there);
 * $(HOME) and other environment variables -> their value; a leading "~".
 * Returns undefined if a variable is unknown.
 */
export function expandMakeValue(
  value: string,
  appDir: string,
  env: NodeJS.ProcessEnv,
  home: string = os.homedir(),
): string | undefined {
  let unknown = false;
  let out = value.replace(/\$(?:\(([A-Za-z_][A-Za-z0-9_]*)\)|\{([A-Za-z_][A-Za-z0-9_]*)\})/g, (_m, a, b) => {
    const name: string = a ?? b;
    if (name === "PWD" || name === "CURDIR") {
      return appDir;
    }
    if (name === "HOME") {
      return home;
    }
    const v = env[name];
    if (v === undefined) {
      unknown = true;
      return "";
    }
    return v;
  });
  if (unknown || out.includes("$(") || out.includes("${")) {
    return undefined;
  }
  if (out === "~" || out.startsWith("~/")) {
    out = home + out.slice(1);
  }
  return out;
}

export interface CrazyflieBase {
  /** Value as written in the Makefile, e.g. "../../../crazyflie-firmware". */
  raw: string;
  /** Absolute path, resolved relative to the app folder (undefined if it uses unknown variables). */
  path?: string;
  /** True if <path>/tools/make/oot.mk exists. */
  valid: boolean;
}

/** CRAZYFLIE_BASE of the app in `appDir`, from the Makefile text. */
export function resolveCrazyflieBase(
  appDir: string,
  makefileText: string,
  env: NodeJS.ProcessEnv = process.env,
  home: string = os.homedir(),
): CrazyflieBase | undefined {
  const raw = crazyflieBaseValue(makefileText);
  if (raw === undefined) {
    return undefined;
  }
  const expanded = expandMakeValue(raw, appDir, env, home);
  if (expanded === undefined || expanded === "") {
    return { raw, valid: false };
  }
  const abs = path.resolve(appDir, expanded);
  return { raw, path: abs, valid: fs.existsSync(path.join(abs, "tools", "make", "oot.mk")) };
}

export interface OotApp {
  dir: string;
  makefile: string;
  base?: CrazyflieBase;
}

/** Looks at the Makefile in `dir`; returns the app if it is a Crazyflie OOT app. */
export function detectOotApp(dir: string, env: NodeJS.ProcessEnv = process.env): OotApp | undefined {
  for (const name of MAKEFILE_NAMES) {
    const file = path.join(dir, name);
    let text: string;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }
    // make uses the first one it finds, so stop here either way.
    if (!isOotMakefile(text)) {
      return undefined;
    }
    return { dir, makefile: file, base: resolveCrazyflieBase(dir, text, env) };
  }
  return undefined;
}
