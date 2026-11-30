# app

`man @ecmaos/kernel/commands/app`

## Synopsis

```
app <program> [args...]
```

## Description

Run an app: a file whose first line is `#!/bin/app`. `app <file> [args...]` is what `execve` runs for it, so `./code` and a shell's `code` both work. The app is sandboxed unless its package's `package.json` asks to be privileged and root owns the file with no one else able to write it. Either way, the value the app returns becomes the exit status of `app`.

A file with the `#!ecmaos:` header of 0.x is not run: `app` says so and exits 126. Update the package that installed it.

You rarely type this yourself: running an app by name goes through it.

## Exit status

The app's return value, 2 when no program is given, and 1 when the program cannot be read or run (the reason is printed on standard error).

## See also

`@ecmaos/kernel/commands/install`, `@ecmaos/kernel/commands/uninstall`
