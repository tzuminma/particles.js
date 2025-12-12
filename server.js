const path = require('path');
const express = require('express');
const { WebSocketServer } = require('ws');

const app = express();
const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'telestration', 'public');

app.use(express.static(PUBLIC_DIR));
app.get('*', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

const server = app.listen(PORT, () => {
  console.log(`Telestration server running on http://localhost:${PORT}`);
});

const wss = new WebSocketServer({ server });
const rooms = new Map();

const MAX_PLAYERS = 8;
const MIN_PLAYERS = 3;

function broadcast(roomId, payload) {
  const room = rooms.get(roomId);
  if (!room) return;
  const message = JSON.stringify(payload);
  room.players.forEach((player) => {
    if (player.ws.readyState === player.ws.OPEN) {
      player.ws.send(message);
    }
  });
}

function getPlayerIndex(room, playerId) {
  return room.players.findIndex((p) => p.id === playerId);
}

function chainOwnerId(room, playerId) {
  const playerIndex = getPlayerIndex(room, playerId);
  const ownerIndex = (playerIndex - room.step + room.players.length * 2) % room.players.length;
  return room.players[ownerIndex].id;
}

function expectedType(previousType) {
  return previousType === 'text' ? 'drawing' : 'text';
}

function makeAssignment(room, player) {
  const ownerId = chainOwnerId(room, player.id);
  const chain = room.chains.get(ownerId) || [];
  const previousEntry = chain.length ? chain[chain.length - 1] : null;
  const nextType = room.step === 0 ? 'text' : expectedType(previousEntry.type);
  return {
    type: 'assignment',
    step: room.step,
    ownerId,
    ownerName: room.players.find((p) => p.id === ownerId)?.name,
    expected: nextType,
    previous: previousEntry
      ? {
          type: previousEntry.type,
          content: previousEntry.content,
          authorName: room.players.find((p) => p.id === previousEntry.authorId)?.name || 'Player'
        }
      : null
  };
}

function sendAssignments(roomId) {
  const room = rooms.get(roomId);
  if (!room) return;
  room.players.forEach((player) => {
    player.ws.send(JSON.stringify(makeAssignment(room, player)));
  });
}

function checkAndProgress(roomId) {
  const room = rooms.get(roomId);
  if (!room || room.submissions.size < room.players.length) return;

  room.submissions.clear();
  room.step += 1;

  if (room.step > room.maxSteps) {
    room.state = 'reveal';
    const chains = Array.from(room.chains.entries()).map(([ownerId, entries]) => ({
      ownerId,
      ownerName: room.players.find((p) => p.id === ownerId)?.name || 'Player',
      entries
    }));
    broadcast(roomId, { type: 'reveal', chains });
    return;
  }

  sendAssignments(roomId);
}

function normalizeRoomId(raw) {
  return String(raw || '')
    .trim()
    .slice(0, 12)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function createRoom(roomId) {
  const normalized = normalizeRoomId(roomId) || Math.random().toString(36).slice(2, 8).toUpperCase();
  if (!rooms.has(normalized)) {
    rooms.set(normalized, {
      players: [],
      hostId: null,
      state: 'lobby',
      step: 0,
      maxSteps: 0,
      chains: new Map(),
      submissions: new Set()
    });
  }
  return normalized;
}

function removePlayer(ws) {
  for (const [roomId, room] of rooms.entries()) {
    const index = room.players.findIndex((p) => p.ws === ws);
    if (index !== -1) {
      const [removed] = room.players.splice(index, 1);
      room.chains.delete(removed.id);
      room.submissions.delete(removed.id);
      if (room.hostId === removed.id) {
        room.hostId = room.players[0]?.id || null;
      }
      if (room.players.length === 0) {
        rooms.delete(roomId);
      } else {
        broadcast(roomId, {
          type: 'player_update',
          players: room.players.map((p) => ({ id: p.id, name: p.name })),
          hostId: room.hostId,
          roomId
        });
      }
      break;
    }
  }
}

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch (error) {
      ws.send(JSON.stringify({ type: 'error', message: 'Invalid message format.' }));
      return;
    }

    if (data.type === 'join') {
      const roomId = createRoom(data.roomId);
      const room = rooms.get(roomId);
      if (room.state !== 'lobby') {
        ws.send(JSON.stringify({ type: 'error', message: 'Game already in progress.' }));
        return;
      }
      if (room.players.length >= MAX_PLAYERS) {
        ws.send(JSON.stringify({ type: 'error', message: 'Room is full.' }));
        return;
      }

      const playerId = Math.random().toString(36).slice(2, 10);
      const player = { id: playerId, name: data.name?.trim() || 'Player', ws };
      room.players.push(player);
      room.hostId = room.hostId || playerId;

      ws.send(
        JSON.stringify({
          type: 'joined',
          playerId,
          roomId,
          hostId: room.hostId,
          players: room.players.map((p) => ({ id: p.id, name: p.name }))
        })
      );

      broadcast(roomId, {
        type: 'player_update',
        players: room.players.map((p) => ({ id: p.id, name: p.name })),
        hostId: room.hostId,
        roomId
      });
    }

    if (data.type === 'start') {
      const { roomId, playerId } = data;
      const room = rooms.get(roomId);
      if (!room || room.state !== 'lobby') return;
      if (room.hostId !== playerId) {
        ws.send(JSON.stringify({ type: 'error', message: 'Only the host can start the game.' }));
        return;
      }
      if (room.players.length < MIN_PLAYERS) {
        ws.send(JSON.stringify({ type: 'error', message: '需要至少三位玩家才能開始遊戲。' }));
        return;
      }

      room.state = 'collecting';
      room.step = 0;
      room.maxSteps = room.players.length - 1;
      room.chains = new Map();
      room.submissions = new Set();
      room.players.forEach((p) => room.chains.set(p.id, []));

      broadcast(roomId, { type: 'state', state: 'collecting', step: room.step });
      sendAssignments(roomId);
    }

    if (data.type === 'submit') {
      const { roomId, playerId, content, entryType } = data;
      const room = rooms.get(roomId);
      if (!room || room.state !== 'collecting') return;
      if (room.submissions.has(playerId)) return;

      const ownerId = chainOwnerId(room, playerId);
      const chain = room.chains.get(ownerId);
      if (!chain) return;

      const prev = chain[chain.length - 1];
      const expected = room.step === 0 ? 'text' : expectedType(prev.type);
      if (entryType !== expected) {
        ws.send(JSON.stringify({ type: 'error', message: '送出的內容類型與當前階段不符。' }));
        return;
      }

      chain.push({ type: entryType, content, authorId: playerId });
      room.submissions.add(playerId);
      checkAndProgress(roomId);
    }
  });

  ws.on('close', () => removePlayer(ws));
});
