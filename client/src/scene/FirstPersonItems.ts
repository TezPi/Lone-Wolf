import * as THREE from 'three';
import { HeldItemType } from '../../../shared/types';
import { toonMat, withOutline } from './AvatarBuilder';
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
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.08, 6), toonMat('#E9C46A', { metalness: 0.5 }));
      base.position.y = -0.15;
      g.add(base);
      break;
    }
    case 'wolf_claws': {
      const clawMat = toonMat('#D9383A', { emissive: 0x9e1f22, emissiveIntensity: 0.65 });
      for (let i = -1; i <= 1; i++) {
        const claw = withOutline(new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.32, 4), clawMat), 1.09);
        claw.position.set(i * 0.08, 0.04, -0.18);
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
    default: {
      // Staff / Talisman / Dice / Trap / Herbs / Crown / Bell / Scythe / Bow / Compass / Mirror / Hawk
      const colorMap: Partial<Record<HeldItemType, string>> = {
        staff: '#8B5CF6',
        bow_heart: '#FF5C8A',
        trap: '#71717A',
        crown: '#F5C542',
        dice: '#FAF6EE',
        bell: '#E9C46A',
        talisman: '#F59E0B',
        mirror: '#93C5FD',
        compass: '#D4A24C',
        scythe: '#64748B',
        hawk: '#92400E',
        herbs: '#22C55E',
      };
      const emblem = withOutline(
        new THREE.Mesh(
          new THREE.OctahedronGeometry(0.14, 0),
          toonMat(colorMap[item] || '#F5C542', { emissive: 0x332211, emissiveIntensity: 0.4 })
        ),
        1.08
      );
      g.add(emblem);
      break;
    }
  }

  return g;
}

// =========================================================================
// FIRST-PERSON ARMS RIG (Mounted directly on Camera!)
// Right Hand: Points at suspects OR lifts/throws 3D Role Item!
// Left Hand: Holds your physical illustrated Role Card when peeking!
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
  cardPeekProgress: number; // 0 = lowered at bottom-left, 1 = held in front of face
  setHeldItem: (item: HeldItemType) => void;
  setCardTexture: (cardCode: string) => void;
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

  // LEFT HAND HOLDING PHYSICAL ROLE CARD!
  const leftCardGroup = new THREE.Group();
  leftCardGroup.position.set(-0.48, -0.58, -0.82);
  root.add(leftCardGroup);

  const cardBackMat = toonMat('#241c2c', { roughness: 0.85 });
  const cardFrontMat = new THREE.MeshBasicMaterial({
    color: 0xfff5e4,
  });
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
  const cardRim = new THREE.Mesh(new THREE.BoxGeometry(0.195, 0.285, 0.006), toonMat('#141219'));
  cardRim.position.z = -0.003;
  leftCardGroup.add(cardRim);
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
        rightItemMount.remove(rightItemMount.children[0]);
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

      // Tactile 3D Card Peek!
      const targetPeek = peekingCard ? 1 : 0;
      rig.cardPeekProgress += (targetPeek - rig.cardPeekProgress) * Math.min(1, dt * 10);
      const p = rig.cardPeekProgress;
      // Resting: tiny card corner at bottom-left; Peeking: cleanly tilted lower-left leaving players across the fire unobstructed!
      leftCardGroup.position.set(
        THREE.MathUtils.lerp(-0.56, -0.32, p),
        THREE.MathUtils.lerp(-0.58, -0.2, p) + Math.sin(elapsed * 2.1) * 0.005,
        THREE.MathUtils.lerp(-0.84, -0.8, p)
      );
      leftCardGroup.rotation.set(
        THREE.MathUtils.lerp(-0.3, -0.06, p),
        THREE.MathUtils.lerp(0.35, 0.28, p),
        THREE.MathUtils.lerp(0.18, 0.05, p)
      );
      leftCardGroup.visible = rig.currentCardCode !== '';
    },
  };

  return rig;
}

// =========================================================================
// TRANSIENT 3D VFX BURSTS (Thrown Potions, Firebursts, Gunshots, Shield Glows)
// =========================================================================
export interface ActiveVfx {
  mesh: THREE.Object3D;
  start: THREE.Vector3;
  end: THREE.Vector3;
  age: number;
  duration: number;
  arcHeight: number;
  kind: 'projectile' | 'burst' | 'beam';
}

export function spawnDiegeticVfx(
  scene: THREE.Scene,
  kind: 'projectile' | 'burst' | 'beam',
  start: THREE.Vector3,
  end: THREE.Vector3,
  colorHex: number,
  duration = 0.9
): ActiveVfx {
  let mesh: THREE.Object3D;
  if (kind === 'beam') {
    const dist = start.distanceTo(end);
    const geo = new THREE.CylinderGeometry(0.04, 0.04, dist, 5);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.95 });
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(start).lerp(end, 0.5);
    m.lookAt(end);
    mesh = m;
  } else if (kind === 'burst') {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.9 });
    for (let i = 0; i < 8; i++) {
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), mat);
      const a = (i / 8) * Math.PI * 2;
      shard.userData.dir = new THREE.Vector3(Math.cos(a), 0.7 + (i % 3) * 0.4, Math.sin(a)).normalize();
      g.add(shard);
    }
    g.position.copy(end);
    mesh = g;
  } else {
    const m = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.16, 0),
      new THREE.MeshBasicMaterial({ color: colorHex })
    );
    m.position.copy(start);
    mesh = m;
  }

  scene.add(mesh);
  return {
    mesh,
    start: start.clone(),
    end: end.clone(),
    age: 0,
    duration,
    arcHeight: kind === 'projectile' ? 1.8 : 0,
    kind,
  };
}

export function stepActiveVfx(scene: THREE.Scene, list: ActiveVfx[], dt: number) {
  for (let i = list.length - 1; i >= 0; i--) {
    const v = list[i];
    v.age += dt;
    const t = Math.min(1, v.age / v.duration);

    if (v.kind === 'projectile') {
      v.mesh.position.lerpVectors(v.start, v.end, t);
      v.mesh.position.y += Math.sin(t * Math.PI) * v.arcHeight;
      v.mesh.rotation.x += dt * 9;
      v.mesh.rotation.z += dt * 7;
    } else if (v.kind === 'burst') {
      v.mesh.children.forEach((child) => {
        const dir = child.userData.dir as THREE.Vector3;
        child.position.addScaledVector(dir, dt * 2.4);
        child.scale.setScalar(Math.max(0.01, 1 - t));
      });
    } else if (v.kind === 'beam') {
      const mat = (v.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial;
      mat.opacity = 1 - t;
    }

    if (t >= 1) {
      scene.remove(v.mesh);
      list.splice(i, 1);
    }
  }
}
