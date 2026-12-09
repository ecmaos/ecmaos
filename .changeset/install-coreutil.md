---
"@ecmaos/coreutils": minor
---

feat: `install`, GNU's file-copying command: `install -m 755 a b`, `install -d dir`, `install -D a dir/b`, `-t`, `-T`, `-o`, `-g`, `-p`, `-C`, `-b`, `-v`. A file gets the mode asked for (`rwxr-xr-x` by default, the umask does not apply) and a destination that exists is replaced, not written through. `-s` is accepted and does nothing. The package manager that used the name is now `pkg`.
