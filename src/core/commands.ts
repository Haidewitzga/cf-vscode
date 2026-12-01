// The exact commands each button runs. They are shown as-is in the
// terminal ("Executing task: make -j$(nproc)"), so users see what happens.

import * as path from "node:path";
import { commandPath, shQuote } from "./shell.ts";
import { snapRestore, withSnapEnvRestored } from "./snapenv.ts";
import type { Tool } from "./venv.ts";

/** flash = over the radio (Crazyradio, cfloader), flashUsb = over the USB cable (DFU). */
export type Action = "build" | "flashUsb" | "flash" | "cfclient" | "clean" | "nconfig";

/** make -j$(nproc)  (one compile job per CPU core) */
export const BUILD_COMMAND = "make -j$(nproc)";
export const CLEAN_COMMAND = "make clean";
export const NCONFIG_COMMAND = "make nconfig";

/** How a tool appears in a command: relative path into the venv, or the bare name if on PATH. */
export function toolCommand(appDir: string, name: string, tool: Tool): string {
  if (!tool.file) {
    return name;
  }
  if (tool.source === "path") {
    return name;
  }
  return commandPath(appDir, tool.file);
}

/** make -j$(nproc) && cfloader flash build/cf2.bin stm32-fw */
export function flashCommand(appDir: string, cfloader: Tool): string {
  return `${BUILD_COMMAND} && ${toolCommand(appDir, "cfloader", cfloader)} flash build/cf2.bin stm32-fw`;
}

/**
 * dfu-util writes build/cf2.bin right after the bootloader (0x08004000) of the
 * STM32 in DFU mode (USB id 0483:df11); ":leave" then starts the new firmware.
 * -w waits until the Crazyflie shows up in DFU mode (it restarts after step 2).
 */
export const DFU_COMMAND = "dfu-util -w -d 0483:df11 -a 0 -s 0x08004000:leave -D build/cf2.bin";

/**
 * Flash over USB, like the firmware's "make flash_dfu":
 *   make -j$(nproc) && ../../../.venv/bin/python ../../../crazyflie-firmware/tools/make/usb-bootloader.py && dfu-util ...
 * usb-bootloader.py (needs pyusb, which the venv has through cflib) asks the
 * running Crazyflie over USB to restart in DFU mode. Skipped if it already is.
 */
export function flashUsbCommand(appDir: string, python: Tool, crazyflieBase: string, alreadyInDfu: boolean): string {
  const parts = [BUILD_COMMAND];
  if (!alreadyInDfu) {
    const script = commandPath(appDir, path.join(crazyflieBase, "tools", "make", "usb-bootloader.py"));
    parts.push(`${toolCommand(appDir, "python3", python)} ${script}`);
  }
  parts.push(DFU_COMMAND);
  return parts.join(" && ");
}

/**
 * The short standard commands (venv activated, so no paths),
 * shown in the button tooltips. The terminal shows what really runs.
 */
export const STANDARD_COMMANDS: Record<Action, string> = {
  build: BUILD_COMMAND,
  flash: `${BUILD_COMMAND}\ncfloader flash build/cf2.bin stm32-fw`,
  // not in the slides: the firmware's "make flash_dfu"
  flashUsb: `${BUILD_COMMAND}\npython usb-bootloader.py\ndfu-util -d 0483:df11 -a 0 -s 0x08004000:leave -D build/cf2.bin`,
  cfclient: "cfclient",
  clean: CLEAN_COMMAND,
  nconfig: NCONFIG_COMMAND,
};

/** cfclient (with the snap's GTK/GLib variables undone, see snapenv.ts) */
export function cfclientCommand(appDir: string, cfclient: Tool, env: NodeJS.ProcessEnv): string {
  return withSnapEnvRestored(toolCommand(appDir, "cfclient", cfclient), env);
}

/** Shell comments printed before cfclient in the snap, explaining the env(1) part. */
export const SNAP_EXPLANATION = [
  "# WORKAROUND, only needed because this VS Code is installed as a snap.",
  "# A snap is an app package (Ubuntu App Center / 'snap install') that brings its own",
  "# copies of system libraries. To use them, the VS Code snap sets GTK/GLib variables,",
  "# and every program started from its terminal inherits them: cfclient then loads the",
  "# snap's old libraries and crashes. env starts cfclient with those variables fixed:",
  "#   -u NAME                         remove a variable the snap added",
  '#   NAME="$NAME_VSCODE_SNAP_ORIG"   put back the value from before the snap',
  "# Without the snap the command is just: cfclient",
];

/**
 * What the cfclient task runs. Outside the snap: just the command (the task
 * terminal echoes it). In the snap: prints the explanation and the command,
 * one env option per line ("\" continuations, so it can be copied as is),
 * then runs that same command. `print` tells the task not to echo it again.
 */
export function cfclientTask(appDir: string, cfclient: Tool, env: NodeJS.ProcessEnv): { command: string; print: boolean } {
  const program = toolCommand(appDir, "cfclient", cfclient);
  const command = withSnapEnvRestored(program, env);
  if (command === program) {
    return { command, print: false };
  }
  const r = snapRestore(env);
  const options = [...r.unset.map((n) => `-u ${n}`), ...r.restore.map((n) => `${n}="$${n}_VSCODE_SNAP_ORIG"`)];
  // the printed lines are the same words as `command`, only laid out over several lines
  if (["env", ...options, program].join(" ") !== command) {
    throw new Error(`cfclient: printed and executed command differ: ${command}`);
  }
  const lines = [...SNAP_EXPLANATION, "env \\", ...options.map((o) => `    ${o} \\`), `    ${program}`];
  return { command: `printf '%s\\n' ${lines.map(shQuote).join(" ")} && ${command}`, print: true };
}
