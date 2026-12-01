// Flashing over USB with DFU (Device Firmware Upgrade), the firmware's own
// "make flash_dfu" method: no radio at all, so no interference and no risk of
// flashing someone else's Crazyflie.
//
// 1. tools/make/usb-bootloader.py (firmware repo) sends a USB request to the
//    running Crazyflie (USB id 0483:5740), which restarts in the STM32's DFU mode
//    (USB id 0483:df11).
// 2. dfu-util writes build/cf2.bin to 0x08004000 (right after the bootloader)
//    and ":leave" starts the new firmware.

import * as fs from "node:fs";
import * as path from "node:path";

/** Crazyflie running its firmware, connected with USB. */
export const CF_USB_ID = "0483:5740";
/** STM32 in DFU mode (the Crazyflie waiting to be flashed over USB). */
export const CF_DFU_ID = "0483:df11";

/** USB rule so dfu-util can open the DFU device without sudo (as for the Crazyradio). */
export const DFU_UDEV_RULE =
  'SUBSYSTEM=="usb", ATTRS{idVendor}=="0483", ATTRS{idProduct}=="df11", MODE="0664", GROUP="plugdev"';
export const DFU_UDEV_FILE = "/etc/udev/rules.d/99-crazyflie-dfu.rules";

/** One-time setup for "Flash USB", to paste into a terminal. */
export function dfuSetupCommands(needDfuUtil: boolean, needRule: boolean): string {
  const parts: string[] = [];
  if (needDfuUtil) {
    parts.push("sudo apt install -y dfu-util");
  }
  if (needRule) {
    parts.push(`echo '${DFU_UDEV_RULE}' | sudo tee ${DFU_UDEV_FILE}`);
    parts.push("sudo udevadm control --reload-rules && sudo udevadm trigger");
  }
  return parts.join(" && ");
}

/** "vid:pid" (lowercase) of every connected USB device, from sysfs. */
export function connectedUsbIds(root = "/sys/bus/usb/devices"): Set<string> {
  const ids = new Set<string>();
  let entries: string[];
  try {
    entries = fs.readdirSync(root);
  } catch {
    return ids;
  }
  for (const e of entries) {
    try {
      const vid = fs.readFileSync(path.join(root, e, "idVendor"), "utf8").trim().toLowerCase();
      const pid = fs.readFileSync(path.join(root, e, "idProduct"), "utf8").trim().toLowerCase();
      ids.add(`${vid}:${pid}`);
    } catch {
      // interfaces and hubs without ids
    }
  }
  return ids;
}

export const UDEV_RULE_DIRS = ["/etc/udev/rules.d", "/usr/lib/udev/rules.d", "/lib/udev/rules.d"];

/** True if some udev rule mentions this USB id (e.g. "0483:df11"). */
export function hasUdevRule(id: string, dirs: string[] = UDEV_RULE_DIRS): boolean {
  const [vid, pid] = id.toLowerCase().split(":");
  for (const dir of dirs) {
    let files: string[];
    try {
      files = fs.readdirSync(dir).filter((f) => f.endsWith(".rules"));
    } catch {
      continue;
    }
    for (const f of files) {
      let text: string;
      try {
        text = fs.readFileSync(path.join(dir, f), "utf8");
      } catch {
        continue;
      }
      for (const line of text.split("\n")) {
        const l = line.trim().toLowerCase();
        if (l.startsWith("#")) {
          continue;
        }
        if (new RegExp(`idvendor}?=="${vid}"`).test(l) && new RegExp(`idproduct}?=="${pid}"`).test(l)) {
          return true;
        }
      }
    }
  }
  return false;
}
