---
"@ecmaos-apps/desktop": patch
---

fix: the start menu, context menus, window overview and snap preview are drawn over windows. They sat inside the wallpaper's layer, which is under every window, so a window covered the start menu; they are now in a layer of their own above the windows.
