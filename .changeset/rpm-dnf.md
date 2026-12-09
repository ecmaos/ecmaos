---
"@ecmaos/kernel": minor
"@ecmaos/package-index": patch
---

feat: `rpm`, `dnf` and `yum`, the Fedora and Red Hat package tools, as front-ends of `pkg`. `dnf install`, `remove`, `upgrade`, `list`, `info`, `search`, `provides`, `group` and the rest print dnf's table and prompt (`Is this ok [y/N]:`); `rpm -q`, `-qa`, `-ql`, `-qi`, `-qf`, `-qR`, `--queryformat`, `-i`, `-e` and `-V` answer as rpm does, with every package shown as release `1`, architecture `noarch` (`wasm32` for a WebAssembly program). An `.rpm` holds native code and is refused with a pointer to `pkg install`. The package index gained an `rpm` section of Fedora names (`openssh-clients`, `bind-utils`, `vim-enhanced`, `python3-pip`, `procps-ng` and more).
