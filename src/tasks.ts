// Runs the standard commands as VS Code tasks (built into VS Code, no Tasks
// extension). The task terminal prints the exact command first:
//   *  Executing task: make -j$(nproc)
// and gcc errors go to the Problems panel ($cf-gcc problem matcher).

import * as vscode from "vscode";
import {
  BUILD_COMMAND,
  CLEAN_COMMAND,
  NCONFIG_COMMAND,
  cfclientCommand,
  cfclientTask,
  flashCommand,
  flashUsbCommand,
  type Action,
} from "./core/commands.ts";
import { CF_DFU_ID, connectedUsbIds } from "./core/usb.ts";
import type { AppState } from "./app.ts";

export const TASK_TYPE = "crazyflie";
export const ACTIONS: Action[] = ["build", "flashUsb", "flash", "cfclient", "clean", "nconfig"];

/** build, flash and clean all run make in the same folder: one at a time. */
export const MAKE_ACTIONS = new Set<Action>(["build", "flashUsb", "flash", "clean"]);

interface CrazyflieTaskDefinition extends vscode.TaskDefinition {
  action: Action;
}

const LABELS: Record<Action, string> = {
  build: "Build",
  flashUsb: "Flash USB",
  flash: "Flash Radio",
  cfclient: "cfclient",
  clean: "Clean",
  nconfig: "nconfig",
};

/** The command line a button runs, exactly as it appears in the terminal. */
export function commandLine(state: AppState, action: Action): string {
  const dir = state.app.dir;
  switch (action) {
    case "build":
      return BUILD_COMMAND;
    case "flash":
      return flashCommand(dir, state.tools.cfloader);
    case "flashUsb": {
      const t = state.tools;
      const python = t.python && t.venvSource ? { file: t.python, source: t.venvSource } : { source: "missing" as const };
      // an invalid CRAZYFLIE_BASE is reported before running (see extension.ts)
      const base = state.app.base?.path ?? "$CRAZYFLIE_BASE";
      return flashUsbCommand(dir, python, base, connectedUsbIds().has(CF_DFU_ID));
    }
    case "cfclient":
      return cfclientCommand(dir, state.tools.cfclient, process.env);
    case "clean":
      return CLEAN_COMMAND;
    case "nconfig":
      return NCONFIG_COMMAND;
  }
}

export function createTask(state: AppState, action: Action, multiApp: boolean): vscode.Task {
  const definition: CrazyflieTaskDefinition = { type: TASK_TYPE, action };
  // cfclient in the snap prints an explanation + the command itself (so the task must not echo it too)
  const cf = action === "cfclient" ? cfclientTask(state.app.dir, state.tools.cfclient, process.env) : undefined;
  const execution = new vscode.ShellExecution(cf ? cf.command : commandLine(state, action), { cwd: state.app.dir });
  const name = multiApp ? `${LABELS[action]} (${state.name})` : LABELS[action];
  const compiles = action === "build" || action === "flash" || action === "flashUsb";
  const matchers = compiles ? ["$cf-gcc"] : [];
  const task = new vscode.Task(definition, state.folder, name, TASK_TYPE, execution, matchers);

  if (action === "cfclient" || action === "nconfig") {
    task.presentationOptions = {
      reveal: vscode.TaskRevealKind.Always,
      panel: vscode.TaskPanelKind.Dedicated,
      focus: action === "nconfig",
      echo: !cf?.print,
      clear: true,
      showReuseMessage: false,
    };
  } else {
    task.presentationOptions = {
      reveal: vscode.TaskRevealKind.Always,
      panel: vscode.TaskPanelKind.Shared,
      focus: false,
      echo: true,
      clear: true,
      showReuseMessage: false,
    };
  }
  if (compiles) {
    task.group = vscode.TaskGroup.Build;
  } else if (action === "clean") {
    task.group = vscode.TaskGroup.Clean;
  }
  return task;
}

function sameApp(execution: vscode.TaskExecution, state: AppState): boolean {
  const scope = execution.task.scope;
  return typeof scope === "object" && scope.uri.toString() === state.folder.uri.toString();
}

function runningAction(execution: vscode.TaskExecution): Action | undefined {
  const def = execution.task.definition;
  return def.type === TASK_TYPE ? (def.action as Action) : undefined;
}

/** Starts the task; if make is already running in this app, asks to stop it first. */
export async function runTask(state: AppState, action: Action, multiApp: boolean): Promise<void> {
  const running = vscode.tasks.taskExecutions.filter((e) => sameApp(e, state));

  if (action === "cfclient" && running.some((e) => runningAction(e) === "cfclient")) {
    void vscode.window.showInformationMessage("cfclient is already running (see its terminal).");
    return;
  }
  const busy = running.find((e) => {
    const a = runningAction(e);
    return a !== undefined && (a === action || (MAKE_ACTIONS.has(a) && MAKE_ACTIONS.has(action)));
  });
  if (busy) {
    const stop = "Stop and Run";
    const answer = await vscode.window.showWarningMessage(
      `"${busy.task.name}" is still running. Stop it and run "${LABELS[action]}"?`,
      stop,
    );
    if (answer !== stop) {
      return;
    }
    await terminateAndWait(busy);
  }
  await vscode.tasks.executeTask(createTask(state, action, multiApp));
}

function terminateAndWait(execution: vscode.TaskExecution): Promise<void> {
  return new Promise((resolve) => {
    const sub = vscode.tasks.onDidEndTask((e) => {
      if (e.execution === execution) {
        sub.dispose();
        clearTimeout(timer);
        resolve();
      }
    });
    const timer = setTimeout(() => {
      sub.dispose();
      resolve();
    }, 5000);
    execution.terminate();
  });
}

/** Makes the tasks also appear in "Tasks: Run Task" / "Run Build Task" (Ctrl+Shift+B). */
export class CrazyflieTaskProvider implements vscode.TaskProvider {
  constructor(private readonly apps: () => AppState[]) {}

  provideTasks(): vscode.Task[] {
    const apps = this.apps();
    return apps.flatMap((s) => ACTIONS.map((a) => createTask(s, a, apps.length > 1)));
  }

  resolveTask(task: vscode.Task): vscode.Task | undefined {
    const action = task.definition.action as Action;
    if (!ACTIONS.includes(action)) {
      return undefined;
    }
    const apps = this.apps();
    const scope = task.scope;
    const state =
      typeof scope === "object" ? apps.find((s) => s.folder.uri.toString() === scope.uri.toString()) : apps[0];
    if (!state) {
      return undefined;
    }
    const resolved = createTask(state, action, apps.length > 1);
    // keep the original definition object (VS Code matches tasks by it)
    return new vscode.Task(
      task.definition,
      resolved.scope ?? state.folder,
      resolved.name,
      TASK_TYPE,
      resolved.execution,
      resolved.problemMatchers,
    );
  }
}
