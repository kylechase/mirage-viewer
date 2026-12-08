#!/usr/bin/env python3
"""
mirage-viewer: Zero-dependency HTTPS + Keep-Alive Proxy Server for Linux & Android Camera Overlay Streaming.

Serves the Mirage Live Viewer PWA over HTTPS (required by Android Chrome for getUserMedia camera access
over LAN) and proxies /api/vision/infer + /api/health to Helios (SYCL/HIP) or mirage-vk (Vulkan) using
persistent per-thread HTTP/1.1 keep-alive connections.
"""

from __future__ import annotations

import argparse
import http.client
import json
import mimetypes
import os
import shutil
import socket
import ssl
import subprocess
import sys
import threading
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Dict, List, Optional, Tuple

ROOT_DIR = Path(__file__).resolve().parent
WEB_DIR = ROOT_DIR / "web"
CERT_DIR = ROOT_DIR / "certs"


def discover_local_addresses() -> Tuple[List[str], List[str]]:
    """Return (ipv4_list, dns_names) for TLS SAN generation and startup banner."""
    ips = {"127.0.0.1"}
    dns = {"localhost"}

    try:
        hn = socket.gethostname()
        if hn:
            dns.add(hn)
            dns.add(f"{hn}.local")
    except Exception:
        pass

    # Primary outbound LAN IP
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            ips.add(s.getsockname()[0])
    except Exception:
        pass

    # All non-loopback IPv4 addresses via `ip -4 addr`, skipping Docker/container virtual bridges
    if shutil.which("ip"):
        try:
            out = subprocess.check_output(["ip", "-4", "-o", "addr", "show"], text=True, stderr=subprocess.DEVNULL)
            for line in out.splitlines():
                parts = line.split()
                if len(parts) >= 4:
                    iface = parts[1]
                    if iface.startswith(("lo", "docker", "br-", "veth", "virbr", "cni", "podman")):
                        continue
                    ip = parts[3].split("/")[0]
                    if ip and not ip.startswith("127."):
                        ips.add(ip)
        except Exception:
            pass

    # Tailscale IP + MagicDNS if active
    if shutil.which("tailscale"):
        try:
            ts_ip = subprocess.check_output(["tailscale", "ip", "-4"], text=True, stderr=subprocess.DEVNULL).strip().splitlines()
            for ip in ts_ip:
                if ip.strip():
                    ips.add(ip.strip())
        except Exception:
            pass
        try:
            st = json.loads(subprocess.check_output(["tailscale", "status", "--json"], text=True, stderr=subprocess.DEVNULL))
            self_node = st.get("Self") or {}
            dns_name = (self_node.get("DNSName") or "").rstrip(".")
            if dns_name:
                dns.add(dns_name)
        except Exception:
            pass

    return sorted(ips), sorted(dns)


def ensure_tls_cert(cert_path: Path, key_path: Path, ips: List[str], dns_names: List[str], force_regen: bool = False) -> None:
    """Generate a self-signed TLS certificate with proper SANs for localhost, LAN IPs, and Tailscale."""
    if not force_regen and cert_path.exists() and key_path.exists():
        return
    if not shutil.which("openssl"):
        raise RuntimeError("openssl is required to generate a self-signed TLS cert (or run with --http-only)")

    cert_path.parent.mkdir(parents=True, exist_ok=True)
    san_entries = [f"DNS:{d}" for d in dns_names] + [f"IP:{ip}" for ip in ips]
    san_str = ",".join(san_entries)

    cfg_path = cert_path.parent / "openssl-san.cnf"
    cfg_path.write_text(
        "[req]\n"
        "default_bits = 2048\n"
        "prompt = no\n"
        "default_md = sha256\n"
        "x509_extensions = v3_req\n"
        "distinguished_name = dn\n\n"
        "[dn]\n"
        "CN = mirage-viewer.local\n\n"
        "[v3_req]\n"
        "basicConstraints = CA:FALSE\n"
        "keyUsage = digitalSignature, keyEncipherment\n"
        "extendedKeyUsage = serverAuth\n"
        f"subjectAltName = {san_str}\n",
        encoding="utf-8",
    )

    subprocess.run(
        [
            "openssl", "req", "-x509", "-nodes", "-days", "365",
            "-newkey", "rsa:2048",
            "-keyout", str(key_path),
            "-out", str(cert_path),
            "-config", str(cfg_path),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    os.chmod(key_path, 0o600)


# Per-thread keep-alive HTTP connection pool keyed by (scheme, host, port)
_thread_local = threading.local()


def _get_conn_pool() -> Dict[Tuple[str, str, int], http.client.HTTPConnection]:
    pool = getattr(_thread_local, "pool", None)
    if pool is None:
        pool = {}
        _thread_local.pool = pool
    return pool


def _open_conn(scheme: str, host: str, port: int, timeout: float) -> http.client.HTTPConnection:
    if scheme == "https":
        ctx = ssl._create_unverified_context()
        conn: http.client.HTTPConnection = http.client.HTTPSConnection(host, port, timeout=timeout, context=ctx)
    else:
        conn = http.client.HTTPConnection(host, port, timeout=timeout)
    conn.connect()
    if conn.sock is not None:
        try:
            conn.sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        except OSError:
            pass
    return conn


def proxy_request(
    base_url: str,
    method: str,
    path: str,
    headers: Dict[str, str],
    body: Optional[bytes],
    timeout: float = 15.0,
) -> Tuple[int, str, bytes]:
    parsed = urllib.parse.urlparse(base_url.strip())
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError(f"Invalid backend URL: {base_url!r}")
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    prefix = parsed.path.rstrip("/")
    full_path = f"{prefix}{path}"
    key = (parsed.scheme, parsed.hostname, port)
    pool = _get_conn_pool()

    req_headers = dict(headers)
    req_headers.setdefault("Connection", "keep-alive")
    req_headers.setdefault("Host", f"{parsed.hostname}:{port}")

    last_err: Optional[Exception] = None
    for attempt in range(2):
        conn = pool.get(key)
        if conn is None:
            conn = _open_conn(parsed.scheme, parsed.hostname, port, timeout)
            pool[key] = conn
        try:
            conn.request(method, full_path, body=body, headers=req_headers)
            resp = conn.getresponse()
            data = resp.read()
            ct = resp.getheader("Content-Type", "application/json")
            if resp.will_close:
                conn.close()
                pool.pop(key, None)
            return resp.status, ct, data
        except (http.client.HTTPException, OSError, BrokenPipeError, ConnectionResetError) as exc:
            last_err = exc
            try:
                conn.close()
            except Exception:
                pass
            pool.pop(key, None)
            if attempt == 0:
                continue
    raise RuntimeError(f"Backend unreachable ({base_url}): {last_err}")


class ViewerServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(
        self,
        server_address,
        handler_cls,
        default_backend: str,
        allow_custom_backend: bool,
        presets: List[Dict[str, str]],
        classifier=None,
    ):
        super().__init__(server_address, handler_cls)
        self.default_backend = default_backend.rstrip("/")
        self.allow_custom_backend = allow_custom_backend
        self.presets = presets
        self.classifier = classifier


class ViewerHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    disable_nagle_algorithm = True

    def log_message(self, fmt: str, *args) -> None:
        # Suppress noisy per-frame access logs; only log errors or startup
        if args and isinstance(args[1], str) and not args[1].startswith(("2", "3")):
            sys.stderr.write(f"[mirage-viewer] {self.address_string()} {fmt % args}\n")

    def _send_bytes(self, status: int, content_type: str, data: bytes, extra_headers: Optional[Dict[str, str]] = None) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def _resolve_backend(self, query: Dict[str, List[str]]) -> str:
        srv: ViewerServer = self.server  # type: ignore[assignment]
        override = (
            self.headers.get("X-Mirage-Backend")
            or (query.get("backend", [""])[0] if query else "")
        ).strip()
        if override and srv.allow_custom_backend:
            return override.rstrip("/")
        return srv.default_backend

    def do_GET(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        if path == "/api/config":
            srv: ViewerServer = self.server  # type: ignore[assignment]
            payload = json.dumps({
                "default_backend": srv.default_backend,
                "allow_custom_backend": srv.allow_custom_backend,
                "presets": srv.presets,
                "classifier_enabled": srv.classifier is not None,
                "classifier_model": srv.classifier.model_name if srv.classifier is not None else "",
            }).encode("utf-8")
            self._send_bytes(200, "application/json", payload)
            return

        if path == "/api/health":
            backend = self._resolve_backend(query)
            try:
                # Works with both mirage-vk (/v1/health) and Helios (/health & /v1/health)
                status, ct, data = proxy_request(backend, "GET", "/v1/health", {}, None, timeout=4.0)
                if status == 404:
                    status, ct, data = proxy_request(backend, "GET", "/health", {}, None, timeout=4.0)
                self._send_bytes(status, ct, data)
            except Exception as exc:
                err = json.dumps({"status": "error", "backend": backend, "error": str(exc)}).encode("utf-8")
                self._send_bytes(502, "application/json", err)
            return

        # Serve static PWA files from web/
        rel = "index.html" if path in ("/", "") else path.lstrip("/")
        target = (WEB_DIR / rel).resolve()
        if not str(target).startswith(str(WEB_DIR.resolve())) or not target.is_file():
            self._send_bytes(404, "text/plain; charset=utf-8", b"Not Found")
            return

        ct, _ = mimetypes.guess_type(str(target))
        if target.suffix == ".webmanifest":
            ct = "application/manifest+json"
        elif target.suffix == ".js":
            ct = "application/javascript; charset=utf-8"
        elif target.suffix == ".css":
            ct = "text/css; charset=utf-8"
        elif target.suffix == ".html":
            ct = "text/html; charset=utf-8"
        elif target.suffix == ".svg":
            ct = "image/svg+xml"
        data = target.read_bytes()
        self._send_bytes(200, ct or "application/octet-stream", data)

    def do_POST(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        if path not in ("/api/vision/infer", "/api/vision/infer_batch"):
            self._send_bytes(404, "application/json", b'{"error":"Not Found"}')
            return

        cl_str = self.headers.get("Content-Length", "0")
        try:
            length = int(cl_str)
        except ValueError:
            self._send_bytes(400, "application/json", b'{"error":"Invalid Content-Length"}')
            return
        if length <= 0 or length > 32 * 1024 * 1024:
            self._send_bytes(400, "application/json", b'{"error":"Invalid body size"}')
            return

        body = self.rfile.read(length)
        backend = self._resolve_backend(query)
        target_path = "/v1/vision/infer" if path == "/api/vision/infer" else "/v1/vision/infer_batch"

        fwd_headers: Dict[str, str] = {
            "Content-Type": self.headers.get("Content-Type", "image/jpeg"),
            "Content-Length": str(len(body)),
        }
        for hk in (
            "X-Camera-Id",
            "X-Camera-Ids",
            "X-Include-Masks",
            "X-Include-Ocr",
            "X-Include-Scene",
            "X-Include-Reasoning",
            "X-Use-Mtp",
            "X-Fast-Names",
            "X-Watch-List",
            "X-Labels",
            "X-Filter-Labels",
            "X-Label-Threshold",
            "X-Max-Tokens",
            "X-Language",
            "X-Conf",
            "X-Text-Conf",
        ):
            val = self.headers.get(hk)
            if val is not None:
                fwd_headers[hk] = val

        use_scene = self.headers.get("X-Include-Scene", "0") in ("1", "true", "TRUE", "yes")
        use_fast_names = self.headers.get("X-Fast-Names", "0") in ("1", "true", "TRUE", "yes")
        try:
            status, ct, data = proxy_request(backend, "POST", target_path, fwd_headers, body, timeout=25.0)
            srv: ViewerServer = self.server  # type: ignore[assignment]
            if (
                status == 200
                and path == "/api/vision/infer"
                and not use_scene
                and not use_fast_names
                and srv.classifier is not None
                and self.headers.get("X-Include-Labels", "1") in ("1", "true", "TRUE", "yes")
            ):
                raw_labels = (self.headers.get("X-Labels") or "").strip()
                if raw_labels:
                    labels = [s.strip() for s in raw_labels.replace("\n", ",").split(",") if s.strip()]
                    if labels:
                        try:
                            thr = float(self.headers.get("X-Label-Threshold", "0.50"))
                        except ValueError:
                            thr = 0.50
                        filt = self.headers.get("X-Filter-Labels", "0") in ("1", "true", "TRUE", "yes")
                        try:
                            parsed_resp = json.loads(data.decode("utf-8"))
                            vision_obj = parsed_resp.get("vision") if isinstance(parsed_resp, dict) else None
                            if isinstance(vision_obj, dict):
                                srv.classifier.classify_vision_result(
                                    body, vision_obj, labels, threshold=thr, filter_only=filt
                                )
                                data = json.dumps(parsed_resp).encode("utf-8")
                                ct = "application/json"
                        except Exception as cls_err:
                            sys.stderr.write(f"[mirage-viewer] classifier warning: {cls_err}\n")
            self._send_bytes(status, ct, data)
        except Exception as exc:
            err = json.dumps({"error": str(exc), "backend": backend}).encode("utf-8")
            self._send_bytes(502, "application/json", err)


def main() -> None:
    parser = argparse.ArgumentParser(description="Mirage Live Camera Overlay Viewer (Linux + Android PWA)")
    parser.add_argument("--host", default="0.0.0.0", help="Bind address (default: 0.0.0.0)")
    parser.add_argument("--port", type=int, default=8443, help="Listen port (default: 8443)")
    parser.add_argument(
        "--backend",
        default=os.environ.get("MIRAGE_BACKEND", "http://127.0.0.1:18096"),
        help="Default Helios or mirage-vk server URL (default: http://127.0.0.1:18096)",
    )
    parser.add_argument(
        "--preset",
        action="append",
        default=[],
        help="Named backend preset in 'Label=http://host:port' format (repeatable)",
    )
    parser.add_argument(
        "--siglip-dir",
        default=str(ROOT_DIR / "models" / "siglip2-base-patch32-256"),
        help="Path to SigLIP2 ONNX directory for open-vocabulary watch-list labeling",
    )
    parser.add_argument("--no-classifier", action="store_true", help="Disable SigLIP2 open-vocabulary labeling")
    parser.add_argument("--classifier-threads", type=int, default=12, help="ONNX Runtime intra-op CPU threads")
    parser.add_argument("--http-only", action="store_true", help="Serve plain HTTP (for localhost or behind tailscale serve)")
    parser.add_argument("--regen-cert", action="store_true", help="Force regenerate self-signed TLS certificate")
    parser.add_argument("--lock-backend", action="store_true", help="Disallow changing backend URL from the browser UI")
    args = parser.parse_args()

    classifier = None
    if not args.no_classifier and Path(args.siglip_dir).is_dir():
        try:
            from classifier import Siglip2Classifier
            classifier = Siglip2Classifier(Path(args.siglip_dir), threads=args.classifier_threads)
            print(f"[mirage-viewer] Loaded open-vocabulary classifier: {classifier.model_name}", flush=True)
        except Exception as exc:
            print(f"[mirage-viewer] Open-vocabulary classifier unavailable ({exc}); running Mirage-only.", flush=True)

    presets: List[Dict[str, str]] = []
    for raw in args.preset:
        if "=" in raw:
            name, url = raw.split("=", 1)
            name, url = name.strip(), url.strip().rstrip("/")
            if name and url:
                presets.append({"name": name, "url": url})
    default_backend = args.backend.rstrip("/")
    if not presets:
        presets.append({"name": "Default", "url": default_backend})
    elif all(p["url"] != default_backend for p in presets):
        presets.insert(0, {"name": "Default", "url": default_backend})

    ips, dns_names = discover_local_addresses()
    srv = ViewerServer((args.host, args.port), ViewerHandler, default_backend, not args.lock_backend, presets, classifier=classifier)

    scheme = "http"
    if not args.http_only:
        cert_path = CERT_DIR / "cert.pem"
        key_path = CERT_DIR / "key.pem"
        ensure_tls_cert(cert_path, key_path, ips, dns_names, force_regen=args.regen_cert)
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(certfile=str(cert_path), keyfile=str(key_path))
        srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
        scheme = "https"

    print("========================================================================")
    print("  Mirage Live Camera Overlay Viewer (Linux + Android PWA)")
    print("========================================================================")
    print(f"  Default Vision Backend : {args.backend}")
    print(f"  Linux (local)          : {scheme}://localhost:{args.port}")
    for ip in ips:
        if ip != "127.0.0.1":
            tag = "Tailscale" if ip.startswith("100.") else "LAN"
            print(f"  Android / Remote ({tag:9s}) : {scheme}://{ip}:{args.port}")
    for d in dns_names:
        if d != "localhost" and ".ts.net" in d:
            print(f"  Tailscale MagicDNS     : {scheme}://{d}:{args.port}")
    if scheme == "https":
        print("  Note: Self-signed cert on LAN -> tap Advanced -> Proceed on Android Chrome.")
        print("        Or run `--http-only --port 8088` behind `tailscale serve 8088` for trusted HTTPS.")
    print("========================================================================", flush=True)

    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down mirage-viewer.")
        srv.server_close()


if __name__ == "__main__":
    main()
