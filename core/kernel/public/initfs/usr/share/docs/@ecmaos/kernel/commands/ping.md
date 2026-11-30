# ping

`man @ecmaos/kernel/commands/ping`

## Synopsis

```
ping [-c COUNT] [-i SECONDS] [-W SECONDS] [-T] [-p PORT] HOST
```

## Description

Sends ICMP echo requests to a host and prints each reply with its TTL and round-trip time. A browser cannot send ICMP, so the host the gateway runs on does it (`gateway up`): it resolves the address, checks it against the gateway's rules, runs its own `ping` program once per request, and sends back the result. An echo has no port, so only gateway rules without ports speak for it: a deny rule without ports blocks it, and with allow rules one without ports must match (`example.com:443` lets you connect to port 443, not ping the host). Private and metadata addresses stay unreachable unless an address rule without ports names them.

When the gateway cannot send echoes (an older gateway, one started with `--gateway-no-icmp`, or a host where `ping` is missing or not permitted), `ping` says so and times a TCP connection instead: it connects to a port (443 unless `-p` says otherwise), closes the connection and prints how long it took to open. A host that does not listen on that port counts as a failure although it may be up. `-T` or `-p` asks for that directly. `localhost` and the other loopback addresses are this machine, and `ping` says so without timing anything.

Options: `-c COUNT` (default 4), `-i SECONDS` between requests (default 1), `-W SECONDS` to wait for each reply (default 2, at most 10), `-T`/`--tcp`, `-p PORT`.

Exit status is 0 if any reply came, 1 if none did, and 2 for a bad request, a refused host or a name that does not resolve.

## Examples

```
ping example.com
ping -T -c 3 -p 22 192.0.2.7
```

## See also

`@ecmaos/kernel/commands/host`, `@ecmaos/kernel/commands/gateway`
