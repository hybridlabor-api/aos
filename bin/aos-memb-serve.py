#!/usr/bin/env python3
"""AOS wrapper: serve the installed memB run.py over MCP streamable-http (127.0.0.1 only).

memB's own entry (run.py) is stdio-only, but the FastMCP it is built on (mcp >= 1.x) already
speaks streamable-http, so this file imports run.py as a module (its __main__ guard keeps stdio
off), flips the in-memory FastMCP settings to stateless JSON responses, and runs that app behind
a bearer-token guard. No memB file is modified. Env: MEMB_DAEMON_PORT, MEMB_DAEMON_TOKEN,
MEMB_CLIENTS_DIR (shim lease files), AOS_MEMB_IDLE_SEC (self-stop after this idle span).
Usage: aos-memb-serve.py <path-to-memb-run.py>
"""
import hmac
import importlib.util
import json
import os
import sys
import threading
import time
from datetime import datetime, timezone

if len(sys.argv) < 2:
    print("usage: aos-memb-serve.py <memb run.py>", file=sys.stderr)
    raise SystemExit(2)

run_py = os.path.abspath(sys.argv[1])
spec = importlib.util.spec_from_file_location("memb_run", run_py)
if spec is None or spec.loader is None:
    print(f"cannot load {run_py}", file=sys.stderr)
    raise SystemExit(2)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)  # builds the Memory instance and registers the tools; does not serve

mcp = mod.mcp
port = int(os.environ.get("MEMB_DAEMON_PORT") or 0)
if not port:
    print("MEMB_DAEMON_PORT is required", file=sys.stderr)
    raise SystemExit(2)
token = os.environ.get("MEMB_DAEMON_TOKEN") or ""
if not token:  # never serve unauthenticated: an empty token would open memB to every local process
    print("MEMB_DAEMON_TOKEN is required", file=sys.stderr); raise SystemExit(2)
idle_sec = max(1, int(float(os.environ.get("AOS_MEMB_IDLE_SEC") or 1800)))
clients_dir = os.environ.get("MEMB_CLIENTS_DIR") or os.path.expanduser("~/.aos/run/memb-clients")

mcp.settings.host = "127.0.0.1"
mcp.settings.port = port
mcp.settings.stateless_http = True
mcp.settings.json_response = True

_last_activity = [time.time()]


def _send_json(send, status, payload):
    body = json.dumps(payload).encode()

    async def _respond():
        await send({
            "type": "http.response.start",
            "status": status,
            "headers": [[b"content-type", b"application/json"], [b"content-length", str(len(body)).encode()]],
        })
        await send({"type": "http.response.body", "body": body})

    return _respond()


class Guard:
    """Pure ASGI guard: bearer token on everything, GET /healthz for the shim's probe."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers") or []}
        if token and not hmac.compare_digest(headers.get("authorization", ""), f"Bearer {token}"):
            await _send_json(send, 401, {"ok": False, "error": "unauthorized"})
            return
        if scope.get("path") == "/healthz":
            await _send_json(send, 200, {"ok": True})
            return
        if scope.get("path") == "/mcp":
            _last_activity[0] = time.time()
        await self.app(scope, receive, send)


def _fresh_lease():
    try:
        names = os.listdir(clients_dir)
    except OSError:
        return False
    now = time.time()
    for name in names:
        if not name.endswith(".json"):
            continue
        try:
            with open(os.path.join(clients_dir, name), encoding="utf-8") as fh:
                at = datetime.fromisoformat(json.load(fh)["updatedAt"].replace("Z", "+00:00"))
            if now - at.replace(tzinfo=timezone.utc).timestamp() <= idle_sec:
                return True
        except Exception:
            continue
    return False


def _idle_watcher(server):
    while not server.should_exit:
        time.sleep(min(10.0, max(0.5, idle_sec / 6)))
        if time.time() - _last_activity[0] >= idle_sec and not _fresh_lease():
            server.should_exit = True
            return


def main():
    import uvicorn

    app = Guard(mcp.streamable_http_app())
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    threading.Thread(target=_idle_watcher, args=(server,), daemon=True).start()
    server.run()


if __name__ == "__main__":
    main()
