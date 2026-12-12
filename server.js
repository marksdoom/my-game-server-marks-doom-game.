const WebSocket = require('ws');
const http = require('http');
const crypto = require('crypto');

const PORT = process.env.PORT || 2567;
const rooms = new Map();

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200);
    return res.end('Marks Doom server online');
  }

  res.writeHead(200);
  res.end('Marks Doom multiplayer server');
});

const wss = new WebSocket.Server({ server });

function makeCode() {
  return Math.random().toString(36).substring(2, 6).toUpperCase();
}

function makeUniqueCode() {
  let code;
  do {
    code = makeCode();
  } while (rooms.has(code));
  return code;
}

function send(ws, data) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

function broadcastRoom(room) {
  const players = Array.from(room.clients).map(c => ({
    id: c.playerId,
    name: c.playerName || 'Player'
  }));

  for (const client of room.clients) {
    send(client, {
      type: 'room',
      code: room.code,
      mode: room.mode,
      gameMode: room.gameMode
    });

    send(client, {
      type: 'players',
      players
    });
  }
}

function leaveCurrentRoom(ws) {
  if (!ws.room) return;

  const room = ws.room;
  room.clients.delete(ws);
  ws.room = null;

  for (const client of room.clients) {
    send(client, {
      type: 'playerLeft',
      id: ws.playerId
    });
  }

  if (room.clients.size === 0) {
    rooms.delete(room.code);
  } else {
    broadcastRoom(room);
  }
}

function createRoom(mode, gameMode) {
  const room = {
    code: makeUniqueCode(),
    mode: mode === 'private' ? 'private' : 'public',
    gameMode: gameMode === 'vs' ? 'vs' : 'regular',
    clients: new Set()
  };

  rooms.set(room.code, room);
  return room;
}

function joinRoom(ws, room) {
  if (!room || room.clients.size >= 8) {
    send(ws, {
      type: 'error',
      message: 'ROOM NOT FOUND OR FULL'
    });
    return;
  }

  leaveCurrentRoom(ws);

  room.clients.add(ws);
  ws.room = room;

  broadcastRoom(room);
}

wss.on('connection', ws => {
  ws.playerId = crypto.randomUUID();
  ws.playerName = 'Player';
  ws.room = null;

  ws.on('message', raw => {
    let m;

    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }

    if (m.type === 'hello') {
      ws.playerName = String(m.name || 'Player').slice(0, 18);

      send(ws, {
        type: 'welcome',
        id: ws.playerId
      });

      return;
    }

    if (m.type === 'createRoom') {
      leaveCurrentRoom(ws);

      const room = createRoom(m.mode, m.gameMode);
      joinRoom(ws, room);
      return;
    }

    if (
      m.type === 'quickMatchOrCreate' ||
      m.type === 'quickMatch'
    ) {
      leaveCurrentRoom(ws);

      const gameMode = m.gameMode === 'vs' ? 'vs' : 'regular';

      let room = Array.from(rooms.values()).find(r =>
        r.mode === 'public' &&
        r.gameMode === gameMode &&
        r.clients.size < 8
      );

      if (!room) {
        room = createRoom('public', gameMode);
      }

      joinRoom(ws, room);
      return;
    }

    if (m.type === 'joinPublicRoom') {
      const code = String(m.code || '').trim().toUpperCase();
      const room = rooms.get(code);

      if (!room || room.mode !== 'public') {
        send(ws, {
          type: 'error',
          message: 'PUBLIC ROOM NOT FOUND'
        });
        return;
      }

      if (room.gameMode !== (m.gameMode === 'vs' ? 'vs' : 'regular')) {
        send(ws, {
          type: 'error',
          message: 'GAME MODE DOES NOT MATCH'
        });
        return;
      }

      joinRoom(ws, room);
      return;
    }

    if (m.type === 'joinRoom') {
      const code = String(m.code || '').trim().toUpperCase();
      const room = rooms.get(code);

      if (!room || room.mode !== 'private') {
        send(ws, {
          type: 'error',
          message: 'PRIVATE ROOM NOT FOUND'
        });
        return;
      }

      joinRoom(ws, room);
      return;
    }

    if (m.type === 'state') {
      if (!ws.room) return;

      for (const client of ws.room.clients) {
        if (client !== ws) {
          send(client, {
            type: 'state',
            id: ws.playerId,
            state: m.state
          });
        }
      }

      return;
    }

    if (m.type === 'hit') {
      if (!ws.room) return;

      const target = Array.from(ws.room.clients).find(
        c => c.playerId === m.targetId
      );

      if (target && target !== ws) {
        const damage = Math.max(
          0,
          Math.min(20, Number(m.damage) || 0)
        );

        send(target, {
          type: 'hit',
          from: ws.playerId,
          damage
        });
      }

      return;
    }

    if (m.type === 'leaveRoom') {
      leaveCurrentRoom(ws);
    }
  });

  ws.on('close', () => {
    leaveCurrentRoom(ws);
  });
});

server.listen(PORT, () => {
  console.log(`Marks Doom server running on port ${PORT}`);
});
