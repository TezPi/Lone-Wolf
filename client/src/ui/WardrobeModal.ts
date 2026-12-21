import { AvatarConfig } from '../../../shared/types';
import {
  ACCESSORY_OPTIONS,
  EYE_OPTIONS,
  HAIR_PALETTE,
  HAT_OPTIONS,
  OUTFIT_OPTIONS,
  OUTFIT_PRIMARY_PALETTE,
  OUTFIT_SECONDARY_PALETTE,
  randomAvatar,
  SKIN_PALETTE,
} from '../../../shared/avatars';
import { WardrobePreview } from '../scene/CampfireScene';

export class WardrobeModal {
  private host: HTMLElement;
  private avatar: AvatarConfig;
  private preview: WardrobePreview | null = null;
  private onSave: (avatar: AvatarConfig) => void;

  constructor(host: HTMLElement, initial: AvatarConfig, onSave: (avatar: AvatarConfig) => void) {
    this.host = host;
    this.avatar = { ...initial };
    this.onSave = onSave;
    this.host.addEventListener('click', (e) => {
      if (e.target === this.host) this.close();
    });
  }

  public open(current: AvatarConfig) {
    this.avatar = { ...current };
    this.host.classList.remove('hidden');
    this.render();
  }

  public close() {
    this.preview?.dispose();
    this.preview = null;
    this.host.classList.add('hidden');
    this.host.innerHTML = '';
  }

  private render() {
    this.preview?.dispose();
    this.preview = null;

    const swatches = (field: keyof AvatarConfig, list: string[]) =>
      list
        .map(
          (col) =>
            `<button class="color-swatch ${this.avatar[field] === col ? 'active' : ''}" data-field="${field}" data-val="${col}" style="background:${col};" title="${col}"></button>`
        )
        .join('');

    const pills = (field: keyof AvatarConfig, list: { id: string; label: string }[]) =>
      list
        .map(
          (opt) =>
            `<button class="style-pill ${this.avatar[field] === opt.id ? 'active' : ''}" data-field="${field}" data-val="${opt.id}">${opt.label}</button>`
        )
        .join('');

    this.host.innerHTML = `
      <div class="comic-modal wardrobe-box">
        <header class="codex-top">
          <div>
            <h2>🧥 TỦ ĐỒ NHÂN VẬT 3D LOW-POLY</h2>
            <small style="font-weight:700;color:#5c4b36;">Tùy biến từ đầu đến chân để bạn bè dễ nhận diện quanh đống lửa trại</small>
          </div>
          <div style="display:flex;gap:8px;">
            <button class="comic-btn btn-sm btn-paper" id="wardrobe-random">🎲 Ngẫu Nhiên</button>
            <button class="comic-btn btn-sm btn-villager" id="wardrobe-save">✓ Lưu Trang Phục</button>
          </div>
        </header>

        <div class="wardrobe-body">
          <div class="wardrobe-stage">
            <div class="wardrobe-canvas-slot" id="wardrobe-3d-slot"></div>
            <small style="color:#cbd5e1;font-weight:700;margin-top:8px;">Kéo chuột để xoay mô hình 3D</small>
          </div>

          <div class="wardrobe-controls">
            <div class="wardrobe-group">
              <label>Mũ / Phụ Kiện Đầu</label>
              <div class="style-pill-row">${pills('hat', HAT_OPTIONS)}</div>
            </div>
            <div class="wardrobe-group">
              <label>Trang Phục (Thân Áo)</label>
              <div class="style-pill-row">${pills('outfit', OUTFIT_OPTIONS)}</div>
            </div>
            <div class="wardrobe-group">
              <label>Phụ Kiện Nhận Diện</label>
              <div class="style-pill-row">${pills('accessory', ACCESSORY_OPTIONS)}</div>
            </div>
            <div class="wardrobe-group">
              <label>Ánh Mắt / Biểu Cảm</label>
              <div class="style-pill-row">${pills('eyeStyle', EYE_OPTIONS)}</div>
            </div>
            <div class="wardrobe-group">
              <label>Màu Áo Chính</label>
              <div class="swatch-row">${swatches('primaryColor', OUTFIT_PRIMARY_PALETTE)}</div>
            </div>
            <div class="wardrobe-group">
              <label>Màu Áo Phụ / Khăn / Áo Choàng</label>
              <div class="swatch-row">${swatches('secondaryColor', OUTFIT_SECONDARY_PALETTE)}</div>
            </div>
            <div class="wardrobe-group">
              <label>Màu Da</label>
              <div class="swatch-row">${swatches('skinColor', SKIN_PALETTE)}</div>
            </div>
            <div class="wardrobe-group">
              <label>Màu Tóc & Râu</label>
              <div class="swatch-row">${swatches('hairColor', HAIR_PALETTE)}</div>
            </div>
          </div>
        </div>
      </div>
    `;

    const slot = this.host.querySelector('#wardrobe-3d-slot') as HTMLElement;
    this.preview = new WardrobePreview(slot, this.avatar);

    this.host.querySelectorAll('[data-field]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const el = btn as HTMLElement;
        const field = el.dataset.field as keyof AvatarConfig;
        const val = el.dataset.val!;
        (this.avatar as unknown as Record<string, string>)[field] = val;
        this.preview?.setAvatar(this.avatar);

        // Update active highlight without recreating WebGL context!
        const parent = el.parentElement;
        parent?.querySelectorAll('.active').forEach((a) => a.classList.remove('active'));
        el.classList.add('active');
      });
    });

    this.host.querySelector('#wardrobe-random')?.addEventListener('click', () => {
      this.avatar = randomAvatar();
      this.render();
    });

    this.host.querySelector('#wardrobe-save')?.addEventListener('click', () => {
      this.onSave({ ...this.avatar });
      this.close();
    });
  }
}
