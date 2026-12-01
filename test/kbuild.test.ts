import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import {
  FlagIndex,
  extractFlags,
  findCmdFiles,
  isAppPath,
  isCompileCommand,
  parseCmdFile,
  scanApp,
  sourceForCmdFile,
} from "../src/core/kbuild.ts";
import { splitShellWords } from "../src/core/shell.ts";

const FIXTURE = path.join(import.meta.dirname, "fixtures", "myapp");
// Paths inside the fixture .cmd files (anonymized from a real build)
const ROOT = "/home/user/crazyflie";
const FW = `${ROOT}/crazyflie-firmware`;
const read = (rel: string) => fs.readFileSync(path.join(FIXTURE, rel), "utf8");

test("parseCmdFile: compile step of src/myapp.o", () => {
  const cmd = parseCmdFile(read("src/.myapp.o.cmd"));
  assert.ok(cmd);
  assert.equal(cmd.object, `${ROOT}/workspace/apps/myapp/src/myapp.o`);
  assert.ok(cmd.command.startsWith("arm-none-eabi-gcc "));
  assert.ok(cmd.command.endsWith(`-c -o ${ROOT}/workspace/apps/myapp/src/myapp.o ${ROOT}/workspace/apps/myapp/src/myapp.c`));
  assert.equal(cmd.source, `${ROOT}/workspace/apps/myapp/src/myapp.c`);
  assert.ok(isCompileCommand(cmd.command));
});

test("parseCmdFile: built-in.o link steps are not compile commands", () => {
  for (const rel of [".built-in.o.cmd", "src/.built-in.o.cmd"]) {
    const cmd = parseCmdFile(read(rel));
    assert.ok(cmd, rel);
    assert.ok(cmd.command.includes(" -r -o "), rel);
    assert.equal(isCompileCommand(cmd.command), false, rel);
  }
});

test("parseCmdFile: not a .cmd file", () => {
  assert.equal(parseCmdFile(""), undefined);
  assert.equal(parseCmdFile("hello world\n"), undefined);
});

test("isCompileCommand looks at words, not substrings", () => {
  assert.equal(isCompileCommand("gcc -c -o a.o a.c"), true);
  assert.equal(isCompileCommand("gcc -o a.o -I/x-c a.c"), false);
});

test("extractFlags: real compile command", () => {
  const cmd = parseCmdFile(read("src/.myapp.o.cmd"))!;
  const f = extractFlags(cmd.command, FW);

  assert.equal(f.compiler, "arm-none-eabi-gcc");
  assert.equal(f.standard, "gnu11");
  assert.equal(f.includePath.length, 34);
  assert.equal(f.includePath[0], `${ROOT}/workspace/apps/myapp/src`);
  assert.ok(f.includePath.includes(`${FW}/vendor/FreeRTOS/include`));
  assert.ok(f.includePath.includes(`${FW}/src/modules/interface`));
  assert.ok(f.includePath.includes(`${ROOT}/workspace/apps/myapp/build/include/generated`));

  for (const d of ["__firmware__", "CRAZYFLIE_FW", "CC_HAVE_ASM_GOTO", "ARM_MATH_CM4", "__FPU_PRESENT=1", "STM32F4XX", "STM32F40_41xxx", "HSE_VALUE=8000000", "USE_STDPERIPH_DRIVER"]) {
    assert.ok(f.defines.includes(d), d);
  }
  assert.equal(f.defines.length, 9);
  assert.deepEqual(f.forcedInclude, []);

  for (const a of ["-mcpu=cortex-m4", "-mthumb", "-mfloat-abi=hard", "-mfpu=fpv4-sp-d16", "-mfp16-format=ieee", "-Os", "-std=gnu11", "-fno-strict-aliasing"]) {
    assert.ok(f.compilerArgs.includes(a), a);
  }
  // not relevant for IntelliSense
  for (const a of ["-c", "-o", "-Wall", "-Werror", "-g3"]) {
    assert.ok(!f.compilerArgs.includes(a), a);
  }
  assert.ok(!f.compilerArgs.some((a) => a.startsWith("-Wp,") || a.endsWith(".c") || a.endsWith(".o")));
});

test("extractFlags: separate arguments, quotes, -include, -U, relative -I", () => {
  const f = extractFlags(
    `gcc -I include -Isrc/lib -isystem /opt/sys -D FOO -D'BAR="x y"' "-DBAZ=1" -UFOO -include src/config/config.h -std=gnu99 -MF dep.d -c -o a.o a.c`,
    "/fw",
  );
  assert.deepEqual(f.includePath, ["/fw/include", "/fw/src/lib", "/opt/sys"]);
  assert.deepEqual(f.defines, ['BAR="x y"', "BAZ=1"]);
  assert.deepEqual(f.forcedInclude, ["/fw/src/config/config.h"]);
  assert.equal(f.standard, "gnu99");
  assert.ok(!f.compilerArgs.includes("dep.d"));
});

test("extractFlags: -std aliases map to cpptools names", () => {
  assert.equal(extractFlags("gcc -std=gnu9x -c a.c", "/").standard, "gnu99");
  assert.equal(extractFlags("gcc -std=c18 -c a.c", "/").standard, "c17");
  assert.equal(extractFlags("g++ -std=gnu++1z -c a.cpp", "/").standard, "gnu++17");
});

test("splitShellWords", () => {
  assert.deepEqual(splitShellWords(`a  'b c' "d \\"e\\"" f\\ g -DX='"s"'`), ["a", "b c", 'd "e"', "f g", '-DX="s"']);
  assert.deepEqual(splitShellWords("   "), []);
  assert.deepEqual(splitShellWords(`''`), [""]);
});

test("sourceForCmdFile: .myapp.o.cmd -> myapp.c next to it", () => {
  const cmdPath = path.join(FIXTURE, "src", ".myapp.o.cmd");
  const cmd = parseCmdFile(read("src/.myapp.o.cmd"))!;
  assert.equal(sourceForCmdFile(cmdPath, cmd), path.join(FIXTURE, "src", "myapp.c"));
  // source missing on disk: falls back to the source_ line of the .cmd file
  assert.equal(sourceForCmdFile(cmdPath, cmd, () => false), `${ROOT}/workspace/apps/myapp/src/myapp.c`);
  // assembler source
  assert.equal(
    sourceForCmdFile("/app/src/.start.o.cmd", { object: "x", command: "" }, (p) => p === "/app/src/start.S"),
    "/app/src/start.S",
  );
});

test("scanApp on the fixture: one compiled file; new files reuse its flags", () => {
  const index = scanApp(FIXTURE, FW);
  const myapp = path.join(FIXTURE, "src", "myapp.c");
  assert.deepEqual([...index.files.keys()], [myapp]);
  const own = index.flagsFor(myapp)!;
  assert.equal(own.compiler, "arm-none-eabi-gcc");
  assert.equal(index.flagsFor(path.join(FIXTURE, "src", "newfile.c")), own);
  assert.equal(index.flagsFor(path.join(FIXTURE, "src", "myapp.h")), own);
  assert.equal(index.flagsFor(path.join(FIXTURE, "lib", "other.c")), own);
  assert.ok(index.allIncludePaths().includes(`${FW}/vendor/FreeRTOS/include`));
});

test("FlagIndex: prefers flags from the same folder; JSON round trip", () => {
  const a = extractFlags("gcc -I/a -c -o x.o x.c", "/");
  const b = extractFlags("gcc -I/b -c -o y.o y.c", "/");
  const index = new FlagIndex({ files: { "/app/src/x.c": a, "/app/lib/y.c": b } });
  assert.equal(index.flagsFor("/app/lib/new.c"), b);
  assert.equal(index.flagsFor("/app/src/new.c"), a);
  assert.equal(index.template(), b); // alphabetical: /app/lib/y.c
  assert.deepEqual(new FlagIndex(JSON.parse(JSON.stringify(index.toJSON()))).toJSON(), index.toJSON());
  assert.equal(new FlagIndex().flagsFor("/x.c"), undefined);
});

test("missingIncludePaths: flags pointing to a moved firmware", () => {
  const index = scanApp(FIXTURE, FW);
  // the fixture's paths (/home/user/crazyflie/...) do not exist on this machine
  assert.equal(index.missingIncludePaths().length, 34);
  // firmware moved: everything under the old firmware path is gone, the app is still there
  const missing = index.missingIncludePaths((p) => !p.startsWith(FW));
  assert.equal(missing.length, 32);
  assert.ok(missing.every((p) => p.startsWith(FW)));
  assert.deepEqual(index.missingIncludePaths(() => true), []);
  assert.deepEqual(new FlagIndex().missingIncludePaths(), []);
});

test("findCmdFiles skips build/ (the firmware's own objects) and .git", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cfv-"));
  try {
    for (const rel of ["src/.a.o.cmd", "src/sub/.b.o.cmd", "build/src/.fw.o.cmd", ".git/.x.o.cmd", "lib/build/.c.o.cmd", "src/a.c"]) {
      fs.mkdirSync(path.join(dir, path.dirname(rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), "");
    }
    assert.deepEqual(
      findCmdFiles(dir).map((p) => path.relative(dir, p)),
      ["lib/build/.c.o.cmd", "src/.a.o.cmd", "src/sub/.b.o.cmd"],
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("isAppPath", () => {
  assert.equal(isAppPath("/app", "/app/src/myapp.c"), true);
  assert.equal(isAppPath("/app", "/app/build/src/x.c"), false);
  assert.equal(isAppPath("/app", "/app/.git/x.c"), false);
  assert.equal(isAppPath("/app", "/other/x.c"), false);
  assert.equal(isAppPath("/app", "/app"), false);
});
