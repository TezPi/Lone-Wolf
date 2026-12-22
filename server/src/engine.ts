import {
  AvatarConfig,
  ChatMessage,
  DeathCause,
  DiegeticEvent,
  DiegeticStatusType,
  EmoteType,
  Faction,
  GamePhase,
  GameStateSnapshot,
  HeldItemType,
  NightVictimSummary,
  PlayerPrivateState,
  PlayerPublicState,
  RoleDefinition,
  RoleSubMode,
  RoomSettings,
  TrialState,
  VerdictChoice,
  WinnerInfo,
} from '../../shared/types.js';
import { getRole, PRESET_DECKS, ROLES } from '../../shared/roles.js';

export interface NightSubmission {
  subMode?: string;
  targets: string[];
  message?: string;
}

export interface InternalPlayer {
  id: string;
  name: string;
  seatIndex: number;
  isBot: boolean;
  botPersonality?: 'logical' | 'chaotic' | 'cautious' | 'bold';
  isHost: boolean;
  alive: boolean;
  connected: boolean;
  avatar: AvatarConfig;

  // Live 3D state
  lookYaw: number;
  lookPitch: number;
  pointingAt: string | null;
  emote: EmoteType;
  speaking: boolean;
  speechLevel: number;
  heldItem: HeldItemType;

  // Role & alignment
  roleId: string;
  trueRoleId: string; // Used for Drunk before night 4
  faction: Faction;
  revealedRoleId: string | null;
  revealedFaction: Faction | null;
  publicBadge?: string;
  inheritedVoteWeight: number;

  // Game mechanics flags
  extraWolfLives: number;
  firstAttackShield: boolean;
  firstLynchShield: boolean;
  blessedImmortal: boolean;
  purifiedTonight: boolean;
  blessedAntiMagicTonight: boolean;
  frozenUntilRound: number;
  silencedUntilRound: number;
  jailedTonight: boolean;
  lockedTonight: boolean;
  sleepingTonight: boolean;
  hauntedTonight: boolean;
  hidingTonight: boolean;
  charmedNoVoteDay: number;
  manipulatedBy: string | null;
  poisonedDiesEndOfDay: number;
  fogShroudedUntilRound: number;
  abilityStripped: boolean;
  hasHealedSelfLastNight: boolean;
  actedLastNight: boolean;

  // Bonds & tracking
  loverId: string | null;
  idolId: string | null;
  shapeshiftTargetId: string | null;
  avengerTargetId: string | null;
  parasiteHostId: string | null;
  martyrTargetId: string | null;
  spareCardIds: string[];
  bountyTargetIds: string[];
  cursedIds: string[];
  dousedIds: string[];
  hypnotizedIds: string[];
  cultIds: string[];
  soulsCollected: number;
  relicsCollected: number;
  gamblerHits: number;
  conDisguiseRoleId: string | null;
  secretWill: string;
  usedAbilities: Set<string>;
  secretNotes: string[];

  // Current round actions & death metadata
  nightSubmission: NightSubmission | null;
  dayVoteTarget: string | null;
  verdictVote: VerdictChoice;
  hasUsedDayActionToday: boolean;
  deathCause: DeathCause;
  justDied: boolean;
}

export interface EngineCallbacks {
  onStateChanged: () => void;
  onDiegeticEvent: (evt: DiegeticEvent) => void;
  onPeerLook?: (playerId: string, yaw: number, pitch: number) => void;
  onPeerVoice?: (playerId: string, speaking: boolean, level: number) => void;
}

let msgCounter = 1;
let evtCounter = 1;

export class WerewolfEngine {
  public roomCode: string;
  public stateVersion = 1;
  public phase: GamePhase = 'lobby';
  public round = 0;
  public phaseEndsAt = 0;
  public phaseDurationMs = 0;
  public settings: RoomSettings;
  public players: InternalPlayer[] = [];
  public chat: ChatMessage[] = [];
  public winner: WinnerInfo | null = null;
  public announcement: GameStateSnapshot['announcement'] = null;
  public revengeShooterId: string | null = null;
  public trial: TrialState | null = null;
  public mayorHeirPickerId: string | null = null;
  public nightVictims: NightVictimSummary[] = [];

  // Match-level flags
  public villagePowersLost = false;
  public extraWolfKillsNextNight = 0;
  public stormActiveTonight = false;
  public moonVeilTonight = false;
  public fogActiveTonight = false;
  public bloodMoon = false;
  public jailTargetForTonight: string | null = null;
  public secondLynchPending = false;
  public lynchCancelledToday = false;
  public nightDiedThisRound: string[] = [];
  public anyDeathOccurred = false;

  // Chained death-interrupt queues (Hunter revenge & Mayor heir succession)
  private pendingMayorHeirs: { playerId: string; badge: string }[] = [];
  private pendingHunters: string[] = [];
  private pendingDawnDead: InternalPlayer[] = [];
  private afterInterruptStep: 'dawn' | 'day_discuss' | 'end_of_day' = 'end_of_day';
  private activeMayorHeirBadge = 'Thị Trưởng';

  private phaseTimer: ReturnType<typeof setTimeout> | null = null;
  private callbacks: EngineCallbacks;

  constructor(roomCode: string, callbacks: EngineCallbacks) {
    this.roomCode = roomCode;
    this.callbacks = callbacks;
    this.settings = {
      mapId: 'pine_forest',
      maxPlayers: 8,
      presetId: 'campfire_classic',
      customRoleIds: [],
      nightDurationSec: 28,
      dayDiscussDurationSec: 45,
      dayVoteDurationSec: 25,
      enableVoiceChat: true,
      hideDeadRoles: false,
      twoStepLynch: true,
      allowLastWords: true,
      ghostsWatchNight: true,
    };
  }

  public dispose() {
    if (this.phaseTimer) {
      clearTimeout(this.phaseTimer);
      this.phaseTimer = null;
    }
  }

  public addPlayer(
    id: string,
    name: string,
    avatar: AvatarConfig,
    isBot = false,
    botPersonality?: InternalPlayer['botPersonality']
  ): InternalPlayer | null {
    if (this.phase !== 'lobby') return null;
    if (this.players.length >= 12) return null;
    if (this.players.some((p) => p.id === id)) return null;

    const isHost = !isBot && this.players.filter((p) => !p.isBot).length === 0;
    const seatIndex = this.players.length;

    const p: InternalPlayer = {
      id,
      name,
      seatIndex,
      isBot,
      botPersonality,
      isHost,
      alive: true,
      connected: true,
      avatar,
      lookYaw: 0,
      lookPitch: 0,
      pointingAt: null,
      emote: 'none',
      speaking: false,
      speechLevel: 0,
      heldItem: 'none',
      roleId: 'villager',
      trueRoleId: 'villager',
      faction: 'villager',
      revealedRoleId: null,
      revealedFaction: null,
      inheritedVoteWeight: 0,
      extraWolfLives: 0,
      firstAttackShield: false,
      firstLynchShield: false,
      blessedImmortal: false,
      purifiedTonight: false,
      blessedAntiMagicTonight: false,
      frozenUntilRound: 0,
      silencedUntilRound: 0,
      jailedTonight: false,
      lockedTonight: false,
      sleepingTonight: false,
      hauntedTonight: false,
      hidingTonight: false,
      charmedNoVoteDay: 0,
      manipulatedBy: null,
      poisonedDiesEndOfDay: 0,
      fogShroudedUntilRound: 0,
      abilityStripped: false,
      hasHealedSelfLastNight: false,
      actedLastNight: false,
      loverId: null,
      idolId: null,
      shapeshiftTargetId: null,
      avengerTargetId: null,
      parasiteHostId: null,
      martyrTargetId: null,
      spareCardIds: [],
      bountyTargetIds: [],
      cursedIds: [],
      dousedIds: [],
      hypnotizedIds: [],
      cultIds: [],
      soulsCollected: 0,
      relicsCollected: 0,
      gamblerHits: 0,
      conDisguiseRoleId: null,
      secretWill: '',
      usedAbilities: new Set<string>(),
      secretNotes: [],
      nightSubmission: null,
      dayVoteTarget: null,
      verdictVote: null,
      hasUsedDayActionToday: false,
      deathCause: null,
      justDied: false,
    };

    this.players.push(p);
    this.reindexSeats();
    this.pushSystemChat(`${name} đã ngồi vào vòng lửa trại.`, 'info');
    return p;
  }

  public setPlayerConnected(playerId: string, connected: boolean) {
    const p = this.getPlayer(playerId);
    if (!p || p.connected === connected) return;
    p.connected = connected;
    this.callbacks.onStateChanged();
  }

  public emitPeerLook(playerId: string, yaw: number, pitch: number) {
    this.callbacks.onPeerLook?.(playerId, yaw, pitch);
  }

  public emitPeerVoice(playerId: string, speaking: boolean, level: number) {
    this.callbacks.onPeerVoice?.(playerId, speaking, level);
  }

  public removePlayer(id: string) {
    const idx = this.players.findIndex((p) => p.id === id);
    if (idx === -1) return;
    const removed = this.players[idx];
    if (this.phase === 'lobby') {
      this.players.splice(idx, 1);
      if (removed.isHost) {
        const nextHuman = this.players.find((p) => !p.isBot);
        if (nextHuman) nextHuman.isHost = true;
      }
      this.reindexSeats();
    } else {
      removed.connected = false;
    }
    this.callbacks.onStateChanged();
  }

  private reindexSeats() {
    this.players.forEach((p, idx) => {
      p.seatIndex = idx;
    });
  }

  public updateSettings(partial: Partial<RoomSettings>) {
    if (this.phase !== 'lobby') return;
    this.settings = { ...this.settings, ...partial };
    this.settings.maxPlayers = Math.max(4, Math.min(12, this.settings.maxPlayers));
    this.callbacks.onStateChanged();
  }

  public updateAvatar(playerId: string, avatar: AvatarConfig, name?: string) {
    const p = this.getPlayer(playerId);
    if (!p) return;
    p.avatar = { ...p.avatar, ...avatar };
    if (name && name.trim().length > 0) {
      p.name = name.trim().slice(0, 18);
    }
    this.callbacks.onStateChanged();
  }

  public getPlayer(id: string): InternalPlayer | undefined {
    return this.players.find((p) => p.id === id);
  }

  public pushChat(
    senderId: string | null,
    senderName: string,
    text: string,
    channel: ChatMessage['channel'] = 'public',
    highlight?: ChatMessage['highlight']
  ) {
    const clean = text.trim().slice(0, 260);
    if (!clean) return;
    this.chat.push({
      id: `m_${msgCounter++}`,
      senderId,
      senderName,
      text: clean,
      channel,
      timestamp: Date.now(),
      highlight,
    });
    if (this.chat.length > 100) {
      this.chat = this.chat.slice(-100);
    }
    this.callbacks.onStateChanged();
  }

  public pushSystemChat(text: string, highlight: ChatMessage['highlight'] = 'info') {
    this.pushChat(null, 'Quản Trò', text, 'system', highlight);
  }

  private emitDiegetic(evt: Omit<DiegeticEvent, 'id' | 'timestamp'>) {
    this.callbacks.onDiegeticEvent({
      ...evt,
      id: `e_${evtCounter++}`,
      timestamp: Date.now(),
    });
  }

  // =========================================================================
  // GAME START & ROLE ASSIGNMENT (ALL 118 ROLES SUPPORTED)
  // =========================================================================
  public startGame(): { ok: boolean; error?: string } {
    if (this.players.length < 4 || this.players.length > 12) {
      return { ok: false, error: 'Cần từ 4 đến 12 người chơi để bắt đầu ván Ma Sói!' };
    }

    const count = this.players.length;
    let roleIds: string[] = [];

    if (this.settings.presetId === 'custom' && this.settings.customRoleIds.length === count) {
      roleIds = [...this.settings.customRoleIds];
    } else {
      const preset = PRESET_DECKS.find((d) => d.id === this.settings.presetId) || PRESET_DECKS[0];
      roleIds = preset.getRolesForCount(count);
    }

    // Pad or trim safety
    while (roleIds.length < count) roleIds.push('villager');
    roleIds = roleIds.slice(0, count);

    // Shuffle roles
    const shuffled = [...roleIds].sort(() => Math.random() - 0.5);

    // Prepare spare cards pool for Thief (2 cards) / Actor (3 cards)
    const sparePool = ROLES.filter((r) => !shuffled.includes(r.id) && r.id !== 'twins' && r.id !== 'three_brothers')
      .sort(() => Math.random() - 0.5)
      .map((r) => r.id);

    // Reset match state
    this.round = 1;
    this.winner = null;
    this.villagePowersLost = false;
    this.extraWolfKillsNextNight = 0;
    this.stormActiveTonight = false;
    this.moonVeilTonight = false;
    this.fogActiveTonight = false;
    this.bloodMoon = false;
    this.jailTargetForTonight = null;
    this.secondLynchPending = false;
    this.lynchCancelledToday = false;
    this.revengeShooterId = null;
    this.trial = null;
    this.mayorHeirPickerId = null;
    this.nightVictims = [];
    this.pendingMayorHeirs = [];
    this.pendingHunters = [];
    this.pendingDawnDead = [];
    this.anyDeathOccurred = false;
    this.chat = [];

    this.players.forEach((p, idx) => {
      const rId = shuffled[idx];
      const def = getRole(rId);
      p.alive = true;
      p.pointingAt = null;
      p.emote = 'none';
      p.heldItem = 'none';
      p.roleId = rId;
      p.trueRoleId = rId;
      p.faction = def.faction;
      p.revealedRoleId = null;
      p.revealedFaction = null;
      p.publicBadge = undefined;
      p.inheritedVoteWeight = 0;
      p.extraWolfLives = rId === 'elder' ? 1 : 0;
      p.firstAttackShield = rId === 'knight' || rId === 'queen' || rId === 'giant_wolf';
      p.firstLynchShield = rId === 'giant_wolf';
      p.blessedImmortal = false;
      p.purifiedTonight = false;
      p.blessedAntiMagicTonight = false;
      p.frozenUntilRound = 0;
      p.silencedUntilRound = 0;
      p.jailedTonight = false;
      p.lockedTonight = false;
      p.sleepingTonight = false;
      p.hauntedTonight = false;
      p.hidingTonight = false;
      p.charmedNoVoteDay = 0;
      p.manipulatedBy = null;
      p.poisonedDiesEndOfDay = 0;
      p.fogShroudedUntilRound = 0;
      p.abilityStripped = false;
      p.hasHealedSelfLastNight = false;
      p.actedLastNight = false;
      p.loverId = null;
      p.idolId = null;
      p.shapeshiftTargetId = null;
      p.avengerTargetId = null;
      p.parasiteHostId = null;
      p.martyrTargetId = null;
      p.spareCardIds = [];
      p.bountyTargetIds = [];
      p.cursedIds = [];
      p.dousedIds = [];
      p.hypnotizedIds = [];
      p.cultIds = rId === 'cult_priest' ? [p.id] : [];
      p.soulsCollected = 0;
      p.relicsCollected = 0;
      p.gamblerHits = 0;
      p.conDisguiseRoleId = null;
      p.secretWill = `Tôi nghi ngờ có Ma Sói quanh đống lửa này!`;
      p.usedAbilities = new Set<string>();
      p.secretNotes = [];
      p.nightSubmission = null;
      p.dayVoteTarget = null;
      p.verdictVote = null;
      p.hasUsedDayActionToday = false;
      p.deathCause = null;
      p.justDied = false;

      if (rId === 'mayor') p.publicBadge = 'Thị Trưởng';
      if (rId === 'sheriff') p.publicBadge = 'Cảnh Sát Trưởng';
      if (rId === 'queen') p.publicBadge = 'Nữ Hoàng';

      if (rId === 'thief') {
        p.spareCardIds = sparePool.slice(0, 2);
      } else if (rId === 'actor') {
        p.spareCardIds = sparePool.slice(2, 5);
      } else if (rId === 'drunk') {
        // Assign a hidden secret role revealed on Night 4!
        const secretCandidates = ['seer', 'guard', 'hunter', 'witch', 'detective', 'doctor'];
        p.trueRoleId = secretCandidates[Math.floor(Math.random() * secretCandidates.length)];
        p.secretNotes.push('Bạn hơi chếnh choáng... 3 đêm đầu chưa nhớ rõ sức mạnh thật của mình.');
      }
    });

    // Assign secret starting knowledge (Masked Guardian, Bounty Hunter, Traitor/Fanatic, Twins, Brothers)
    const seer = this.players.find((p) => p.roleId === 'seer');
    for (const p of this.players) {
      if (p.roleId === 'masked_guardian' && seer) {
        p.secretNotes.push(`Bạn nhận ra ${seer.name} chính là Tiên Tri thật — hãy âm thầm bảo vệ họ!`);
      }
      if (p.roleId === 'bounty_hunter') {
        const others = this.players.filter((o) => o.id !== p.id).sort(() => Math.random() - 0.5);
        p.bountyTargetIds = others.slice(0, Math.min(3, others.length)).map((o) => o.id);
        const names = p.bountyTargetIds.map((id) => this.getPlayer(id)?.name || '').join(', ');
        p.secretNotes.push(`3 mục tiêu tiền thưởng bí mật của bạn: ${names}.`);
      }
      if (p.roleId === 'traitor' || p.roleId === 'fanatic') {
        const wolves = this.players.filter((o) => getRole(o.roleId).wakesWithPack);
        if (wolves.length > 0) {
          p.secretNotes.push(`Bầy Sói bạn phụng sự: ${wolves.map((w) => w.name).join(', ')}.`);
        }
      }
    }

    this.pushSystemChat(
      `🔥 Màn đêm buông xuống quanh đống lửa trại! ${count} người chơi đã rút lá bài số phận.`,
      'info'
    );

    this.enterPhase('role_reveal', 7800, {
      title: 'RÚT BÀI SỐ PHẬN',
      subtitle: 'Hãy giữ kín thân phận của bạn trước vòng lửa trại...',
      tone: 'night',
    });

    return { ok: true };
  }

  public returnToLobby() {
    this.dispose();
    this.phase = 'lobby';
    this.round = 0;
    this.winner = null;
    this.announcement = null;
    this.revengeShooterId = null;
    this.trial = null;
    this.mayorHeirPickerId = null;
    this.nightVictims = [];
    this.pendingMayorHeirs = [];
    this.pendingHunters = [];
    this.pendingDawnDead = [];
    this.stormActiveTonight = false;
    this.fogActiveTonight = false;
    this.bloodMoon = false;
    for (const p of this.players) {
      p.alive = true;
      p.pointingAt = null;
      p.heldItem = 'none';
      p.revealedRoleId = null;
      p.revealedFaction = null;
      p.publicBadge = undefined;
      p.inheritedVoteWeight = 0;
      p.dayVoteTarget = null;
      p.verdictVote = null;
      p.deathCause = null;
      p.justDied = false;
    }
    this.callbacks.onStateChanged();
  }

  private enterPhase(
    nextPhase: GamePhase,
    durationMs: number,
    announcement: GameStateSnapshot['announcement']
  ) {
    if (this.phaseTimer) {
      clearTimeout(this.phaseTimer);
      this.phaseTimer = null;
    }
    this.phase = nextPhase;
    this.phaseDurationMs = durationMs;
    this.phaseEndsAt = durationMs > 0 ? Date.now() + durationMs : 0;
    this.announcement = announcement;
    this.callbacks.onStateChanged();

    if (durationMs > 0) {
      this.phaseTimer = setTimeout(() => {
        this.onPhaseTimeout();
      }, durationMs);
    }
  }

  public forceSkipPhase(requesterId: string) {
    const p = this.getPlayer(requesterId);
    if (!p || !p.isHost) return;
    if (this.phase === 'lobby' || this.phase === 'game_over') return;
    this.onPhaseTimeout();
  }

  private onPhaseTimeout() {
    if (this.phaseTimer) {
      clearTimeout(this.phaseTimer);
      this.phaseTimer = null;
    }

    switch (this.phase) {
      case 'role_reveal':
        this.startNightPhase();
        break;
      case 'night':
        this.resolveNightPhase();
        break;
      case 'dawn':
        this.startDayDiscussPhase();
        break;
      case 'day_discuss':
        this.startDayVotePhase();
        break;
      case 'day_vote':
        this.resolveDayVotePhase();
        break;
      case 'day_defense':
        this.startDayVerdictPhase();
        break;
      case 'day_verdict':
        this.resolveDayVerdictPhase();
        break;
      case 'last_words':
        this.startExecutionPhase();
        break;
      case 'execution':
        this.finishExecutionPhase();
        break;
      case 'mayor_heir':
        this.finishMayorHeir(null);
        break;
      case 'hunter_revenge':
        this.finishHunterRevenge(null);
        break;
      default:
        break;
    }
  }

  // =========================================================================
  // NIGHT PHASE
  // =========================================================================
  private startNightPhase() {
    this.nightDiedThisRound = [];
    this.nightVictims = [];
    this.trial = null;
    this.stormActiveTonight = false;
    this.moonVeilTonight = false;
    this.fogActiveTonight = false;
    this.bloodMoon = this.extraWolfKillsNextNight > 0;
    this.phase = 'night';

    for (const p of this.players) {
      p.nightSubmission = null;
      p.pointingAt = null;
      p.dayVoteTarget = null;
      p.verdictVote = null;
      p.justDied = false;
      p.speaking = false;
      p.speechLevel = 0;
      p.emote = 'none';
      p.purifiedTonight = false;
      p.blessedAntiMagicTonight = false;
      p.jailedTonight = p.id === this.jailTargetForTonight;
      p.lockedTonight = false;
      p.sleepingTonight = false;
      p.hauntedTonight = false;
      p.hidingTonight = false;
      p.actedLastNight = false;

      // Drunk awakens on Night 4!
      if (p.alive && p.roleId === 'drunk' && this.round >= 4) {
        p.roleId = p.trueRoleId;
        const trueDef = getRole(p.roleId);
        p.faction = trueDef.faction;
        p.secretNotes.push(`Bạn đã tỉnh rượu! Vai trò thật của bạn là: ${trueDef.name}!`);
      }

      // Equip night item in 3D hand if player can act
      if (this.canPlayerActAtNight(p)) {
        p.heldItem = getRole(p.roleId).heldItem;
      } else {
        p.heldItem = 'none';
      }
    }
    this.jailTargetForTonight = null;

    this.emitDiegetic({ type: 'sleep_chime' });
    this.emitDiegetic({ type: 'wolf_howl' });
    this.pushSystemChat(
      `🌙 ĐÊM THỨ ${this.round} buông xuống. Cả làng nhắm mắt ngủ say, đặt tay cố định và giữ im lặng...`,
      'info'
    );

    this.enterPhase('night', this.settings.nightDurationSec * 1000, {
      title: `ĐÊM THỨ ${this.round}`,
      subtitle: this.bloodMoon
        ? 'Trăng Máu! Cả làng nhắm mắt — Bầy Sói nổi cơn thịnh nộ đêm nay...'
        : 'Cả làng nhắm mắt giữ im lặng. Các vai trò đêm hãy chọn mục tiêu.',
      tone: 'night',
    });
  }

  public canPlayerActAtNight(p: InternalPlayer): boolean {
    if (this.phase !== 'night') return false;
    // Dead Ghost Wolf can haunt!
    if (!p.alive) {
      return p.roleId === 'ghost_wolf';
    }
    if (p.jailedTonight || p.frozenUntilRound >= this.round || p.silencedUntilRound >= this.round) {
      return false;
    }
    if (p.abilityStripped && p.faction === 'villager') return false;
    if (this.villagePowersLost && p.faction === 'villager') return false;

    const def = getRole(p.roleId);
    if (def.actionTiming === 'none' || def.actionTiming === 'passive' || def.actionTiming === 'on_death') {
      return false;
    }
    if (def.actionTiming === 'each_day' || def.actionTiming === 'once_day') {
      return false;
    }
    if (def.actionTiming === 'night1' && this.round !== 1) return false;
    if (def.actionTiming === 'once_night' && p.usedAbilities.has('main')) return false;
    if (p.roleId === 'medium' || p.roleId === 'ghost_hunter' || p.roleId === 'greedy' || p.roleId === 'grave_robber' || p.roleId === 'con_artist') {
      // Needs at least 1 dead player to target
      return this.players.some((o) => !o.alive);
    }
    if (p.roleId === 'wanderer' && !this.anyDeathOccurred) return false;
    if (p.roleId === 'witch' && p.usedAbilities.has('heal') && p.usedAbilities.has('poison')) return false;
    if (p.roleId === 'alchemist' && p.usedAbilities.has('revive') && p.usedAbilities.has('silence')) return false;
    if (p.roleId === 'taoist' && p.usedAbilities.has('protect') && p.usedAbilities.has('ward') && p.usedAbilities.has('dispel')) return false;
    if (p.roleId === 'herbalist' && p.usedAbilities.has('heal') && p.usedAbilities.has('antidote') && p.usedAbilities.has('repel')) return false;
    return true;
  }

  public getAvailableSubModes(p: InternalPlayer): RoleSubMode[] | undefined {
    const def = getRole(p.roleId);
    if (!def.subModes) return undefined;

    return def.subModes
      .map((m) => {
        if (p.roleId === 'thief' && m.id.startsWith('spare_')) {
          const idx = Number(m.id.split('_')[1]);
          const cardId = p.spareCardIds[idx];
          if (cardId) {
            return { ...m, label: `Đổi sang: ${getRole(cardId).name}` };
          }
        }
        return m;
      })
      .filter((m) => {
        if (m.oncePerGame && p.usedAbilities.has(m.id)) return false;
        if (p.roleId === 'white_wolf' && m.id === 'betray_wolf' && this.round % 2 !== 0) return false;
        if (p.roleId === 'alchemist' && m.id === 'revive' && !this.players.some((o) => !o.alive)) return false;
        return true;
      });
  }

  public submitNightAction(playerId: string, submission: NightSubmission): { ok: boolean; error?: string } {
    const p = this.getPlayer(playerId);
    if (!p || !this.canPlayerActAtNight(p)) {
      return { ok: false, error: 'Bạn không thể thực hiện kỹ năng đêm này.' };
    }
    const def = getRole(p.roleId);
    const subModes = this.getAvailableSubModes(p);
    let activeMode: RoleSubMode | undefined;
    if (subModes && subModes.length > 0) {
      activeMode = subModes.find((m) => m.id === submission.subMode) || subModes[0];
    }

    const expectedCount = activeMode ? activeMode.targetCount : def.targetCount;
    const allowSelf = activeMode?.canTargetSelf ?? def.canTargetSelf ?? false;
    const allowDead = activeMode?.canTargetDead ?? def.canTargetDead ?? false;

    const cleanTargets = [...new Set(submission.targets)].filter((tid) => {
      const t = this.getPlayer(tid);
      if (!t) return false;
      if (!allowSelf && t.id === p.id) return false;
      if (allowDead) return !t.alive || (p.roleId === 'alchemist' && activeMode?.id !== 'revive' && t.alive);
      return t.alive;
    });

    if (expectedCount > 0 && cleanTargets.length < expectedCount) {
      return { ok: false, error: `Cần chọn đúng ${expectedCount} mục tiêu.` };
    }

    // Doctor cannot heal self 2 nights in a row
    if (p.roleId === 'doctor' && cleanTargets[0] === p.id && p.hasHealedSelfLastNight) {
      return { ok: false, error: 'Thầy Thuốc không thể tự cứu mình 2 đêm liên tiếp!' };
    }

    p.nightSubmission = {
      subMode: activeMode?.id,
      targets: cleanTargets.slice(0, expectedCount),
      message: submission.message?.trim().slice(0, 140),
    };
    p.pointingAt = cleanTargets[0] || null;
    if (activeMode?.item) p.heldItem = activeMode.item;

    // Check if ALL human players who can act have submitted (bots submit quickly too) -> fast-forward!
    this.checkEarlyNightFinish();
    this.callbacks.onStateChanged();
    return { ok: true };
  }

  private checkEarlyNightFinish() {
    if (this.phase !== 'night') return;
    const actors = this.players.filter((p) => this.canPlayerActAtNight(p));
    if (actors.length > 0 && actors.every((p) => p.nightSubmission !== null)) {
      if (this.phaseTimer) clearTimeout(this.phaseTimer);
      this.phaseTimer = setTimeout(() => this.resolveNightPhase(), 1200);
    }
  }

  // =========================================================================
  // RESOLVE NIGHT PHASE (ALL 118 ROLES INTERACTIONS)
  // =========================================================================
  private resolveNightPhase() {
    const protectedFromWolf = new Set<string>();
    const protectedFromAllNight = new Set<string>();
    const wolfProtectedIds = new Set<string>();
    const trappedHouses = new Map<string, InternalPlayer>(); // housePlayerId -> trapper/miner/forest_keeper
    const shrineBlessed = new Map<string, InternalPlayer>(); // housePlayerId -> shrine_keeper
    const tunnelLinks: [string, string][] = [];
    const auraDisguisedAsVillager = new Set<string>();
    const auraSwappedPairs: [string, string][] = [];
    const wolfBiteVotes = new Map<string, number>();
    let alphaTarget: string | null = null;
    let wolvesBlockedTonight = false;
    let storytellerShield = false;
    const nightKills: { targetId: string; source: 'wolf' | 'poison' | 'fire' | 'assassin' | 'hunter' | 'white_wolf' | 'peek'; attackerId?: string }[] = [];
    const wolfAttackers: InternalPlayer[] = [];

    // Helper: check if player can actually execute their submitted action
    const isBlocked = (p: InternalPlayer) => {
      if (!p.alive && p.roleId !== 'ghost_wolf') return true;
      if (p.jailedTonight || p.lockedTonight || p.sleepingTonight || p.hauntedTonight) return true;
      if (p.frozenUntilRound >= this.round || p.silencedUntilRound >= this.round) return true;
      if (this.stormActiveTonight && p.faction === 'villager') return true;
      return false;
    };

    // Sort actors by priority
    const actors = this.players
      .filter((p) => p.nightSubmission !== null)
      .sort((a, b) => getRole(a.roleId).priority - getRole(b.roleId).priority);

    // PASS 1: Setup / Swaps / Storms / Locks / Freezes (priority < 21)
    for (const p of actors) {
      const sub = p.nightSubmission!;
      const def = getRole(p.roleId);
      if (def.priority >= 21) continue;
      if (isBlocked(p)) continue;

      p.actedLastNight = true;

      if (p.roleId === 'thief' && sub.subMode?.startsWith('spare_')) {
        const idx = Number(sub.subMode.split('_')[1]);
        const newRole = p.spareCardIds[idx];
        if (newRole) {
          p.roleId = newRole;
          p.trueRoleId = newRole;
          p.faction = getRole(newRole).faction;
          p.usedAbilities.add(sub.subMode);
          p.secretNotes.push(`Bạn đã đánh tráo và trở thành ${getRole(newRole).name}!`);
        }
      } else if (p.roleId === 'cupid' && sub.targets.length === 2) {
        const [a, b] = sub.targets.map((id) => this.getPlayer(id));
        if (a && b) {
          a.loverId = b.id;
          b.loverId = a.id;
          a.secretNotes.push(`💘 Thần Tình Yêu đã se duyên bạn với ${b.name}! Nếu một người chết, người kia cũng chết theo.`);
          b.secretNotes.push(`💘 Thần Tình Yêu đã se duyên bạn với ${a.name}! Nếu một người chết, người kia cũng chết theo.`);
          this.emitDiegetic({ type: 'heart_link', fromPlayerId: a.id, targetPlayerId: b.id });
        }
      } else if (p.roleId === 'wild_child' && sub.targets[0]) {
        p.idolId = sub.targets[0];
        p.secretNotes.push(`Thần tượng của bạn là ${this.getPlayer(sub.targets[0])?.name}. Nếu họ chết, bạn hóa Sói!`);
      } else if (p.roleId === 'shapeshifter' && sub.targets[0]) {
        p.shapeshiftTargetId = sub.targets[0];
        p.secretNotes.push(`Bạn đã khóa mục tiêu biến hình: ${this.getPlayer(sub.targets[0])?.name}.`);
      } else if (p.roleId === 'avenger' && sub.targets[0]) {
        p.avengerTargetId = sub.targets[0];
        p.secretNotes.push(`Mục tiêu báo thù của bạn là ${this.getPlayer(sub.targets[0])?.name}.`);
      } else if (p.roleId === 'wanderer') {
        if (sub.subMode === 'join_villager') {
          p.faction = 'villager';
          p.usedAbilities.add('join_villager');
          p.secretNotes.push('Bạn đã quyết định gia nhập Phe Dân Làng!');
        } else if (sub.subMode === 'join_werewolf') {
          p.faction = 'werewolf';
          p.usedAbilities.add('join_werewolf');
          p.secretNotes.push('Bạn đã quyết định gia nhập Phe Ma Sói!');
        }
      } else if (p.roleId === 'storm_wolf' && sub.subMode === 'summon_storm') {
        this.stormActiveTonight = true;
        p.usedAbilities.add('summon_storm');
        this.emitDiegetic({ type: 'thunder_storm', fromPlayerId: p.id });
        this.pushSystemChat('⛈️ Sấm chớp rền vang! Một cơn Bão Đêm kỳ dị ập xuống vòng lửa trại!', 'danger');
      } else if (p.roleId === 'mystic_wolf' && sub.subMode === 'moon_veil') {
        this.moonVeilTonight = true;
        p.usedAbilities.add('moon_veil');
      } else if (p.roleId === 'gatekeeper' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t) {
          t.lockedTonight = true;
          protectedFromWolf.add(t.id);
        }
      } else if (p.roleId === 'snow_wolf' && sub.subMode === 'freeze' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t) {
          t.frozenUntilRound = this.round + 1;
          this.emitDiegetic({ type: 'frost_freeze', fromPlayerId: p.id, targetPlayerId: t.id });
          t.secretNotes.push('❄️ Bạn bị Sói Tuyết đóng băng và mất chức năng cho đến hết ngày/đêm sau!');
        }
      } else if (p.roleId === 'sleeper_flute' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t) {
          t.sleepingTonight = true;
          this.emitDiegetic({ type: 'flute_notes', fromPlayerId: p.id, targetPlayerId: t.id });
        }
      } else if (p.roleId === 'ghost_wolf' && !p.alive && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t) t.hauntedTonight = true;
      } else if (p.roleId === 'escapist') {
        p.hidingTonight = true;
        protectedFromAllNight.add(p.id);
        p.usedAbilities.add('main');
      } else if (p.roleId === 'alchemist' && sub.subMode === 'silence' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t) {
          t.silencedUntilRound = this.round + 1;
          p.usedAbilities.add('silence');
          this.emitDiegetic({ type: 'throw_potion', fromPlayerId: p.id, targetPlayerId: t.id, color: '#9B5DE5' });
        }
      } else if (p.roleId === 'witch_hunter' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t) {
          t.abilityStripped = true;
          p.usedAbilities.add('main');
          p.secretNotes.push(`Bạn đã phế truất phép thuật của ${t.name}!`);
          t.secretNotes.push('⚡ Phép thuật/chức năng của bạn đã bị Thợ Săn Phù Thủy phế truất!');
        }
      } else if (p.roleId === 'guide' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t) {
          t.abilityStripped = false;
          t.frozenUntilRound = 0;
          t.silencedUntilRound = 0;
          t.secretNotes.push('✨ Kẻ Dẫn Đường đã khôi phục năng lực cho bạn!');
        }
      } else if (p.roleId === 'wolf_mage' && sub.subMode === 'hide' && sub.targets[0]) {
        auraDisguisedAsVillager.add(sub.targets[0]);
      } else if (p.roleId === 'trickster_wolf' && sub.subMode === 'disguise' && sub.targets[0]) {
        auraDisguisedAsVillager.add(sub.targets[0]);
      } else if (p.roleId === 'illusionist' && sub.targets.length === 2) {
        auraSwappedPairs.push([sub.targets[0], sub.targets[1]]);
      } else if (p.roleId === 'mage') {
        if (sub.subMode === 'conceal' && sub.targets[0]) {
          auraDisguisedAsVillager.add(sub.targets[0]);
        } else if (sub.subMode === 'swap_temp' && sub.targets.length === 2) {
          auraSwappedPairs.push([sub.targets[0], sub.targets[1]]);
        }
      } else if (p.roleId === 'troublemaker' && sub.targets.length === 2) {
        const a = this.getPlayer(sub.targets[0]);
        const b = this.getPlayer(sub.targets[1]);
        if (a && b) {
          const tmpRole = a.roleId;
          const tmpFaction = a.faction;
          a.roleId = b.roleId;
          a.faction = b.faction;
          b.roleId = tmpRole;
          b.faction = tmpFaction;
          p.usedAbilities.add('main');
          a.secretNotes.push(`🎭 Vai trò của bạn đã bị Kẻ Gây Rối hoán đổi thành: ${getRole(a.roleId).name}!`);
          b.secretNotes.push(`🎭 Vai trò của bạn đã bị Kẻ Gây Rối hoán đổi thành: ${getRole(b.roleId).name}!`);
        }
      } else if (p.roleId === 'mad_doctor' && sub.targets.length === 2) {
        const a = this.getPlayer(sub.targets[0]);
        const b = this.getPlayer(sub.targets[1]);
        if (a && b) {
          const tmpSeat = a.seatIndex;
          a.seatIndex = b.seatIndex;
          b.seatIndex = tmpSeat;
          this.emitDiegetic({ type: 'throw_potion', fromPlayerId: p.id, targetPlayerId: a.id, color: '#00BBF9' });
          this.pushSystemChat(`🧪 Một vụ nổ thuốc bí ẩn khiến ${a.name} và ${b.name} bị hoán đổi vị trí ngồi!`, 'neutral');
        }
      } else if (p.roleId === 'parasite_wolf' && sub.subMode === 'parasitize' && sub.targets[0]) {
        p.parasiteHostId = sub.targets[0];
        p.usedAbilities.add('parasitize');
        p.secretNotes.push(`Bạn đã ký sinh thành công vào ${this.getPlayer(sub.targets[0])?.name}.`);
      }
    }

    // PASS 2: Protections, Blessings, Traps (priority 21..39)
    for (const p of actors) {
      const sub = p.nightSubmission!;
      const def = getRole(p.roleId);
      if (def.priority < 21 || def.priority >= 40) continue;
      if (isBlocked(p)) continue;

      p.actedLastNight = true;

      if (p.roleId === 'storyteller') {
        storytellerShield = true;
      } else if (p.roleId === 'blacksmith') {
        if (sub.subMode === 'block_wolves') {
          wolvesBlockedTonight = true;
          p.usedAbilities.add('block_wolves');
          this.pushSystemChat('⚒️ Bột bạc của Thợ Rèn rải quanh lửa trại đẩy lùi bầy Sói đêm nay!', 'success');
        } else if (sub.targets[0]) {
          protectedFromWolf.add(sub.targets[0]);
          this.emitDiegetic({ type: 'shield_glow', fromPlayerId: p.id, targetPlayerId: sub.targets[0] });
        }
      } else if (p.roleId === 'exorcist' || p.roleId === 'blesser') {
        const t = this.getPlayer(sub.targets[0]);
        if (t) {
          t.blessedAntiMagicTonight = true;
          this.emitDiegetic({ type: 'shield_glow', fromPlayerId: p.id, targetPlayerId: t.id });
        }
      } else if (p.roleId === 'white_witch' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t) {
          t.purifiedTonight = true;
          t.poisonedDiesEndOfDay = 0;
          this.emitDiegetic({ type: 'shield_glow', fromPlayerId: p.id, targetPlayerId: t.id });
        }
      } else if (p.roleId === 'taoist') {
        if (sub.subMode === 'protect' && sub.targets[0]) {
          protectedFromWolf.add(sub.targets[0]);
          p.usedAbilities.add('protect');
        } else if (sub.subMode === 'ward') {
          wolvesBlockedTonight = true;
          p.usedAbilities.add('ward');
        } else if (sub.subMode === 'dispel' && sub.targets[0]) {
          const t = this.getPlayer(sub.targets[0]);
          if (t) {
            t.purifiedTonight = true;
            t.blessedAntiMagicTonight = true;
          }
          p.usedAbilities.add('dispel');
        }
      } else if (p.roleId === 'cleric' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t) {
          t.blessedImmortal = true;
          p.usedAbilities.add('main');
          this.emitDiegetic({ type: 'shield_glow', fromPlayerId: p.id, targetPlayerId: t.id });
        }
      } else if (p.roleId === 'herbalist') {
        if (sub.subMode === 'heal' && sub.targets[0]) {
          protectedFromWolf.add(sub.targets[0]);
          p.usedAbilities.add('heal');
        } else if (sub.subMode === 'antidote' && sub.targets[0]) {
          const t = this.getPlayer(sub.targets[0]);
          if (t) {
            t.purifiedTonight = true;
            t.poisonedDiesEndOfDay = 0;
          }
          p.usedAbilities.add('antidote');
        } else if (sub.subMode === 'repel') {
          wolvesBlockedTonight = true;
          p.usedAbilities.add('repel');
        }
      } else if (p.roleId === 'guard' && sub.targets[0]) {
        if (!this.moonVeilTonight) {
          protectedFromWolf.add(sub.targets[0]);
          this.emitDiegetic({ type: 'shield_glow', fromPlayerId: p.id, targetPlayerId: sub.targets[0] });
        }
      } else if (p.roleId === 'doctor' && sub.targets[0]) {
        p.hasHealedSelfLastNight = sub.targets[0] === p.id;
        protectedFromWolf.add(sub.targets[0]);
        this.emitDiegetic({ type: 'throw_potion', fromPlayerId: p.id, targetPlayerId: sub.targets[0], color: '#2EAD5B' });
      } else if (p.roleId === 'merchant' && sub.targets[0]) {
        protectedFromWolf.add(sub.targets[0]);
        const t = this.getPlayer(sub.targets[0]);
        t?.secretNotes.push('🎁 Thương Gia đã trao cho bạn một lá bùa hộ mệnh trong đêm nay!');
      } else if (p.roleId === 'guardian_wolf' && sub.subMode === 'protect_wolf' && sub.targets[0]) {
        wolfProtectedIds.add(sub.targets[0]);
      } else if (p.roleId === 'martyr_wolf' && sub.subMode === 'guard_ally' && sub.targets[0]) {
        p.martyrTargetId = sub.targets[0];
        p.usedAbilities.add('guard_ally');
      } else if (p.roleId === 'tunneler' && sub.targets.length === 2) {
        tunnelLinks.push([sub.targets[0], sub.targets[1]]);
      } else if ((p.roleId === 'trapper' || p.roleId === 'miner' || p.roleId === 'forest_keeper') && sub.targets[0]) {
        trappedHouses.set(sub.targets[0], p);
        if (p.roleId === 'miner') p.usedAbilities.add('main');
      } else if (p.roleId === 'shrine_keeper' && sub.targets[0]) {
        shrineBlessed.set(sub.targets[0], p);
      } else if (p.roleId === 'actor' && sub.subMode === 'act_guard' && sub.targets[0]) {
        protectedFromWolf.add(sub.targets[0]);
      }
    }

    // PASS 3: Wolf Pack Attacks & Night Kills (priority 40..69)
    for (const p of actors) {
      const sub = p.nightSubmission!;
      const def = getRole(p.roleId);
      if (def.priority < 40 || def.priority >= 70) continue;
      if (isBlocked(p)) continue;

      p.actedLastNight = true;

      // Pack wolves voting to bite
      const isPackVote =
        def.wakesWithPack &&
        (!def.subModes || sub.subMode === 'pack_bite' || !sub.subMode);

      if (isPackVote && sub.targets[0]) {
        wolfAttackers.push(p);
        wolfBiteVotes.set(sub.targets[0], (wolfBiteVotes.get(sub.targets[0]) || 0) + 1);
        if (p.roleId === 'alpha_wolf') {
          alphaTarget = sub.targets[0];
        }
        if (p.roleId === 'fog_wolf') {
          this.fogActiveTonight = true;
        }
      }

      // Alpha Wolf infect
      if (p.roleId === 'alpha_wolf' && sub.subMode === 'infect' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t && !protectedFromWolf.has(t.id) && !t.jailedTonight && !t.blessedImmortal) {
          t.roleId = 'werewolf';
          t.faction = 'werewolf';
          p.usedAbilities.add('infect');
          t.secretNotes.push('🐺 Sói Đầu Đàn đã lây nhiễm bạn! Từ giờ bạn là Ma Sói!');
          p.secretNotes.push(`Bạn đã lây nhiễm thành công ${t.name} gia nhập bầy Sói!`);
        }
      }

      // White Wolf betray another wolf
      if (p.roleId === 'white_wolf' && sub.subMode === 'betray_wolf' && sub.targets[0]) {
        nightKills.push({ targetId: sub.targets[0], source: 'white_wolf', attackerId: p.id });
      }

      // Fire Wolf douse & burn (with oil slick & fire burst!)
      if (p.roleId === 'fire_wolf' && sub.subMode === 'douse_burn' && sub.targets[0]) {
        p.usedAbilities.add('douse_burn');
        p.dousedIds.push(sub.targets[0]);
        this.emitDiegetic({ type: 'douse_oil', fromPlayerId: p.id, targetPlayerId: sub.targets[0] });
        this.emitDiegetic({ type: 'fire_burst', fromPlayerId: p.id, targetPlayerId: sub.targets[0] });
        nightKills.push({ targetId: sub.targets[0], source: 'fire', attackerId: p.id });
      }

      // Venom Wolf delayed poison
      if (p.roleId === 'venom_wolf' && sub.subMode === 'venom_bite' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t && !t.purifiedTonight && !t.blessedAntiMagicTonight) {
          t.poisonedDiesEndOfDay = this.round;
          t.secretNotes.push('☠️ Bạn cảm thấy nọc độc ngấm dần... Hãy cẩn thận vào cuối ngày hôm nay!');
        }
      }

      // Night Hunter patrols
      if (p.roleId === 'night_hunter' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t && t.faction === 'werewolf') {
          this.emitDiegetic({ type: 'gunshot', fromPlayerId: p.id, targetPlayerId: t.id });
          nightKills.push({ targetId: t.id, source: 'hunter', attackerId: p.id });
          p.secretNotes.push(`🔫 Đi tuần đêm đụng độ Ma Sói ${t.name}! Bạn đã nổ súng!`);
        } else if (t) {
          p.secretNotes.push(`Bạn đi tuần qua nhà ${t.name} — không phát hiện dấu vết Ma Sói.`);
        }
      }

      // Assassin solo kill
      if (p.roleId === 'assassin' && sub.targets[0]) {
        nightKills.push({ targetId: sub.targets[0], source: 'assassin', attackerId: p.id });
      }

      // Poison Witch solo kill
      if (p.roleId === 'poison_witch' && sub.targets[0]) {
        this.emitDiegetic({ type: 'throw_potion', fromPlayerId: p.id, targetPlayerId: sub.targets[0], color: '#A3E635' });
        nightKills.push({ targetId: sub.targets[0], source: 'poison', attackerId: p.id });
      }

      // Soul Stealer attacks if has >= 1 soul absorbed
      if (p.roleId === 'soul_stealer' && sub.targets[0] && p.soulsCollected >= 1) {
        p.soulsCollected -= 1;
        nightKills.push({ targetId: sub.targets[0], source: 'assassin', attackerId: p.id });
      }

      // Witch heal / poison
      if (p.roleId === 'witch' && sub.targets[0]) {
        if (sub.subMode === 'heal') {
          protectedFromWolf.add(sub.targets[0]);
          p.usedAbilities.add('heal');
          this.emitDiegetic({ type: 'throw_potion', fromPlayerId: p.id, targetPlayerId: sub.targets[0], color: '#2EAD5B' });
        } else if (sub.subMode === 'poison') {
          p.usedAbilities.add('poison');
          this.emitDiegetic({ type: 'throw_potion', fromPlayerId: p.id, targetPlayerId: sub.targets[0], color: '#9B5DE5' });
          nightKills.push({ targetId: sub.targets[0], source: 'poison', attackerId: p.id });
        }
      }

      // Forest Spirit revive wolf-bitten target
      if (p.roleId === 'forest_spirit' && sub.targets[0]) {
        protectedFromWolf.add(sub.targets[0]);
        p.usedAbilities.add('main');
        this.emitDiegetic({ type: 'shield_glow', fromPlayerId: p.id, targetPlayerId: sub.targets[0] });
      }

      // Alchemist revive dead player
      if (p.roleId === 'alchemist' && sub.subMode === 'revive' && sub.targets[0]) {
        const dead = this.getPlayer(sub.targets[0]);
        if (dead && !dead.alive) {
          dead.alive = true;
          p.usedAbilities.add('revive');
          this.emitDiegetic({ type: 'throw_potion', fromPlayerId: p.id, targetPlayerId: dead.id, color: '#F5C542' });
          this.pushSystemChat(`✨ Phép màu giả kim! ${dead.name} đã được hồi sinh trở lại bên đống lửa!`, 'success');
        }
      }

      // Sea Wolf abyss charm
      if (p.roleId === 'sea_wolf' && sub.subMode === 'abyss_charm' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t && !t.blessedAntiMagicTonight && !storytellerShield) {
          t.charmedNoVoteDay = this.round;
          t.secretNotes.push('🌊 Tiếng gọi vực thẳm mê hoặc bạn — bạn mất quyền bỏ phiếu ngày hôm nay!');
        }
      }

      // Curser
      if (p.roleId === 'curser' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t && !t.purifiedTonight && !t.blessedAntiMagicTonight && !storytellerShield) {
          if (!p.cursedIds.includes(t.id)) p.cursedIds.push(t.id);
          this.emitDiegetic({ type: 'curse_cast', fromPlayerId: p.id, targetPlayerId: t.id });
        }
      }

      // Piper
      if (p.roleId === 'piper') {
        for (const tid of sub.targets) {
          const t = this.getPlayer(tid);
          if (t && !t.blessedAntiMagicTonight && !storytellerShield && !p.hypnotizedIds.includes(tid)) {
            p.hypnotizedIds.push(tid);
            t.secretNotes.push('🎵 Giai điệu thôi miên của Kẻ Thổi Sáo vang vọng trong đầu bạn...');
          }
        }
        this.emitDiegetic({ type: 'flute_notes', fromPlayerId: p.id, targetPlayerId: sub.targets[0] });
      }

      // Cult Priest
      if (p.roleId === 'cult_priest' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t && !t.blessedAntiMagicTonight && !storytellerShield && !p.cultIds.includes(t.id)) {
          p.cultIds.push(t.id);
          t.secretNotes.push('🕯️ Bạn đã bị thu phục gia nhập Giáo Phái của Thầy Tế!');
        }
      }

      // Manipulator
      if (p.roleId === 'manipulator' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t && t.roleId !== 'herald' && !t.blessedAntiMagicTonight && !storytellerShield) {
          t.manipulatedBy = p.id;
          t.secretNotes.push('🌀 Tâm trí bạn bị Kẻ Thao Túng chi phối lá phiếu ngày hôm nay...');
        }
      }
    }

    // Resolve Wolf Pack Bite target(s)
    if (!wolvesBlockedTonight && wolfBiteVotes.size > 0) {
      const sortedVotes = [...wolfBiteVotes.entries()].sort((a, b) => b[1] - a[1]);
      const killQuota = 1 + this.extraWolfKillsNextNight;
      this.extraWolfKillsNextNight = 0;

      const selectedTargets: string[] = [];
      if (alphaTarget) selectedTargets.push(alphaTarget);
      for (const [tid] of sortedVotes) {
        if (selectedTargets.length >= killQuota) break;
        if (!selectedTargets.includes(tid)) selectedTargets.push(tid);
      }

      let bellCancelled = false;
      for (const tid of selectedTargets) {
        if (bellCancelled) break;
        const victim = this.getPlayer(tid);
        if (!victim || !victim.alive) continue;

        // Check Bell Ringer!
        if (victim.roleId === 'bell_ringer') {
          bellCancelled = true;
          this.emitDiegetic({ type: 'bell_ring', fromPlayerId: victim.id });
          this.pushSystemChat('🔔 KENG KENG KENG! Người Kéo Chuông phát hiện bầy Sói và đánh thức cả làng!', 'success');
          break;
        }

        // Check Shrine Keeper detection
        const shrine = shrineBlessed.get(tid);
        if (shrine && wolfAttackers[0]) {
          shrine.secretNotes.push(`⛩️ Ngôi nhà của ${victim.name} phát sáng! Bạn phát hiện kẻ xấu ${wolfAttackers[0].name} tiến tới!`);
        }

        // Check Trapper / Miner / Forest Keeper traps!
        const trapOwner = trappedHouses.get(tid);
        if (trapOwner) {
          const leadWolf = wolfAttackers[0];
          if (trapOwner.roleId === 'trapper') {
            this.pushSystemChat('🪤 Tiếng bẫy thú sập vang lên trong đêm! Bầy Sói không thể tấn công nạn nhân!', 'success');
            continue;
          } else if (trapOwner.roleId === 'miner' && leadWolf) {
            this.pushSystemChat(`⛏️ Bẫy bạc của Thợ Mỏ kích hoạt! Một con Ma Sói đã bị trúng đòn bạc!`, 'success');
            nightKills.push({ targetId: leadWolf.id, source: 'hunter', attackerId: trapOwner.id });
            continue;
          } else if (trapOwner.roleId === 'forest_keeper' && leadWolf) {
            leadWolf.revealedFaction = 'werewolf';
            leadWolf.publicBadge = 'Dính Bẫy';
            this.pushSystemChat(`🌲 Bẫy của Kẻ Giữ Rừng đã làm bị thương và làm lộ mặt ${leadWolf.name}!`, 'success');
          }
        }

        // Check Tunneler mutual aid
        const linked = tunnelLinks.some(([a, b]) => (a === tid && this.getPlayer(b)?.alive) || (b === tid && this.getPlayer(a)?.alive));
        if (linked) {
          this.pushSystemChat('🕳️ Đường hầm bí mật đã giúp một người dân trốn thoát khỏi nanh vuốt Sói!', 'success');
          continue;
        }

        // Check Cursed Villager (Bán Sói) conversion!
        if (victim.roleId === 'cursed_villager' && !protectedFromWolf.has(tid) && !victim.jailedTonight) {
          victim.roleId = 'werewolf';
          victim.faction = 'werewolf';
          victim.secretNotes.push('🌕 Nanh vuốt Ma Sói đánh thức dòng máu trong bạn! Bạn đã biến thành Ma Sói!');
          continue;
        }

        nightKills.push({ targetId: tid, source: 'wolf', attackerId: wolfAttackers[0]?.id });
      }
    }

    // PASS 4: Investigations & Intel (priority 70..89)
    const goldenWolfAlive = this.players.some((pl) => pl.alive && pl.roleId === 'golden_wolf');

    const getApparentFaction = (target: InternalPlayer, viewerFaction: Faction): { faction: Faction; immune: boolean } => {
      if (viewerFaction === 'villager') {
        if (target.roleId === 'shadow_wolf' || target.roleId === 'recluse') {
          return { faction: 'villager', immune: target.roleId === 'shadow_wolf' };
        }
        if (this.moonVeilTonight && target.faction === 'werewolf') {
          return { faction: 'villager', immune: false };
        }
        if (goldenWolfAlive && target.faction === 'werewolf') {
          return { faction: 'villager', immune: false };
        }
        if (target.roleId === 'spy_wolf' || auraDisguisedAsVillager.has(target.id)) {
          return { faction: 'villager', immune: false };
        }
        if (target.roleId === 'skeptic') {
          return { faction: 'werewolf', immune: false };
        }
      }
      // Check Illusionist / Mage aura swap
      let apparent: Faction = target.faction;
      for (const [a, b] of auraSwappedPairs) {
        if (target.id === a) apparent = this.getPlayer(b)?.faction || apparent;
        else if (target.id === b) apparent = this.getPlayer(a)?.faction || apparent;
      }
      return { faction: apparent, immune: false };
    };

    for (const p of actors) {
      const sub = p.nightSubmission!;
      const def = getRole(p.roleId);
      if (def.priority < 70 || def.priority >= 90) continue;
      if (isBlocked(p)) continue;

      p.actedLastNight = true;

      if (p.roleId === 'seer' || (p.roleId === 'actor' && sub.subMode === 'act_seer')) {
        const t = this.getPlayer(sub.targets[0]);
        if (t) {
          if (t.roleId === 'mirror_wolf') {
            p.secretNotes.push(`🪞 Sói Phản Chiếu hất ngược phép soi! Hình ảnh bị nhiễu loạn thành chính bạn!`);
          } else {
            const res = getApparentFaction(t, 'villager');
            const label = res.faction === 'werewolf' ? 'PHE MA SÓI 🐺' : res.faction === 'neutral' ? 'PHE ĐỘC LẬP 🔷' : 'PHE DÂN LÀNG 🌿';
            p.secretNotes.push(`🔮 Quả cầu pha lê soi ${t.name}: ${label}${res.faction === 'villager' && t.roleId !== 'recluse' ? ` (${getRole(t.roleId).name})` : ''}`);
          }
        }
      } else if (p.roleId === 'fortune_teller' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t) {
          const res = getApparentFaction(t, 'villager');
          p.secretNotes.push(`✨ Bói bài về ${t.name}: Thuộc ${res.faction === 'werewolf' ? 'Phe Ma Sói' : 'Phe Người'}.`);
        }
      } else if (p.roleId === 'detective' && sub.targets.length === 2) {
        const a = this.getPlayer(sub.targets[0]);
        const b = this.getPlayer(sub.targets[1]);
        if (a && b) {
          const fa = getApparentFaction(a, 'villager').faction;
          const fb = getApparentFaction(b, 'villager').faction;
          p.secretNotes.push(`🔍 Điều tra ${a.name} & ${b.name}: Họ ${fa === fb ? 'CÙNG PHE' : 'KHÁC PHE'}!`);
        }
      } else if (p.roleId === 'astrologer' && sub.targets.length === 3) {
        const targets = sub.targets.map((id) => this.getPlayer(id)).filter(Boolean) as InternalPlayer[];
        const wolfNum = targets.filter((t) => getApparentFaction(t, 'villager').faction === 'werewolf').length;
        p.secretNotes.push(`⭐ Chiêm tinh nhóm [${targets.map((t) => t.name).join(', ')}]: Có ${wolfNum} Ma Sói!`);
      } else if (p.roleId === 'falconer' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t) {
          const isW = getApparentFaction(t, 'villager').faction === 'werewolf';
          p.secretNotes.push(isW ? `🦅 Chim ưng kêu vang! ${t.name} tỏa ra mùi Ma Sói!` : `🦅 Chim ưng bay về yên ả từ nhà ${t.name}.`);
        }
      } else if ((p.roleId === 'medium' || p.roleId === 'ghost_hunter') && sub.targets[0]) {
        const dead = this.getPlayer(sub.targets[0]);
        if (dead && !dead.alive) {
          const deadRole = getRole(dead.roleId);
          p.secretNotes.push(`🕯️ Linh hồn ${dead.name} thì thầm: "Khi còn sống tôi là ${deadRole.name} (${deadRole.faction === 'werewolf' ? 'Ma Sói' : deadRole.faction === 'neutral' ? 'Độc Lập' : 'Dân Làng'})..."`);
        }
      } else if ((p.roleId === 'wolf_seer' || (p.roleId === 'wolf_mage' && sub.subMode === 'inspect')) && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t) {
          p.secretNotes.push(`👁️ Soi chức năng ${t.name}: Họ là ${getRole(t.roleId).name}!`);
        }
      } else if (p.roleId === 'scout_wolf' && sub.subMode === 'scout' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t) {
          const isDef = getRole(t.roleId).category === 'protect' || t.firstAttackShield;
          p.secretNotes.push(`🔎 Thăm dò ${t.name}: ${isDef ? 'CÓ chức năng bảo vệ/phòng thủ!' : 'Không có kỹ năng phòng thủ.'}`);
        }
      } else if (p.roleId === 'psychologist' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t) {
          const afflicted =
            this.players.some((o) => o.cursedIds.includes(t.id) || o.hypnotizedIds.includes(t.id) || o.cultIds.includes(t.id)) ||
            t.manipulatedBy !== null;
          p.secretNotes.push(`🧠 Kiểm tra tâm lý ${t.name}: ${afflicted ? 'CÓ dấu hiệu bị nguyền rủa / thôi miên / tà thuật!' : 'Tâm trí hoàn toàn trong sạch.'}`);
        }
      } else if (p.roleId === 'little_girl' && sub.subMode === 'peek') {
        const wolves = this.players.filter((o) => o.alive && getRole(o.roleId).wakesWithPack);
        if (wolves.length > 0) {
          if (Math.random() < 0.25) {
            p.secretNotes.push('😱 Ôi không! Bạn hé mắt nhìn trộm và bị bầy Sói phát hiện!');
            nightKills.push({ targetId: p.id, source: 'peek', attackerId: wolves[0].id });
          } else {
            const seen = wolves[Math.floor(Math.random() * wolves.length)];
            p.secretNotes.push(`👀 Bạn hé mắt nhìn trộm thấy bóng dáng ${seen.name} đang cử động trong đêm!`);
          }
        }
      } else if (p.roleId === 'secret_keeper' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t) {
          const isPlain = t.roleId === 'villager';
          p.secretNotes.push(`📜 Lắng nghe bí mật của ${t.name}: Họ ${isPlain ? 'chỉ là Dân Thường.' : 'sở hữu năng lực đặc biệt!'}`);
        }
      } else if ((p.roleId === 'night_watchman' || (p.roleId === 'actor' && sub.subMode === 'act_tracker')) && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t) {
          p.secretNotes.push(`🏮 Tuần đêm qua nhà ${t.name}: Đêm nay họ ${t.actedLastNight ? 'ĐÃ RA KHỎI NHÀ!' : 'ở yên trong nhà.'}`);
        }
      } else if (p.roleId === 'messenger') {
        const t = this.getPlayer(sub.targets[0]);
        const note = sub.message || (t ? `Một lá thư nặc danh cảnh báo hãy chú ý tới ${t.name}!` : 'Cả làng hãy cẩn thận đêm nay!');
        this.pushSystemChat(`📨 [Lời Nhắn Nặc Danh]: "${note}"`, 'info');
      } else if (p.roleId === 'postman' && sub.targets[0]) {
        const t = this.getPlayer(sub.targets[0]);
        if (t) {
          t.secretNotes.push(`✉️ Thư mật từ Người Đưa Thư: "${sub.message || 'Hãy tin tưởng trực giác của bạn sáng nay!'}"`);
        }
      } else if (p.roleId === 'greedy' && sub.targets[0]) {
        const dead = this.getPlayer(sub.targets[0]);
        if (dead && !dead.alive) {
          p.relicsCollected += 1;
          p.secretNotes.push(`💰 Bạn đã thu thập di vật từ ${dead.name} (${p.relicsCollected}/3 món)!`);
        }
      } else if (p.roleId === 'grave_robber' && sub.targets[0]) {
        const dead = this.getPlayer(sub.targets[0]);
        if (dead && !dead.alive && dead.roleId !== 'villager') {
          p.roleId = dead.roleId;
          p.faction = getRole(dead.roleId).faction;
          p.secretNotes.push(`⛏️ Bạn đã kế thừa năng lực ${getRole(dead.roleId).name} từ mộ của ${dead.name}!`);
        }
      } else if (p.roleId === 'con_artist' && sub.targets[0]) {
        const dead = this.getPlayer(sub.targets[0]);
        if (dead && !dead.alive) {
          p.conDisguiseRoleId = dead.roleId;
          p.secretNotes.push(`🎭 Bạn đang mạo danh thân phận ${getRole(dead.roleId).name} của ${dead.name}!`);
        }
      }
    }

    // PASS 5: Apply Night Kills (respecting shields, immortal, martyr, parasite)
    const deadTonight: InternalPlayer[] = [];
    for (const kill of nightKills) {
      let victim = this.getPlayer(kill.targetId);
      if (!victim || !victim.alive) continue;

      if (protectedFromAllNight.has(victim.id)) continue;
      if (kill.source === 'wolf') {
        if (protectedFromWolf.has(victim.id) || victim.jailedTonight || victim.blessedImmortal) continue;
        if (victim.extraWolfLives > 0) {
          victim.extraWolfLives -= 1;
          victim.secretNotes.push('🛡️ Già Làng vừa chống đỡ thành công 1 nhát cắn của Ma Sói!');
          continue;
        }
      }
      if (kill.source === 'poison' && victim.purifiedTonight) continue;
      if (kill.source !== 'wolf' && victim.roleId === 'immortal_wolf') continue;
      if ((kill.source === 'poison' || kill.source === 'hunter') && wolfProtectedIds.has(victim.id)) continue;

      if (victim.firstAttackShield) {
        victim.firstAttackShield = false;
        victim.secretNotes.push('🛡️ Giáp hộ thân / bảo hộ tự nhiên đã cứu bạn khỏi đòn tấn công đầu tiên!');
        continue;
      }

      // Martyr Wolf absorbs death for ally!
      const martyr = this.players.find((m) => m.alive && m.martyrTargetId === victim!.id);
      if (martyr) {
        martyr.martyrTargetId = null;
        victim = martyr;
      }

      // Parasite Wolf redirects death to host!
      if (victim.roleId === 'parasite_wolf' && victim.parasiteHostId) {
        const host = this.getPlayer(victim.parasiteHostId);
        if (host && host.alive) {
          victim.parasiteHostId = null;
          victim = host;
        }
      }

      if (victim.alive) {
        this.killPlayer(victim, 'night', kill.source === 'wolf' && this.fogActiveTonight);
        deadTonight.push(victim);
      }
    }

    // Gambler bet check!
    for (const p of this.players) {
      if (p.alive && p.roleId === 'gambler' && p.nightSubmission?.targets[0]) {
        const betId = p.nightSubmission.targets[0];
        if (deadTonight.some((d) => d.id === betId)) {
          p.gamblerHits += 1;
          p.secretNotes.push(`🎲 Cược TRÚNG! Bạn đã đoán đúng ${p.gamblerHits}/3 lần!`);
        } else {
          p.secretNotes.push(`🎲 Đêm qua cược trật (${p.gamblerHits}/3).`);
        }
      }
    }

    // Passive Night-End Intel: Sleepwalker & Bear Tamer!
    for (const p of this.players) {
      if (!p.alive || this.villagePowersLost) continue;
      if (p.roleId === 'sleepwalker') {
        const wakers = this.players.filter((o) => o.id !== p.id && o.actedLastNight);
        if (wakers.length > 0) {
          const picked = wakers[Math.floor(Math.random() * wakers.length)];
          p.secretNotes.push(`🌙 Khi đi mộng du, bạn thoáng thấy ${picked.name} thức giấc trong đêm qua!`);
        }
      }
      if (p.roleId === 'bear_tamer') {
        const aliveSorted = this.players.filter((o) => o.alive).sort((a, b) => a.seatIndex - b.seatIndex);
        const myIdx = aliveSorted.findIndex((o) => o.id === p.id);
        if (myIdx !== -1 && aliveSorted.length >= 2) {
          const left = aliveSorted[(myIdx - 1 + aliveSorted.length) % aliveSorted.length];
          const right = aliveSorted[(myIdx + 1) % aliveSorted.length];
          const wolfAdjacent = left.faction === 'werewolf' || right.faction === 'werewolf';
          if (wolfAdjacent) {
            this.emitDiegetic({ type: 'bear_growl', fromPlayerId: p.id });
            this.pushSystemChat('🐻 GRÀOOO! Con gấu của Người Nuôi Gấu gầm rú dữ dội — có Ma Sói ngồi ngay cạnh!', 'danger');
          }
        }
      }
    }

    if (this.fogActiveTonight) {
      this.emitDiegetic({ type: 'fog_roll' });
    }

    // Queue night victims for Dawn reveal & process any Hunter / Mayor interrupts first!
    this.pendingDawnDead = deadTonight;
    this.processDeathInterruptsOrContinue('dawn');
  }

  private formatDeadRoleSuffix(p: InternalPlayer): string {
    if (this.settings.hideDeadRoles || p.fogShroudedUntilRound > this.round) {
      return ' (Thân phận ẩn ❓)';
    }
    return ` (${getRole(p.roleId).name})`;
  }

  public getVoteWeight(p: InternalPlayer): number {
    return Math.max(getRole(p.roleId).voteWeight || 1, p.inheritedVoteWeight || 1);
  }

  private enterDawnPhase(deadTonight: InternalPlayer[]) {
    // Check winner right after night deaths
    if (this.checkVictory()) return;

    // Reveal previously fog-shrouded corpses (unless hideDeadRoles is active)
    for (const p of this.players) {
      if (!p.alive && p.fogShroudedUntilRound > 0 && p.fogShroudedUntilRound <= this.round) {
        p.fogShroudedUntilRound = 0;
        if (!this.settings.hideDeadRoles) {
          p.revealedRoleId = p.roleId;
          p.revealedFaction = p.faction;
          this.pushSystemChat(`🌫️ Sương mù tan dần — thân phận thật của ${p.name} lộ rõ: ${getRole(p.roleId).name}!`, 'info');
        }
      }
    }

    // Clear night items from 3D hands
    for (const p of this.players) {
      p.heldItem = 'none';
      p.pointingAt = null;
    }

    // Populate Dawn victim reveal list & trigger dramatic night death VFX!
    this.nightVictims = deadTonight.map((d) => ({
      playerId: d.id,
      name: d.name,
      roleId: d.revealedRoleId,
      faction: d.revealedFaction,
      cause: d.deathCause,
    }));
    for (const d of deadTonight) {
      if (d.deathCause === 'poison') {
        this.emitDiegetic({ type: 'poison_death', targetPlayerId: d.id });
      } else if (d.deathCause === 'heartbreak') {
        this.emitDiegetic({ type: 'heart_break', targetPlayerId: d.id });
      } else if (d.deathCause === 'curse') {
        this.emitDiegetic({ type: 'curse_cast', targetPlayerId: d.id });
      } else {
        this.emitDiegetic({ type: 'night_death_slash', targetPlayerId: d.id });
      }
      this.emitDiegetic({ type: 'soul_ascend', targetPlayerId: d.id });
    }

    const summary =
      deadTonight.length === 0
        ? 'Bình minh yên bình! Đêm qua không có ai thiệt mạng.'
        : `Đêm qua ${deadTonight.map((d) => `${d.name}${this.formatDeadRoleSuffix(d)}`).join(', ')} đã gục ngã quanh đống lửa!`;

    this.pushSystemChat(`☀️ BÌNH MINH NGÀY ${this.round}: ${summary}`, deadTonight.length > 0 ? 'danger' : 'success');

    this.enterPhase('dawn', deadTonight.length > 0 ? 6800 : 4800, {
      title: `BÌNH MINH NGÀY ${this.round}`,
      subtitle: summary,
      tone: deadTonight.length > 0 ? 'danger' : 'dawn',
    });
  }

  // =========================================================================
  // DAY DISCUSSION, NOMINATION & 2-STEP EXECUTION (AGROU + IRL RULES)
  // =========================================================================
  private startDayDiscussPhase() {
    this.secondLynchPending = false;
    this.lynchCancelledToday = false;
    this.trial = null;
    for (const p of this.players) {
      p.hasUsedDayActionToday = false;
      p.dayVoteTarget = null;
      p.verdictVote = null;
      p.pointingAt = null;
      p.justDied = false;
    }

    this.pushSystemChat(
      `🗣️ NGÀY THỨ ${this.round} — THẢO LUẬN: Hãy xoay camera quan sát biểu cảm, trao đổi qua voice/chat và tìm ra Ma Sói!`,
      'info'
    );

    this.enterPhase('day_discuss', this.settings.dayDiscussDurationSec * 1000, {
      title: `THẢO LUẬN NGÀY ${this.round}`,
      subtitle: 'Quan sát ánh mắt, chỉ tay nghi ngờ và tranh luận cùng mọi người!',
      tone: 'dawn',
    });
  }

  private startDayVotePhase() {
    this.trial = null;
    for (const p of this.players) {
      p.dayVoteTarget = null;
      p.verdictVote = null;
      p.pointingAt = null;
    }

    const twoStep = this.settings.twoStepLynch;
    this.pushSystemChat(
      twoStep
        ? `👉 BƯỚC 1 — ĐỀ CỬ LÊN ĐÀI: Nhìn vào kẻ tình nghi và nhấp chuột CHỈ TAY để đề cử người lên đài biện hộ!`
        : `👉 BỎ PHIẾU TREO CỔ: Nhìn thẳng vào kẻ bạn nghi ngờ và nhấp chuột để CHỈ TAY bỏ phiếu!`,
      'danger'
    );

    this.enterPhase('day_vote', this.settings.dayVoteDurationSec * 1000, {
      title: twoStep ? 'BƯỚC 1: ĐỀ CỬ LÊN ĐÀI' : 'CHỈ TAY BỎ PHIẾU',
      subtitle: twoStep
        ? 'Chỉ tay đề cử kẻ tình nghi nhiều phiếu nhất lên bục biện hộ!'
        : 'Nhìn vào kẻ tình nghi và bấm chuột để chỉ tay treo cổ!',
      tone: 'vote',
    });
  }

  public pointOrVote(playerId: string, targetId: string | null) {
    const p = this.getPlayer(playerId);
    if (!p || !p.alive) return;
    if (p.frozenUntilRound >= this.round) return;
    if (this.phase !== 'day_discuss' && this.phase !== 'day_vote') return;
    if (targetId && (!this.getPlayer(targetId) || !this.getPlayer(targetId)!.alive || targetId === p.id)) {
      return;
    }

    p.pointingAt = targetId;

    if (this.phase === 'day_vote') {
      if (p.charmedNoVoteDay === this.round) {
        p.pointingAt = null;
        return;
      }
      p.dayVoteTarget = targetId;

      // Early vote completion if everyone alive who can vote has voted
      const voters = this.players.filter(
        (pl) => pl.alive && pl.charmedNoVoteDay !== this.round && pl.frozenUntilRound < this.round
      );
      if (voters.length > 0 && voters.every((v) => v.dayVoteTarget !== null)) {
        if (this.phaseTimer) clearTimeout(this.phaseTimer);
        this.phaseTimer = setTimeout(() => this.resolveDayVotePhase(), 1400);
      }
    }

    this.callbacks.onStateChanged();
  }

  public triggerDayAbility(playerId: string, targetId?: string, text?: string): { ok: boolean; error?: string } {
    const p = this.getPlayer(playerId);
    if (!p || !p.alive) return { ok: false, error: 'Bạn đã bị loại.' };
    if (this.phase !== 'day_discuss' && this.phase !== 'day_vote') {
      return { ok: false, error: 'Chỉ dùng được vào ban ngày.' };
    }
    if (p.frozenUntilRound >= this.round || p.silencedUntilRound >= this.round) {
      return { ok: false, error: 'Bạn đang bị phong tỏa chức năng.' };
    }

    if (p.roleId === 'jailer' && targetId) {
      const t = this.getPlayer(targetId);
      if (!t || !t.alive || t.id === p.id) return { ok: false, error: 'Mục tiêu không hợp lệ.' };
      this.jailTargetForTonight = t.id;
      p.hasUsedDayActionToday = true;
      p.secretNotes.push(`🔒 Bạn đã chọn giam giữ ${t.name} vào đêm nay.`);
      this.callbacks.onStateChanged();
      return { ok: true };
    }

    if (p.roleId === 'exposer' && targetId && !p.usedAbilities.has('expose')) {
      const t = this.getPlayer(targetId);
      if (!t || !t.alive || t.id === p.id) return { ok: false, error: 'Mục tiêu không hợp lệ.' };
      p.usedAbilities.add('expose');
      const isWolf = t.faction === 'werewolf';
      t.revealedFaction = isWolf ? 'werewolf' : 'villager';
      t.publicBadge = isWolf ? 'PHE SÓI!' : 'PHE NGƯỜI';
      this.emitDiegetic({ type: 'reveal_flash', fromPlayerId: p.id, targetPlayerId: t.id });
      this.pushSystemChat(
        `🔎 KẺ VẠCH TRẦN chỉ thẳng vào ${t.name}! Quản Trò công bố: ${t.name} thuộc ${isWolf ? 'PHE MA SÓI 🐺' : 'PHE NGƯỜI 🌿'}!`,
        isWolf ? 'danger' : 'success'
      );
      this.callbacks.onStateChanged();
      return { ok: true };
    }

    if (p.roleId === 'assassin_wolf' && targetId && !p.usedAbilities.has('day_kill')) {
      const t = this.getPlayer(targetId);
      if (!t || !t.alive || t.id === p.id) return { ok: false, error: 'Mục tiêu không hợp lệ.' };
      p.usedAbilities.add('day_kill');
      this.emitDiegetic({ type: 'gunshot', fromPlayerId: p.id, targetPlayerId: t.id });
      this.killPlayer(t, 'day');
      this.pushSystemChat(
        `🗡️ ÁM SÁT GIỮA BAN NGÀY! ${t.name}${this.formatDeadRoleSuffix(t)} bất ngờ gục xuống ngay bên đống lửa!`,
        'danger'
      );
      this.processDeathInterruptsOrContinue('day_discuss');
      return { ok: true };
    }

    if (p.roleId === 'herald' && !p.usedAbilities.has('proclaim')) {
      p.usedAbilities.add('proclaim');
      const banner = text?.trim() || `${p.name} giương cuộn chiếu thư công khai khẳng định phe Dân sẽ chiến thắng!`;
      this.pushSystemChat(`📯 [TUYÊN BỐ CỦA SỨ GIẢ ${p.name}]: "${banner}"`, 'info');
      this.callbacks.onStateChanged();
      return { ok: true };
    }

    if (p.roleId === 'judge' && !p.usedAbilities.has('double_vote')) {
      p.usedAbilities.add('double_vote');
      this.secondLynchPending = true;
      this.emitDiegetic({ type: 'gavel_bang', fromPlayerId: p.id });
      this.pushSystemChat('⚖️ THẨM PHÁN gõ búa! Hôm nay ngôi làng sẽ tổ chức BỎ PHIẾU TREO CỔ LẦN HAI!', 'danger');
      this.callbacks.onStateChanged();
      return { ok: true };
    }

    if (p.roleId === 'peacemaker' && !p.usedAbilities.has('peace')) {
      p.usedAbilities.add('peace');
      this.lynchCancelledToday = true;
      this.pushSystemChat('🕊️ KẺ HÒA GIẢI can thiệp! Kết quả treo cổ hôm nay sẽ bị hủy bỏ để thảo luận thêm!', 'success');
      this.callbacks.onStateChanged();
      return { ok: true };
    }

    return { ok: false, error: 'Bạn không còn kỹ năng ban ngày khả dụng.' };
  }

  private resolveDayVotePhase() {
    this.emitDiegetic({ type: 'gavel_bang' });

    if (this.lynchCancelledToday) {
      this.lynchCancelledToday = false;
      this.pushSystemChat('🕊️ Lệnh hòa giải có hiệu lực — không ai bị treo cổ hôm nay!', 'success');
      this.endOfDayCleanupAndNextNight();
      return;
    }

    // Apply Manipulator forced votes
    for (const p of this.players) {
      if (p.alive && p.manipulatedBy) {
        const master = this.getPlayer(p.manipulatedBy);
        if (master && master.alive && master.dayVoteTarget && master.dayVoteTarget !== p.id) {
          p.dayVoteTarget = master.dayVoteTarget;
          p.pointingAt = master.dayVoteTarget;
        }
        p.manipulatedBy = null;
      }
    }

    // Tally weighted nomination votes
    const tally = new Map<string, number>();
    for (const p of this.players) {
      if (!p.alive || !p.dayVoteTarget || p.charmedNoVoteDay === this.round || p.frozenUntilRound >= this.round) continue;
      const weight = this.getVoteWeight(p);
      tally.set(p.dayVoteTarget, (tally.get(p.dayVoteTarget) || 0) + weight);
    }

    const sorted = [...tally.entries()].sort((a, b) => b[1] - a[1]);
    let nominee: InternalPlayer | null = null;

    if (sorted.length > 0) {
      const topScore = sorted[0][1];
      const tied = sorted.filter(([, score]) => score === topScore);
      if (tied.length === 1) {
        nominee = this.getPlayer(tied[0][0]) || null;
      } else {
        // Tie! Check Scapegoat (Kẻ Tội Đồ)
        const scapegoat = this.players.find((p) => p.alive && p.roleId === 'scapegoat');
        if (scapegoat) {
          nominee = scapegoat;
          this.pushSystemChat(`⚖️ Cả làng bất đồng ý kiến! Kẻ Tội Đồ ${scapegoat.name} phải đứng ra chịu tội thay!`, 'danger');
        } else {
          this.pushSystemChat('⚖️ Số phiếu đề cử hòa nhau! Không có ai lên đài hôm nay.', 'info');
        }
      }
    } else {
      this.pushSystemChat('⚖️ Cả làng bỏ phiếu trắng — không ai bị treo cổ.', 'info');
    }

    if (!nominee) {
      if (this.secondLynchPending) {
        this.secondLynchPending = false;
        this.startDayVotePhase();
        return;
      }
      this.endOfDayCleanupAndNextNight();
      return;
    }

    if (this.settings.twoStepLynch) {
      this.startDayDefensePhase(nominee);
    } else {
      this.startCondemnedSequence(nominee);
    }
  }

  private getEligibleVerdictVoters(accusedId: string): InternalPlayer[] {
    return this.players.filter(
      (p) => p.alive && p.id !== accusedId && p.charmedNoVoteDay !== this.round && p.frozenUntilRound < this.round
    );
  }

  private computeVerdictTotals(accusedId: string): {
    guiltyWeight: number;
    innocentWeight: number;
    totalVoterWeight: number;
    requiredMajority: number;
  } {
    const voters = this.getEligibleVerdictVoters(accusedId);
    let totalVoterWeight = 0;
    let guiltyWeight = 0;
    let innocentWeight = 0;
    for (const v of voters) {
      const w = this.getVoteWeight(v);
      totalVoterWeight += w;
      if (v.verdictVote === 'guilty') guiltyWeight += w;
      else if (v.verdictVote === 'innocent') innocentWeight += w;
    }
    const requiredMajority = Math.floor(totalVoterWeight / 2) + 1; // Strict > 50%!
    return { guiltyWeight, innocentWeight, totalVoterWeight, requiredMajority };
  }

  private startDayDefensePhase(accused: InternalPlayer) {
    for (const p of this.players) {
      p.verdictVote = null;
      p.pointingAt = p.id === accused.id ? null : accused.id;
    }
    const totals = this.computeVerdictTotals(accused.id);
    this.trial = {
      accusedId: accused.id,
      ...totals,
      stage: 'defense',
    };

    this.pushSystemChat(
      `🔦 BƯỚC 2 — BIỆN HỘ: ${accused.name} bị đưa lên đài! Cả làng giữ trật tự nghe ${accused.name} biện hộ trong 18 giây...`,
      'danger'
    );

    this.enterPhase('day_defense', 18000, {
      title: `BIỆN HỘ: ${accused.name.toUpperCase()}`,
      subtitle: 'Ánh đèn hướng vào bị cáo! Hãy nghe lời biện hộ trước khi biểu quyết quá bán.',
      tone: 'vote',
    });
  }

  public finishDefenseEarly(playerId: string) {
    if (!this.trial || this.trial.accusedId !== playerId) return;
    if (this.phase === 'day_defense') {
      this.startDayVerdictPhase();
    } else if (this.phase === 'last_words') {
      this.startExecutionPhase();
    }
  }

  private startDayVerdictPhase() {
    if (!this.trial) {
      this.endOfDayCleanupAndNextNight();
      return;
    }
    const accused = this.getPlayer(this.trial.accusedId);
    if (!accused || !accused.alive) {
      this.trial = null;
      this.endOfDayCleanupAndNextNight();
      return;
    }
    for (const p of this.players) {
      p.verdictVote = null;
    }
    const totals = this.computeVerdictTotals(accused.id);
    this.trial = {
      accusedId: accused.id,
      ...totals,
      stage: 'verdict',
    };

    this.pushSystemChat(
      `⚖️ CHỐT ÁN QUÁ BÁN (>50%): Bỏ phiếu 👎 TREO CỔ hoặc 👍 THA BỔNG cho ${accused.name}! (Cần tối thiểu ${totals.requiredMajority}/${totals.totalVoterWeight} phiếu Treo Cổ)`,
      'danger'
    );

    this.enterPhase('day_verdict', 15000, {
      title: `BIỂU QUYẾT: ${accused.name.toUpperCase()}`,
      subtitle: `Luật Quá Bán (>50%): Cần ≥ ${totals.requiredMajority}/${totals.totalVoterWeight} phiếu Treo Cổ!`,
      tone: 'vote',
    });
  }

  public submitVerdictVote(playerId: string, choice: 'guilty' | 'innocent') {
    if (this.phase !== 'day_verdict' || !this.trial) return;
    const p = this.getPlayer(playerId);
    if (!p || !p.alive || p.id === this.trial.accusedId) return;
    if (p.charmedNoVoteDay === this.round || p.frozenUntilRound >= this.round) return;

    p.verdictVote = choice;
    p.pointingAt = choice === 'guilty' ? this.trial.accusedId : null;
    this.emitDiegetic({
      type: choice === 'guilty' ? 'verdict_guilty' : 'verdict_innocent',
      fromPlayerId: p.id,
      targetPlayerId: this.trial.accusedId,
    });

    const totals = this.computeVerdictTotals(this.trial.accusedId);
    this.trial = { ...this.trial, ...totals };

    const voters = this.getEligibleVerdictVoters(this.trial.accusedId);
    if (voters.length > 0 && voters.every((v) => v.verdictVote !== null)) {
      if (this.phaseTimer) clearTimeout(this.phaseTimer);
      this.phaseTimer = setTimeout(() => this.resolveDayVerdictPhase(), 1200);
    }

    this.callbacks.onStateChanged();
  }

  private resolveDayVerdictPhase() {
    if (!this.trial) {
      this.endOfDayCleanupAndNextNight();
      return;
    }
    const accused = this.getPlayer(this.trial.accusedId);
    if (!accused || !accused.alive) {
      this.trial = null;
      this.endOfDayCleanupAndNextNight();
      return;
    }

    const totals = this.computeVerdictTotals(accused.id);
    const passed = totals.guiltyWeight >= totals.requiredMajority;
    this.trial = { ...this.trial, ...totals, verdictPassed: passed };
    this.emitDiegetic({ type: 'gavel_bang' });

    if (passed) {
      this.pushSystemChat(
        `⚖️ QUÁ BÁN! (${totals.guiltyWeight}/${totals.totalVoterWeight} phiếu Treo Cổ ≥ ${totals.requiredMajority}) — ${accused.name} bị kết án TREO CỔ!`,
        'danger'
      );
      this.startCondemnedSequence(accused);
    } else {
      this.pushSystemChat(
        `🕊️ THA BỔNG! (${totals.guiltyWeight} Treo Cổ / ${totals.innocentWeight} Tha Bổng — chưa quá bán ${totals.requiredMajority}) — ${accused.name} được trở về chỗ ngồi!`,
        'success'
      );
      this.trial = null;
      for (const p of this.players) {
        p.verdictVote = null;
        p.pointingAt = null;
      }
      if (this.secondLynchPending) {
        this.secondLynchPending = false;
        this.startDayVotePhase();
        return;
      }
      this.endOfDayCleanupAndNextNight();
    }
  }

  private startCondemnedSequence(condemned: InternalPlayer) {
    let target: InternalPlayer | null = condemned;

    // Giant Wolf survives first lynch!
    if (target.firstLynchShield) {
      target.firstLynchShield = false;
      this.pushSystemChat(
        `🐺 Lớp da cứng cáp giúp ${target.name} sống sót thần kỳ sau lần treo cổ đầu tiên!`,
        'danger'
      );
      this.trial = null;
      this.endOfDayCleanupAndNextNight();
      return;
    }

    // Parasite Wolf transfers lynch death to host!
    if (target.roleId === 'parasite_wolf' && target.parasiteHostId) {
      const host = this.getPlayer(target.parasiteHostId);
      if (host && host.alive) {
        target.parasiteHostId = null;
        this.pushSystemChat(`🪱 Ký sinh chuyển mệnh! ${host.name} bị kéo lên giá treo cổ thay thế!`, 'danger');
        target = host;
      }
    }

    const totals = this.computeVerdictTotals(target.id);
    this.trial = {
      accusedId: target.id,
      guiltyWeight: this.trial?.guiltyWeight ?? totals.requiredMajority,
      innocentWeight: this.trial?.innocentWeight ?? 0,
      totalVoterWeight: totals.totalVoterWeight,
      requiredMajority: totals.requiredMajority,
      stage: this.settings.allowLastWords ? 'last_words' : 'execution',
      verdictPassed: true,
    };

    if (this.settings.allowLastWords) {
      this.pushSystemChat(
        `🗣️ DI NGÔN CUỐI CÙNG: ${target.name} có 14 giây để lại lời nhắn cuối trước khi lên giá treo cổ...`,
        'danger'
      );
      this.enterPhase('last_words', 14000, {
        title: `DI NGÔN: ${target.name.toUpperCase()}`,
        subtitle: 'Cả làng im lặng lắng nghe lời trăn trối cuối cùng trước giờ hành quyết...',
        tone: 'danger',
      });
    } else {
      this.startExecutionPhase();
    }
  }

  private startExecutionPhase() {
    if (!this.trial) {
      this.endOfDayCleanupAndNextNight();
      return;
    }
    const condemned = this.getPlayer(this.trial.accusedId);
    if (!condemned || !condemned.alive) {
      this.trial = null;
      this.endOfDayCleanupAndNextNight();
      return;
    }

    this.trial = {
      ...this.trial,
      stage: 'execution',
      verdictPassed: true,
      executedRoleId: this.settings.hideDeadRoles ? null : condemned.roleId,
      executedFaction: this.settings.hideDeadRoles ? null : condemned.faction,
    };
    for (const p of this.players) {
      p.speaking = false;
      p.speechLevel = 0;
    }

    this.emitDiegetic({ type: 'gallows_hang', targetPlayerId: condemned.id });
    this.pushSystemChat(`🪢 Giá treo cổ được dựng lên! ${condemned.name} đang thi hành án treo cổ...`, 'danger');

    this.enterPhase('execution', 6800, {
      title: `HÀNH QUYẾT: ${condemned.name.toUpperCase()}`,
      subtitle: 'Dây thừng siết chặt — cửa sập chuẩn bị mở ra!',
      tone: 'danger',
    });
  }

  private finishExecutionPhase() {
    const condemned = this.trial ? this.getPlayer(this.trial.accusedId) : null;
    this.trial = null;
    for (const p of this.players) {
      p.verdictVote = null;
      p.pointingAt = null;
    }

    if (condemned && condemned.alive) {
      // Check Angel (Day 1 lynch instant win) & Fool (any Day lynch instant win)
      if (condemned.roleId === 'angel' && this.round === 1) {
        this.killPlayer(condemned, 'lynch');
        this.declareWinner({
          faction: 'neutral',
          title: 'THIÊN SỨ CHIẾN THẮNG!',
          subtitle: `${condemned.name} đã bị treo cổ ngay Ngày đầu tiên và thăng thiên thắng tuyệt đối!`,
          winnerIds: [condemned.id],
        });
        return;
      }
      if (condemned.roleId === 'fool') {
        this.killPlayer(condemned, 'lynch');
        this.declareWinner({
          faction: 'neutral',
          title: 'KẺ ĐIÊN CHIẾN THẮNG!',
          subtitle: `${condemned.name} đã đánh lừa thành công cả ngôi làng treo cổ mình!`,
          winnerIds: [condemned.id],
        });
        return;
      }

      this.killPlayer(condemned, 'lynch');
      this.pushSystemChat(
        `💀 Ngôi làng đã treo cổ ${condemned.name}${this.formatDeadRoleSuffix(condemned)}!`,
        'danger'
      );

      // Elder lynched -> village loses powers!
      if (condemned.roleId === 'elder') {
        this.villagePowersLost = true;
        this.pushSystemChat('💀 Cả làng đã treo cổ Già Làng! Lời nguyền giáng xuống khiến Phe Dân mất hết chức năng!', 'danger');
      }

      // Curser lynched -> all cursed players die too!
      if (condemned.roleId === 'curser' && condemned.cursedIds.length > 0) {
        const victims: string[] = [];
        for (const cid of condemned.cursedIds) {
          const c = this.getPlayer(cid);
          if (c && c.alive) {
            this.emitDiegetic({ type: 'curse_cast', fromPlayerId: condemned.id, targetPlayerId: c.id });
            this.emitDiegetic({ type: 'soul_ascend', targetPlayerId: c.id });
            this.killPlayer(c, 'curse');
            victims.push(c.name);
          }
        }
        if (victims.length > 0) {
          this.pushSystemChat(`🔮 Lời nguyền của Kẻ Nguyền Rủa bùng nổ! ${victims.join(', ')} chết theo!`, 'danger');
        }
      }
    }

    this.processDeathInterruptsOrContinue('end_of_day');
  }

  private endOfDayCleanupAndNextNight() {
    // Venom Wolf delayed deaths!
    for (const p of this.players) {
      if (p.alive && p.poisonedDiesEndOfDay === this.round) {
        p.poisonedDiesEndOfDay = 0;
        this.emitDiegetic({ type: 'poison_death', targetPlayerId: p.id });
        this.emitDiegetic({ type: 'soul_ascend', targetPlayerId: p.id });
        this.killPlayer(p, 'poison');
        this.pushSystemChat(
          `☠️ Nọc độc phát tác cuối ngày! ${p.name}${this.formatDeadRoleSuffix(p)} gục ngã bên đống lửa!`,
          'danger'
        );
      }
    }

    if (this.pendingHunters.length > 0 || this.pendingMayorHeirs.length > 0) {
      this.processDeathInterruptsOrContinue('end_of_day');
      return;
    }

    if (this.checkVictory()) return;

    this.round += 1;
    this.startNightPhase();
  }

  // =========================================================================
  // CHAINED DEATH INTERRUPTS (HUNTER REVENGE & MAYOR/SHERIFF HEIR)
  // =========================================================================
  private processDeathInterruptsOrContinue(nextStep: 'dawn' | 'day_discuss' | 'end_of_day') {
    this.afterInterruptStep = nextStep;
    const alive = this.players.filter((p) => p.alive);

    // 1. Hunter / Wolf Hunter revenge fires BEFORE victory check (can swing the game!)
    while (this.pendingHunters.length > 0) {
      const shooterId = this.pendingHunters.shift()!;
      const shooter = this.getPlayer(shooterId);
      if (shooter && alive.length > 0) {
        this.startHunterRevenge(shooter);
        return;
      }
    }

    if (this.checkVictory()) return;

    // 2. Dead Mayor / Sheriff chooses a living heir (silent succession — no explaining why!)
    while (this.pendingMayorHeirs.length > 0) {
      const entry = this.pendingMayorHeirs.shift()!;
      const picker = this.getPlayer(entry.playerId);
      if (picker && alive.length > 0) {
        this.startMayorHeirPhase(picker, entry.badge);
        return;
      }
    }

    // 3. Resume normal phase progression
    if (nextStep === 'dawn') {
      const deadList = this.pendingDawnDead;
      this.pendingDawnDead = [];
      this.enterDawnPhase(deadList);
    } else if (nextStep === 'day_discuss') {
      this.callbacks.onStateChanged();
    } else {
      if (this.secondLynchPending) {
        this.secondLynchPending = false;
        this.startDayVotePhase();
      } else {
        this.endOfDayCleanupAndNextNight();
      }
    }
  }

  private startHunterRevenge(shooter: InternalPlayer) {
    this.revengeShooterId = shooter.id;
    shooter.heldItem = 'musket';
    this.pushSystemChat(
      `🔫 ${shooter.name} (${getRole(shooter.roleId).name}) rút súng trong hơi thở cuối cùng! Hãy chọn 1 người kéo theo!`,
      'danger'
    );
    this.enterPhase('hunter_revenge', 15000, {
      title: 'PHÁT SÚNG CUỐI CÙNG',
      subtitle: `${shooter.name} đang giương súng chọn 1 mục tiêu kéo theo...`,
      tone: 'danger',
    });
  }

  public submitHunterShot(shooterId: string, targetId: string) {
    if (this.phase !== 'hunter_revenge' || this.revengeShooterId !== shooterId) return;
    this.finishHunterRevenge(targetId);
  }

  private finishHunterRevenge(targetId: string | null) {
    const shooter = this.revengeShooterId ? this.getPlayer(this.revengeShooterId) : null;
    this.revengeShooterId = null;
    if (shooter) shooter.heldItem = 'none';

    if (shooter && targetId) {
      const target = this.getPlayer(targetId);
      if (target && target.alive) {
        this.emitDiegetic({ type: 'gunshot', fromPlayerId: shooter.id, targetPlayerId: target.id });
        if (target.roleId === 'mirror_wolf') {
          this.pushSystemChat(`🪞 Sói Phản Chiếu bật ngược phát súng của ${shooter.name}! Viên đạn trượt vào hư không!`, 'danger');
        } else {
          this.killPlayer(target, 'hunter');
          this.pushSystemChat(
            `💥 ĐOÀNG! ${shooter.name} đã kéo theo ${target.name}${this.formatDeadRoleSuffix(target)} xuống mồ!`,
            'danger'
          );
        }
      }
    }

    this.processDeathInterruptsOrContinue(this.afterInterruptStep);
  }

  private startMayorHeirPhase(picker: InternalPlayer, badge: string) {
    this.mayorHeirPickerId = picker.id;
    this.activeMayorHeirBadge = badge;
    picker.heldItem = 'crown';
    this.pushSystemChat(
      `👑 ${picker.name} (${badge}) trước khi ra đi phải chỉ định 1 người còn sống kế thừa vương miện (không giải thích lý do)!`,
      'info'
    );
    this.enterPhase('mayor_heir', 12000, {
      title: `TRAO LẠI ${badge.toUpperCase()}`,
      subtitle: `${picker.name} đang chọn người kế nhiệm vương miện trong im lặng...`,
      tone: 'vote',
    });
  }

  public submitMayorHeir(pickerId: string, heirId: string) {
    if (this.phase !== 'mayor_heir' || this.mayorHeirPickerId !== pickerId) return;
    const heir = this.getPlayer(heirId);
    if (!heir || !heir.alive || heir.id === pickerId) return;
    this.finishMayorHeir(heir.id);
  }

  private finishMayorHeir(heirId: string | null) {
    const picker = this.mayorHeirPickerId ? this.getPlayer(this.mayorHeirPickerId) : null;
    const badge = this.activeMayorHeirBadge || 'Thị Trưởng';
    this.mayorHeirPickerId = null;
    if (picker) picker.heldItem = 'none';

    const aliveCandidates = this.players.filter((p) => p.alive && p.id !== picker?.id);
    const chosen = (heirId ? this.getPlayer(heirId) : null) || aliveCandidates[0] || null;

    if (chosen && chosen.alive) {
      chosen.publicBadge = badge;
      chosen.inheritedVoteWeight = Math.max(chosen.inheritedVoteWeight, 2);
      this.emitDiegetic({ type: 'crown_pass', fromPlayerId: picker?.id, targetPlayerId: chosen.id });
      this.pushSystemChat(
        `👑 ${picker?.name || 'Cựu lãnh đạo'} đã trao lại vương miện ${badge} cho ${chosen.name}!`,
        'info'
      );
    }

    this.processDeathInterruptsOrContinue(this.afterInterruptStep);
  }

  // =========================================================================
  // KILL CASCADE (Lovers, Wild Child, Shapeshifter, Avenger, Wolf Cub, Souls)
  // =========================================================================
  private killPlayer(victim: InternalPlayer, cause: DeathCause, shroudWithFog = false) {
    if (!victim.alive) return;
    victim.alive = false;
    victim.deathCause = cause;
    victim.justDied = true;
    victim.pointingAt = null;
    victim.dayVoteTarget = null;
    victim.verdictVote = null;
    victim.speaking = false;
    victim.speechLevel = 0;
    victim.emote = 'none';
    this.anyDeathOccurred = true;

    if (shroudWithFog) {
      victim.fogShroudedUntilRound = this.round + 1;
      victim.revealedRoleId = null;
      victim.revealedFaction = null;
    } else if (this.settings.hideDeadRoles) {
      // Hardcore IRL mystery rule: hide dead roles until Game Over (Medium can still inspect!)
      victim.revealedRoleId = null;
      victim.revealedFaction = null;
    } else {
      victim.revealedRoleId = victim.roleId;
      victim.revealedFaction = victim.faction;
    }

    // Queue Hunter / Wolf Hunter revenge shot
    if ((victim.roleId === 'hunter' || victim.roleId === 'wolf_hunter') && !this.pendingHunters.includes(victim.id)) {
      this.pendingHunters.push(victim.id);
    }

    // Queue Mayor / Sheriff silent crown succession
    const crownBadge =
      victim.publicBadge === 'Thị Trưởng' || victim.publicBadge === 'Cảnh Sát Trưởng'
        ? victim.publicBadge
        : victim.roleId === 'mayor'
          ? 'Thị Trưởng'
          : victim.roleId === 'sheriff'
            ? 'Cảnh Sát Trưởng'
            : null;
    if (crownBadge && !this.pendingMayorHeirs.some((e) => e.playerId === victim.id)) {
      this.pendingMayorHeirs.push({ playerId: victim.id, badge: crownBadge });
    }

    // Postman secret will
    if (victim.roleId === 'postman' && victim.secretWill) {
      this.pushSystemChat(`📜 Di chúc bí mật của Người Đưa Thư ${victim.name}: "${victim.secretWill}"`, 'info');
    }

    // Wolf Cub / Berserk Wolf rage!
    if (victim.roleId === 'wolf_cub') {
      this.extraWolfKillsNextNight += 1;
      this.pushSystemChat('🐺 Sói Con bị hạ gục! Đêm tiếp theo bầy Sói sẽ phẫn nộ cắn 2 người!', 'danger');
    }
    if (victim.faction === 'werewolf' && this.players.some((p) => p.alive && p.roleId === 'berserk_wolf')) {
      this.extraWolfKillsNextNight = Math.max(this.extraWolfKillsNextNight, 1);
    }

    // Soul Collectors (Reaper & Soul Stealer)
    for (const p of this.players) {
      if (!p.alive) continue;
      if (p.roleId === 'reaper' || p.roleId === 'soul_stealer') {
        p.soulsCollected += 1;
      }
      // Wild Child idol check
      if (p.roleId === 'wild_child' && p.idolId === victim.id) {
        p.roleId = 'werewolf';
        p.faction = 'werewolf';
        p.secretNotes.push(`🌕 Thần tượng ${victim.name} đã chết! Bạn hóa thành Ma Sói!`);
      }
      // Shapeshifter inherit
      if (p.roleId === 'shapeshifter' && p.shapeshiftTargetId === victim.id) {
        p.roleId = victim.roleId;
        p.faction = victim.faction;
        p.secretNotes.push(`🪞 Mục tiêu ${victim.name} đã chết! Bạn biến hình kế thừa vai trò ${getRole(victim.roleId).name}!`);
      }
    }

    // Avenger drags Wolf target down!
    if (victim.roleId === 'avenger' && victim.avengerTargetId) {
      const t = this.getPlayer(victim.avengerTargetId);
      if (t && t.alive && t.faction === 'werewolf') {
        this.pushSystemChat(`⚔️ Lời thề Kẻ Báo Thù ứng nghiệm! ${victim.name} kéo theo Ma Sói ${t.name} chết cùng!`, 'danger');
        this.killPlayer(t, 'avenger');
      }
    }

    // Cupid Lovers heartbreak!
    if (victim.loverId) {
      const lover = this.getPlayer(victim.loverId);
      if (lover && lover.alive) {
        this.pushSystemChat(`💔 Không chịu nổi nỗi đau mất ${victim.name}, người yêu ${lover.name} đã gục ngã theo!`, 'danger');
        if (this.phase !== 'night') {
          this.emitDiegetic({ type: 'heart_break', fromPlayerId: victim.id, targetPlayerId: lover.id });
          this.emitDiegetic({ type: 'soul_ascend', targetPlayerId: lover.id });
        }
        this.killPlayer(lover, 'heartbreak');
      }
    }
  }

  // =========================================================================
  // PERMISSIONS & STRICT RULE ENFORCEMENT (GHOST, NIGHT SILENCE, FROZEN LOCK)
  // =========================================================================
  public getPlayerPermissions(p: InternalPlayer): {
    eyesClosed: boolean;
    peekSlit: boolean;
    canPublicSpeak: boolean;
    canPublicChat: boolean;
    canRotateCamera: boolean;
    canEmote: boolean;
    canPoint: boolean;
    inputLockedReason: string | null;
  } {
    if (this.phase === 'lobby' || this.phase === 'game_over' || this.phase === 'role_reveal') {
      return {
        eyesClosed: false,
        peekSlit: false,
        canPublicSpeak: true,
        canPublicChat: true,
        canRotateCamera: true,
        canEmote: true,
        canPoint: false,
        inputLockedReason: null,
      };
    }

    // 1. Dead Ghost Isolation (Auto-mute, locked out of village chat, Dead Poker Face!)
    if (!p.alive) {
      const ghostWolfActing = this.phase === 'night' && p.roleId === 'ghost_wolf' && p.nightSubmission === null;
      const eyesClosed = this.phase === 'night' && !this.settings.ghostsWatchNight && !ghostWolfActing;
      return {
        eyesClosed,
        peekSlit: false,
        canPublicSpeak: false,
        canPublicChat: false,
        canRotateCamera: !eyesClosed,
        canEmote: false,
        canPoint: false,
        inputLockedReason: eyesClosed
          ? '👻 Chế độ Nghiêm Túc: Linh hồn nhắm mắt ban đêm • Chỉ dùng kênh 🕯️ Linh Hồn'
          : '👻 Bạn đã mất — Mic & Chat làng đã khóa (chỉ trao đổi ở kênh 🕯️ Linh Hồn)',
      };
    }

    // 2. Hard-Locked: Frozen by Snow Wolf or Jailed by Jailer!
    const isFrozen = p.frozenUntilRound >= this.round;
    const isJailedNow = this.phase === 'night' && p.jailedTonight;
    if (isFrozen || isJailedNow) {
      const eyesClosed = this.phase === 'night';
      return {
        eyesClosed,
        peekSlit: false,
        canPublicSpeak: false,
        canPublicChat: false,
        canRotateCamera: false,
        canEmote: false,
        canPoint: false,
        inputLockedReason: isJailedNow
          ? '🔒 Bạn đang bị Quản Ngục giam giữ (khóa góc nhìn, mic & kỹ năng)!'
          : '❄️ Bạn bị Sói Tuyết đóng băng (khóa mic, chat, xoay góc nhìn & bỏ phiếu)!',
      };
    }

    // 3. Night Phase Silence & Eyelids Shut
    if (this.phase === 'night') {
      const isPeeking = p.roleId === 'little_girl' && p.nightSubmission?.subMode === 'peek';
      const canAct = this.canPlayerActAtNight(p) && p.nightSubmission === null;
      const eyesClosed = !canAct && !isPeeking;
      const isWolf = getRole(p.roleId).wakesWithPack;
      return {
        eyesClosed,
        peekSlit: isPeeking,
        canPublicSpeak: false,
        canPublicChat: false,
        canRotateCamera: !eyesClosed,
        canEmote: false,
        canPoint: false,
        inputLockedReason: isWolf
          ? '🌙 Ban đêm giữ im lặng — chỉ trò chuyện trong kênh 🐺 Bầy Sói'
          : eyesClosed
            ? '😴 Đang nhắm mắt ngủ say — Mic & Chat công khai đã khóa'
            : '🌙 Đêm khuya giữ im lặng — hãy hoàn tất kỹ năng của bạn',
      };
    }

    // 4. Execution Animation Lock
    if (this.phase === 'execution') {
      return {
        eyesClosed: false,
        peekSlit: false,
        canPublicSpeak: false,
        canPublicChat: false,
        canRotateCamera: true,
        canEmote: false,
        canPoint: false,
        inputLockedReason: '🪢 Ngôi làng đang thi hành án treo cổ...',
      };
    }

    // 5. Spotlight Defense & Last Words (Accused has the stage!)
    if (this.phase === 'day_defense' || this.phase === 'last_words') {
      const isAccused = this.trial?.accusedId === p.id;
      if (isAccused) {
        return {
          eyesClosed: false,
          peekSlit: false,
          canPublicSpeak: true,
          canPublicChat: true,
          canRotateCamera: true,
          canEmote: true,
          canPoint: false,
          inputLockedReason: null,
        };
      }
      return {
        eyesClosed: false,
        peekSlit: false,
        canPublicSpeak: false,
        canPublicChat: false,
        canRotateCamera: true,
        canEmote: false,
        canPoint: false,
        inputLockedReason:
          this.phase === 'last_words'
            ? '🤫 Cả làng im lặng lắng nghe Di ngôn cuối cùng...'
            : '🔦 Cả làng giữ trật tự lắng nghe bị cáo biện hộ...',
      };
    }

    // 6. Silent Interrupts (Mayor Heir & Hunter Revenge)
    if (this.phase === 'mayor_heir' || this.phase === 'hunter_revenge') {
      return {
        eyesClosed: false,
        peekSlit: false,
        canPublicSpeak: false,
        canPublicChat: false,
        canRotateCamera: true,
        canEmote: false,
        canPoint: false,
        inputLockedReason:
          this.phase === 'mayor_heir'
            ? '👑 Thị Trưởng trao lại vương miện trong im lặng (không giải thích lý do)...'
            : '🔫 Thợ Săn đang ngắm phát súng cuối cùng...',
      };
    }

    // 7. Open Day Phases (Dawn, Discussion, Nomination Vote, Verdict Vote)
    return {
      eyesClosed: false,
      peekSlit: false,
      canPublicSpeak: true,
      canPublicChat: true,
      canRotateCamera: true,
      canEmote: true,
      canPoint: this.phase === 'day_discuss' || this.phase === 'day_vote',
      inputLockedReason: null,
    };
  }

  public canSendChatOnChannel(playerId: string, requestedChannel: 'public' | 'wolf' | 'dead'): { ok: boolean; channel: 'public' | 'wolf' | 'dead'; error?: string } {
    const p = this.getPlayer(playerId);
    if (!p) return { ok: false, channel: 'public', error: 'Không tìm thấy người chơi.' };

    if (this.phase === 'lobby' || this.phase === 'game_over') {
      return { ok: true, channel: 'public' };
    }

    // Dead players can ONLY speak in Ghost channel!
    if (!p.alive) {
      return { ok: true, channel: 'dead' };
    }

    const perms = this.getPlayerPermissions(p);

    // Pack wolves can whisper in Wolf channel at night (unless frozen/jailed)
    if (requestedChannel === 'wolf') {
      if (!getRole(p.roleId).wakesWithPack) {
        return { ok: false, channel: 'public', error: 'Bạn không thuộc Bầy Ma Sói.' };
      }
      if (p.frozenUntilRound >= this.round || (this.phase === 'night' && p.jailedTonight)) {
        return { ok: false, channel: 'wolf', error: perms.inputLockedReason || 'Bạn đang bị khóa.' };
      }
      return { ok: true, channel: 'wolf' };
    }

    // Medium / Ghost Hunter / Spirit Wolf may read/write Ghost channel
    if (requestedChannel === 'dead') {
      if (['medium', 'ghost_hunter', 'spirit_wolf'].includes(p.roleId)) {
        return { ok: true, channel: 'dead' };
      }
      return { ok: false, channel: 'public', error: 'Bạn không thể giao tiếp với linh hồn.' };
    }

    // Public village channel enforcement
    if (!perms.canPublicChat) {
      return { ok: false, channel: 'public', error: perms.inputLockedReason || 'Kênh làng đang tạm khóa.' };
    }
    return { ok: true, channel: 'public' };
  }

  // =========================================================================
  // VICTORY CONDITIONS (ALL FACTIONS & SOLO ROLES)
  // =========================================================================
  private checkVictory(): boolean {
    if (this.phase === 'game_over') return true;
    const alive = this.players.filter((p) => p.alive);

    // 1. Solo specific win conditions
    for (const p of alive) {
      if (p.roleId === 'piper') {
        const others = alive.filter((o) => o.id !== p.id);
        if (others.length > 0 && others.every((o) => p.hypnotizedIds.includes(o.id))) {
          this.declareWinner({
            faction: 'neutral',
            title: 'KẺ THỔI SÁO CHIẾN THẮNG!',
            subtitle: `${p.name} đã thôi miên toàn bộ người sống sót quanh đống lửa!`,
            winnerIds: [p.id],
          });
          return true;
        }
      }
      if (p.roleId === 'cult_priest') {
        if (alive.every((o) => p.cultIds.includes(o.id))) {
          this.declareWinner({
            faction: 'neutral',
            title: 'GIÁO PHÁI THẦY TẾ CHIẾN THẮNG!',
            subtitle: `${p.name} đã thu phục toàn bộ ngôi làng vào giáo phái!`,
            winnerIds: [p.id],
          });
          return true;
        }
      }
      if (p.roleId === 'gambler' && p.gamblerHits >= 3) {
        this.declareWinner({
          faction: 'neutral',
          title: 'KẺ ĐÁNH BẠC CHIẾN THẮNG!',
          subtitle: `${p.name} đã cược trúng 3 đêm liên tiếp và ôm trọn chiến thắng đơn độc!`,
          winnerIds: [p.id],
        });
        return true;
      }
      if (p.roleId === 'greedy' && p.relicsCollected >= 3) {
        this.declareWinner({
          faction: 'neutral',
          title: 'KẺ THAM LAM CHIẾN THẮNG!',
          subtitle: `${p.name} đã thu thập đủ 3 di vật và sống sót giành chiến thắng!`,
          winnerIds: [p.id],
        });
        return true;
      }
      if (p.roleId === 'reaper') {
        const needed = Math.max(3, Math.ceil(this.players.length / 2));
        if (p.soulsCollected >= needed) {
          this.declareWinner({
            faction: 'neutral',
            title: 'THẦN CHẾT CHIẾN THẮNG!',
            subtitle: `${p.name} đã gặt đủ ${p.soulsCollected} linh hồn và thống trị màn đêm!`,
            winnerIds: [p.id],
          });
          return true;
        }
      }
      if (p.roleId === 'bounty_hunter' && p.bountyTargetIds.length > 0) {
        if (p.bountyTargetIds.every((id) => !this.getPlayer(id)?.alive)) {
          this.declareWinner({
            faction: 'neutral',
            title: 'THỢ SĂN TIỀN THƯỞNG CHIẾN THẮNG!',
            subtitle: `${p.name} đã hoàn thành hợp đồng tiêu diệt cả 3 mục tiêu bí mật!`,
            winnerIds: [p.id],
          });
          return true;
        }
      }
    }

    // 2. Lovers win if only 2 alive and they are Lovers
    if (alive.length === 2 && alive[0].loverId === alive[1].id) {
      this.declareWinner({
        faction: 'neutral',
        title: 'CẶP ĐÔI CHIẾN THẮNG!',
        subtitle: `${alive[0].name} và ${alive[1].name} đã vượt qua mọi âm mưu để ở bên nhau tới cuối cùng!`,
        winnerIds: [alive[0].id, alive[1].id],
      });
      return true;
    }

    // 3. Last survivor solo killer (White Wolf, Assassin, Poison Witch, Soul Stealer, Con Artist)
    if (alive.length === 1 && alive[0].faction === 'neutral') {
      const solo = alive[0];
      this.declareWinner({
        faction: 'neutral',
        title: `${getRole(solo.roleId).name.toUpperCase()} CHIẾN THẮNG!`,
        subtitle: `${solo.name} là kẻ duy nhất còn trụ vững bên đống lửa tàn!`,
        winnerIds: [solo.id],
      });
      return true;
    }

    const aliveWolves = alive.filter((p) => p.faction === 'werewolf' && getRole(p.roleId).wakesWithPack);
    const aliveWhiteWolf = alive.filter((p) => p.roleId === 'white_wolf');
    const aliveSoloKillers = alive.filter((p) => ['assassin', 'poison_witch', 'white_wolf'].includes(p.roleId));
    const aliveNonWolves = alive.filter((p) => p.faction !== 'werewolf');

    // 4. Villagers win when all wolves & solo killers are gone
    if (aliveWolves.length === 0 && aliveSoloKillers.length === 0) {
      this.declareWinner({
        faction: 'villager',
        title: 'PHE DÂN LÀNG CHIẾN THẮNG!',
        subtitle: 'Ngọn lửa trại lại cháy ấm áp — mọi mối họa bóng đêm đã bị quét sạch!',
        winnerIds: this.players.filter((p) => p.faction === 'villager').map((p) => p.id),
      });
      return true;
    }

    // 5. Werewolves win when pack wolves >= non-wolves and no White Wolf / Solo killer contesting
    if (aliveWolves.length > 0 && aliveSoloKillers.length === 0 && aliveWhiteWolf.length === 0 && aliveWolves.length >= aliveNonWolves.length) {
      this.declareWinner({
        faction: 'werewolf',
        title: 'PHE MA SÓI CHIẾN THẮNG!',
        subtitle: 'Bầy Ma Sói đã áp đảo hoàn toàn ngôi làng trong màn đêm!',
        winnerIds: this.players.filter((p) => p.faction === 'werewolf').map((p) => p.id),
      });
      return true;
    }

    if (alive.length === 0) {
      this.declareWinner({
        faction: 'neutral',
        title: 'KHÔNG CÒN AI SỐNG SÓT',
        subtitle: 'Đống lửa trại dần tắt trong màn đêm tĩnh mịch...',
        winnerIds: [],
      });
      return true;
    }

    return false;
  }

  private declareWinner(info: WinnerInfo) {
    this.winner = info;
    this.trial = null;
    this.mayorHeirPickerId = null;
    this.revengeShooterId = null;
    // Reveal all roles on game over!
    for (const p of this.players) {
      p.revealedRoleId = p.roleId;
      p.revealedFaction = p.faction;
    }
    this.pushSystemChat(`🏆 ${info.title} — ${info.subtitle}`, 'success');
    this.enterPhase('game_over', 0, {
      title: info.title,
      subtitle: info.subtitle,
      tone: 'victory',
    });
  }

  // =========================================================================
  // SNAPSHOT GENERATION WITH DIEGETIC CUE & ANTI-CHEAT VISIBILITY FILTERING
  // =========================================================================
  public getSnapshotFor(viewerId: string): GameStateSnapshot {
    const viewer = this.getPlayer(viewerId) || null;
    const viewerPerms = viewer ? this.getPlayerPermissions(viewer) : null;
    const viewerIsPackWolf = Boolean(viewer && viewer.alive && getRole(viewer.roleId).wakesWithPack);
    const viewerIsWatchingGhost = Boolean(viewer && !viewer.alive && this.settings.ghostsWatchNight);
    const viewerIsPeekingGirl = Boolean(viewerPerms?.peekSlit);

    // Count votes for live diegetic tally beads
    const voteCounts = new Map<string, number>();
    if (this.phase === 'day_vote') {
      for (const p of this.players) {
        if (p.alive && p.dayVoteTarget && p.charmedNoVoteDay !== this.round && p.frozenUntilRound < this.round) {
          const w = this.getVoteWeight(p);
          voteCounts.set(p.dayVoteTarget, (voteCounts.get(p.dayVoteTarget) || 0) + w);
        }
      }
    }

    const publicPlayers: PlayerPublicState[] = this.players.map((p) => {
      const visibleStatuses: DiegeticStatusType[] = [];

      // Publicly visible 3D diegetic indicators
      if (
        p.publicBadge === 'Thị Trưởng' ||
        p.publicBadge === 'Cảnh Sát Trưởng' ||
        p.publicBadge === 'Nữ Hoàng'
      ) {
        visibleStatuses.push('crown');
      }
      if (p.frozenUntilRound >= this.round && p.alive) visibleStatuses.push('frost');
      if (p.jailedTonight || p.lockedTonight) visibleStatuses.push('jail');
      if (p.sleepingTonight) visibleStatuses.push('sleep');
      if (p.poisonedDiesEndOfDay === this.round && p.alive) visibleStatuses.push('poison');
      if (p.fogShroudedUntilRound > this.round && !p.alive) visibleStatuses.push('fog');
      if (p.publicBadge === 'Dính Bẫy') visibleStatuses.push('trap');

      // Role-specific diegetic indicators visible to the right viewer!
      if (viewer) {
        // Medium / Ghost Hunter / Spirit Wolf sees floating candle above dead spirits!
        if (!p.alive && (viewer.roleId === 'medium' || viewer.roleId === 'ghost_hunter' || viewer.roleId === 'spirit_wolf')) {
          visibleStatuses.push('candle');
        }
        // Pyromaniac / Fire Wolf (and pack wolves) see glossy oil slick on targeted/doused players!
        const dousedByViewer = this.players.some(
          (o) =>
            o.dousedIds.includes(p.id) &&
            (o.id === viewer.id || (viewer.faction === 'werewolf' && getRole(viewer.roleId).wakesWithPack))
        );
        if (dousedByViewer) visibleStatuses.push('oil');

        // Curser sees glowing purple runes on cursed players!
        if (viewer.cursedIds.includes(p.id)) visibleStatuses.push('curse');

        // Lovers see floating rose hearts on each other (no role reveal, no night chat!)
        if (viewer.loverId === p.id || (viewer.id === p.id && viewer.loverId)) {
          visibleStatuses.push('heart');
        }

        // Piper sees music notes on hypnotized players (and hypnotized player sees on self)
        const isHypno = this.players.some(
          (o) => o.roleId === 'piper' && o.hypnotizedIds.includes(p.id) && (o.id === viewer.id || p.id === viewer.id)
        );
        if (isHypno) visibleStatuses.push('music');

        // Cult Priest & cultists see cult symbol
        const cultLeader = this.players.find((o) => o.roleId === 'cult_priest');
        if (cultLeader && cultLeader.cultIds.includes(viewer.id) && cultLeader.cultIds.includes(p.id)) {
          visibleStatuses.push('cult');
        }

        // Protector sees shield on their target
        if (viewer.nightSubmission?.targets.includes(p.id) && getRole(viewer.roleId).category === 'protect') {
          visibleStatuses.push('shield');
        }
      }

      // ANTI-CHEAT SLEEP FILTERING AT NIGHT:
      // Living players NEVER see non-wolf roles awake! Only fellow Pack Wolves see each other awake,
      // Peeking Little Girl sees Pack Wolves awake, and watching Ghosts see active night roles awake.
      let sleeping = false;
      if (this.phase === 'night') {
        if (viewer && p.id === viewer.id) {
          sleeping = Boolean(viewerPerms?.eyesClosed);
        } else if (!p.alive) {
          sleeping = !this.settings.ghostsWatchNight;
        } else if (viewerIsPackWolf && getRole(p.roleId).wakesWithPack) {
          sleeping = false;
        } else if (viewerIsPeekingGirl && getRole(p.roleId).wakesWithPack) {
          sleeping = false;
        } else if (viewerIsWatchingGhost) {
          sleeping = !(this.canPlayerActAtNight(p) && p.nightSubmission === null);
        } else {
          sleeping = true;
        }
      }

      // Only reveal pointing during Day or to fellow pack wolves at Night (or self)
      let shownPointing: string | null = null;
      if (
        this.phase === 'day_discuss' ||
        this.phase === 'day_vote' ||
        this.phase === 'day_defense' ||
        this.phase === 'day_verdict' ||
        this.phase === 'hunter_revenge'
      ) {
        shownPointing = p.alive || p.id === this.revengeShooterId ? p.pointingAt : null;
      } else if (this.phase === 'night' && viewer && !sleeping) {
        if (p.id === viewer.id) shownPointing = p.pointingAt;
        else if (viewerIsPackWolf && getRole(p.roleId).wakesWithPack) {
          shownPointing = p.pointingAt;
        }
      }

      // Only show held 3D item during Revenge/MayorHeir, or for self/pack wolves during Night
      let shownItem: HeldItemType = 'none';
      if (this.phase === 'hunter_revenge' && p.id === this.revengeShooterId) {
        shownItem = 'musket';
      } else if (this.phase === 'mayor_heir' && p.id === this.mayorHeirPickerId) {
        shownItem = 'crown';
      } else if (viewer && p.id === viewer.id) {
        shownItem = p.heldItem;
      } else if (this.phase === 'night' && !sleeping && viewerIsPackWolf && getRole(p.roleId).wakesWithPack) {
        shownItem = p.heldItem;
      }

      // Mask look/speech/emote when sleeping at night so no one leaks waking status!
      const hideTelemetry = this.phase === 'night' && sleeping;

      return {
        id: p.id,
        name: p.name,
        seatIndex: p.seatIndex,
        isBot: p.isBot,
        isHost: p.isHost,
        alive: p.alive,
        connected: p.connected,
        avatar: p.avatar,
        lookYaw: hideTelemetry ? 0 : p.lookYaw,
        lookPitch: hideTelemetry ? 0 : p.lookPitch,
        pointingAt: shownPointing,
        emote: hideTelemetry || !p.alive ? 'none' : p.emote,
        speaking: hideTelemetry || !p.alive ? false : p.speaking,
        speechLevel: hideTelemetry || !p.alive ? 0 : p.speechLevel,
        heldItem: shownItem,
        visibleStatuses,
        revealedRoleId: p.revealedRoleId,
        revealedFaction: p.revealedFaction,
        publicBadge: p.publicBadge,
        voteCount: voteCounts.get(p.id) || 0,
        sleeping,
        verdictVote: this.phase === 'day_verdict' ? p.verdictVote : null,
        deathCause: p.deathCause,
        justDied: p.justDied,
      };
    });

    let me: PlayerPrivateState | null = null;
    if (viewer && viewerPerms && this.phase !== 'lobby') {
      const def = getRole(viewer.roleId);
      const displayRoleId = viewer.roleId === 'drunk' && this.round < 4 ? 'villager' : viewer.roleId;

      // Partners list
      let partnerIds: string[] = [];
      let partnerLabel: string | undefined;
      if (def.knowsPack) {
        partnerIds = this.players.filter((o) => o.id !== viewer.id && getRole(o.roleId).wakesWithPack).map((o) => o.id);
        partnerLabel = 'Bầy Ma Sói';
      } else if (viewer.roleId === 'twins') {
        partnerIds = this.players.filter((o) => o.id !== viewer.id && o.roleId === 'twins').map((o) => o.id);
        partnerLabel = 'Chị Em Sinh Đôi';
      } else if (viewer.roleId === 'three_brothers') {
        partnerIds = this.players.filter((o) => o.id !== viewer.id && o.roleId === 'three_brothers').map((o) => o.id);
        partnerLabel = 'Ba Anh Em';
      }

      const canActNow =
        this.canPlayerActAtNight(viewer) ||
        (this.phase === 'hunter_revenge' && this.revengeShooterId === viewer.id) ||
        (this.phase === 'mayor_heir' && this.mayorHeirPickerId === viewer.id);

      let actionPrompt = '';
      if (this.phase === 'hunter_revenge' && this.revengeShooterId === viewer.id) {
        actionPrompt = 'Chọn 1 người còn sống quanh đống lửa để nổ súng kéo theo!';
      } else if (this.phase === 'mayor_heir' && this.mayorHeirPickerId === viewer.id) {
        actionPrompt = `Chọn 1 người còn sống để trao lại vương miện ${this.activeMayorHeirBadge} (không giải thích lý do)!`;
      } else if (canActNow) {
        actionPrompt = `${def.name}: ${def.description}`;
      } else if (this.phase === 'night') {
        actionPrompt = viewer.alive
          ? 'Đêm nay bạn nhắm mắt ngủ yên bên đống lửa. Hãy giữ im lặng...'
          : this.settings.ghostsWatchNight
            ? 'Bạn là linh hồn đang quan sát màn đêm. Chỉ trò chuyện ở kênh 🕯️ Linh Hồn.'
            : 'Chế độ Nghiêm Túc: Linh hồn cũng nhắm mắt ban đêm.';
      } else if (this.phase === 'day_vote') {
        actionPrompt =
          viewer.charmedNoVoteDay === this.round
            ? 'Bạn bị Sói Biển mê hoặc — mất quyền bỏ phiếu hôm nay!'
            : this.settings.twoStepLynch
              ? 'Bước 1: Nhìn vào kẻ tình nghi và bấm chuột CHỈ TAY để đề cử lên đài biện hộ!'
              : 'Nhìn vào kẻ tình nghi và bấm chuột để CHỈ TAY bỏ phiếu treo cổ!';
      } else if (this.phase === 'day_defense') {
        actionPrompt =
          this.trial?.accusedId === viewer.id
            ? 'Ánh đèn đang chiếu vào bạn! Hãy trình bày lời biện hộ của mình.'
            : 'Hãy lắng nghe bị cáo biện hộ trước khi bỏ phiếu Quá Bán (>50%).';
      } else if (this.phase === 'day_verdict') {
        actionPrompt =
          this.trial?.accusedId === viewer.id
            ? 'Cả làng đang biểu quyết số phận của bạn...'
            : 'Bước 2: Chọn 👎 TREO CỔ hoặc 👍 THA BỔNG (cần quá bán >50% để treo cổ)!';
      } else if (this.phase === 'last_words') {
        actionPrompt =
          this.trial?.accusedId === viewer.id
            ? 'Lời trăn trối cuối cùng của bạn trước khi giá treo cổ hoạt động!'
            : 'Đang lắng nghe di ngôn cuối cùng...';
      } else if (this.phase === 'day_discuss') {
        actionPrompt = 'Xoay camera quan sát từng người, chỉ tay nghi vấn và thảo luận!';
      }

      // Check Day active ability availability
      let canDayAction = false;
      let dayActionLabel: string | undefined;
      if (
        viewer.alive &&
        viewer.frozenUntilRound < this.round &&
        viewer.silencedUntilRound < this.round &&
        (this.phase === 'day_discuss' || this.phase === 'day_vote')
      ) {
        if (viewer.roleId === 'jailer' && !viewer.hasUsedDayActionToday) {
          canDayAction = true;
          dayActionLabel = '🔒 Giam 1 Người Đêm Nay';
        } else if (viewer.roleId === 'exposer' && !viewer.usedAbilities.has('expose')) {
          canDayAction = true;
          dayActionLabel = '🔎 Vạch Trần 1 Người (1 lần)';
        } else if (viewer.roleId === 'assassin_wolf' && !viewer.usedAbilities.has('day_kill')) {
          canDayAction = true;
          dayActionLabel = '🗡️ Ám Sát Ban Ngày (1 lần)';
        } else if (viewer.roleId === 'herald' && !viewer.usedAbilities.has('proclaim')) {
          canDayAction = true;
          dayActionLabel = '📯 Tuyên Bố Công Khai (1 lần)';
        } else if (viewer.roleId === 'judge' && !viewer.usedAbilities.has('double_vote')) {
          canDayAction = true;
          dayActionLabel = '⚖️ Gọi Treo Cổ Lần Hai (1 lần)';
        } else if (viewer.roleId === 'peacemaker' && !viewer.usedAbilities.has('peace')) {
          canDayAction = true;
          dayActionLabel = '🕊️ Hủy Bỏ Treo Cổ Hôm Nay (1 lần)';
        }
      }

      me = {
        roleId: viewer.roleId,
        displayRoleId,
        faction: viewer.faction,
        partnerIds,
        partnerLabel,
        loverId: viewer.loverId,
        canActNow,
        actionPrompt,
        availableSubModes: this.canPlayerActAtNight(viewer) ? this.getAvailableSubModes(viewer) : undefined,
        selectedTargets: viewer.nightSubmission?.targets || [],
        selectedSubMode: viewer.nightSubmission?.subMode,
        submittedAction: viewer.nightSubmission !== null,
        usedAbilities: [...viewer.usedAbilities],
        spareCardIds: viewer.spareCardIds.length > 0 ? viewer.spareCardIds : undefined,
        bountyTargetIds: viewer.bountyTargetIds.length > 0 ? viewer.bountyTargetIds : undefined,
        secretNotes: viewer.secretNotes.slice(-8),
        dousedIds: viewer.dousedIds,
        cursedIds: viewer.cursedIds,
        hypnotizedIds: viewer.hypnotizedIds,
        cultIds: viewer.cultIds,
        soulsCollected: viewer.soulsCollected,
        relicsCollected: viewer.relicsCollected,
        gamblerHits: viewer.gamblerHits,
        hasHealedSelfLastNight: viewer.hasHealedSelfLastNight,
        canDayAction,
        dayActionLabel,
        eyesClosed: viewerPerms.eyesClosed,
        peekSlit: viewerPerms.peekSlit,
        inputLockedReason: viewerPerms.inputLockedReason,
        canPublicSpeak: viewerPerms.canPublicSpeak,
        canPublicChat: viewerPerms.canPublicChat,
        canRotateCamera: viewerPerms.canRotateCamera,
        canEmote: viewerPerms.canEmote,
        verdictChoice: this.phase === 'day_verdict' ? viewer.verdictVote : null,
      };
    }

    // Filter chat channels by viewer permissions!
    const filteredChat = this.chat.filter((m) => {
      if (m.channel === 'public' || m.channel === 'system') return true;
      if (!viewer) return false;
      if (m.channel === 'wolf') {
        return getRole(viewer.roleId).wakesWithPack || this.phase === 'game_over';
      }
      if (m.channel === 'dead') {
        return (
          !viewer.alive ||
          viewer.roleId === 'medium' ||
          viewer.roleId === 'ghost_hunter' ||
          viewer.roleId === 'spirit_wolf' ||
          this.phase === 'game_over'
        );
      }
      return false;
    });

    return {
      stateVersion: this.stateVersion,
      roomCode: this.roomCode,
      phase: this.phase,
      round: this.round,
      phaseEndsAt: this.phaseEndsAt,
      phaseDurationMs: this.phaseDurationMs,
      settings: this.settings,
      players: publicPlayers,
      me,
      myPlayerId: viewerId,
      recentChat: filteredChat.slice(-40),
      atmosphere: {
        stormActive: this.stormActiveTonight,
        fogActive: this.fogActiveTonight,
        bloodMoon: this.bloodMoon,
      },
      announcement: this.announcement,
      winner: this.winner,
      revengeShooterId: this.revengeShooterId,
      trial: this.trial,
      mayorHeirPickerId: this.mayorHeirPickerId,
      nightVictims: this.nightVictims,
    };
  }
}
