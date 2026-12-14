#!/bin/sh
# Run by MediaMTX for live/<key> paths with MTX_PATH set; MEDIAMTX_WEBHOOK_SECRET comes from /opt/tsmooth/.env.
set -u
KEY="${MTX_PATH#live/}"
API="${TSMOOTH_API_URL:-http://127.0.0.1:3001}"

notify() {
  curl -sf -X POST "$API/api/ingest/hook" \
    -H "Content-Type: application/json" \
    -H "x-mediamtx-secret: ${MEDIAMTX_WEBHOOK_SECRET:-}" \
    -d "{\"key\":\"$MTX_PATH\",\"live\":$1}" >/dev/null || true
}

case "${1:-}" in
  ready)
    notify true
    # WebRTC cannot carry AAC (what OBS sends over RTMP), so viewers read watch/<key>: same video, Opus audio.
    exec ffmpeg -hide_banner -loglevel error \
      -rtsp_transport tcp -i "rtsp://127.0.0.1:8554/$MTX_PATH" \
      -map 0:v? -map 0:a? -c:v copy -c:a libopus -b:a 128k -ar 48000 \
      -f rtsp -rtsp_transport tcp "rtsp://127.0.0.1:8554/watch/$KEY"
    ;;
  notready)
    notify false
    ;;
esac
