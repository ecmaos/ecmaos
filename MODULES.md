# EcmaOS Modules

A kernel module is a file, `NAME.ko.mjs` (TypeScript or JavaScript, runs in the kernel) or `NAME.ko.wasm` (a sandboxed
WebAssembly component, for example from Rust). Make one with `turbo gen module`, and see the Modules section of the
[README](./README.md) for what a module can do and how `insmod`, `modprobe` and `pkg install` load it.

## Official Modules

> Full list at [https://www.npmjs.com/org/ecmaos-modules](https://www.npmjs.com/org/ecmaos-modules)

- `@ecmaos-modules/boilerplate`: A simple boilerplate module (TypeScript)

## Community Modules

> Submit a PR to add your module!

**None yet, [make one!](./README.md)**
