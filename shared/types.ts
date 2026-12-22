export type Faction = 'villager' | 'werewolf' | 'neutral';

export type MapId = 'medieval_village' | 'pine_forest' | 'mystic_cave';

export type HeldItemType =
  | 'none'
  | 'lantern'
  | 'wolf_claws'
  | 'crystal_ball'
  | 'shield'
  | 'potion_dual'
  | 'poison_vial'
  | 'musket'
  | 'bow_heart'
  | 'staff'
  | 'flute'
  | 'candle'
  | 'magnifying_glass'
  | 'dagger'
  | 'torch_oil'
  | 'trap'
  | 'padlock'
  | 'voodoo_doll'
  | 'scroll'
  | 'crown'
  | 'gavel'
  | 'dice'
  | 'bell'
  | 'talisman'
  | 'frost_orb'
  | 'mirror'
  | 'compass'
  | 'scythe'
  | 'key'
  | 'hawk'
  | 'herbs';

export type DiegeticStatusType =
  | 'candle'     // Medium / Spirit clue above dead/target
  | 'oil'        // Fire Wolf / Pyromaniac oil slick
  | 'curse'      // Curser purple runes
  | 'heart'      // Cupid lovers link
  | 'music'      // Piper hypnotized
  | 'shield'     // Protected / Armored / Blessed
  | 'jail'       // Jailer / Gatekeeper locked
  | 'frost'      // Snow Wolf frozen
  | 'poison'     // Poisoned (delayed death / toxic mist)
  | 'sleep'      // Sleeper Zzz
  | 'cult'       // Cult Priest recruited
  | 'crown'      // Mayor / Sheriff / Queen
  | 'trap'       // Trapped / Wounded wolf
  | 'fog'        // Shrouded by Fog Wolf
  | 'parasite'   // Parasite Wolf host
  | 'haunted';   // Haunted by Ghost Wolf

export type ActionTiming =
  | 'none'
  | 'night1'
  | 'each_night'
  | 'every_2_nights'
  | 'once_night'
  | 'each_day'
  | 'once_day'
  | 'on_death'
  | 'on_dead_night'
  | 'passive';

export interface RoleSubMode {
  id: string;
  label: string;
  targetCount: number;
  canTargetSelf?: boolean;
  canTargetDead?: boolean;
  oncePerGame?: boolean;
  item?: HeldItemType;
}

export interface RoleDefinition {
  id: string;
  cardCode: string; // Maps to /cards/card_<cardCode>.webp
  name: string;
  faction: Faction;
  description: string;
  category: 'info' | 'protect' | 'kill' | 'control' | 'social' | 'passive' | 'convert' | 'solo';
  heldItem: HeldItemType;
  diegeticCue?: DiegeticStatusType;
  actionTiming: ActionTiming;
  targetCount: number;
  canTargetSelf?: boolean;
  canTargetDead?: boolean;
  wakesWithPack?: boolean;
  knowsPack?: boolean;
  voteWeight?: number;
  subModes?: RoleSubMode[];
  priority: number; // Lower resolves first during Night
  featured?: boolean;
}

export type HatStyle =
  | 'none'
  | 'beanie'
  | 'witch'
  | 'hunter'
  | 'crown'
  | 'wolf_ears'
  | 'hood'
  | 'straw'
  | 'helm';

export type OutfitStyle =
  | 'tunic'
  | 'sweater'
  | 'cloak'
  | 'vest'
  | 'tabard'
  | 'robe'
  | 'flannel'
  | 'noble';

export type AccessoryStyle =
  | 'none'
  | 'glasses'
  | 'scarf'
  | 'beard'
  | 'eyepatch'
  | 'backpack'
  | 'lantern_belt';

export interface AvatarConfig {
  skinColor: string;
  hairColor: string;
  primaryColor: string;
  secondaryColor: string;
  hat: HatStyle;
  outfit: OutfitStyle;
  accessory: AccessoryStyle;
  eyeStyle: 'round' | 'sharp' | 'cozy' | 'wide';
}

export type EmoteType =
  | 'none'
  | 'wave'
  | 'shrug'
  | 'laugh'
  | 'gasp'
  | 'suspicious'
  | 'clap'
  | 'nod'
  | 'shake';

export type GamePhase =
  | 'lobby'
  | 'role_reveal'
  | 'night'
  | 'dawn'
  | 'day_discuss'
  | 'day_vote'
  | 'day_defense'
  | 'day_verdict'
  | 'last_words'
  | 'execution'
  | 'mayor_heir'
  | 'hunter_revenge'
  | 'game_over';

export type DeathCause =
  | 'night'
  | 'lynch'
  | 'hunter'
  | 'curse'
  | 'poison'
  | 'heartbreak'
  | 'day'
  | 'avenger'
  | null;

export type VerdictChoice = 'guilty' | 'innocent' | null;

export interface TrialState {
  accusedId: string;
  guiltyWeight: number;
  innocentWeight: number;
  totalVoterWeight: number;
  requiredMajority: number; // Strict > 50%: Math.floor(totalVoterWeight / 2) + 1
  stage: 'defense' | 'verdict' | 'last_words' | 'execution';
  verdictPassed?: boolean;
  executedRoleId?: string | null;
  executedFaction?: Faction | null;
}

export interface NightVictimSummary {
  playerId: string;
  name: string;
  roleId: string | null;
  faction: Faction | null;
  cause: DeathCause;
}

export interface PlayerPublicState {
  id: string;
  name: string;
  seatIndex: number;
  isBot: boolean;
  isHost: boolean;
  alive: boolean;
  connected: boolean;
  avatar: AvatarConfig;
  // Live 3D diegetic presence
  lookYaw: number;
  lookPitch: number;
  pointingAt: string | null; // playerId being pointed at / voted for
  emote: EmoteType;
  speaking: boolean;
  speechLevel: number; // 0..1
  heldItem: HeldItemType;
  // Visible diegetic statuses (filtered per-viewer on server!)
  visibleStatuses: DiegeticStatusType[];
  // Publicly revealed role (only after death unless fog-shrouded or hideDeadRoles, or Mayor/Queen/Exposed)
  revealedRoleId: string | null;
  revealedFaction: Faction | null;
  publicBadge?: string; // e.g. 'Thị Trưởng', 'Cảnh Sát Trưởng', 'Nữ Hoàng', 'Lộ Diện'
  voteCount: number;
  // Sleep / Death / Trial visuals (anti-cheat filtered per viewer)
  sleeping: boolean;
  verdictVote: VerdictChoice;
  deathCause: DeathCause;
  justDied: boolean;
}

export interface PlayerPrivateState {
  roleId: string;
  displayRoleId: string; // e.g., Drunk sees 'villager' until night 4
  faction: Faction;
  partnerIds: string[]; // Pack wolves, twins, brothers, lovers
  partnerLabel?: string;
  loverId: string | null;
  canActNow: boolean;
  actionPrompt: string;
  availableSubModes?: RoleSubMode[];
  selectedTargets: string[];
  selectedSubMode?: string;
  submittedAction: boolean;
  usedAbilities: string[];
  // Extra private data (spare cards for Thief/Actor, bounty targets, gambler score, etc.)
  spareCardIds?: string[];
  bountyTargetIds?: string[];
  secretNotes: string[];
  dousedIds?: string[];
  cursedIds?: string[];
  hypnotizedIds?: string[];
  cultIds?: string[];
  soulsCollected?: number;
  relicsCollected?: number;
  gamblerHits?: number;
  hasHealedSelfLastNight?: boolean;
  canDayAction?: boolean;
  dayActionLabel?: string;
  // First-person eyelid & rule enforcement locks
  eyesClosed: boolean;
  peekSlit: boolean;
  inputLockedReason: string | null;
  canPublicSpeak: boolean;
  canPublicChat: boolean;
  canRotateCamera: boolean;
  canEmote: boolean;
  verdictChoice: VerdictChoice;
}

export interface ChatMessage {
  id: string;
  senderId: string | null; // null = Narrator / System
  senderName: string;
  text: string;
  channel: 'public' | 'wolf' | 'dead' | 'system' | 'secret';
  timestamp: number;
  highlight?: 'info' | 'danger' | 'success' | 'neutral';
}

export interface DiegeticEvent {
  id: string;
  type:
    | 'throw_potion'
    | 'gunshot'
    | 'douse_oil'
    | 'fire_burst'
    | 'wolf_howl'
    | 'bell_ring'
    | 'thunder_storm'
    | 'fog_roll'
    | 'frost_freeze'
    | 'curse_cast'
    | 'shield_glow'
    | 'gavel_bang'
    | 'heart_link'
    | 'flute_notes'
    | 'reveal_flash'
    | 'bear_growl'
    | 'gallows_hang'
    | 'night_death_slash'
    | 'poison_death'
    | 'heart_break'
    | 'soul_ascend'
    | 'seer_spark'
    | 'verdict_guilty'
    | 'verdict_innocent'
    | 'sleep_chime'
    | 'crown_pass';
  fromPlayerId?: string;
  targetPlayerId?: string;
  color?: string;
  timestamp: number;
}

export interface RoomSettings {
  mapId: MapId;
  maxPlayers: number; // 4..12
  presetId: string;
  customRoleIds: string[]; // exact list when custom
  nightDurationSec: number;
  dayDiscussDurationSec: number;
  dayVoteDurationSec: number;
  enableVoiceChat: boolean;
  // Rule toggles matching Agrou + Real-Life Werewolf rules
  hideDeadRoles: boolean; // Ẩn vai người chết (hardcore IRL mode)
  twoStepLynch: boolean; // Treo cổ 2 bước: Đề cử -> Biện hộ -> Bỏ phiếu Quá bán (>50%)
  allowLastWords: boolean; // Cho phép Di ngôn ngắn trước khi treo cổ ban ngày
  ghostsWatchNight: boolean; // Casual: người chết mở mắt xem ban đêm; Strict: nhắm mắt
}

export interface WinnerInfo {
  faction: Faction;
  title: string;
  subtitle: string;
  winnerIds: string[];
}

export interface GameStateSnapshot {
  stateVersion: number;
  roomCode: string;
  phase: GamePhase;
  round: number; // Night 1, Day 1, Night 2, ...
  phaseEndsAt: number; // epoch ms
  phaseDurationMs: number;
  settings: RoomSettings;
  players: PlayerPublicState[];
  me: PlayerPrivateState | null;
  myPlayerId: string;
  recentChat: ChatMessage[];
  atmosphere: {
    stormActive: boolean;
    fogActive: boolean;
    bloodMoon: boolean;
  };
  announcement: {
    title: string;
    subtitle: string;
    tone: 'dawn' | 'night' | 'vote' | 'danger' | 'victory';
  } | null;
  winner: WinnerInfo | null;
  revengeShooterId: string | null;
  trial: TrialState | null;
  mayorHeirPickerId: string | null;
  nightVictims: NightVictimSummary[];
}

export interface PresetDeck {
  id: string;
  name: string;
  subtitle: string;
  minPlayers: number;
  maxPlayers: number;
  badgeColor: Faction;
  getRolesForCount: (count: number) => string[];
}
