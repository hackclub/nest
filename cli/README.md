# Nest CLI

Download and extract the `nest-linux-amd64` artifact from a trusted Nest CLI Actions run. On x86-64 Linux, run `install -Dm755 nest ~/.local/bin/nest` and ensure `~/.local/bin` is on your PATH. Container image maintainers can install the binary at `/usr/local/bin/nest`. Updates use the same procedure.

Run `nest` for a local overview or `nest help` for all commands.

```sh
nest get_port
nest resources
nest ports
```

The port is released immediately. Bind your service promptly. Resource figures reflect the root filesystem and memory visible through /proc in the container.

## Account commands

Set `NEST_ACCESS_TOKEN` in your session to a bearer access token from a Nest OAuth client targeting `https://dashboard.hackclub.app/api/mcp`. The CLI has no interactive login yet. Keep tokens out of shell history and unset the variable after use. Commands affect the token owner's container, even when run elsewhere.

```sh
nest caddy list
nest caddy add app.example.org --proxy 3000
nest caddy rm app.example.org
nest backups
```

Omitting the proxy uses Mocinno's default port (80). Localhost targets like `localhost:3000` also work. Remote upstreams and administrator impersonation via `--user` are unsupported. Nest synchronizes domain changes automatically.

The old `nest caddy reload`, `nest db create NAME` and `nest setup docker` commands print migration instructions and exit nonzero so scripts can detect that no action was taken.
