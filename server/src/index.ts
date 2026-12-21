import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import cors from 'cors';
import { Server, Socket } from 'socket.io';
import {
  AvatarConfig,
  DiegeticEvent,
  EmoteType,
  RoomSettings,
} from '../../shared/types.js';
import { BOT_PROFILES, DEFAULT_AVATAR } from '../../shared/avatars.js';
import { getRole, ROLES } from '../../shared/roles.js';
import { WerewolfEngine } from './engine.js';
import { BotDirector } from './bots.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  // Disable per-message deflate to prevent CPU spikes / GC pauses on 1-vCPU Cloud Run
  perMessageDeflate: false,
  pingInterval: 10000,
  pingTimeout: 20000,
});

interface RoomRecord {
  code: string;
  engine: WerewolfEngine;
  bots: BotDirector;
  botCounter: number;
  broadcastTimer: ReturnType<typeof setTimeout> | null;
}

interface PlayerSession {
  roomCode: string;
  playerId: string;
}

const rooms = new Map<string, RoomRecord>();
const socketToSession = new Map<string, PlayerSession>();
const playerToSocket = new Map<string, string>(); // stable playerId -> active socket.id
const disconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();

const RECONNECT_GRACE_MS = 18000;

function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function flushBroadcastRoomState(room: RoomRecord) {
  if (room.broadcastTimer) {
    clearTimeout(room.broadcastTimer);
    room.broadcastTimer = null;
  }
  // Monotonic version guarantees every client converges to the exact same authoritative state
  room.engine.stateVersion += 1;

  for (const p of room.engine.players) {
    if (p.isBot) continue;
    const sockId = playerToSocket.get(p.id);
    if (!sockId) continue;
    const sock = io.sockets.sockets.get(sockId);
    if (sock) {
      sock.emit('game_state', room.engine.getSnapshotFor(p.id));
    }
  }
}

function scheduleBroadcastRoomState(room: RoomRecord) {
  if (room.broadcastTimer) return;
  room.broadcastTimer = setTimeout(() => {
    room.broadcastTimer = null;
    if (rooms.has(room.code)) {
      flushBroadcastRoomState(room);
    }
  }, 25);
}

function createRoomRecord(): RoomRecord {
  const code = generateRoomCode();
  const record: RoomRecord = {
    code,
    engine: null as unknown as WerewolfEngine,
    bots: null as unknown as BotDirector,
    botCounter: 0,
    broadcastTimer: null,
  };

  record.engine = new WerewolfEngine(code, {
    onStateChanged: () => scheduleBroadcastRoomState(record),
    onDiegeticEvent: (evt: DiegeticEvent) => {
      io.to(code).emit('diegetic_event', evt);
    },
    onPeerLook: (playerId, yaw, pitch) => {
      io.to(code).emit('peer_look', { playerId, yaw, pitch });
    },
    onPeerVoice: (playerId, speaking, level) => {
      io.to(code).emit('peer_voice', { playerId, speaking, level });
    },
  });
  record.bots = new BotDirector(record.engine);
  rooms.set(code, record);
  return record;
}

function addSingleBot(room: RoomRecord) {
  if (room.engine.players.length >= 12) return;
  const usedNames = new Set(room.engine.players.map((p) => p.name));
  const profile =
    BOT_PROFILES.find((b) => !usedNames.has(b.name)) ||
    BOT_PROFILES[room.botCounter % BOT_PROFILES.length];
  room.botCounter += 1;
  const botId = `bot_${room.code}_${room.botCounter}`;
  room.engine.addPlayer(botId, profile.name, { ...profile.avatar }, true, profile.personality);
}

function cancelDisconnectTimer(playerId: string) {
  const t = disconnectTimers.get(playerId);
  if (t) {
    clearTimeout(t);
    disconnectTimers.delete(playerId);
  }
}

function cleanupRoomIfEmpty(code: string) {
  const room = rooms.get(code);
  if (!room) return;
  const humans = room.engine.players.filter((p) => !p.isBot && (p.connected || disconnectTimers.has(p.id)));
  if (humans.length === 0) {
    if (room.broadcastTimer) clearTimeout(room.broadcastTimer);
    room.bots.dispose();
    room.engine.dispose();
    rooms.delete(code);
  }
}

function bindSocketToPlayer(socket: Socket, roomCode: string, playerId: string) {
  // Detach any stale previous socket bound to this playerId
  const prevSocketId = playerToSocket.get(playerId);
  if (prevSocketId && prevSocketId !== socket.id) {
    socketToSession.delete(prevSocketId);
  }
  cancelDisconnectTimer(playerId);
  socket.join(roomCode);
  socketToSession.set(socket.id, { roomCode, playerId });
  playerToSocket.set(playerId, socket.id);
}

function removePlayerImmediately(roomCode: string, playerId: string) {
  cancelDisconnectTimer(playerId);
  const sockId = playerToSocket.get(playerId);
  if (sockId) {
    const s = io.sockets.sockets.get(sockId);
    s?.leave(roomCode);
    socketToSession.delete(sockId);
    playerToSocket.delete(playerId);
  }
  const room = rooms.get(roomCode);
  if (!room) return;
  room.engine.removePlayer(playerId);
  flushBroadcastRoomState(room);
  cleanupRoomIfEmpty(roomCode);
}

function leaveCurrentRoom(socket: Socket, immediate: boolean) {
  const sess = socketToSession.get(socket.id);
  if (!sess) return;
  const { roomCode, playerId } = sess;
  socket.leave(roomCode);
  socketToSession.delete(socket.id);

  // Ignore disconnect from an old superseded socket after the player already reconnected on a new socket!
  if (playerToSocket.get(playerId) !== socket.id) {
    return;
  }

  const room = rooms.get(roomCode);
  if (!room) {
    playerToSocket.delete(playerId);
    return;
  }

  if (immediate) {
    removePlayerImmediately(roomCode, playerId);
    return;
  }

  // Graceful disconnect: allow 18s reconnect window (switching to Zalo/Messenger, mobile screen lock, etc.)
  room.engine.setPlayerConnected(playerId, false);
  cancelDisconnectTimer(playerId);
  const timer = setTimeout(() => {
    disconnectTimers.delete(playerId);
    // Only remove if they still haven't reconnected on a newer socket
    const stillRoom = rooms.get(roomCode);
    const pl = stillRoom?.engine.getPlayer(playerId);
    if (stillRoom && pl && !pl.connected) {
      removePlayerImmediately(roomCode, playerId);
    } else {
      cleanupRoomIfEmpty(roomCode);
    }
  }, RECONNECT_GRACE_MS);
  disconnectTimers.set(playerId, timer);
}

function getSession(socket: Socket): { room: RoomRecord; playerId: string } | null {
  const sess = socketToSession.get(socket.id);
  if (!sess) return null;
  const room = rooms.get(sess.roomCode);
  if (!room) return null;
  return { room, playerId: sess.playerId };
}

function sanitizeClientId(raw: unknown, fallback: string): string {
  if (typeof raw === 'string') {
    const clean = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
    if (clean.length >= 6) return `p_${clean}`;
  }
  return fallback;
}

// =========================================================================
// HTTP HEALTH & ROLE CATALOG API
// =========================================================================
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    rolesCount: ROLES.length,
    activeRooms: rooms.size,
  });
});

app.get('/api/roles', (_req, res) => {
  res.json(ROLES);
});

// Serve built production client when available
const clientDistCandidates = [
  path.resolve(__dirname, '../../../client/dist'),
  path.resolve(__dirname, '../../../../client/dist'),
  path.resolve(process.cwd(), 'client/dist'),
];
const clientDist = clientDistCandidates.find((p) => fs.existsSync(path.join(p, 'index.html')));

app.use((req, res, next) => {
  res.on('finish', () => {
    if (res.statusCode >= 400) {
      console.log(`[HTTP ${res.statusCode}] ${req.method} ${req.originalUrl}`);
    }
  });
  next();
});

app.get('/favicon.ico', (_req, res) => {
  res.status(204).end();
});

if (clientDist) {
  app.use(
    express.static(clientDist, {
      maxAge: '1h',
      setHeaders: (res, filePath) => {
        if (filePath.includes('/assets/')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    })
  );
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

// =========================================================================
// SOCKET.IO MULTIPLAYER & WEBRTC SIGNALING
// =========================================================================
io.on('connection', (socket: Socket) => {
  socket.on(
    'create_room',
    (
      payload: { clientId?: string; name?: string; avatar?: AvatarConfig; mapId?: RoomSettings['mapId']; quickPlay?: boolean },
      cb?: (res: { ok: boolean; roomCode?: string; error?: string }) => void
    ) => {
      leaveCurrentRoom(socket, true);
      const playerId = sanitizeClientId(payload?.clientId, socket.id);
      const room = createRoomRecord();
      if (payload?.mapId) {
        room.engine.updateSettings({ mapId: payload.mapId });
      }
      const cleanName = (payload?.name || 'Người Lạ').trim().slice(0, 18) || 'Người Lạ';
      const avatar = payload?.avatar || DEFAULT_AVATAR;

      bindSocketToPlayer(socket, room.code, playerId);
      room.engine.addPlayer(playerId, cleanName, avatar, false);

      if (payload?.quickPlay) {
        for (let i = 0; i < 7; i++) addSingleBot(room);
        room.engine.startGame();
      } else {
        for (let i = 0; i < 3; i++) addSingleBot(room);
      }

      flushBroadcastRoomState(room);
      cb?.({ ok: true, roomCode: room.code });
    }
  );

  socket.on(
    'join_room',
    (
      payload: { clientId?: string; roomCode: string; name?: string; avatar?: AvatarConfig },
      cb?: (res: { ok: boolean; roomCode?: string; error?: string }) => void
    ) => {
      const code = (payload?.roomCode || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        cb?.({ ok: false, error: `Không tìm thấy phòng "${code}".` });
        return;
      }

      const playerId = sanitizeClientId(payload?.clientId, socket.id);
      const existing = room.engine.getPlayer(playerId);

      // Seamless rejoin if this clientId is already seated in the room!
      if (existing) {
        bindSocketToPlayer(socket, code, playerId);
        room.engine.setPlayerConnected(playerId, true);
        if (payload?.avatar) {
          room.engine.updateAvatar(playerId, payload.avatar, payload.name);
        }
        flushBroadcastRoomState(room);
        cb?.({ ok: true, roomCode: code });
        return;
      }

      if (room.engine.phase !== 'lobby') {
        cb?.({ ok: false, error: 'Phòng này đang trong ván đấu rồi!' });
        return;
      }
      if (room.engine.players.length >= 12) {
        const botIdx = room.engine.players.findIndex((p) => p.isBot);
        if (botIdx !== -1) {
          room.engine.removePlayer(room.engine.players[botIdx].id);
        } else {
          cb?.({ ok: false, error: 'Phòng đã đủ 12 người chơi.' });
          return;
        }
      }

      leaveCurrentRoom(socket, true);
      const cleanName = (payload?.name || 'Du Khách').trim().slice(0, 18) || 'Du Khách';
      const avatar = payload?.avatar || DEFAULT_AVATAR;
      bindSocketToPlayer(socket, code, playerId);
      room.engine.addPlayer(playerId, cleanName, avatar, false);
      flushBroadcastRoomState(room);
      cb?.({ ok: true, roomCode: code });
    }
  );

  socket.on(
    'rejoin_room',
    (
      payload: { clientId?: string; roomCode: string; name?: string; avatar?: AvatarConfig },
      cb?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const code = (payload?.roomCode || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        cb?.({ ok: false, error: 'Phòng đã đóng.' });
        return;
      }
      const playerId = sanitizeClientId(payload?.clientId, socket.id);
      const existing = room.engine.getPlayer(playerId);
      if (existing) {
        bindSocketToPlayer(socket, code, playerId);
        room.engine.setPlayerConnected(playerId, true);
        flushBroadcastRoomState(room);
        cb?.({ ok: true });
        return;
      }
      // If lobby still open and has space, seamlessly put them back in!
      if (room.engine.phase === 'lobby' && room.engine.players.length < 12) {
        bindSocketToPlayer(socket, code, playerId);
        const cleanName = (payload?.name || 'Du Khách').trim().slice(0, 18) || 'Du Khách';
        room.engine.addPlayer(playerId, cleanName, payload?.avatar || DEFAULT_AVATAR, false);
        flushBroadcastRoomState(room);
        cb?.({ ok: true });
        return;
      }
      cb?.({ ok: false, error: 'Không thể kết nối lại vào phòng.' });
    }
  );

  socket.on('request_sync', () => {
    const ctx = getSession(socket);
    if (!ctx) return;
    socket.emit('game_state', ctx.room.engine.getSnapshotFor(ctx.playerId));
  });

  socket.on('leave_room', () => {
    leaveCurrentRoom(socket, true);
  });

  socket.on('add_bot', () => {
    const ctx = getSession(socket);
    if (!ctx) return;
    const host = ctx.room.engine.getPlayer(ctx.playerId);
    if (!host?.isHost || ctx.room.engine.phase !== 'lobby') return;
    addSingleBot(ctx.room);
    flushBroadcastRoomState(ctx.room);
  });

  socket.on('remove_bot', () => {
    const ctx = getSession(socket);
    if (!ctx) return;
    const host = ctx.room.engine.getPlayer(ctx.playerId);
    if (!host?.isHost || ctx.room.engine.phase !== 'lobby') return;
    const bots = ctx.room.engine.players.filter((p) => p.isBot);
    if (bots.length > 0) {
      ctx.room.engine.removePlayer(bots[bots.length - 1].id);
      flushBroadcastRoomState(ctx.room);
    }
  });

  socket.on('update_settings', (partial: Partial<RoomSettings>) => {
    const ctx = getSession(socket);
    if (!ctx) return;
    const host = ctx.room.engine.getPlayer(ctx.playerId);
    if (!host?.isHost) return;
    ctx.room.engine.updateSettings(partial);
  });

  socket.on('update_avatar', (payload: { avatar: AvatarConfig; name?: string }) => {
    const ctx = getSession(socket);
    if (!ctx) return;
    ctx.room.engine.updateAvatar(ctx.playerId, payload.avatar, payload.name);
  });

  socket.on('start_game', (cb?: (res: { ok: boolean; error?: string }) => void) => {
    const ctx = getSession(socket);
    if (!ctx) {
      cb?.({ ok: false, error: 'Chưa vào phòng.' });
      return;
    }
    const host = ctx.room.engine.getPlayer(ctx.playerId);
    if (!host?.isHost) {
      cb?.({ ok: false, error: 'Chỉ chủ phòng mới có thể bắt đầu.' });
      return;
    }
    const res = ctx.room.engine.startGame();
    if (res.ok) flushBroadcastRoomState(ctx.room);
    cb?.(res);
  });

  socket.on('return_lobby', () => {
    const ctx = getSession(socket);
    if (!ctx) return;
    const host = ctx.room.engine.getPlayer(ctx.playerId);
    if (host?.isHost) {
      ctx.room.engine.returnToLobby();
      flushBroadcastRoomState(ctx.room);
    }
  });

  socket.on('skip_phase', () => {
    const ctx = getSession(socket);
    if (!ctx) return;
    ctx.room.engine.forceSkipPhase(ctx.playerId);
  });

  // High-frequency 3D head look sync (lightweight, never triggers full state, masked during Night!)
  socket.on('look_update', (payload: { yaw: number; pitch: number }) => {
    const ctx = getSession(socket);
    if (!ctx) return;
    const p = ctx.room.engine.getPlayer(ctx.playerId);
    if (!p) return;
    const perms = ctx.room.engine.getPlayerPermissions(p);
    if (!perms.canRotateCamera) return;
    p.lookYaw = Number(payload.yaw) || 0;
    p.lookPitch = Number(payload.pitch) || 0;
    // CRITICAL ANTI-CHEAT: Never broadcast head-turn telemetry publicly during Night!
    if (ctx.room.engine.phase === 'night') return;
    socket.to(ctx.room.code).emit('peer_look', { playerId: ctx.playerId, yaw: p.lookYaw, pitch: p.lookPitch });
  });

  socket.on('point_player', (payload: { targetId: string | null }) => {
    const ctx = getSession(socket);
    if (!ctx) return;
    const p = ctx.room.engine.getPlayer(ctx.playerId);
    if (!p || !ctx.room.engine.getPlayerPermissions(p).canPoint) return;
    ctx.room.engine.pointOrVote(ctx.playerId, payload.targetId);
  });

  socket.on('verdict_vote', (payload: { choice: 'guilty' | 'innocent' }) => {
    const ctx = getSession(socket);
    if (!ctx) return;
    if (payload?.choice !== 'guilty' && payload?.choice !== 'innocent') return;
    ctx.room.engine.submitVerdictVote(ctx.playerId, payload.choice);
  });

  socket.on('finish_defense', () => {
    const ctx = getSession(socket);
    if (!ctx) return;
    ctx.room.engine.finishDefenseEarly(ctx.playerId);
  });

  socket.on('mayor_heir', (payload: { targetId: string }) => {
    const ctx = getSession(socket);
    if (!ctx) return;
    if (!payload?.targetId) return;
    ctx.room.engine.submitMayorHeir(ctx.playerId, payload.targetId);
  });

  socket.on('send_emote', (payload: { emote: EmoteType }) => {
    const ctx = getSession(socket);
    if (!ctx) return;
    const p = ctx.room.engine.getPlayer(ctx.playerId);
    if (!p) return;
    // Strict Dead Poker Face, Night Silence, and Frozen lock enforcement!
    if (!ctx.room.engine.getPlayerPermissions(p).canEmote) return;
    p.emote = payload.emote;
    scheduleBroadcastRoomState(ctx.room);
    setTimeout(() => {
      if (p.emote === payload.emote) {
        p.emote = 'none';
        scheduleBroadcastRoomState(ctx.room);
      }
    }, 2600);
  });

  socket.on('night_action', (payload: { subMode?: string; targets: string[]; message?: string }, cb?: (res: { ok: boolean; error?: string }) => void) => {
    const ctx = getSession(socket);
    if (!ctx) return;
    const res = ctx.room.engine.submitNightAction(ctx.playerId, payload);
    cb?.(res);
  });

  socket.on('day_ability', (payload: { targetId?: string; text?: string }, cb?: (res: { ok: boolean; error?: string }) => void) => {
    const ctx = getSession(socket);
    if (!ctx) return;
    const res = ctx.room.engine.triggerDayAbility(ctx.playerId, payload.targetId, payload.text);
    cb?.(res);
  });

  socket.on('hunter_shot', (payload: { targetId: string }) => {
    const ctx = getSession(socket);
    if (!ctx) return;
    ctx.room.engine.submitHunterShot(ctx.playerId, payload.targetId);
  });

  socket.on(
    'send_chat',
    (
      payload: { text: string; channel?: 'public' | 'wolf' | 'dead' },
      cb?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const ctx = getSession(socket);
      if (!ctx) return;
      const p = ctx.room.engine.getPlayer(ctx.playerId);
      if (!p) return;

      const requested: 'public' | 'wolf' | 'dead' = payload.channel || 'public';
      const check = ctx.room.engine.canSendChatOnChannel(ctx.playerId, requested);
      if (!check.ok) {
        cb?.({ ok: false, error: check.error });
        return;
      }

      const ch = check.channel;
      if (ch === 'public') {
        p.speaking = true;
        p.speechLevel = 0.8;
        setTimeout(() => {
          p.speaking = false;
          p.speechLevel = 0;
          ctx.room.engine.emitPeerVoice(p.id, false, 0);
        }, 2400);
      }
      ctx.room.engine.pushChat(p.id, p.name, payload.text, ch);
      cb?.({ ok: true });
    }
  );

  // WebRTC Voice Chat signaling & speaking level (strictly gated by Ghost/Night/Frozen mute!)
  socket.on('voice_level', (payload: { speaking: boolean; level: number }) => {
    const ctx = getSession(socket);
    if (!ctx) return;
    const p = ctx.room.engine.getPlayer(ctx.playerId);
    if (!p) return;
    const perms = ctx.room.engine.getPlayerPermissions(p);
    if (!perms.canPublicSpeak) {
      if (p.speaking) {
        p.speaking = false;
        p.speechLevel = 0;
        socket.to(ctx.room.code).emit('peer_voice', { playerId: ctx.playerId, speaking: false, level: 0 });
      }
      return;
    }
    p.speaking = Boolean(payload.speaking);
    p.speechLevel = Math.max(0, Math.min(1, Number(payload.level) || 0));
    socket.to(ctx.room.code).emit('peer_voice', { playerId: ctx.playerId, speaking: p.speaking, level: p.speechLevel });
  });

  socket.on('voice_signal', (payload: { toId: string; signal: unknown }) => {
    const ctx = getSession(socket);
    if (!ctx) return;
    const targetSocketId = playerToSocket.get(payload.toId);
    const target = targetSocketId ? io.sockets.sockets.get(targetSocketId) : undefined;
    if (target) {
      target.emit('voice_signal', { fromId: ctx.playerId, signal: payload.signal });
    }
  });

  socket.on('disconnect', () => {
    leaveCurrentRoom(socket, false);
  });
});

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
server.listen(PORT, HOST, () => {
  console.log(`🔥 Lone Wolf 3D Server listening on http://localhost:${PORT} (${ROLES.length} role cards loaded)`);
});
