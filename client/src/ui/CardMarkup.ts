import { DeathCause, Faction, HeldItemType, RoleDefinition } from '../../../shared/types';
import { ROLES } from '../../../shared/roles';
import cardsAtlasUrl from '../assets/cards-atlas.webp';

export const ATLAS_COLS = 12;
export const ATLAS_ROWS = 10;
export { cardsAtlasUrl };

const CARD_INDEX_BY_CODE = new Map<string, number>(
  ROLES.map((r, i) => [r.cardCode, i])
);

export function getCardAtlasCoords(cardCode: string): { col: number; row: number; bgPos: string } {
  const idx = CARD_INDEX_BY_CODE.get(cardCode) ?? 0;
  const col = idx % ATLAS_COLS;
  const row = Math.floor(idx / ATLAS_COLS);
  const px = (col / (ATLAS_COLS - 1)) * 100;
  const py = (row / (ATLAS_ROWS - 1)) * 100;
  return { col, row, bgPos: `${px.toFixed(4)}% ${py.toFixed(4)}%` };
}

export function renderCardAtlasArt(cardCode: string, alt: string, extraClass = ''): string {
  const { bgPos } = getCardAtlasCoords(cardCode);
  return `<div class="card-atlas-sprite ${extraClass}" role="img" aria-label="${escapeHtml(alt)}" style="background-image:url('${cardsAtlasUrl}');background-position:${bgPos};"></div>`;
}

export const FACTION_META: Record<
  Faction,
  { label: string; short: string; icon: string; colorVar: string; cssClass: string }
> = {
  villager: {
    label: 'Phe Dân Làng',
    short: 'Dân Làng',
    icon: '🌿',
    colorVar: 'var(--faction-villager)',
    cssClass: 'faction-villager',
  },
  werewolf: {
    label: 'Phe Ma Sói',
    short: 'Ma Sói',
    icon: '🐺',
    colorVar: 'var(--faction-werewolf)',
    cssClass: 'faction-werewolf',
  },
  neutral: {
    label: 'Phe Độc Lập',
    short: 'Độc Lập',
    icon: '🔷',
    colorVar: 'var(--faction-neutral)',
    cssClass: 'faction-neutral',
  },
};

export const DEATH_STAMP_META: Record<
  Exclude<DeathCause, null>,
  { label: string; sub: string; cssClass: string }
> = {
  lynch: { label: '🪢 ĐÃ BỊ TREO CỔ', sub: 'Bản án của vòng lửa trại', cssClass: 'stamp-lynch' },
  night: { label: '🐺 BỊ MA SÓI SÁT HẠI', sub: 'Gục ngã trong màn đêm', cssClass: 'stamp-wolf' },
  poison: { label: '☠️ TRÚNG ĐỘC CHẾT', sub: 'Nọc độc phát tác chí mạng', cssClass: 'stamp-poison' },
  hunter: { label: '🔫 TRÚNG ĐẠN THỢ SĂN', sub: 'Phát súng báo thù cuối cùng', cssClass: 'stamp-gun' },
  day: { label: '🔫 BỊ HẠ GỤC BAN NGÀY', sub: 'Hành động quyết đoán giữa làng', cssClass: 'stamp-gun' },
  avenger: { label: '⚔️ KÉO CHẾT CÙNG', sub: 'Lời thề Kẻ Báo Thù ứng nghiệm', cssClass: 'stamp-wolf' },
  heartbreak: { label: '💔 CHẾT THEO NGƯỜI YÊU', sub: 'Trái tim tan vỡ bên đống lửa', cssClass: 'stamp-heart' },
  curse: { label: '🔮 TRÚNG LỜI NGUYỀN', sub: 'Hắc thuật bùng nổ', cssClass: 'stamp-curse' },
};

export const ITEM_LABELS: Record<HeldItemType, string> = {
  none: 'Tay Không',
  lantern: '🏮 Đèn Bão',
  wolf_claws: '🐾 Nanh Vuốt Sói',
  crystal_ball: '🔮 Quả Cầu Pha Lê',
  shield: '🛡️ Khiên Bảo Hộ',
  potion_dual: '🧪 Bình Thuốc Phép',
  poison_vial: '☠️ Lọ Thuốc Độc',
  musket: '🔫 Súng Thợ Săn',
  bow_heart: '💘 Cung Tình Yêu',
  staff: '🪄 Quyền Trượng',
  flute: '🪈 Sáo Thôi Miên',
  candle: '🕯️ Nến Chiêu Hồn',
  magnifying_glass: '🔍 Kính Lúp',
  dagger: '🗡️ Dao Găm',
  torch_oil: '🔥 Đuốc & Bình Dầu',
  trap: '🪤 Bẫy Thú Bạc',
  padlock: '🔒 Khóa Ngục',
  voodoo_doll: '🪆 Búp Bê Nguyền',
  scroll: '📜 Chiếu Thư',
  crown: '👑 Vương Miện',
  gavel: '⚖️ Búa Thẩm Phán',
  dice: '🎲 Xúc Xắc',
  bell: '🔔 Chuông Báo Động',
  talisman: '🧧 Lá Bùa Đạo Sĩ',
  frost_orb: '❄️ Ngọc Băng Giá',
  mirror: '🪞 Gương Ảo Ảnh',
  compass: '🧭 La Bàn Sao',
  scythe: '⚰️ Lưỡi Hái',
  key: '🗝️ Chìa Khóa Cổng',
  hawk: '🦅 Chim Ưng',
  herbs: '🌿 Túi Thảo Dược',
};

const DANGER_PATTERNS = [
  'treo cổ',
  'chết theo',
  'chết cùng',
  'cùng chết',
  'thiêu chết',
  'tiêu diệt',
  'ám sát',
  'tử vong',
  'gục ngã',
  'thuốc độc',
  'tẩm độc',
  'nguyền rủa',
  'thôi miên',
  'đóng băng',
  'mất chức năng',
  'mất toàn bộ chức năng',
  'tước đoạt chức năng',
  'tước quyền bỏ phiếu',
  'phế truất',
  'lây nhiễm',
  'biến thành Ma Sói',
  'trở thành Ma Sói',
  'cắn hai người',
  'cắn 2 người',
  'cắn',
  'giết',
  'nổ súng',
  'chết',
];

const ACTION_PATTERNS = [
  'Chiến thắng ngay lập tức',
  'chiến thắng đơn độc',
  'giành chiến thắng',
  'Chiến thắng',
  'Thắng cuộc',
  'thắng đơn độc',
  'Mỗi đêm',
  'Đêm đầu tiên',
  'Đêm đầu',
  'Một lần trong trận',
  'Mỗi sáng',
  'Mỗi ngày',
  'miễn nhiễm',
  'bất tử',
  'hồi sinh',
  'phục sinh',
  'bảo vệ',
  'cứu mạng',
  'chữa lành',
  'thanh tẩy',
  'ban phước',
  'hoán đổi',
  'soi danh tính',
  'soi chức năng',
  'soi',
  'trò chuyện với linh hồn',
  'ẩn giấu hào quang',
  'phản chiếu',
  '2 phiếu',
  'gấp 3',
  '2 mạng',
];

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function highlightAbilityText(raw: string): string {
  let html = escapeHtml(raw);
  const tokens: string[] = [];

  const applyList = (patterns: string[], cls: string) => {
    for (const phrase of patterns) {
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`(${escaped})`, 'gi');
      html = html.replace(regex, (match) => {
        const idx = tokens.length;
        tokens.push(`<mark class="${cls}">${match}</mark>`);
        return `@@TOK_${idx}@@`;
      });
    }
  };

  applyList(DANGER_PATTERNS, 'kw-danger');
  applyList(ACTION_PATTERNS, 'kw-action');

  return html.replace(/@@TOK_(\d+)@@/g, (_, idx) => tokens[Number(idx)] || '');
}

export function renderCardBackHtml(subtitle = 'LÁ BÀI SỐ PHẬN'): string {
  return `
    <div class="indie-card-back">
      <div class="card-back-inner-frame">
        <span class="card-back-corner tl">✦</span>
        <span class="card-back-corner tr">✦</span>
        <span class="card-back-corner bl">✦</span>
        <span class="card-back-corner br">✦</span>
        <svg class="card-back-emblem" viewBox="0 0 120 120" aria-hidden="true">
          <defs>
            <radialGradient id="lwMoonGrad" cx="50%" cy="48%" r="48%">
              <stop offset="0%" stop-color="#fff4c2" />
              <stop offset="65%" stop-color="#f5c542" />
              <stop offset="100%" stop-color="#c97a16" stop-opacity="0" />
            </radialGradient>
          </defs>
          <circle cx="60" cy="56" r="46" fill="url(#lwMoonGrad)" opacity="0.55" />
          <circle cx="60" cy="54" r="30" fill="#fce7a2" stroke="#16141a" stroke-width="3" />
          <path d="M35 90 L44 64 L50 51 L55 37 L60 47 L66 36 L69 49 L84 42 L86 48 L74 59 L78 73 L86 90 Z" fill="#16121f" stroke="#f5c542" stroke-width="1.6" />
          <circle cx="64" cy="51" r="2.6" fill="#ff4d54" />
        </svg>
        <div class="card-back-title">LONE WOLF</div>
        <div class="card-back-sub">${escapeHtml(subtitle)}</div>
      </div>
    </div>
  `;
}

export function renderMysteryDeadCardHtml(playerName: string): string {
  return `
    <article class="indie-card indie-card-mystery">
      <div class="indie-card-header">
        <span class="indie-card-faction">👁️ THÂN PHẬN ẨN</span>
        <span class="indie-card-item">🔒 Hardcore</span>
      </div>
      <div class="mystery-seal-body">
        <div class="mystery-wax-seal">?</div>
        <h4>${escapeHtml(playerName)}</h4>
        <p>Chế độ <strong>Ẩn vai người chết</strong> đang bật — danh tính được niêm phong cho tới cuối ván!</p>
      </div>
    </article>
  `;
}

export function renderComicRoleCard(
  role: RoleDefinition,
  opts?: { compact?: boolean; selectedCount?: number; interactive?: boolean; foil?: boolean }
): string {
  const fm = FACTION_META[role.faction];
  const compactCls = opts?.compact ? 'is-compact' : '';
  const interCls = opts?.interactive ? 'is-interactive' : '';
  const foilCls = opts?.foil ? 'has-foil' : '';
  const countBadge =
    opts?.selectedCount && opts.selectedCount > 0
      ? `<span class="card-deck-qty">×${opts.selectedCount}</span>`
      : '';

  return `
    <article class="indie-card ${fm.cssClass} ${compactCls} ${interCls} ${foilCls}" data-role-id="${role.id}">
      <div class="card-foil-sheen" aria-hidden="true"></div>
      <div class="indie-card-header">
        <span class="indie-card-faction">${fm.icon} ${fm.short}</span>
        <span class="indie-card-item">${ITEM_LABELS[role.heldItem] || ''}</span>
      </div>
      <div class="indie-card-art-frame">
        ${renderCardAtlasArt(role.cardCode, role.name)}
        ${countBadge}
      </div>
      <div class="indie-card-body">
        <h3 class="indie-card-title">${escapeHtml(role.name)}</h3>
        <p class="indie-card-desc">${highlightAbilityText(role.description)}</p>
      </div>
    </article>
  `;
}

export function attachCard3DTilt(el: HTMLElement | null, maxDeg = 14) {
  if (!el || el.dataset.tiltBound === '1') return;
  el.dataset.tiltBound = '1';
  el.classList.add('card-tilt-3d');

  el.addEventListener('pointermove', (e) => {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = (e.clientX - rect.left) / rect.width; // 0..1
    const ny = (e.clientY - rect.top) / rect.height; // 0..1
    const ry = (nx - 0.5) * (maxDeg * 2);
    const rx = (0.5 - ny) * (maxDeg * 2);
    el.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
    el.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
    el.style.setProperty('--mx', `${(nx * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${(ny * 100).toFixed(1)}%`);
    el.classList.add('is-tilting');
  });

  el.addEventListener('pointerleave', () => {
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--mx', '50%');
    el.style.setProperty('--my', '50%');
    el.classList.remove('is-tilting');
  });
}
