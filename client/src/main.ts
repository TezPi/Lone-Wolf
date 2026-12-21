import './styles/main.css';
import { io, Socket } from 'socket.io-client';
import {
  AvatarConfig,
  ChatMessage,
  DiegeticEvent,
  EmoteType,
  GameStateSnapshot,
  MapId,
  PlayerPublicState,
} from '../../shared/types';
import { getRole, PRESET_DECKS } from '../../shared/roles';
import { DEFAULT_AVATAR } from '../../shared/avatars';
import { CampfireScene, ProjectedPlayerTag } from './scene/CampfireScene';
import { SoundEngine } from './audio/SoundEngine';
import { VoiceChatManager } from './audio/VoiceChat';
import { CodexModal } from './ui/CodexModal';
import { WardrobeModal } from './ui/WardrobeModal';
import {
  cardsAtlasUrl,
  escapeHtml,
  FACTION_META,
  getCardAtlasCoords,
  renderCardAtlasArt,
  renderComicRoleCard,
} from './ui/CardMarkup';

// =========================================================================
// APP STATE (Stable per-tab clientId prevents desync across reconnects!)
// =========================================================================
function getOrCreateClientId(): string {
  const existing = sessionStorage.getItem('lonewolf_client_id');
  if (existing) return existing;
  const generated =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  sessionStorage.setItem('lonewolf_client_id', generated);
  return generated;
}

const myClientId = getOrCreateClientId();

const savedAvatarRaw = localStorage.getItem('lonewolf_avatar');
let myAvatar: AvatarConfig = savedAvatarRaw
  ? { ...DEFAULT_AVATAR, ...JSON.parse(savedAvatarRaw) }
  : { ...DEFAULT_AVATAR };

let myName: string = localStorage.getItem('lonewolf_name') || 'Thợ Săn Lửa';
let titlePreviewMap: MapId = 'pine_forest';
let currentState: GameStateSnapshot | null = null;
let activeRoomCode: string | null = null;
let lastStateVersion = 0;
let isSocketConnected = false;
let selectedNightTargets: string[] = [];
let selectedSubModeId: string | undefined;
let dayAbilityPending = false;
let activeChatChannel: 'public' | 'wolf' | 'dead' = 'public';
let unreadChatCount = 0;
let lastSeenChatId = '';
let lastAnnouncementKey = '';
let peekingCard = false;

// DOM dirty-check keys to avoid thrashing DOM on every update
let lastLobbyRosterKey = '';
let lastLobbyPresetKey = '';
let lastLobbyDeckKey = '';
let lastSeatBarKey = '';
let lastPeekCardKey = '';
let lastChatRenderKey = '';

// Recent transient diegetic speech bubbles anchored over 3D heads
const playerSpeechBubbles = new Map<string, { text: string; expiresAt: number }>();

// =========================================================================
// DOM REFS
// =========================================================================
const elSceneHost = document.getElementById('scene-canvas-host')!;
const elWorldLayer = document.getElementById('diegetic-world-layer')!;
const elReticle = document.getElementById('fp-reticle')!;
const elReticleLabel = document.getElementById('reticle-label')!;
const elPhaseBanner = document.getElementById('phase-banner')!;
const elPhaseBannerTitle = document.getElementById('phase-banner-title')!;
const elPhaseBannerSub = document.getElementById('phase-banner-sub')!;

const elTitleScreen = document.getElementById('title-screen')!;
const elLobbyScreen = document.getElementById('lobby-screen')!;
const elGameHud = document.getElementById('game-hud')!;
const elGameoverModal = document.getElementById('gameover-modal')!;

const inputPlayerName = document.getElementById('player-name-input') as HTMLInputElement;
const inputJoinCode = document.getElementById('join-code-input') as HTMLInputElement;
inputPlayerName.value = myName;

// =========================================================================
// SUBSYSTEMS: SOUND, SOCKET, VOICE, MODALS, 3D CAMPFIRE SCENE
// =========================================================================
const sound = new SoundEngine();
window.addEventListener('pointerdown', () => sound.unlock(), { once: true });

const socket: Socket = io({
  transports: ['websocket', 'polling'],
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 600,
  reconnectionDelayMax: 3000,
});

const voice = new VoiceChatManager(socket, {
  onLocalLevel: () => {},
  onStatusChange: (st) => {
    const btn = document.getElementById('btn-mic-toggle')!;
    if (st === 'active') {
      btn.textContent = '🎙️ Đang Nói (Bật)';
      btn.className = 'comic-btn btn-sm btn-villager';
    } else if (st === 'denied') {
      btn.textContent = '🔇 Không Có Mic';
      btn.className = 'comic-btn btn-sm btn-paper';
    } else {
      btn.textContent = '🎙️ Mic Tắt';
      btn.className = 'comic-btn btn-sm btn-paper';
    }
  },
});

const codexModal = new CodexModal(document.getElementById('codex-modal')!);
const wardrobeModal = new WardrobeModal(
  document.getElementById('wardrobe-modal')!,
  myAvatar,
  (updated) => {
    myAvatar = updated;
    localStorage.setItem('lonewolf_avatar', JSON.stringify(myAvatar));
    if (currentState) {
      socket.emit('update_avatar', { avatar: myAvatar, name: myName });
    }
    sound.playClick();
  }
);

const scene = new CampfireScene(elSceneHost, {
  onHoverPlayer: (playerId) => {
    if (!playerId || !currentState) {
      elReticleLabel.classList.remove('visible');
      return;
    }
    const p = currentState.players.find((pl) => pl.id === playerId);
    if (!p) return;
    let actionHint = 'Chỉ tay';
    if (currentState.phase === 'day_vote') actionHint = 'Nhấp để CHỈ TAY bỏ phiếu';
    else if (currentState.phase === 'night' && currentState.me?.canActNow) actionHint = 'Nhấp để chọn mục tiêu kỹ năng';
    else if (currentState.phase === 'hunter_revenge' && currentState.revengeShooterId === currentState.myPlayerId) actionHint = 'Nhấp để NỔ SÚNG kéo theo!';
    else if (dayAbilityPending) actionHint = 'Nhấp để kích hoạt kỹ năng ban ngày';

    elReticleLabel.textContent = `${p.name} — ${actionHint}`;
    elReticleLabel.classList.add('visible');
  },
  onClickPlayer: (playerId) => {
    handleClick3DPlayer(playerId);
  },
  onLookChanged: (yaw, pitch) => {
    if (currentState && currentState.phase !== 'lobby') {
      socket.emit('look_update', { yaw, pitch });
    }
  },
  onProjectedTags: (tags) => {
    renderProjectedWorldTags(tags);
  },
});

// =========================================================================
// SOCKET EVENTS (Auto-Rejoin + Monotonic Version Guard)
// =========================================================================
socket.on('connect', () => {
  isSocketConnected = true;
  if (activeRoomCode) {
    socket.emit(
      'rejoin_room',
      { clientId: myClientId, roomCode: activeRoomCode, name: myName, avatar: myAvatar },
      (res: { ok: boolean }) => {
        if (!res.ok) {
          activeRoomCode = null;
          currentState = null;
          lastStateVersion = 0;
          renderUI();
        }
      }
    );
  }
});

socket.on('disconnect', () => {
  isSocketConnected = false;
  if (currentState?.phase === 'lobby') {
    const hint = document.getElementById('host-status-hint');
    if (hint) hint.textContent = '🔄 Đang kết nối lại...';
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && activeRoomCode && socket.connected) {
    socket.emit('request_sync');
  }
});

socket.on('game_state', (snapshot: GameStateSnapshot) => {
  // Ignore stale out-of-order snapshots for the same room
  if (
    currentState &&
    snapshot.roomCode === currentState.roomCode &&
    typeof snapshot.stateVersion === 'number' &&
    snapshot.stateVersion < lastStateVersion
  ) {
    return;
  }

  const prevPhase = currentState?.phase;
  const prevRound = currentState?.round;
  activeRoomCode = snapshot.roomCode;
  lastStateVersion = snapshot.stateVersion || 0;
  currentState = snapshot;

  // Reset per-phase client selection
  if (prevPhase !== snapshot.phase || prevRound !== snapshot.round) {
    selectedNightTargets = [];
    selectedSubModeId = snapshot.me?.availableSubModes?.[0]?.id;
    dayAbilityPending = false;
    scene.setSelectedTargets([]);

    if (snapshot.phase === 'night') sound.playWolfHowl();
    if (snapshot.phase === 'dawn') sound.playDawnChime();
    if (snapshot.phase === 'role_reveal') sound.playCardFlip();
  }

  // Extract latest chat messages for 3D diegetic speech bubbles & unread counter
  const latest = snapshot.recentChat[snapshot.recentChat.length - 1];
  if (latest && latest.id !== lastSeenChatId) {
    const newMsgs = lastSeenChatId
      ? snapshot.recentChat.slice(
          Math.max(0, snapshot.recentChat.findIndex((m) => m.id === lastSeenChatId) + 1)
        )
      : snapshot.recentChat.slice(-2);

    for (const m of newMsgs) {
      if (m.senderId && m.channel === 'public') {
        playerSpeechBubbles.set(m.senderId, {
          text: m.text,
          expiresAt: Date.now() + 5200,
        });
      }
    }

    const chatDrawer = document.getElementById('chat-drawer')!;
    if (chatDrawer.classList.contains('hidden')) {
      unreadChatCount += newMsgs.length;
    }
    lastSeenChatId = latest.id;
  }

  // Connect WebRTC peers if mic is active
  if (!voice.isMuted()) {
    const humanIds = snapshot.players.filter((p) => !p.isBot).map((p) => p.id);
    voice.connectToPeers(humanIds, snapshot.myPlayerId);
  }

  scene.syncState(snapshot);
  renderUI();
});

socket.on('peer_look', (data: { playerId: string; yaw: number; pitch: number }) => {
  if (!currentState) return;
  const p = currentState.players.find((pl) => pl.id === data.playerId);
  if (p) {
    p.lookYaw = data.yaw;
    p.lookPitch = data.pitch;
  }
});

socket.on('peer_voice', (data: { playerId: string; speaking: boolean; level: number }) => {
  if (!currentState) return;
  const p = currentState.players.find((pl) => pl.id === data.playerId);
  if (p) {
    p.speaking = data.speaking;
    p.speechLevel = data.level;
  }
});

socket.on('diegetic_event', (evt: DiegeticEvent) => {
  scene.playDiegeticEvent(evt);
  if (evt.type === 'gunshot') sound.playGunshot();
  else if (evt.type === 'throw_potion') sound.playPotionSplash();
  else if (evt.type === 'gavel_bang') sound.playGavel();
  else if (evt.type === 'bell_ring') sound.playBell();
  else if (evt.type === 'fire_burst') sound.playFireBurst();
  else if (evt.type === 'bear_growl') sound.playBearGrowl();
  else if (evt.type === 'wolf_howl') sound.playWolfHowl();
});

// =========================================================================
// 3D CLICK INTERACTION (Point, Vote, Night Skill Target, Day Ability, Hunter)
// =========================================================================
function handleClick3DPlayer(targetId: string) {
  if (!currentState || currentState.phase === 'lobby' || currentState.phase === 'game_over') return;
  const me = currentState.me;
  if (!me) return;

  // Hunter / Wolf Hunter revenge shot!
  if (currentState.phase === 'hunter_revenge' && currentState.revengeShooterId === currentState.myPlayerId) {
    socket.emit('hunter_shot', { targetId });
    sound.playGunshot();
    return;
  }

  // Day targeted active ability (Jailer, Exposer, Assassin Wolf)
  if (dayAbilityPending) {
    dayAbilityPending = false;
    socket.emit('day_ability', { targetId }, (res: { ok: boolean; error?: string }) => {
      if (!res.ok && res.error) alert(res.error);
    });
    sound.playPoint();
    renderHudActionStrip();
    return;
  }

  // Night skill target selection
  if (currentState.phase === 'night' && me.canActNow && !me.submittedAction) {
    const def = getRole(me.roleId);
    const activeSub = me.availableSubModes?.find((m) => m.id === selectedSubModeId) || me.availableSubModes?.[0];
    const needed = activeSub ? activeSub.targetCount : def.targetCount;
    if (needed <= 0) return;

    const idx = selectedNightTargets.indexOf(targetId);
    if (idx !== -1) {
      selectedNightTargets.splice(idx, 1);
    } else {
      if (selectedNightTargets.length >= needed) {
        selectedNightTargets.shift();
      }
      selectedNightTargets.push(targetId);
    }
    scene.setSelectedTargets(selectedNightTargets);
    sound.playPoint();
    renderHudActionStrip();
    return;
  }

  // Day Discuss & Day Vote: Point directly in 3D space!
  if (currentState.phase === 'day_discuss' || currentState.phase === 'day_vote') {
    const mePub = currentState.players.find((p) => p.id === currentState!.myPlayerId);
    const nextTarget = mePub?.pointingAt === targetId ? null : targetId;
    socket.emit('point_player', { targetId: nextTarget });
    sound.playPoint();
  }
}

// =========================================================================
// RENDER UI ROUTING (TITLE / LOBBY / IN-GAME HUD / GAME OVER)
// =========================================================================
function renderUI() {
  if (!currentState) {
    elTitleScreen.classList.remove('hidden');
    elLobbyScreen.classList.add('hidden');
    elGameHud.classList.add('hidden');
    elReticle.classList.add('hidden');
    elGameoverModal.classList.add('hidden');
    elWorldLayer.innerHTML = '';
    return;
  }

  elTitleScreen.classList.add('hidden');

  if (currentState.phase === 'lobby') {
    elLobbyScreen.classList.remove('hidden');
    elGameHud.classList.add('hidden');
    elReticle.classList.add('hidden');
    elGameoverModal.classList.add('hidden');
    elWorldLayer.innerHTML = '';
    renderLobby();
    return;
  }

  elLobbyScreen.classList.add('hidden');
  elGameHud.classList.remove('hidden');
  elReticle.classList.remove('hidden');

  renderGameHud();
  renderPhaseBanner();

  if (currentState.phase === 'game_over' && currentState.winner) {
    renderGameOver();
  } else {
    elGameoverModal.classList.add('hidden');
  }
}

function renderLobby() {
  if (!currentState) return;
  const s = currentState;
  const mePub = s.players.find((p) => p.id === s.myPlayerId);
  const isHost = Boolean(mePub?.isHost);

  document.getElementById('lobby-room-code')!.textContent = s.roomCode;
  document.getElementById('lobby-player-count')!.textContent = String(s.players.length);
  document.getElementById('host-status-hint')!.textContent = !isSocketConnected
    ? '🔄 Đang kết nối lại...'
    : isHost
      ? 'Bạn là Chủ Phòng'
      : 'Chờ Chủ Phòng bắt đầu...';
  document.getElementById('host-bot-controls')!.classList.toggle('hidden', !isHost);

  // Player roster chips (dirty-checked!)
  const rosterKey = s.players
    .map((p) => `${p.id}:${p.name}:${p.seatIndex}:${p.isHost}:${p.isBot}:${p.connected}:${p.avatar.primaryColor}`)
    .join('|');
  if (rosterKey !== lastLobbyRosterKey) {
    lastLobbyRosterKey = rosterKey;
    const listEl = document.getElementById('lobby-player-list')!;
    listEl.innerHTML = s.players
      .map(
        (p) => `
        <div class="lobby-player-chip" style="${!p.connected && !p.isBot ? 'opacity:0.65;' : ''}">
          <div class="lobby-player-swatch" style="background:${p.avatar.primaryColor};">
            ${p.isBot ? '🤖' : p.isHost ? '👑' : '🔥'}
          </div>
          <div class="lobby-player-meta">
            <strong>${escapeHtml(p.name)} ${p.id === s.myPlayerId ? '(Bạn)' : ''}</strong>
            <small>Ghế #${p.seatIndex + 1} • ${
              !p.connected && !p.isBot
                ? '🔄 Đang kết nối lại...'
                : p.isBot
                  ? 'Bot AI Lửa Trại'
                  : p.isHost
                    ? 'Chủ Phòng'
                    : 'Người Chơi'
            }</small>
          </div>
        </div>`
      )
      .join('');
  }

  // Map buttons
  document.querySelectorAll('#lobby-map-selector .map-option-card').forEach((btn) => {
    const m = (btn as HTMLElement).dataset.map as MapId;
    btn.classList.toggle('active', s.settings.mapId === m);
    (btn as HTMLButtonElement).disabled = !isHost;
  });

  // Preset deck buttons (dirty-checked!)
  const presetKey = `${s.settings.presetId}|${isHost}`;
  if (presetKey !== lastLobbyPresetKey) {
    lastLobbyPresetKey = presetKey;
    const presetEl = document.getElementById('lobby-preset-list')!;
    presetEl.innerHTML = PRESET_DECKS.map(
      (pr) => `
      <button class="preset-btn ${s.settings.presetId === pr.id ? 'active' : ''}" data-preset="${pr.id}" ${isHost ? '' : 'disabled'}>
        <strong>${escapeHtml(pr.name)}</strong>
        <small>${escapeHtml(pr.subtitle)}</small>
      </button>`
    ).join('');

    presetEl.querySelectorAll('.preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!isHost) return;
        socket.emit('update_settings', { presetId: (btn as HTMLElement).dataset.preset });
        sound.playClick();
      });
    });
  }

  // Deck role composition preview chips (dirty-checked!)
  const n = Math.max(4, s.players.length);
  const deckKey = `${s.settings.presetId}|${n}|${s.settings.customRoleIds.join(',')}`;
  if (deckKey !== lastLobbyDeckKey) {
    lastLobbyDeckKey = deckKey;
    let previewIds: string[];
    if (s.settings.presetId === 'custom' && s.settings.customRoleIds.length === n) {
      previewIds = s.settings.customRoleIds;
    } else {
      const pr = PRESET_DECKS.find((d) => d.id === s.settings.presetId) || PRESET_DECKS[0];
      previewIds = pr.getRolesForCount(n);
    }
    const deckPreview = document.getElementById('lobby-deck-preview')!;
    deckPreview.innerHTML = previewIds
      .map((id) => {
        const r = getRole(id);
        const fm = FACTION_META[r.faction];
        return `<span class="role-mini-chip ${fm.cssClass}">${fm.icon} ${escapeHtml(r.name)}</span>`;
      })
      .join('');
  }

  const startBtn = document.getElementById('btn-start-game') as HTMLButtonElement;
  startBtn.disabled = !isHost || s.players.length < 4;
  startBtn.textContent =
    s.players.length < 4
      ? `Cần tối thiểu 4 người chơi (${s.players.length}/4)`
      : `🔥 BẮT ĐẦU VÁN MA SÓI (${s.players.length} NGƯỜI)`;
}

function renderGameHud() {
  if (!currentState) return;
  const s = currentState;
  const me = s.me;
  const mePub = s.players.find((p) => p.id === s.myPlayerId);

  // Top phase pill
  const phasePill = document.getElementById('hud-phase-pill')!;
  const isNightLike = s.phase === 'night' || s.phase === 'role_reveal';
  phasePill.classList.toggle('is-night', isNightLike);

  const phaseLabels: Record<string, [string, string]> = {
    role_reveal: ['🃏', 'RÚT BÀI SỐ PHẬN'],
    night: ['🌙', `ĐÊM THỨ ${s.round}`],
    dawn: ['🌅', `BÌNH MINH NGÀY ${s.round}`],
    day_discuss: ['☀️', `THẢO LUẬN NGÀY ${s.round}`],
    day_vote: ['👉', `BỎ PHIẾU NGÀY ${s.round}`],
    hunter_revenge: ['🔫', 'PHÁT SÚNG CUỐI'],
    game_over: ['🏆', 'KẾT THÚC VÁN'],
  };
  const [icon, label] = phaseLabels[s.phase] || ['🔥', 'LỬA TRẠI'];
  document.getElementById('hud-phase-icon')!.textContent = icon;
  document.getElementById('hud-phase-name')!.textContent = label;
  document.getElementById('btn-hud-skip')!.classList.toggle('hidden', !mePub?.isHost || s.phase === 'game_over');

  // Bottom-left physical card peek dock (dirty-checked!)
  if (me) {
    const dispRole = getRole(me.displayRoleId);
    const fm = FACTION_META[me.faction];
    const peekKey = `${dispRole.id}|${me.faction}`;
    if (peekKey !== lastPeekCardKey) {
      lastPeekCardKey = peekKey;
      const thumbEl = document.getElementById('peek-card-thumb') as HTMLElement;
      const coords = getCardAtlasCoords(dispRole.cardCode);
      thumbEl.style.backgroundImage = `url('${cardsAtlasUrl}')`;
      thumbEl.style.backgroundPosition = coords.bgPos;
      document.getElementById('peek-role-name')!.textContent = dispRole.name;
      document.getElementById('peek-faction-dot')!.className = `faction-dot ${fm.cssClass}`;
      document.getElementById('peek-card-detail')!.innerHTML = renderComicRoleCard(dispRole);
    }
    document.getElementById('peek-card-detail')!.classList.toggle('hidden', !peekingCard);

    // Intel notes stack (latest 3 secret clues)
    const intelEl = document.getElementById('hud-intel-stack')!;
    const notes: string[] = [];
    if (me.partnerIds.length > 0) {
      const pNames = me.partnerIds
        .map((id) => s.players.find((pl) => pl.id === id)?.name || '')
        .filter(Boolean)
        .join(', ');
      if (pNames) notes.push(`🤝 ${me.partnerLabel || 'Đồng đội'}: ${pNames}`);
    }
    if (me.loverId) {
      const lv = s.players.find((pl) => pl.id === me.loverId);
      if (lv) notes.push(`💘 Cặp Đôi cùng bạn: ${lv.name}`);
    }
    for (const n of me.secretNotes.slice(-3)) {
      notes.push(n);
    }
    intelEl.innerHTML = notes.map((txt) => `<div class="intel-note">${escapeHtml(txt)}</div>`).join('');

    // Day active ability button (Jailer, Exposer, Assassin Wolf, Herald, Judge, Peacemaker)
    const dayBtn = document.getElementById('btn-day-ability') as HTMLButtonElement;
    if (me.canDayAction && me.dayActionLabel) {
      dayBtn.classList.remove('hidden');
      dayBtn.textContent = dayAbilityPending ? '🎯 Nhấp vào 1 người trên màn hình...' : me.dayActionLabel;
    } else {
      dayBtn.classList.add('hidden');
    }

    // Chat channel tabs visibility
    const isPackWolf = getRole(me.roleId).wakesWithPack;
    document.getElementById('tab-wolf-chat')!.classList.toggle('hidden', !isPackWolf);
    const canDeadChat = !mePub?.alive || ['medium', 'ghost_hunter', 'spirit_wolf'].includes(me.roleId);
    document.getElementById('tab-dead-chat')!.classList.toggle('hidden', !canDeadChat);
  }

  // Quick seat glance bar (dirty-checked!)
  const seatKey = s.players.map((p) => `${p.id}:${p.seatIndex}:${p.name}:${p.alive}`).join('|');
  if (seatKey !== lastSeatBarKey) {
    lastSeatBarKey = seatKey;
    const seatBar = document.getElementById('seat-glance-bar')!;
    seatBar.innerHTML = s.players
      .map(
        (p) =>
          `<button class="seat-dot-btn ${!p.alive ? 'is-dead' : ''} ${p.id === s.myPlayerId ? 'is-me' : ''}" data-seat-player="${p.id}" title="Xoay đầu nhìn ${escapeHtml(p.name)}">${p.seatIndex + 1}. ${escapeHtml(p.name.split(' ')[0])}</button>`
      )
      .join('');

    seatBar.querySelectorAll('.seat-dot-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = (btn as HTMLElement).dataset.seatPlayer!;
        if (pid !== s.myPlayerId) scene.lookAtSeat(pid);
      });
    });
  }

  renderHudActionStrip();
  renderChatMessages();
}

function renderHudActionStrip() {
  const strip = document.getElementById('hud-action-strip')!;
  const s = currentState;
  const me = s?.me;
  if (!s || !me) {
    strip.classList.add('hidden');
    return;
  }

  const isRevenge = s.phase === 'hunter_revenge' && s.revengeShooterId === s.myPlayerId;
  const showStrip = (s.phase === 'night' && me.canActNow) || isRevenge;

  if (!showStrip) {
    strip.classList.add('hidden');
    return;
  }

  strip.classList.remove('hidden');
  const def = getRole(me.roleId);
  const fm = FACTION_META[me.faction];

  const badge = document.getElementById('action-strip-role-badge')!;
  badge.className = `faction-pill ${fm.cssClass}`;
  badge.textContent = `${fm.icon} ${def.name}`;

  document.getElementById('action-strip-prompt')!.textContent = me.submittedAction
    ? '✓ Đã xác nhận hành động đêm nay! Đang chờ các vai trò khác...'
    : me.actionPrompt;

  // Sub-modes buttons (Witch Heal/Poison, Fire Wolf Bite/Burn, Taoist 3 charms, etc.)
  const subEl = document.getElementById('action-submodes')!;
  const subModes = me.availableSubModes || [];
  if (subModes.length > 0 && !isRevenge) {
    if (!selectedSubModeId || !subModes.some((m) => m.id === selectedSubModeId)) {
      selectedSubModeId = subModes[0].id;
    }
    subEl.innerHTML = subModes
      .map(
        (m) =>
          `<button class="submode-btn ${selectedSubModeId === m.id ? 'active' : ''}" data-submode="${m.id}" ${me.submittedAction ? 'disabled' : ''}>${escapeHtml(m.label)}</button>`
      )
      .join('');
    subEl.querySelectorAll('.submode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedSubModeId = (btn as HTMLElement).dataset.submode;
        selectedNightTargets = [];
        scene.setSelectedTargets([]);
        sound.playClick();
        renderHudActionStrip();
      });
    });
  } else {
    subEl.innerHTML = '';
  }

  const activeSub = subModes.find((m) => m.id === selectedSubModeId);
  const needed = isRevenge ? 1 : activeSub ? activeSub.targetCount : def.targetCount;
  const allowSelf = activeSub?.canTargetSelf ?? def.canTargetSelf ?? false;

  const selfBtn = document.getElementById('btn-action-self') as HTMLButtonElement;
  selfBtn.classList.toggle('hidden', !allowSelf || needed === 0 || me.submittedAction || isRevenge);

  const targetNames = selectedNightTargets
    .map((id) => s.players.find((p) => p.id === id)?.name || '')
    .filter(Boolean);

  document.getElementById('action-target-summary')!.textContent = isRevenge
    ? 'Nhấp trực tiếp vào 1 người chơi quanh lửa trại để nổ súng kéo theo!'
    : needed === 0
      ? 'Kỹ năng không cần chọn mục tiêu — bấm Xác Nhận để kích hoạt!'
      : targetNames.length > 0
        ? `Đã chọn (${targetNames.length}/${needed}): ${targetNames.join(', ')}`
        : `Nhấp trực tiếp vào ${needed} người chơi quanh đống lửa...`;

  const confirmBtn = document.getElementById('btn-action-confirm') as HTMLButtonElement;
  confirmBtn.classList.toggle('hidden', isRevenge);
  confirmBtn.disabled = me.submittedAction || (needed > 0 && selectedNightTargets.length < needed);
  confirmBtn.textContent = me.submittedAction ? '✓ Đã Gửi' : '✓ Xác Nhận Kỹ Năng';
}

function renderPhaseBanner() {
  if (!currentState?.announcement) {
    elPhaseBanner.classList.add('hidden');
    return;
  }
  const ann = currentState.announcement;
  const key = `${currentState.phase}|${currentState.round}|${ann.title}`;
  if (key === lastAnnouncementKey) return;
  lastAnnouncementKey = key;

  const card = elPhaseBanner.querySelector('.phase-banner-card')!;
  card.className = `phase-banner-card tone-${ann.tone}`;
  elPhaseBannerTitle.textContent = ann.title;
  elPhaseBannerSub.textContent = ann.subtitle;
  elPhaseBanner.classList.remove('hidden');

  setTimeout(() => {
    if (lastAnnouncementKey === key) {
      elPhaseBanner.classList.add('hidden');
    }
  }, 3800);
}

function renderChatMessages() {
  if (!currentState) return;
  const msgs = currentState.recentChat.filter(
    (m) => m.channel === 'system' || m.channel === activeChatChannel || activeChatChannel === 'public'
  );
  const chatKey = `${activeChatChannel}|${msgs.length}|${msgs[msgs.length - 1]?.id || ''}`;
  if (chatKey !== lastChatRenderKey) {
    lastChatRenderKey = chatKey;
    const container = document.getElementById('chat-messages')!;
    container.innerHTML = msgs
      .map((m: ChatMessage) => {
        const hl = m.highlight ? `hl-${m.highlight}` : '';
        const prefix = m.channel === 'wolf' ? '🐺 ' : m.channel === 'dead' ? '🕯️ ' : '';
        return `
          <div class="chat-msg ch-${m.channel} ${hl}">
            <strong>${prefix}${escapeHtml(m.senderName)}:</strong> ${escapeHtml(m.text)}
          </div>`;
      })
      .join('');
    container.scrollTop = container.scrollHeight;
  }

  const badge = document.getElementById('chat-unread-badge')!;
  badge.textContent = String(unreadChatCount);
  badge.classList.toggle('hidden', unreadChatCount === 0);
}

function renderGameOver() {
  if (!currentState?.winner) return;
  const w = currentState.winner;
  const fm = FACTION_META[w.faction];

  const banner = document.getElementById('gameover-faction-banner')!;
  banner.className = `gameover-banner ${fm.cssClass}`;
  banner.textContent = `${fm.icon} ${fm.label}`;

  document.getElementById('gameover-title')!.textContent = w.title;
  document.getElementById('gameover-subtitle')!.textContent = w.subtitle;

  const rosterEl = document.getElementById('gameover-roster')!;
  rosterEl.innerHTML = currentState.players
    .map((p) => {
      const r = getRole(p.revealedRoleId || 'villager');
      const rfm = FACTION_META[r.faction];
      const won = w.winnerIds.includes(p.id);
      return `
        <div class="gameover-player-row" style="${won ? 'background:#fff9db;' : ''}">
          ${renderCardAtlasArt(r.cardCode, r.name, 'gameover-card-thumb')}
          <div>
            <strong>${won ? '🏆 ' : ''}${escapeHtml(p.name)} ${p.alive ? '' : '💀'}</strong>
            <small style="color:${rfm.colorVar};">${rfm.icon} ${escapeHtml(r.name)}</small>
          </div>
        </div>`;
    })
    .join('');

  elGameoverModal.classList.remove('hidden');
}

// =========================================================================
// 3D PROJECTED DIEGETIC NAMEPLATES & SPEECH BUBBLES (GPU-composited translate3d!)
// =========================================================================
const tagNodes = new Map<string, HTMLElement>();

function renderProjectedWorldTags(tags: ProjectedPlayerTag[]) {
  if (!currentState || currentState.phase === 'lobby') {
    if (tagNodes.size > 0) {
      elWorldLayer.innerHTML = '';
      tagNodes.clear();
    }
    return;
  }

  const now = Date.now();
  const seen = new Set<string>();
  const me = currentState.me;

  for (const t of tags) {
    const p: PlayerPublicState | undefined = currentState.players.find((pl) => pl.id === t.playerId);
    if (!p) continue;
    seen.add(t.playerId);

    let node = tagNodes.get(t.playerId);
    if (!node) {
      node = document.createElement('div');
      node.className = 'world-tag';
      elWorldLayer.appendChild(node);
      tagNodes.set(t.playerId, node);
    }

    if (!t.visible) {
      if (node.style.opacity !== '0') node.style.opacity = '0';
      continue;
    }

    if (node.style.opacity !== '1') node.style.opacity = '1';
    node.style.transform = `translate3d(${t.x.toFixed(1)}px, ${t.y.toFixed(1)}px, 0) translate(-50%, -100%)`;

    const bubble = playerSpeechBubbles.get(p.id);
    const showBubble = bubble && bubble.expiresAt > now;
    const isPartner = Boolean(me?.partnerIds.includes(p.id));
    const isSelected = selectedNightTargets.includes(p.id);

    let badgeHtml = '';
    if (p.publicBadge) {
      const fCls = p.revealedFaction ? FACTION_META[p.revealedFaction].cssClass : '';
      badgeHtml = `<span class="world-badge-pill ${fCls}">${escapeHtml(p.publicBadge)}</span>`;
    } else if (!p.alive && p.revealedRoleId) {
      const r = getRole(p.revealedRoleId);
      badgeHtml = `<span class="world-badge-pill ${FACTION_META[r.faction].cssClass}">${escapeHtml(r.name)}</span>`;
    } else if (isPartner) {
      badgeHtml = `<span class="world-badge-pill faction-werewolf">🐺 Đồng Đội</span>`;
    }

    const voteBadge = p.voteCount > 0 ? `<span class="world-badge-pill faction-werewolf">${p.voteCount} phiếu</span>` : '';
    const waveHtml = p.speaking ? '<span class="voice-wave-dot"></span>' : '';

    const htmlKey = `${showBubble ? bubble!.text : ''}|${p.name}|${p.alive}|${p.speaking}|${isSelected}|${badgeHtml}|${voteBadge}`;
    if (node.dataset.key !== htmlKey) {
      node.dataset.key = htmlKey;
      node.innerHTML = `
        ${showBubble ? `<div class="world-speech-bubble">${escapeHtml(bubble!.text)}</div>` : ''}
        <div class="world-nameplate ${!p.alive ? 'is-dead' : ''} ${p.speaking ? 'is-speaking' : ''} ${isSelected ? 'is-selected' : ''} ${isPartner ? 'is-partner' : ''}">
          ${waveHtml}
          <span>${p.seatIndex + 1}. ${escapeHtml(p.name)}</span>
          ${badgeHtml}
          ${voteBadge}
        </div>
      `;
    }
  }

  for (const [id, node] of tagNodes.entries()) {
    if (!seen.has(id)) {
      node.remove();
      tagNodes.delete(id);
    }
  }
}

// =========================================================================
// LIVE COUNTDOWN TIMER & LOBBY SELF-HEALING SYNC HEARTBEAT
// =========================================================================
setInterval(() => {
  if (!currentState || currentState.phaseEndsAt <= 0 || currentState.phaseDurationMs <= 0) return;
  const rem = Math.max(0, currentState.phaseEndsAt - Date.now());
  const sec = Math.ceil(rem / 1000);
  const pct = Math.max(0, Math.min(100, (rem / currentState.phaseDurationMs) * 100));
  document.getElementById('hud-timer-sec')!.textContent = `${sec}s`;
  (document.getElementById('hud-timer-fill') as HTMLElement).style.width = `${pct}%`;
}, 250);

// Self-healing lobby heartbeat every 5s guarantees zero player-count drift across devices
setInterval(() => {
  if (activeRoomCode && socket.connected && currentState?.phase === 'lobby') {
    socket.emit('request_sync');
  }
}, 5000);

// =========================================================================
// DOM BUTTON BINDINGS & KEYBOARD SHORTCUTS
// =========================================================================
function syncName() {
  myName = inputPlayerName.value.trim().slice(0, 18) || 'Thợ Săn Lửa';
  localStorage.setItem('lonewolf_name', myName);
}

document.querySelectorAll('.map-preview-strip .map-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    const mapId = (chip as HTMLElement).dataset.map as MapId;
    titlePreviewMap = mapId;
    scene.setMapPreview(mapId);
    document.querySelectorAll('.map-preview-strip .map-chip').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    sound.playClick();
  });
});

function resetRoomStateLocal() {
  activeRoomCode = null;
  currentState = null;
  lastStateVersion = 0;
  lastLobbyRosterKey = '';
  lastLobbyPresetKey = '';
  lastLobbyDeckKey = '';
  lastSeatBarKey = '';
  lastPeekCardKey = '';
  lastChatRenderKey = '';
  renderUI();
}

document.getElementById('btn-quick-play')!.addEventListener('click', () => {
  syncName();
  sound.unlock();
  sound.playClick();
  lastStateVersion = 0;
  socket.emit('create_room', { clientId: myClientId, name: myName, avatar: myAvatar, mapId: titlePreviewMap, quickPlay: true });
});

document.getElementById('btn-create-room')!.addEventListener('click', () => {
  syncName();
  sound.unlock();
  sound.playClick();
  lastStateVersion = 0;
  socket.emit('create_room', { clientId: myClientId, name: myName, avatar: myAvatar, mapId: titlePreviewMap, quickPlay: false });
});

document.getElementById('btn-join-room')!.addEventListener('click', () => {
  syncName();
  sound.unlock();
  const code = inputJoinCode.value.trim().toUpperCase();
  if (!code) {
    alert('Hãy nhập mã phòng 4 ký tự!');
    return;
  }
  lastStateVersion = 0;
  socket.emit(
    'join_room',
    { clientId: myClientId, roomCode: code, name: myName, avatar: myAvatar },
    (res: { ok: boolean; error?: string }) => {
      if (!res.ok && res.error) alert(res.error);
    }
  );
});

document.getElementById('btn-open-codex-title')!.addEventListener('click', () => {
  sound.playCardFlip();
  codexModal.open();
});

document.getElementById('btn-open-wardrobe-title')!.addEventListener('click', () => {
  sound.playClick();
  wardrobeModal.open(myAvatar);
});

// Lobby buttons
document.getElementById('btn-copy-code')!.addEventListener('click', () => {
  if (!currentState) return;
  navigator.clipboard?.writeText(currentState.roomCode).catch(() => {});
  const btn = document.getElementById('btn-copy-code')!;
  btn.textContent = '✓ Đã Chép!';
  setTimeout(() => (btn.textContent = '📋 Chép Mã'), 1600);
});

document.getElementById('btn-lobby-wardrobe')!.addEventListener('click', () => wardrobeModal.open(myAvatar));
document.getElementById('btn-lobby-codex')!.addEventListener('click', () => codexModal.open());
document.getElementById('btn-leave-room')!.addEventListener('click', () => {
  socket.emit('leave_room');
  resetRoomStateLocal();
});

document.getElementById('btn-add-bot')!.addEventListener('click', () => {
  socket.emit('add_bot');
  sound.playClick();
});
document.getElementById('btn-remove-bot')!.addEventListener('click', () => {
  socket.emit('remove_bot');
  sound.playClick();
});

document.querySelectorAll('#lobby-map-selector .map-option-card').forEach((btn) => {
  btn.addEventListener('click', () => {
    const mapId = (btn as HTMLElement).dataset.map as MapId;
    socket.emit('update_settings', { mapId });
    sound.playClick();
  });
});

document.getElementById('btn-open-deck-builder')!.addEventListener('click', () => {
  if (!currentState) return;
  const n = Math.max(4, currentState.players.length);
  const preset = PRESET_DECKS.find((d) => d.id === currentState!.settings.presetId) || PRESET_DECKS[0];
  const initial =
    currentState.settings.presetId === 'custom' && currentState.settings.customRoleIds.length === n
      ? currentState.settings.customRoleIds
      : preset.getRolesForCount(n);

  codexModal.open({
    deckBuilderMode: true,
    targetDeckSize: n,
    initialDeckIds: initial,
    onSaveCustomDeck: (roleIds) => {
      socket.emit('update_settings', { presetId: 'custom', customRoleIds: roleIds });
    },
  });
});

document.getElementById('btn-start-game')!.addEventListener('click', () => {
  sound.playCardFlip();
  socket.emit('start_game', (res: { ok: boolean; error?: string }) => {
    if (!res.ok && res.error) alert(res.error);
  });
});

// In-Game HUD controls
document.getElementById('btn-hud-skip')!.addEventListener('click', () => socket.emit('skip_phase'));
document.getElementById('btn-hud-codex')!.addEventListener('click', () => codexModal.open());
document.getElementById('btn-hud-sound')!.addEventListener('click', () => {
  const next = !sound.isMuted();
  sound.setMuted(next);
  document.getElementById('btn-hud-sound')!.textContent = next ? '🔇' : '🔊';
});
document.getElementById('btn-hud-leave')!.addEventListener('click', () => {
  socket.emit('leave_room');
  resetRoomStateLocal();
});

function toggleCardPeek(force?: boolean) {
  peekingCard = force !== undefined ? force : !peekingCard;
  scene.setPeekingCard(peekingCard);
  sound.playCardFlip();
  document.getElementById('peek-card-detail')!.classList.toggle('hidden', !peekingCard);
}

document.getElementById('btn-peek-card')!.addEventListener('click', () => toggleCardPeek());

document.getElementById('btn-action-self')!.addEventListener('click', () => {
  if (!currentState) return;
  handleClick3DPlayer(currentState.myPlayerId);
});

document.getElementById('btn-action-confirm')!.addEventListener('click', () => {
  if (!currentState?.me) return;
  scene.triggerFirstPersonAction();
  sound.playCardFlip();
  socket.emit(
    'night_action',
    { subMode: selectedSubModeId, targets: selectedNightTargets },
    (res: { ok: boolean; error?: string }) => {
      if (!res.ok && res.error) alert(res.error);
    }
  );
});

document.getElementById('btn-day-ability')!.addEventListener('click', () => {
  if (!currentState?.me) return;
  const rId = currentState.me.roleId;
  if (rId === 'herald' || rId === 'judge' || rId === 'peacemaker') {
    const customText = rId === 'herald' ? prompt('Nhập tuyên bố công khai gửi cả làng:') || undefined : undefined;
    socket.emit('day_ability', { text: customText });
  } else {
    dayAbilityPending = !dayAbilityPending;
    renderGameHud();
  }
});

document.getElementById('btn-mic-toggle')!.addEventListener('click', async () => {
  if (voice.isMuted()) {
    const ok = await voice.enableMic();
    if (ok && currentState) {
      const humanIds = currentState.players.filter((p) => !p.isBot).map((p) => p.id);
      voice.connectToPeers(humanIds, currentState.myPlayerId);
    }
  } else {
    voice.setMuted(true);
  }
});

const emotePop = document.getElementById('emote-popover')!;
document.getElementById('btn-emote-toggle')!.addEventListener('click', () => {
  emotePop.classList.toggle('hidden');
  document.getElementById('chat-drawer')!.classList.add('hidden');
});

emotePop.querySelectorAll('button[data-emote]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const emote = (btn as HTMLElement).dataset.emote as EmoteType;
    socket.emit('send_emote', { emote });
    emotePop.classList.add('hidden');
    sound.playClick();
  });
});

const chatDrawer = document.getElementById('chat-drawer')!;
document.getElementById('btn-chat-toggle')!.addEventListener('click', () => {
  chatDrawer.classList.toggle('hidden');
  emotePop.classList.add('hidden');
  if (!chatDrawer.classList.contains('hidden')) {
    unreadChatCount = 0;
    renderChatMessages();
    (document.getElementById('chat-input') as HTMLInputElement).focus();
  }
});
document.getElementById('btn-chat-close')!.addEventListener('click', () => chatDrawer.classList.add('hidden'));

document.querySelectorAll('#chat-channel-tabs .ch-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    activeChatChannel = (tab as HTMLElement).dataset.channel as 'public' | 'wolf' | 'dead';
    document.querySelectorAll('#chat-channel-tabs .ch-tab').forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    renderChatMessages();
  });
});

document.getElementById('chat-form')!.addEventListener('submit', (e) => {
  e.preventDefault();
  const inp = document.getElementById('chat-input') as HTMLInputElement;
  const text = inp.value.trim();
  if (!text) return;
  socket.emit('send_chat', { text, channel: activeChatChannel });
  inp.value = '';
});

// Game over buttons
document.getElementById('btn-play-again')!.addEventListener('click', () => {
  socket.emit('return_lobby');
  elGameoverModal.classList.add('hidden');
});
document.getElementById('btn-gameover-codex')!.addEventListener('click', () => codexModal.open());

// Keyboard shortcuts during gameplay
window.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (!currentState || currentState.phase === 'lobby') return;

  if (e.code === 'KeyC' || e.code === 'Tab') {
    e.preventDefault();
    toggleCardPeek();
  } else if (e.code === 'KeyB') {
    if (codexModal.isOpen()) codexModal.close();
    else codexModal.open();
  } else if (e.code === 'KeyE') {
    emotePop.classList.toggle('hidden');
  } else if (e.code === 'KeyT') {
    chatDrawer.classList.toggle('hidden');
    if (!chatDrawer.classList.contains('hidden')) {
      unreadChatCount = 0;
      renderChatMessages();
    }
  } else if (e.code === 'KeyV') {
    document.getElementById('btn-mic-toggle')!.click();
  }
});
