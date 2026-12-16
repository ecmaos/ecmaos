# install

`man @ecmaos/coreutils/install`

## Synopsis

```
install [OPTION]... [-T] SOURCE DEST
install [OPTION]... SOURCE... DIRECTORY
install [OPTION]... -t DIRECTORY SOURCE...
install [OPTION]... -d DIRECTORY...
```

## Description

Copy files and set their attributes, as GNU `install` does. A file gets exactly the mode asked for (`rwxr-xr-x` unless `-m` says otherwise; the umask does not apply), the owner and group of `-o` and `-g`, and with `-p` the times of its source. An existing destination is replaced, not written through. With `-d` the arguments are directories to create, parents included.

This is the file-copying command of Linux. ecmaOS's package manager is [`pkg`](../kernel/commands/pkg.md); before ecmaOS 1.1 it was called `install`.

## Options

```
  -b, --backup[=CONTROL]  make a backup of each existing destination file
  -S, --suffix=SUFFIX     override the usual backup suffix
  -C, --compare           leave the destination alone when nothing about it would change
  -d, --directory         create all components of the given directories
  -D                      create the leading components of DEST (or of -t DIRECTORY), then copy
  -g, --group=GROUP       set group ownership
  -m, --mode=MODE         set permission mode (as in chmod), instead of rwxr-xr-x
  -o, --owner=OWNER       set ownership (super-user only)
  -p, --preserve-timestamps  apply the times of SOURCE to the destination
  -s, --strip             accepted, does nothing (there is no strip)
  -t, --target-directory=DIRECTORY  copy all SOURCE arguments into DIRECTORY
  -T, --no-target-directory  treat DEST as a normal file
  -v, --verbose           print the name of each file or directory created
  -c, -Z, --context       accepted and ignored
  --help                  display this help and exit
  --version               output version information and exit
```

## Examples

```
install -m 755 tool /usr/local/bin/tool
install -d -m 700 ~/.ssh
install -D conf.json /etc/app/conf.json
install -t /usr/local/bin a b c
```

## See also

`cp(1)`, `mkdir(1)`, `chmod(1)`, `pkg(1)`
