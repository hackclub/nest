#!/usr/bin/env python3
# must be ran on pve host

import os
import re
import subprocess
from http.server import BaseHTTPRequestHandler, HTTPServer

PREFIX = "2a01:4f9:3081:399c"
API_KEY = os.environ.get("NDP_API_KEY", "")

RESERVED_CPUS = 4


def set_raw_lxc(vmid, key, value):
    # raw lxc.* keys can't be set via the api with a token, so write the conf directly.
    # must stay above the first [snapshot] section or it applies to the snapshot instead
    line = f"{key}: {value}"
    conf_path = f"/etc/pve/lxc/{vmid}.conf"
    try:
        with open(conf_path) as f:
            lines = f.read().splitlines()

        out = []
        inserted = False
        for l in lines:
            if l.startswith(f"{key}:"):
                continue
            if l.startswith("[") and not inserted:
                out.append(line)
                inserted = True
            out.append(l)
        if not inserted:
            out.append(line)

        with open(conf_path, "w") as f:
            f.write("\n".join(out) + "\n")
    except Exception:
        pass


def write_cgroup(paths, value):
    for path in paths:
        try:
            with open(path, "w") as f:
                f.write(value)
        except Exception:
            pass


def pin_cpuset(vmid):
    ncpus = os.cpu_count()
    if not ncpus or ncpus <= RESERVED_CPUS:
        return

    cpuset = f"{RESERVED_CPUS}-{ncpus - 1}"
    set_raw_lxc(vmid, "lxc.cgroup2.cpuset.cpus", cpuset)
    write_cgroup(
        (
            f"/sys/fs/cgroup/lxc/{vmid}/cpuset.cpus",
            f"/sys/fs/cgroup/lxc/{vmid}/ns/cpuset.cpus",
        ),
        cpuset,
    )


def uncap_memory_high(vmid):
    set_raw_lxc(vmid, "lxc.cgroup2.memory.high", "max")
    write_cgroup((f"/sys/fs/cgroup/lxc/{vmid}/memory.high",), "max")


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        auth = self.headers.get("Authorization", "")
        if auth != f"Bearer {API_KEY}" or not API_KEY:
            self.send_response(403)
            self.end_headers()
            self.wfile.write(b"Forbidden")
            return

        m = re.match(r"/add/(\d+)", self.path)
        if not m:
            self.send_response(400)
            self.end_headers()
            self.wfile.write(b"Bad request")
            return

        vmid = m.group(1)

        pin_cpuset(vmid)
        uncap_memory_high(vmid)

        try:
            cfg = subprocess.check_output(
                ["pct", "config", vmid], stderr=subprocess.DEVNULL
            ).decode()
            match = re.search(rf"ip6={PREFIX}::([^/,\s]+)", cfg)
            if match:
                addr = f"{PREFIX}::{match.group(1)}"
                subprocess.run(
                    ["ip", "-6", "neigh", "add", "proxy", addr, "dev", "vmbr0"],
                    stderr=subprocess.DEVNULL,
                )
                subprocess.run(
                    ["ip", "-6", "route", "add", f"{addr}/128", "dev", "vmbr4030"],
                    stderr=subprocess.DEVNULL,
                )
                self.send_response(200)
                self.end_headers()
                self.wfile.write(f"Added {addr}".encode())
                return
        except Exception:
            pass

        self.send_response(404)
        self.end_headers()
        self.wfile.write(b"Not found")

    def log_message(self, *args):
        pass


HTTPServer(("0.0.0.0", 9191), Handler).serve_forever()
