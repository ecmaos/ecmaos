---
"@ecmaos/kernel": minor
---

feat: releases have codenames, named after winds: one for each minor version, in alphabetical order (1.0 is Auster, 1.1 is Bora). `/etc/os-release` gets `VERSION_CODENAME`, the name beside the version in `VERSION` and `PRETTY_NAME`, `BUILD_ID`, `ANSI_COLOR`, `SUPPORT_URL` and `BUG_REPORT_URL`, so `lsb_release -c` prints it (it said `n/a`) and `fastfetch` and `hostnamectl` show it; the boot banner names it too. The list is `core/kernel/codenames.json`, and a test fails when the current version has no name.
