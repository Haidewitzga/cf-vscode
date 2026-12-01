// One Crazyflie OOT app = one workspace folder whose Makefile includes
// tools/make/oot.mk. Holds the detected paths and the IntelliSense flags.

import * as vscode from "vscode";
import { detectOotApp, type OotApp } from "./core/makefile.ts";
import { FlagIndex, isAppPath, scanApp, type FlagIndexData } from "./core/kbuild.ts";
import { resolveTools, type Tools } from "./core/venv.ts";
import type { Store } from "./store.ts";

export class AppState implements vscode.Disposable {
  index = new FlagIndex();
  /** True if the flags come from the cache (e.g. after "make clean"). */
  fromCache = false;
  /** -I folders of the flags that do not exist (firmware moved?): rebuild needed. */
  missingIncludes: string[] = [];
  tools: Tools;
  private readonly disposables: vscode.Disposable[] = [];
  private rescanTimer?: NodeJS.Timeout;

  constructor(
    readonly folder: vscode.WorkspaceFolder,
    public app: OotApp,
    private readonly store: Store,
    private readonly onFlagsChanged: (state: AppState) => void,
    private readonly onSourcesChanged: () => void,
    onMakefileChanged: () => void,
  ) {
    this.tools = this.resolveTools();
    this.rescan();

    const dir = app.dir;
    // Kbuild rewrites src/.<name>.o.cmd whenever it compiles <name>.c
    const cmdWatcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(dir, "**/.*.o.cmd"));
    const onCmd = (uri: vscode.Uri) => {
      if (isAppPath(dir, uri.fsPath)) {
        this.scheduleRescan();
      }
    };
    cmdWatcher.onDidCreate(onCmd);
    cmdWatcher.onDidChange(onCmd);
    cmdWatcher.onDidDelete(onCmd);

    // New/removed sources: they get the flags of the other app files right away
    const srcWatcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(dir, "**/*.{c,h,S,cpp,cc,hpp}"),
      false,
      true,
      false,
    );
    const onSrc = (uri: vscode.Uri) => {
      if (isAppPath(dir, uri.fsPath)) {
        this.onSourcesChanged();
      }
    };
    srcWatcher.onDidCreate(onSrc);
    srcWatcher.onDidDelete(onSrc);

    const mkWatcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(dir, "{GNUmakefile,makefile,Makefile}"),
    );
    mkWatcher.onDidChange(onMakefileChanged);
    mkWatcher.onDidCreate(onMakefileChanged);
    mkWatcher.onDidDelete(onMakefileChanged);

    this.disposables.push(cmdWatcher, srcWatcher, mkWatcher);
  }

  get name(): string {
    return this.folder.name;
  }

  private get cacheKey(): string {
    return `flags:${this.app.dir}`;
  }

  resolveTools(): Tools {
    const setting = vscode.workspace.getConfiguration("cfVscode", this.folder.uri).get<string>("venvPath", "");
    this.tools = resolveTools(this.app.dir, setting, process.env.PATH);
    return this.tools;
  }

  /** Re-reads the Makefile (CRAZYFLIE_BASE may have changed). False if no longer an OOT app. */
  redetect(): boolean {
    const app = detectOotApp(this.folder.uri.fsPath);
    if (!app) {
      return false;
    }
    this.app = app;
    this.resolveTools();
    this.rescan();
    return true;
  }

  scheduleRescan(delayMs = 400): void {
    clearTimeout(this.rescanTimer);
    this.rescanTimer = setTimeout(() => this.rescan(), delayMs);
  }

  /** Reads all .cmd files. Falls back to the last flags seen (cache) if there are none. */
  rescan(): void {
    clearTimeout(this.rescanTimer);
    const before = JSON.stringify(this.index.toJSON());
    let index = scanApp(this.app.dir, this.app.base?.path ?? this.app.dir);
    let fromCache = false;
    if (index.isEmpty) {
      const cached = this.store.get<FlagIndexData>(this.cacheKey);
      if (cached && Object.keys(cached.files ?? {}).length > 0) {
        index = new FlagIndex(cached);
        fromCache = true;
      }
    } else {
      this.store.set(this.cacheKey, index.toJSON());
    }
    const missing = index.missingIncludePaths();
    const changed =
      JSON.stringify(index.toJSON()) !== before ||
      fromCache !== this.fromCache ||
      missing.join("\n") !== this.missingIncludes.join("\n");
    this.index = index;
    this.fromCache = fromCache;
    this.missingIncludes = missing;
    if (changed) {
      this.onFlagsChanged(this);
    }
  }

  dispose(): void {
    clearTimeout(this.rescanTimer);
    this.disposables.forEach((d) => d.dispose());
  }
}
