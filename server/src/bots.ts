import { EmoteType } from '../../shared/types.js';
import { getRole } from '../../shared/roles.js';
import { InternalPlayer, WerewolfEngine } from './engine.js';

export class BotDirector {
  private engine: WerewolfEngine;
  private tickTimer: ReturnType<typeof setInterval>;
  private lastPhaseKey = '';
  private speakCooldowns = new Map<string, number>();

  constructor(engine: WerewolfEngine) {
    this.engine = engine;
    this.tickTimer = setInterval(() => this.tick(), 1800);
  }

  public dispose() {
    clearInterval(this.tickTimer);
  }

  private tick() {
    const e = this.engine;
    if (e.phase === 'lobby' || e.phase === 'game_over') return;

    const phaseKey = `${e.phase}_${e.round}`;
    const phaseJustChanged = phaseKey !== this.lastPhaseKey;
    if (phaseJustChanged) {
      this.lastPhaseKey = phaseKey;
    }

    const bots = e.players.filter((p) => p.isBot);
    const alivePlayers = e.players.filter((p) => p.alive);

    // 1. Lightweight 3D head-look & ambient eye contact (40-byte peer_look, zero full-state broadcast!)
    for (const bot of bots) {
      if (!bot.alive) continue;
      if (Math.random() < 0.35) {
        bot.lookYaw = (Math.random() - 0.5) * 1.9;
        bot.lookPitch = (Math.random() - 0.5) * 0.24;
        e.emitPeerLook(bot.id, bot.lookYaw, bot.lookPitch);
      }
      if (bot.speaking && (this.speakCooldowns.get(bot.id) || 0) < Date.now()) {
        bot.speaking = false;
        bot.speechLevel = 0;
        bot.emote = 'none';
        e.emitPeerVoice(bot.id, false, 0);
      }
    }

    // 2. NIGHT PHASE: Bots intelligently execute ANY of the 118 roles!
    if (e.phase === 'night') {
      for (const bot of bots) {
        if (!e.canPlayerActAtNight(bot) || bot.nightSubmission !== null) continue;
        if (Math.random() > 0.45) continue;
        this.performBotNightAction(bot);
      }
    }

    // 3. DAY DISCUSSION: Bots debate in Vietnamese, point fingers, and emote!
    if (e.phase === 'day_discuss') {
      const speakers = bots.filter((b) => b.alive && (this.speakCooldowns.get(b.id) || 0) < Date.now());
      if (speakers.length > 0 && Math.random() < 0.45) {
        const bot = speakers[Math.floor(Math.random() * speakers.length)];
        this.botSpeakAndReact(bot, alivePlayers);
      }

      // Day abilities (Jailer, Exposer, Herald, etc.)
      for (const bot of bots) {
        if (!bot.alive || bot.hasUsedDayActionToday) continue;
        if (bot.roleId === 'jailer' && Math.random() < 0.2) {
          const candidates = alivePlayers.filter((p) => p.id !== bot.id);
          if (candidates.length > 0) {
            const pick = candidates[Math.floor(Math.random() * candidates.length)];
            e.triggerDayAbility(bot.id, pick.id);
          }
        } else if (bot.roleId === 'exposer' && !bot.usedAbilities.has('expose') && e.round >= 2 && Math.random() < 0.14) {
          const candidates = alivePlayers.filter((p) => p.id !== bot.id);
          if (candidates.length > 0) {
            const pick = candidates[Math.floor(Math.random() * candidates.length)];
            e.triggerDayAbility(bot.id, pick.id);
          }
        }
      }
    }

    // 4. DAY VOTE: Bots physically point their 3D arm and vote!
    if (e.phase === 'day_vote') {
      for (const bot of bots) {
        if (!bot.alive || bot.dayVoteTarget !== null) continue;
        if (Math.random() > 0.45) continue;
        const target = this.pickVoteTarget(bot, alivePlayers);
        if (target) {
          e.pointOrVote(bot.id, target.id);
          if (Math.random() < 0.35) {
            this.makeBotTalk(bot, `Tôi chỉ tay bỏ phiếu treo cổ ${target.name}!`, 'suspicious');
          }
        }
      }
    }

    // 5. HUNTER REVENGE SHOT
    if (e.phase === 'hunter_revenge' && e.revengeShooterId) {
      const shooter = e.getPlayer(e.revengeShooterId);
      if (shooter && shooter.isBot && Math.random() < 0.55) {
        const candidates = alivePlayers.filter((p) => p.id !== shooter.id);
        if (candidates.length > 0) {
          const pick = candidates[Math.floor(Math.random() * candidates.length)];
          e.submitHunterShot(shooter.id, pick.id);
        }
      }
    }
  }

  private performBotNightAction(bot: InternalPlayer) {
    const e = this.engine;
    const def = getRole(bot.roleId);
    const subModes = e.getAvailableSubModes(bot);
    let chosenSub = subModes?.[0];

    // Smarter sub-mode selection for iconic roles
    if (bot.roleId === 'fire_wolf' && subModes) {
      const burn = subModes.find((m) => m.id === 'douse_burn');
      if (burn && e.round >= 2 && Math.random() < 0.55) chosenSub = burn;
    } else if (bot.roleId === 'witch' && subModes) {
      chosenSub = subModes[Math.floor(Math.random() * subModes.length)];
    } else if (bot.roleId === 'storm_wolf' && subModes) {
      const storm = subModes.find((m) => m.id === 'summon_storm');
      if (storm && e.round === 2 && Math.random() < 0.5) chosenSub = storm;
    } else if (bot.roleId === 'alpha_wolf' && subModes) {
      const inf = subModes.find((m) => m.id === 'infect');
      if (inf && e.round >= 2 && Math.random() < 0.45) chosenSub = inf;
    } else if (subModes && subModes.length > 1) {
      chosenSub = subModes[Math.floor(Math.random() * subModes.length)];
    }

    const needed = chosenSub ? chosenSub.targetCount : def.targetCount;
    const allowSelf = chosenSub?.canTargetSelf ?? def.canTargetSelf ?? false;
    const allowDead = chosenSub?.canTargetDead ?? def.canTargetDead ?? false;

    let pool = e.players.filter((p) => {
      if (!allowSelf && p.id === bot.id) return false;
      if (allowDead) return !p.alive;
      return p.alive;
    });

    // Pack wolves prefer non-wolf targets for bites/kills!
    if (def.wakesWithPack && chosenSub?.id !== 'protect_wolf' && chosenSub?.id !== 'hide' && chosenSub?.id !== 'disguise' && chosenSub?.id !== 'betray_wolf') {
      const nonWolves = pool.filter((p) => p.faction !== 'werewolf');
      if (nonWolves.length >= needed) pool = nonWolves;
    }
    if (bot.roleId === 'white_wolf' && chosenSub?.id === 'betray_wolf') {
      const wolves = pool.filter((p) => p.faction === 'werewolf');
      if (wolves.length > 0) pool = wolves;
    }
    if (bot.roleId === 'doctor' && bot.hasHealedSelfLastNight) {
      pool = pool.filter((p) => p.id !== bot.id);
    }

    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    const targets = shuffled.slice(0, needed).map((p) => p.id);

    if (needed === 0 || targets.length === needed) {
      e.submitNightAction(bot.id, {
        subMode: chosenSub?.id,
        targets,
      });
    }
  }

  private pickVoteTarget(bot: InternalPlayer, alive: InternalPlayer[]): InternalPlayer | null {
    let pool = alive.filter((p) => p.id !== bot.id);
    if (pool.length === 0) return null;

    // Werewolves avoid voting fellow wolves unless desperate
    if (bot.faction === 'werewolf') {
      const nonWolves = pool.filter((p) => p.faction !== 'werewolf');
      if (nonWolves.length > 0) pool = nonWolves;
    }

    // Bounty Hunter prioritizes bounty targets!
    if (bot.roleId === 'bounty_hunter') {
      const bounty = pool.filter((p) => bot.bountyTargetIds.includes(p.id));
      if (bounty.length > 0) return bounty[0];
    }

    // If a player is publicly exposed as Wolf, villagers pile on!
    if (bot.faction === 'villager') {
      const exposedWolf = pool.find((p) => p.revealedFaction === 'werewolf');
      if (exposedWolf) return exposedWolf;
    }

    return pool[Math.floor(Math.random() * pool.length)];
  }

  private botSpeakAndReact(bot: InternalPlayer, alive: InternalPlayer[]) {
    const others = alive.filter((p) => p.id !== bot.id);
    if (others.length === 0) return;

    const suspect = this.pickVoteTarget(bot, alive) || others[0];
    const ally = others[Math.floor(Math.random() * others.length)];

    // Check if Seer/Detective bot has real intel note!
    const lastNote = bot.secretNotes[bot.secretNotes.length - 1] || '';
    if (bot.faction === 'villager' && lastNote.includes('PHE MA SÓI') && Math.random() < 0.7) {
      bot.pointingAt = suspect.id;
      this.makeBotTalk(bot, `Mọi người nghe tôi! Tôi có linh cảm cực mạnh từ đêm qua — hãy soi kỹ ${suspect.name}!`, 'suspicious');
      return;
    }

    const linesVillager = [
      `Tôi để ý nãy giờ ${suspect.name} cứ đảo mắt nhìn quanh đống lửa khá khả nghi nha!`,
      `Ánh mắt của ${suspect.name} khi bình minh lên lạ lắm, mọi người nghĩ sao?`,
      `Khoan đã, đừng treo cổ vội! Theo tôi ${ally.name} có vẻ nói thật đấy.`,
      `Đêm thứ ${this.engine.round} này yên ắng bất thường, Ma Sói chắc chắn đang ẩn rất kỹ!`,
      `Ai có thông tin từ Tiên Tri hay Thầy Đồng thì lên tiếng dẫn dắt làng đi!`,
      `Tôi nghi ${suspect.name} nhất vòng lửa trại này luôn!`,
      `Nhìn biểu cảm của ${suspect.name} kìa, hơi chột dạ rồi đúng không?`,
    ];

    const linesWolf = [
      `Tôi hoàn toàn trong sạch nhé! Nãy giờ thấy ${suspect.name} im lặng quá đáng nghi.`,
      `Đừng đổ oan cho tôi, hãy nhìn kỹ hướng nhìn của ${suspect.name} kìa!`,
      `Mọi người bình tĩnh phân tích, treo nhầm phe Dân là bầy Sói thắng mất!`,
      `Tôi nghi ${suspect.name} là Sói hoặc phe Độc Lập đang giả vờ đấy!`,
    ];

    const linesNeutral = [
      `Haha vòng lửa trại hôm nay căng thẳng thế, cứ chỉ tay vào tôi cũng được nè!`,
      `Tôi chỉ ngồi sưởi ấm thôi, nhưng cảm giác ${suspect.name} đang giấu gì đó...`,
      `Bình tĩnh nào mọi người, hãy nghe giọng nói của từng người trước khi quyết định!`,
    ];

    const pool =
      bot.faction === 'werewolf' ? linesWolf : bot.faction === 'neutral' ? linesNeutral : linesVillager;
    const text = pool[Math.floor(Math.random() * pool.length)];

    const emotes: EmoteType[] = ['suspicious', 'shrug', 'wave', 'nod', 'gasp'];
    const em = emotes[Math.floor(Math.random() * emotes.length)];

    if (Math.random() < 0.55) {
      bot.pointingAt = suspect.id;
    }
    this.makeBotTalk(bot, text, em);
  }

  private makeBotTalk(bot: InternalPlayer, text: string, emote: EmoteType) {
    bot.speaking = true;
    bot.speechLevel = 0.65 + Math.random() * 0.3;
    bot.emote = emote;
    this.speakCooldowns.set(bot.id, Date.now() + 3400);
    this.engine.pushChat(bot.id, bot.name, text, 'public');
  }
}
