# chroot

`man @ecmaos/coreutils/chroot`

## Synopsis

```
chroot NEWROOT [COMMAND [ARG]...]
```

## Description

Runs a command with a directory as its root. The command's own file calls resolve under `NEWROOT`, and so do those of everything it starts: `/` is the directory, `..` stops there, and the working directory is its `/`. Without a command it runs `$SHELL -i` (default `/bin/sh -i`). Root only. It exits 125 if the root cannot be changed, 127 if the command is not in the new root, and otherwise with the command's status.

The directory has to hold what the command needs, as on Linux. A program here is a script run by `/bin/node`, so a root needs `bin/node` as well as the program, and anything the program reads (`/dev`, `/etc`, `/proc`) is only there if you put it there:

```
mkdir -p /jail/bin /jail/etc
cp /bin/node /bin/cat /bin/ls /jail/bin
chroot /jail /bin/ls /
```

It is not a security boundary. Only a program's file calls are confined: the kernel's own commands (`mount`, `chown`, `reboot` and the like) still act on the machine's one filesystem, so a root user can leave a jail. It is for running a command against a different tree, not for containing one.

## See also

`ps`, `kill`, `mount`
