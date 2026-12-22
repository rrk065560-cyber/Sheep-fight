const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const page = path.join(__dirname, 'index.html');
const server = http.createServer((q, r) => {
  r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(page).pipe(r);
});
const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });
const rooms = new Map();
const send = (ws, m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
const sheep = i => ({ x: i ? 620 : 180, face: i ? -1 : 1, hp: 100, dash: 0, cool: 0, stun: 0, y: 0, vy: 0, guard: 90, block: false, vx: 0, hit: false });
const round = room => { room.s = [sheep(0), sheep(1)]; room.pause = 0; };
const reset = room => { round(room); room.wins = [0, 0]; room.winner = null; };
const bot = { readyState: 0 };

wss.on('connection', ws => {
  let room, id;
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m) return;
    if (m.t === 'join' && !room) {
      let code = String(m.room || '').replace(/#/g, '').trim().toUpperCase().slice(0, 12);
      const solo = m.mode === 'bot';
      if (solo) code = '#B' + Math.random();
      if (m.mode === 'random') code = [...rooms.values()].find(x => x.code.startsWith('#R') && x.p.filter(Boolean).length === 1)?.code || '#R' + Math.random();
      if (!code) return;
      const r = rooms.get(code) || { code, p: [null, null], in: [{}, {}] };
      id = r.p.indexOf(null);
      if (id < 0) return send(ws, { t: 'full' });
      rooms.set(code, r); room = r; r.p[id] = ws; if (solo) r.p[1] = bot; reset(r);
      send(ws, { t: 'joined', id });
      if (r.p[0] && r.p[1]) r.p.forEach(p => send(p, { t: 'ready', solo }));
    } else if (!room) return;
    else if (m.t === 'input') room.in[id] = { l: !!m.l, r: !!m.r, a: !!m.a, j: !!m.j, b: !!m.b };
    else if (m.t === 'rtc') send(room.p[1 - id], { t: 'rtc', d: m.d });
    else if (m.t === 'again' && room.winner !== null) reset(room);
  });
  ws.on('close', () => {
    if (!room) return;
    room.p[id] = null; room.in[id] = {}; reset(room);
    send(room.p[1 - id], { t: 'left' });
    if (room.p.every(p => !p || p === bot)) rooms.delete(room.code);
  });
});

setInterval(() => {
  for (const room of rooms.values()) {
    if (!room.p[0] || !room.p[1]) continue;
    const s = room.s;
    let fx = null;
    if (room.pause) { if (!--room.pause) round(room); }
    else if (room.winner === null) {
      if (room.p[1] === bot) {
        const me = room.s[1], foe = room.s[0], gap = foe.x - me.x, far = Math.abs(gap) > 190, dice = Math.random();
        room.in[1] = { l: far && gap < 0, r: far && gap > 0, a: !far && dice < 0.07, j: foe.dash > 0 && dice < 0.06, b: foe.dash > 0 && dice > 0.75 };
      }
      s.forEach((a, i) => {
        const k = room.in[i];
        if (a.cool) a.cool--;
        a.y = Math.max(0, a.y + a.vy); a.vy = a.y ? a.vy - 1.3 : 0;
        a.block = !!k.b && !a.y && !a.dash && !a.stun && a.guard > 0;
        a.guard = Math.max(0, Math.min(90, a.guard + (a.block ? -2 : 0.5)));
        if (a.stun) { a.stun--; a.x += a.vx; a.vx *= 0.85; }
        else if (a.dash) { a.dash--; a.x += a.face * 17; }
        else if (!a.block) {
          if (k.j && !a.y) { a.vy = 18; a.y = 1; }
          const d = (k.r ? 1 : 0) - (k.l ? 1 : 0);
          a.x += d * 6;
          a.face = s[1 - i].x > a.x ? 1 : -1;
          if (k.a && !a.cool) { a.dash = 11; a.cool = 30; a.hit = false; }
        }
        a.x = Math.max(60, Math.min(740, a.x));
      });
      if (Math.abs(s[0].x - s[1].x) < 100 && Math.abs(s[0].y - s[1].y) < 60) {
        const attack = s.map(a => a.dash > 0 && !a.hit);
        const bounce = (a, b, power) => { a.dash = 0; a.stun = 10; a.vx = (a.x < b.x ? -1 : 1) * power; };
        if (attack[0] && attack[1]) { fx = 'block'; bounce(s[0], s[1], 14); bounce(s[1], s[0], 14); }
        else [0, 1].forEach(i => {
          if (!attack[i]) return;
          const a = s[i], b = s[1 - i];
          a.hit = true; a.dash = 0;
          if (b.block) { fx = 'block'; bounce(a, b, 16); a.stun = 22; return; }
          fx = 'hit'; b.hp = Math.max(0, b.hp - (a.y ? 20 : 12)); bounce(b, a, 18);
          if (!b.hp && !room.pause) { if (++room.wins[i] === 2) room.winner = i; else room.pause = 60; }
        });
      }
    }
    room.p.forEach(p => send(p, { t: 'state', s, w: room.winner, wins: room.wins, fx }));
  }
}, 33);

const port = process.env.PORT || 3000;
server.listen(port, () => console.log('http://localhost:' + port));
