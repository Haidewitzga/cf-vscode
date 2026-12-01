// Crazyflie OOT App: status bar buttons + commands for a Crazyflie
// out-of-tree firmware app, and IntelliSense from Kbuild's .cmd files.
// Writes nothing into the app folder.

import * as path from "node:path";
import * as vscode from "vscode";
import { AppState } from "./app.ts";
import { STANDARD_COMMANDS, type Action } from "./core/commands.ts";
import { detectOotApp } from "./core/makefile.ts";
import { isVsCodeSnap, snapRestore } from "./core/snapenv.ts";
import { which } from "./core/shell.ts";
import { CF_DFU_ID, CF_USB_ID, connectedUsbIds, dfuSetupCommands, hasUdevRule } from "./core/usb.ts";
import { KbuildConfigProvider } from "./intellisense.ts";
import { offerVenvPython, useVenvPython } from "./python.ts";
import { Store } from "./store.ts";
import { CrazyflieTaskProvider, TASK_TYPE, commandLine, runTask } from "./tasks.ts";

const MAKEFILE_TOOLS = "ms-vscode.makefile-tools";
const SETUP_TERMINAL = "Crazyflie USB setup";

class CrazyflieExtension implements vscode.Disposable {
  /** Created on first use, so non-Crazyflie folders get no "Crazyflie" output channel. */
  private outChannel?: vscode.OutputChannel;
  private readonly store: Store;
  private apps: AppState[] = [];
  private readonly items: Record<"build" | "flashUsb" | "flash" | "cfclient" | "clean" | "hint", vscode.StatusBarItem>;
  private readonly provider: KbuildConfigProvider;
  private cpptoolsChecked = false;
  private hintShown = false;
  /** Apps whose "flags point to missing folders" warning was shown (until fixed). */
  private readonly staleNotified = new Set<string>();
  private readonly disposables: vscode.Disposable[] = [];

  constructor(private readonly context: vscode.ExtensionContext) {
    this.store = new Store(context.storageUri);
    this.provider = new KbuildConfigProvider(context.extension.id, () => this.apps, (m) => this.log(m));

    const item = (id: string, name: string, text: string, command: string, priority: number) => {
      const it = vscode.window.createStatusBarItem(`cfVscode.${id}`, vscode.StatusBarAlignment.Left, priority);
      it.name = name;
      it.text = text;
      it.command = command;
      return it;
    };
    this.items = {
      build: item("build", "Crazyflie: Build", "$(tools) Build", "cfVscode.build", 50),
      flashUsb: item("flashUsb", "Crazyflie: Flash USB", "$(plug) Flash USB", "cfVscode.flashUsb", 49.5),
      flash: item("flash", "Crazyflie: Flash Radio", "$(broadcast) Flash Radio", "cfVscode.flash", 49),
      cfclient: item("cfclient", "Crazyflie: cfclient", "$(radio-tower) cfclient", "cfVscode.cfclient", 48),
      clean: item("clean", "Crazyflie: Clean", "$(trash) Clean", "cfVscode.clean", 47),
      hint: item("hint", "Crazyflie: IntelliSense", "$(warning) IntelliSense: build once", "cfVscode.build", 46),
    };
    this.items.hint.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
  }

  private get out(): vscode.OutputChannel {
    this.outChannel ??= vscode.window.createOutputChannel("Crazyflie");
    return this.outChannel;
  }

  log(message: string): void {
    this.out.appendLine(`[${new Date().toLocaleTimeString()}] ${message}`);
  }

  async start(): Promise<void> {
    const reg = (id: string, fn: () => unknown) =>
      this.disposables.push(vscode.commands.registerCommand(id, fn));
    reg("cfVscode.build", () => this.run("build"));
    reg("cfVscode.flash", () => this.run("flash"));
    reg("cfVscode.flashUsb", () => this.run("flashUsb"));
    reg("cfVscode.cfclient", () => this.run("cfclient"));
    reg("cfVscode.clean", () => this.run("clean"));
    reg("cfVscode.nconfig", () => this.run("nconfig"));
    reg("cfVscode.useVenvPython", () => this.useVenvPythonCommand());
    reg("cfVscode.showInfo", () => this.showInfo());

    this.disposables.push(
      vscode.tasks.registerTaskProvider(TASK_TYPE, new CrazyflieTaskProvider(() => this.apps)),
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.refreshApps()),
      vscode.window.onDidChangeActiveTextEditor(() => this.updateStatusBar()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration("cfVscode.venvPath")) {
          this.apps.forEach((a) => a.resolveTools());
          this.updateStatusBar();
        }
      }),
      vscode.tasks.onDidEndTaskProcess((e) => {
        const def = e.execution.task.definition;
        if (def.type !== TASK_TYPE) {
          return;
        }
        const state = this.apps.find((a) => {
          const scope = e.execution.task.scope;
          return typeof scope === "object" && scope.uri.toString() === a.folder.uri.toString();
        });
        if (state && ["build", "flashUsb", "flash", "clean"].includes(def.action)) {
          state.rescan();
        }
        if (def.action === "flash" && e.exitCode !== undefined && e.exitCode !== 0) {
          void vscode.window.showErrorMessage(
            "Flash Radio failed (see the terminal). Build error, or no Crazyflie in bootloader mode / no Crazyradio?",
          );
        }
        if (def.action === "flashUsb" && e.exitCode !== undefined && e.exitCode !== 0) {
          void vscode.window.showErrorMessage(
            "Flash USB failed (see the terminal). Build error, Crazyflie not connected with USB / switched off, or no USB permission?",
          );
        }
      }),
    );

    await this.refreshApps();
  }

  /** Finds the OOT apps among the workspace folders and sets everything up. */
  private async refreshApps(): Promise<void> {
    const old = new Map(this.apps.map((a) => [a.folder.uri.toString(), a]));
    const next: AppState[] = [];
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
      if (folder.uri.scheme !== "file") {
        continue;
      }
      const existing = old.get(folder.uri.toString());
      if (existing) {
        old.delete(folder.uri.toString());
        if (existing.redetect()) {
          next.push(existing);
        } else {
          existing.dispose();
        }
        continue;
      }
      const app = detectOotApp(folder.uri.fsPath);
      if (!app) {
        continue;
      }
      const state = new AppState(
        folder,
        app,
        this.store,
        (s) => this.flagsChanged(s),
        () => this.provider.changed(),
        () => void this.refreshApps(),
      );
      next.push(state);
      this.describe(state);
    }
    old.forEach((a) => a.dispose());
    this.apps = next;

    await vscode.commands.executeCommand("setContext", "cfVscode.active", this.apps.length > 0);
    this.updateStatusBar();
    if (this.apps.length === 0) {
      return;
    }

    if (!this.cpptoolsChecked) {
      this.cpptoolsChecked = true;
      if (!(await this.provider.register())) {
        this.log("C/C++ extension (ms-vscode.cpptools) not installed: no IntelliSense.");
        void this.askOnce("noCpptools", "Crazyflie: install the C/C++ extension (ms-vscode.cpptools) for IntelliSense.", "Show Extension", () =>
          vscode.commands.executeCommand("extension.open", "ms-vscode.cpptools"),
        );
      }
      this.warnMakefileTools();
    }
    this.provider.changed();
    for (const state of this.apps) {
      this.warnSetup(state);
      void offerVenvPython(state, this.store, (m) => this.log(m)).catch((e) => this.log(`Python: ${e}`));
    }
  }

  private flagsChanged(state: AppState): void {
    const n = state.index.files.size;
    this.log(
      `${state.name}: IntelliSense flags ${state.fromCache ? "from cache (no .cmd files right now)" : `from ${n} .cmd file(s)`}`,
    );
    this.provider.changed();
    this.updateStatusBar();

    const missing = state.missingIncludes;
    if (missing.length === 0) {
      this.staleNotified.delete(state.app.dir);
      return;
    }
    this.log(`${state.name}: ${missing.length} include folder(s) of the flags do not exist, e.g. ${missing[0]}. Firmware moved? Build again.`);
    if (!this.staleNotified.has(state.app.dir)) {
      this.staleNotified.add(state.app.dir);
      const base = state.app.base;
      const fix = base && !base.valid ? ` First fix CRAZYFLIE_BASE in the Makefile (now "${base.raw}"), then build.` : " Build again to update them.";
      void vscode.window
        .showWarningMessage(
          `Crazyflie: the IntelliSense flags of "${state.name}" point to folders that no longer exist (e.g. ${missing[0]}). Was the firmware moved?${fix}`,
          "Build",
        )
        .then((a) => (a === "Build" ? this.run("build") : undefined));
    }
  }

  /** The app the buttons act on: the one of the active editor, else the first. */
  private current(): AppState | undefined {
    const uri = vscode.window.activeTextEditor?.document.uri;
    if (uri && this.apps.length > 1) {
      const folder = vscode.workspace.getWorkspaceFolder(uri);
      const match = this.apps.find((a) => a.folder.uri.toString() === folder?.uri.toString());
      if (match) {
        return match;
      }
    }
    return this.apps[0];
  }

  private updateStatusBar(): void {
    const state = this.current();
    const all = Object.values(this.items);
    if (!state) {
      all.forEach((i) => i.hide());
      void vscode.commands.executeCommand("setContext", "cfVscode.hasVenv", false);
      return;
    }
    void vscode.commands.executeCommand("setContext", "cfVscode.hasVenv", !!state.tools.python);
    const where = this.apps.length > 1 ? ` in ${state.name}/` : "";
    // Tooltips show the short standard command; the terminal shows what really runs
    // (venv path, snap fix), so users can still look under the hood.
    const tip = (action: Action, title: string, extra = "") => {
      const standard = STANDARD_COMMANDS[action];
      const exact = standard === commandLine(state, action) ? "" : "\n\n*The terminal shows the exact command.*";
      return new vscode.MarkdownString(`**${title}**${where}\n\n\`\`\`sh\n${standard}\n\`\`\`${extra}${exact}`);
    };
    this.items.build.tooltip = tip("build", "Build the firmware with the app");
    this.items.flashUsb.tooltip = tip(
      "flashUsb",
      "Build + flash over the USB cable (DFU)",
      "\n\nCrazyflie **switched on and connected with USB**, no bootloader mode, no radio.",
    );
    this.items.flash.tooltip = tip(
      "flash",
      "Build + flash over the Crazyradio",
      "\n\nThe Crazyflie must be in **bootloader mode** and the Crazyradio plugged in. With many Crazyflies around prefer Flash USB: " +
        "cfloader takes the first Crazyflie in bootloader mode it finds.",
    );
    this.items.cfclient.tooltip = tip("cfclient", "Start the Crazyflie client");
    this.items.clean.tooltip = tip("clean", "Delete the build output");
    [this.items.build, this.items.flashUsb, this.items.flash, this.items.cfclient, this.items.clean].forEach((i) => i.show());
    const howItWorks =
      "The compiler flags (-I, -D, -mcpu, ...) come from the `.cmd` files Kbuild writes " +
      "next to each compiled object (`src/.myapp.o.cmd`).";
    if (state.index.isEmpty) {
      this.items.hint.text = "$(warning) IntelliSense: build once";
      this.items.hint.tooltip = new vscode.MarkdownString(`**Build once for IntelliSense.** ${howItWorks} Click to build.`);
      this.items.hint.show();
    } else if (state.missingIncludes.length > 0) {
      const base = state.app.base;
      this.items.hint.text = "$(warning) IntelliSense: build again";
      this.items.hint.tooltip = new vscode.MarkdownString(
        `**Build again for IntelliSense.** ${howItWorks} They contain absolute paths, and ` +
          `${state.missingIncludes.length} include folder(s) no longer exist, e.g.\n\n\`${state.missingIncludes[0]}\`\n\n` +
          (base && !base.valid
            ? `The firmware was probably moved: first fix \`CRAZYFLIE_BASE := ${base.raw}\` in the Makefile. `
            : "Was the firmware moved? ") +
          "Click to build.",
      );
      this.items.hint.show();
    } else {
      this.items.hint.hide();
    }
  }

  private async run(action: Action): Promise<void> {
    const state = this.current();
    if (!state) {
      void vscode.window.showWarningMessage(
        "Crazyflie: open the folder of an out-of-tree app (its Makefile includes tools/make/oot.mk).",
      );
      return;
    }
    // Look again on every click: the firmware or the venv may have moved since the folder was opened.
    if (!state.redetect()) {
      await this.refreshApps();
      void vscode.window.showWarningMessage(
        `Crazyflie: the Makefile of "${state.name}" no longer includes tools/make/oot.mk.`,
      );
      return;
    }
    this.updateStatusBar();
    if (action !== "cfclient") {
      this.warnBase(state); // make will fail too: run anyway, so its error is visible in the terminal
    }

    if (action === "flash" || action === "cfclient") {
      const tool = action === "flash" ? state.tools.cfloader : state.tools.cfclient;
      const name = action === "flash" ? "cfloader" : "cfclient";
      if (!tool.file) {
        const open = "Open Setting";
        const answer = await vscode.window.showErrorMessage(
          `${name} not found: no .venv/bin/${name} in the folders above "${state.name}" and not on PATH. ` +
            "Create a venv (e.g. uv venv && uv pip install cfclient) or set cfVscode.venvPath.",
          open,
        );
        if (answer === open) {
          await vscode.commands.executeCommand("workbench.action.openSettings", "cfVscode.venvPath");
        }
        return;
      }
    }

    if (action === "flashUsb" && !(await this.checkUsbFlash(state))) {
      return;
    }

    if (action === "flashUsb" && vscode.workspace.getConfiguration("cfVscode").get<boolean>("confirmFlash", true)) {
      const flash = "Flash";
      const answer = await vscode.window.showInformationMessage(
        "Flash the Crazyflie over USB?",
        {
          modal: true,
          detail:
            "The Crazyflie must be switched on and connected with the USB cable. No bootloader mode and no Crazyradio: " +
            "it restarts in DFU mode by itself, then dfu-util writes the firmware. Don't unplug it while flashing.\n\nThis runs:\n" +
            commandLine(state, "flashUsb"),
        },
        flash,
      );
      if (answer !== flash) {
        return;
      }
    }

    if (action === "flash" && vscode.workspace.getConfiguration("cfVscode").get<boolean>("confirmFlash", true)) {
      const flash = "Flash";
      const always = "Flash, Don't Ask Again";
      const answer = await vscode.window.showInformationMessage(
        "Flash the Crazyflie?",
        {
          modal: true,
          detail:
            "Put the Crazyflie in bootloader mode first: switch it off, then hold the power button for about 3 seconds " +
            "until the blue LEDs blink. The Crazyradio must be plugged in.\n\n" +
            "cfloader flashes the first Crazyflie in bootloader mode it finds, which with many Crazyflies around may be someone else's: " +
            "prefer Flash USB there.\n\nThis runs:\n" +
            commandLine(state, "flash"),
        },
        flash,
        always,
      );
      if (answer === always) {
        try {
          await vscode.workspace.getConfiguration("cfVscode").update("confirmFlash", false, vscode.ConfigurationTarget.Global);
        } catch (e) {
          // e.g. a syntax error in the user's settings.json: flash anyway, just keep asking
          this.log(`Could not save cfVscode.confirmFlash: ${e}`);
          void vscode.window.showWarningMessage(
            "Crazyflie: could not save \"Don't ask again\" (your user settings.json has an error). Flashing anyway.",
          );
        }
      } else if (answer !== flash) {
        return;
      }
    }

    if (action === "nconfig") {
      void vscode.window.showInformationMessage(
        "make nconfig: VS Code may catch the F-keys. Use the number keys instead: 6 = Save, 9 = Exit (F1–F9 → 1–9).",
      );
    }

    this.log(`Run ${action}: ${commandLine(state, action)}   (in ${state.app.dir})`);
    await runTask(state, action, this.apps.length > 1);
  }

  /** Logs what was detected for an app. */
  private describe(state: AppState): void {
    const { app, tools } = state;
    this.log(`Crazyflie OOT app: ${app.dir}`);
    this.log(`  Makefile: ${app.makefile}`);
    if (app.base) {
      this.log(`  CRAZYFLIE_BASE := ${app.base.raw}  ->  ${app.base.path ?? "(unknown variable)"}${app.base.valid ? "" : "  (tools/make/oot.mk NOT found)"}`);
    } else {
      this.log("  CRAZYFLIE_BASE not set in the Makefile");
    }
    this.log(`  venv: ${tools.venv ? `${tools.venv} (${tools.venvSource === "setting" ? "setting cfVscode.venvPath" : "found upwards"})` : "none"}${tools.settingInvalid ? "  (cfVscode.venvPath has no bin/cfloader: ignored)" : ""}`);
    this.log(`  cfloader: ${tools.cfloader.file ?? "NOT FOUND"} (${tools.cfloader.source})`);
    this.log(`  cfclient: ${tools.cfclient.file ?? "NOT FOUND"} (${tools.cfclient.source})`);
    this.log(`  python:   ${tools.python ?? "-"}`);
    const ids = connectedUsbIds();
    this.log(
      `  Flash USB: dfu-util ${which("dfu-util", process.env.PATH) ?? "NOT INSTALLED"}, USB rule for ${CF_DFU_ID} ${hasUdevRule(CF_DFU_ID) ? "ok" : "MISSING"}, ` +
        `Crazyflie on USB: ${ids.has(CF_DFU_ID) ? "yes (DFU mode)" : ids.has(CF_USB_ID) ? "yes" : "no"}`,
    );
    if (isVsCodeSnap(process.env)) {
      const snap = snapRestore(process.env);
      this.log(`  VS Code snap detected: cfclient runs with ${snap.unset.join(", ")} removed and ${snap.restore.join(", ")} restored`);
    }
  }

  /**
   * Before "Flash USB": firmware found (usb-bootloader.py), dfu-util installed,
   * USB permission for the DFU device, Crazyflie connected. Setup commands are
   * typed into a terminal but not run: the user reads them and presses Enter.
   */
  private async checkUsbFlash(state: AppState): Promise<boolean> {
    const base = state.app.base;
    if (!base?.valid) {
      void vscode.window.showErrorMessage(
        "Flash USB needs the firmware folder (tools/make/usb-bootloader.py): fix CRAZYFLIE_BASE in the Makefile.",
      );
      return false;
    }
    const needDfuUtil = !which("dfu-util", process.env.PATH);
    const needRule = !hasUdevRule(CF_DFU_ID);
    if (needDfuUtil || needRule) {
      const setup = dfuSetupCommands(needDfuUtil, needRule);
      const what = [
        needDfuUtil ? "dfu-util is not installed" : "",
        needRule ? `there is no USB permission rule for the Crazyflie in DFU mode (${CF_DFU_ID})` : "",
      ].filter((x) => x).join(" and ");
      const toTerminal = "Type Setup Command in Terminal";
      const anyway = "Flash Anyway";
      const buttons = needDfuUtil ? [toTerminal] : [toTerminal, anyway];
      this.log(`Flash USB setup needed (${what}):\n  ${setup}`);
      const answer = await vscode.window.showWarningMessage(
        `Flash USB: one-time setup needed, ${what}. The button types the command into a terminal (it needs sudo); check it and press Enter, then click Flash USB again.`,
        ...buttons,
      );
      if (answer === toTerminal) {
        // Always a fresh terminal: typing into an old one would append to a command
        // typed there before ("udevadm triggersudo apt ...").
        vscode.window.terminals.filter((t) => t.name === SETUP_TERMINAL).forEach((t) => t.dispose());
        const term = vscode.window.createTerminal({ name: SETUP_TERMINAL, cwd: state.app.dir });
        term.show();
        term.sendText(setup, false); // not executed: the user presses Enter
        return false;
      }
      if (answer !== anyway) {
        return false;
      }
    }
    const ids = connectedUsbIds();
    if (!ids.has(CF_USB_ID) && !ids.has(CF_DFU_ID)) {
      void vscode.window.showErrorMessage(
        "Flash USB: no Crazyflie found on USB. Connect it with a USB cable (data cable, not a charge-only one) and switch it on.",
      );
      return false;
    }
    return true;
  }

  /** Warns if CRAZYFLIE_BASE is missing or does not point to the firmware (moved, not cloned). */
  private warnBase(state: AppState): void {
    const base = state.app.base;
    const makefile = path.basename(state.app.makefile);
    if (!base) {
      void vscode.window.showWarningMessage(`Crazyflie: no CRAZYFLIE_BASE in the ${makefile} of "${state.name}".`);
    } else if (!base.valid) {
      this.log(`Warning: CRAZYFLIE_BASE "${base.raw}" -> ${base.path ?? "?"}: tools/make/oot.mk not found`);
      void vscode.window.showWarningMessage(
        `Crazyflie: CRAZYFLIE_BASE := ${base.raw} (in the ${makefile} of "${state.name}") points to ${base.path ?? "an unknown folder"}, ` +
          "which has no tools/make/oot.mk, so make will fail. Was the firmware moved? Fix that line in the Makefile.",
      );
    }
  }

  private warnSetup(state: AppState): void {
    this.warnBase(state);
    if (state.index.isEmpty && !this.hintShown) {
      this.hintShown = true;
      void vscode.window
        .showInformationMessage(
          `Crazyflie: build "${state.name}" once for IntelliSense (the compiler flags come from the build).`,
          "Build",
        )
        .then((a) => (a === "Build" ? this.run("build") : undefined));
    }
  }

  /**
   * Makefile Tools also offers IntelliSense for folders with a Makefile. With two
   * providers the C/C++ extension asks which one to use, and answering writes
   * .vscode/settings.json into the app folder.
   */
  private warnMakefileTools(): void {
    if (!vscode.extensions.getExtension(MAKEFILE_TOOLS)) {
      return;
    }
    this.log("Makefile Tools is enabled: it competes for IntelliSense. Disable it for this workspace.");
    void this.askOnce(
      "makefileTools",
      'Crazyflie: the "Makefile Tools" extension is enabled and competes for IntelliSense (the C/C++ extension would ask which one to use and save the answer in .vscode/settings.json). Close its popups with ✕ (its button "Not for this workspace" writes .vscode/settings.json), then disable it for this workspace: Show Makefile Tools → gear → Disable (Workspace), and reload the window.',
      "Show Makefile Tools",
      () => vscode.commands.executeCommand("extension.open", MAKEFILE_TOOLS),
    );
  }

  /** Shows a message once per workspace (remembered in extension storage). */
  private async askOnce(key: string, message: string, button: string, action: () => unknown): Promise<void> {
    if (this.store.get<boolean>(`asked:${key}`)) {
      return;
    }
    const never = "Don't Show Again";
    const answer = await vscode.window.showWarningMessage(message, button, never);
    if (answer === button) {
      await action();
    } else if (answer === never) {
      this.store.set(`asked:${key}`, true);
    }
  }

  private async useVenvPythonCommand(): Promise<void> {
    const state = this.current();
    if (!state) {
      return;
    }
    const result = await useVenvPython(state);
    const messages: Record<typeof result, string> = {
      set: `Python interpreter for "${state.name}": ${state.tools.python} (saved by the Python extension, not in the folder).`,
      already: `The .venv Python is already selected for "${state.name}".`,
      "no-python-ext": "The Python extension (ms-python.python) is not installed.",
      "no-venv": "No .venv with cfloader found above this folder (or set cfVscode.venvPath).",
      unsupported:
        "Skipped: with the Python Environments extension the choice may be saved in .vscode/settings.json. Use \"Python: Select Interpreter\" yourself if that is fine.",
    };
    void vscode.window.showInformationMessage(messages[result]);
  }

  private showInfo(): void {
    for (const state of this.apps) {
      state.resolveTools();
      this.describe(state);
      this.log(`  IntelliSense: ${state.index.isEmpty ? "no flags yet (build once)" : `${state.index.files.size} compiled file(s)${state.fromCache ? " (cached)" : ""}`}`);
      for (const [file, flags] of state.index.files) {
        this.log(`    ${path.relative(state.app.dir, file)}: ${flags.compiler}, ${flags.includePath.length} -I, ${flags.defines.length} -D, ${flags.standard ?? "no -std"}, ${flags.compilerArgs.filter((a) => a.startsWith("-m")).join(" ")}`);
      }
      for (const action of ["build", "flashUsb", "flash", "cfclient", "clean", "nconfig"] as Action[]) {
        this.log(`  ${action.padEnd(8)}: ${commandLine(state, action)}`);
      }
    }
    if (this.apps.length === 0) {
      this.log("No Crazyflie OOT app in this workspace (needs a Makefile that includes tools/make/oot.mk).");
    }
    this.out.show(true);
  }

  dispose(): void {
    this.apps.forEach((a) => a.dispose());
    Object.values(this.items).forEach((i) => i.dispose());
    this.disposables.forEach((d) => d.dispose());
    this.provider.dispose();
    this.outChannel?.dispose();
  }
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const ext = new CrazyflieExtension(context);
  context.subscriptions.push(ext);
  await ext.start();
}

export function deactivate(): void {
  // everything is disposed through context.subscriptions
}
