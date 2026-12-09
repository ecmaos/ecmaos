---
"@ecmaos/kernel": minor
"@ecmaos-apps/software": minor
"@ecmaos-apps/tsc": patch
"@ecmaos-apps/ai": patch
"@ecmaos/package-index": patch
---

feat!: the package manager is now `pkg` (it was `install`), so `install` can be the file-copying command it is on Linux. `pkg install NAME` is the same as before, and a bare `pkg NAME` still installs. The old name is gone with no alias, and so is the separate `uninstall` command (`pkg remove`, or `pkg uninstall`, does it). What the manager keeps moved with it, at the first boot of 1.1: `/var/lib/install` to `/var/lib/pkg`, `/var/cache/install` to `/var/cache/pkg`, `/etc/install` to `/etc/pkg`, and each user's `~/.local/state/install` and `~/.cache/install` likewise. `apt`, `pacman`, `npm`, `pip` and the Software app, and the hints of `command-not-found`, say `pkg`; so do the docs, the tip at login and the package index.
