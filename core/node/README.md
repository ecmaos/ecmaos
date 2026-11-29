# @ecmaos/node

ecmaOS in a Node process: the same kernel as the browser, with a terminal on your stdin and stdout. Node 24 or newer.

```sh
npx ecmaos                  # a machine in ./.ecmaos
npx ecmaos --data ~/vm      # or in a folder of your choosing (also $ECMAOS_DATA)
npx ecmaos --ephemeral      # a root in memory; nothing is kept
npx ecmaos --login          # ask for a user name and password on the console, instead of logging in as root
```

## The data folder

Everything the machine persists lives in one folder: `$ECMAOS_DATA`, else `./.ecmaos`. It holds `root.db`
(a SQLite database in WAL mode, with its `-wal` and `-shm` files): the root filesystem, with the owners, modes and
symlinks of its files, and the kernel's settings. Nothing is written outside it, so the folder can be moved, backed up
or deleted as a whole. Commits survive the process being killed; `ECMAOS_SYNCHRONOUS=full` also survives power loss at
a cost in speed. Each file is one row, so very large files are slow and take memory to write.

## Programs

The initfs and the permissively licensed programs of `@ecmaos/coreutils` come with this package, and boot reads them
from disk, with no network. The GPL programs (`vim`, `nano`, `make`, ...) are not part of it: install
`@ecmaos/coreutils-copyleft` beside it to have them (`ECMAOS_COPYLEFT=0` ignores it).

## Licenses

`@ecmaos/node` is MIT OR Apache-2.0. `dist/ecmaos.mjs` has ZenFS (`@zenfs/*`), `utilium` and `memium` bundled into it, all
LGPL-3.0-or-later and unmodified except `@zenfs/core`, which carries a patch adding POSIX ACLs (`patches/@zenfs__core@2.8.3.patch` in the repository); their texts, and ecmaOS's own, are in this package's `licenses/` folder (and, in a
running machine, `/usr/share/licenses/`: run `licenses` to list them). To use a modified copy of any of them, follow
`licenses/@zenfs/README.md`: replace the dependency's `dist` in a clone of
[the repository](https://github.com/ecmaos/ecmaos) and run `pnpm --filter @ecmaos/node build`.

## `node` inside the machine

`node` in the guest shell runs JavaScript. It is a real `node` command line:

```sh
node script.js arg1 arg2        # a file, with its arguments (also .mjs and .cjs)
node -e "console.log(1 + 1)"    # evaluate;  -p prints the value
node --input-type=module -e "console.log(await 6 * 7)"
echo "console.log('hi')" | node # a script on standard input (or `node -`)
node                            # on a terminal: the REPL
node -i script.js               # run a file or -e, then the REPL
node -v | -h
```

The REPL is Node's own (`node:repl`), so it has history, completion, multi-line input, `_` and top-level `await`,
plus `.help`, `.editor`, `.save` and `.load` (these two use the machine's filesystem, not yours). `^C` cancels the line,
`^D` leaves. History is kept in `~/.node_repl_history` (`NODE_REPL_HISTORY` moves it; set it to the empty string to turn
it off). It is only available on this host: it needs `node:repl`, which a browser does not have.

`console.log` and `console.error` in a guest program write to the machine's stdout and stderr, so `>` and `|` work on them.
Programs cannot `import` other files or packages yet.

## Serving the site (`--serve`)

```
ecmaos --serve                          # http://127.0.0.1:30080, no machine started
ecmaos --serve=0.0.0.0:443 --tls-cert c.pem --tls-key k.pem --site ./dist
ecmaos --serve --listen                 # the site and logins from other machines, together
```

ecmaOS only runs on a page that is cross-origin isolated, which needs two response headers
(`Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`). `--serve` hands out the
built site with them on every response, so it is the quickest way to try a build or host one. The folder is `--site DIR`,
else `$ECMAOS_SITE`, else the kernel's `dist` beside this package; it must hold an `index.html`.

- GET and HEAD only, with ranges and ETags, and nothing outside the folder is served (not through `..`, an encoded
  `..`, or a symlink that points out).
- It listens on loopback unless you give it a certificate: a page is only a secure context over `https://`.
- Alone, it starts no machine. With `--listen`, both run in one process.
- Configuration for other hosts (Netlify, Cloudflare Pages, nginx, Caddy, Apache, Docker) is in `hosting/` in the source.

## Logging in from another machine (`--listen`)

```
ecmaos --listen                  # 127.0.0.1:30022
ecmaos --listen=40022            # another port
```

The machine then accepts logins over a WebSocket at `ws://127.0.0.1:30022/ecmaos` and gives each one a shell on a
terminal of its own (TTY 1 to 7; TTY 0 is the console, so seven at once). From another ecmaOS machine, in a browser or
in Node:

```
connect -p 123-456 root@127.0.0.1:30022      # the first time: enrols your key with the one-time code
connect root@127.0.0.1:30022                 # after that, your key is enough
```

On start the host prints its host key fingerprint and a pairing code for `root` (`--pair-user NAME` for someone else,
`--no-pair` for none). The code is six digits, works once, lasts ten minutes and is burned by three wrong guesses.

How it is trusted, in both directions:

- **The host proves who it is** with a key kept in `$ECMAOS_DATA/ecmaosd/host_key.json` (mode 0600). `connect` shows the
  fingerprint the first time and remembers it in `~/.ssh/known_hosts`; a different key later is refused before anything is
  sent. Check the fingerprint against the one the host printed, or give it with `--fingerprint`.
- **You prove who you are** by a signature from your own key (`~/.ssh/id_ecdsa`, an ECDSA P-384 key made the first time it
  is needed and unlocked by your login password) over a transcript that includes both sides' nonces, the host's
  fingerprint and the user name, so it is good for one exchange with one host. The host checks it against the user's
  `~/.ssh/authorized_keys`. Pairing adds your key there.
- A refusal is always the same message, whether the user exists or not, and is held back for a second; three refusals end
  the connection, and ten in a minute make the host stop answering for a while.

### The network gateway (`--gateway`)

```
ecmaos --listen --gateway                                     # root on machines that log in may reach the public internet through this host
ecmaos --listen --gateway --gateway-allow '*.example.com:443'  # only these
ecmaos --listen --gateway --gateway-deny 203.0.113.0/24 --gateway-user alice --gateway-user root
```

A browser tab cannot open a TCP socket, so a machine that logs in to this one can ask it to: `nc -g root@host:30022 example.com 80`
opens a plain TCP flow made by this host (one `net` channel of the peer protocol per flow). Everyone who may use it can reach
whatever it can, so it is off unless asked for and closed by default:

- **Never reachable, unless a rule names the address:** this host (`127.0.0.0/8`, `::1`), `10.0.0.0/8`, `172.16.0.0/12`,
  `192.168.0.0/16`, link-local and cloud metadata addresses (`169.254.0.0/16`, `fe80::/10`), unique-local (`fc00::/7`), carrier-grade
  NAT, multicast and the unspecified address, also when written as IPv4-in-IPv6. A rule for a *name* never opens one of these; a rule for the
  address or network does (`--gateway-allow 10.0.0.0/8:443`).
- **Every address a name resolves to is checked, and the connection goes to a checked address**, so a name that answers
  differently the second time gets nothing past it.
- **`--gateway-allow`** (repeatable): with any given, only destinations they match are reachable. **`--gateway-deny`** always wins.
  A rule is `HOST[:PORTS]` (`*` matches anything in a name), `ADDRESS[/BITS][:PORTS]`, or `[IPV6[/BITS]]:PORTS`; PORTS is `80`, `80-90` or `80,443`.
- **Who:** `root` on the machines that log in, unless `--gateway-user NAME` (repeatable) says otherwise.
- **Limits:** `--gateway-max-flows N` per login (default 32); a flow idle for 5 minutes is closed.
- **ICMP:** a guest's `ping` asks this host to send one echo per request, by running the host's own `ping` program (Node has no raw sockets, and the system `ping` already has the privilege it needs). An echo has no port, so only rules without ports speak for it: a deny rule without ports blocks it, and with `--gateway-allow` one without ports must match (`example.com:443` does not let a guest ping `example.com`). Blocked ranges stay blocked unless an address rule without ports names them. At most 4 echoes in flight per login, each logged. `--gateway-no-icmp` turns it off; a host with no usable `ping` answers `unsupported`, and the guest falls back to timing a TCP connection.
- **On an address beyond loopback** it also needs `--gateway-public`, and TLS: it then proxies for anyone who can log in.
- **Audit:** each flow is logged to the console (`gateway: root -> example.com:443 (93.184.216.34) opened`, and the bytes at the end),
  also under `--quiet`.
- **From a program:** `gateway up root@host:30022` on the guest keeps a link to this machine, and a program's `connect()` to an
  IPv4 or IPv6 address (a WASM program's `socket()`/`connect()`) is then a flow through it, subject to the same rules.
- **Name lookups:** a guest can ask this machine to resolve a name (`getaddrinfo` in a program, after `/etc/hosts`). It answers only
  with addresses it would connect to: a name pointing into a blocked range is answered as unresolvable unless an allow rule
  names that range, deny rules apply, and with allow rules the name (or an address) must match one. Each lookup is logged.
- **UDP:** a flow can be UDP (`{ proto: 'udp' }`): one connected socket to one checked address, each datagram a control message in
  both directions, same rules and limits as TCP, logged on open and close. Not flow controlled; datagrams are dropped, not queued.
- **Inbound (`--gateway-listen PORTS`):** off unless named. With `--gateway-listen 8000-8099` a guest may ask this host to open one
  of those ports (`gateway expose 3000 8080` on the guest), and every connection to it is carried to the guest on a channel this
  host opens, under the same user list, idle timeout and audit log. Ports open on `127.0.0.1` unless `--gateway-listen-address`
  says otherwise (a wider address also needs `--gateway-public`). At most 4 listeners per login and 16 connections per listener;
  the port closes when the guest stops it or the link goes. `--gateway-listen-allow 10.0.0.0/8,192.168.1.5` drops anyone else
  (logged); without it the bind address is the only control. With `gateway expose -u` the port is a UDP socket: each datagram goes
  to the guest as a control message naming its sender (at most 500 a second, dropped past that), and the guest's reply
  goes only to a peer that sent something in the last two minutes, so an exposed port cannot be used to reach other addresses.
- **IPv6:** destinations, names (AAAA), inbound ports and peers all work as for IPv4, with the same rules (`[::1]:80`-style rules, the blocked ranges above). `--gateway-listen-address ::1` opens guest ports on the host's IPv6 loopback and `::` on every address (also needs `--gateway-public`; it takes IPv4 clients as well, shown to the guest by their IPv4 address). A peer is named `[address]:port` on the wire for IPv6, and `address:port` for IPv4.

### Sharing files between machines

```
ecmaos --listen --export share=/srv/project:rw       # offer a host folder (read-only unless :rw)
mount -t ecmaos root@127.0.0.1:30022/share /mnt/share   # on the other machine: mount it (asks for your password)
share root@127.0.0.1:30022 /home/me/work work       # or from the other machine: offer one of its folders to this host
```

A mount reaches the other machine's files through the same login as `connect`. Read this before relying on it:

- **The folder is copied into memory when it is mounted.** Programs read a mount through a synchronous API, so the machine
  keeps a copy and answers from it. A tree of more than 5000 files or 50 MB is refused (`-o maxfiles=` and `-o maxsize=`
  change that; the memory used is a few times the data).
- **A change made on the other side afterwards is not seen** until the mount is made again.
- **A change made here is accepted at once and sent on in the background.** If the other machine refuses it (a read-only
  export, a permission, the link gone), the machine logs it and the copy no longer matches; the asynchronous API fails
  properly. After the host goes away, reads still work from the copy, changes cannot be sent, and `umount` works.
- **Ownership:** files appear owned by `uid=`/`gid=` (default root); the other machine's owners mean nothing here.
  Symbolic links are shown as links but cannot be created, and nothing is followed out of an exported folder.
- **Who can reach an export:** any user who can log in to the host. Anything exported is exposed to all of them; export a folder you would
  hand to any of them. `share` is accepted only from root.

### Using a host's devices

```
ecmaos --listen --device ttyusb=file:/dev/ttyUSB0:rw   # offer a host device (read-only unless :rw; :wo for write-only)
attach root@127.0.0.1:30022/ttyusb                     # on the other machine: /dev/ttyusb appears (asks for your password)
attach -c ttyusb ping                                  # an operation the device knows (JSON arguments)
attach -l                                              # list; attach -d ttyusb removes it
```

The other way round, a machine can offer one of its own devices to the host, which makes `/dev/NAME` for it (root only on the
host, and the host refuses a name it already has):

```
attach -s root@127.0.0.1:30022 usbserial serial:0,baud=115200   # from a browser: its first Web Serial port, as /dev/usbserial on the host
```

`serial:N` is the Nth port the browser has been given (`serial request` asks for one). The port is opened at the speed given,
`/dev/ttyACM<n>` or `/dev/ttyUSB<n>` on the browser's own machine is the port as a terminal (`stty -F` sets its speed), and controls (`attach -c NAME signals`,
`set-signals {"dtr":true}`) reach the port's lines. Unplugging the port ends the device on the host.

A device is opened by name, and only the devices the host lists exist: by `--device` (repeatable) or one per line in
`$ECMAOS_DATA/ecmaosd/devices` (`NAME=file:PATH[:rw|:wo]`, `#` for comments). The default is to offer nothing.

- **Only root** on the other machine can attach, and a device is offered to root only, since attaching makes a device node.
- **A device is read-only unless the host said otherwise**, and the host enforces that: bytes written to a device offered
  read-only end the channel. A `file` device is held by one machine at a time (`EBUSY` for another).
- **Reads and writes are paced.** Bytes reach the machine only as fast as programs read them (the channel's credit goes
  back when a program takes them), and a write takes only what the device has taken, so a slow device slows its writer instead of
  filling memory. A program that reads `/dev/NAME` sleeps until data arrives; `O_NONBLOCK` and `poll` work.
- **Unplugging:** when the device or the host goes away, `/dev/NAME` is removed and a program with it open reads the end of the file.
- **What `file:` is:** a file, FIFO or character device, opened without blocking and polled (a few milliseconds of latency
  when idle). A regular file is read to its end, which ends the device. It does not set a serial port's speed: configure the
  port on the host (`stty -F`). A device that sets its own parameters belongs in a class adapter (serial, HID, ...), which come next.
- **Names:** `/dev/NAME` must not already exist here; give another with `attach HOST/DEVICE NAME`. A process with a manifest
  listing `devices` needs `remote` (or the name) in it.
- **Without TLS nothing is encrypted**: use it over loopback or `wss://`.

### Listening beyond this machine (TLS)

```
ecmaos --listen=0.0.0.0:30022 --tls-cert cert.pem --tls-key key.pem   # serves wss://
mount -t ecmaos wss://root@myhost.example:30022/share /mnt/share       # clients name the host with wss://
connect wss://root@myhost.example:30022
```

Without a certificate only a loopback address can be bound (`--listen=0.0.0.0` is refused). With one the daemon serves
`wss://` (TLS 1.2 or later), on loopback too. A page served over `https://` can only reach `wss://` (or loopback), so a browser
needs a certificate its platform trusts for the name it uses (a real one, or a local CA such as mkcert's); a Node machine
checks it against the system store and `NODE_EXTRA_CA_CERTS`. The login does not depend on the certificate: the host key is
still pinned in `~/.ssh/known_hosts` and the user is still proved by their own key, so TLS adds privacy on the wire and a
check of the name. Over TLS the `Host` header check is dropped (the certificate ties the name to the machine); the `Origin`
allow-list stays. Pairing codes are printed on the host's console, so a code is only as private as that console.

What it does **not** do: without TLS **nothing is encrypted**, so keep to loopback; anything else on the machine can read the
traffic, and anything that can reach 127.0.0.1 can try to log in, so it is the key, not the port, that keeps people out.
Exposing a port to a network also exposes the login to guessing: three failures end a connection and ten a minute stop the
host answering for a while, but put it behind a firewall you control. Browsers are additionally held to an allow-list of
pages (`--allow-origin`, repeatable, replacing the default of `https://ecmaos.sh` and `http://localhost:*`), and without
TLS the `Host` header must be the loopback name (against DNS rebinding). A client that sends no `Origin` is not a browser and
goes straight to the key check.

The protocol is `@ecmaos/peer`: a binary codec, a version handshake, and channels with credit-based flow control.
The logins here use `auth`, then `tty` (bytes in and out, `resize` messages); files use `fs` (mount an export) and `fs-share` (offer a folder); devices use `device` (use a host's device) and `device-share` (offer one of yours).

## Security: run only code you trust

`ecmaos` runs as you, and what runs inside it is not sandboxed from the machine it runs on.

- **JavaScript programs are not contained.** A JS program in the guest (a `.js` file run through `/bin/node`) runs in a Node
  worker thread with Node's full API. It can read the process environment (including any secrets in it), read and write
  any file you can, and open network connections, whatever the guest's own users and permissions say. I confirmed this
  by running a guest program that read `process.env`, read `/etc/hostname` on the host and wrote a file there.
- **WebAssembly programs are contained.** `jq`, `vim`, `make` and the rest of the packaged programs reach the system only
  through syscalls into the guest, so they see the guest's filesystem and nothing else.
- **The guest's users are not a boundary against the host.** `root` in the guest has no more reach than any other user
  of it, and none of them is a separate host user.
- **Start it with only what it needs.** Run it in a directory and with an environment you would hand to the code inside it;
  for untrusted code, use a container or a VM, and give it no secrets.
- **What it does guarantee:** the kernel itself writes only inside the data folder (see above), and `--ephemeral` writes
  nowhere. This is a statement about the kernel, not about guest JavaScript.

## Behaviours to know

- **`reboot` starts a new process** with the same arguments, so the old kernel's mounts and workers never carry over.
  The new process reads the same stdin, so on piped input it sees only what is left.
- **End of input** (a script running out, or the terminal closing) halts the machine after the commands already typed have run.
  `halt`, `shutdown` (a link to it), `poweroff`, `exit` at the console's own shell (not in a nested one such as `su`), `^D` on an empty line,
  `SIGTERM` and `SIGHUP` also exit with status 0; a second signal ends the process at once.
- **`^D`** at an empty prompt does nothing yet.
- **Remote logins** end when the shell exits (`exit`) or the connection drops; whatever was running on the terminal is hung up.

## Tests

- `pnpm --filter @ecmaos/node test` builds the bundle and runs the tests that spawn it: a smoke test, logins over a socket
  (pairing, keys, refusals, two machines using `connect`), persistence across
  processes, lifecycle (halt, poweroff, end of input, SIGTERM, reboot), JavaScript programs, and the terminal on a
  pseudo-terminal (needs `python3`; skipped on Windows).
- `pnpm --filter @ecmaos/kernel test:node` runs the kernel's own tests on Node with no DOM (`vitest.node.config.ts`). The
  files that need a page are listed there, each with its reason, and stay in the jsdom project.

## Licensing

`@ecmaos/node` is MIT OR Apache-2.0. `dist/ecmaos.mjs` has [ZenFS](https://github.com/zen-fs/core) (`@zenfs/core`, `@zenfs/linux` and others) bundled into it, Copyright © James Prevett and other ZenFS contributors, licensed under the [LGPL 3.0 or later](https://www.gnu.org/licenses/lgpl-3.0.html) and [COPYING.md](https://github.com/zen-fs/core/blob/main/COPYING.md); the texts are in `/usr/share/licenses/@zenfs/` inside the machine.

To run with a modified ZenFS, build this package from the [ecmaOS repository](https://github.com/ecmaos/ecmaos) against your copy: the steps are in `/usr/share/licenses/@zenfs/README.md` (in the repository, `core/kernel/public/initfs/usr/share/licenses/@zenfs/README.md`).
