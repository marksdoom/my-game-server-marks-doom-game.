const WebSocket = require('ws');
const wss = new WebSocket.Server({ port: 2567 });
const rooms = new Map();

function makeCode() {
  return Math.random().toString(36).substring(2, 6).toUpperCase();
}

function broadcastRoom(room) {
  const players = Array.from(room.clients).map(c => ({ name: c.playerName || 'Player' }));
  for (const client of room.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({ type: 'room', code: room.code, mode: room.mode }));
      client.send(JSON.stringify({ type: 'players', players }));
    }
  }
}

function leaveCurrentRoom(ws) {
  if (!ws.room) return;
  const room = ws.room;
  room.clients.delete(ws);
  ws.room = null;
  if (room.clients.size === 0) {
    rooms.delete(room.code);
  } else {
    broadcastRoom(room);
  }
}

wss.on('connection', (ws) => {
  ws.playerName = 'Player';

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }

    if (m.type === 'hello') {
      ws.playerName = (m.name || 'Player').slice(0, 18);
      ws.send(JSON.stringify({ type: 'welcome' }));
    }

    if (m.type === 'createRoom' || m.type === 'quickMatch') {
      leaveCurrentRoom(ws);
      let room = null;
      if (m.type === 'quickMatch') {
        for (const r of rooms.values()) {
          if (r.mode === 'public' && r.clients.size < 8) { room = r; break; }
        }
      }
      if (!room) {
        const code = makeCode();
        room = { code, mode: m.mode || 'public', clients: new Set() };
        rooms.set(code, room);
      }
      room.clients.add(ws);
      ws.room = room;
      broadcastRoom(room);
    }

    if (m.type === 'joinRoom') {
      const code = (m.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        ws.send(JSON.stringify({ type: 'error', message: 'ROOM NOT FOUND' }));
        return;
      }
      leaveCurrentRoom(ws);
      room.clients.add(ws);
      ws.room = room;
      broadcastRoom(room);
    }

    if (m.type === 'leaveRoom') {
      leaveCurrentRoom(ws);
    }
  });

  ws.on('close', () => leaveCurrentRoom(ws));
});

console.log('Marks Doom server running at ws://localhost:2567');