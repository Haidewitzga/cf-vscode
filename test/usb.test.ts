import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { DFU_COMMAND, STANDARD_COMMANDS, flashUsbCommand } from "../src/core/commands.ts";
import { CF_DFU_ID, CF_USB_ID, DFU_UDEV_RULE, connectedUsbIds, dfuSetupCommands, hasUdevRule } from "../src/core/usb.ts";

const APP = "/home/user/crazyflie/workspace/apps/myapp";
const FW = "/home/user/crazyflie/crazyflie-firmware";
const PY = { file: "/home/user/crazyflie/.venv/bin/python", source: "venv" as const };

function tmp(): { dir: string; done: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cfv-usb-"));
  return { dir, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test("flashUsbCommand: like the firmware's make flash_dfu, with relative paths", () => {
  assert.equal(
    flashUsbCommand(APP, PY, FW, false),
    "make -j$(nproc) && ../../../.venv/bin/python ../../../crazyflie-firmware/tools/make/usb-bootloader.py && " +
      "dfu-util -w -d 0483:df11 -a 0 -s 0x08004000:leave -D build/cf2.bin",
  );
});

test("flashUsbCommand: already in DFU mode -> only dfu-util", () => {
  assert.equal(flashUsbCommand(APP, PY, FW, true), `make -j$(nproc) && ${DFU_COMMAND}`);
});

test("flashUsbCommand: no venv -> python3 from PATH", () => {
  assert.ok(flashUsbCommand(APP, { source: "missing" }, FW, false).includes(" && python3 ../../../crazyflie-firmware/"));
});

test("STANDARD_COMMANDS.flashUsb is the short form for the tooltip", () => {
  assert.ok(STANDARD_COMMANDS.flashUsb.endsWith("dfu-util -d 0483:df11 -a 0 -s 0x08004000:leave -D build/cf2.bin"));
});

test("connectedUsbIds reads sysfs", () => {
  const t = tmp();
  try {
    const dev = (name: string, vid?: string, pid?: string) => {
      fs.mkdirSync(path.join(t.dir, name));
      if (vid) fs.writeFileSync(path.join(t.dir, name, "idVendor"), vid + "\n");
      if (pid) fs.writeFileSync(path.join(t.dir, name, "idProduct"), pid + "\n");
    };
    dev("1-1", "0483", "5740");
    dev("1-2", "1915", "7777");
    dev("1-1:1.0"); // interface: no ids
    const ids = connectedUsbIds(t.dir);
    assert.ok(ids.has(CF_USB_ID));
    assert.ok(ids.has("1915:7777"));
    assert.ok(!ids.has(CF_DFU_ID));
    assert.equal(ids.size, 2);
    assert.equal(connectedUsbIds(path.join(t.dir, "missing")).size, 0);
  } finally {
    t.done();
  }
});

test("hasUdevRule: finds the DFU rule, ignores comments and other devices", () => {
  const t = tmp();
  try {
    const rules = path.join(t.dir, "rules.d");
    fs.mkdirSync(rules);
    fs.writeFileSync(
      path.join(rules, "99-bitcraze.rules"),
      'SUBSYSTEM=="usb", ATTRS{idVendor}=="0483", ATTRS{idProduct}=="5740", MODE="0664", GROUP="plugdev"\n' +
        '# ATTRS{idVendor}=="0483", ATTRS{idProduct}=="df11"\n',
    );
    assert.equal(hasUdevRule(CF_USB_ID, [rules]), true);
    assert.equal(hasUdevRule(CF_DFU_ID, [rules]), false);
    fs.writeFileSync(path.join(rules, "99-crazyflie-dfu.rules"), DFU_UDEV_RULE + "\n");
    assert.equal(hasUdevRule(CF_DFU_ID, [rules, "/nonexistent"]), true);
    // uppercase hex is the same device
    fs.writeFileSync(path.join(rules, "99-crazyflie-dfu.rules"), 'ATTRS{idVendor}=="0483", ATTRS{idProduct}=="DF11"\n');
    assert.equal(hasUdevRule(CF_DFU_ID, [rules]), true);
  } finally {
    t.done();
  }
});

test("dfuSetupCommands", () => {
  assert.equal(dfuSetupCommands(true, false), "sudo apt install -y dfu-util");
  const both = dfuSetupCommands(true, true);
  assert.ok(both.startsWith("sudo apt install -y dfu-util && echo '"));
  assert.ok(both.includes("| sudo tee /etc/udev/rules.d/99-crazyflie-dfu.rules"));
  assert.ok(both.endsWith("sudo udevadm control --reload-rules && sudo udevadm trigger"));
  assert.equal(dfuSetupCommands(false, false), "");
});
