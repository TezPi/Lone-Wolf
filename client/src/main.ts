import './styles/main.css';
import { io, Socket } from 'socket.io-client';
import {
  AvatarConfig,
  ChatMessage,
  DeathCause,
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
  attachCard3DTilt,
  cardsAtlasUrl,
  DEATH_STAMP_META,
  escapeHtml,
  FACTION_META,
  getCardAtlasCoords,
  renderCardAtlasArt,
  renderCardBackHtml,
  renderComicRoleCard,
  renderMysteryDeadCardHtml,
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

// Cleanly managed timers for cinematic card overlays
let ceremonyTimers: ReturnType<typeof setTimeout>[] = [];
let deathCardTimers: ReturnType<typeof setTimeout>[] = [];
let skillFlareTimer: ReturnType<typeof setTimeout> | null = null;

// Recent transient diegetic speech bubbles anchored over 3D heads
const playerSpeechBubbles = new Map<string, { text: string; expiresAt: number }>();

// =========================================================================
// DOM REFS
// =========================================================================
const elSceneHost = document.getElementById('scene-canvas-host')!;
const elWorldLayer = document.getElementById('diegetic-world-layer')!;
const elEyelidOverlay = document.getElementById('eyelid-overlay')!;
const elEyelidTitle = document.getElementById('eyelid-caption-title')!;
const elEyelidSub = document.getElementById('eyelid-caption-sub')!;
const elStatusVignette = document.getElementById('status-vignette')!;
const elReticle = document.getElementById('fp-reticle')!;
const elReticleLabel = document.getElementById('reticle-label')!;
const elPhaseBanner = document.getElementById('phase-banner')!;
const elPhaseBannerTitle = document.getElementById('phase-banner-title')!;
const elPhaseBannerSub = document.getElementById('phase-banner-sub')!;

const elCardCeremony = document.getElementById('card-ceremony-overlay')!;
const elCeremonyFlipCard = document.getElementById('ceremony-flip-card')!;
const elCeremonyBack = document.getElementById('ceremony-card-back')!;
const elCeremonyFront = document.getElementById('ceremony-card-front')!;
const elCeremonyPartnerNote = document.getElementById('ceremony-partner-note')!;
const elDeathOverlay = document.getElementById('death-card-overlay')!;
const elDeathEyebrow = document.getElementById('death-overlay-eyebrow')!;
const elDeathCardsRow = document.getElementById('death-cards-row')!;
const elSkillFlare = document.getElementById('skill-cast-flare')!;

const elTitleScreen = document.getElementById('title-screen')!;
const elLobbyScreen = document.getElementById('lobby-screen')!;
const elGameHud = document.getElementById('game-hud')!;
const elGameoverModal = document.getElementById('gameover-modal')!;
const elRulesModal = document.getElementById('rules-modal')!;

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
    let actionHint = 'Quan sát';
    if (currentState.phase === 'day_vote') {
      actionHint = currentState.settings.twoStepLynch ? 'Nhấp để CHỈ TAY đề cử lên đài' : 'Nhấp để CHỈ TAY bỏ phiếu';
    } else if (currentState.phase === 'day_discuss') {
      actionHint = 'Nhấp để CHỈ TAY nghi ngờ';
    } else if (currentState.phase === 'night' && currentState.me?.canActNow) {
      actionHint = 'Nhấp để chọn mục tiêu kỹ năng';
    } else if (currentState.phase === 'hunter_revenge' && currentState.revengeShooterId === currentState.myPlayerId) {
      actionHint = 'Nhấp để NỔ SÚNG kéo theo!';
    } else if (currentState.phase === 'mayor_heir' && currentState.mayorHeirPickerId === currentState.myPlayerId) {
      actionHint = 'Nhấp để TRAO VƯƠNG MIỆN kế nhiệm!';
    } else if (dayAbilityPending) {
      actionHint = 'Nhấp để kích hoạt kỹ năng ban ngày';
    }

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

function setChatChannelUI(ch: 'public' | 'wolf' | 'dead') {
  activeChatChannel = ch;
  document.querySelectorAll('#chat-channel-tabs .ch-tab').forEach((t) => {
    t.classList.toggle('active', (t as HTMLElement).dataset.channel === ch);
  });
}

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
  const prevAlive = currentState?.players.find((p) => p.id === currentState?.myPlayerId)?.alive;
  activeRoomCode = snapshot.roomCode;
  lastStateVersion = snapshot.stateVersion || 0;
  currentState = snapshot;

  const mePub = snapshot.players.find((p) => p.id === snapshot.myPlayerId);

  // Reset per-phase client selection, smart channel switching & cinematic card ceremonies
  if (prevPhase !== snapshot.phase || prevRound !== snapshot.round) {
    selectedNightTargets = [];
    selectedSubModeId = snapshot.me?.availableSubModes?.[0]?.id;
    dayAbilityPending = false;
    scene.setSelectedTargets([]);

    // Auto-clear previous phase's transient card overlays cleanly
    if (snapshot.phase !== 'role_reveal') hideRoleDealCeremony();
    if (snapshot.phase !== 'execution' && snapshot.phase !== 'dawn') hideDeathFateCards();

    if (snapshot.phase === 'role_reveal') {
      showRoleDealCeremony(snapshot);
    }
    if (snapshot.phase === 'night') {
      sound.playWolfHowl();
      if (mePub?.alive && snapshot.me && getRole(snapshot.me.roleId).wakesWithPack) {
        setChatChannelUI('wolf');
      }
    }
    if (snapshot.phase === 'dawn') {
      sound.playDawnChime();
      if (snapshot.nightVictims.length > 0) {
        scheduleDeathFateCards(
          '💀 NẠN NHÂN GỤC NGÃ TRONG ĐÊM',
          snapshot.nightVictims.slice(0, 3).map((v) => ({
            name: v.name,
            roleId: v.roleId,
            cause: v.cause,
          })),
          1150
        );
      }
    }
    if (snapshot.phase === 'execution' && snapshot.trial) {
      const accused = snapshot.players.find((p) => p.id === snapshot.trial!.accusedId);
      if (accused) {
        // Flip & stamp the condemned's Fate Card right after the 3D trapdoor drop (2.5s) & soul ascend (3.35s)!
        scheduleDeathFateCards(
          '🪢 BẢN ÁN TREO CỔ ĐÃ THI HÀNH',
          [
            {
              name: accused.name,
              roleId: snapshot.trial.executedRoleId ?? null,
              cause: 'lynch',
            },
          ],
          3720
        );
      }
    }
    if (snapshot.phase === 'day_discuss' && mePub?.alive) {
      setChatChannelUI('public');
    }
  }

  // Immediately isolate dead player into Ghost channel & auto-mute mic!
  if (mePub && !mePub.alive && prevAlive !== false && snapshot.phase !== 'game_over') {
    setChatChannelUI('dead');
  }
  if (snapshot.me && !snapshot.me.canPublicSpeak && !voice.isMuted()) {
    voice.setMuted(true);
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

  // Connect WebRTC peers if mic is active and allowed
  if (!voice.isMuted() && (!snapshot.me || snapshot.me.canPublicSpeak)) {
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

const PUBLIC_NIGHT_EVENTS = new Set<DiegeticEvent['type']>([
  'sleep_chime',
  'wolf_howl',
  'thunder_storm',
  'fog_roll',
]);

socket.on('diegetic_event', (evt: DiegeticEvent) => {
  // Anti-cheat discipline: sleeping players with eyes closed only hear/see public ambient night cues!
  if (
    currentState?.phase === 'night' &&
    currentState?.me?.eyesClosed &&
    !PUBLIC_NIGHT_EVENTS.has(evt.type)
  ) {
    return;
  }
  scene.playDiegeticEvent(evt);
  if (evt.type === 'gunshot') sound.playGunshot();
  else if (evt.type === 'throw_potion') sound.playPotionSplash();
  else if (evt.type === 'gavel_bang') sound.playGavel();
  else if (evt.type === 'bell_ring') sound.playBell();
  else if (evt.type === 'fire_burst') sound.playFireBurst();
  else if (evt.type === 'bear_growl') sound.playBearGrowl();
  else if (evt.type === 'wolf_howl') sound.playWolfHowl();
  else if (evt.type === 'gallows_hang') sound.playExecutionSequence();
  else if (evt.type === 'night_death_slash') sound.playNightSlash();
  else if (evt.type === 'poison_death') sound.playPoisonDeath();
  else if (evt.type === 'heart_break') sound.playHeartBreak();
  else if (evt.type === 'soul_ascend') sound.playSoulAscend();
  else if (evt.type === 'thunder_storm') sound.playThunderCrack();
  else if (evt.type === 'reveal_flash' || evt.type === 'seer_spark') sound.playSkillCast('neutral');
  else if (evt.type === 'sleep_chime') sound.playSleepChime();
  else if (evt.type === 'verdict_guilty') sound.playVerdictVote(true);
  else if (evt.type === 'verdict_innocent') sound.playVerdictVote(false);
  else if (evt.type === 'crown_pass') sound.playCrownChime();
});

// =========================================================================
// CINEMATIC CARD OVERLAYS (Role Deal/Flip Ceremony, Death Fate Cards, Skill Flare)
// =========================================================================
function clearTimerList(list: ReturnType<typeof setTimeout>[]) {
  while (list.length > 0) clearTimeout(list.pop()!);
}

function hideRoleDealCeremony() {
  clearTimerList(ceremonyTimers);
  elCardCeremony.classList.add('hidden');
  elCardCeremony.classList.remove('is-flipped', 'faction-villager', 'faction-werewolf', 'faction-neutral');
  elCeremonyFlipCard.classList.remove('is-flipped', 'is-shaking');
}

function showRoleDealCeremony(snapshot: GameStateSnapshot) {
  const me = snapshot.me;
  if (!me) return;
  hideRoleDealCeremony();

  const role = getRole(me.displayRoleId);
  const fm = FACTION_META[me.faction];

  elCeremonyBack.innerHTML = renderCardBackHtml('LÁ BÀI SỐ PHẬN');
  elCeremonyFront.innerHTML = renderComicRoleCard(role, { foil: true });

  // Show pack / twins / lover note below card if any
  if (me.partnerIds.length > 0) {
    const names = me.partnerIds
      .map((id) => snapshot.players.find((pl) => pl.id === id)?.name || '')
      .filter(Boolean)
      .join(', ');
    elCeremonyPartnerNote.textContent = `🤝 ${me.partnerLabel || 'Đồng đội'}: ${names}`;
    elCeremonyPartnerNote.classList.remove('hidden');
  } else {
    elCeremonyPartnerNote.classList.add('hidden');
  }

  elCardCeremony.classList.add(fm.cssClass);
  elCardCeremony.classList.remove('hidden');
  sound.playCardDealCeremony(me.faction);

  ceremonyTimers.push(
    setTimeout(() => {
      elCeremonyFlipCard.classList.add('is-shaking');
    }, 680)
  );
  ceremonyTimers.push(
    setTimeout(() => {
      elCeremonyFlipCard.classList.remove('is-shaking');
      elCeremonyFlipCard.classList.add('is-flipped');
      elCardCeremony.classList.add('is-flipped');
      const frontCard = elCeremonyFront.querySelector('.indie-card') as HTMLElement | null;
      attachCard3DTilt(frontCard, 12);
    }, 1080)
  );
}

function hideDeathFateCards() {
  clearTimerList(deathCardTimers);
  elDeathOverlay.classList.add('hidden');
  elDeathCardsRow.innerHTML = '';
}

function scheduleDeathFateCards(
  eyebrow: string,
  victims: { name: string; roleId: string | null; cause: DeathCause }[],
  delayMs: number
) {
  hideDeathFateCards();
  if (victims.length === 0) return;

  deathCardTimers.push(
    setTimeout(() => {
      elDeathEyebrow.textContent = eyebrow;
      elDeathCardsRow.innerHTML = victims
        .map((v, i) => {
          const stamp = DEATH_STAMP_META[v.cause || 'night'] || DEATH_STAMP_META.night;
          const frontHtml = v.roleId
            ? renderComicRoleCard(getRole(v.roleId), { foil: true })
            : renderMysteryDeadCardHtml(v.name);
          return `
            <div class="death-fate-slot">
              <div class="death-victim-name">${escapeHtml(v.name)}</div>
              <div class="death-flip-stage">
                <div class="flip-card-3d" id="death-flip-${i}">
                  <div class="flip-card-face flip-card-back">${renderCardBackHtml('BẢN ÁN TỬ VONG')}</div>
                  <div class="flip-card-face flip-card-front">${frontHtml}</div>
                </div>
                <div class="death-ink-stamp ${stamp.cssClass}" id="death-stamp-${i}">${stamp.label}</div>
              </div>
            </div>
          `;
        })
        .join('');

      elDeathOverlay.classList.remove('hidden');

      victims.forEach((_, i) => {
        deathCardTimers.push(
          setTimeout(() => {
            document.getElementById(`death-flip-${i}`)?.classList.add('is-flipped');
            sound.playCardFlip();
          }, 240 + i * 220)
        );
        deathCardTimers.push(
          setTimeout(() => {
            document.getElementById(`death-stamp-${i}`)?.classList.add('is-stamped');
            sound.playGavel();
          }, 820 + i * 220)
        );
      });
    }, delayMs)
  );
}

function showSkillCastFlare(roleId: string, actionText: string) {
  const role = getRole(roleId);
  const fm = FACTION_META[role.faction];
  if (skillFlareTimer) clearTimeout(skillFlareTimer);

  elSkillFlare.className = `skill-cast-flare ${fm.cssClass}`;
  elSkillFlare.innerHTML = `
    ${renderCardAtlasArt(role.cardCode, role.name, 'skill-flare-art')}
    <div class="skill-flare-text">
      <strong>${escapeHtml(role.name)}</strong>
      <small>${escapeHtml(actionText)}</small>
    </div>
  `;
  // Restart animation cleanly
  void elSkillFlare.offsetWidth;
  skillFlareTimer = setTimeout(() => {
    elSkillFlare.classList.add('hidden');
  }, 2050);
}

// =========================================================================
// 3D CLICK INTERACTION (Point, Vote, Night Skill Target, Day Ability, Hunter, Mayor)
// =========================================================================
function handleClick3DPlayer(targetId: string) {
  if (!currentState || currentState.phase === 'lobby' || currentState.phase === 'game_over') return;
  const me = currentState.me;
  if (!me || me.eyesClosed) return;

  const targetName = currentState.players.find((p) => p.id === targetId)?.name || 'Mục tiêu';

  // Hunter / Wolf Hunter revenge shot!
  if (currentState.phase === 'hunter_revenge' && currentState.revengeShooterId === currentState.myPlayerId) {
    socket.emit('hunter_shot', { targetId });
    showSkillCastFlare(me.displayRoleId, `🔫 Nổ phát súng cuối vào ${targetName}!`);
    sound.playGunshot();
    return;
  }

  // Dying Mayor / Sheriff silent crown succession!
  if (currentState.phase === 'mayor_heir' && currentState.mayorHeirPickerId === currentState.myPlayerId) {
    socket.emit('mayor_heir', { targetId });
    showSkillCastFlare(me.displayRoleId, `👑 Trao lại vương miện cho ${targetName}`);
    sound.playCrownChime();
    return;
  }

  // Day targeted active ability (Jailer, Exposer, Assassin Wolf)
  if (dayAbilityPending) {
    dayAbilityPending = false;
    scene.playLocalSkillCast([targetId], me.roleId);
    showSkillCastFlare(me.displayRoleId, `⚡ Kích hoạt kỹ năng lên ${targetName}`);
    sound.playSkillCast(me.faction);
    socket.emit('day_ability', { targetId }, (res: { ok: boolean; error?: string }) => {
      if (!res.ok && res.error) alert(res.error);
    });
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

  // Day Discuss & Day Vote: Point directly in 3D space! (Dead/Frozen blocked!)
  if (currentState.phase === 'day_discuss' || currentState.phase === 'day_vote') {
    const mePub = currentState.players.find((p) => p.id === currentState!.myPlayerId);
    if (!mePub?.alive) return;
    const nextTarget = mePub.pointingAt === targetId ? null : targetId;
    socket.emit('point_player', { targetId: nextTarget });
    sound.playPoint();
  }
}

// =========================================================================
// RENDER UI ROUTING (TITLE / LOBBY / IN-GAME HUD / GAME OVER)
// =========================================================================
function renderUI() {
  if (!currentState) {
    hideRoleDealCeremony();
    hideDeathFateCards();
    elTitleScreen.classList.remove('hidden');
    elLobbyScreen.classList.add('hidden');
    elGameHud.classList.add('hidden');
    elReticle.classList.add('hidden');
    elGameoverModal.classList.add('hidden');
    elEyelidOverlay.classList.remove('is-closed', 'is-peeking');
    elStatusVignette.className = '';
    elWorldLayer.innerHTML = '';
    return;
  }

  elTitleScreen.classList.add('hidden');

  if (currentState.phase === 'lobby') {
    hideRoleDealCeremony();
    hideDeathFateCards();
    elLobbyScreen.classList.remove('hidden');
    elGameHud.classList.add('hidden');
    elReticle.classList.add('hidden');
    elGameoverModal.classList.add('hidden');
    elEyelidOverlay.classList.remove('is-closed', 'is-peeking');
    elStatusVignette.className = '';
    elWorldLayer.innerHTML = '';
    renderLobby();
    return;
  }

  elLobbyScreen.classList.add('hidden');
  elGameHud.classList.remove('hidden');
  elReticle.classList.toggle('hidden', Boolean(currentState.me?.eyesClosed));

  renderEyelidsAndVignette();
  renderGameHud();
  renderPhaseBanner();

  if (currentState.phase === 'game_over' && currentState.winner) {
    hideRoleDealCeremony();
    hideDeathFateCards();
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

  // Rule toggles sync (Agrou + IRL Werewolf rules)
  const syncToggle = (id: string, val: boolean) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) {
      el.checked = Boolean(val);
      el.disabled = !isHost;
    }
  };
  syncToggle('toggle-two-step-lynch', s.settings.twoStepLynch);
  syncToggle('toggle-last-words', s.settings.allowLastWords);
  syncToggle('toggle-hide-dead-roles', s.settings.hideDeadRoles);
  syncToggle('toggle-ghosts-watch-night', s.settings.ghostsWatchNight);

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

function renderEyelidsAndVignette() {
  if (!currentState) return;
  const s = currentState;
  const me = s.me;
  const mePub = s.players.find((p) => p.id === s.myPlayerId);

  const isClosed = Boolean(me?.eyesClosed);
  const isPeeking = Boolean(me?.peekSlit && !isClosed);
  elEyelidOverlay.classList.toggle('is-closed', isClosed);
  elEyelidOverlay.classList.toggle('is-peeking', isPeeking);

  if (isPeeking) {
    elEyelidTitle.textContent = '👀 CÔ BÉ ĐANG HÉ MẮT NHÌN TRỘM!';
    elEyelidSub.textContent = 'Cẩn thận đừng để Bầy Sói phát hiện ánh mắt của bạn...';
  } else if (isClosed) {
    if (mePub && !mePub.alive) {
      elEyelidTitle.textContent = '👻 LINH HỒN NHẮM MẮT BAN ĐÊM';
      elEyelidSub.textContent = 'Chế độ Nghiêm Túc đang bật • Dùng kênh 🕯️ Linh Hồn để trò chuyện';
    } else if (me?.submittedAction) {
      elEyelidTitle.textContent = '😴 ĐÃ XONG KỸ NĂNG — NHẮM MẮT NGỦ LẠI';
      elEyelidSub.textContent = 'Đặt tay cố định, giữ im lặng và chờ bình minh lên...';
    } else {
      elEyelidTitle.textContent = '😴 ĐANG NHẮM MẮT NGỦ SAY...';
      elEyelidSub.textContent = 'Cả làng giữ im lặng — các vai trò đêm đang hành động quanh lửa trại';
    }
  }

  // Screen edge vignette mode (Ghost / Frozen / Execution / Dawn Night Death)
  let vigMode = '';
  if (s.phase === 'execution') {
    vigMode = 'mode-execution';
  } else if (s.phase === 'dawn' && s.nightVictims.length > 0) {
    vigMode = 'mode-dawn-death';
  } else if (me && !me.canRotateCamera && !me.eyesClosed) {
    vigMode = 'mode-frozen';
  } else if (mePub && !mePub.alive) {
    vigMode = 'mode-ghost';
  }
  elStatusVignette.className = vigMode;

  // Compact top lock status pill
  const lockBanner = document.getElementById('hud-lock-banner')!;
  if (me?.inputLockedReason) {
    lockBanner.textContent = me.inputLockedReason;
    lockBanner.classList.remove('hidden');
  } else {
    lockBanner.classList.add('hidden');
  }
}

function renderGameHud() {
  if (!currentState) return;
  const s = currentState;
  const me = s.me;
  const mePub = s.players.find((p) => p.id === s.myPlayerId);

  // Top phase pill
  const phasePill = document.getElementById('hud-phase-pill')!;
  const isNightLike = s.phase === 'night' || s.phase === 'role_reveal' || s.phase === 'execution';
  phasePill.classList.toggle('is-night', isNightLike);

  const phaseLabels: Record<string, [string, string]> = {
    role_reveal: ['🃏', 'RÚT BÀI SỐ PHẬN'],
    night: ['🌙', `ĐÊM THỨ ${s.round}`],
    dawn: ['🌅', `BÌNH MINH NGÀY ${s.round}`],
    day_discuss: ['☀️', `THẢO LUẬN NGÀY ${s.round}`],
    day_vote: ['👉', s.settings.twoStepLynch ? `BƯỚC 1: ĐỀ CỬ NGÀY ${s.round}` : `BỎ PHIẾU NGÀY ${s.round}`],
    day_defense: ['🔦', `BƯỚC 2: BIỆN HỘ`],
    day_verdict: ['⚖️', `CHỐT ÁN QUÁ BÁN (>50%)`],
    last_words: ['🗣️', `DI NGÔN CUỐI CÙNG`],
    execution: ['🪢', `HÀNH QUYẾT TREO CỔ`],
    mayor_heir: ['👑', `TRAO LẠI VƯƠNG MIỆN`],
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
      const peekDetail = document.getElementById('peek-card-detail')!;
      peekDetail.innerHTML = renderComicRoleCard(dispRole, { foil: true });
      attachCard3DTilt(peekDetail.querySelector('.indie-card') as HTMLElement | null, 11);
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
      if (lv) notes.push(`💘 Cặp Đôi cùng bạn: ${lv.name} (không tự lộ vai, không chat đêm)`);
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

    // Enforce Mic & Emote button locks visually!
    const micBtn = document.getElementById('btn-mic-toggle') as HTMLButtonElement;
    micBtn.disabled = !me.canPublicSpeak;
    micBtn.classList.toggle('is-locked', !me.canPublicSpeak);
    if (!me.canPublicSpeak) {
      micBtn.textContent = !mePub?.alive ? '👻 Mic Khóa' : '🔇 Mic Khóa';
      micBtn.className = 'comic-btn btn-sm btn-paper is-locked';
    } else if (voice.isMuted()) {
      micBtn.textContent = '🎙️ Mic Tắt';
      micBtn.className = 'comic-btn btn-sm btn-paper';
    }

    const emoteBtn = document.getElementById('btn-emote-toggle') as HTMLButtonElement;
    emoteBtn.disabled = !me.canEmote;
    emoteBtn.classList.toggle('is-locked', !me.canEmote);
    if (!me.canEmote) {
      document.getElementById('emote-popover')!.classList.add('hidden');
    }

    // Chat channel tabs visibility & input lock hint
    const isPackWolf = getRole(me.roleId).wakesWithPack;
    document.getElementById('tab-wolf-chat')!.classList.toggle('hidden', !isPackWolf);
    const canDeadChat = !mePub?.alive || ['medium', 'ghost_hunter', 'spirit_wolf'].includes(me.roleId);
    document.getElementById('tab-dead-chat')!.classList.toggle('hidden', !canDeadChat);

    const chatInp = document.getElementById('chat-input') as HTMLInputElement;
    const lockedOnPublic = activeChatChannel === 'public' && !me.canPublicChat;
    chatInp.disabled = lockedOnPublic;
    chatInp.placeholder = lockedOnPublic
      ? me.inputLockedReason || 'Kênh làng đang tạm khóa...'
      : activeChatChannel === 'wolf'
        ? '🐺 Thì thầm với Bầy Ma Sói...'
        : activeChatChannel === 'dead'
          ? '🕯️ Trò chuyện trong kênh Linh Hồn...'
          : 'Nói với vòng lửa trại...';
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

  renderHudVerdictStrip();
  renderHudActionStrip();
  renderChatMessages();
}

function renderHudVerdictStrip() {
  const strip = document.getElementById('hud-verdict-strip')!;
  const s = currentState;
  const trial = s?.trial;
  if (
    !s ||
    !trial ||
    (s.phase !== 'day_defense' && s.phase !== 'day_verdict' && s.phase !== 'last_words' && s.phase !== 'execution')
  ) {
    strip.classList.add('hidden');
    return;
  }

  const accused = s.players.find((p) => p.id === trial.accusedId);
  const accusedName = accused?.name || 'Bị Cáo';
  const isMeAccused = trial.accusedId === s.myPlayerId;
  const mePub = s.players.find((p) => p.id === s.myPlayerId);
  const canVoteVerdict = Boolean(mePub?.alive && !isMeAccused && s.phase === 'day_verdict' && s.me?.canPublicSpeak);

  strip.classList.remove('hidden');

  const stagePill = document.getElementById('verdict-stage-pill')!;
  const titleEl = document.getElementById('verdict-title')!;
  const subEl = document.getElementById('verdict-subtitle')!;
  const meterWrap = document.getElementById('verdict-meter-wrap')!;
  const meterFill = document.getElementById('verdict-meter-guilty') as HTMLElement;
  const meterLabel = document.getElementById('verdict-meter-label')!;
  const btnGuilty = document.getElementById('btn-verdict-guilty') as HTMLButtonElement;
  const btnInnocent = document.getElementById('btn-verdict-innocent') as HTMLButtonElement;
  const btnFinish = document.getElementById('btn-finish-defense') as HTMLButtonElement;

  if (s.phase === 'day_defense') {
    stagePill.className = 'faction-pill faction-neutral';
    stagePill.textContent = '🔦 BƯỚC 2: BIỆN HỘ';
    titleEl.textContent = isMeAccused ? 'Bạn đang đứng dưới ánh đèn biện hộ!' : `${accusedName} đang biện hộ`;
    subEl.textContent = isMeAccused
      ? 'Hãy dùng Mic hoặc Chat để thuyết phục cả làng bấm 👍 Tha Bổng cho bạn!'
      : `Cả làng giữ trật tự lắng nghe ${accusedName} trình bày trước khi biểu quyết Quá Bán (>50%).`;
    meterWrap.classList.add('hidden');
    btnGuilty.classList.add('hidden');
    btnInnocent.classList.add('hidden');
    btnFinish.classList.toggle('hidden', !isMeAccused);
    btnFinish.textContent = '⏭️ Xong Biện Hộ → Biểu Quyết';
  } else if (s.phase === 'day_verdict') {
    stagePill.className = 'faction-pill faction-werewolf';
    stagePill.textContent = '⚖️ BIỂU QUYẾT QUÁ BÁN (>50%)';
    titleEl.textContent = `Số phận của ${accusedName}`;
    subEl.textContent = isMeAccused
      ? 'Cả làng đang bỏ phiếu quyết định treo cổ hay tha bổng bạn...'
      : `Luật Quá Bán: cần ít nhất ${trial.requiredMajority}/${trial.totalVoterWeight} phiếu 👎 Treo Cổ (>50%). Hòa hoặc ≤50% sẽ Tha Bổng!`;

    const pct = trial.totalVoterWeight > 0 ? Math.min(100, (trial.guiltyWeight / trial.totalVoterWeight) * 100) : 0;
    meterWrap.classList.remove('hidden');
    meterFill.style.width = `${pct}%`;
    meterLabel.innerHTML = `<span>👎 Treo Cổ: <strong>${trial.guiltyWeight}</strong> / cần ≥${trial.requiredMajority}</span><span>👍 Tha Bổng: <strong>${trial.innocentWeight}</strong></span>`;

    btnGuilty.classList.toggle('hidden', !canVoteVerdict);
    btnInnocent.classList.toggle('hidden', !canVoteVerdict);
    btnGuilty.classList.toggle('is-picked', s.me?.verdictChoice === 'guilty');
    btnInnocent.classList.toggle('is-picked', s.me?.verdictChoice === 'innocent');
    btnFinish.classList.add('hidden');
  } else if (s.phase === 'last_words') {
    stagePill.className = 'faction-pill faction-werewolf';
    stagePill.textContent = '🗣️ DI NGÔN CUỐI CÙNG';
    titleEl.textContent = isMeAccused ? 'Lời trăn trối cuối cùng của bạn!' : `${accusedName} để lại Di ngôn`;
    subEl.textContent = isMeAccused
      ? 'Án treo cổ đã chốt! Hãy để lại lời nhắn cuối cùng cho ngôi làng trước khi lên giá treo cổ.'
      : `Cả làng im lặng lắng nghe lời cuối của ${accusedName}...`;
    meterWrap.classList.add('hidden');
    btnGuilty.classList.add('hidden');
    btnInnocent.classList.add('hidden');
    btnFinish.classList.toggle('hidden', !isMeAccused);
    btnFinish.textContent = '🪢 Xong Di Ngôn → Lên Đài';
  } else {
    // execution!
    stagePill.className = 'faction-pill faction-werewolf';
    stagePill.textContent = '🪢 HÀNH QUYẾT TREO CỔ';
    titleEl.textContent = `Giá treo cổ dựng lên cho ${accusedName}!`;
    subEl.textContent = 'Dây thừng đang siết chặt giữa vòng lửa trại...';
    meterWrap.classList.add('hidden');
    btnGuilty.classList.add('hidden');
    btnInnocent.classList.add('hidden');
    btnFinish.classList.add('hidden');
  }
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
  const isMayorHeir = s.phase === 'mayor_heir' && s.mayorHeirPickerId === s.myPlayerId;
  const showStrip = (s.phase === 'night' && me.canActNow && !me.eyesClosed) || isRevenge || isMayorHeir;

  if (!showStrip) {
    strip.classList.add('hidden');
    return;
  }

  strip.classList.remove('hidden');
  const def = getRole(me.roleId);
  const fm = FACTION_META[me.faction];

  const badge = document.getElementById('action-strip-role-badge')!;
  badge.className = `faction-pill ${isMayorHeir ? 'faction-villager' : fm.cssClass}`;
  badge.textContent = isMayorHeir ? '👑 TRAO VƯƠNG MIỆN' : `${fm.icon} ${def.name}`;

  document.getElementById('action-strip-prompt')!.textContent = me.submittedAction && s.phase === 'night'
    ? '✓ Đã xác nhận hành động đêm nay! Đang chờ các vai trò khác...'
    : me.actionPrompt;

  // Sub-modes buttons (Witch Heal/Poison, Fire Wolf Bite/Burn, Taoist 3 charms, etc.)
  const subEl = document.getElementById('action-submodes')!;
  const subModes = me.availableSubModes || [];
  if (subModes.length > 0 && !isRevenge && !isMayorHeir) {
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
  const needed = isRevenge || isMayorHeir ? 1 : activeSub ? activeSub.targetCount : def.targetCount;
  const allowSelf = activeSub?.canTargetSelf ?? def.canTargetSelf ?? false;

  const selfBtn = document.getElementById('btn-action-self') as HTMLButtonElement;
  selfBtn.classList.toggle('hidden', !allowSelf || needed === 0 || me.submittedAction || isRevenge || isMayorHeir);

  const targetNames = selectedNightTargets
    .map((id) => s.players.find((p) => p.id === id)?.name || '')
    .filter(Boolean);

  document.getElementById('action-target-summary')!.textContent = isRevenge
    ? 'Nhấp trực tiếp vào 1 người còn sống quanh lửa trại để nổ súng kéo theo!'
    : isMayorHeir
      ? 'Nhấp trực tiếp vào 1 người còn sống để trao lại vương miện (không giải thích lý do)!'
      : needed === 0
        ? 'Kỹ năng không cần chọn mục tiêu — bấm Xác Nhận để kích hoạt!'
        : targetNames.length > 0
          ? `Đã chọn (${targetNames.length}/${needed}): ${targetNames.join(', ')}`
          : `Nhấp trực tiếp vào ${needed} người chơi quanh đống lửa...`;

  const confirmBtn = document.getElementById('btn-action-confirm') as HTMLButtonElement;
  confirmBtn.classList.toggle('hidden', isRevenge || isMayorHeir);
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
    } else if (!p.alive && currentState.settings.hideDeadRoles) {
      badgeHtml = `<span class="world-badge-pill">❓ Ẩn Vai</span>`;
    } else if (isPartner) {
      badgeHtml = `<span class="world-badge-pill faction-werewolf">🐺 Đồng Đội</span>`;
    }

    let statusPill = '';
    if (currentState.trial?.accusedId === p.id) {
      if (currentState.phase === 'execution') {
        statusPill = `<span class="world-badge-pill faction-werewolf">🪢 Giá Treo</span>`;
      } else if (currentState.phase === 'day_defense' || currentState.phase === 'last_words') {
        statusPill = `<span class="world-badge-pill">🔦 Lên Đài</span>`;
      }
    } else if (currentState.phase === 'day_verdict' && p.verdictVote) {
      statusPill =
        p.verdictVote === 'guilty'
          ? `<span class="world-badge-pill faction-werewolf">👎 Treo Cổ</span>`
          : `<span class="world-badge-pill faction-villager">👍 Tha Bổng</span>`;
    } else if (currentState.phase === 'night' && p.sleeping && p.alive) {
      statusPill = `<span class="world-badge-pill">😴 Ngủ</span>`;
    }

    const voteBadge = p.voteCount > 0 ? `<span class="world-badge-pill faction-werewolf">${p.voteCount} phiếu</span>` : '';
    const waveHtml = p.speaking ? '<span class="voice-wave-dot"></span>' : '';

    const htmlKey = `${showBubble ? bubble!.text : ''}|${p.name}|${p.alive}|${p.speaking}|${isSelected}|${badgeHtml}|${statusPill}|${voteBadge}`;
    if (node.dataset.key !== htmlKey) {
      node.dataset.key = htmlKey;
      node.innerHTML = `
        ${showBubble ? `<div class="world-speech-bubble">${escapeHtml(bubble!.text)}</div>` : ''}
        <div class="world-nameplate ${!p.alive ? 'is-dead' : ''} ${p.speaking ? 'is-speaking' : ''} ${isSelected ? 'is-selected' : ''} ${isPartner ? 'is-partner' : ''}">
          ${waveHtml}
          <span>${p.seatIndex + 1}. ${escapeHtml(p.name)}</span>
          ${badgeHtml}
          ${statusPill}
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

function openRulesModal() {
  sound.playClick();
  elRulesModal.classList.remove('hidden');
}

function closeRulesModal() {
  elRulesModal.classList.add('hidden');
}

document.getElementById('btn-open-rules-title')!.addEventListener('click', openRulesModal);
document.getElementById('btn-lobby-rules')!.addEventListener('click', openRulesModal);
document.getElementById('btn-hud-rules')!.addEventListener('click', openRulesModal);
document.getElementById('btn-rules-close')!.addEventListener('click', closeRulesModal);
elRulesModal.addEventListener('click', (e) => {
  if (e.target === elRulesModal) closeRulesModal();
});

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

// Lobby Rule Toggles (Host editable, live synced)
const bindRuleToggle = (id: string, key: 'twoStepLynch' | 'allowLastWords' | 'hideDeadRoles' | 'ghostsWatchNight') => {
  const el = document.getElementById(id) as HTMLInputElement | null;
  if (!el) return;
  el.addEventListener('change', () => {
    socket.emit('update_settings', { [key]: el.checked });
    sound.playClick();
  });
};
bindRuleToggle('toggle-two-step-lynch', 'twoStepLynch');
bindRuleToggle('toggle-last-words', 'allowLastWords');
bindRuleToggle('toggle-hide-dead-roles', 'hideDeadRoles');
bindRuleToggle('toggle-ghosts-watch-night', 'ghostsWatchNight');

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

// 2-Step Trial Verdict & Defense buttons
document.getElementById('btn-verdict-guilty')!.addEventListener('click', () => {
  socket.emit('verdict_vote', { choice: 'guilty' });
  sound.playVerdictVote(true);
});
document.getElementById('btn-verdict-innocent')!.addEventListener('click', () => {
  socket.emit('verdict_vote', { choice: 'innocent' });
  sound.playVerdictVote(false);
});
document.getElementById('btn-finish-defense')!.addEventListener('click', () => {
  socket.emit('finish_defense');
  sound.playClick();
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

// Card Ceremony & Death Fate Card dismiss buttons
document.getElementById('btn-ceremony-dismiss')!.addEventListener('click', () => {
  sound.playCardFlip();
  hideRoleDealCeremony();
});
elCardCeremony.addEventListener('click', (e) => {
  if (e.target === elCardCeremony && elCardCeremony.classList.contains('is-flipped')) {
    sound.playCardFlip();
    hideRoleDealCeremony();
  }
});
document.getElementById('btn-death-overlay-close')!.addEventListener('click', () => {
  sound.playClick();
  hideDeathFateCards();
});

document.getElementById('btn-action-confirm')!.addEventListener('click', () => {
  if (!currentState?.me) return;
  const me = currentState.me;
  const targetNames = selectedNightTargets
    .map((id) => currentState!.players.find((p) => p.id === id)?.name || '')
    .filter(Boolean)
    .join(' & ');
  const subLabel = me.availableSubModes?.find((m) => m.id === selectedSubModeId)?.label;
  const flareText = targetNames
    ? `${subLabel ? `${subLabel} → ` : '✨ Tác động lên '}${targetNames}`
    : subLabel || '✨ Đã kích hoạt kỹ năng đêm!';

  scene.playLocalSkillCast(selectedNightTargets, me.roleId);
  showSkillCastFlare(me.displayRoleId, flareText);
  sound.playSkillCast(me.faction);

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
    showSkillCastFlare(currentState.me.displayRoleId, '⚡ Đã kích hoạt quyền năng ban ngày!');
    sound.playSkillCast(currentState.me.faction);
    socket.emit('day_ability', { text: customText });
  } else {
    dayAbilityPending = !dayAbilityPending;
    renderGameHud();
  }
});

document.getElementById('btn-mic-toggle')!.addEventListener('click', async () => {
  if (currentState?.me && !currentState.me.canPublicSpeak) return;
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
  if (currentState?.me && !currentState.me.canEmote) return;
  emotePop.classList.toggle('hidden');
  document.getElementById('chat-drawer')!.classList.add('hidden');
});

emotePop.querySelectorAll('button[data-emote]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (currentState?.me && !currentState.me.canEmote) return;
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
    const inp = document.getElementById('chat-input') as HTMLInputElement;
    if (!inp.disabled) inp.focus();
  }
});
document.getElementById('btn-chat-close')!.addEventListener('click', () => chatDrawer.classList.add('hidden'));

document.querySelectorAll('#chat-channel-tabs .ch-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    const ch = (tab as HTMLElement).dataset.channel as 'public' | 'wolf' | 'dead';
    setChatChannelUI(ch);
    renderGameHud();
  });
});

document.getElementById('chat-form')!.addEventListener('submit', (e) => {
  e.preventDefault();
  const inp = document.getElementById('chat-input') as HTMLInputElement;
  const text = inp.value.trim();
  if (!text) return;
  socket.emit('send_chat', { text, channel: activeChatChannel }, (res?: { ok: boolean; error?: string }) => {
    if (res && !res.ok && res.error) {
      inp.placeholder = res.error;
    }
  });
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
  if (e.code === 'Escape') {
    if (!elCardCeremony.classList.contains('hidden')) {
      hideRoleDealCeremony();
      return;
    }
    if (!elDeathOverlay.classList.contains('hidden')) {
      hideDeathFateCards();
      return;
    }
    if (!elRulesModal.classList.contains('hidden')) {
      closeRulesModal();
      return;
    }
  }
  if (!currentState || currentState.phase === 'lobby') return;

  if (e.code === 'KeyC' || e.code === 'Tab') {
    e.preventDefault();
    toggleCardPeek();
  } else if (e.code === 'KeyB') {
    if (codexModal.isOpen()) codexModal.close();
    else codexModal.open();
  } else if (e.code === 'KeyE') {
    if (currentState.me && !currentState.me.canEmote) return;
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
