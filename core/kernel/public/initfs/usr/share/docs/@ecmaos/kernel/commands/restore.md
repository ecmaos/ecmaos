# restore

`man @ecmaos/kernel/commands/restore`

## Synopsis

```
restore [--yes] [-C DIR] FILE
```

## Description

Put the files of a `backup` archive (any gzipped tar) back on the machine. Each file in the archive replaces the file of the same name, with its owner and mode. Files that are not in the archive are left alone, so a restore does not remove anything.

Without `--yes` it only says how many entries the archive holds and under which directories, and changes nothing. An archive with a name that leaves the directory it unpacks into (`..`) is refused.

Reload the page, or run `reboot`, afterwards, so that nothing keeps running on what was replaced.

## Options

```
  -C, --directory=DIR  unpack under DIR instead of /
      --yes            do it
      --help           display this help and exit
```

## Examples

```
upload /tmp                # pick the archive in the browser; it lands in /tmp
restore /tmp/machine.tgz   # see what it holds
restore --yes /tmp/machine.tgz
restore --yes -C /mnt/x /tmp/machine.tgz
```

## See also

`backup`, `tar`, `upload`
