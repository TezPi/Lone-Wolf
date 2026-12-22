import * as THREE from 'three';
import { Faction, HeldItemType } from '../../../shared/types';
import { disposeObject3D, toonMat, withOutline } from './AvatarBuilder';
import { ATLAS_COLS, ATLAS_ROWS, cardsAtlasUrl, getCardAtlasCoords } from '../ui/CardMarkup';

let sharedAtlasImage: HTMLImageElement | null = null;
const sharedAtlasWaiters: (() => void)[] = [];

function getSharedAtlasImage(): HTMLImageElement {
  if (!sharedAtlasImage) {
    sharedAtlasImage = new Image();
    sharedAtlasImage.decoding = 'async';
    sharedAtlasImage.onload = () => {
      while (sharedAtlasWaiters.length > 0) {
        sharedAtlasWaiters.shift()?.();
      }
    };
    sharedAtlasImage.src = cardsAtlasUrl;
  }
  return sharedAtlasImage;
}

function onSharedAtlasReady(cb: () => void) {
  const img = getSharedAtlasImage();
  if (img.complete && img.naturalWidth > 0) {
    cb();
  } else {
    sharedAtlasWaiters.push(cb);
  }
}

let sharedCardBackTex: THREE.CanvasTexture | null = null;

function getOrnateCardBackTexture(): THREE.CanvasTexture {
  if (sharedCardBackTex) return sharedCardBackTex;
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 240;
  const ctx = c.getContext('2d')!;

  // Rich midnight plum card stock
  const bg = ctx.createLinearGradient(0, 0, 160, 240);
  bg.addColorStop(0, '#1e172c');
  bg.addColorStop(0.5, '#161121');
  bg.addColorStop(1, '#261a32');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 160, 240);

  // Subtle crosshatch diamond card texture
  ctx.strokeStyle = 'rgba(245, 197, 66, 0.08)';
  ctx.lineWidth = 1;
  for (let i = -240; i < 400; i += 18) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 240, 240);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i, 240);
    ctx.lineTo(i + 240, 0);
    ctx.stroke();
  }

  // Thick outer dark ink + ornate double gold frame
  ctx.strokeStyle = '#f5c542';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, 140, 220);
  ctx.strokeStyle = 'rgba(245, 197, 66, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(17, 17, 126, 206);

  // Corner diamonds
  const corners = [
    [22, 22],
    [138, 22],
    [22, 218],
    [138, 218],
  ];
  ctx.fillStyle = '#f5c542';
  for (const [cx, cy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - 6);
    ctx.lineTo(cx + 6, cy);
    ctx.lineTo(cx, cy + 6);
    ctx.lineTo(cx - 6, cy);
    ctx.closePath();
    ctx.fill();
  }

  // Central glowing full moon halo
  const moonGlow = ctx.createRadialGradient(80, 108, 8, 80, 108, 52);
  moonGlow.addColorStop(0, 'rgba(255, 226, 138, 0.95)');
  moonGlow.addColorStop(0.55, 'rgba(245, 166, 35, 0.35)');
  moonGlow.addColorStop(1, 'rgba(245, 166, 35, 0)');
  ctx.fillStyle = moonGlow;
  ctx.beginPath();
  ctx.arc(80, 108, 52, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#fce7a2';
  ctx.beginPath();
  ctx.arc(80, 104, 28, 0, Math.PI * 2);
  ctx.fill();

  // Stylized low-poly howling wolf silhouette over moon
  ctx.fillStyle = '#140f1d';
  ctx.beginPath();
  ctx.moveTo(52, 146);
  ctx.lineTo(62, 118);
  ctx.lineTo(68, 104);
  ctx.lineTo(74, 88); // ear 1
  ctx.lineTo(79, 98);
  ctx.lineTo(85, 86); // ear 2
  ctx.lineTo(88, 100);
  ctx.lineTo(104, 92); // snout howling up
  ctx.lineTo(106, 98);
  ctx.lineTo(94, 110);
  ctx.lineTo(98, 124);
  ctx.lineTo(108, 146);
  ctx.closePath();
  ctx.fill();

  // Glowing crimson eye on silhouette
  ctx.fillStyle = '#ff4d54';
  ctx.beginPath();
  ctx.arc(84, 102, 2.3, 0, Math.PI * 2);
  ctx.fill();

  // Decorative stars
  ctx.fillStyle = '#fde68a';
  const stars = [
    [40, 56],
    [120, 54],
    [36, 164],
    [124, 168],
    [80, 44],
  ];
  for (const [sx, sy] of stars) {
    ctx.beginPath();
    ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Banner title
  ctx.fillStyle = '#f5c542';
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('LONE WOLF', 80, 192);

  sharedCardBackTex = new THREE.CanvasTexture(c);
  sharedCardBackTex.colorSpace = THREE.SRGBColorSpace;
  return sharedCardBackTex;
}

export function buildHeldItemMesh(item: HeldItemType): THREE.Group {
  const g = new THREE.Group();
  if (item === 'none') return g;

  switch (item) {
    case 'potion_dual': {
      // Glowing green healing vial in hand!
      const glass = withOutline(
        new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.14, 0),
          toonMat('#2EAD5B', { emissive: 0x16a34a, emissiveIntensity: 0.75, roughness: 0.2 })
        ),
        1.08
      );
      g.add(glass);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.14, 6), toonMat('#D9E4EC', { roughness: 0.3 }));
      neck.position.y = 0.16;
      g.add(neck);
      const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.06, 6), toonMat('#8C5E3C'));
      cork.position.y = 0.24;
      g.add(cork);
      break;
    }
    case 'poison_vial': {
      const glass = withOutline(
        new THREE.Mesh(
          new THREE.OctahedronGeometry(0.14, 0),
          toonMat('#9B5DE5', { emissive: 0x7c3aed, emissiveIntensity: 0.85, roughness: 0.2 })
        ),
        1.08
      );
      g.add(glass);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.14, 6), toonMat('#231E26'));
      neck.position.y = 0.15;
      g.add(neck);
      const skull = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, 0.04), new THREE.MeshBasicMaterial({ color: 0xb7f92a }));
      skull.position.set(0, 0, 0.11);
      g.add(skull);
      break;
    }
    case 'musket': {
      // Blocky stylized hunter flintlock rifle!
      const stock = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.13, 0.56), toonMat('#6B4423')), 1.07);
      stock.position.set(0, -0.02, -0.08);
      g.add(stock);
      const barrel = withOutline(
        new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.72, 6), toonMat('#4B5563', { metalness: 0.7, roughness: 0.3 })),
        1.08
      );
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.05, -0.35);
      g.add(barrel);
      const sight = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.03), toonMat('#E9C46A'));
      sight.position.set(0, 0.09, -0.68);
      g.add(sight);
      break;
    }
    case 'torch_oil': {
      // Oil flask + flaming firebrand torch for Fire Wolf / Pyromaniac!
      const handle = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.035, 0.48, 6), toonMat('#4A2E1B')), 1.08);
      g.add(handle);
      const head = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.13), toonMat('#1A1822')), 1.08);
      head.position.y = 0.25;
      g.add(head);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.3, 5), new THREE.MeshBasicMaterial({ color: 0xff6b1a }));
      flame.position.y = 0.44;
      g.add(flame);
      const core = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.18, 5), new THREE.MeshBasicMaterial({ color: 0xfff3b0 }));
      core.position.y = 0.41;
      g.add(core);
      break;
    }
    case 'crystal_ball': {
      const orb = withOutline(
        new THREE.Mesh(
          new THREE.IcosahedronGeometry(0.16, 1),
          toonMat('#5CC8FF', { emissive: 0x2563eb, emissiveIntensity: 0.9, roughness: 0.15 })
        ),
        1.07
      );
      g.add(orb);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.21, 0.014, 4, 12),
        new THREE.MeshBasicMaterial({ color: 0xa5f3fc, transparent: true, opacity: 0.65 })
      );
      ring.rotation.x = Math.PI * 0.35;
      g.add(ring);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.08, 6), toonMat('#E9C46A', { metalness: 0.5 }));
      base.position.y = -0.15;
      g.add(base);
      break;
    }
    case 'wolf_claws': {
      const clawMat = toonMat('#D9383A', { emissive: 0x9e1f22, emissiveIntensity: 0.72 });
      for (let i = -1; i <= 1; i++) {
        const claw = withOutline(new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.35, 4), clawMat), 1.09);
        claw.position.set(i * 0.085, 0.04, -0.18);
        claw.rotation.x = -Math.PI * 0.42;
        g.add(claw);
      }
      break;
    }
    case 'shield': {
      const sh = withOutline(
        new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.07, 6), toonMat('#2EAD5B', { metalness: 0.35 })),
        1.07
      );
      sh.rotation.x = Math.PI / 2;
      g.add(sh);
      const rim = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), toonMat('#F5C542', { metalness: 0.6 }));
      rim.position.z = -0.05;
      g.add(rim);
      break;
    }
    case 'candle': {
      const wax = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.28, 6), toonMat('#F4ECE1')), 1.08);
      g.add(wax);
      const fl = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.16, 5), new THREE.MeshBasicMaterial({ color: 0x7df9ff }));
      fl.position.y = 0.22;
      g.add(fl);
      break;
    }
    case 'lantern': {
      const frame = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.24, 6), toonMat('#2B2832')), 1.08);
      g.add(frame);
      const bulb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.085, 0),
        new THREE.MeshBasicMaterial({ color: 0xffcc4d })
      );
      g.add(bulb);
      break;
    }
    case 'magnifying_glass': {
      const handle = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.26, 6), toonMat('#6B4423')), 1.08);
      handle.position.y = -0.14;
      g.add(handle);
      const ring = withOutline(new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.03, 5, 10), toonMat('#E9C46A', { metalness: 0.6 })), 1.08);
      ring.position.y = 0.12;
      g.add(ring);
      const lens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.12, 0.015, 10),
        toonMat('#bae6fd', { transparent: true, opacity: 0.5, roughness: 0.1 })
      );
      lens.rotation.x = Math.PI / 2;
      lens.position.y = 0.12;
      g.add(lens);
      break;
    }
    case 'dagger': {
      const hilt = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.05), toonMat('#E9C46A'));
      g.add(hilt);
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.14, 5), toonMat('#3B2820'));
      grip.position.y = -0.09;
      g.add(grip);
      const blade = withOutline(new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.34, 4), toonMat('#CBD5E1', { metalness: 0.75, roughness: 0.25 })), 1.08);
      blade.position.y = 0.18;
      g.add(blade);
      break;
    }
    case 'flute': {
      const pipe = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.54, 6), toonMat('#D4A24C')), 1.08);
      pipe.rotation.z = Math.PI / 2.6;
      g.add(pipe);
      break;
    }
    case 'voodoo_doll': {
      const body = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.08), toonMat('#A68A64')), 1.08);
      g.add(body);
      const head = withOutline(new THREE.Mesh(new THREE.DodecahedronGeometry(0.09, 0), toonMat('#B69B74')), 1.08);
      head.position.y = 0.17;
      g.add(head);
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 4), toonMat('#E63946', { emissive: 0xe63946, emissiveIntensity: 0.6 }));
      pin.rotation.z = 0.7;
      g.add(pin);
      break;
    }
    case 'frost_orb': {
      const ice = withOutline(
        new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), toonMat('#72EFDD', { emissive: 0x06b6d4, emissiveIntensity: 0.9 })),
        1.08
      );
      g.add(ice);
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), new THREE.MeshBasicMaterial({ color: 0xe0fbfc }));
      shard.position.set(0.18, 0.12, 0);
      g.add(shard);
      break;
    }
    case 'gavel': {
      const handle = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.38, 6), toonMat('#5C3A21')), 1.08);
      g.add(handle);
      const head = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.24, 6), toonMat('#8C5E3C')), 1.08);
      head.rotation.z = Math.PI / 2;
      head.position.y = 0.2;
      g.add(head);
      break;
    }
    case 'scroll': {
      const paper = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.36, 7), toonMat('#F4ECE1')), 1.08);
      paper.rotation.z = Math.PI / 2;
      g.add(paper);
      const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 6), toonMat('#D9383A'));
      seal.position.set(0, 0.06, 0);
      g.add(seal);
      break;
    }
    case 'padlock':
    case 'key': {
      const lock = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.08), toonMat('#52525B', { metalness: 0.6 })), 1.08);
      g.add(lock);
      const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.022, 5, 8, Math.PI), toonMat('#A1A1AA', { metalness: 0.7 }));
      shackle.position.y = 0.09;
      g.add(shackle);
      break;
    }
    case 'staff': {
      // Knotted arcane wizard staff with glowing amethyst crystal!
      const rod = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.038, 0.64, 6), toonMat('#5a3921')), 1.08);
      g.add(rod);
      const prongL = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.04), toonMat('#5a3921')), 1.08);
      prongL.position.set(-0.07, 0.34, 0);
      prongL.rotation.z = 0.32;
      const prongR = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.04), toonMat('#5a3921')), 1.08);
      prongR.position.set(0.07, 0.34, 0);
      prongR.rotation.z = -0.32;
      const crystal = withOutline(
        new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), toonMat('#c084fc', { emissive: 0x9333ea, emissiveIntensity: 0.9 })),
        1.08
      );
      crystal.position.y = 0.38;
      g.add(prongL, prongR, crystal);
      break;
    }
    case 'bow_heart': {
      // Cupid's curved bow with glowing rose-heart arrow!
      const arc = withOutline(
        new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.028, 5, 10, Math.PI * 1.15), toonMat('#8c532e')),
        1.08
      );
      arc.rotation.z = -Math.PI * 0.58;
      g.add(arc);
      const arrow = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.44, 5), toonMat('#f3e5cc'));
      arrow.rotation.x = Math.PI / 2;
      arrow.position.z = -0.06;
      g.add(arrow);
      const heartTip = withOutline(
        new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), toonMat('#ff5c8a', { emissive: 0xff2a6d, emissiveIntensity: 0.8 })),
        1.08
      );
      heartTip.scale.set(1.2, 1, 0.5);
      heartTip.position.z = -0.28;
      g.add(heartTip);
      break;
    }
    case 'crown': {
      // Golden royal Mayor / Queen crown with ruby!
      const goldMat = toonMat('#f5c542', { metalness: 0.65, roughness: 0.25, emissive: 0x996515, emissiveIntensity: 0.35 });
      const band = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.1, 6), goldMat), 1.07);
      g.add(band);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const spire = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.11, 4), goldMat);
        spire.position.set(Math.cos(a) * 0.13, 0.1, Math.sin(a) * 0.13);
        g.add(spire);
      }
      const ruby = new THREE.Mesh(new THREE.OctahedronGeometry(0.04, 0), new THREE.MeshBasicMaterial({ color: 0xff4d54 }));
      ruby.position.set(0, 0.02, 0.16);
      g.add(ruby);
      break;
    }
    case 'scythe': {
      // Grim Reaper's curved crescent scythe!
      const shaft = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.72, 6), toonMat('#282530')), 1.08);
      g.add(shaft);
      const blade = withOutline(
        new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.032, 4, 8, Math.PI * 0.72), toonMat('#cbd5e1', { metalness: 0.78, roughness: 0.22 })),
        1.08
      );
      blade.position.set(0.16, 0.24, 0);
      blade.rotation.z = Math.PI * 0.35;
      g.add(blade);
      break;
    }
    case 'trap': {
      // Steel serrated hunter bear-trap!
      const steel = toonMat('#64748b', { metalness: 0.7, roughness: 0.35 });
      const jaw = withOutline(new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.032, 4, 8), steel), 1.08);
      jaw.rotation.x = Math.PI / 2;
      g.add(jaw);
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.03, 6), toonMat('#d9383a'));
      g.add(plate);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.06, 4), steel);
        tooth.position.set(Math.cos(a) * 0.15, 0.04, Math.sin(a) * 0.15);
        g.add(tooth);
      }
      break;
    }
    case 'bell': {
      // Brass Town Crier / Ringmaster handbell!
      const brass = toonMat('#eab308', { metalness: 0.65, roughness: 0.3 });
      const handle = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.2, 6), toonMat('#4a2c17')), 1.08);
      handle.position.y = 0.16;
      g.add(handle);
      const cup = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.15, 0.2, 7), brass), 1.08);
      cup.position.y = -0.02;
      g.add(cup);
      const clapper = new THREE.Mesh(new THREE.DodecahedronGeometry(0.042, 0), brass);
      clapper.position.y = -0.14;
      g.add(clapper);
      break;
    }
    case 'talisman': {
      // Glowing paper-ofuda exorcist charm with crimson sigil!
      const paper = withOutline(
        new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.28, 0.02), toonMat('#fde047', { emissive: 0xd97706, emissiveIntensity: 0.45 })),
        1.08
      );
      g.add(paper);
      const sigil1 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.025, 0.026), new THREE.MeshBasicMaterial({ color: 0xd9383a }));
      sigil1.position.y = 0.05;
      const sigil2 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.14, 0.026), new THREE.MeshBasicMaterial({ color: 0xd9383a }));
      g.add(sigil1, sigil2);
      break;
    }
    case 'mirror': {
      // Ornate gilded hand mirror!
      const gold = toonMat('#e9c46a', { metalness: 0.6, roughness: 0.3 });
      const handle = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.2, 6), gold), 1.08);
      handle.position.y = -0.16;
      g.add(handle);
      const frame = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.035, 8), gold), 1.08);
      frame.rotation.x = Math.PI / 2;
      frame.position.y = 0.08;
      g.add(frame);
      const glass = new THREE.Mesh(
        new THREE.CylinderGeometry(0.115, 0.115, 0.04, 8),
        toonMat('#93c5fd', { emissive: 0x38bdf8, emissiveIntensity: 0.5, roughness: 0.1 })
      );
      glass.rotation.x = Math.PI / 2;
      glass.position.y = 0.08;
      g.add(glass);
      break;
    }
    case 'compass': {
      // Brass adventurer compass!
      const brass = toonMat('#d4a24c', { metalness: 0.65, roughness: 0.3 });
      const body = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.06, 8), brass), 1.08);
      g.add(body);
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.065, 8), toonMat('#faf6ee'));
      g.add(dial);
      const needle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.075, 0.16), new THREE.MeshBasicMaterial({ color: 0xd9383a }));
      g.add(needle);
      break;
    }
    case 'dice': {
      // Oversized comic wooden/ivory gambler die!
      const die = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.18), toonMat('#faf6ee')), 1.08);
      die.rotation.set(0.42, 0.55, 0.2);
      const pipMat = new THREE.MeshBasicMaterial({ color: 0x18161f });
      const pip1 = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.02), pipMat);
      pip1.position.set(0, 0, 0.092);
      die.add(pip1);
      for (const s of [-0.042, 0.042]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.03), pipMat);
        p.position.set(s, 0.092, s);
        die.add(p);
      }
      g.add(die);
      break;
    }
    case 'hawk': {
      // Miniature low-poly scout falcon!
      const feather = toonMat('#8c532e', { roughness: 0.85 });
      const body = withOutline(new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.28, 5), feather), 1.08);
      body.rotation.x = Math.PI * 0.35;
      g.add(body);
      for (const side of [-1, 1]) {
        const wing = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.14), feather), 1.08);
        wing.position.set(side * 0.15, 0.04, 0);
        wing.rotation.z = side * 0.28;
        g.add(wing);
      }
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.09, 4), toonMat('#f5c542'));
      beak.rotation.x = -Math.PI / 2;
      beak.position.set(0, 0.1, -0.15);
      g.add(beak);
      break;
    }
    case 'herbs':
    default: {
      // Tied herbalist bundle with glowing emerald leaves!
      const leafMat = toonMat('#22c55e', { emissive: 0x15803d, emissiveIntensity: 0.45 });
      for (let i = -1; i <= 1; i++) {
        const leaf = withOutline(new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.28, 4), leafMat), 1.08);
        leaf.position.set(i * 0.06, 0.08, 0);
        leaf.rotation.z = -i * 0.3;
        g.add(leaf);
      }
      const tie = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.05, 6), toonMat('#b45309'));
      tie.position.y = -0.04;
      g.add(tie);
      break;
    }
  }

  return g;
}

// =========================================================================
// FIRST-PERSON ARMS RIG (Mounted directly on Camera!)
// Right Hand: Points at suspects OR lifts/throws 3D Role Item!
// Left Hand: Holds your physical illustrated Role Card with ornate Lone Wolf back & faction glow!
// =========================================================================
export interface FirstPersonHandsRig {
  root: THREE.Group;
  rightHandGroup: THREE.Group;
  rightItemMount: THREE.Group;
  pointingFinger: THREE.Group;
  leftCardGroup: THREE.Group;
  cardFrontMesh: THREE.Mesh;
  currentItem: HeldItemType;
  currentCardCode: string;
  throwAnim: number;
  cardPeekProgress: number;
  setHeldItem: (item: HeldItemType) => void;
  setCardTexture: (cardCode: string) => void;
  setCardFaction: (faction: Faction | null) => void;
  triggerActionSwing: () => void;
  update: (dt: number, elapsed: number, isPointing: boolean, peekingCard: boolean) => void;
}

export function buildFirstPersonHands(skinColor: string, sleeveColor: string): FirstPersonHandsRig {
  const root = new THREE.Group();

  // RIGHT HAND (Pointing + Held 3D Skill Item)
  const rightHandGroup = new THREE.Group();
  rightHandGroup.position.set(0.46, -0.42, -0.68);
  root.add(rightHandGroup);

  const skinMat = toonMat(skinColor, { roughness: 0.72 });
  const sleeveMat = toonMat(sleeveColor, { roughness: 0.8 });

  const forearm = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.44), sleeveMat), 1.06);
  forearm.position.set(0.02, -0.06, 0.24);
  rightHandGroup.add(forearm);

  const palm = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.13, 0.16), skinMat), 1.07);
  palm.position.set(0, 0, -0.02);
  rightHandGroup.add(palm);

  // Extended blocky pointing index finger!
  const pointingFinger = new THREE.Group();
  const fingerMesh = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 0.2), skinMat), 1.09);
  fingerMesh.position.set(-0.02, 0.02, -0.18);
  pointingFinger.add(fingerMesh);
  pointingFinger.visible = false;
  rightHandGroup.add(pointingFinger);

  const rightItemMount = new THREE.Group();
  rightItemMount.position.set(-0.02, 0.14, -0.12);
  rightHandGroup.add(rightItemMount);

  // LEFT HAND HOLDING PHYSICAL ROLE CARD (Ornate Back + Illustrated Front + Faction Rim Aura!)
  const leftCardGroup = new THREE.Group();
  leftCardGroup.position.set(-0.48, -0.58, -0.82);
  root.add(leftCardGroup);

  const cardBackTex = getOrnateCardBackTexture();
  const cardBackMat = new THREE.MeshBasicMaterial({ map: cardBackTex });
  cardBackMat.userData.sharedTexture = true;

  const cardFrontMat = new THREE.MeshBasicMaterial({ color: 0xfff5e4 });
  const cardSideMat = toonMat('#16141a');
  const cardGeo = new THREE.BoxGeometry(0.18, 0.27, 0.008);
  const cardMesh = new THREE.Mesh(cardGeo, [
    cardSideMat,
    cardSideMat,
    cardSideMat,
    cardSideMat,
    cardFrontMat,
    cardBackMat,
  ]);

  // Thick black comic rim around the physical card
  const cardRim = new THREE.Mesh(new THREE.BoxGeometry(0.196, 0.286, 0.006), toonMat('#141219'));
  cardRim.position.z = -0.002;
  leftCardGroup.add(cardRim);

  // Soft faction-colored additive aura behind the card when peeking!
  const cardAuraMat = new THREE.MeshBasicMaterial({
    color: 0x38d975,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const cardAura = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.33), cardAuraMat);
  cardAura.position.z = -0.006;
  leftCardGroup.add(cardAura);
  leftCardGroup.add(cardMesh);

  const leftThumb = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.06, 0.075), skinMat), 1.08);
  leftThumb.position.set(-0.085, -0.085, 0.025);
  leftCardGroup.add(leftThumb);

  // Use module-level cached same-origin Image (decoded once!) -> crisp 140x210 CanvasTexture
  const cardCanvas = document.createElement('canvas');
  cardCanvas.width = 140;
  cardCanvas.height = 210;
  const cardCtx = cardCanvas.getContext('2d')!;
  cardCtx.fillStyle = '#1e1a24';
  cardCtx.fillRect(0, 0, 140, 210);

  const canvasTex = new THREE.CanvasTexture(cardCanvas);
  canvasTex.colorSpace = THREE.SRGBColorSpace;
  cardFrontMat.map = canvasTex;

  let pendingCardCode = '';

  const applyAtlasSlice = (code: string) => {
    const img = getSharedAtlasImage();
    if (!img.complete || img.naturalWidth === 0) return;
    const { col, row } = getCardAtlasCoords(code);
    const cellW = img.naturalWidth / ATLAS_COLS;
    const cellH = img.naturalHeight / ATLAS_ROWS;
    cardCtx.clearRect(0, 0, 140, 210);
    cardCtx.drawImage(img, col * cellW, row * cellH, cellW, cellH, 0, 0, 140, 210);
    canvasTex.needsUpdate = true;
    cardFrontMat.needsUpdate = true;
  };

  onSharedAtlasReady(() => {
    if (pendingCardCode) applyAtlasSlice(pendingCardCode);
  });

  const rig: FirstPersonHandsRig = {
    root,
    rightHandGroup,
    rightItemMount,
    pointingFinger,
    leftCardGroup,
    cardFrontMesh: cardMesh,
    currentItem: 'none',
    currentCardCode: '',
    throwAnim: 0,
    cardPeekProgress: 0,
    setHeldItem(item: HeldItemType) {
      if (rig.currentItem === item) return;
      rig.currentItem = item;
      while (rightItemMount.children.length > 0) {
        const old = rightItemMount.children[0];
        rightItemMount.remove(old);
        disposeObject3D(old);
      }
      if (item !== 'none') {
        rightItemMount.add(buildHeldItemMesh(item));
      }
    },
    setCardTexture(cardCode: string) {
      if (!cardCode || rig.currentCardCode === cardCode) return;
      rig.currentCardCode = cardCode;
      pendingCardCode = cardCode;
      applyAtlasSlice(cardCode);
    },
    setCardFaction(faction: Faction | null) {
      const hex = faction === 'werewolf' ? 0xff4d54 : faction === 'neutral' ? 0x4ca8ff : 0x38d975;
      cardAuraMat.color.setHex(hex);
    },
    triggerActionSwing() {
      rig.throwAnim = 1.0;
    },
    update(dt: number, elapsed: number, isPointing: boolean, peekingCard: boolean) {
      const hasItem = rig.currentItem !== 'none';
      const showRight = isPointing || hasItem || rig.throwAnim > 0.01;
      pointingFinger.visible = isPointing && !hasItem;

      // Smoothly lift/lower right hand
      const targetY = showRight ? -0.26 : -0.68;
      const targetZ = isPointing ? -0.82 : -0.66;
      const bobY = Math.sin(elapsed * 2.4) * 0.012;

      if (rig.throwAnim > 0) {
        rig.throwAnim = Math.max(0, rig.throwAnim - dt * 2.6);
      }
      const swing = Math.sin(rig.throwAnim * Math.PI);

      rightHandGroup.position.y += (targetY + bobY + swing * 0.14 - rightHandGroup.position.y) * Math.min(1, dt * 11);
      rightHandGroup.position.z += (targetZ - swing * 0.28 - rightHandGroup.position.z) * Math.min(1, dt * 11);
      rightHandGroup.rotation.x = -swing * 0.55 + (isPointing ? 0.08 : 0);
      rightHandGroup.rotation.y = isPointing ? 0.22 : 0.06;

      // Tactile 3D Card Peek! (Face-down angled when tucked away -> flips crisp to front when peeking!)
      const targetPeek = peekingCard ? 1 : 0;
      rig.cardPeekProgress += (targetPeek - rig.cardPeekProgress) * Math.min(1, dt * 10);
      const p = rig.cardPeekProgress;
      leftCardGroup.position.set(
        THREE.MathUtils.lerp(-0.56, -0.31, p),
        THREE.MathUtils.lerp(-0.58, -0.19, p) + Math.sin(elapsed * 2.1) * 0.005,
        THREE.MathUtils.lerp(-0.84, -0.78, p)
      );
      leftCardGroup.rotation.set(
        THREE.MathUtils.lerp(-0.32, -0.05, p),
        THREE.MathUtils.lerp(0.65, 0.26, p) + Math.sin(elapsed * 1.8) * 0.03 * p,
        THREE.MathUtils.lerp(0.2, 0.04, p)
      );
      cardAuraMat.opacity = p * (0.28 + Math.sin(elapsed * 4.5) * 0.08);
      leftCardGroup.visible = rig.currentCardCode !== '';
    },
  };

  return rig;
}

// =========================================================================
// MULTI-LAYERED TRANSIENT 3D ROLE SKILL & DEATH VFX (Disposed cleanly on finish!)
// =========================================================================
export type VfxKind =
  | 'projectile'
  | 'burst'
  | 'beam'
  | 'potion'
  | 'gunshot'
  | 'fire_pillar'
  | 'oil_splash'
  | 'frost_shatter'
  | 'curse_vortex'
  | 'holy_shield'
  | 'truth_beam'
  | 'heart_bloom'
  | 'music_wave'
  | 'claw_slash'
  | 'poison_cloud'
  | 'soul_ascend'
  | 'shockwave'
  | 'lightning_bolt'
  | 'wood_splinters';

export interface ActiveVfx {
  mesh: THREE.Object3D;
  start: THREE.Vector3;
  end: THREE.Vector3;
  age: number;
  duration: number;
  arcHeight: number;
  kind: VfxKind;
  colorHex: number;
}

export function spawnDiegeticVfx(
  scene: THREE.Scene,
  kind: VfxKind,
  start: THREE.Vector3,
  end: THREE.Vector3,
  colorHex: number,
  duration = 1.05
): ActiveVfx {
  const g = new THREE.Group();
  let arcHeight = 0;

  switch (kind) {
    case 'potion': {
      // Spinning glowing potion bottle on parabolic throw -> splash ring on impact!
      arcHeight = 2.0;
      const bottle = new THREE.Group();
      const bulb = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.16, 0),
        new THREE.MeshBasicMaterial({ color: colorHex })
      );
      const neck = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.06, 0.14, 6),
        new THREE.MeshBasicMaterial({ color: 0xe2e8f0 })
      );
      neck.position.y = 0.16;
      bottle.add(bulb, neck);
      bottle.position.copy(start);
      bottle.userData.role = 'bottle';
      g.add(bottle);

      // Impact splash ring & bubbles (hidden until t >= 0.58)
      const impact = new THREE.Group();
      impact.position.copy(end);
      impact.visible = false;
      impact.userData.role = 'impact';
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.15, 0.42, 16),
        new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.9;
      ring.userData.role = 'ring';
      impact.add(ring);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const b = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.09, 0),
          new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.9 })
        );
        b.userData.dir = new THREE.Vector3(Math.cos(a) * 0.9, 1.2 + (i % 3) * 0.35, Math.sin(a) * 0.9);
        impact.add(b);
      }
      g.add(impact);
      break;
    }

    case 'gunshot': {
      // Muzzle starburst + golden tracer beam + rising smoke puffs + impact sparks!
      const dist = Math.max(0.2, start.distanceTo(end));
      const beamGeo = new THREE.CylinderGeometry(0.055, 0.03, dist, 6);
      beamGeo.rotateX(Math.PI / 2);
      const beam = new THREE.Mesh(
        beamGeo,
        new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending })
      );
      beam.position.copy(start).lerp(end, 0.5);
      beam.lookAt(end);
      beam.userData.role = 'beam';
      g.add(beam);

      // Muzzle flash star
      const muzzle = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.28, 0),
        new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending })
      );
      muzzle.position.copy(start);
      muzzle.userData.role = 'muzzle';
      g.add(muzzle);

      // Smoke puffs near shooter
      for (let i = 0; i < 5; i++) {
        const puff = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.14 + (i % 2) * 0.05, 0),
          new THREE.MeshBasicMaterial({ color: 0xcbd5e1, transparent: true, opacity: 0.6 })
        );
        puff.position.copy(start);
        puff.userData.role = 'smoke';
        puff.userData.dir = new THREE.Vector3((Math.random() - 0.5) * 0.7, 0.85 + Math.random() * 0.5, (Math.random() - 0.5) * 0.7);
        g.add(puff);
      }

      // Impact sparks at victim
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const sp = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.09, 0),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xff4d54 : 0xffb703, transparent: true, opacity: 0.95 })
        );
        sp.position.copy(end);
        sp.userData.role = 'spark';
        sp.userData.dir = new THREE.Vector3(Math.cos(a) * 1.4, 0.5 + Math.random() * 1.2, Math.sin(a) * 1.4);
        g.add(sp);
      }
      break;
    }

    case 'fire_pillar': {
      // Swirling towering flame vortex + rising glowing ash embers!
      g.position.set(end.x, 0.08, end.z);
      const outer = new THREE.Mesh(
        new THREE.ConeGeometry(0.85, 2.9, 7, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xff5a1f, transparent: true, opacity: 0.8, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      outer.position.y = 1.45;
      outer.userData.role = 'cone';
      const inner = new THREE.Mesh(
        new THREE.ConeGeometry(0.48, 2.3, 6),
        new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      inner.position.y = 1.15;
      inner.userData.role = 'cone';
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.3, 0.95, 16),
        new THREE.MeshBasicMaterial({ color: 0xff7b29, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.userData.role = 'ring';
      g.add(outer, inner, ring);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const ember = new THREE.Mesh(
          new THREE.BoxGeometry(0.09, 0.09, 0.09),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xff9f1c : 0xfff3b0, transparent: true, opacity: 0.95 })
        );
        ember.position.set(Math.cos(a) * 0.45, 0.3 + Math.random() * 0.6, Math.sin(a) * 0.45);
        ember.userData.role = 'ember';
        ember.userData.dir = new THREE.Vector3(Math.cos(a) * 0.6, 2.2 + Math.random() * 1.4, Math.sin(a) * 0.6);
        g.add(ember);
      }
      break;
    }

    case 'oil_splash': {
      arcHeight = 1.65;
      const glob = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.18, 0),
        new THREE.MeshBasicMaterial({ color: 0x1c1722 })
      );
      glob.position.copy(start);
      glob.userData.role = 'bottle';
      g.add(glob);

      const impact = new THREE.Group();
      impact.position.copy(end);
      impact.visible = false;
      impact.userData.role = 'impact';
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.18, 0.52, 14),
        new THREE.MeshBasicMaterial({ color: 0x261d2b, side: THREE.DoubleSide, transparent: true, opacity: 0.92 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.9;
      ring.userData.role = 'ring';
      impact.add(ring);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const drop = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.1, 0),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x1b1621 : 0xb45309, transparent: true, opacity: 0.92 })
        );
        drop.userData.dir = new THREE.Vector3(Math.cos(a) * 1.1, 0.95 + (i % 2) * 0.35, Math.sin(a) * 1.1);
        impact.add(drop);
      }
      g.add(impact);
      break;
    }

    case 'frost_shatter': {
      g.position.set(end.x, 0.1, end.z);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.25, 0.85, 12),
        new THREE.MeshBasicMaterial({ color: 0x72efdd, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.userData.role = 'ring';
      g.add(ring);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const spike = new THREE.Mesh(
          new THREE.ConeGeometry(0.16, 0.95, 4),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x72efdd : 0xe0fbfc, transparent: true, opacity: 0.88 })
        );
        spike.position.set(Math.cos(a) * 0.35, 0.35, Math.sin(a) * 0.35);
        spike.rotation.z = -Math.cos(a) * 0.45;
        spike.rotation.x = Math.sin(a) * 0.45;
        spike.userData.role = 'shard';
        spike.userData.dir = new THREE.Vector3(Math.cos(a) * 1.3, 0.8, Math.sin(a) * 1.3);
        g.add(spike);
      }
      break;
    }

    case 'curse_vortex': {
      g.position.set(end.x, 0.12, end.z);
      const runeRing = new THREE.Mesh(
        new THREE.RingGeometry(0.55, 0.88, 6),
        new THREE.MeshBasicMaterial({ color: 0xc77dff, side: THREE.DoubleSide, transparent: true, opacity: 0.92 })
      );
      runeRing.rotation.x = -Math.PI / 2;
      runeRing.userData.role = 'rune';
      const innerHex = new THREE.Mesh(
        new THREE.RingGeometry(0.25, 0.42, 6),
        new THREE.MeshBasicMaterial({ color: 0x7b2cbf, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
      );
      innerHex.rotation.x = -Math.PI / 2;
      innerHex.position.y = 0.04;
      innerHex.userData.role = 'rune';
      g.add(runeRing, innerHex);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const shard = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.11, 0),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xe0aaff : 0x9d4edd, transparent: true, opacity: 0.95 })
        );
        shard.position.set(Math.cos(a) * 0.65, 0.35 + (i % 3) * 0.3, Math.sin(a) * 0.65);
        shard.userData.role = 'spiral';
        shard.userData.angle = a;
        g.add(shard);
      }
      break;
    }

    case 'holy_shield': {
      g.position.set(end.x, 0.1, end.z);
      const dome = new THREE.Mesh(
        new THREE.CylinderGeometry(0.76, 0.82, 1.85, 8, 1, true),
        new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      dome.position.y = 0.92;
      dome.userData.role = 'dome';
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.78, 0.045, 5, 16),
        new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.95 })
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 0.25;
      halo.userData.role = 'riseRing';
      g.add(dome, halo);
      break;
    }

    case 'truth_beam': {
      g.position.set(end.x, 0.05, end.z);
      const col = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.72, 10, 8, 1, true),
        new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.45, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      col.position.y = 5;
      col.userData.role = 'dome';
      const star = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.32, 0),
        new THREE.MeshBasicMaterial({ color: 0xfff7cc, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending })
      );
      star.position.y = 2.15;
      star.userData.role = 'star';
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.45, 0.95, 12),
        new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.06;
      ring.userData.role = 'ring';
      g.add(col, star, ring);
      break;
    }

    case 'heart_bloom': {
      g.position.set(end.x, 1.35, end.z);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const heart = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.13, 0),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xff5c8a : 0xffb3c6, transparent: true, opacity: 0.95 })
        );
        heart.scale.set(1.25, 1, 0.5);
        heart.userData.role = 'spark';
        heart.userData.dir = new THREE.Vector3(Math.cos(a) * 1.05, 1.15 + (i % 3) * 0.35, Math.sin(a) * 1.05);
        g.add(heart);
      }
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.25, 0.65, 14),
        new THREE.MeshBasicMaterial({ color: 0xff5c8a, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.35;
      ring.userData.role = 'ring';
      g.add(ring);
      break;
    }

    case 'music_wave': {
      g.position.set(end.x, 1.1, end.z);
      for (let i = 0; i < 3; i++) {
        const wave = new THREE.Mesh(
          new THREE.TorusGeometry(0.45 + i * 0.25, 0.032, 4, 14),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xf5c542 : 0xc77dff, transparent: true, opacity: 0.9 })
        );
        wave.rotation.x = Math.PI / 2;
        wave.position.y = i * 0.3;
        wave.userData.role = 'wave';
        wave.userData.idx = i;
        g.add(wave);
      }
      break;
    }

    case 'claw_slash': {
      // 3 fierce diagonal glowing crimson werewolf claw blades + blood-ember spray!
      g.position.set(end.x, 1.25, end.z);
      g.lookAt(0, 1.25, 0);
      for (let i = -1; i <= 1; i++) {
        const slash = new THREE.Mesh(
          new THREE.BoxGeometry(0.085, 1.45, 0.05),
          new THREE.MeshBasicMaterial({ color: i === 0 ? 0xffccd5 : 0xff2a3c, transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending })
        );
        slash.position.set(i * 0.22, 0, 0.32);
        slash.rotation.z = -0.58;
        slash.userData.role = 'slash';
        slash.userData.idx = i + 1;
        g.add(slash);
      }
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const drop = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.1, 0),
          new THREE.MeshBasicMaterial({ color: 0xd92632, transparent: true, opacity: 0.95 })
        );
        drop.userData.role = 'spark';
        drop.userData.dir = new THREE.Vector3(Math.cos(a) * 1.4, 0.6 + Math.random() * 1.2, Math.sin(a) * 1.4);
        g.add(drop);
      }
      break;
    }

    case 'poison_cloud': {
      g.position.set(end.x, 0.4, end.z);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.25, 0.78, 12),
        new THREE.MeshBasicMaterial({ color: 0x9ef01a, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.32;
      ring.userData.role = 'ring';
      g.add(ring);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const b = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.14 + (i % 2) * 0.06, 0),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x9ef01a : 0x70e000, transparent: true, opacity: 0.82 })
        );
        b.position.set(Math.cos(a) * 0.35, (i % 3) * 0.25, Math.sin(a) * 0.35);
        b.userData.role = 'spark';
        b.userData.dir = new THREE.Vector3(Math.cos(a) * 0.55, 1.35 + (i % 3) * 0.4, Math.sin(a) * 0.55);
        g.add(b);
      }
      break;
    }

    case 'soul_ascend': {
      // Luminous cyan-white soul orb spiraling gracefully skyward with stardust!
      g.position.set(end.x, 1.25, end.z);
      const core = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.26, 0),
        new THREE.MeshBasicMaterial({ color: 0xe6ffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending })
      );
      core.userData.role = 'soulOrb';
      const halo = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.46, 0),
        new THREE.MeshBasicMaterial({ color: 0x56cfe1, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      core.add(halo);
      g.add(core);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const dust = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.07, 0),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x80ffea : 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending })
        );
        dust.userData.role = 'soulDust';
        dust.userData.angle = a;
        dust.userData.offset = i * 0.12;
        g.add(dust);
      }
      break;
    }

    case 'shockwave': {
      g.position.set(end.x, 0.14, end.z);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.4, 0.85, 24),
        new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.userData.role = 'shockwave';
      g.add(ring);
      break;
    }

    case 'lightning_bolt': {
      g.position.set(end.x, 0, end.z);
      const boltMat = new THREE.MeshBasicMaterial({ color: 0xcaf0f8, transparent: true, opacity: 1, blending: THREE.AdditiveBlending });
      let curX = 0;
      let curZ = 0;
      for (let i = 0; i < 6; i++) {
        const nextX = i === 5 ? 0 : (Math.random() - 0.5) * 1.1;
        const nextZ = i === 5 ? 0 : (Math.random() - 0.5) * 1.1;
        const seg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.85, 0.14), boltMat);
        seg.position.set((curX + nextX) / 2, 10 - i * 1.75, (curZ + nextZ) / 2);
        seg.rotation.z = (nextX - curX) * 0.45;
        seg.rotation.x = (nextZ - curZ) * 0.45;
        seg.userData.role = 'bolt';
        g.add(seg);
        curX = nextX;
        curZ = nextZ;
      }
      const flashRing = new THREE.Mesh(
        new THREE.RingGeometry(0.3, 1.1, 16),
        new THREE.MeshBasicMaterial({ color: 0x90e0ef, side: THREE.DoubleSide, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending })
      );
      flashRing.rotation.x = -Math.PI / 2;
      flashRing.position.y = 0.12;
      flashRing.userData.role = 'shockwave';
      g.add(flashRing);
      break;
    }

    case 'wood_splinters': {
      g.position.copy(end);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + Math.random() * 0.3;
        const isDust = i % 3 === 0;
        const piece = new THREE.Mesh(
          isDust ? new THREE.DodecahedronGeometry(0.14, 0) : new THREE.BoxGeometry(0.22, 0.05, 0.06),
          new THREE.MeshBasicMaterial({ color: isDust ? 0xb8a99a : 0x6b4423, transparent: true, opacity: 0.92 })
        );
        piece.userData.role = 'spark';
        piece.userData.dir = new THREE.Vector3(Math.cos(a) * (1.2 + Math.random() * 0.8), 1.0 + Math.random() * 1.4, Math.sin(a) * (1.2 + Math.random() * 0.8));
        g.add(piece);
      }
      break;
    }

    case 'beam': {
      const dist = Math.max(0.2, start.distanceTo(end));
      const geo = new THREE.CylinderGeometry(0.045, 0.045, dist, 6);
      geo.rotateX(Math.PI / 2);
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending })
      );
      m.position.copy(start).lerp(end, 0.5);
      m.lookAt(end);
      m.userData.role = 'beam';
      g.add(m);
      break;
    }

    case 'burst': {
      g.position.copy(end);
      for (let i = 0; i < 10; i++) {
        const shard = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.13, 0),
          new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.92 })
        );
        const a = (i / 10) * Math.PI * 2;
        shard.userData.role = 'spark';
        shard.userData.dir = new THREE.Vector3(Math.cos(a) * 1.2, 0.75 + (i % 3) * 0.45, Math.sin(a) * 1.2);
        g.add(shard);
      }
      break;
    }

    case 'projectile':
    default: {
      arcHeight = 1.85;
      const orb = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.16, 0),
        new THREE.MeshBasicMaterial({ color: colorHex })
      );
      orb.position.copy(start);
      orb.userData.role = 'proj';
      g.add(orb);
      break;
    }
  }

  scene.add(g);
  return {
    mesh: g,
    start: start.clone(),
    end: end.clone(),
    age: 0,
    duration,
    arcHeight,
    kind,
    colorHex,
  };
}

export function stepActiveVfx(scene: THREE.Scene, list: ActiveVfx[], dt: number) {
  for (let i = list.length - 1; i >= 0; i--) {
    const v = list[i];
    v.age += dt;
    const t = Math.min(1, v.age / v.duration);

    if (v.kind === 'potion' || v.kind === 'oil_splash') {
      const bottle = v.mesh.children.find((c) => c.userData.role === 'bottle');
      const impact = v.mesh.children.find((c) => c.userData.role === 'impact');
      if (t < 0.56) {
        const ft = t / 0.56;
        if (bottle) {
          bottle.position.lerpVectors(v.start, v.end, ft);
          bottle.position.y += Math.sin(ft * Math.PI) * v.arcHeight;
          bottle.rotation.x += dt * 11;
          bottle.rotation.z += dt * 8;
        }
      } else {
        if (bottle) bottle.visible = false;
        if (impact) {
          impact.visible = true;
          const it = (t - 0.56) / 0.44;
          impact.children.forEach((child) => {
            if (child.userData.role === 'ring') {
              child.scale.setScalar(1 + it * 2.8);
              ((child as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (1 - it) * 0.9;
            } else if (child.userData.dir) {
              child.position.addScaledVector(child.userData.dir as THREE.Vector3, dt * 1.9);
              child.scale.setScalar(Math.max(0.01, 1 - it));
            }
          });
        }
      }
    } else if (v.kind === 'projectile') {
      const orb = v.mesh.children[0];
      if (orb) {
        orb.position.lerpVectors(v.start, v.end, t);
        orb.position.y += Math.sin(t * Math.PI) * v.arcHeight;
        orb.rotation.x += dt * 9;
        orb.rotation.z += dt * 7;
      }
    } else if (v.kind === 'fire_pillar') {
      v.mesh.rotation.y += dt * 5.2;
      v.mesh.children.forEach((child) => {
        const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
        if (child.userData.role === 'cone') {
          const grow = Math.sin(Math.min(1, t * 1.35) * Math.PI);
          child.scale.set(0.6 + grow * 0.7, 0.35 + grow * 1.15, 0.6 + grow * 0.7);
          mat.opacity = Math.max(0, (1 - t) * 0.85);
        } else if (child.userData.role === 'ring') {
          child.scale.setScalar(1 + t * 2.1);
          mat.opacity = Math.max(0, (1 - t) * 0.85);
        } else if (child.userData.role === 'ember' && child.userData.dir) {
          child.position.addScaledVector(child.userData.dir as THREE.Vector3, dt * 1.4);
          child.rotation.x += dt * 6;
          mat.opacity = Math.max(0, 1 - t);
        }
      });
    } else if (v.kind === 'curse_vortex') {
      v.mesh.children.forEach((child) => {
        const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
        if (child.userData.role === 'rune') {
          child.rotation.z += dt * 3.5;
          child.scale.setScalar(0.75 + t * 1.15);
          mat.opacity = Math.sin(t * Math.PI) * 0.92;
        } else if (child.userData.role === 'spiral') {
          const a = (child.userData.angle as number) + v.age * 5.2;
          const r = 0.72 * (1 - t * 0.45);
          child.position.set(Math.cos(a) * r, 0.3 + t * 1.9, Math.sin(a) * r);
          child.rotation.y += dt * 6;
          mat.opacity = Math.max(0, 1 - t);
        }
      });
    } else if (v.kind === 'holy_shield' || v.kind === 'truth_beam') {
      v.mesh.children.forEach((child) => {
        const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
        if (child.userData.role === 'dome') {
          child.rotation.y += dt * 2.4;
          mat.opacity = Math.sin(t * Math.PI) * 0.55;
        } else if (child.userData.role === 'riseRing') {
          child.position.y = 0.25 + t * 1.85;
          child.scale.setScalar(1 + Math.sin(t * Math.PI) * 0.22);
          mat.opacity = Math.max(0, 1 - t);
        } else if (child.userData.role === 'star') {
          child.rotation.y += dt * 5;
          child.scale.setScalar(Math.sin(t * Math.PI) * 1.35);
          mat.opacity = Math.max(0, 1 - t);
        } else if (child.userData.role === 'ring') {
          child.scale.setScalar(1 + t * 1.9);
          mat.opacity = Math.max(0, 1 - t);
        }
      });
    } else if (v.kind === 'music_wave') {
      v.mesh.children.forEach((child) => {
        const idx = (child.userData.idx as number) || 0;
        const localT = Math.max(0, Math.min(1, (t - idx * 0.14) / 0.72));
        child.position.y = idx * 0.22 + localT * 1.5;
        child.scale.setScalar(0.8 + localT * 2.4);
        ((child as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.sin(localT * Math.PI) * 0.9;
      });
    } else if (v.kind === 'claw_slash') {
      v.mesh.children.forEach((child) => {
        const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
        if (child.userData.role === 'slash') {
          const idx = (child.userData.idx as number) || 0;
          const swipe = Math.min(1, Math.max(0, (t - idx * 0.06) / 0.35));
          child.scale.set(1 + swipe * 0.4, Math.max(0.05, swipe * 1.25), 1);
          mat.opacity = t < 0.45 ? 0.96 : Math.max(0, (1 - (t - 0.45) / 0.55) * 0.96);
        } else if (child.userData.dir) {
          child.position.addScaledVector(child.userData.dir as THREE.Vector3, dt * 1.9);
          child.scale.setScalar(Math.max(0.01, 1 - t));
          mat.opacity = Math.max(0, 1 - t);
        }
      });
    } else if (v.kind === 'soul_ascend') {
      v.mesh.children.forEach((child) => {
        const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
        if (child.userData.role === 'soulOrb') {
          const angle = v.age * 3.4;
          child.position.set(Math.cos(angle) * 0.25 * (1 - t * 0.5), t * 4.2, Math.sin(angle) * 0.25 * (1 - t * 0.5));
          const s = Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.85) * 1.15;
          child.scale.setScalar(Math.max(0.05, s));
          mat.opacity = Math.max(0, (1 - t * 0.85) * 0.95);
        } else if (child.userData.role === 'soulDust') {
          const a = (child.userData.angle as number) + v.age * 4.0;
          const off = (child.userData.offset as number) || 0;
          const localY = Math.max(0, t * 4.4 - off);
          const r = 0.48 * (1 - t * 0.35);
          child.position.set(Math.cos(a) * r, localY, Math.sin(a) * r);
          mat.opacity = Math.max(0, 1 - t);
        }
      });
    } else if (v.kind === 'shockwave' || v.kind === 'lightning_bolt') {
      v.mesh.children.forEach((child) => {
        const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
        if (child.userData.role === 'shockwave') {
          child.scale.setScalar(1 + t * 5.8);
          mat.opacity = Math.max(0, (1 - t) * 0.9);
        } else if (child.userData.role === 'bolt') {
          const flicker = Math.sin(v.age * 65) > -0.2 ? 1 : 0.2;
          mat.opacity = Math.max(0, (1 - t) * flicker);
        }
      });
    } else {
      // gunshot / frost_shatter / heart_bloom / poison_cloud / wood_splinters / beam / burst
      v.mesh.children.forEach((child) => {
        const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
        if (child.userData.role === 'beam') {
          mat.opacity = Math.max(0, 1 - t * 1.4);
        } else if (child.userData.role === 'muzzle') {
          child.scale.setScalar(1 + t * 2.2);
          mat.opacity = Math.max(0, 1 - t * 2.8);
        } else if (child.userData.role === 'ring') {
          child.scale.setScalar(1 + t * 2.3);
          mat.opacity = Math.max(0, 1 - t);
        } else if (child.userData.role === 'smoke' && child.userData.dir) {
          child.position.addScaledVector(child.userData.dir as THREE.Vector3, dt * 1.3);
          child.scale.setScalar(1 + t * 1.9);
          mat.opacity = Math.max(0, (1 - t) * 0.58);
        } else if (child.userData.dir) {
          child.position.addScaledVector(child.userData.dir as THREE.Vector3, dt * 2.1);
          child.rotation.x += dt * 7;
          child.rotation.z += dt * 5;
          child.scale.setScalar(Math.max(0.01, 1 - t * 0.85));
          mat.opacity = Math.max(0, 1 - t);
        }
      });
    }

    if (t >= 1) {
      scene.remove(v.mesh);
      disposeObject3D(v.mesh);
      list.splice(i, 1);
    }
  }
}
