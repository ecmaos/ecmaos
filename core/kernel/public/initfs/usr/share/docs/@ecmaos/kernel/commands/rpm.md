# rpm

`man @ecmaos/kernel/commands/rpm`

## Synopsis

```
rpm -q [-a | -f FILE | PACKAGE...] [-l | -i | -R | -s] [--queryformat FORMAT]    rpm -q --whatrequires PACKAGE
rpm -i | -U | -F FILE.tgz...
rpm -e PACKAGE...
rpm -V PACKAGE...    rpm -Va
rpm --version
```

## Description

Red Hat's package tool, over [`pkg`](pkg.md). Names are Fedora's and Red Hat's where the index (`@ecmaos/package-index`) knows them, and the npm names underneath work too. It is to [`dnf`](dnf.md) what [`dpkg`](dpkg.md) is to [`apt`](apt.md).

A package has no release or architecture of its own, so `rpm -q` shows release `1` and architecture `noarch` (`wasm32` for a program that is WebAssembly): `jq-1.7.1-1.wasm32`, `typescript-5.0.0-1.noarch`.

- `-q NAME...` prints each package, or `package NAME is not installed` (exit status 1). `-qa [PATTERN...]` lists every installed package, with `*` and `?` patterns.
- `-qi` shows a package's details, `-ql` its files, `-qR` what it depends on (`name >= version`), `-qs` its files with their state, `-qf FILE` the package that owns a file, `--whatrequires NAME` the packages that depend on one.
- `--queryformat` (`--qf`) prints a format of your own for each package, with `\n` and `\t` and these tags: `%{NAME}`, `%{VERSION}`, `%{RELEASE}`, `%{ARCH}`, `%{NEVRA}`, `%{SUMMARY}`, `%{DESCRIPTION}`, `%{SIZE}`, `%{LICENSE}`, `%{URL}`, `%{INSTALLTIME}`. A width works as in rpm: `%-20{NAME}`.
- `-i`, `-U` and `-F` install a local npm tarball (`.tgz`). An `.rpm` holds native code and cannot be installed here: `rpm -i foo.rpm` says so and points to `pkg install NAME`. `-qp` is not there for the same reason.
- `-e` removes packages; a name that is not installed is an error, and nothing is removed.
- `-V` checks that the files a package owns are there and prints `missing     FILE` for each that is not (nothing, and exit status 0, when all is well). There are no digests to compare, so the other flags of `rpm -V` never appear.

`--nodeps`, `--force`, `--test`, `-v`, `-h` and the other flags that change how an RPM is unpacked are accepted and do nothing. `--user` works on your own packages (`~/.local`) even as root; root works on the whole system, anyone else on `~/.local`.

## See also

[`dnf`](dnf.md), [`dpkg`](dpkg.md), [`pkg`](pkg.md)
