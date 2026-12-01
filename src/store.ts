// Extension state as a small JSON file in context.storageUri (VS Code's
// per-workspace storage folder, outside the project). Never in the app folder.

import * as fs from "node:fs";
import * as path from "node:path";
import type * as vscode from "vscode";

export class Store {
  private data: Record<string, unknown> = {};
  private readonly file?: string;

  constructor(storageUri: vscode.Uri | undefined) {
    if (!storageUri) {
      return; // no workspace: keep state in memory only
    }
    this.file = path.join(storageUri.fsPath, "state.json");
    try {
      this.data = JSON.parse(fs.readFileSync(this.file, "utf8"));
    } catch {
      this.data = {};
    }
  }

  get<T>(key: string): T | undefined {
    return this.data[key] as T | undefined;
  }

  set(key: string, value: unknown): void {
    if (value === undefined) {
      delete this.data[key];
    } else {
      this.data[key] = value;
    }
    if (!this.file) {
      return;
    }
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(this.data));
      fs.renameSync(tmp, this.file);
    } catch {
      // state is only a convenience (cache, "don't ask again")
    }
  }
}
