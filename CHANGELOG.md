# Changelog

## 0.1.8

- cfclient in the VS Code snap: the terminal explains what a snap is and that the `env …` command is a workaround needed only there.
- README: says honestly what has been tested.

## 0.1.7

- cfclient in the VS Code snap: the terminal explains the `env -u …` part in comment lines, then shows the command with one option per line.
- New **Flash USB** button: build, then flash over the USB cable with DFU (`usb-bootloader.py` + `dfu-util`, like the firmware's `make flash_dfu`). No radio, so no interference and no risk of flashing someone else's drone. Checks for `dfu-util`, the USB permission rule and a connected Crazyflie, and offers the one-time setup command (typed into a fresh terminal each time, not run).
- The radio method is now **Flash Radio**; its dialog warns that cfloader takes the first Crazyflie in bootloader mode it finds.

## 0.1.6

- Fix: cfclient crashed again in the VS Code snap since 0.1.3. Removing only `GSETTINGS_SCHEMA_DIR` is not enough (`GTK_PATH`, `GIO_MODULE_DIR`, ... still load the snap's old modules), so all variables the snap saved are restored again, as in 0.1.2.

## 0.1.5

- Button tooltips show the short standard commands (`cfclient`, `cfloader flash build/cf2.bin stm32-fw`); the terminal still shows the exact command that runs.

## 0.1.4

- Makefile Tools warning: says to close its popups with ✕ (its "Not for this workspace" button writes `.vscode/settings.json`), then disable it for the workspace.

## 0.1.3

- cfclient in the VS Code snap: shorter command, only the variable that causes the crash is removed: `env -u GSETTINGS_SCHEMA_DIR …/cfclient`.

## 0.1.2

- Moved firmware: every button click reads the Makefile again and warns if `CRAZYFLIE_BASE` no longer points to the firmware (no reload needed).
- IntelliSense flags whose `-I` folders no longer exist (absolute paths in old `.cmd` files) show "IntelliSense: build again" and a warning, until the next build rewrites them.

## 0.1.1

- cfclient in the VS Code snap: always restore all variables the snap saved (`env -u … XDG_DATA_DIRS="$XDG_DATA_DIRS_VSCODE_SNAP_ORIG" …`). VS Code 1.148 already cleans them for the extension, so 0.1.0 saw nothing to fix and cfclient still crashed with "does not contain a key named 'antialiasing'".

## 0.1.0

- Status bar buttons and commands: Build (`make -j$(nproc)`), Flash (build + `cfloader flash build/cf2.bin stm32-fw`), cfclient, Clean, nconfig (palette).
- cfclient: undoes the GTK/GLib variables of the VS Code snap (`env -u …`).
- IntelliSense from Kbuild's `.cmd` files through a cpptools custom configuration provider; nothing written into the app folder.
- Paths from the app: `CRAZYFLIE_BASE` from the Makefile, `.venv` searched upwards, `PATH` fallback, `cfVscode.venvPath`.
- Offers the `.venv` Python to the Python extension.
