// PIXEL CLASH – server online (Node.js + ws). Chạy được trên Render (Web Service).
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const INDEX = path.join(__dirname, 'public', 'index.html');
let html = fs.readFileSync(INDEX);

const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (url === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
  if (url === '/' || url === '/index.html') {
    if (process.env.NODE_ENV !== 'production') html = fs.readFileSync(INDEX);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(html);
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found');
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
const rooms = new Map(); // code -> { host, guest }
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

function newCode() {
  for (let n = 0; n < 200; n++) {
    let c = '';
    for (let i = 0; i < 4; i++) c += LETTERS[Math.floor(Math.random() * LETTERS.length)];
    if (!rooms.has(c)) return c;
  }
  return null;
}
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

wss.on('connection', (ws) => {
  ws.alive = true;
  ws.room = null;
  ws.role = null;
  ws.on('pong', () => { ws.alive = true; });

  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    const txt = data.toString();
    let m;
    try { m = JSON.parse(txt); } catch (e) { return; }
    if (!m || typeof m.t !== 'string') return;

    if (m.t === 'create' && !ws.room) {
      const code = newCode();
      if (!code) return send(ws, { t: 'err', msg: 'Server đầy, thử lại sau.' });
      rooms.set(code, { host: ws, guest: null });
      ws.room = code; ws.role = 'host';
      return send(ws, { t: 'created', code });
    }
    if (m.t === 'join' && !ws.room) {
      const code = String(m.code || '').toUpperCase();
      const r = rooms.get(code);
      if (!r) return send(ws, { t: 'err', msg: 'Không tìm thấy phòng ' + code + '.' });
      if (r.guest) return send(ws, { t: 'err', msg: 'Phòng đã đủ 2 người.' });
      r.guest = ws; ws.room = code; ws.role = 'guest';
      send(ws, { t: 'joined', code });
      return send(r.host, { t: 'peer' });
    }
    // các tin còn lại: chuyển nguyên văn cho người kia trong phòng
    const r = ws.room && rooms.get(ws.room);
    if (!r) return;
    const other = ws.role === 'host' ? r.guest : r.host;
    if (other && other.readyState === 1) other.send(txt);
  });

  ws.on('close', () => {
    const r = ws.room && rooms.get(ws.room);
    if (!r) return;
    if (ws.role === 'host') {
      send(r.guest, { t: 'peerleft' });
      if (r.guest) { r.guest.room = null; r.guest.role = null; try { r.guest.close(); } catch (e) {} }
      rooms.delete(ws.room);
    } else {
      r.guest = null;
      send(r.host, { t: 'peerleft' });
    }
  });
  ws.on('error', () => {});
});

// giữ kết nối sống & dọn kết nối chết
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.alive) return ws.terminate();
    ws.alive = false;
    try { ws.ping(); } catch (e) {}
  });
}, 25000);

server.listen(PORT, () => console.log('Pixel Clash server on :' + PORT));
