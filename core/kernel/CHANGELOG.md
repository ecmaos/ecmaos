# @ecmaos/kernel

## 1.1.0

### Minor Changes

- 9afa206: feat!: the package manager is now `pkg` (it was `install`), so `install` can be the file-copying command it is on Linux. `pkg install NAME` is the same as before, and a bare `pkg NAME` still installs. The old name is gone with no alias, and so is the separate `uninstall` command (`pkg remove`, or `pkg uninstall`, does it). What the manager keeps moved with it, at the first boot of 1.1: `/var/lib/install` to `/var/lib/pkg`, `/var/cache/install` to `/var/cache/pkg`, `/etc/install` to `/etc/pkg`, and each user's `~/.local/state/install` and `~/.cache/install` likewise. `apt`, `pacman`, `npm`, `pip` and the Software app, and the hints of `command-not-found`, say `pkg`; so do the docs, the tip at login and the package index.
- 23d76e4: feat: releases have codenames, named after winds: one for each minor version, in alphabetical order (1.0 is Auster, 1.1 is Bora). `/etc/os-release` gets `VERSION_CODENAME`, the name beside the version in `VERSION` and `PRETTY_NAME`, `BUILD_ID`, `ANSI_COLOR`, `SUPPORT_URL` and `BUG_REPORT_URL`, so `lsb_release -c` prints it (it said `n/a`) and `fastfetch` and `hostnamectl` show it; the boot banner names it too. The list is `core/kernel/codenames.json`, and a test fails when the current version has no name.
- 419c4a7: feat: `rpm`, `dnf` and `yum`, the Fedora and Red Hat package tools, as front-ends of `pkg`. `dnf install`, `remove`, `upgrade`, `list`, `info`, `search`, `provides`, `group` and the rest print dnf's table and prompt (`Is this ok [y/N]:`); `rpm -q`, `-qa`, `-ql`, `-qi`, `-qf`, `-qR`, `--queryformat`, `-i`, `-e` and `-V` answer as rpm does, with every package shown as release `1`, architecture `noarch` (`wasm32` for a WebAssembly program). An `.rpm` holds native code and is refused with a pointer to `pkg install`. The package index gained an `rpm` section of Fedora names (`openssh-clients`, `bind-utils`, `vim-enhanced`, `python3-pip`, `procps-ng` and more).

### Patch Changes

- 126bfdd: fix: the host name line of the login banner uses a satellite dish (📡) instead of the globe, which was drawn in a different style from the other emoji. A new machine gets it; an existing `/etc/issue` is left as it is.
- Updated dependencies [5dc1d43]
  - @ecmaos/coreutils@1.1.0

## 1.0.0

### Major Changes

- 81334b3: ecmaOS 1.0.0

  ecmaOS is rebuilt around a Linux layer: programs are processes with file descriptors, pipes, signals and syscalls, and the kernel's commands run as real `execve` programs instead of functions behind a registry.

  **What is new**

  - A Linux-like system on top of `@zenfs/linux`: `/proc`, `/sys`, `/dev`, a boot through `/sbin/init`, `getty` and `login` (with `/etc/issue`), `chroot`, namespaces, POSIX ACLs, named pipes, `eventfd` and `timerfd`, users and groups with `sudo`, `su` and `/etc/shadow`.
  - Programs run in workers: JavaScript programs, WebAssembly programs (WALI) and WASI Preview 2 components alike. Kernel modules are `.ko.mjs` and `.ko.wasm` files loaded with `insmod` and `modprobe`, signed with Ed25519.
  - Packages: `apt`, `apt-get`, `dpkg`, `pacman`, `npm`, `yarn` and `pnpm` are front-ends of one installer, with Debian and Arch names mapped to npm packages by `@ecmaos/package-index`. The programs outside the boot catalog are `@ecmaos-apps/*` packages whose versions are checked against a signed list.
  - Hardware: GNU `screen`, ALSA sound, serial ports, cameras as video4linux, HID and gamepads, the RTC and the hardware random generator.
  - Apps are sandboxed unless their package is privileged, and have no network unless the root-owned package lists the origins.
  - Hosting configurations for Cloudflare live in `hosting/`, and every published package carries its license text.

  **Breaking changes**

  - The `#!ecmaos:` header is gone: an app is a `#!/bin/app` file that root owns, and a terminal program is a plain Node program.
  - A sandboxed app has no network unless its package lists the origins; an app is sandboxed unless its package is privileged.
  - The `format` command is removed (`backup`, `restore` and the browser's site data do its job), and so is the recommended-apps prompt at first boot.
  - The minimal profile no longer includes `ssh`; Standard and up do.
  - Root's home is closed to everyone else at boot.
  - A terminal link asks before it runs a command.

### Patch Changes

- Updated dependencies [81334b3]
- Updated dependencies [81334b3]
  - @ecmaos/peer@1.0.0
  - @ecmaos/coreutils@1.0.0

## 0.11.0

### Minor Changes

- fc0a871: feat: shell config (shell.toml); feat: shell themes, theme coreutil; fix: various UI issues

### Patch Changes

- Updated dependencies [fc0a871]
  - @ecmaos/coreutils@0.6.5
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/tty@0.1.1
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.10.5

### Patch Changes

- ce81fd9: add crypto coreutil; add web3 coreutil; add history bang expansion; fix multi-line command editing and navigation
- Updated dependencies [ce81fd9]
  - @ecmaos/coreutils@0.6.4
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/tty@0.1.1
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.10.4

### Patch Changes

- a6b9d3b: revamp execution header parsing
- Updated dependencies [a6b9d3b]
  - @ecmaos/coreutils@0.6.3
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/tty@0.1.1
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.10.3

### Patch Changes

- e181f77: add toasters screensaver; tweak terminal height for dock; move toast and ttyIndicator to dom module
- Updated dependencies [e181f77]
  - @ecmaos/coreutils@0.6.2
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/tty@0.1.1
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.10.2

### Patch Changes

- 0443224: tty device support
- Updated dependencies [0443224]
  - @ecmaos/coreutils@0.6.1
  - @ecmaos-devices/tty@0.1.1
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.10.1

### Patch Changes

- a1c1dd9: tty and history coreutils; now use .history file; fix code app file saving
- Updated dependencies [a1c1dd9]
  - @ecmaos/coreutils@0.6.0
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.10.0

### Minor Changes

- 1600ef1: multi-TTY support; mobile improvements (WIP)

### Patch Changes

- Updated dependencies [1600ef1]
  - @ecmaos/coreutils@0.5.4
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.9.7

### Patch Changes

- 9864d20: Major Features:
  Git coreutil: New git command implementation (core/utils/src/commands/git.ts - 843 lines)
  Export command: Environment variable management with HOSTNAME set in shell environment
  WASM/WASI improvements: Enhanced WASI support with preview1 and preview2 implementations
  Web Kernel → Web OS: Renamed across documentation and meta tags
  Improvements:
  BIOS improvements (WIP) and UI HTML sync
  Terminal command refactoring and structure changes
  Documentation updates (392 files changed, mostly doc regeneration)
- Updated dependencies [9864d20]
  - @ecmaos/coreutils@0.5.3
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.9.6

### Patch Changes

- 472a7f1: feat: i18n filesystem loading, browser detection, and Spanish translations

  - Load locales from filesystem at /usr/share/locales
  - Auto-detect browser language and configure locale
  - Add Spanish translations for all namespaces
  - Add dd coreutil command
  - Fix shell command not found errors
  - Update dependencies (turbo 2.7.5)

- Updated dependencies [472a7f1]
  - @ecmaos/coreutils@0.5.2
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.9.5

### Patch Changes

- Updated dependencies [9a406cf]
  - @ecmaos/coreutils@0.5.1

## 0.9.4

### Patch Changes

- ad7dc2e: add initfs.demo; fix bell flash; rename hex to xxd
- Updated dependencies [ad7dc2e]
  - @ecmaos/coreutils@0.5.0
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.9.3

### Patch Changes

- f332a2f: Upgrade xterm and support progress escape sequences controlling topbar
  - @ecmaos/coreutils@0.4.3
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.9.2

### Patch Changes

- 53068e0: Many new coreutils added
- Updated dependencies [53068e0]
  - @ecmaos/coreutils@0.4.2

## 0.9.0

### Minor Changes

- c6d3ea8: Filesystem & Mount System

  - Added fstab file processing and parsing utilities
  - Implemented mount and umount commands with full filesystem support
  - Changed environment variable prefix handling
  - Enhanced filesystem configuration and mount management

  Environment Management

  - Added support for global /etc/env file
  - Fixed env command argument handling
  - New env command implementation in core/utils

  Documentation & SEO

  - Enhanced HTML metadata and SEO improvements
  - Added AI and passkey tutorials
  - Updated README with expanded documentation
  - Added lighthouse performance report
  - Updated project description

  Bug Fixes & Enhancements

  - Enhanced cron command with improved parsing and functionality
  - Fixed readline bug in terminal
  - Fixed less command first-line offset display issue

  Miscellaneous

  - Removed offers metadata from HTML
  - Sorted package.json scripts
  - Synced documentation across codebase

### Patch Changes

- Updated dependencies [c6d3ea8]
  - @ecmaos/coreutils@0.4.0
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.8.1

### Patch Changes

- d43d304: New Features:

  - Cron/crontab system: Added scheduling system with crontab parsing and execution
  - Web browser coreutil: New 'web' command for browsing functionality
  - View coreutil: New 'view' command for multimedia viewing
  - Coreutils migration: Migrated 'play' and 'video' commands from kernel to coreutils

  Fixes:

  - Shell command substitution parsing improvements
  - Tar parsing improvements
  - Web coreutil now loads credentialless

  Maintenance:

  - Updated documentation and types across various kernel components
  - Enhanced coreutils and shell scripts
  - Added 'open' and 'man' commands to coreutils

- Updated dependencies [d43d304]
  - @ecmaos/coreutils@0.3.1
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.8.0

### Minor Changes

- 0da04b1: fix: refactor shell glob expansion; many new coreutils; dev scripts

### Patch Changes

- Updated dependencies [0da04b1]
  - @ecmaos/coreutils@0.3.0
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.7.1

### Patch Changes

- e66e9f9: - Enhanced version retrieval for workspace dependencies
  - Removed coreutils version retrieval and updated dependency links
  - Enhanced 'ls' command output formatting
  - Fixed terminal input handling for cursor positioning
  - Implemented PID files in /run directory for process tracking
  - Added holiday emoji display functionality
  - Rebuilt documentation
- Updated dependencies [e66e9f9]
  - @ecmaos/coreutils@0.2.1
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.7.0

### Minor Changes

- 7f9af36: Major Features:

  - Added 22 new coreutils commands: basename, cal, comm, cut, date, diff, dirname, false, find, id, join, nl, paste, seq, sort, split, test, tr, true, uniq, wc, which, whoami
  - Integrated OpenTelemetry telemetry service (kernel.telemetry) for observability
  - Added socket management service and utilities with WebSocket and WebTransport support
  - Refactored TerminalCommand and coreutils structure for better organization

  Improvements:

  - Exposed coreutils version in environment variables
  - Updated dependency links across packages
  - Rebuilt documentation
  - Fixed coreutils linting errors
  - Updated lockfiles across all packages

  Technical Details:

  - Added new types for sockets and telemetry
  - Enhanced terminal command infrastructure
  - Improved command implementations across existing coreutils
  - Added utility servers for OpenTelemetry and WebTransport testing

### Patch Changes

- Updated dependencies [7f9af36]
  - @ecmaos/coreutils@0.2.0
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.6.6

### Patch Changes

- 3a329b1: Features

  - Add head and tail commands for viewing file contents
  - Add grep command for text search
  - Enhance terminal input handling and improve command mode interactions in editor
  - Add stdin support for hex command

  Fixes

  - Improve error handling and usage messages for hex command
  - Fix filesystem entry descriptions in ls command

  Refactoring

  - Simplify first read logic in hex command
  - Cleanup unused imports

- Updated dependencies [3a329b1]
  - @ecmaos/coreutils@0.1.5
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.6.5

### Patch Changes

- 97b4dbf: implement passkey management and login
- Updated dependencies [97b4dbf]
  - @ecmaos/coreutils@0.1.4
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.6.4

### Patch Changes

- Updated dependencies [ebc97d6]
  - @ecmaos/coreutils@0.1.3

## 0.6.3

### Patch Changes

- ae8f619: OVERVIEW

  Total Commits: 5
  Files Changed: 56 files
  Additions: +1,632 lines
  Deletions: -539 lines
  Net Change: +1,093 lines

  ***

  COMMIT DETAILS

  1. c6f2d9c - docs: Update NEWS and README files; add tilde expansion feature in shell commands

  Type: Documentation & Enhancement
  Date: Wed Dec 31 11:52:52 2025

  Changes:

  - Updated NEWS.md and README.md with new features and improvements
  - Added tilde expansion feature in shell commands (~ expands to home directory)
  - Enhanced filesystem type recognition
  - Improved terminal command handling
  - Removed 292 lines from core/kernel/src/tree/lib/commands/index.ts (edit command moved to separate package)
  - Added shell functionality in core/kernel/src/tree/shell.ts (71 new lines)
  - Enhanced terminal and filesystem modules

  Files Modified: 9 files (+166, -327)

  ***
  2. b4454a1 - chore: Bump turbo package version from 2.5.4 to 2.7.2

  Type: Dependency Update

  Changes:

  - Updated Turbo monorepo tool from version 2.5.4 to 2.7.2
  - Updated package.json and pnpm-lock.yaml files

  Impact: Infrastructure improvement for better monorepo tooling support

  ***
  3. 6660f4c - chore: Update pnpm-lock.yaml files across multiple applications and modules

  Type: Dependency Maintenance

  Changes:

  - Cleaned up outdated checksum entries in pnpm-lock.yaml files
  - Ensured consistency in package versions across the monorepo
  - Updated lockfiles in:
    - Multiple apps (ai, boilerplate, code, news, python, webamp)
    - Core packages (bios, jaffa, kernel, metal, swapi, types, utils)
    - Device packages (audio, battery, bluetooth, echo, gamepad, geo, gpu, hid, midi, presentation, sensors, serial, usb, webgl)
    - Modules and utils

  Impact: Improved dependency consistency and resolved potential checksum issues

  ***
  4. 01da80e - feat: improve and move edit command to its own package

  Type: Feature (Major Refactor)
  Date: Wed Dec 31 12:48:45 2025

  Changes:

  - Extracted edit command from kernel into standalone apps/edit package
  - Created comprehensive editor implementation with:
    - Multiple editing modes: normal, insert, replace, command
    - File operations support
    - Renderer for terminal-based editing
    - Type definitions for editor state
  - Removed 292 lines of edit command code from core/kernel/src/tree/lib/commands/index.ts
  - Added build configuration (build.cjs)
  - Updated package dependencies

  Files Modified: 14 files (+1,054, -304)

  Impact: Better separation of concerns, improved maintainability, and enhanced editor functionality

  ***
  5. 90072ec - feat: add 'ln' command and enhance 'ls' command to support symbolic and hard link information

  Type: Feature
  Date: Wed Dec 31 13:11:53 2025

  Changes:

  - Added new ln command for creating symbolic and hard links (core/utils/src/commands/ln.ts - 108 lines)
  - Enhanced ls command to display link information:
    - Shows link count for files
    - Displays target path for symbolic links
    - Improved file listing with link details
  - Updated command exports in core/utils/src/index.ts

  Files Modified: 3 files (+196, -11)

  Impact: Better filesystem management capabilities, improved visibility into file relationships

  ***

  SUMMARY BY CATEGORY

  Features:

  - Edit Command Package: Extracted and improved editor into standalone package with multiple modes
  - Link Command: New ln command for creating symbolic and hard links
  - Enhanced LS: Improved ls command with link information display
  - Tilde Expansion: Shell command support for ~ home directory expansion

  Documentation:

  - Updated NEWS and README files with latest changes

  Infrastructure:

  - Turbo version bump (2.5.4 -> 2.7.2)
  - Dependency lockfile cleanup across entire monorepo

  Code Quality:

  - Better separation of concerns (edit command extraction)
  - Improved filesystem type recognition
  - Enhanced terminal command handling

  ***

  AFFECTED PACKAGES

  Core Packages:

  - @ecmaos/kernel - Shell, terminal, filesystem enhancements
  - @ecmaos/types - Shell type updates
  - @ecmaos/utils - New ln command, enhanced ls command

  Applications:

  - apps/edit - New standalone editor package

  Dependencies:

  - All packages: Lockfile updates for consistency

  ***

  BREAKING CHANGES

  None identified. All changes appear to be additive or internal refactoring.

  ***

  MIGRATION NOTES

  - The edit command has been moved from the kernel to apps/edit package. Any code referencing the edit command in the kernel should be updated to use the new package.
  - The ls command now shows additional link information, which may affect scripts parsing its output.
  - Shell commands now support tilde expansion (~), which may affect scripts that previously handled paths differently.

- Updated dependencies [ae8f619]
  - @ecmaos/coreutils@0.1.2
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.6.2

### Patch Changes

- c2ceff4: Enhance filesystem operations with a new ensureDirectory function to handle directory creation and conflict resolution. Add uninstall command to package management with appropriate options. Update terminal output to display protocol with color coding and icons for better user experience. Improve documentation regarding environment variable settings.

## 0.6.1

### Patch Changes

- 8c19676: fix vite config and coreutils

## 0.6.0

### Minor Changes

- f2fa236: Update README for clarity on local package installation and enhance kernel command descriptions. Refactor command handling to integrate coreutils commands, streamline terminal command definitions, and improve prompt formatting. Add command substitution support in shell. Update user environment variables during login. Adjust package dependencies in various apps.

### Patch Changes

- Updated dependencies [f2fa236]
  - @ecmaos/coreutils@0.1.1
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos-devices/webgl@0.1.0

## 0.5.1

### Patch Changes

- 47f6a2e: fix app dependencies; cleanup

## 0.5.0

### Minor Changes

- d104ad6: fix redirection; improve processes; ai and code app updates; process table; fd table; misc updates

### Patch Changes

- @ecmaos-devices/audio@0.1.0
- @ecmaos-devices/battery@0.1.0
- @ecmaos-devices/bluetooth@0.1.0
- @ecmaos-devices/gamepad@0.1.0
- @ecmaos-devices/geo@0.1.0
- @ecmaos-devices/gpu@0.1.0
- @ecmaos-devices/hid@0.1.0
- @ecmaos-devices/midi@0.1.0
- @ecmaos-devices/presentation@0.1.0
- @ecmaos-devices/sensors@0.1.0
- @ecmaos-devices/serial@0.1.0
- @ecmaos-devices/usb@0.1.0
- @ecmaos-devices/webgl@0.1.0

## 0.4.0

### Minor Changes

- ae313df: updated zenfs; proper shell contexts; device updates; fixes

### Patch Changes

- Updated dependencies [ae313df]
  - @ecmaos-devices/presentation@0.1.0
  - @ecmaos-devices/bluetooth@0.1.0
  - @ecmaos-devices/battery@0.1.0
  - @ecmaos-devices/gamepad@0.1.0
  - @ecmaos-devices/sensors@0.1.0
  - @ecmaos-devices/serial@0.1.0
  - @ecmaos-devices/audio@0.1.0
  - @ecmaos-devices/webgl@0.1.0
  - @ecmaos-devices/midi@0.1.0
  - @ecmaos-devices/geo@0.1.0
  - @ecmaos-devices/gpu@0.1.0
  - @ecmaos-devices/hid@0.1.0
  - @ecmaos-devices/usb@0.1.0
  - @ecmaos/bios@0.2.0

## 0.2.8

### Patch Changes

- 9acd5b4: Basic experimental Node emulation
  - @ecmaos-devices/audio@0.0.2
  - @ecmaos-devices/battery@0.0.2
  - @ecmaos-devices/bluetooth@0.0.2
  - @ecmaos-devices/gamepad@0.0.2
  - @ecmaos-devices/geo@0.0.2
  - @ecmaos-devices/gpu@0.0.2
  - @ecmaos-devices/hid@0.0.2
  - @ecmaos-devices/midi@0.0.2
  - @ecmaos-devices/presentation@0.0.2
  - @ecmaos-devices/sensors@0.0.2
  - @ecmaos-devices/serial@0.0.2
  - @ecmaos-devices/usb@0.0.2
  - @ecmaos-devices/webgl@0.0.2

## 0.2.7

### Patch Changes

- 38dec37: Update README; kernel.log is now mandatory; changes to script format
  - @ecmaos-devices/audio@0.0.2
  - @ecmaos-devices/battery@0.0.2
  - @ecmaos-devices/bluetooth@0.0.2
  - @ecmaos-devices/gamepad@0.0.2
  - @ecmaos-devices/geo@0.0.2
  - @ecmaos-devices/gpu@0.0.2
  - @ecmaos-devices/hid@0.0.2
  - @ecmaos-devices/midi@0.0.2
  - @ecmaos-devices/presentation@0.0.2
  - @ecmaos-devices/sensors@0.0.2
  - @ecmaos-devices/serial@0.0.2
  - @ecmaos-devices/usb@0.0.2
  - @ecmaos-devices/webgl@0.0.2

## 0.2.6

### Patch Changes

- b7bd827: various updates to package installation and loading

## 0.2.5

### Patch Changes

- 628a467: update README

## 0.2.4

### Patch Changes

- f5e173c: add code editor app; misc improvements
  - @ecmaos/device-audio@0.0.2
  - @ecmaos/device-battery@0.0.2
  - @ecmaos/device-bluetooth@0.0.2
  - @ecmaos/device-gamepad@0.0.2
  - @ecmaos/device-geo@0.0.2
  - @ecmaos/device-gpu@0.0.2
  - @ecmaos/device-hid@0.0.2
  - @ecmaos/device-midi@0.0.2
  - @ecmaos/device-presentation@0.0.2
  - @ecmaos/device-sensors@0.0.2
  - @ecmaos/device-serial@0.0.2
  - @ecmaos/device-usb@0.0.2
  - @ecmaos/device-webgl@0.0.2

## 0.2.3

### Patch Changes

- 99a1452: various updates to SWAPI, module loading, user credentials, and package management
  - @ecmaos/device-audio@0.0.2
  - @ecmaos/device-battery@0.0.2
  - @ecmaos/device-bluetooth@0.0.2
  - @ecmaos/device-gamepad@0.0.2
  - @ecmaos/device-geo@0.0.2
  - @ecmaos/device-gpu@0.0.2
  - @ecmaos/device-hid@0.0.2
  - @ecmaos/device-midi@0.0.2
  - @ecmaos/device-presentation@0.0.2
  - @ecmaos/device-sensors@0.0.2
  - @ecmaos/device-serial@0.0.2
  - @ecmaos/device-usb@0.0.2
  - @ecmaos/device-webgl@0.0.2

## 0.2.2

### Patch Changes

- 0cf6dda: fix typings; rebuild docs
  - @ecmaos/device-audio@0.0.2
  - @ecmaos/device-battery@0.0.2
  - @ecmaos/device-bluetooth@0.0.2
  - @ecmaos/device-gamepad@0.0.2
  - @ecmaos/device-geo@0.0.2
  - @ecmaos/device-gpu@0.0.2
  - @ecmaos/device-hid@0.0.2
  - @ecmaos/device-midi@0.0.2
  - @ecmaos/device-presentation@0.0.2
  - @ecmaos/device-sensors@0.0.2
  - @ecmaos/device-serial@0.0.2
  - @ecmaos/device-usb@0.0.2
  - @ecmaos/device-webgl@0.0.2

## 0.2.1

### Patch Changes

- ac98305: override figlet fonts for now

## 0.2.0

### Minor Changes

- f4395ec: many updates to various systems including app/package installation; tab completion improvements; switch to IndexedDB as root

### Patch Changes

- @ecmaos/device-audio@0.0.2
- @ecmaos/device-battery@0.0.2
- @ecmaos/device-bluetooth@0.0.2
- @ecmaos/device-gamepad@0.0.2
- @ecmaos/device-geo@0.0.2
- @ecmaos/device-gpu@0.0.2
- @ecmaos/device-hid@0.0.2
- @ecmaos/device-midi@0.0.2
- @ecmaos/device-presentation@0.0.2
- @ecmaos/device-sensors@0.0.2
- @ecmaos/device-serial@0.0.2
- @ecmaos/device-usb@0.0.2
- @ecmaos/device-webgl@0.0.2

## 0.1.3

### Patch Changes

- 36111f6: prepare publishing kernel module support
  - @ecmaos/device-audio@0.0.2
  - @ecmaos/device-battery@0.0.2
  - @ecmaos/device-bluetooth@0.0.2
  - @ecmaos/device-gamepad@0.0.2
  - @ecmaos/device-geo@0.0.2
  - @ecmaos/device-gpu@0.0.2
  - @ecmaos/device-hid@0.0.2
  - @ecmaos/device-midi@0.0.2
  - @ecmaos/device-presentation@0.0.2
  - @ecmaos/device-sensors@0.0.2
  - @ecmaos/device-serial@0.0.2
  - @ecmaos/device-usb@0.0.2
  - @ecmaos/device-webgl@0.0.2

## 0.1.2

### Patch Changes

- 3261835: small fixes; cleanup
- 9348f4b: WASM module loading
  - @ecmaos/device-audio@0.0.2
  - @ecmaos/device-battery@0.0.2
  - @ecmaos/device-bluetooth@0.0.2
  - @ecmaos/device-gamepad@0.0.2
  - @ecmaos/device-geo@0.0.2
  - @ecmaos/device-gpu@0.0.2
  - @ecmaos/device-hid@0.0.2
  - @ecmaos/device-midi@0.0.2
  - @ecmaos/device-presentation@0.0.2
  - @ecmaos/device-sensors@0.0.2
  - @ecmaos/device-serial@0.0.2
  - @ecmaos/device-usb@0.0.2
  - @ecmaos/device-webgl@0.0.2

## 0.1.1

### Patch Changes

- 3a2a173: many updates; bumping versions for new publications
- Updated dependencies [3a2a173]
  - @ecmaos/bios@0.1.1
  - @ecmaos/device-audio@0.0.2
  - @ecmaos/device-battery@0.0.2
  - @ecmaos/device-bluetooth@0.0.2
  - @ecmaos/device-gamepad@0.0.2
  - @ecmaos/device-geo@0.0.2
  - @ecmaos/device-gpu@0.0.2
  - @ecmaos/device-hid@0.0.2
  - @ecmaos/device-midi@0.0.2
  - @ecmaos/device-presentation@0.0.2
  - @ecmaos/device-sensors@0.0.2
  - @ecmaos/device-serial@0.0.2
  - @ecmaos/device-usb@0.0.2
  - @ecmaos/device-webgl@0.0.2
