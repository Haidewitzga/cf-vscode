// cpptools CustomConfigurationProvider: gives the C/C++ extension the exact
// -I/-D/-std/-mcpu flags Kbuild used (from the .cmd files), so nothing like
// c_cpp_properties.json or compile_commands.json is needed in the project.
//
// cpptools picks a provider automatically (without writing any setting) when
// exactly one provider is registered and the folder has no C/C++ configuration.

import * as path from "node:path";
import * as vscode from "vscode";
import {
  getCppToolsApi,
  Version,
  type CppToolsApi,
  type CustomConfigurationProvider,
  type SourceFileConfiguration,
  type SourceFileConfigurationItem,
  type WorkspaceBrowseConfiguration,
} from "vscode-cpptools";
import { isAppPath, type CompileFlags } from "./core/kbuild.ts";
import { which } from "./core/shell.ts";
import type { AppState } from "./app.ts";

const C_LIKE = new Set([".c", ".h", ".cpp", ".cc", ".cxx", ".hpp", ".hh", ".hxx", ".S", ".s", ".inc"]);
const CXX = new Set([".cpp", ".cc", ".cxx", ".hpp", ".hh", ".hxx"]);

export class KbuildConfigProvider implements CustomConfigurationProvider {
  readonly name = "Crazyflie OOT App (Kbuild)";
  readonly extensionId: string;
  private api?: CppToolsApi;
  private readonly compilerCache = new Map<string, string | undefined>();

  constructor(
    extensionId: string,
    private readonly apps: () => AppState[],
    private readonly log: (msg: string) => void,
  ) {
    this.extensionId = extensionId;
  }

  /** Registers with cpptools. Returns false if the C/C++ extension is missing. */
  async register(): Promise<boolean> {
    if (this.api) {
      return true;
    }
    try {
      this.api = await getCppToolsApi(Version.v6);
    } catch (e) {
      this.log(`C/C++ extension API not available: ${e}`);
    }
    if (!this.api) {
      return false;
    }
    this.api.registerCustomConfigurationProvider(this);
    this.api.notifyReady(this);
    this.log("Registered as IntelliSense configuration provider for the C/C++ extension.");
    return true;
  }

  /** Tells cpptools to ask again (flags changed, new file, ...). */
  changed(): void {
    if (!this.api) {
      return;
    }
    this.api.didChangeCustomConfiguration(this);
    this.api.didChangeCustomBrowseConfiguration(this);
  }

  /** Absolute compiler path (cpptools asks it for built-in includes/defines). */
  private compilerPath(name: string): string | undefined {
    if (!this.compilerCache.has(name)) {
      const found = which(name, process.env.PATH);
      if (!found) {
        this.log(`Compiler "${name}" not found on PATH: IntelliSense will miss its built-in headers (stdint.h, ...).`);
      }
      this.compilerCache.set(name, found);
    }
    return this.compilerCache.get(name);
  }

  /** The app and flags for a file in an app (or in its CRAZYFLIE_BASE firmware). */
  private lookup(uri: vscode.Uri): { app: AppState; flags: CompileFlags } | undefined {
    if (uri.scheme !== "file" || !C_LIKE.has(path.extname(uri.fsPath))) {
      return undefined;
    }
    const file = uri.fsPath;
    const apps = this.apps();
    for (const app of apps) {
      if (isAppPath(app.app.dir, file)) {
        const flags = app.index.flagsFor(file);
        return flags ? { app, flags } : undefined;
      }
    }
    // Firmware sources/headers opened with "Go to Definition": same flags as the app.
    for (const app of apps) {
      const base = app.app.base?.path;
      if (base && !path.relative(base, file).startsWith("..")) {
        const flags = app.index.template();
        return flags ? { app, flags } : undefined;
      }
    }
    return undefined;
  }

  private configuration(file: string, flags: CompileFlags): SourceFileConfiguration {
    const isCxx = CXX.has(path.extname(file));
    let standard = flags.standard;
    if (standard && isCxx !== standard.includes("++")) {
      standard = undefined; // C flags for a C++ file (or the other way round)
    }
    return {
      includePath: flags.includePath,
      defines: flags.defines,
      forcedInclude: flags.forcedInclude,
      standard: standard as SourceFileConfiguration["standard"],
      intelliSenseMode: "gcc-arm",
      compilerPath: this.compilerPath(flags.compiler),
      compilerArgs: flags.compilerArgs,
    };
  }

  async canProvideConfiguration(uri: vscode.Uri): Promise<boolean> {
    return this.lookup(uri) !== undefined;
  }

  async provideConfigurations(uris: vscode.Uri[]): Promise<SourceFileConfigurationItem[]> {
    const items: SourceFileConfigurationItem[] = [];
    for (const uri of uris) {
      const found = this.lookup(uri);
      if (found) {
        items.push({ uri, configuration: this.configuration(uri.fsPath, found.flags) });
      }
    }
    return items;
  }

  private browse(apps: AppState[]): WorkspaceBrowseConfiguration | null {
    const withFlags = apps.filter((a) => !a.index.isEmpty);
    if (withFlags.length === 0) {
      return null;
    }
    const browsePath = new Set<string>();
    for (const a of withFlags) {
      browsePath.add(a.app.dir);
      a.index.allIncludePaths().forEach((p) => browsePath.add(p));
    }
    const template = withFlags[0].index.template()!;
    return {
      browsePath: [...browsePath],
      compilerPath: this.compilerPath(template.compiler),
      compilerArgs: template.compilerArgs,
      standard: template.standard as WorkspaceBrowseConfiguration["standard"],
    };
  }

  async canProvideBrowseConfiguration(): Promise<boolean> {
    return this.apps().some((a) => !a.index.isEmpty);
  }

  async provideBrowseConfiguration(): Promise<WorkspaceBrowseConfiguration | null> {
    return this.browse(this.apps());
  }

  async canProvideBrowseConfigurationsPerFolder(): Promise<boolean> {
    return true;
  }

  async provideFolderBrowseConfiguration(uri: vscode.Uri): Promise<WorkspaceBrowseConfiguration | null> {
    return this.browse(this.apps().filter((a) => a.folder.uri.toString() === uri.toString()));
  }

  dispose(): void {
    // cpptools drops the provider when the API object is disposed
    this.api?.dispose();
    this.api = undefined;
  }
}
