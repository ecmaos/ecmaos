# @ecmaos/package-index

## 0.1.7

### Patch Changes

- 9afa206: feat!: the package manager is now `pkg` (it was `install`), so `install` can be the file-copying command it is on Linux. `pkg install NAME` is the same as before, and a bare `pkg NAME` still installs. The old name is gone with no alias, and so is the separate `uninstall` command (`pkg remove`, or `pkg uninstall`, does it). What the manager keeps moved with it, at the first boot of 1.1: `/var/lib/install` to `/var/lib/pkg`, `/var/cache/install` to `/var/cache/pkg`, `/etc/install` to `/etc/pkg`, and each user's `~/.local/state/install` and `~/.cache/install` likewise. `apt`, `pacman`, `npm`, `pip` and the Software app, and the hints of `command-not-found`, say `pkg`; so do the docs, the tip at login and the package index.
- 419c4a7: feat: `rpm`, `dnf` and `yum`, the Fedora and Red Hat package tools, as front-ends of `pkg`. `dnf install`, `remove`, `upgrade`, `list`, `info`, `search`, `provides`, `group` and the rest print dnf's table and prompt (`Is this ok [y/N]:`); `rpm -q`, `-qa`, `-ql`, `-qi`, `-qf`, `-qR`, `--queryformat`, `-i`, `-e` and `-V` answer as rpm does, with every package shown as release `1`, architecture `noarch` (`wasm32` for a WebAssembly program). An `.rpm` holds native code and is refused with a pointer to `pkg install`. The package index gained an `rpm` section of Fedora names (`openssh-clients`, `bind-utils`, `vim-enhanced`, `python3-pip`, `procps-ng` and more).

## 0.1.6

### Patch Changes

- c295faa: `apt` knows the common Debian names: `vim-tiny`, `ripgrep`, `fd-find`, `xz-utils`, `openssh-client`, `procps`, `findutils`, `net-tools` and about 60 more, either as the program that does the job or as what ecmaOS ships already. An alias may name a program of the catalog.
