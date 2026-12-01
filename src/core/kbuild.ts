// IntelliSense flags from Kbuild's .cmd files.
//
// For every object it compiles, Kbuild saves the exact command in a hidden
// file next to it: src/myapp.o -> src/.myapp.o.cmd. First line:
//   cmd_<object> := arm-none-eabi-gcc -Wp,-MD,... -I... -D... -c -o <object> <source>
// Link steps (.built-in.o.cmd: "gcc ... -r -o built-in.o ...") have no "-c"
// and are skipped.

import * as fs from "node:fs";
import * as path from "node:path";
import { splitShellWords } from "./shell.ts";

export interface CmdFile {
  /** Object file, e.g. /…/myapp/src/myapp.o */
  object: string;
  /** The command as make ran it (one line). */
  command: string;
  /** Source file from the "source_<obj> := <src>" line, if present. */
  source?: string;
}

/** Parses the text of a .<name>.o.cmd file. */
export function parseCmdFile(text: string): CmdFile | undefined {
  const lines = text.split(/\r?\n/);
  const first = /^cmd_(\S+)\s+:=\s*(.*)$/.exec(lines[0] ?? "");
  if (!first) {
    return undefined;
  }
  let source: string | undefined;
  for (const line of lines.slice(1)) {
    const m = /^source_\S+\s+:=\s*(.*?)\s*$/.exec(line);
    if (m) {
      source = m[1];
      break;
    }
  }
  return { object: first[1], command: first[2].trim(), source };
}

/** True if this is a compile step ("-c"), not a link step. */
export function isCompileCommand(command: string): boolean {
  return splitShellWords(command).includes("-c");
}

export interface CompileFlags {
  /** First word of the command, e.g. "arm-none-eabi-gcc". */
  compiler: string;
  includePath: string[];
  /** "NAME" or "NAME=VALUE" */
  defines: string[];
  forcedInclude: string[];
  /** cpptools name of -std, e.g. "gnu11" */
  standard?: string;
  /** Flags that change the compiler's built-in defines/includes: -mcpu=cortex-m4, -mthumb, -O2, ... */
  compilerArgs: string[];
}

const STD_ALIASES: Record<string, string> = {
  c90: "c89", "iso9899:1990": "c89", "iso9899:199409": "c89", gnu90: "gnu89",
  c9x: "c99", "iso9899:1999": "c99", gnu9x: "gnu99",
  c1x: "c11", "iso9899:2011": "c11", gnu1x: "gnu11",
  c18: "c17", "iso9899:2017": "c17", "iso9899:2018": "c17", gnu18: "gnu17",
  c2x: "c23", gnu2x: "gnu23",
  "c++0x": "c++11", "gnu++0x": "gnu++11", "c++1y": "c++14", "gnu++1y": "gnu++14",
  "c++1z": "c++17", "gnu++1z": "gnu++17", "c++2a": "c++20", "gnu++2a": "gnu++20",
  "c++2b": "c++23", "gnu++2b": "gnu++23",
};

/** Options followed by a separate argument that IntelliSense does not need. */
const SKIP_WITH_ARG = new Set(["-o", "-MF", "-MT", "-MQ", "-x", "-Xassembler", "-Xlinker", "-Xpreprocessor", "--param"]);

/**
 * Extracts what IntelliSense needs from a compile command.
 * Relative include paths are resolved against `cwd`: Kbuild runs the
 * compiler from the firmware folder (make -C $(CRAZYFLIE_BASE)).
 */
export function extractFlags(command: string, cwd: string): CompileFlags {
  const words = splitShellWords(command);
  const flags: CompileFlags = {
    compiler: words[0] ?? "",
    includePath: [],
    defines: [],
    forcedInclude: [],
    compilerArgs: [],
  };
  const abs = (p: string) => path.resolve(cwd, p);
  const addInclude = (p: string) => {
    const a = abs(p);
    if (!flags.includePath.includes(a)) {
      flags.includePath.push(a);
    }
  };

  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    const next = () => words[++i] ?? "";
    if (w === "-I" || w === "-isystem" || w === "-iquote" || w === "-idirafter") {
      addInclude(next());
    } else if (w.startsWith("-I")) {
      addInclude(w.slice(2));
    } else if (w.startsWith("-isystem") || w.startsWith("-iquote") || w.startsWith("-idirafter")) {
      addInclude(w.replace(/^-(isystem|iquote|idirafter)/, ""));
    } else if (w === "-D") {
      flags.defines.push(next());
    } else if (w.startsWith("-D")) {
      flags.defines.push(w.slice(2));
    } else if (w === "-U") {
      const name = next();
      flags.defines = flags.defines.filter((d) => d.split("=")[0] !== name);
    } else if (w.startsWith("-U")) {
      const name = w.slice(2);
      flags.defines = flags.defines.filter((d) => d.split("=")[0] !== name);
    } else if (w === "-include" || w === "-imacros") {
      flags.forcedInclude.push(abs(next()));
    } else if (w.startsWith("-std=")) {
      const std = w.slice(5);
      flags.standard = STD_ALIASES[std] ?? std;
      flags.compilerArgs.push(w);
    } else if (SKIP_WITH_ARG.has(w)) {
      i++;
    } else if (
      w.startsWith("-m") ||
      (w.startsWith("-f") && !w.startsWith("-fdiagnostics")) ||
      w.startsWith("-O") ||
      w.startsWith("--specs=") ||
      w === "-nostdinc" ||
      w === "-ansi" ||
      w === "-pthread"
    ) {
      flags.compilerArgs.push(w);
    }
    // everything else (-c, -Wall, -g3, -Wp,-MD,…, the source file) does not matter for IntelliSense
  }
  return flags;
}

/** Source file extensions Kbuild compiles. */
export const SOURCE_EXTENSIONS = [".c", ".S", ".s", ".cpp", ".cc", ".cxx"];

/**
 * Which source file a .cmd file belongs to: src/.myapp.o.cmd -> src/myapp.c
 * (first existing of .c/.S/.cpp/... next to it, else the source_ line, else .c).
 */
export function sourceForCmdFile(cmdPath: string, cmd: CmdFile, exists: (p: string) => boolean = fs.existsSync): string {
  const dir = path.dirname(cmdPath);
  const stem = path.basename(cmdPath).replace(/^\./, "").replace(/\.o\.cmd$/, "");
  for (const ext of SOURCE_EXTENSIONS) {
    const candidate = path.join(dir, stem + ext);
    if (exists(candidate)) {
      return candidate;
    }
  }
  return cmd.source ?? path.join(dir, stem + ".c");
}

/** Folders never searched for app .cmd files. */
const SKIP_DIRS = new Set(["node_modules", ".git", ".venv", ".vscode"]);

/** Top-level folders of the app that are not app sources. build/ holds the firmware's own objects. */
const SKIP_TOP_DIRS = new Set(["build", ...SKIP_DIRS]);

/** All .<name>.o.cmd files of the app (not under build/). */
export function findCmdFiles(appDir: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, depth: number) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        const skip = depth === 0 ? SKIP_TOP_DIRS : SKIP_DIRS;
        if (depth < 12 && !skip.has(e.name)) {
          walk(full, depth + 1);
        }
      } else if (e.isFile() && /^\..+\.o\.cmd$/.test(e.name)) {
        out.push(full);
      }
    }
  };
  walk(appDir, 0);
  return out.sort();
}

/** True if `file` is inside the app but not in its build/ folder. */
export function isAppPath(appDir: string, file: string): boolean {
  const rel = path.relative(appDir, file);
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) {
    return false;
  }
  const parts = rel.split(path.sep);
  return !SKIP_TOP_DIRS.has(parts[0]) && !parts.some((p) => SKIP_DIRS.has(p));
}

export interface FlagIndexData {
  /** source file -> flags */
  files: Record<string, CompileFlags>;
}

/**
 * All compile flags of one app. Files that were not compiled yet (new .c
 * files, headers) get the flags of another app file: all app files are
 * compiled with the same flags.
 */
export class FlagIndex {
  readonly files: Map<string, CompileFlags>;

  constructor(data: FlagIndexData = { files: {} }) {
    this.files = new Map(Object.entries(data.files));
  }

  get isEmpty(): boolean {
    return this.files.size === 0;
  }

  /** Flags for `file`: its own, else one from the same folder, else any. */
  flagsFor(file: string): CompileFlags | undefined {
    const own = this.files.get(file);
    if (own) {
      return own;
    }
    const dir = path.dirname(file);
    for (const [src, flags] of this.files) {
      if (path.dirname(src) === dir) {
        return flags;
      }
    }
    return this.template();
  }

  /** Flags of the first (alphabetical) compiled file. */
  template(): CompileFlags | undefined {
    const keys = [...this.files.keys()].sort();
    return keys.length > 0 ? this.files.get(keys[0]) : undefined;
  }

  /** All include folders (for code browsing). */
  allIncludePaths(): string[] {
    const set = new Set<string>();
    for (const f of this.files.values()) {
      f.includePath.forEach((p) => set.add(p));
    }
    return [...set];
  }

  /**
   * Include folders that do not exist (any more). The .cmd files hold absolute
   * paths, so after moving the firmware (or the app) they point to the old
   * place until the next build rewrites them.
   */
  missingIncludePaths(exists: (p: string) => boolean = fs.existsSync): string[] {
    return this.allIncludePaths().filter((p) => !exists(p));
  }

  toJSON(): FlagIndexData {
    return { files: Object.fromEntries([...this.files].sort(([a], [b]) => a.localeCompare(b))) };
  }
}

/**
 * Reads all .cmd files of the app and builds the index.
 * `compileCwd`: folder relative -I paths are resolved against (CRAZYFLIE_BASE).
 */
export function scanApp(appDir: string, compileCwd: string): FlagIndex {
  const files: Record<string, CompileFlags> = {};
  for (const cmdPath of findCmdFiles(appDir)) {
    let text: string;
    try {
      text = fs.readFileSync(cmdPath, "utf8");
    } catch {
      continue;
    }
    const cmd = parseCmdFile(text);
    if (!cmd || !isCompileCommand(cmd.command)) {
      continue;
    }
    files[sourceForCmdFile(cmdPath, cmd)] = extractFlags(cmd.command, compileCwd);
  }
  return new FlagIndex({ files });
}
