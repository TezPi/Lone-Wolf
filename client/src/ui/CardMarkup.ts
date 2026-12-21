import { Faction, HeldItemType, RoleDefinition } from '../../../shared/types';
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

export function renderComicRoleCard(
  role: RoleDefinition,
  opts?: { compact?: boolean; selectedCount?: number; interactive?: boolean }
): string {
  const fm = FACTION_META[role.faction];
  const compactCls = opts?.compact ? 'is-compact' : '';
  const interCls = opts?.interactive ? 'is-interactive' : '';
  const countBadge =
    opts?.selectedCount && opts.selectedCount > 0
      ? `<span class="card-deck-qty">×${opts.selectedCount}</span>`
      : '';

  return `
    <article class="indie-card ${fm.cssClass} ${compactCls} ${interCls}" data-role-id="${role.id}">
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
