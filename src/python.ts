// Offers the .venv's Python to the Python extension (for cflib
// scripts). The Python extension stores this choice in its own storage
// (not in .vscode/settings.json), so nothing is written into the app folder.

import * as path from "node:path";
import * as vscode from "vscode";
import type { AppState } from "./app.ts";
import type { Store } from "./store.ts";

const PYTHON_EXT = "ms-python.python";

interface PythonExtensionApi {
  environments?: {
    getActiveEnvironmentPath(resource?: vscode.Uri | vscode.WorkspaceFolder): { id: string; path: string };
    updateActiveEnvironmentPath(path: string, resource?: vscode.Uri | vscode.WorkspaceFolder): Promise<void>;
  };
}

type Result = "set" | "already" | "no-python-ext" | "no-venv" | "unsupported";

async function pythonApi(): Promise<PythonExtensionApi["environments"] | "no-python-ext" | "unsupported"> {
  const ext = vscode.extensions.getExtension<PythonExtensionApi>(PYTHON_EXT);
  if (!ext) {
    return "no-python-ext";
  }
  // With the new "Python Environments" extension the selection may be saved
  // as a setting in .vscode/settings.json. Not worth the risk: skip.
  if (vscode.workspace.getConfiguration("python").get<boolean>("useEnvironmentsExtension", false)) {
    return "unsupported";
  }
  const api = ext.isActive ? ext.exports : await ext.activate();
  return api?.environments ?? "unsupported";
}

function samePath(a: string, b: string): boolean {
  return path.resolve(a) === path.resolve(b);
}

async function isAlreadySelected(env: NonNullable<PythonExtensionApi["environments"]>, state: AppState): Promise<boolean> {
  const venv = state.tools.venv!;
  const current = env.getActiveEnvironmentPath(state.folder)?.path ?? "";
  return samePath(current, state.tools.python!) || samePath(current, venv) || current.startsWith(venv + path.sep);
}

/** Selects <venv>/bin/python for this folder in the Python extension. */
export async function useVenvPython(state: AppState): Promise<Result> {
  if (!state.tools.venv || !state.tools.python) {
    return "no-venv";
  }
  const env = await pythonApi();
  if (env === "no-python-ext" || env === "unsupported" || env === undefined) {
    return env ?? "unsupported";
  }
  if (await isAlreadySelected(env, state)) {
    return "already";
  }
  await env.updateActiveEnvironmentPath(state.tools.python, state.folder);
  return "set";
}

/** Once per app folder: asks whether to use the venv Python. */
export async function offerVenvPython(state: AppState, store: Store, log: (m: string) => void): Promise<void> {
  if (!state.tools.venv || !state.tools.python || state.tools.venvSource === undefined) {
    return;
  }
  if (!vscode.workspace.getConfiguration("cfVscode").get<boolean>("offerVenvPython", true)) {
    return;
  }
  const key = `pythonOffered:${state.app.dir}`;
  if (store.get<boolean>(key)) {
    return;
  }
  const env = await pythonApi().catch(() => "unsupported" as const);
  if (env === "no-python-ext") {
    return;
  }
  if (env === "unsupported" || env === undefined) {
    log("Venv Python not offered: the Python extension uses the Python Environments extension, which may save the choice in .vscode/settings.json. Select it yourself: Python: Select Interpreter.");
    return;
  }
  if (await isAlreadySelected(env, state)) {
    return;
  }
  const use = "Use .venv Python";
  const never = "Don't Ask Again";
  const answer = await vscode.window.showInformationMessage(
    `Crazyflie: use the Python of ${state.tools.venv} (cflib, cfclient) for Python files in "${state.name}"? The Python extension remembers this itself; nothing is written into the folder.`,
    use,
    "Not Now",
    never,
  );
  if (answer === use) {
    await env.updateActiveEnvironmentPath(state.tools.python, state.folder);
    log(`Python interpreter for ${state.name}: ${state.tools.python}`);
    store.set(key, true);
  } else if (answer === never) {
    store.set(key, true);
  }
}
