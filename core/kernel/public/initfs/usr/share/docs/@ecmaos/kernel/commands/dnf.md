# dnf

`man @ecmaos/kernel/commands/dnf`

## Synopsis

```
dnf install|reinstall|remove|upgrade|autoremove [-y] [PACKAGE|@GROUP]...
dnf check-update    dnf makecache    dnf clean all
dnf list [all|installed|available|updates] [PATTERN...]
dnf info PACKAGE...    dnf search TERM...    dnf provides FILE    dnf repolist
dnf group list|info|install|remove GROUP...
```

## Description

Fedora's and Red Hat's package manager, over [`pkg`](pkg.md). Names are the ones those distributions use where the index (`@ecmaos/package-index`) knows them (`openssh-clients`, `bind-utils`, `vim-enhanced`, `python3-pip`), and npm names work too. `name.noarch` and `name-1.2.3` are understood. The output follows dnf's: `Dependencies resolved.`, the table of packages, `Transaction Summary`, `Is this ok [y/N]:` and `Complete!`. A package has release `1` and architecture `noarch` (`wasm32` for a program that is WebAssembly).

- `install` (and `reinstall`) add packages with their dependencies; `remove` (`erase`) removes them; `autoremove` removes the dependencies nothing needs any more.
- `upgrade` (`update` is the same) fetches the latest package index, then upgrades the packages installed by name, or only the ones given. `check-update` lists what can be upgraded and exits with status 100 when there is something. `makecache` fetches the index; `clean` empties the download cache.
- `list` shows installed and available packages, or one kind: `installed`, `available`, `updates`. `info` shows a package's details, `search` looks in the index and in npm, `provides FILE` finds the package that owns a file.
- `group list` shows the groups of the index (`compression`, `sysutils`, `text`...), `group info NAME` what one holds, and `group install NAME` / `group remove NAME` add or remove a group. `@NAME` is a group wherever a package name goes: `dnf install @compression`.
- `-y` answers yes, `--assumeno` no, `-q` prints less. `--registry=URL`, `--user` and `--offline` are the options of [`pkg`](pkg.md). `--nogpgcheck`, `--setopt`, `--enablerepo` and the like are accepted and do nothing.

A name nothing knows gives `No match for argument: NAME` and `Error: Unable to find a match: NAME`, and a list of npm packages with close names. There is no `history`, `module` or `repoquery`. root works on the whole system, anyone else on `~/.local`. [`yum`](yum.md) is the same command.

## See also

[`yum`](yum.md), [`rpm`](rpm.md), [`apt`](apt.md), [`pkg`](pkg.md)
