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
  sparks: THREE.Points;
  sparkVelocities: Float32Array;
  fireflies?: THREE.Points;
  moonMesh?: THREE.Mesh;
  seatsGroup: THREE.Group;
  skyColorNight: THREE.Color;
  skyColorDay: THREE.Color;
  fogColorNight: THREE.Color;
  fogColorDay: THREE.Color;
  update: (dt: number, elapsed: number, dayFactor: number, stormActive: boolean, bloodMoon: boolean) => void;
}

export const CAMPFIRE_SEAT_RADIUS = 4.5;

export function buildCampfireMap(mapId: MapId): CampfireMapHandles {
  const group = new THREE.Group();
  const seatsGroup = new THREE.Group();
  group.add(seatsGroup);

  // =========================================================================
  // LIGHTING (Radial Composition: Warm Orange Center + Cool Dark Periphery)
  // =========================================================================
  const hemiLight = new THREE.HemisphereLight(0x28395e, 0x0d101c, 0.55);
  group.add(hemiLight);

  const moonLight = new THREE.DirectionalLight(0x6b93d6, 0.72);
  moonLight.position.set(-14, 22, -16);
  moonLight.castShadow = false;
  group.add(moonLight);

  const fireLight = new THREE.PointLight(0xff842b, 5.2, 20, 1.45);
  fireLight.position.set(0, 1.45, 0);
  fireLight.castShadow = false;
  group.add(fireLight);

  const bounceLight = new THREE.PointLight(0xff521b, 2.2, 10, 1.8);
  bounceLight.position.set(0, 0.45, 0);
  group.add(bounceLight);

  // =========================================================================
  // CENTRAL CAMPFIRE (Stones, Logs, Ember Bed, Stylized Flames & Sparks)
  // =========================================================================
  const fireGroup = new THREE.Group();
  group.add(fireGroup);

  // Inner ash & ember disc
  const emberBed = new THREE.Mesh(
    new THREE.CylinderGeometry(0.95, 1.15, 0.14, 9),
    toonMat('#3a150b', { emissive: 0xd9380a, emissiveIntensity: 0.75, roughness: 0.9 })
  );
  emberBed.position.y = 0.05;
  fireGroup.add(emberBed);

  // Ring of chunky low-poly stones
  const stoneMat = toonMat('#5a6270', { roughness: 0.92 });
  const stoneCount = 11;
  for (let i = 0; i < stoneCount; i++) {
    const a = (i / stoneCount) * Math.PI * 2;
    const r = 1.08 + (i % 2) * 0.08;
    const st = withOutline(
      new THREE.Mesh(new THREE.DodecahedronGeometry(0.26 + (i % 3) * 0.04, 0), stoneMat),
      1.06
    );
    st.position.set(Math.cos(a) * r, 0.14, Math.sin(a) * r);
    st.scale.set(1.15, 0.72, 1.0);
    st.rotation.set(i * 0.5, a, i * 0.3);
    fireGroup.add(st);
  }

  // Stacked firewood logs
  const logMat = toonMat('#4a2d1b', { roughness: 0.9 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.25;
    const log = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 1.35, 6), logMat), 1.06);
    log.position.set(Math.cos(a) * 0.26, 0.36, Math.sin(a) * 0.26);
    log.rotation.z = Math.cos(a) * 0.62;
    log.rotation.x = -Math.sin(a) * 0.62;
    fireGroup.add(log);
  }

  // Stylized multi-layered faceted flame tongues
  const flames: THREE.Mesh[] = [];
  const flameConfigs = [
    { r: 0.44, h: 1.35, color: 0xff5e1a, x: 0, z: 0, y: 0.72 },
    { r: 0.32, h: 1.05, color: 0xff9f1c, x: 0.16, z: 0.12, y: 0.62 },
    { r: 0.28, h: 0.98, color: 0xffb703, x: -0.18, z: 0.08, y: 0.58 },
    { r: 0.26, h: 0.92, color: 0xff7b00, x: 0.04, z: -0.18, y: 0.56 },
    { r: 0.22, h: 0.75, color: 0xfff3b0, x: 0, z: 0, y: 0.52 },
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

  // Rising campfire spark particles
  const sparkCount = 48;
  const sparkPositions = new Float32Array(sparkCount * 3);
  const sparkVelocities = new Float32Array(sparkCount * 3);
  for (let i = 0; i < sparkCount; i++) {
    sparkPositions[i * 3] = (Math.random() - 0.5) * 0.9;
    sparkPositions[i * 3 + 1] = 0.4 + Math.random() * 3.8;
    sparkPositions[i * 3 + 2] = (Math.random() - 0.5) * 0.9;
    sparkVelocities[i * 3] = (Math.random() - 0.5) * 0.35;
    sparkVelocities[i * 3 + 1] = 0.65 + Math.random() * 0.95;
    sparkVelocities[i * 3 + 2] = (Math.random() - 0.5) * 0.35;
  }
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  const sparks = new THREE.Points(
    sparkGeo,
    new THREE.PointsMaterial({ color: 0xffbe3b, size: 0.1, transparent: true, opacity: 0.92 })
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

  if (mapId === 'pine_forest') {
    skyColorNight = new THREE.Color('#091322');
    skyColorDay = new THREE.Color('#3a6178');
    fogColorNight = new THREE.Color('#0c1a2c');
    fogColorDay = new THREE.Color('#4d7285');

    // Ground meadow + warm dirt clearing around campfire
    const outerGround = new THREE.Mesh(
      new THREE.CylinderGeometry(42, 42, 0.5, 24),
      toonMat('#182b29', { roughness: 0.95 })
    );
    outerGround.position.y = -0.26;
    outerGround.receiveShadow = true;
    group.add(outerGround);

    const clearing = new THREE.Mesh(
      new THREE.CylinderGeometry(6.8, 7.2, 0.08, 18),
      toonMat('#3b2f26', { roughness: 0.95 })
    );
    clearing.position.y = -0.02;
    clearing.receiveShadow = true;
    group.add(clearing);

    // Dense stylized ring of multi-tiered low-poly pine trees
    const trunkMat = toonMat('#3d271c', { roughness: 0.92 });
    const leafColors = ['#123330', '#163d34', '#0f282c', '#1a473a'];
    for (let i = 0; i < 42; i++) {
      const ring = i < 20 ? 11.2 + (i % 3) * 1.4 : 16.5 + (i % 4) * 2.2;
      const angle = (i / (i < 20 ? 20 : 22)) * Math.PI * 2 + (i % 2) * 0.14;
      const tree = new THREE.Group();
      const hScale = 0.85 + ((i * 37) % 10) * 0.08;

      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 1.8 * hScale, 5), trunkMat);
      trunk.position.y = 0.9 * hScale;
      trunk.castShadow = true;
      tree.add(trunk);

      const leafMat = toonMat(leafColors[i % leafColors.length], { roughness: 0.88 });
      for (let tier = 0; tier < 3; tier++) {
        const cone = new THREE.Mesh(
          new THREE.ConeGeometry((1.85 - tier * 0.38) * hScale, (2.3 - tier * 0.25) * hScale, 6),
          leafMat
        );
        cone.position.y = (2.1 + tier * 1.35) * hScale;
        cone.rotation.y = tier * 0.5;
        cone.castShadow = true;
        tree.add(cone);
      }
      tree.position.set(Math.cos(angle) * ring, 0, Math.sin(angle) * ring);
      tree.rotation.z = ((i % 5) - 2) * 0.03;
      group.add(tree);
    }

    // 3 Cozy Canvas A-Frame Campsite Tents with warm inner lantern glow!
    const tentColors = ['#c97b4b', '#3f6c68', '#b85449'];
    const tentAngles = [0.65, 2.7, 4.85];
    tentAngles.forEach((ang, idx) => {
      const tent = new THREE.Group();
      const body = withOutline(
        new THREE.Mesh(new THREE.ConeGeometry(1.75, 2.1, 4), toonMat(tentColors[idx], { roughness: 0.86 })),
        1.04
      );
      body.position.y = 1.05;
      body.rotation.y = Math.PI / 4;
      tent.add(body);
      const glowDoor = new THREE.Mesh(
        new THREE.ConeGeometry(0.6, 1.3, 3),
        new THREE.MeshBasicMaterial({ color: 0xffb347 })
      );
      glowDoor.position.set(0, 0.65, 0.78);
      tent.add(glowDoor);
      tent.position.set(Math.cos(ang) * 9.3, 0, Math.sin(ang) * 9.3);
      tent.lookAt(0, 0, 0);
      group.add(tent);
    });

    // Mossy perimeter rocks
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + 0.3;
      const r = 7.6 + (i % 3) * 1.2;
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.45 + (i % 3) * 0.22, 0),
        toonMat('#35404b', { roughness: 0.92 })
      );
      rock.position.set(Math.cos(a) * r, 0.22, Math.sin(a) * r);
      rock.scale.set(1.3, 0.75, 1.1);
      group.add(rock);
    }

    // Drifting forest fireflies
    const ffCount = 44;
    const ffPos = new Float32Array(ffCount * 3);
    for (let i = 0; i < ffCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 5.5 + Math.random() * 8.5;
      ffPos[i * 3] = Math.cos(a) * r;
      ffPos[i * 3 + 1] = 0.8 + Math.random() * 3.4;
      ffPos[i * 3 + 2] = Math.sin(a) * r;
    }
    const ffGeo = new THREE.BufferGeometry();
    ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
    fireflies = new THREE.Points(
      ffGeo,
      new THREE.PointsMaterial({ color: 0xd9f99d, size: 0.14, transparent: true, opacity: 0.8 })
    );
    group.add(fireflies);

    moonMesh = buildMoonAndStars(group);
  } else if (mapId === 'medieval_village') {
    skyColorNight = new THREE.Color('#0c1020');
    skyColorDay = new THREE.Color('#486382');
    fogColorNight = new THREE.Color('#101528');
    fogColorDay = new THREE.Color('#5a7594');

    // Cobblestone town square
    const townFloor = new THREE.Mesh(
      new THREE.CylinderGeometry(40, 40, 0.5, 24),
      toonMat('#242733', { roughness: 0.94 })
    );
    townFloor.position.y = -0.26;
    townFloor.receiveShadow = true;
    group.add(townFloor);

    const plazaRing = new THREE.Mesh(
      new THREE.CylinderGeometry(7.3, 7.5, 0.08, 16),
      toonMat('#393b47', { roughness: 0.9 })
    );
    plazaRing.position.y = -0.02;
    plazaRing.receiveShadow = true;
    group.add(plazaRing);

    // Encircling storybook crooked medieval cottages!
    const cottageCount = 9;
    const plasterColors = ['#cfc3b2', '#bfa990', '#c7b8a3'];
    const roofColors = ['#1f293d', '#2b2438', '#33252a'];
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

      // Timber corner beams
      const timberMat = toonMat('#382419', { roughness: 0.9 });
      for (const sx of [-1, 1]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.22, h + 0.05, d + 0.1), timberMat);
        beam.position.set(sx * (w / 2 - 0.06), h / 2, 0);
        house.add(beam);
      }

      // Steep pitched medieval roof
      const roof = withOutline(
        new THREE.Mesh(new THREE.ConeGeometry(w * 0.82, 2.6, 4), toonMat(roofColors[i % 3], { roughness: 0.86 })),
        1.03
      );
      roof.position.y = h + 1.25;
      roof.rotation.y = Math.PI / 4;
      house.add(roof);

      // Warm glowing amber leaded window facing campfire
      const win = new THREE.Mesh(
        new THREE.BoxGeometry(0.85, 0.95, 0.12),
        new THREE.MeshBasicMaterial({ color: 0xffb84d })
      );
      win.position.set(0, h * 0.56, d / 2 + 0.02);
      house.add(win);

      // Chimney
      const chim = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.4, 0.45), toonMat('#4a434a'));
      chim.position.set(w * 0.25, h + 1.4, -0.3);
      house.add(chim);

      house.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      house.lookAt(0, 0, 0);
      group.add(house);
    }

    // Wooden barrels & medieval stone wishing well along perimeter
    const barrelMat = toonMat('#5c3a21', { roughness: 0.88 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      const barrel = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.78, 7), barrelMat), 1.07);
      barrel.position.set(Math.cos(a) * 8.2, 0.39, Math.sin(a) * 8.2);
      group.add(barrel);
    }

    moonMesh = buildMoonAndStars(group);
  } else {
    // mystic_cave — Hang Động Bí Ẩn!
    skyColorNight = new THREE.Color('#090d1a');
    skyColorDay = new THREE.Color('#18243b');
    fogColorNight = new THREE.Color('#0a1020');
    fogColorDay = new THREE.Color('#19253d');

    const caveFloor = new THREE.Mesh(
      new THREE.CylinderGeometry(35, 35, 0.5, 20),
      toonMat('#1c2230', { roughness: 0.92 })
    );
    caveFloor.position.y = -0.26;
    caveFloor.receiveShadow = true;
    group.add(caveFloor);

    // Carved stone ritual circle around campfire
    const ritualRing = new THREE.Mesh(
      new THREE.RingGeometry(4.9, 5.45, 18),
      toonMat('#2f486d', { emissive: 0x1e40af, emissiveIntensity: 0.35 })
    );
    ritualRing.rotation.x = -Math.PI / 2;
    ritualRing.position.y = 0.03;
    group.add(ritualRing);

    // Surrounding jagged basalt cavern walls & arched stalactite dome
    const basaltMat = toonMat('#1a202e', { roughness: 0.94 });
    const crystalMat = toonMat('#38bdf8', { emissive: 0x0284c7, emissiveIntensity: 0.95, roughness: 0.2, metalness: 0.15 });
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

      // Hanging stalactites curving inward overhead
      const stal = new THREE.Mesh(new THREE.ConeGeometry(0.95, 3.8 + (i % 3) * 0.8, 5), basaltMat);
      stal.position.set(Math.cos(a) * 8.2, 8.6, Math.sin(a) * 8.2);
      stal.rotation.x = Math.PI;
      group.add(stal);

      // Glowing cold icy-blue crystal cluster tucked into crevices (contrasts warm orange fire!)
      if (i % 2 === 0) {
        const cluster = new THREE.Group();
        for (let c = 0; c < 3; c++) {
          const spire = new THREE.Mesh(new THREE.ConeGeometry(0.18 + c * 0.05, 0.9 + c * 0.4, 5), crystalMat);
          spire.position.set((c - 1) * 0.24, 0.5 + c * 0.15, (c % 2) * 0.18);
          spire.rotation.z = (c - 1) * 0.28;
          cluster.add(spire);
        }
        cluster.position.set(Math.cos(a + 0.14) * 9.2, 0, Math.sin(a + 0.14) * 9.2);
        group.add(cluster);
      }
    }

    // Cavern vaulted roof ring with moonlight oculus
    const roofRing = new THREE.Mesh(new THREE.TorusGeometry(10.2, 3.4, 6, 12), basaltMat);
    roofRing.rotation.x = Math.PI / 2;
    roofRing.position.y = 10.5;
    group.add(roofRing);

    // Floating bioluminescent cave dust
    const ffCount = 38;
    const ffPos = new Float32Array(ffCount * 3);
    for (let i = 0; i < ffCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 4.5 + Math.random() * 6.5;
      ffPos[i * 3] = Math.cos(a) * r;
      ffPos[i * 3 + 1] = 0.8 + Math.random() * 5.2;
      ffPos[i * 3 + 2] = Math.sin(a) * r;
    }
    const ffGeo = new THREE.BufferGeometry();
    ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
    fireflies = new THREE.Points(
      ffGeo,
      new THREE.PointsMaterial({ color: 0x7dd3fc, size: 0.12, transparent: true, opacity: 0.72 })
    );
    group.add(fireflies);
  }

  // =========================================================================
  // ANIMATION LOOP FOR FIRE, SPARKS, DAY/NIGHT, STORM & BLOOD MOON
  // =========================================================================
  const update = (dt: number, elapsed: number, dayFactor: number, stormActive: boolean, bloodMoon: boolean) => {
    // Flickering organic campfire light
    const flicker =
      Math.sin(elapsed * 11.3) * 0.35 +
      Math.sin(elapsed * 23.7) * 0.22 +
      Math.cos(elapsed * 7.1) * 0.25;
    const baseIntensity = THREE.MathUtils.lerp(5.4, 3.6, dayFactor);
    fireLight.intensity = baseIntensity + flicker;
    fireLight.position.x = Math.sin(elapsed * 9) * 0.06;
    fireLight.position.z = Math.cos(elapsed * 8.3) * 0.06;

    // Day/Night hemisphere + moon/sun light transition
    hemiLight.intensity = THREE.MathUtils.lerp(0.55, 1.35, dayFactor);
    hemiLight.color.setHex(dayFactor > 0.5 ? 0xf6d3a0 : 0x2a3f6b);
    moonLight.intensity = THREE.MathUtils.lerp(0.68, 1.25, dayFactor);
    moonLight.color.setHex(
      bloodMoon && dayFactor < 0.5 ? 0xd94848 : dayFactor > 0.5 ? 0xffdfa8 : 0x6b93d6
    );

    // Storm lightning flash!
    if (stormActive && Math.sin(elapsed * 17.3) > 0.96) {
      hemiLight.intensity += 2.2;
    }

    if (moonMesh) {
      const mat = moonMesh.material as THREE.MeshBasicMaterial;
      mat.color.setHex(bloodMoon ? 0xe63946 : dayFactor > 0.5 ? 0xffe8a3 : 0xf4f1de);
    }

    // Animate flame cones
    flames.forEach((f, idx) => {
      const s = 0.85 + Math.sin(elapsed * (9 + idx * 2.4) + idx) * 0.22;
      f.scale.set(0.92 + Math.cos(elapsed * 7 + idx) * 0.12, s, 0.92 + Math.sin(elapsed * 8 + idx) * 0.12);
      f.rotation.y = elapsed * (1.2 + idx * 0.4);
      f.position.y = (f.userData.baseY as number) + (s - 1) * 0.25;
    });

    // Rise sparks continuously
    const pos = sparks.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sparkCount; i++) {
      let x = pos.getX(i) + sparkVelocities[i * 3] * dt + Math.sin(elapsed * 2 + i) * 0.14 * dt;
      let y = pos.getY(i) + sparkVelocities[i * 3 + 1] * dt;
      let z = pos.getZ(i) + sparkVelocities[i * 3 + 2] * dt + Math.cos(elapsed * 2 + i) * 0.14 * dt;
      if (y > 4.6) {
        x = (Math.random() - 0.5) * 0.7;
        y = 0.4;
        z = (Math.random() - 0.5) * 0.7;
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
    sparks,
    sparkVelocities,
    fireflies,
    moonMesh,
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
      : toonMat('#a67c52', { roughness: 0.9 });

  const baseGeo = new THREE.CylinderGeometry(0.46, 0.54, 0.52, 7);
  const topGeo = new THREE.CylinderGeometry(0.43, 0.43, 0.04, 7);
  const shadowGeo = new THREE.CircleGeometry(0.76, 10);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x060810,
    transparent: true,
    opacity: 0.45,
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

    seat.position.set(x, 0, z);
    seat.lookAt(0, 0, 0);
    seatsGroup.add(seat);
  }
}

function buildMoonAndStars(group: THREE.Group): THREE.Mesh {
  // Stylized low-poly moon
  const moon = new THREE.Mesh(
    new THREE.IcosahedronGeometry(2.6, 1),
    new THREE.MeshBasicMaterial({ color: 0xf4f1de })
  );
  moon.position.set(-18, 24, -22);
  group.add(moon);

  // Night star dome
  const starCount = 160;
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
    new THREE.PointsMaterial({ color: 0xfff8dc, size: 0.22, transparent: true, opacity: 0.78 })
  );
  group.add(stars);
  return moon;
}
