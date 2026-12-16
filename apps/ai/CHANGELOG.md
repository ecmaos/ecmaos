# @ecmaos-apps/ai

## 0.3.1

### Patch Changes

- 9afa206: feat!: the package manager is now `pkg` (it was `install`), so `install` can be the file-copying command it is on Linux. `pkg install NAME` is the same as before, and a bare `pkg NAME` still installs. The old name is gone with no alias, and so is the separate `uninstall` command (`pkg remove`, or `pkg uninstall`, does it). What the manager keeps moved with it, at the first boot of 1.1: `/var/lib/install` to `/var/lib/pkg`, `/var/cache/install` to `/var/cache/pkg`, `/etc/install` to `/etc/pkg`, and each user's `~/.local/state/install` and `~/.cache/install` likewise. `apt`, `pacman`, `npm`, `pip` and the Software app, and the hints of `command-not-found`, say `pkg`; so do the docs, the tip at login and the package index.

## 0.2.3

### Patch Changes

- ebc97d6: feat: Add hex, less, sed, and tee commands to coreutils

  - Add hex viewer command for binary file inspection
  - Add less command for file paging with navigation
  - Add sed command for stream editing operations
  - Add tee command for splitting output streams
  - Fix AI app stream handling for better reliability
  - Refactor AI app session storage to use cache directory instead of config directory
  - Update turbo config to include environment variables

## 0.2.2

### Patch Changes

- f2fa236: Update README for clarity on local package installation and enhance kernel command descriptions. Refactor command handling to integrate coreutils commands, streamline terminal command definitions, and improve prompt formatting. Add command substitution support in shell. Update user environment variables during login. Adjust package dependencies in various apps.

## 0.2.1

### Patch Changes

- 47f6a2e: fix app dependencies; cleanup

## 0.2.0

### Minor Changes

- d104ad6: fix redirection; improve processes; ai and code app updates; process table; fd table; misc updates
