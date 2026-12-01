import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import {
  crazyflieBaseValue,
  detectOotApp,
  expandMakeValue,
  isOotMakefile,
  resolveCrazyflieBase,
} from "../src/core/makefile.ts";

const FIXTURE = path.join(import.meta.dirname, "fixtures", "myapp");
const APP_MAKEFILE = fs.readFileSync(path.join(FIXTURE, "Makefile"), "utf8");

test("isOotMakefile: the typical 3-line Makefile", () => {
  assert.equal(isOotMakefile(APP_MAKEFILE), true);
});

test("isOotMakefile: variants and non-apps", () => {
  assert.equal(isOotMakefile("-include $(CRAZYFLIE_BASE)/tools/make/oot.mk\n"), true);
  assert.equal(isOotMakefile("include ../crazyflie-firmware/tools/make/oot.mk # comment\n"), true);
  assert.equal(isOotMakefile("# include $(CRAZYFLIE_BASE)/tools/make/oot.mk\n"), false);
  assert.equal(isOotMakefile("all:\n\tgcc -o hello hello.c\n"), false);
  assert.equal(isOotMakefile("include common.mk\n"), false);
  assert.equal(isOotMakefile("include tools/make/oot.mk.bak\n"), false);
});

test("crazyflieBaseValue: typical Makefile and other assignment forms", () => {
  assert.equal(crazyflieBaseValue(APP_MAKEFILE), "../../../crazyflie-firmware");
  assert.equal(crazyflieBaseValue("CRAZYFLIE_BASE ?= ~/fw  # where the firmware is\n"), "~/fw");
  assert.equal(crazyflieBaseValue("export CRAZYFLIE_BASE=/opt/cf\n"), "/opt/cf");
  assert.equal(crazyflieBaseValue("CRAZYFLIE_BASE := a\nCRAZYFLIE_BASE := b\n"), "b");
  assert.equal(crazyflieBaseValue("OTHER := x\n"), undefined);
});

test("expandMakeValue", () => {
  const env = { FW_ROOT: "/srv/fw" };
  assert.equal(expandMakeValue("$(PWD)/../fw", "/app", env, "/home/u"), "/app/../fw");
  assert.equal(expandMakeValue("$(CURDIR)/fw", "/app", env, "/home/u"), "/app/fw");
  assert.equal(expandMakeValue("$(HOME)/fw", "/app", env, "/home/u"), "/home/u/fw");
  assert.equal(expandMakeValue("${FW_ROOT}/crazyflie-firmware", "/app", env, "/home/u"), "/srv/fw/crazyflie-firmware");
  assert.equal(expandMakeValue("~/fw", "/app", env, "/home/u"), "/home/u/fw");
  assert.equal(expandMakeValue("$(NOPE)/fw", "/app", env, "/home/u"), undefined);
  assert.equal(expandMakeValue("$(shell pwd)/fw", "/app", env, "/home/u"), undefined);
});

/** crazyflie/{crazyflie-firmware/tools/make/oot.mk, workspace/apps/myapp/Makefile} in a temp folder. */
function labTree(): { root: string; app: string; fw: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cfv-"));
  const fw = path.join(root, "crazyflie-firmware");
  const app = path.join(root, "workspace", "apps", "myapp");
  fs.mkdirSync(path.join(fw, "tools", "make"), { recursive: true });
  fs.writeFileSync(path.join(fw, "tools", "make", "oot.mk"), "");
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(path.join(app, "Makefile"), APP_MAKEFILE);
  return { root, app, fw };
}

test("resolveCrazyflieBase: relative to the app folder", () => {
  const { root, app, fw } = labTree();
  try {
    const base = resolveCrazyflieBase(app, APP_MAKEFILE, {});
    assert.deepEqual(base, { raw: "../../../crazyflie-firmware", path: fw, valid: true });

    const wrong = resolveCrazyflieBase(app, "CRAZYFLIE_BASE := ../crazyflie-firmware\n", {});
    assert.equal(wrong?.valid, false);
    assert.equal(wrong?.path, path.join(root, "workspace", "apps", "crazyflie-firmware"));

    const unknown = resolveCrazyflieBase(app, "CRAZYFLIE_BASE := $(FW)\n", {});
    assert.deepEqual(unknown, { raw: "$(FW)", valid: false });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("detectOotApp", () => {
  const { root, app, fw } = labTree();
  try {
    const found = detectOotApp(app, {});
    assert.equal(found?.dir, app);
    assert.equal(found?.makefile, path.join(app, "Makefile"));
    assert.equal(found?.base?.path, fw);
    assert.equal(detectOotApp(root, {}), undefined); // no Makefile
    fs.writeFileSync(path.join(root, "Makefile"), "all:\n\techo hi\n");
    assert.equal(detectOotApp(root, {}), undefined); // not an OOT app
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
