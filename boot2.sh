#!/bin/sh
set -e
echo "[BOOT] instalando xvfb, x11vnc, novnc, websockify..."
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq xvfb x11vnc novnc websockify curl >/tmp/apt.log 2>&1 || (tail -40 /tmp/apt.log; exit 1)

CHROME=$(find / -maxdepth 6 -type f -iname "chrome" -path "*chrome-linux*" 2>/dev/null | head -n1)
if [ -z "$CHROME" ]; then
  CHROME=$(find / -maxdepth 8 -type f -iname "chrome" 2>/dev/null | head -n1)
fi
echo "[BOOT] chrome encontrado em: $CHROME"

mkdir -p /data/profile

echo "[BOOT] iniciando Xvfb"
Xvfb :99 -screen 0 1366x800x24 >/tmp/xvfb.log 2>&1 &
sleep 2

START_URL="https://labs.google/fx/tools/flow"
if [ -f /data/state.json ]; then
  echo "[BOOT] sessao ja salva encontrada; nao abro tela de login de novo"
fi

echo "[BOOT] iniciando Chrome em :99 com CDP em 127.0.0.1:9222 (perfil persistente em /data/profile)"
DISPLAY=:99 "$CHROME" \
  --no-sandbox --disable-gpu --disable-dev-shm-usage \
  --user-data-dir=/data/profile --no-first-run --no-default-browser-check \
  --window-size=1366,800 --window-position=0,0 \
  --remote-debugging-port=9222 --remote-debugging-address=127.0.0.1 \
  "$START_URL" >/tmp/chrome.log 2>&1 &
sleep 3

echo "[BOOT] iniciando x11vnc"
x11vnc -display :99 -forever -shared -rfbport 5900 -passwd "$VNC_PASS" -bg -o /tmp/x11vnc.log
sleep 1

echo "[BOOT] iniciando websockify/noVNC na porta $PORT"
websockify --web=/usr/share/novnc "0.0.0.0:${PORT:-6080}" localhost:5900 >/tmp/websockify.log 2>&1 &

echo "[BOOT] preparando o script (playwright + script alvo)"
mkdir -p /app && cd /app
echo '{"name":"w","type":"module","dependencies":{"playwright":"1.49.1"}}' > package.json
npm install --omit=dev --silent >/tmp/npm.log 2>&1 || tail -40 /tmp/npm.log
curl -fsSL "$WATCH_URL" -o script.js
echo "[BOOT] rodando script.js"
node script.js

echo "[BOOT] script.js terminou; mantendo container vivo"
tail -f /dev/null
