import { Faction, RoleDefinition } from '../../../shared/types';
import { getRole, ROLES } from '../../../shared/roles';
import {
  attachCard3DTilt,
  escapeHtml,
  FACTION_META,
  highlightAbilityText,
  ITEM_LABELS,
  renderCardAtlasArt,
  renderComicRoleCard,
} from './CardMarkup';

export interface CodexOptions {
  deckBuilderMode?: boolean;
  targetDeckSize?: number;
  initialDeckIds?: string[];
  onSaveCustomDeck?: (roleIds: string[]) => void;
}

export class CodexModal {
  private host: HTMLElement;
  private filterFaction: 'all' | Faction = 'all';
  private searchQuery = '';
  private inspectingRole: RoleDefinition | null = null;
  private deckBuilderMode = false;
  private targetDeckSize = 8;
  private selectedDeck: string[] = [];
  private onSaveCustomDeck?: (roleIds: string[]) => void;

  constructor(host: HTMLElement) {
    this.host = host;
    this.host.addEventListener('click', (e) => {
      if (e.target === this.host) this.close();
    });
  }

  public open(opts?: CodexOptions) {
    this.deckBuilderMode = Boolean(opts?.deckBuilderMode);
    this.targetDeckSize = opts?.targetDeckSize || 8;
    this.selectedDeck = opts?.initialDeckIds ? [...opts.initialDeckIds] : [];
    this.onSaveCustomDeck = opts?.onSaveCustomDeck;
    this.inspectingRole = null;
    this.filterFaction = 'all';
    this.searchQuery = '';
    this.host.classList.remove('hidden');
    this.render();
  }

  public close() {
    this.host.classList.add('hidden');
    this.host.innerHTML = '';
  }

  public isOpen(): boolean {
    return !this.host.classList.contains('hidden');
  }

  private getFilteredRoles(): RoleDefinition[] {
    const q = this.searchQuery.trim().toLowerCase();
    return ROLES.filter((r) => {
      if (this.filterFaction !== 'all' && r.faction !== this.filterFaction) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q)
      );
    });
  }

  private render() {
    const countAll = ROLES.length;
    const countV = ROLES.filter((r) => r.faction === 'villager').length;
    const countW = ROLES.filter((r) => r.faction === 'werewolf').length;
    const countN = ROLES.filter((r) => r.faction === 'neutral').length;

    const deckCounts = new Map<string, number>();
    for (const id of this.selectedDeck) {
      deckCounts.set(id, (deckCounts.get(id) || 0) + 1);
    }

    const filtered = this.getFilteredRoles();

    const deckBarHtml = this.deckBuilderMode
      ? `
      <div class="codex-deck-bar">
        <div>
          <strong>Bộ Bài Tùy Chỉnh: ${this.selectedDeck.length} / ${this.targetDeckSize} lá</strong>
          <small style="display:block;color:#5c4b36;">Bấm vào thẻ bài để thêm vào ván (nhấp chuột phải hoặc bấm thẻ đã chọn để gỡ).</small>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <button class="comic-btn btn-xs btn-paper" id="codex-clear-deck">Xóa Hết</button>
          <button class="comic-btn btn-sm btn-villager" id="codex-save-deck" ${
            this.selectedDeck.length !== this.targetDeckSize ? 'disabled' : ''
          }>✓ Dùng Bộ Bài Này (${this.selectedDeck.length}/${this.targetDeckSize})</button>
        </div>
      </div>`
      : '';

    const inspectorHtml = this.inspectingRole
      ? (() => {
          const r = this.inspectingRole!;
          const fm = FACTION_META[r.faction];
          const qty = deckCounts.get(r.id) || 0;
          return `
          <div class="card-inspector-overlay" id="codex-inspector-backdrop">
            <div class="card-inspector-sheet ${fm.cssClass}">
              <div class="inspector-tilt-stage">
                <div class="inspector-foil-card ${fm.cssClass}" id="codex-inspector-foil">
                  ${renderCardAtlasArt(r.cardCode, r.name, 'inspector-card-art')}
                  <div class="card-foil-glare" aria-hidden="true"></div>
                </div>
                <small class="tilt-hint">✨ Di chuột để nghiêng thẻ bài 3D</small>
              </div>
              <div class="inspector-meta">
                <span class="faction-pill ${fm.cssClass}" style="align-self:flex-start;">${fm.icon} ${fm.label}</span>
                <h3>${escapeHtml(r.name)}</h3>
                <p>${highlightAbilityText(r.description)}</p>
                <div class="inspector-tags">
                  <span class="inspector-tag">Vật phẩm 3D: ${ITEM_LABELS[r.heldItem]}</span>
                  <span class="inspector-tag">Mã thẻ: #${r.cardCode}</span>
                  ${r.wakesWithPack ? '<span class="inspector-tag">🐺 Thức cùng bầy Sói</span>' : ''}
                  ${r.diegeticCue ? `<span class="inspector-tag">✨ Hiệu ứng 3D: ${r.diegeticCue}</span>` : ''}
                </div>
                <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;">
                  ${
                    this.deckBuilderMode
                      ? `
                    <button class="comic-btn btn-sm btn-villager" id="insp-add-card">+ Thêm Vào Bộ Bài (${qty})</button>
                    ${qty > 0 ? '<button class="comic-btn btn-sm btn-wolf" id="insp-rem-card">- Gỡ 1 Lá</button>' : ''}
                  `
                      : ''
                  }
                  <button class="comic-btn btn-sm btn-paper" id="insp-close">Đóng Thẻ</button>
                </div>
              </div>
            </div>
          </div>`;
        })()
      : '';

    this.host.innerHTML = `
      <div class="comic-modal codex-box" style="position:relative;">
        <header class="codex-top">
          <div>
            <h2>🃏 CODEX THƯ VIỆN 118 LÁ BÀI MA SÓI</h2>
            <small style="font-weight:700;color:#5c4b36;">Đồng bộ trọn bộ 118 thẻ bài minh họa • Mã hóa 3 màu phe phái</small>
          </div>
          <button class="comic-btn btn-sm btn-wolf" id="codex-close-btn">✕ Đóng</button>
        </header>

        <div class="codex-toolbar">
          <div class="codex-tabs">
            <button class="codex-tab ${this.filterFaction === 'all' ? 'active' : ''}" data-faction="all">Tất Cả (${countAll})</button>
            <button class="codex-tab tab-villager ${this.filterFaction === 'villager' ? 'active' : ''}" data-faction="villager">🌿 Phe Dân Làng (${countV})</button>
            <button class="codex-tab tab-werewolf ${this.filterFaction === 'werewolf' ? 'active' : ''}" data-faction="werewolf">🐺 Phe Ma Sói (${countW})</button>
            <button class="codex-tab tab-neutral ${this.filterFaction === 'neutral' ? 'active' : ''}" data-faction="neutral">🔷 Phe Độc Lập (${countN})</button>
          </div>
          <input
            type="search"
            id="codex-search-input"
            class="codex-search"
            placeholder="Tìm tên vai trò hoặc kỹ năng..."
            value="${escapeHtml(this.searchQuery)}"
          />
        </div>

        ${deckBarHtml}

        <div class="codex-scroll">
          <div class="codex-grid-wrap" id="codex-grid">
            ${
              filtered.length === 0
                ? '<p style="grid-column:1/-1;text-align:center;padding:30px;font-weight:800;">Không tìm thấy lá bài phù hợp.</p>'
                : filtered
                    .map((r) =>
                      renderComicRoleCard(r, {
                        interactive: true,
                        selectedCount: deckCounts.get(r.id) || 0,
                      })
                    )
                    .join('')
            }
          </div>
        </div>

        ${inspectorHtml}
      </div>
    `;

    // Bind events
    this.host.querySelector('#codex-close-btn')?.addEventListener('click', () => this.close());

    this.host.querySelectorAll('.codex-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.filterFaction = (btn as HTMLElement).dataset.faction as 'all' | Faction;
        this.render();
      });
    });

    const searchInput = this.host.querySelector('#codex-search-input') as HTMLInputElement | null;
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        this.searchQuery = searchInput.value;
        this.renderGridOnly();
      });
    }

    this.host.querySelector('#codex-clear-deck')?.addEventListener('click', () => {
      this.selectedDeck = [];
      this.render();
    });

    this.host.querySelector('#codex-save-deck')?.addEventListener('click', () => {
      if (this.selectedDeck.length === this.targetDeckSize && this.onSaveCustomDeck) {
        this.onSaveCustomDeck([...this.selectedDeck]);
        this.close();
      }
    });

    this.bindGridCardClicks();

    // Inspector events + interactive 3D foil tilt
    attachCard3DTilt(this.host.querySelector('#codex-inspector-foil') as HTMLElement | null, 15);
    this.host.querySelector('#codex-inspector-backdrop')?.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).id === 'codex-inspector-backdrop') {
        this.inspectingRole = null;
        this.render();
      }
    });
    this.host.querySelector('#insp-close')?.addEventListener('click', () => {
      this.inspectingRole = null;
      this.render();
    });
    this.host.querySelector('#insp-add-card')?.addEventListener('click', () => {
      if (this.inspectingRole && this.selectedDeck.length < this.targetDeckSize) {
        this.selectedDeck.push(this.inspectingRole.id);
        this.render();
      }
    });
    this.host.querySelector('#insp-rem-card')?.addEventListener('click', () => {
      if (this.inspectingRole) {
        const idx = this.selectedDeck.lastIndexOf(this.inspectingRole.id);
        if (idx !== -1) this.selectedDeck.splice(idx, 1);
        this.render();
      }
    });
  }

  private renderGridOnly() {
    const grid = this.host.querySelector('#codex-grid');
    if (!grid) return;
    const deckCounts = new Map<string, number>();
    for (const id of this.selectedDeck) {
      deckCounts.set(id, (deckCounts.get(id) || 0) + 1);
    }
    const filtered = this.getFilteredRoles();
    grid.innerHTML =
      filtered.length === 0
        ? '<p style="grid-column:1/-1;text-align:center;padding:30px;font-weight:800;">Không tìm thấy lá bài phù hợp.</p>'
        : filtered
            .map((r) =>
              renderComicRoleCard(r, {
                interactive: true,
                selectedCount: deckCounts.get(r.id) || 0,
              })
            )
            .join('');
    this.bindGridCardClicks();
  }

  private bindGridCardClicks() {
    this.host.querySelectorAll('#codex-grid .indie-card').forEach((card) => {
      const roleId = (card as HTMLElement).dataset.roleId!;
      card.addEventListener('click', () => {
        if (this.deckBuilderMode) {
          if (this.selectedDeck.length < this.targetDeckSize) {
            this.selectedDeck.push(roleId);
            this.render();
          } else {
            this.inspectingRole = getRole(roleId);
            this.render();
          }
        } else {
          this.inspectingRole = getRole(roleId);
          this.render();
        }
      });
      card.addEventListener('contextmenu', (e) => {
        if (!this.deckBuilderMode) return;
        e.preventDefault();
        const idx = this.selectedDeck.lastIndexOf(roleId);
        if (idx !== -1) {
          this.selectedDeck.splice(idx, 1);
          this.render();
        }
      });
    });
  }
}
