// Small POSIX-shell helpers: split a command line into words, quote a word,
// and find an executable on PATH. No VS Code imports (unit-tested with node).

import * as fs from "node:fs";
import * as path from "node:path";

/**
 * Splits a shell command line into words the way sh would (single quotes,
 * double quotes, backslash escapes). No variable or glob expansion: Kbuild's
 * .cmd files contain the command after make expanded it, so there is none left.
 */
export function splitShellWords(line: string): string[] {
  const words: string[] = [];
  let cur = "";
  let inWord = false;
  let i = 0;
  while (i < line.length) {
    const c = line[i];
    if (c === "'") {
      const end = line.indexOf("'", i + 1);
      const stop = end === -1 ? line.length : end;
      cur += line.slice(i + 1, stop);
      inWord = true;
      i = stop + 1;
    } else if (c === '"') {
      i++;
      while (i < line.length && line[i] !== '"') {
        if (line[i] === "\\" && i + 1 < line.length && '"\\$`\n'.includes(line[i + 1])) {
          i++;
        }
        cur += line[i];
        i++;
      }
      inWord = true;
      i++;
    } else if (c === "\\" && i + 1 < line.length) {
      cur += line[i + 1];
      inWord = true;
      i += 2;
    } else if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      if (inWord) {
        words.push(cur);
        cur = "";
        inWord = false;
      }
      i++;
    } else {
      cur += c;
      inWord = true;
      i++;
    }
  }
  if (inWord) {
    words.push(cur);
  }
  return words;
}

/** Quotes a word for sh only when needed, so commands stay readable. */
export function shQuote(word: string): string {
  if (word !== "" && /^[A-Za-z0-9_\/.,:+=@%-]+$/.test(word)) {
    return word;
  }
  return "'" + word.replace(/'/g, "'\\''") + "'";
}

/**
 * How to write an executable's path in a command shown to the user: relative
 * to the app folder when it is close by ("../../../.venv/bin/cfloader"),
 * otherwise absolute. Always contains a "/" so the shell does not search PATH.
 */
export function commandPath(appDir: string, file: string): string {
  let rel = path.relative(appDir, file);
  if (rel === "" || path.isAbsolute(rel) || rel.split(path.sep).filter((p) => p === "..").length > 4) {
    return shQuote(file);
  }
  if (!rel.startsWith("..")) {
    rel = "./" + rel;
  }
  return shQuote(rel);
}

/** True if `file` exists, is a regular file (or symlink to one) and is executable. */
export function isExecutable(file: string): boolean {
  try {
    if (!fs.statSync(file).isFile()) {
      return false;
    }
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Like `which`: absolute path of `name` on PATH, or undefined. */
export function which(name: string, envPath: string | undefined): string | undefined {
  if (name.includes("/")) {
    return isExecutable(name) ? path.resolve(name) : undefined;
  }
  for (const dir of (envPath ?? "").split(path.delimiter)) {
    if (dir === "") {
      continue;
    }
    const candidate = path.join(dir, name);
    if (isExecutable(candidate)) {
      return candidate;
    }
  }
  return undefined;
}
