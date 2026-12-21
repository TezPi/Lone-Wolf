import * as THREE from 'three';
import { AvatarConfig, DiegeticStatusType, EmoteType, HeldItemType } from '../../../shared/types';

const OUTLINE_MAT = new THREE.MeshBasicMaterial({
  color: 0x141219,
  side: THREE.BackSide,
});

export function toonMat(color: string | number, opts?: { roughness?: number; metalness?: number; emissive?: number; emissiveIntensity?: number; transparent?: boolean; opacity?: number }) {
  return new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    roughness: opts?.roughness ?? 0.78,
    metalness: opts?.metalness ?? 0.08,
    emissive: opts?.emissive ?? 0x000000,
    emissiveIntensity: opts?.emissiveIntensity ?? 0,
    transparent: opts?.transparent ?? false,
    opacity: opts?.opacity ?? 1,
  });
}

export function withOutline(mesh: THREE.Mesh, thickness = 1.06): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh);
  const outline = new THREE.Mesh(mesh.geometry, OUTLINE_MAT);
  outline.scale.setScalar(thickness);
  g.add(outline);
  return g;
}

export function disposeObject3D(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (m !== OUTLINE_MAT) m.dispose();
      }
    }
  });
}

export interface AvatarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headPivot: THREE.Group;
  mouthMesh: THREE.Mesh;
  leftBrow: THREE.Mesh;
  rightBrow: THREE.Mesh;
  leftEye: THREE.Mesh;
  rightEye: THREE.Mesh;
  deadEyesGroup: THREE.Group;
  tombstoneGroup: THREE.Group;
  verdictBadgeGroup: THREE.Group;
  verdictGuiltyMesh: THREE.Mesh;
  verdictInnocentMesh: THREE.Mesh;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  rightHandMount: THREE.Group;
  statusGroup: THREE.Group;
  hitBox: THREE.Mesh;
  hoverRing: THREE.Mesh;
  ghostMaterials: THREE.MeshStandardMaterial[];
  currentStatusesKey: string;
  currentHeldItem: HeldItemType;
  avatarKey: string;
  blinkTimer: number;
  phaseOffset: number;
  // Status sub-references for animation
  candleFlame?: THREE.Mesh;
  curseOrbit?: THREE.Group;
  musicGroup?: THREE.Group;
  oilGroup?: THREE.Group;
  poisonGroup?: THREE.Group;
  sleepGroup?: THREE.Group;
  heartGroup?: THREE.Group;
}

export function buildLowPolyAvatar(config: AvatarConfig, playerId: string, seated = true): AvatarRig {
  const root = new THREE.Group();
  root.userData.playerId = playerId;

  const ghostMaterials: THREE.MeshStandardMaterial[] = [];
  const makeMat = (color: string | number, opts?: Parameters<typeof toonMat>[1]) => {
    const m = toonMat(color, opts);
    ghostMaterials.push(m);
    return m;
  };

  const skinMat = makeMat(config.skinColor, { roughness: 0.72 });
  const hairMat = makeMat(config.hairColor, { roughness: 0.85 });
  const primaryMat = makeMat(config.primaryColor, { roughness: 0.76 });
  const secondaryMat = makeMat(config.secondaryColor, { roughness: 0.8 });
  const pantsMat = makeMat('#2D2A37', { roughness: 0.88 });
  const bootMat = makeMat('#4A3222', { roughness: 0.85 });
  const darkInkMat = makeMat('#18161F', { roughness: 0.5 });
  const eyeWhiteMat = makeMat('#FAF6EE', { roughness: 0.3 });

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // =========================================================================
  // LEGS (Seated on stump/log or standing in wardrobe preview)
  // =========================================================================
  const legOffsetY = seated ? 0.48 : 0.45;
  for (const side of [-1, 1]) {
    const legGroup = new THREE.Group();
    legGroup.position.set(side * 0.17, legOffsetY, 0);
    if (seated) {
      // Thigh extending forward toward campfire + lower leg going down
      const thigh = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.44), pantsMat), 1.07);
      thigh.position.set(0, 0.04, 0.18);
      legGroup.add(thigh);

      const shin = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.42, 0.2), pantsMat), 1.07);
      shin.position.set(0, -0.18, 0.34);
      legGroup.add(shin);

      const boot = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.3), bootMat), 1.07);
      boot.position.set(0, -0.38, 0.4);
      legGroup.add(boot);
    } else {
      const leg = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.52, 0.24), pantsMat), 1.07);
      leg.position.set(0, -0.14, 0);
      legGroup.add(leg);

      const boot = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.32), bootMat), 1.07);
      boot.position.set(0, -0.38, 0.05);
      legGroup.add(boot);
    }
    bodyGroup.add(legGroup);
  }

  // =========================================================================
  // TORSO & CUSTOM OUTFIT
  // =========================================================================
  const torsoY = seated ? 0.88 : 0.92;
  const torsoGeo = new THREE.CylinderGeometry(0.32, 0.38, 0.68, 6);
  const torsoMesh = new THREE.Mesh(torsoGeo, primaryMat);
  const torsoWrapped = withOutline(torsoMesh, 1.06);
  torsoWrapped.position.set(0, torsoY, 0);
  bodyGroup.add(torsoWrapped);

  // Belt
  const belt = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.11, 0.58), bootMat), 1.04);
  belt.position.set(0, torsoY - 0.18, 0);
  bodyGroup.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.08), makeMat('#E9C46A', { metalness: 0.45, roughness: 0.4 }));
  buckle.position.set(0, torsoY - 0.18, 0.29);
  bodyGroup.add(buckle);

  // Outfit-specific sculptural details
  if (config.outfit === 'cloak') {
    const cape = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.54, 0.64, 6, 1, false, Math.PI * 0.65, Math.PI * 1.7), secondaryMat), 1.05);
    cape.position.set(0, torsoY - 0.02, -0.04);
    bodyGroup.add(cape);
    const clasp = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), makeMat('#E9C46A', { metalness: 0.5 }));
    clasp.position.set(0, torsoY + 0.24, 0.31);
    bodyGroup.add(clasp);
  } else if (config.outfit === 'vest') {
    for (const side of [-1, 1]) {
      const panel = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.58, 0.14), secondaryMat), 1.06);
      panel.position.set(side * 0.17, torsoY + 0.03, 0.26);
      bodyGroup.add(panel);
    }
  } else if (config.outfit === 'sweater') {
    const collar = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.14, 7), secondaryMat), 1.06);
    collar.position.set(0, torsoY + 0.33, 0);
    bodyGroup.add(collar);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.11, 0.54), secondaryMat);
    stripe.position.set(0, torsoY + 0.06, 0);
    bodyGroup.add(stripe);
  } else if (config.outfit === 'tabard') {
    const plate = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.56, 0.56), makeMat('#7B8494', { metalness: 0.45, roughness: 0.4 })), 1.05);
    plate.position.set(0, torsoY + 0.04, 0);
    bodyGroup.add(plate);
    const crest = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), secondaryMat);
    crest.scale.set(1, 1.3, 0.4);
    crest.position.set(0, torsoY + 0.08, 0.3);
    bodyGroup.add(crest);
  } else if (config.outfit === 'robe') {
    const trim = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.66, 0.62), secondaryMat), 1.05);
    trim.position.set(0, torsoY, 0.01);
    bodyGroup.add(trim);
  } else if (config.outfit === 'flannel') {
    const stripeV = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.64, 0.58), secondaryMat);
    stripeV.position.set(0, torsoY, 0.02);
    bodyGroup.add(stripeV);
    const stripeH = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.14, 0.58), secondaryMat);
    stripeH.position.set(0, torsoY + 0.12, 0.02);
    bodyGroup.add(stripeH);
  } else if (config.outfit === 'noble') {
    for (const side of [-1, 1]) {
      const pauldron = withOutline(new THREE.Mesh(new THREE.DodecahedronGeometry(0.16, 0), makeMat('#E9C46A', { metalness: 0.45 })), 1.06);
      pauldron.position.set(side * 0.38, torsoY + 0.25, 0);
      bodyGroup.add(pauldron);
    }
    const cravat = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.26, 5), secondaryMat);
    cravat.rotation.x = Math.PI;
    cravat.position.set(0, torsoY + 0.2, 0.3);
    bodyGroup.add(cravat);
  } else {
    // tunic lace front
    const lace = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, 0.08), secondaryMat);
    lace.position.set(0, torsoY + 0.18, 0.29);
    bodyGroup.add(lace);
  }

  // =========================================================================
  // HEAD PIVOT (Tracks lookYaw & lookPitch in real time!)
  // =========================================================================
  const headPivot = new THREE.Group();
  headPivot.position.set(0, torsoY + 0.4, 0);
  bodyGroup.add(headPivot);

  // Stylized blocky miniature-toy head (slightly large for charming readability!)
  const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.58, 0.58), skinMat);
  const headWrapped = withOutline(headMesh, 1.06);
  headWrapped.position.set(0, 0.28, 0);
  headPivot.add(headWrapped);

  // Cute blocky nose
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.1), skinMat);
  nose.position.set(0, 0.24, 0.32);
  headPivot.add(nose);

  // Ears
  for (const side of [-1, 1]) {
    const ear = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 0.12), skinMat), 1.08);
    ear.position.set(side * 0.33, 0.26, 0);
    headPivot.add(ear);
  }

  // Eyes (customizable style)
  const eyeScaleY = config.eyeStyle === 'wide' ? 1.25 : config.eyeStyle === 'sharp' ? 0.72 : config.eyeStyle === 'round' ? 1.1 : 0.92;
  const eyeGeo = new THREE.BoxGeometry(0.13, 0.13 * eyeScaleY, 0.05);
  const pupilGeo = new THREE.BoxGeometry(0.07, 0.08 * eyeScaleY, 0.06);

  const leftEye = new THREE.Mesh(eyeGeo, eyeWhiteMat);
  leftEye.position.set(-0.14, 0.31, 0.29);
  const leftPupil = new THREE.Mesh(pupilGeo, darkInkMat);
  leftPupil.position.set(0, 0, 0.01);
  leftEye.add(leftPupil);
  headPivot.add(leftEye);

  const rightEye = new THREE.Mesh(eyeGeo, eyeWhiteMat);
  rightEye.position.set(0.14, 0.31, 0.29);
  const rightPupil = new THREE.Mesh(pupilGeo, darkInkMat);
  rightPupil.position.set(0, 0, 0.01);
  rightEye.add(rightPupil);
  headPivot.add(rightEye);

  // Comic X-shaped Dead / Hanging Eyes (bold cozy-spooky style!)
  const deadEyesGroup = new THREE.Group();
  const xBarGeo = new THREE.BoxGeometry(0.15, 0.036, 0.04);
  const xMat = new THREE.MeshBasicMaterial({ color: 0x16141a });
  for (const side of [-1, 1]) {
    const bar1 = new THREE.Mesh(xBarGeo, xMat);
    bar1.position.set(side * 0.14, 0.31, 0.31);
    bar1.rotation.z = Math.PI / 4;
    const bar2 = new THREE.Mesh(xBarGeo, xMat);
    bar2.position.set(side * 0.14, 0.31, 0.31);
    bar2.rotation.z = -Math.PI / 4;
    deadEyesGroup.add(bar1, bar2);
  }
  deadEyesGroup.visible = false;
  headPivot.add(deadEyesGroup);

  // Expressive eyebrows
  const browGeo = new THREE.BoxGeometry(0.16, 0.045, 0.06);
  const leftBrow = new THREE.Mesh(browGeo, hairMat);
  leftBrow.position.set(-0.14, 0.42, 0.3);
  if (config.eyeStyle === 'sharp') leftBrow.rotation.z = -0.18;
  headPivot.add(leftBrow);

  const rightBrow = new THREE.Mesh(browGeo, hairMat);
  rightBrow.position.set(0.14, 0.42, 0.3);
  if (config.eyeStyle === 'sharp') rightBrow.rotation.z = 0.18;
  headPivot.add(rightBrow);

  // Articulated mouth (animates when voice speaking!)
  const mouthMesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 0.06), darkInkMat);
  mouthMesh.position.set(0, 0.11, 0.29);
  headPivot.add(mouthMesh);

  // Hair cap (base hair visible below hats)
  const hairTop = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.18, 0.62), hairMat), 1.05);
  hairTop.position.set(0, 0.56, -0.01);
  headPivot.add(hairTop);
  const hairBack = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.42, 0.16), hairMat), 1.05);
  hairBack.position.set(0, 0.34, -0.26);
  headPivot.add(hairBack);

  // =========================================================================
  // HATS / HEADGEAR (9 stylized low-poly options)
  // =========================================================================
  if (config.hat === 'beanie') {
    const cap = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.39, 0.3, 7), primaryMat), 1.06);
    cap.position.set(0, 0.68, 0);
    headPivot.add(cap);
    const cuff = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.41, 0.12, 7), secondaryMat), 1.06);
    cuff.position.set(0, 0.56, 0);
    headPivot.add(cuff);
    const pom = withOutline(new THREE.Mesh(new THREE.DodecahedronGeometry(0.11, 0), secondaryMat), 1.08);
    pom.position.set(0, 0.87, 0);
    headPivot.add(pom);
  } else if (config.hat === 'witch') {
    const witchMat = makeMat('#2B253A', { roughness: 0.8 });
    const brim = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.62, 0.06, 8), witchMat), 1.05);
    brim.position.set(0, 0.58, 0);
    headPivot.add(brim);
    const cone = withOutline(new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.68, 7), witchMat), 1.06);
    cone.position.set(0, 0.92, -0.04);
    cone.rotation.x = -0.18;
    headPivot.add(cone);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.37, 0.09, 7), primaryMat);
    band.position.set(0, 0.64, 0);
    headPivot.add(band);
  } else if (config.hat === 'hunter') {
    const hatMat = makeMat('#3B523B', { roughness: 0.85 });
    const crown = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 0.32, 6), hatMat), 1.06);
    crown.position.set(0, 0.68, 0);
    headPivot.add(crown);
    const brim = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.06, 0.78), hatMat), 1.05);
    brim.position.set(0, 0.56, 0.06);
    headPivot.add(brim);
    const feather = withOutline(new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.36, 4), makeMat('#E63946')), 1.08);
    feather.position.set(0.34, 0.82, -0.02);
    feather.rotation.z = -0.45;
    headPivot.add(feather);
  } else if (config.hat === 'hood') {
    const hood = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.68, 0.68), primaryMat), 1.05);
    hood.position.set(0, 0.34, -0.06);
    headPivot.add(hood);
  } else if (config.hat === 'straw') {
    const strawMat = makeMat('#E9C46A', { roughness: 0.9 });
    const brim = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.66, 0.06, 9), strawMat), 1.05);
    brim.position.set(0, 0.58, 0);
    headPivot.add(brim);
    const dome = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.24, 8), strawMat), 1.06);
    dome.position.set(0, 0.71, 0);
    headPivot.add(dome);
    const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.07, 8), makeMat('#C84B31'));
    ribbon.position.set(0, 0.63, 0);
    headPivot.add(ribbon);
  } else if (config.hat === 'helm') {
    const steelMat = makeMat('#8D99AE', { metalness: 0.55, roughness: 0.35 });
    const dome = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.42, 0.68), steelMat), 1.05);
    dome.position.set(0, 0.56, 0);
    headPivot.add(dome);
    const plume = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.24, 0.52), primaryMat), 1.07);
    plume.position.set(0, 0.84, -0.05);
    headPivot.add(plume);
  } else if (config.hat === 'crown') {
    const goldMat = makeMat('#F5C542', { metalness: 0.55, roughness: 0.3 });
    const base = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.3, 0.16, 6), goldMat), 1.06);
    base.position.set(0, 0.68, 0);
    headPivot.add(base);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 4), goldMat);
      spike.position.set(Math.cos(a) * 0.27, 0.81, Math.sin(a) * 0.27);
      headPivot.add(spike);
    }
  } else if (config.hat === 'wolf_ears') {
    const furMat = makeMat('#4A4554', { roughness: 0.9 });
    const innerMat = makeMat('#D99B9B', { roughness: 0.85 });
    for (const side of [-1, 1]) {
      const ear = withOutline(new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.32, 4), furMat), 1.08);
      ear.position.set(side * 0.22, 0.74, 0.02);
      ear.rotation.z = -side * 0.22;
      headPivot.add(ear);
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 4), innerMat);
      inner.position.set(side * 0.22, 0.73, 0.06);
      inner.rotation.z = -side * 0.22;
      headPivot.add(inner);
    }
  }

  // =========================================================================
  // ACCESSORIES
  // =========================================================================
  if (config.accessory === 'glasses') {
    const rimMat = makeMat('#1D1B22', { metalness: 0.4 });
    for (const side of [-1, 1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.02, 5, 8), rimMat);
      ring.position.set(side * 0.14, 0.31, 0.31);
      headPivot.add(ring);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.025, 0.03), rimMat);
    bridge.position.set(0, 0.31, 0.31);
    headPivot.add(bridge);
  } else if (config.accessory === 'beard') {
    const beard = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.28, 0.18), hairMat), 1.06);
    beard.position.set(0, 0.06, 0.26);
    headPivot.add(beard);
  } else if (config.accessory === 'eyepatch') {
    const patch = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.15, 0.06), darkInkMat);
    patch.position.set(0.14, 0.31, 0.31);
    headPivot.add(patch);
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.04, 0.61), darkInkMat);
    strap.position.set(0, 0.34, 0);
    strap.rotation.z = 0.22;
    headPivot.add(strap);
  } else if (config.accessory === 'scarf') {
    const scarfWrap = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.36, 0.16, 7), secondaryMat), 1.06);
    scarfWrap.position.set(0, torsoY + 0.35, 0);
    bodyGroup.add(scarfWrap);
    const scarfTail = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, 0.08), secondaryMat), 1.06);
    scarfTail.position.set(0.2, torsoY + 0.16, 0.32);
    scarfTail.rotation.z = -0.12;
    bodyGroup.add(scarfTail);
  } else if (config.accessory === 'backpack') {
    const pack = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.5, 0.26), bootMat), 1.06);
    pack.position.set(0, torsoY + 0.05, -0.36);
    bodyGroup.add(pack);
    const roll = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.5, 6), secondaryMat), 1.06);
    roll.rotation.z = Math.PI / 2;
    roll.position.set(0, torsoY + 0.34, -0.34);
    bodyGroup.add(roll);
  } else if (config.accessory === 'lantern_belt') {
    const lant = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.16, 6), makeMat('#FFCC4D', { emissive: 0xffaa22, emissiveIntensity: 1.2 }));
    lant.position.set(-0.36, torsoY - 0.2, 0.16);
    bodyGroup.add(lant);
  }

  // =========================================================================
  // ARMS (Articulated for Pointing, Emotes, and Holding 3D Skill Items!)
  // =========================================================================
  const buildArm = (side: -1 | 1) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.42, torsoY + 0.24, 0);

    const sleeve = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.44, 0.2), primaryMat), 1.07);
    sleeve.position.set(0, -0.18, 0.05);
    pivot.add(sleeve);

    const hand = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.18), skinMat), 1.08);
    hand.position.set(0, -0.44, 0.08);
    pivot.add(hand);

    // Pointing finger stub (visible when pointing!)
    const mount = new THREE.Group();
    mount.position.set(0, -0.46, 0.16);
    pivot.add(mount);

    bodyGroup.add(pivot);
    return { pivot, mount };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Default cozy seated resting arm pose
  if (seated) {
    leftArm.pivot.rotation.set(-0.62, 0, 0.18);
    rightArm.pivot.rotation.set(-0.62, 0, -0.18);
  }

  // =========================================================================
  // LOW-POLY TOMBSTONE (Rises smoothly beside stump when player dies!)
  // =========================================================================
  const tombstoneGroup = new THREE.Group();
  const stoneMat = toonMat('#7a8290', { roughness: 0.92 });
  const stoneDarkMat = toonMat('#4f5662', { roughness: 0.95 });
  const slab = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.72, 0.18), stoneMat), 1.06);
  slab.position.set(0.68, 0.36, 0.12);
  slab.rotation.y = -0.25;
  slab.rotation.z = -0.05;
  tombstoneGroup.add(slab);

  const arch = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.18, 6), stoneMat), 1.06);
  arch.rotation.x = Math.PI / 2;
  arch.rotation.z = -0.05;
  arch.position.set(0.68, 0.72, 0.12);
  tombstoneGroup.add(arch);

  const baseMound = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.12, 7), stoneDarkMat), 1.05);
  baseMound.position.set(0.68, 0.05, 0.12);
  tombstoneGroup.add(baseMound);

  const crossMat = new THREE.MeshBasicMaterial({ color: 0x262933 });
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.34, 0.04), crossMat);
  crossV.position.set(0.65, 0.45, 0.22);
  crossV.rotation.y = -0.25;
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.04), crossMat);
  crossH.position.set(0.65, 0.53, 0.22);
  crossH.rotation.y = -0.25;
  tombstoneGroup.add(crossV, crossH);

  tombstoneGroup.position.y = -0.9;
  tombstoneGroup.visible = false;
  root.add(tombstoneGroup);

  // =========================================================================
  // DIEGETIC 3D VERDICT TOKEN (Red Guilty vs Green Innocent during Step 2!)
  // =========================================================================
  const verdictBadgeGroup = new THREE.Group();
  verdictBadgeGroup.position.set(0.48, 1.88, 0.42);
  const verdictGuiltyMesh = new THREE.Mesh(
    new THREE.ConeGeometry(0.16, 0.32, 4),
    new THREE.MeshBasicMaterial({ color: 0xff4d54 })
  );
  verdictGuiltyMesh.rotation.x = Math.PI;
  verdictGuiltyMesh.visible = false;

  const verdictInnocentMesh = new THREE.Mesh(
    new THREE.ConeGeometry(0.16, 0.32, 4),
    new THREE.MeshBasicMaterial({ color: 0x38d975 })
  );
  verdictInnocentMesh.visible = false;

  verdictBadgeGroup.add(verdictGuiltyMesh, verdictInnocentMesh);
  root.add(verdictBadgeGroup);

  // =========================================================================
  // DIEGETIC STATUS CONTAINER + INTERACTIVE HITBOX + HOVER RING
  // =========================================================================
  const statusGroup = new THREE.Group();
  root.add(statusGroup);

  const hoverRing = new THREE.Mesh(
    new THREE.RingGeometry(0.68, 0.86, 12),
    new THREE.MeshBasicMaterial({
      color: 0xffcc4d,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
    })
  );
  hoverRing.rotation.x = -Math.PI / 2;
  hoverRing.position.y = 0.05;
  root.add(hoverRing);

  const hitBox = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 0.62, 2.0, 8),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitBox.position.y = 1.05;
  hitBox.userData.playerId = playerId;
  root.add(hitBox);

  return {
    root,
    bodyGroup,
    headPivot,
    mouthMesh,
    leftBrow,
    rightBrow,
    leftEye,
    rightEye,
    deadEyesGroup,
    tombstoneGroup,
    verdictBadgeGroup,
    verdictGuiltyMesh,
    verdictInnocentMesh,
    leftArmPivot: leftArm.pivot,
    rightArmPivot: rightArm.pivot,
    rightHandMount: rightArm.mount,
    statusGroup,
    hitBox,
    hoverRing,
    ghostMaterials,
    currentStatusesKey: '',
    currentHeldItem: 'none',
    avatarKey: JSON.stringify(config),
    blinkTimer: 1.5 + Math.random() * 3,
    phaseOffset: Math.random() * Math.PI * 2,
  };
}

// =========================================================================
// 3D DIEGETIC STATUS PROPS (Candle, Oil Slick, Curse Runes, Frost, Jail, etc.)
// =========================================================================
export function syncDiegeticStatuses(rig: AvatarRig, statuses: DiegeticStatusType[], voteCount: number) {
  const key = `${statuses.join(',')}|v:${voteCount}`;
  if (rig.currentStatusesKey === key) return;
  rig.currentStatusesKey = key;

  // Clear previous children
  while (rig.statusGroup.children.length > 0) {
    rig.statusGroup.remove(rig.statusGroup.children[0]);
  }
  rig.candleFlame = undefined;
  rig.curseOrbit = undefined;
  rig.musicGroup = undefined;
  rig.oilGroup = undefined;
  rig.poisonGroup = undefined;
  rig.sleepGroup = undefined;
  rig.heartGroup = undefined;

  for (const st of statuses) {
    if (st === 'candle') {
      // Floating wax candle above head for Medium / Spirit roles!
      const g = new THREE.Group();
      g.position.set(0, 2.22, 0);
      const wax = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.28, 6), toonMat('#F6EFE2')), 1.1);
      g.add(wax);
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.06, 0.16, 5),
        new THREE.MeshBasicMaterial({ color: 0x7df9ff })
      );
      flame.position.y = 0.22;
      g.add(flame);
      const glow = new THREE.PointLight(0x7df9ff, 1.4, 3.2);
      glow.position.y = 0.24;
      g.add(glow);
      rig.candleFlame = flame;
      rig.statusGroup.add(g);
    } else if (st === 'oil') {
      // Dark glossy oil slick & droplets on body/ground for Pyromaniac / Fire Wolf!
      const g = new THREE.Group();
      const oilMat = new THREE.MeshStandardMaterial({
        color: 0x121018,
        roughness: 0.12,
        metalness: 0.85,
        emissive: 0x3b1808,
        emissiveIntensity: 0.35,
      });
      const puddle = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.66, 0.04, 9), oilMat);
      puddle.position.y = 0.03;
      g.add(puddle);
      for (let i = 0; i < 6; i++) {
        const drop = new THREE.Mesh(new THREE.DodecahedronGeometry(0.075, 0), oilMat);
        const a = (i / 6) * Math.PI * 2;
        drop.position.set(Math.cos(a) * 0.36, 0.75 + (i % 3) * 0.24, Math.sin(a) * 0.34);
        g.add(drop);
      }
      rig.oilGroup = g;
      rig.statusGroup.add(g);
    } else if (st === 'curse') {
      // Orbiting dark voodoo runes around cursed target
      const g = new THREE.Group();
      g.position.y = 1.35;
      const runeMat = new THREE.MeshBasicMaterial({ color: 0xc77dff });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), runeMat);
        shard.position.set(Math.cos(a) * 0.62, Math.sin(i) * 0.15, Math.sin(a) * 0.62);
        g.add(shard);
      }
      rig.curseOrbit = g;
      rig.statusGroup.add(g);
    } else if (st === 'heart') {
      const g = new THREE.Group();
      g.position.set(0, 2.15, 0);
      const heartMat = new THREE.MeshBasicMaterial({ color: 0xff5c8a });
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), heartMat);
      gem.scale.set(1.2, 1, 0.5);
      g.add(gem);
      rig.heartGroup = g;
      rig.statusGroup.add(g);
    } else if (st === 'music') {
      const g = new THREE.Group();
      g.position.set(0, 2.05, 0);
      const noteMat = new THREE.MeshBasicMaterial({ color: 0xf5c542 });
      for (let i = 0; i < 3; i++) {
        const note = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.04), noteMat);
        note.position.set((i - 1) * 0.24, (i % 2) * 0.15, 0.1);
        g.add(note);
      }
      rig.musicGroup = g;
      rig.statusGroup.add(g);
    } else if (st === 'shield') {
      const ring = new THREE.Mesh(
        new THREE.CylinderGeometry(0.68, 0.68, 0.9, 6, 1, true),
        new THREE.MeshBasicMaterial({ color: 0x52d17c, transparent: true, opacity: 0.24, side: THREE.DoubleSide })
      );
      ring.position.y = 0.85;
      rig.statusGroup.add(ring);
    } else if (st === 'jail') {
      const barMat = toonMat('#393E46', { metalness: 0.65, roughness: 0.35 });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.95, 5), barMat);
        bar.position.set(Math.cos(a) * 0.62, 0.98, Math.sin(a) * 0.62);
        rig.statusGroup.add(bar);
      }
    } else if (st === 'frost') {
      const iceMat = toonMat('#72EFDD', { transparent: true, opacity: 0.55, roughness: 0.15, metalness: 0.2 });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const shard = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.72, 4), iceMat);
        shard.position.set(Math.cos(a) * 0.45, 0.36, Math.sin(a) * 0.45);
        shard.rotation.z = Math.cos(a) * 0.28;
        shard.rotation.x = Math.sin(a) * 0.28;
        rig.statusGroup.add(shard);
      }
    } else if (st === 'poison') {
      const g = new THREE.Group();
      const pMat = new THREE.MeshBasicMaterial({ color: 0x9ef01a });
      for (let i = 0; i < 4; i++) {
        const b = new THREE.Mesh(new THREE.DodecahedronGeometry(0.07, 0), pMat);
        b.position.set(Math.cos(i * 1.6) * 0.42, 0.7 + i * 0.3, Math.sin(i * 1.6) * 0.42);
        g.add(b);
      }
      rig.poisonGroup = g;
      rig.statusGroup.add(g);
    } else if (st === 'sleep') {
      const g = new THREE.Group();
      g.position.set(0.25, 2.05, 0.1);
      const zMat = new THREE.MeshBasicMaterial({ color: 0xa0c4ff });
      for (let i = 0; i < 3; i++) {
        const cube = new THREE.Mesh(new THREE.BoxGeometry(0.09 - i * 0.015, 0.09 - i * 0.015, 0.04), zMat);
        cube.position.set(i * 0.12, i * 0.18, 0);
        g.add(cube);
      }
      rig.sleepGroup = g;
      rig.statusGroup.add(g);
    } else if (st === 'crown') {
      const cr = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.11, 0),
        toonMat('#F5C542', { emissive: 0xc98a10, emissiveIntensity: 0.5, metalness: 0.6 })
      );
      cr.position.set(0, 2.25, 0);
      rig.statusGroup.add(cr);
    } else if (st === 'trap') {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.55, 0.05, 4, 8),
        toonMat('#D9383A', { emissive: 0x9e1f22, emissiveIntensity: 0.6 })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.08;
      rig.statusGroup.add(ring);
    } else if (st === 'fog') {
      const fogMat = toonMat('#B8C4D4', { transparent: true, opacity: 0.45 });
      for (let i = 0; i < 5; i++) {
        const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), fogMat);
        const a = (i / 5) * Math.PI * 2;
        puff.position.set(Math.cos(a) * 0.35, 0.7 + (i % 2) * 0.35, Math.sin(a) * 0.35);
        rig.statusGroup.add(puff);
      }
    }
  }

  // Diegetic floating vote orbs directly in front of player receiving votes!
  if (voteCount > 0) {
    const pipGroup = new THREE.Group();
    pipGroup.position.set(0, 2.08, 0.32);
    const orbMat = new THREE.MeshBasicMaterial({ color: 0xff5a5f });
    const count = Math.min(voteCount, 10);
    const span = (count - 1) * 0.16;
    for (let i = 0; i < count; i++) {
      const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.068, 0), orbMat);
      orb.position.x = -span / 2 + i * 0.16;
      pipGroup.add(orb);
    }
    rig.statusGroup.add(pipGroup);
  }
}

export function animateAvatarRig(
  rig: AvatarRig,
  dt: number,
  elapsed: number,
  state: {
    alive: boolean;
    sleeping: boolean;
    isHanging: boolean;
    hangProgress: number;
    isOnStand: boolean;
    verdictVote: 'guilty' | 'innocent' | null;
    lookYaw: number;
    lookPitch: number;
    speaking: boolean;
    speechLevel: number;
    emote: EmoteType;
    pointingTargetPos: THREE.Vector3 | null;
    isHovered: boolean;
    isSelected: boolean;
  }
) {
  const t = elapsed + rig.phaseOffset;

  // Alive vs Ghostly Spirit vs Hanging opacity & tint
  const isGhost = !state.alive;
  const targetOpacity = isGhost ? 0.36 : state.isHanging && state.hangProgress > 0.72 ? 0.62 : 1;
  for (const m of rig.ghostMaterials) {
    const shouldTrans = isGhost || (state.isHanging && state.hangProgress > 0.72);
    if (m.transparent !== shouldTrans) {
      m.transparent = shouldTrans;
      m.needsUpdate = true;
    }
    m.opacity += (targetOpacity - m.opacity) * Math.min(1, dt * 6);
    if (isGhost) {
      m.emissive.setHex(0x1f4e6e);
      m.emissiveIntensity = 0.45;
    } else if (state.isHanging && state.hangProgress > 0.45) {
      m.emissive.setHex(0x7a1216);
      m.emissiveIntensity = 0.28 + Math.sin(elapsed * 18) * 0.14;
    } else {
      m.emissive.setHex(0x000000);
      m.emissiveIntensity = 0;
    }
  }

  // Rising Low-Poly Tombstone beside stump when dead!
  if (isGhost) {
    rig.tombstoneGroup.visible = true;
    rig.tombstoneGroup.position.y += (0 - rig.tombstoneGroup.position.y) * Math.min(1, dt * 5);
  } else {
    rig.tombstoneGroup.position.y = -0.9;
    rig.tombstoneGroup.visible = false;
  }

  // Body Posture: Gallows Hanging > Ghost Float > Night Sleeping > Normal Seated
  if (state.isHanging) {
    const lift = THREE.MathUtils.smoothstep(state.hangProgress, 0.08, 0.58);
    const swayAmp = state.hangProgress > 0.45 ? 0.11 : 0.04;
    rig.bodyGroup.position.y = THREE.MathUtils.lerp(0.05, 1.05, lift) + Math.sin(elapsed * 5.2) * 0.025;
    rig.bodyGroup.rotation.z = Math.sin(elapsed * 4.2) * swayAmp;
    rig.bodyGroup.rotation.x = 0.12;
  } else if (isGhost) {
    rig.bodyGroup.position.y = 0.26 + Math.sin(t * 2.1) * 0.08;
    rig.bodyGroup.rotation.x = 0.08;
    rig.bodyGroup.rotation.z += (0 - rig.bodyGroup.rotation.z) * Math.min(1, dt * 8);
  } else if (state.sleeping) {
    rig.bodyGroup.position.y = Math.sin(t * 1.1) * 0.014;
    rig.bodyGroup.rotation.x += (0.12 - rig.bodyGroup.rotation.x) * Math.min(1, dt * 6);
    rig.bodyGroup.rotation.z += (0 - rig.bodyGroup.rotation.z) * Math.min(1, dt * 8);
  } else {
    const speakLean = state.speaking || state.isOnStand ? 0.09 : 0;
    rig.bodyGroup.position.y = Math.sin(t * 1.9) * 0.025;
    rig.bodyGroup.rotation.x += (speakLean - rig.bodyGroup.rotation.x) * Math.min(1, dt * 8);
    rig.bodyGroup.rotation.z += (0 - rig.bodyGroup.rotation.z) * Math.min(1, dt * 8);
  }

  // Head Tracking / Night Sleep Bow / Gallows Limp Tilt
  let targetYaw = THREE.MathUtils.clamp(state.lookYaw, -1.35, 1.35);
  let targetPitch = -THREE.MathUtils.clamp(state.lookPitch, -0.45, 0.45);
  let targetRoll = 0;

  if (state.isHanging) {
    targetYaw = Math.sin(elapsed * 3.1) * 0.18;
    targetPitch = state.hangProgress > 0.48 ? 0.36 : -0.14;
    targetRoll = state.hangProgress > 0.48 ? 0.34 : 0;
  } else if (state.sleeping && state.alive) {
    targetYaw = 0;
    targetPitch = 0.46; // Bowed head sleeping discipline!
  } else {
    if (state.emote === 'nod') targetPitch -= Math.sin(elapsed * 11) * 0.26;
    if (state.emote === 'shake') targetYaw += Math.sin(elapsed * 12) * 0.34;
  }

  rig.headPivot.rotation.y += (targetYaw - rig.headPivot.rotation.y) * Math.min(1, dt * 10);
  rig.headPivot.rotation.x += (targetPitch - rig.headPivot.rotation.x) * Math.min(1, dt * 9);
  rig.headPivot.rotation.z += (targetRoll - rig.headPivot.rotation.z) * Math.min(1, dt * 8);

  // Eyes: Dead X-Eyes vs Tightly Closed Sleeping Eyelids vs Natural Blink!
  const showDeadX = isGhost || (state.isHanging && state.hangProgress > 0.45);
  rig.deadEyesGroup.visible = showDeadX;
  rig.leftEye.visible = !showDeadX;
  rig.rightEye.visible = !showDeadX;

  if (!showDeadX) {
    if (state.sleeping) {
      rig.leftEye.scale.y += (0.07 - rig.leftEye.scale.y) * Math.min(1, dt * 14);
      rig.rightEye.scale.y += (0.07 - rig.rightEye.scale.y) * Math.min(1, dt * 14);
    } else {
      rig.blinkTimer -= dt;
      if (rig.blinkTimer <= 0) rig.blinkTimer = 2.2 + Math.random() * 3.5;
      const blinkScale = rig.blinkTimer < 0.12 ? 0.12 : 1;
      rig.leftEye.scale.y += (blinkScale - rig.leftEye.scale.y) * Math.min(1, dt * 20);
      rig.rightEye.scale.y += (blinkScale - rig.rightEye.scale.y) * Math.min(1, dt * 20);
    }
  }

  // Eyebrows react to pointing / suspicious / gasp / sleeping
  const browTilt = state.sleeping
    ? -0.06
    : state.pointingTargetPos || state.emote === 'suspicious'
      ? 0.24
      : state.emote === 'gasp' || state.isHanging
        ? -0.22
        : 0;
  rig.leftBrow.rotation.z += (-browTilt - rig.leftBrow.rotation.z) * Math.min(1, dt * 10);
  rig.rightBrow.rotation.z += (browTilt - rig.rightBrow.rotation.z) * Math.min(1, dt * 10);

  // Mouth Animation
  const mouthOpen = state.isHanging
    ? 2.4
    : state.sleeping
      ? 0.45
      : state.speaking
        ? 0.9 + Math.abs(Math.sin(elapsed * 18 + rig.phaseOffset)) * (1.8 + state.speechLevel * 2.2)
        : state.emote === 'gasp' || state.emote === 'laugh'
          ? 2.2
          : 0.7;
  rig.mouthMesh.scale.y += (mouthOpen - rig.mouthMesh.scale.y) * Math.min(1, dt * 18);

  // 3D Verdict Token above voter's hand
  rig.verdictGuiltyMesh.visible = state.alive && state.verdictVote === 'guilty';
  rig.verdictInnocentMesh.visible = state.alive && state.verdictVote === 'innocent';
  if (rig.verdictGuiltyMesh.visible || rig.verdictInnocentMesh.visible) {
    rig.verdictBadgeGroup.position.y = 1.9 + Math.sin(elapsed * 5) * 0.08;
    rig.verdictBadgeGroup.rotation.y = elapsed * 2.2;
  }

  // Arms: Hanging Limp > Sleeping Hands on Lap > Verdict > Pointing > Emotes > Rest
  let rRotX = -0.62;
  let rRotY = 0;
  let rRotZ = -0.18;
  let lRotX = -0.62;
  let lRotZ = 0.18;

  if (state.isHanging) {
    const limp = state.hangProgress > 0.48;
    rRotX = limp ? 0.12 : -2.1;
    rRotZ = limp ? -0.12 : -0.35;
    lRotX = limp ? 0.12 : -2.1;
    lRotZ = limp ? 0.12 : 0.35;
  } else if (state.alive && state.sleeping) {
    rRotX = -0.46;
    rRotZ = -0.05;
    lRotX = -0.46;
    lRotZ = 0.05;
  } else if (state.alive && state.verdictVote) {
    rRotX = state.verdictVote === 'guilty' ? -1.45 : -2.15;
    rRotZ = state.verdictVote === 'guilty' ? 0.08 : -0.15;
  } else if (state.alive && state.pointingTargetPos) {
    const localTarget = rig.root.worldToLocal(state.pointingTargetPos.clone());
    const dx = localTarget.x - 0.42;
    const dz = localTarget.z;
    const aimYaw = Math.atan2(dx, dz);
    rRotX = -Math.PI * 0.48 + Math.sin(elapsed * 5) * 0.04;
    rRotY = THREE.MathUtils.clamp(aimYaw, -1.25, 1.25);
    rRotZ = 0;
  } else if (state.alive && state.emote === 'wave') {
    rRotX = -2.4;
    rRotZ = -0.35 + Math.sin(elapsed * 12) * 0.35;
  } else if (state.alive && state.emote === 'shrug') {
    rRotX = -1.2;
    rRotZ = -0.85;
    lRotX = -1.2;
    lRotZ = 0.85;
  } else if (state.alive && state.emote === 'clap') {
    rRotX = -1.3;
    rRotZ = 0.35 + Math.sin(elapsed * 14) * 0.25;
    lRotX = -1.3;
    lRotZ = -0.35 - Math.sin(elapsed * 14) * 0.25;
  } else if (state.alive && state.emote === 'gasp') {
    rRotX = -1.85;
    rRotZ = 0.22;
    lRotX = -1.85;
    lRotZ = -0.22;
  } else if (state.alive && (state.speaking || state.isOnStand)) {
    rRotX = -0.95 + Math.sin(elapsed * 6.5) * 0.18;
    lRotX = -0.85 + Math.cos(elapsed * 5.8) * 0.15;
  }

  rig.rightArmPivot.rotation.x += (rRotX - rig.rightArmPivot.rotation.x) * Math.min(1, dt * 10);
  rig.rightArmPivot.rotation.y += (rRotY - rig.rightArmPivot.rotation.y) * Math.min(1, dt * 10);
  rig.rightArmPivot.rotation.z += (rRotZ - rig.rightArmPivot.rotation.z) * Math.min(1, dt * 10);
  rig.leftArmPivot.rotation.x += (lRotX - rig.leftArmPivot.rotation.x) * Math.min(1, dt * 10);
  rig.leftArmPivot.rotation.z += (lRotZ - rig.leftArmPivot.rotation.z) * Math.min(1, dt * 10);

  // Hover & Selection Ring on Ground
  const ringMat = rig.hoverRing.material as THREE.MeshBasicMaterial;
  const targetRingOp = state.isOnStand ? 0.95 : state.isSelected ? 0.92 : state.isHovered ? 0.65 : 0;
  ringMat.opacity += (targetRingOp - ringMat.opacity) * Math.min(1, dt * 12);
  ringMat.color.setHex(state.isHanging ? 0xd9383a : state.isOnStand ? 0xf5c542 : state.isSelected ? 0xff5a5f : 0xf5c542);
  rig.hoverRing.rotation.z = elapsed * (state.isOnStand ? 1.8 : 0.7);

  // Animate diegetic status effects
  if (rig.candleFlame) {
    rig.candleFlame.scale.set(1 + Math.sin(elapsed * 16) * 0.14, 1 + Math.cos(elapsed * 19) * 0.2, 1);
  }
  if (rig.curseOrbit) {
    rig.curseOrbit.rotation.y = elapsed * 1.8;
  }
  if (rig.musicGroup) {
    rig.musicGroup.position.y = 2.05 + Math.sin(elapsed * 3.5) * 0.12;
  }
  if (rig.heartGroup) {
    const s = 1 + Math.sin(elapsed * 5) * 0.14;
    rig.heartGroup.scale.setScalar(s);
    rig.heartGroup.rotation.y = elapsed * 1.4;
  }
  if (rig.poisonGroup) {
    rig.poisonGroup.rotation.y = elapsed * 1.2;
    rig.poisonGroup.position.y = Math.sin(elapsed * 3) * 0.08;
  }
  if (rig.sleepGroup) {
    rig.sleepGroup.position.y = 2.02 + Math.sin(elapsed * 2.2) * 0.1;
  }
}
