# Crazyflie OOT App for VS Code (cf-vscode)

One-click VS Code setup for **Crazyflie out-of-tree (OOT) firmware apps**: status bar
buttons for **Build / Flash / cfclient / Clean**, and working **IntelliSense** (`FreeRTOS.h`,
`debug.h`, `log.h`, … resolve; no red squiggles).

It writes **nothing into your app folder**: no `.vscode/`, no
`compile_commands.json`, no `c_cpp_properties.json`, no workspace settings. The app
stays untouched.

## Install

Download `cf-vscode-x.y.z.vsix` from the
[Releases](https://github.com/Haidewitzga/cf-vscode/releases) page, then:

```sh
code --install-extension cf-vscode-x.y.z.vsix
```

You also need the **C/C++** extension (`ms-vscode.cpptools`) for IntelliSense. The
Tasks extension (`actboy168.tasks`) is **not** needed.

Then open the app folder itself (the one with the `Makefile`):

```sh
code ~/crazyflie/workspace/apps/myapp
```

The extension only wakes up when the opened folder has a `Makefile` that includes
`tools/make/oot.mk`, i.e. a Crazyflie OOT app like:

```make
CRAZYFLIE_BASE := ../../../crazyflie-firmware
OOT_CONFIG := $(PWD)/app-config
include $(CRAZYFLIE_BASE)/tools/make/oot.mk
```

In any other folder it does nothing.

## What each button runs

Every button runs the **standard command** as a VS Code task, inside the app folder.
The terminal first prints the exact command (` *  Executing task: make -j$(nproc)`),
so you always see what happens under the hood. Hovering over a button shows the
short standard command (`cfclient`, `cfloader flash …`); the terminal
shows the exact one, with the venv path and, for cfclient, the snap fix.

| Button | Command (run in the app folder) | Notes |
|---|---|---|
| **Build** | `make -j$(nproc)` | Builds the firmware with your app into `build/cf2.bin`. `-j$(nproc)`: one compile job per CPU core. gcc errors also appear in the *Problems* panel. |
| **Flash USB** | `make -j$(nproc) && ../../../.venv/bin/python ../../../crazyflie-firmware/tools/make/usb-bootloader.py && dfu-util -w -d 0483:df11 -a 0 -s 0x08004000:leave -D build/cf2.bin` | Build, then flash over the **USB cable** (DFU), like the firmware's `make flash_dfu`. Crazyflie switched on and connected with USB; no bootloader mode, no radio. One-time setup, see [Flashing over USB](#flashing-over-usb). |
| **Flash Radio** | `make -j$(nproc) && ../../../.venv/bin/cfloader flash build/cf2.bin stm32-fw` | Build, then flash over the Crazyradio with `cfloader` (the usual way). The Crazyflie must be in **bootloader mode**: switch it off, then hold the power button ~3 s until the blue LEDs blink. |
| **cfclient** | `../../../.venv/bin/cfclient` | Starts the Crazyflie client. In the VS Code *snap* it is prefixed with `env -u …` (see below). |
| **Clean** | `make clean` | Deletes the build output. |
| *(palette only)* **Crazyflie: Configure Firmware** | `make nconfig` | Interactive Kconfig menu in a terminal. VS Code may catch the F-keys: use the **number keys** instead (`6` = Save, `9` = Exit). |

`../../../.venv/bin/cfloader` is the path of the shared venv **relative to the app
folder**, so the venv does not have to be activated. Your path may differ (see
*How paths are found*). Both Flash buttons ask before flashing (setting `cfVscode.confirmFlash`). All commands are also in the Command Palette
(`Ctrl+Shift+P` → "Crazyflie: …"), in *Terminal → Run Task… → crazyflie*, and Build
and Flash in *Run Build Task* (`Ctrl+Shift+B`).

### Flashing over USB

**Why:** `cfloader flash …` (Flash Radio) looks for *any* Crazyflie in bootloader mode on
one fixed radio channel and address. In a room where many people flash at the same
time, that means interference, and your PC may even flash someone else's drone.
Over the USB cable there is no radio at all.

**How** (the firmware's own `make flash_dfu` method):

1. `make -j$(nproc)` builds `build/cf2.bin`.
2. `…/.venv/bin/python …/crazyflie-firmware/tools/make/usb-bootloader.py` sends a USB
   request to the running Crazyflie (USB id `0483:5740`), which restarts in the
   STM32 chip's **DFU** mode (Device Firmware Upgrade, USB id `0483:df11`). Skipped
   if it already is in DFU mode.
3. `dfu-util -w -d 0483:df11 -a 0 -s 0x08004000:leave -D build/cf2.bin` waits for
   the DFU device (`-w`), writes `cf2.bin` right after the bootloader (`0x08004000`)
   and starts the new firmware (`:leave`).

**One-time setup** (the extension offers to type it into a terminal for you; read it,
then press Enter):

```sh
sudo apt install -y dfu-util
echo 'SUBSYSTEM=="usb", ATTRS{idVendor}=="0483", ATTRS{idProduct}=="df11", MODE="0664", GROUP="plugdev"' | sudo tee /etc/udev/rules.d/99-crazyflie-dfu.rules
sudo udevadm control --reload-rules && sudo udevadm trigger
```

The udev rule lets your user (group `plugdev`, like for the Crazyradio) open the
Crazyflie in DFU mode without `sudo`. Use a USB **data** cable; some cables only
charge.

### cfclient and the VS Code snap

If VS Code is installed as a **snap** (Ubuntu Software), it starts with GTK/GLib
variables that point into the snap, e.g. `GSETTINGS_SCHEMA_DIR`. Programs started
from VS Code inherit them, and cfclient (Qt) crashes with:

```
Settings schema ... does not contain a key named 'antialiasing'
```

The snap's launcher keeps the original value of each such variable in
`<NAME>_VSCODE_SNAP_ORIG` (empty if it was not set). The cfclient button puts them
back with `env(1)`; the terminal shows it:

```sh
env -u GDK_BACKEND -u GIO_MODULE_DIR -u GSETTINGS_SCHEMA_DIR -u GTK_PATH … \
    XDG_DATA_DIRS="$XDG_DATA_DIRS_VSCODE_SNAP_ORIG" … ../../../.venv/bin/cfclient
```

`env` runs a program with a changed environment: `-u NAME` removes a variable that
was not set before the snap; `NAME="$NAME_VSCODE_SNAP_ORIG"` sets one back to its
original value. Only cfclient is affected, not your terminal. In the snap the terminal first prints a few
`#` comment lines explaining this, then the exact command, then runs it. Removing only
`GSETTINGS_SCHEMA_DIR` is not enough: `GTK_PATH`, `GIO_MODULE_DIR` etc. still load
the snap's old GTK/GIO modules. The extension cannot look into the terminal's
environment (VS Code cleans the snap variables for extensions but not for
terminals), so inside the snap all saved variables are restored every time. Outside
the snap the command is just `…/cfclient`.

## How IntelliSense gets the flags

IntelliSense must know the same `-I` (include folders), `-D` (defines), `-std` and
`-mcpu` flags that the compiler gets, otherwise it cannot find `FreeRTOS.h`.

1. When the firmware build (Kbuild, the Linux kernel build system) compiles
   `src/myapp.c`, it saves the exact command in a hidden file next to the object:
   `src/.myapp.o.cmd`. Its first line is
   `cmd_<object> := arm-none-eabi-gcc -Wp,-MD,… -I… -D… -std=gnu11 -mcpu=cortex-m4 … -c -o src/myapp.o src/myapp.c`.
   (`.built-in.o.cmd` files are link steps without `-c` and are skipped.)
2. The extension reads these files and extracts compiler, `-I`, `-D`, `-include`,
   `-std` and the `-m…`/`-f…`/`-O…` flags.
3. It hands them to the C/C++ extension through its official API (a cpptools
   *custom configuration provider*), in memory. Nothing is written to disk.
4. New `.c` files that were not compiled yet (and headers) get the flags of another
   app file: all app files are compiled with the same flags.
5. A file watcher on the `.cmd` and source files updates IntelliSense right after
   each build or when you add a file.

So: **build once** after cloning/creating an app. Until then the status bar shows
"IntelliSense: build once" (click it to build). After `make clean` the last known
flags are reused from the extension's own storage.

**Moved the firmware?** The `.cmd` files contain absolute paths, so IntelliSense
still points to the old place. The status bar then shows "IntelliSense: build
again". Fix `CRAZYFLIE_BASE` in the Makefile (make itself needs that too), then
**Build**: Kbuild sees that the compile command changed, recompiles everything and
rewrites the `.cmd` files. `make clean` is not needed. The extension reads the
Makefile again on every button click, so you don't need to reload VS Code.

Run **Crazyflie: Show Detected Paths** to see everything that was found (firmware,
venv, compiler, flags per file, exact commands) in the *Crazyflie* output panel.

## How paths are found (no hard-coded paths)

- **Firmware:** `CRAZYFLIE_BASE` from the app's `Makefile`, relative to the app
  folder (`$(PWD)`, `$(CURDIR)`, `$(HOME)`, `~` and environment variables are
  understood). A warning appears if `tools/make/oot.mk` is not there.
- **cfloader / cfclient:** the first `.venv/bin/cfloader` found going **up** from the
  app folder (e.g. `crazyflie/.venv` for `crazyflie/workspace/apps/myapp`); otherwise
  `cfloader` / `cfclient` on `PATH`; or set **`cfVscode.venvPath`** (the venv
  folder that contains `bin/`, `~` allowed).
- **Compiler:** the first word of the Kbuild command (`arm-none-eabi-gcc`), looked
  up on `PATH`.

## Python (cflib scripts)

If a `.venv` was found, the extension offers once to select its Python for the
**Python** extension (`ms-python.python`). The Python extension stores that choice
in its own storage, not in `.vscode/settings.json`. Command: **Crazyflie: Use the
.venv Python for This Folder**.

If you enabled the newer *Python Environments* mode
(`python.useEnvironmentsExtension: true`), the choice may be saved as a setting in
the folder, so the extension skips it and tells you; pick the interpreter yourself
with *Python: Select Interpreter*.

## Settings

| Setting | Default | |
|---|---|---|
| `cfVscode.venvPath` | `""` | venv with `bin/cfloader`, `bin/cfclient`. Empty = search upwards, then `PATH`. |
| `cfVscode.confirmFlash` | `true` | Ask (bootloader reminder) before flashing. |
| `cfVscode.offerVenvPython` | `true` | Offer the venv Python to the Python extension. |

Put them in your **user** settings, so the app folder stays clean.

## Limits

- IntelliSense needs **one successful compile** of at least one app file.
- **Makefile Tools** (`ms-vscode.makefile-tools`) also wants to configure IntelliSense
  for folders with a Makefile. With two providers, the C/C++ extension asks which one
  to use, and answering **writes `.vscode/settings.json`**. The extension warns you
  once: close Makefile Tools' own popups with **✕** (its button *Not for this
  workspace* writes `.vscode/settings.json`, *Never* writes your user settings), then
  disable Makefile Tools for the workspace (*Extensions → Makefile Tools → gear →
  Disable (Workspace)*; this is stored by VS Code, not in the folder).
- The C/C++ extension picks this extension automatically only if the folder has no
  other C/C++ configuration (`.vscode/c_cpp_properties.json`, or `C_Cpp.default.*`
  settings in your user settings).
- Open the **app folder** (or a multi-root workspace containing it), not a parent
  folder: only workspace folders whose own `Makefile` includes `oot.mk` are detected.
- Flash Radio uses the standard `cfloader` command (bootloader mode). Flashing a running Crazyflie over
  the radio (`cfloader -w radio://…`) is not a button.
- The Explorer still shows the build files (`*.o`, `.*.cmd`, `build/`); hiding them
  would need a setting in the folder.
- Linux only. Tested on Ubuntu 26.04 with VS Code 1.148 installed as a snap. Not tested yet:
  VS Code from the .deb/apt package, a VM, and flashing with a real drone (Flash USB, Flash Radio).

## Development

```sh
npm install
npm test          # unit tests (node --test, no VS Code needed)
npm run package   # typecheck + tests + bundle (esbuild) + cf-vscode-x.y.z.vsix (vsce)
```

The pure logic (Makefile, `.cmd` parsing, venv search, snap environment) is in
`src/core/` and tested against real (anonymized) Kbuild `.cmd` files in
`test/fixtures/myapp/`.

## License

[MIT](LICENSE) © Haidewitzga
