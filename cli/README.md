# Nest CLI

Connect through Nest SSH or the web terminal. On Linux amd64, the bastion installs `/usr/local/bin/nest` on first login and checks its SHA-256 digest on subsequent logins. It leaves separately installed commands at that path alone. The shell opens before the background check starts. On first login, `nest` may take a moment to appear. Failed installs time out after three seconds and retry on the next login.

Operators building outside Docker need Go 1.23+ on the build host. Run `bun run build` in `mocinno/backend` and ship `dist/nest` with the backend and bastion. Set `NEST_CLI_PATH` on the server for a different binary location. Restart both processes when deploying a new binary.

Run `nest` for a local overview or `nest help` for all commands.

```sh
nest get_port
nest resources
nest ports
```

The port is released immediately. Bind your service promptly. Resource figures reflect the root filesystem and memory visible through /proc in the container.

## Account commands

Connect through Nest SSH or the web terminal. Commands use the active session automatically. The SSH server must allow remote Unix socket forwarding. Processes with root access in the same container can also use these four operations while a session is open.

```sh
nest caddy list
nest caddy add app.example.org --proxy 3000
nest caddy rm app.example.org
nest backups
```

Omitting the proxy uses Mocinno's default port (80). Localhost targets like `localhost:3000` also work. Remote upstreams and administrator impersonation via `--user` are unsupported. Nest synchronizes domain changes automatically.

The old `nest caddy reload`, `nest db create NAME` and `nest setup docker` commands print migration instructions and exit nonzero so scripts can detect that no action was taken.
