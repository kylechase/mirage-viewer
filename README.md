# mirage-viewer

Cross-platform **Linux & Android PWA** test app that streams your device camera to a **Helios** (`helios` HIP / `helios-sycl` SYCL) or **`mirage-vk`** (Vulkan) server and renders real-time bounding boxes, 16×16 instance masks, and CTC Latin OCR overlays directly on the source device.

Zero external dependencies — runs with Python 3 standard library + `openssl`.

## Features

- **Linux & Android Camera Streaming**: Front/rear camera toggle (`Flip`), camera device picker, portrait & landscape safe-area layout, installable as an Android Home Screen PWA.
- **Built-in HTTPS + Keep-Alive Proxy**: Auto-generates a self-signed SAN TLS certificate covering `localhost`, local LAN IPs, and Tailscale IPs/MagicDNS so Android Chrome permits `getUserMedia()` camera access over the network.
- **Pipelined Low-Bandwidth Streaming**: Downscales frames offscreen to Mirage's native `512px` max side (`~20–35 KB` JPEG) and pipelines up to 2 in-flight binary POSTs to `/v1/vision/infer` with monotonic sequence ordering.
- **60 FPS Overlay Renderer**: Hardware-accelerated `<canvas>` overlay with colored bounding boxes, translucent 16×16 instance mask heatmaps, OCR text pills, live FPS/RTT/GPU timing HUD, Freeze Frame, and static Photo Test mode (drag-and-drop or file picker).
- **Three Detection Modes**:
  - **Scene Graph (Native GPU + MTP)**: Full open-vocabulary naming, attributes, spatial relations, events, and reasoning via Helios's 8-layer Mirage decoder + 1-layer MTP speculative decoding (`X-Include-Scene: 1`, `X-Use-Mtp: 1`).
  - **Watch-List Only (+ Optional Related)**: Detects only items matching your custom comma-separated watch list (plus optionally related objects via Scene Graph relations), with **Fast** mode using Helios's native GPU zero-decode `name_head` (`X-Fast-Names: 1`, ~45–95 FPS) and optional SigLIP2 fallback ([classifier.py](classifier.py)).
  - **Fast Detect**: Raw bounding boxes, 128×128 instance masks, and native GPU batched CTC Latin OCR.
- **Live Backend Switching**: One-tap HUD preset switcher + custom URL support; works identically with Helios (Intel Arc B390 SYCL or AMD Framework Desktop HIP) and `mirage-vk` (Vulkan).

## Quick Start

### 1. Start a Mirage Vision Backend

**Option A — Helios (Intel Panther Lake Arc B390, local Docker):**
```bash
docker run --rm -p 18096:18096 --device /dev/dri --group-add 983 --group-add 987 \
  -v ~/git/helios:/workspace -v ~/git/MIRAGE/models/cactus-mirage:/models/mirage:ro \
  -w /workspace helios-intel-dev:latest bash -c \
  "source /opt/intel/oneapi/setvars.sh --force >/dev/null 2>&1 && \
   ./helios-sycl --serve --mirage-weights /models/mirage --model none --host 0.0.0.0 --port 18096"
```

**Option B — Helios (AMD Framework Desktop Strix Halo `gfx1151`):**
```bash
./helios --serve --mirage-weights /path/to/cactus-mirage --model none --host 0.0.0.0 --port 18096
```

**Option C — Standalone `mirage-vk` (Vulkan FP16):**
```bash
mirage-vk serve --weights /path/to/cactus-mirage --bind 0.0.0.0:8090
```

### 2. Start `mirage-viewer`

**Prebuilt container image (GHCR, published on `v*` git tags):**
```bash
docker run --rm -p 8443:8443 ghcr.io/kylechase/mirage-viewer:latest \
  --host 0.0.0.0 --port 8443 --backend http://<helios-host>:18096
```

**Or run directly with Python 3:**
```bash
cd ~/git/mirage-viewer
python3 server.py --backend http://127.0.0.1:18096 --port 8443
```

`server.py` prints all reachable URLs:
- **Linux (same machine):** open `https://localhost:8443`
- **Android (LAN / Tailscale):** open `https://<your-lan-or-tailscale-ip>:8443` in Chrome, tap **Advanced → Proceed** (once for the self-signed cert), then tap **Start Camera** (and optionally **Add to Home screen** in Chrome's menu).

### Optional: Zero-Warning Trusted HTTPS via Tailscale

If both your server and Android phone are on Tailscale:

```bash
python3 server.py --http-only --host 127.0.0.1 --port 8088 --backend http://127.0.0.1:18096
tailscale serve 8088
```

Then open `https://<machine>.<tailnet>.ts.net` on Android with a trusted Let's Encrypt cert and zero browser warnings.
