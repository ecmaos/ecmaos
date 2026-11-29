# backup

`man @ecmaos/kernel/commands/backup`

## Synopsis

```
backup [-o FILE] [--no-shadow] [PATH...]
```

## Description

Save the machine's own files in a gzipped tar, with owners and modes, and download it through the browser. With no `PATH` it saves `/root`, `/home`, `/etc` and `/usr/local`, those that exist. Programs installed for the whole system under `/usr` (except `/usr/local`) are not saved; `install` fetches them again.

Without `-o` the archive is made in `/tmp`, which lives in memory, so it has to fit there; with `-o FILE` it is written to `FILE` and nothing is downloaded, which is the way to keep a large one on a mounted disk.

The archive holds the password hashes of `/etc/shadow` unless `--no-shadow` is given, and says so. Keep it private; a machine restored from one made with `--no-shadow` has no passwords.

## Options

```
  -o, --output=FILE  write FILE and stop
      --no-shadow    leave out /etc/shadow, /etc/gshadow and their backups
      --help         display this help and exit
```

## Examples

```
backup                           # make an archive and download it
backup -o /mnt/disk/machine.tgz  # keep it on a mounted disk
backup --no-shadow /root /etc    # something safe to hand to someone
tar -tzf machine.tgz             # see what is in it
```

## See also

`restore`, `tar`, `download`; the README's "Rescue boot" for a machine that will not start
