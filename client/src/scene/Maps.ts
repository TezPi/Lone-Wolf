import * as THREE from 'three';
import { MapId } from '../../../shared/types';
import { toonMat, withOutline } from './AvatarBuilder';

export interface CampfireMapHandles {
  group: THREE.Group;
  fireLight: THREE.PointLight;
  bounceLight: THREE.PointLight;
  moonLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  flames: THREE.Mesh[];
  smokePuffs: THREE.Mesh[];
  sparks: THREE.Points;
  sparkVelocities: Float32Array;
  fireflies?: THREE.Points;
  moonMesh?: THREE.Mesh;
  moonHalo?: THREE.Mesh;
  lanternSwingers: THREE.Object3D[];
  crystalMats: THREE.MeshStandardMaterial[];
  seatsGroup: THREE.Group;
  skyColorNight: THREE.Color;
  skyColorDay: THREE.Color;
  fogColorNight: THREE.Color;
  fogColorDay: THREE.Color;
  update: (dt: number, elapsed: number, dayFactor: number, stormActive: boolean, bloodMoon: boolean) => void;
}

export const CAMPFIRE_SEAT_RADIUS = 4.5;

function createRadialGlowTexture(innerHex: string, outerRgba: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, innerHex);
  g.addColorStop(0.45, outerRgba);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildCampfireMap(mapId: MapId): CampfireMapHandles {
  const group = new THREE.Group();
  const seatsGroup = new THREE.Group();
  group.add(seatsGroup);

  const lanternSwingers: THREE.Object3D[] = [];
  const crystalMats: THREE.MeshStandardMaterial[] = [];

  // =========================================================================
  // LIGHTING (Radial Composition: Warm Orange Center + Cool Dark Periphery)
  // =========================================================================
  const hemiLight = new THREE.HemisphereLight(0x2d436e, 0x0e111f, 0.62);
  group.add(hemiLight);

  const moonLight = new THREE.DirectionalLight(0x7aa4eb, 0.78);
  moonLight.position.set(-14, 22, -16);
  moonLight.castShadow = false;
  group.add(moonLight);

  // Warm rim backlight for crisp low-poly faceted silhouettes
  const fireLight = new THREE.PointLight(0xff842b, 5.6, 22, 1.4);
  fireLight.position.set(0, 1.55, 0);
  fireLight.castShadow = false;
  group.add(fireLight);

  const bounceLight = new THREE.PointLight(0xff521b, 2.5, 11, 1.7);
  bounceLight.position.set(0, 0.48, 0);
  group.add(bounceLight);

  // =========================================================================
  // CENTRAL CAMPFIRE DIORAMA (Ember Bed, Coals, Stones, Logs, Tripod, Flames, Smoke, Sparks)
  // =========================================================================
  const fireGroup = new THREE.Group();
  group.add(fireGroup);

  // Soft warm painted firelight pool on the ground around campfire (zero shadow cost!)
  const firePoolTex = createRadialGlowTexture('rgba(255, 138, 43, 0.55)', 'rgba(255, 92, 22, 0.16)');
  const firePool = new THREE.Mesh(
    new THREE.PlaneGeometry(11.5, 11.5),
    new THREE.MeshBasicMaterial({
      map: firePoolTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  firePool.rotation.x = -Math.PI / 2;
  firePool.position.y = 0.03;
  fireGroup.add(firePool);

  // Inner ash & ember disc
  const emberBed = new THREE.Mesh(
    new THREE.CylinderGeometry(0.95, 1.18, 0.14, 10),
    toonMat('#361209', { emissive: 0xe6400e, emissiveIntensity: 0.85, roughness: 0.88 })
  );
  emberBed.position.y = 0.05;
  fireGroup.add(emberBed);

  // Glowing hot charcoal nuggets nestled inside pit
  const coalMat = toonMat('#240d08', { emissive: 0xff5400, emissiveIntensity: 1.25, roughness: 0.85 });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.15;
    const r = 0.25 + (i % 3) * 0.2;
    const coal = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11 + (i % 2) * 0.04, 0), coalMat);
    coal.position.set(Math.cos(a) * r, 0.14, Math.sin(a) * r);
    coal.rotation.set(i, i * 0.7, i * 0.4);
    fireGroup.add(coal);
  }

  // Ring of chunky low-poly stones (alternating warm/cool slate hues for hand-painted feel)
  const stoneMats = [
    toonMat('#5d6575', { roughness: 0.92 }),
    toonMat('#4b5261', { roughness: 0.94 }),
    toonMat('#6a6661', { roughness: 0.9 }),
  ];
  const stoneCount = 12;
  for (let i = 0; i < stoneCount; i++) {
    const a = (i / stoneCount) * Math.PI * 2;
    const r = 1.1 + (i % 2) * 0.08;
    const st = withOutline(
      new THREE.Mesh(new THREE.DodecahedronGeometry(0.25 + (i % 3) * 0.045, 0), stoneMats[i % stoneMats.length]),
      1.06
    );
    st.position.set(Math.cos(a) * r, 0.14, Math.sin(a) * r);
    st.scale.set(1.18, 0.72, 1.0);
    st.rotation.set(i * 0.5, a, i * 0.3);
    fireGroup.add(st);
  }

  // Stacked firewood logs with charred glowing inner tips
  const logMat = toonMat('#4a2d1b', { roughness: 0.9 });
  const barkEndMat = toonMat('#9c6e44', { roughness: 0.88 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.25;
    const logGrp = new THREE.Group();
    const log = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.115, 1.38, 6), logMat), 1.06);
    logGrp.add(log);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 6), barkEndMat);
    cap.position.y = -0.69;
    logGrp.add(cap);
    logGrp.position.set(Math.cos(a) * 0.28, 0.36, Math.sin(a) * 0.28);
    logGrp.rotation.z = Math.cos(a) * 0.62;
    logGrp.rotation.x = -Math.sin(a) * 0.62;
    fireGroup.add(logGrp);
  }

  // Cozy rustic wooden cooking tripod + miniature kettle off to the side of flames (never blocks sightlines!)
  const ironMat = toonMat('#282b33', { metalness: 0.65, roughness: 0.42 });
  const tripodPoleMat = toonMat('#3d2517', { roughness: 0.9 });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.55;
    const pole = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.042, 2.05, 5), tripodPoleMat), 1.08);
    pole.position.set(Math.cos(a) * 0.52, 0.92, Math.sin(a) * 0.52);
    pole.rotation.z = Math.cos(a) * 0.48;
    pole.rotation.x = -Math.sin(a) * 0.48;
    fireGroup.add(pole);
  }
  const kettleHook = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.42, 4), ironMat);
  kettleHook.position.set(0, 1.56, 0);
  fireGroup.add(kettleHook);

  // Stylized multi-layered faceted flame tongues (outer crimson-orange, mid amber, bright golden core)
  const flames: THREE.Mesh[] = [];
  const flameConfigs = [
    { r: 0.46, h: 1.42, color: 0xff5212, x: 0, z: 0, y: 0.74 },
    { r: 0.34, h: 1.12, color: 0xff941a, x: 0.17, z: 0.12, y: 0.64 },
    { r: 0.3, h: 1.04, color: 0xffb703, x: -0.18, z: 0.09, y: 0.6 },
    { r: 0.27, h: 0.96, color: 0xff7300, x: 0.04, z: -0.19, y: 0.58 },
    { r: 0.24, h: 0.82, color: 0xfff3b0, x: 0, z: 0, y: 0.54 },
    { r: 0.18, h: 0.68, color: 0xffd166, x: -0.09, z: -0.11, y: 0.5 },
  ];
  for (const fc of flameConfigs) {
    const m = new THREE.Mesh(
      new THREE.ConeGeometry(fc.r, fc.h, 5),
      new THREE.MeshBasicMaterial({ color: fc.color })
    );
    m.position.set(fc.x, fc.y, fc.z);
    m.userData.baseY = fc.y;
    fireGroup.add(m);
    flames.push(m);
  }

  // Gentle translucent low-poly rising smoke puffs above the hearth!
  const smokePuffs: THREE.Mesh[] = [];
  const smokeGeo = new THREE.DodecahedronGeometry(0.24, 0);
  for (let i = 0; i < 7; i++) {
    const sMat = new THREE.MeshBasicMaterial({
      color: 0xcbd5e1,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    });
    const puff = new THREE.Mesh(smokeGeo, sMat);
    puff.userData.phase = i / 7;
    puff.userData.driftAngle = i * 1.4;
    fireGroup.add(puff);
    smokePuffs.push(puff);
  }

  // Rising campfire spark particles (denser & livelier!)
  const sparkCount = 68;
  const sparkPositions = new Float32Array(sparkCount * 3);
  const sparkVelocities = new Float32Array(sparkCount * 3);
  for (let i = 0; i < sparkCount; i++) {
    sparkPositions[i * 3] = (Math.random() - 0.5) * 0.95;
    sparkPositions[i * 3 + 1] = 0.4 + Math.random() * 4.2;
    sparkPositions[i * 3 + 2] = (Math.random() - 0.5) * 0.95;
    sparkVelocities[i * 3] = (Math.random() - 0.5) * 0.38;
    sparkVelocities[i * 3 + 1] = 0.68 + Math.random() * 1.05;
    sparkVelocities[i * 3 + 2] = (Math.random() - 0.5) * 0.38;
  }
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  const sparks = new THREE.Points(
    sparkGeo,
    new THREE.PointsMaterial({ color: 0xffc64b, size: 0.11, transparent: true, opacity: 0.95 })
  );
  fireGroup.add(sparks);

  // =========================================================================
  // MAP-SPECIFIC STYLIZED LOW-POLY WORLDS
  // =========================================================================
  let skyColorNight = new THREE.Color('#0a1122');
  let skyColorDay = new THREE.Color('#3b5d82');
  let fogColorNight = new THREE.Color('#0c1428');
  let fogColorDay = new THREE.Color('#4b6c8d');
  let fireflies: THREE.Points | undefined;
  let moonMesh: THREE.Mesh | undefined;
  let moonHalo: THREE.Mesh | undefined;

  if (mapId === 'pine_forest') {
    skyColorNight = new THREE.Color('#091322');
    skyColorDay = new THREE.Color('#3b657e');
    fogColorNight = new THREE.Color('#0c1a2c');
    fogColorDay = new THREE.Color('#4d758a');

    // Ground meadow + warm layered dirt clearing + inner grass ring
    const outerGround = new THREE.Mesh(
      new THREE.CylinderGeometry(44, 44, 0.5, 24),
      toonMat('#162a28', { roughness: 0.95 })
    );
    outerGround.position.y = -0.26;
    group.add(outerGround);

    const clearingRim = new THREE.Mesh(
      new THREE.CylinderGeometry(7.6, 8.1, 0.05, 18),
      toonMat('#24382c', { roughness: 0.94 })
    );
    clearingRim.position.y = -0.02;
    group.add(clearingRim);

    const clearing = new THREE.Mesh(
      new THREE.CylinderGeometry(6.4, 6.9, 0.08, 18),
      toonMat('#3e3127', { roughness: 0.95 })
    );
    clearing.position.y = -0.01;
    group.add(clearing);

    // Dense stylized ring of multi-tiered low-poly pine trees
    const trunkMat = toonMat('#3d271c', { roughness: 0.92 });
    const leafColors = ['#123330', '#174036', '#0f282c', '#1c4d3e'];
    for (let i = 0; i < 44; i++) {
      const ring = i < 20 ? 11.2 + (i % 3) * 1.4 : 16.5 + (i % 4) * 2.2;
      const angle = (i / (i < 20 ? 20 : 22)) * Math.PI * 2 + (i % 2) * 0.14;
      const tree = new THREE.Group();
      const hScale = 0.85 + ((i * 37) % 10) * 0.085;

      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 1.8 * hScale, 5), trunkMat);
      trunk.position.y = 0.9 * hScale;
      tree.add(trunk);

      const leafMat = toonMat(leafColors[i % leafColors.length], { roughness: 0.88 });
      for (let tier = 0; tier < 3; tier++) {
        const cone = new THREE.Mesh(
          new THREE.ConeGeometry((1.88 - tier * 0.38) * hScale, (2.35 - tier * 0.25) * hScale, 6),
          leafMat
        );
        cone.position.y = (2.1 + tier * 1.35) * hScale;
        cone.rotation.y = tier * 0.5;
        tree.add(cone);
      }
      tree.position.set(Math.cos(angle) * ring, 0, Math.sin(angle) * ring);
      tree.rotation.z = ((i % 5) - 2) * 0.03;
      group.add(tree);
    }

    // 3 Cozy Canvas A-Frame Campsite Tents with ridge poles & warm inner lantern glow!
    const tentColors = ['#cc7d4d', '#3f6f6a', '#bc564a'];
    const tentAngles = [0.65, 2.7, 4.85];
    tentAngles.forEach((ang, idx) => {
      const tent = new THREE.Group();
      const body = withOutline(
        new THREE.Mesh(new THREE.ConeGeometry(1.75, 2.15, 4), toonMat(tentColors[idx], { roughness: 0.86 })),
        1.04
      );
      body.position.y = 1.07;
      body.rotation.y = Math.PI / 4;
      tent.add(body);
      const glowDoor = new THREE.Mesh(
        new THREE.ConeGeometry(0.58, 1.32, 3),
        new THREE.MeshBasicMaterial({ color: 0xffbb55 })
      );
      glowDoor.position.set(0, 0.66, 0.78);
      tent.add(glowDoor);
      // Tiny pennant flag on tent peak
      const flag = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.42, 3), toonMat('#f5c542'));
      flag.position.set(0.12, 2.26, 0);
      flag.rotation.z = -Math.PI / 2;
      tent.add(flag);
      tent.position.set(Math.cos(ang) * 9.3, 0, Math.sin(ang) * 9.3);
      tent.lookAt(0, 0, 0);
      group.add(tent);
    });

    // 4 Cozy Camp Lantern Posts swaying gently around outer clearing!
    const postMat = toonMat('#4a3020', { roughness: 0.9 });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.15;
      const post = new THREE.Group();
      const staff = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.4, 5), postMat), 1.07);
      staff.position.y = 1.2;
      post.add(staff);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.07, 0.07), postMat);
      arm.position.set(0.22, 2.32, 0);
      post.add(arm);

      const swing = new THREE.Group();
      swing.position.set(0.44, 2.28, 0);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.14, 5), ironMat);
      cap.position.y = -0.14;
      swing.add(cap);
      const bulb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.13, 0),
        new THREE.MeshBasicMaterial({ color: 0xffd166 })
      );
      bulb.position.y = -0.28;
      swing.add(bulb);
      post.add(swing);
      lanternSwingers.push(swing);

      post.position.set(Math.cos(a) * 7.1, 0, Math.sin(a) * 7.1);
      post.lookAt(0, 0, 0);
      group.add(post);
    }

    // Stylized red-cap toadstool mushrooms, mossy rocks, and grass tufts!
    const grassMat = toonMat('#235442', { roughness: 0.9 });
    const mushCapMat = toonMat('#d9383a', { roughness: 0.8 });
    const mushStemMat = toonMat('#f5ebd4', { roughness: 0.9 });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + 0.3;
      const r = 7.2 + (i % 3) * 1.15;
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.42 + (i % 3) * 0.2, 0),
        toonMat('#37424d', { roughness: 0.92 })
      );
      rock.position.set(Math.cos(a) * r, 0.2, Math.sin(a) * r);
      rock.scale.set(1.3, 0.72, 1.1);
      group.add(rock);

      // Cute low-poly grass tuft
      for (let g = 0; g < 3; g++) {
        const blade = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.38, 4), grassMat);
        blade.position.set(Math.cos(a + 0.08) * (r - 0.8) + (g - 1) * 0.11, 0.18, Math.sin(a + 0.08) * (r - 0.8));
        blade.rotation.z = (g - 1) * 0.25;
        group.add(blade);
      }

      // Cozy spotted mushrooms near half the rocks
      if (i % 2 === 0) {
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.18, 5), mushStemMat);
        stem.position.set(Math.cos(a - 0.06) * (r - 0.55), 0.09, Math.sin(a - 0.06) * (r - 0.55));
        group.add(stem);
        const cap = withOutline(new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.12, 6), mushCapMat), 1.09);
        cap.position.set(stem.position.x, 0.21, stem.position.z);
        group.add(cap);
      }
    }

    // Drifting forest fireflies
    const ffCount = 56;
    const ffPos = new Float32Array(ffCount * 3);
    for (let i = 0; i < ffCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 5.2 + Math.random() * 9.0;
      ffPos[i * 3] = Math.cos(a) * r;
      ffPos[i * 3 + 1] = 0.7 + Math.random() * 3.8;
      ffPos[i * 3 + 2] = Math.sin(a) * r;
    }
    const ffGeo = new THREE.BufferGeometry();
    ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
    fireflies = new THREE.Points(
      ffGeo,
      new THREE.PointsMaterial({ color: 0xd9f99d, size: 0.15, transparent: true, opacity: 0.85 })
    );
    group.add(fireflies);

    const skyObjs = buildMoonAndStars(group);
    moonMesh = skyObjs.moon;
    moonHalo = skyObjs.halo;
  } else if (mapId === 'medieval_village') {
    skyColorNight = new THREE.Color('#0c1020');
    skyColorDay = new THREE.Color('#4a6686');
    fogColorNight = new THREE.Color('#101528');
    fogColorDay = new THREE.Color('#5c7896');

    // Cobblestone town square + concentric stone plaza tiles
    const townFloor = new THREE.Mesh(
      new THREE.CylinderGeometry(42, 42, 0.5, 24),
      toonMat('#242733', { roughness: 0.94 })
    );
    townFloor.position.y = -0.26;
    group.add(townFloor);

    const plazaRing = new THREE.Mesh(
      new THREE.CylinderGeometry(7.3, 7.5, 0.08, 16),
      toonMat('#3b3d4a', { roughness: 0.9 })
    );
    plazaRing.position.y = -0.02;
    group.add(plazaRing);

    const cobbleMat = toonMat('#4c4f5e', { roughness: 0.9 });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const tile = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.04, 0.65), cobbleMat);
      tile.position.set(Math.cos(a) * 5.8, 0.02, Math.sin(a) * 5.8);
      tile.rotation.y = -a;
      group.add(tile);
    }

    // Encircling storybook crooked medieval cottages with shuttered glowing windows!
    const cottageCount = 9;
    const plasterColors = ['#d2c5b4', '#c2ac93', '#c9baa5'];
    const roofColors = ['#202b40', '#2d253b', '#38272c'];
    const timberMat = toonMat('#382419', { roughness: 0.9 });
    for (let i = 0; i < cottageCount; i++) {
      const a = (i / cottageCount) * Math.PI * 2 + 0.18;
      const r = 12.2 + (i % 2) * 1.3;
      const house = new THREE.Group();
      const w = 3.2 + (i % 3) * 0.5;
      const h = 3.0 + (i % 2) * 0.8;
      const d = 3.0;

      const walls = withOutline(
        new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toonMat(plasterColors[i % 3], { roughness: 0.9 })),
        1.03
      );
      walls.position.y = h / 2;
      house.add(walls);

      for (const sx of [-1, 1]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.22, h + 0.05, d + 0.1), timberMat);
        beam.position.set(sx * (w / 2 - 0.06), h / 2, 0);
        house.add(beam);
      }
      const midBeam = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.18, d + 0.08), timberMat);
      midBeam.position.set(0, h * 0.45, 0);
      house.add(midBeam);

      const roof = withOutline(
        new THREE.Mesh(new THREE.ConeGeometry(w * 0.84, 2.7, 4), toonMat(roofColors[i % 3], { roughness: 0.86 })),
        1.03
      );
      roof.position.y = h + 1.3;
      roof.rotation.y = Math.PI / 4;
      house.add(roof);

      const win = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.95, 0.12),
        new THREE.MeshBasicMaterial({ color: 0xffbd52 })
      );
      win.position.set(0, h * 0.62, d / 2 + 0.02);
      house.add(win);
      // Window cross muntins
      const munV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.96, 0.15), timberMat);
      munV.position.copy(win.position);
      const munH = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.08, 0.15), timberMat);
      munH.position.copy(win.position);
      house.add(munV, munH);

      const chim = new THREE.Mesh(new THREE.BoxGeometry(0.46, 1.45, 0.46), toonMat('#4a434a'));
      chim.position.set(w * 0.25, h + 1.45, -0.3);
      house.add(chim);

      house.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      house.lookAt(0, 0, 0);
      group.add(house);
    }

    // Medieval wrought-iron street lampposts with swaying warm lanterns + barrels + stone wishing well!
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const lamp = new THREE.Group();
      const pole = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 3.1, 6), ironMat), 1.07);
      pole.position.y = 1.55;
      lamp.add(pole);
      const hook = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.08, 0.08), ironMat);
      hook.position.set(0.26, 3.02, 0);
      lamp.add(hook);
      const swing = new THREE.Group();
      swing.position.set(0.5, 2.98, 0);
      const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.1, 0.3, 5), new THREE.MeshBasicMaterial({ color: 0xffcc55 }));
      cage.position.y = -0.24;
      swing.add(cage);
      lamp.add(swing);
      lanternSwingers.push(swing);
      lamp.position.set(Math.cos(a) * 7.8, 0, Math.sin(a) * 7.8);
      lamp.lookAt(0, 0, 0);
      group.add(lamp);
    }

    // Medieval stone wishing well on edge of square
    const well = new THREE.Group();
    const wellBase = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.82, 0.82, 8), toonMat('#616673')), 1.05);
    wellBase.position.y = 0.41;
    well.add(wellBase);
    for (const sx of [-0.62, 0.62]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.35, 0.11), timberMat);
      p.position.set(sx, 1.35, 0);
      well.add(p);
    }
    const wellRoof = withOutline(new THREE.Mesh(new THREE.ConeGeometry(1.15, 0.8, 4), toonMat('#4a2c2a')), 1.05);
    wellRoof.position.y = 2.2;
    wellRoof.rotation.y = Math.PI / 4;
    well.add(wellRoof);
    well.position.set(Math.cos(1.1) * 8.6, 0, Math.sin(1.1) * 8.6);
    well.lookAt(0, 0, 0);
    group.add(well);

    const barrelMat = toonMat('#5c3a21', { roughness: 0.88 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      const barrel = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.78, 7), barrelMat), 1.07);
      barrel.position.set(Math.cos(a) * 8.4, 0.39, Math.sin(a) * 8.4);
      group.add(barrel);
    }

    const skyObjs = buildMoonAndStars(group);
    moonMesh = skyObjs.moon;
    moonHalo = skyObjs.halo;
  } else {
    // mystic_cave — Hang Động Bí Ẩn!
    skyColorNight = new THREE.Color('#090d1a');
    skyColorDay = new THREE.Color('#192740');
    fogColorNight = new THREE.Color('#0a1020');
    fogColorDay = new THREE.Color('#1a2842');

    const caveFloor = new THREE.Mesh(
      new THREE.CylinderGeometry(36, 36, 0.5, 20),
      toonMat('#1c2230', { roughness: 0.92 })
    );
    caveFloor.position.y = -0.26;
    group.add(caveFloor);

    // Dual glowing arcane ritual circles around campfire
    const ritualRing = new THREE.Mesh(
      new THREE.RingGeometry(4.95, 5.45, 24),
      toonMat('#2f486d', { emissive: 0x2563eb, emissiveIntensity: 0.55 })
    );
    ritualRing.rotation.x = -Math.PI / 2;
    ritualRing.position.y = 0.03;
    group.add(ritualRing);

    const innerRitual = new THREE.Mesh(
      new THREE.RingGeometry(2.35, 2.52, 20),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35, side: THREE.DoubleSide })
    );
    innerRitual.rotation.x = -Math.PI / 2;
    innerRitual.position.y = 0.04;
    group.add(innerRitual);

    // Surrounding jagged basalt cavern walls, rune obelisks, & pulsing icy-blue crystals
    const basaltMat = toonMat('#1a202e', { roughness: 0.94 });
    const crystalMat = toonMat('#38bdf8', { emissive: 0x0284c7, emissiveIntensity: 1.05, roughness: 0.18, metalness: 0.2 });
    const violetCrystalMat = toonMat('#a855f7', { emissive: 0x7e22ce, emissiveIntensity: 0.9, roughness: 0.2 });
    crystalMats.push(crystalMat, violetCrystalMat);

    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const r = 11.4 + (i % 3) * 1.1;
      const pillar = new THREE.Mesh(
        new THREE.ConeGeometry(2.6 + (i % 2) * 0.7, 11 + (i % 3) * 2, 5),
        basaltMat
      );
      pillar.position.set(Math.cos(a) * r, 4.2, Math.sin(a) * r);
      pillar.rotation.y = a;
      group.add(pillar);

      const stal = new THREE.Mesh(new THREE.ConeGeometry(0.95, 3.8 + (i % 3) * 0.8, 5), basaltMat);
      stal.position.set(Math.cos(a) * 8.2, 8.6, Math.sin(a) * 8.2);
      stal.rotation.x = Math.PI;
      group.add(stal);

      if (i % 2 === 0) {
        const cluster = new THREE.Group();
        const cMat = i % 4 === 0 ? crystalMat : violetCrystalMat;
        for (let c = 0; c < 3; c++) {
          const spire = withOutline(new THREE.Mesh(new THREE.ConeGeometry(0.2 + c * 0.05, 1.0 + c * 0.45, 5), cMat), 1.05);
          spire.position.set((c - 1) * 0.24, 0.55 + c * 0.16, (c % 2) * 0.18);
          spire.rotation.z = (c - 1) * 0.28;
          cluster.add(spire);
        }
        cluster.position.set(Math.cos(a + 0.14) * 8.8, 0, Math.sin(a + 0.14) * 8.8);
        group.add(cluster);
      }

      // Carved glowing rune obelisk every 3 pillars
      if (i % 3 === 0) {
        const ob = new THREE.Group();
        const body = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.44, 2.5, 4), toonMat('#283145')), 1.05);
        body.position.y = 1.25;
        ob.add(body);
        const rune = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.9, 0.54), crystalMat);
        rune.position.y = 1.45;
        ob.add(rune);
        ob.position.set(Math.cos(a - 0.08) * 7.6, 0, Math.sin(a - 0.08) * 7.6);
        ob.lookAt(0, 0, 0);
        group.add(ob);
      }
    }

    const roofRing = new THREE.Mesh(new THREE.TorusGeometry(10.2, 3.4, 6, 12), basaltMat);
    roofRing.rotation.x = Math.PI / 2;
    roofRing.position.y = 10.5;
    group.add(roofRing);

    const ffCount = 48;
    const ffPos = new Float32Array(ffCount * 3);
    for (let i = 0; i < ffCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 4.2 + Math.random() * 6.8;
      ffPos[i * 3] = Math.cos(a) * r;
      ffPos[i * 3 + 1] = 0.8 + Math.random() * 5.4;
      ffPos[i * 3 + 2] = Math.sin(a) * r;
    }
    const ffGeo = new THREE.BufferGeometry();
    ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
    fireflies = new THREE.Points(
      ffGeo,
      new THREE.PointsMaterial({ color: 0x7dd3fc, size: 0.13, transparent: true, opacity: 0.78 })
    );
    group.add(fireflies);
  }

  // =========================================================================
  // ANIMATION LOOP FOR FIRE, SMOKE, LANTERNS, SPARKS, DAY/NIGHT, STORM & BLOOD MOON
  // =========================================================================
  const update = (dt: number, elapsed: number, dayFactor: number, stormActive: boolean, bloodMoon: boolean) => {
    const flicker =
      Math.sin(elapsed * 11.3) * 0.35 +
      Math.sin(elapsed * 23.7) * 0.22 +
      Math.cos(elapsed * 7.1) * 0.25;
    const baseIntensity = THREE.MathUtils.lerp(5.7, 3.7, dayFactor);
    fireLight.intensity = baseIntensity + flicker;
    fireLight.position.x = Math.sin(elapsed * 9) * 0.06;
    fireLight.position.z = Math.cos(elapsed * 8.3) * 0.06;
    firePool.scale.setScalar(0.96 + flicker * 0.05);

    hemiLight.intensity = THREE.MathUtils.lerp(0.62, 1.38, dayFactor);
    hemiLight.color.setHex(dayFactor > 0.5 ? 0xf6d3a0 : 0x2d436e);
    moonLight.intensity = THREE.MathUtils.lerp(0.75, 1.28, dayFactor);
    moonLight.color.setHex(
      bloodMoon && dayFactor < 0.5 ? 0xd94848 : dayFactor > 0.5 ? 0xffdfa8 : 0x7aa4eb
    );

    if (stormActive && Math.sin(elapsed * 17.3) > 0.96) {
      hemiLight.intensity += 2.6;
    }

    if (moonMesh) {
      const mat = moonMesh.material as THREE.MeshBasicMaterial;
      mat.color.setHex(bloodMoon ? 0xe63946 : dayFactor > 0.5 ? 0xffe8a3 : 0xf4f1de);
    }
    if (moonHalo) {
      const hMat = moonHalo.material as THREE.MeshBasicMaterial;
      hMat.color.setHex(bloodMoon ? 0xe63946 : 0x9ec5ff);
      hMat.opacity = THREE.MathUtils.lerp(0.42, 0.14, dayFactor);
    }

    // Animate faceted flame cones
    flames.forEach((f, idx) => {
      const s = 0.85 + Math.sin(elapsed * (9 + idx * 2.4) + idx) * 0.22;
      f.scale.set(0.92 + Math.cos(elapsed * 7 + idx) * 0.13, s, 0.92 + Math.sin(elapsed * 8 + idx) * 0.13);
      f.rotation.y = elapsed * (1.2 + idx * 0.4);
      f.position.y = (f.userData.baseY as number) + (s - 1) * 0.25;
    });

    // Animate gentle rising smoke puffs
    for (const puff of smokePuffs) {
      const cycle = ((elapsed * 0.22 + (puff.userData.phase as number)) % 1);
      const da = puff.userData.driftAngle as number;
      puff.position.set(
        Math.cos(da + elapsed * 0.6) * (0.15 + cycle * 0.45),
        1.55 + cycle * 3.1,
        Math.sin(da + elapsed * 0.6) * (0.15 + cycle * 0.45)
      );
      const sc = 0.55 + cycle * 1.45;
      puff.scale.setScalar(sc);
      puff.rotation.y = elapsed * 0.5 + da;
      const m = puff.material as THREE.MeshBasicMaterial;
      m.opacity = Math.sin(cycle * Math.PI) * 0.18;
    }

    // Gentle lantern sway in evening breeze
    lanternSwingers.forEach((sw, i) => {
      sw.rotation.z = Math.sin(elapsed * 1.9 + i * 1.7) * 0.08;
      sw.rotation.x = Math.cos(elapsed * 1.5 + i) * 0.05;
    });

    // Subtle crystal breathing in Mystic Cave
    crystalMats.forEach((cm, i) => {
      cm.emissiveIntensity = 0.85 + Math.sin(elapsed * 2.1 + i * 1.5) * 0.25;
    });

    // Rise sparks continuously
    const pos = sparks.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sparkCount; i++) {
      let x = pos.getX(i) + sparkVelocities[i * 3] * dt + Math.sin(elapsed * 2 + i) * 0.14 * dt;
      let y = pos.getY(i) + sparkVelocities[i * 3 + 1] * dt;
      let z = pos.getZ(i) + sparkVelocities[i * 3 + 2] * dt + Math.cos(elapsed * 2 + i) * 0.14 * dt;
      if (y > 4.8) {
        x = (Math.random() - 0.5) * 0.72;
        y = 0.4;
        z = (Math.random() - 0.5) * 0.72;
      }
      pos.setXYZ(i, x, y, z);
    }
    pos.needsUpdate = true;

    if (fireflies) {
      fireflies.rotation.y = elapsed * 0.04;
      fireflies.position.y = Math.sin(elapsed * 0.8) * 0.18;
    }
  };

  return {
    group,
    fireLight,
    bounceLight,
    moonLight,
    hemiLight,
    flames,
    smokePuffs,
    sparks,
    sparkVelocities,
    fireflies,
    moonMesh,
    moonHalo,
    lanternSwingers,
    crystalMats,
    seatsGroup,
    skyColorNight,
    skyColorDay,
    fogColorNight,
    fogColorDay,
    update,
  };
}

export function rebuildSeatStumps(seatsGroup: THREE.Group, count: number, mapId: MapId) {
  while (seatsGroup.children.length > 0) {
    seatsGroup.remove(seatsGroup.children[0]);
  }
  const stumpMat =
    mapId === 'mystic_cave'
      ? toonMat('#323a4c', { roughness: 0.9 })
      : toonMat('#5c3d28', { roughness: 0.92 });
  const topMat =
    mapId === 'mystic_cave'
      ? toonMat('#48546d', { roughness: 0.85 })
      : toonMat('#b08458', { roughness: 0.88 });
  const ringMat =
    mapId === 'mystic_cave'
      ? toonMat('#38bdf8', { emissive: 0x0284c7, emissiveIntensity: 0.5 })
      : toonMat('#875d39', { roughness: 0.9 });

  const baseGeo = new THREE.CylinderGeometry(0.46, 0.56, 0.52, 7);
  const topGeo = new THREE.CylinderGeometry(0.43, 0.43, 0.04, 7);
  const ringGeo = new THREE.RingGeometry(0.18, 0.26, 7);
  const shadowGeo = new THREE.CircleGeometry(0.8, 10);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x060810,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const x = Math.sin(angle) * CAMPFIRE_SEAT_RADIUS;
    const z = Math.cos(angle) * CAMPFIRE_SEAT_RADIUS;

    const seat = new THREE.Group();
    const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.02;
    seat.add(contactShadow);

    const base = withOutline(new THREE.Mesh(baseGeo, stumpMat), 1.06);
    base.position.y = 0.26;
    seat.add(base);

    const top = new THREE.Mesh(topGeo, topMat);
    top.position.y = 0.53;
    seat.add(top);

    const grain = new THREE.Mesh(ringGeo, ringMat);
    grain.rotation.x = -Math.PI / 2;
    grain.position.y = 0.555;
    seat.add(grain);

    seat.position.set(x, 0, z);
    seat.lookAt(0, 0, 0);
    seatsGroup.add(seat);
  }
}

function buildMoonAndStars(group: THREE.Group): { moon: THREE.Mesh; halo: THREE.Mesh } {
  const moon = new THREE.Mesh(
    new THREE.IcosahedronGeometry(2.6, 1),
    new THREE.MeshBasicMaterial({ color: 0xf4f1de })
  );
  moon.position.set(-18, 24, -22);
  group.add(moon);

  // Soft painterly moonlight halo behind the faceted moon!
  const haloTex = createRadialGlowTexture('rgba(235, 242, 255, 0.5)', 'rgba(130, 175, 255, 0.14)');
  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 14),
    new THREE.MeshBasicMaterial({
      map: haloTex,
      color: 0x9ec5ff,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  halo.position.copy(moon.position);
  halo.lookAt(0, 2, 0);
  group.add(halo);

  // Night star dome
  const starCount = 190;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.random() * Math.PI * 0.42;
    const r = 46;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi) + 4;
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const stars = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({ color: 0xfff8dc, size: 0.24, transparent: true, opacity: 0.82 })
  );
  group.add(stars);
  return { moon, halo };
}
