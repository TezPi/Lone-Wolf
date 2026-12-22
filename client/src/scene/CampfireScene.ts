import * as THREE from 'three';
import {
  AvatarConfig,
  DiegeticEvent,
  GameStateSnapshot,
  MapId,
  PlayerPublicState,
} from '../../../shared/types';
import { getRole } from '../../../shared/roles';
import {
  animateAvatarRig,
  AvatarRig,
  buildLowPolyAvatar,
  disposeObject3D,
  syncDiegeticStatuses,
  toonMat,
  withOutline,
} from './AvatarBuilder';
import {
  buildCampfireMap,
  CAMPFIRE_SEAT_RADIUS,
  CampfireMapHandles,
  rebuildSeatStumps,
} from './Maps';
import {
  ActiveVfx,
  buildFirstPersonHands,
  buildHeldItemMesh,
  FirstPersonHandsRig,
  spawnDiegeticVfx,
  stepActiveVfx,
} from './FirstPersonItems';

export interface ProjectedPlayerTag {
  playerId: string;
  x: number;
  y: number;
  visible: boolean;
  distance: number;
}

export interface SceneCallbacks {
  onHoverPlayer: (playerId: string | null) => void;
  onClickPlayer: (playerId: string) => void;
  onLookChanged: (yaw: number, pitch: number) => void;
  onProjectedTags: (tags: ProjectedPlayerTag[]) => void;
}

export class CampfireScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private callbacks: SceneCallbacks;

  private currentMapId: MapId = 'pine_forest';
  private mapHandles: CampfireMapHandles;
  private seatCountRendered = 0;

  private avatarRigs = new Map<string, AvatarRig>();
  private fpHands: FirstPersonHandsRig | null = null;
  private fpAvatarKey = '';
  private activeVfx: ActiveVfx[] = [];

  // Reusable 3D Trial Spotlight & 4-Stage Trapdoor Wooden Gallows Rig (zero shadow pass!)
  private trialRigGroup: THREE.Group;
  private spotlightCone: THREE.Mesh;
  private spotlightConeMat: THREE.MeshBasicMaterial;
  private spotlightPoint: THREE.PointLight;
  private gallowsGroup: THREE.Group;
  private gallowsRopePivot: THREE.Group;
  private gallowsTrapdoorL: THREE.Group;
  private gallowsTrapdoorR: THREE.Group;
  private gallowsLanternPivot: THREE.Group;
  private executionElapsed = 0;
  private executionRiseBurstFired = false;
  private executionDropBurstFired = false;
  private executionSoulFired = false;
  private lastTrialFocusKey = '';
  private cameraShake = 0;

  private state: GameStateSnapshot | null = null;
  private hoveredPlayerId: string | null = null;
  private selectedTargets = new Set<string>();
  private peekingCard = false;

  // First-person seated camera control
  private baseSeatYaw = 0; // Yaw looking straight at campfire (0, 0, 0)
  private relYaw = 0;
  private relPitch = -0.04;
  private targetRelYaw = 0;
  private targetRelPitch = -0.04;
  private isDragging = false;
  private dragMoved = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private keysDown = new Set<string>();

  // Smooth Day/Night blend (0 = Night, 1 = Day)
  private dayFactor = 0.15;
  private fogDensityCurrent = 0.036;
  private lookEmitTimer = 0;
  private lastSentYaw = 999;
  private lastSentPitch = 999;

  // Reusable scratch objects (zero per-frame GC allocations!)
  private tmpSkyCol = new THREE.Color();
  private tmpFogCol = new THREE.Color();
  private tmpVec = new THREE.Vector3();
  private tmpInward = new THREE.Vector3();
  private tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  private raycaster = new THREE.Raycaster();
  private pointerNDC = new THREE.Vector2();
  private clock = new THREE.Clock();
  private animFrameId = 0;
  private disposed = false;

  constructor(container: HTMLElement, callbacks: SceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#091322');
    this.scene.fog = new THREE.FogExp2('#0c1a2c', 0.036);

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(62, w / h, 0.1, 100);
    this.scene.add(this.camera);

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    container.appendChild(this.renderer.domElement);

    // Build initial campfire map
    this.mapHandles = buildCampfireMap(this.currentMapId);
    this.scene.add(this.mapHandles.group);
    rebuildSeatStumps(this.mapHandles.seatsGroup, 8, this.currentMapId);
    this.seatCountRendered = 8;

    // Build reusable 3D Trial Spotlight & 4-Stage Trapdoor Gallows Rig
    const builtRig = this.buildTrialAndGallowsRig();
    this.trialRigGroup = builtRig.root;
    this.spotlightCone = builtRig.spotlightCone;
    this.spotlightConeMat = builtRig.spotlightConeMat;
    this.spotlightPoint = builtRig.spotlightPoint;
    this.gallowsGroup = builtRig.gallowsGroup;
    this.gallowsRopePivot = builtRig.gallowsRopePivot;
    this.gallowsTrapdoorL = builtRig.gallowsTrapdoorL;
    this.gallowsTrapdoorR = builtRig.gallowsTrapdoorR;
    this.gallowsLanternPivot = builtRig.gallowsLanternPivot;
    this.scene.add(this.trialRigGroup);

    this.bindEvents();
    this.animate();
  }

  private buildTrialAndGallowsRig() {
    const root = new THREE.Group();
    root.visible = false;

    // Dramatic translucent volumetric overhead spotlight cone
    const spotlightConeMat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const spotlightCone = new THREE.Mesh(new THREE.ConeGeometry(1.62, 5.4, 12, 1, true), spotlightConeMat);
    spotlightCone.position.set(0, 2.7, 0);
    root.add(spotlightCone);

    const spotlightPoint = new THREE.PointLight(0xffd166, 3.6, 8.5);
    spotlightPoint.position.set(0, 3.6, 0.35);
    root.add(spotlightPoint);

    // Detailed Low-Poly Indie-Comic Wooden Trapdoor Gallows!
    const gallowsGroup = new THREE.Group();
    const timberMat = toonMat('#5a3922', { roughness: 0.88 });
    const plankMat = toonMat('#724b2e', { roughness: 0.9 });
    const ironMat = toonMat('#2e3138', { metalness: 0.72, roughness: 0.35 });
    const ropeMat = toonMat('#d9b473', { roughness: 0.92 });

    // Raised wooden scaffold platform framing an open central drop pit!
    const deckY = 1.06;
    const legGeo = new THREE.BoxGeometry(0.16, deckY, 0.16);
    for (const [lx, lz] of [
      [-0.76, -0.78],
      [0.76, -0.78],
      [-0.76, 0.72],
      [0.76, 0.72],
    ]) {
      const leg = withOutline(new THREE.Mesh(legGeo, timberMat), 1.06);
      leg.position.set(lx, deckY / 2, lz);
      gallowsGroup.add(leg);
    }

    // Platform rim beams framing the trapdoor opening
    const backBeam = withOutline(new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.16, 0.36), timberMat), 1.04);
    backBeam.position.set(0, deckY, -0.68);
    const frontBeam = withOutline(new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.16, 0.28), timberMat), 1.04);
    frontBeam.position.set(0, deckY, 0.68);
    const sideL = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 1.32), timberMat), 1.04);
    sideL.position.set(-0.74, deckY, 0);
    const sideR = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 1.32), timberMat), 1.04);
    sideR.position.set(0.74, deckY, 0);
    gallowsGroup.add(backBeam, frontBeam, sideL, sideR);

    // Articulated Hinged Trapdoor Flaps (Swing 82 deg downward on Stage 3!)
    const gallowsTrapdoorL = new THREE.Group();
    gallowsTrapdoorL.position.set(-0.58, deckY, 0.02);
    const flapL = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.09, 1.04), plankMat), 1.04);
    flapL.position.set(0.28, 0, 0);
    const hingeL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.16), ironMat);
    hingeL.position.set(0.06, 0.01, -0.32);
    const hingeL2 = hingeL.clone();
    hingeL2.position.z = 0.32;
    gallowsTrapdoorL.add(flapL, hingeL, hingeL2);
    gallowsGroup.add(gallowsTrapdoorL);

    const gallowsTrapdoorR = new THREE.Group();
    gallowsTrapdoorR.position.set(0.58, deckY, 0.02);
    const flapR = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.09, 1.04), plankMat), 1.04);
    flapR.position.set(-0.28, 0, 0);
    const hingeR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.16), ironMat);
    hingeR.position.set(-0.06, 0.01, -0.32);
    const hingeR2 = hingeR.clone();
    hingeR2.position.z = 0.32;
    gallowsTrapdoorR.add(flapR, hingeR, hingeR2);
    gallowsGroup.add(gallowsTrapdoorR);

    // Tall notched upright timber post behind platform
    const upright = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.26, 4.15, 0.26), timberMat), 1.05);
    upright.position.set(0, 2.08, -0.78);
    gallowsGroup.add(upright);

    // Overhanging horizontal beam stretching above the condemned seat
    const crossbar = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 1.56), timberMat), 1.05);
    crossbar.position.set(0, 4.02, -0.14);
    gallowsGroup.add(crossbar);

    // Angled diagonal wooden support brace + iron bracket
    const brace = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.92, 0.15), timberMat), 1.06);
    brace.position.set(0, 3.62, -0.5);
    brace.rotation.x = Math.PI / 4;
    const ironCollar = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.28, 0.32), ironMat);
    ironCollar.position.set(0, 4.02, -0.76);
    gallowsGroup.add(brace, ironCollar);

    // Swaying Wrought-Iron Executioner Lantern hanging from crossbar front!
    const gallowsLanternPivot = new THREE.Group();
    gallowsLanternPivot.position.set(0.22, 3.92, 0.56);
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.36, 4), ironMat);
    chain.position.y = -0.18;
    const lantCap = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.14, 5), ironMat);
    lantCap.position.y = -0.38;
    const lantGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.09, 0.24, 6),
      new THREE.MeshBasicMaterial({ color: 0xff7b29 })
    );
    lantGlass.position.y = -0.54;
    const lantHalo = new THREE.Mesh(
      new THREE.SphereGeometry(0.26, 6, 5),
      new THREE.MeshBasicMaterial({
        color: 0xff5a1f,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    lantHalo.position.y = -0.54;
    gallowsLanternPivot.add(chain, lantCap, lantGlass, lantHalo);
    gallowsGroup.add(gallowsLanternPivot);

    // Hanging braided rope + coiled knot + noose attached to overhang tip
    const gallowsRopePivot = new THREE.Group();
    gallowsRopePivot.position.set(0, 3.92, 0.04);

    const ropeCoil = withOutline(new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.045, 5, 8), ropeMat), 1.07);
    ropeCoil.rotation.y = Math.PI / 2;
    gallowsRopePivot.add(ropeCoil);

    const ropeLine = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 1.38, 6), ropeMat), 1.08);
    ropeLine.position.y = -0.69;
    gallowsRopePivot.add(ropeLine);

    const ropeKnot = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.2, 6), ropeMat), 1.08);
    ropeKnot.position.y = -1.32;
    gallowsRopePivot.add(ropeKnot);

    const nooseLoop = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.036, 5, 10), ropeMat);
    nooseLoop.position.y = -1.48;
    gallowsRopePivot.add(nooseLoop);

    gallowsGroup.add(gallowsRopePivot);
    gallowsGroup.visible = false;
    root.add(gallowsGroup);

    return {
      root,
      spotlightCone,
      spotlightConeMat,
      spotlightPoint,
      gallowsGroup,
      gallowsRopePivot,
      gallowsTrapdoorL,
      gallowsTrapdoorR,
      gallowsLanternPivot,
    };
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.animFrameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  public setPeekingCard(peeking: boolean) {
    this.peekingCard = peeking;
  }

  public setSelectedTargets(ids: string[]) {
    this.selectedTargets = new Set(ids);
  }

  public triggerFirstPersonAction() {
    this.fpHands?.triggerActionSwing();
  }

  public lookAtSeat(playerId: string) {
    if (!this.state) return;
    const target = this.state.players.find((p) => p.id === playerId);
    const me = this.state.players.find((p) => p.id === this.state?.myPlayerId);
    if (!target || !me || target.id === me.id) return;
    const myPos = this.getSeatWorldPos(me.seatIndex, this.state.players.length);
    const tPos = this.getSeatWorldPos(target.seatIndex, this.state.players.length);
    const desiredWorldYaw = Math.atan2(myPos.x - tPos.x, myPos.z - tPos.z);
    let diff = desiredWorldYaw - this.baseSeatYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.targetRelYaw = THREE.MathUtils.clamp(diff, -2.1, 2.1);
    this.targetRelPitch = -0.02;
  }

  public setMapPreview(mapId: MapId) {
    if (this.currentMapId === mapId) return;
    this.currentMapId = mapId;
    this.scene.remove(this.mapHandles.group);
    disposeObject3D(this.mapHandles.group);
    this.mapHandles = buildCampfireMap(mapId);
    this.scene.add(this.mapHandles.group);
    const count = Math.max(4, this.state?.players.length || 8);
    rebuildSeatStumps(this.mapHandles.seatsGroup, count, mapId);
    this.seatCountRendered = count;
  }

  public syncState(snapshot: GameStateSnapshot) {
    const prevPhase = this.state?.phase;
    this.state = snapshot;

    // Reset execution animation clock & gently pan camera toward accused on defense/execution!
    if (snapshot.phase === 'execution' && prevPhase !== 'execution') {
      this.executionElapsed = 0;
      this.executionRiseBurstFired = false;
      this.executionDropBurstFired = false;
      this.executionSoulFired = false;
    }
    if (
      snapshot.trial &&
      (snapshot.phase === 'day_defense' || snapshot.phase === 'last_words' || snapshot.phase === 'execution')
    ) {
      const fKey = `${snapshot.phase}|${snapshot.round}|${snapshot.trial.accusedId}`;
      if (fKey !== this.lastTrialFocusKey) {
        this.lastTrialFocusKey = fKey;
        if (snapshot.trial.accusedId !== snapshot.myPlayerId) {
          this.lookAtSeat(snapshot.trial.accusedId);
        }
      }
    }

    // Update map if changed
    if (snapshot.settings.mapId !== this.currentMapId) {
      this.setMapPreview(snapshot.settings.mapId);
    }

    const totalSeats = Math.max(4, snapshot.players.length);
    if (totalSeats !== this.seatCountRendered) {
      rebuildSeatStumps(this.mapHandles.seatsGroup, totalSeats, this.currentMapId);
      this.seatCountRendered = totalSeats;
    }

    const activeIds = new Set<string>();
    const isFirstPersonMode = snapshot.phase !== 'lobby';

    for (const p of snapshot.players) {
      activeIds.add(p.id);
      const isMe = p.id === snapshot.myPlayerId;

      if (isMe) {
        // Compute local seated base yaw looking inward at campfire
        const pos = this.getSeatWorldPos(p.seatIndex, totalSeats);
        this.baseSeatYaw = Math.atan2(pos.x, pos.z);

        // Build/update First-Person Hands matching player's skin & sleeve color!
        const key = `${p.avatar.skinColor}|${p.avatar.primaryColor}`;
        if (!this.fpHands || this.fpAvatarKey !== key) {
          if (this.fpHands) {
            this.camera.remove(this.fpHands.root);
            disposeObject3D(this.fpHands.root);
          }
          this.fpHands = buildFirstPersonHands(p.avatar.skinColor, p.avatar.primaryColor);
          this.fpAvatarKey = key;
          this.camera.add(this.fpHands.root);
        }

        // Equip held item & role card texture + faction rim glow
        this.fpHands.setHeldItem(p.heldItem);
        if (snapshot.me) {
          const dispRole = getRole(snapshot.me.displayRoleId);
          this.fpHands.setCardTexture(dispRole.cardCode);
          this.fpHands.setCardFaction(snapshot.me.faction);
        }
      }

      // Build or update 3D Avatar Rig
      let rig = this.avatarRigs.get(p.id);
      const avKey = JSON.stringify(p.avatar);
      if (!rig || rig.avatarKey !== avKey) {
        if (rig) {
          this.scene.remove(rig.root);
          disposeObject3D(rig.root);
        }
        rig = buildLowPolyAvatar(p.avatar, p.id, true);
        this.avatarRigs.set(p.id, rig);
        this.scene.add(rig.root);
      }

      // Position seated around campfire facing (0, 0, 0)
      const seatPos = this.getSeatWorldPos(p.seatIndex, totalSeats);
      rig.root.position.copy(seatPos);
      rig.root.lookAt(0, 0, 0);

      // Hide own 3D body while in First-Person mode so camera sits inside our seat cleanly
      rig.root.visible = !(isMe && isFirstPersonMode);

      // Sync held item on 3rd-person avatar right hand
      if (rig.currentHeldItem !== p.heldItem) {
        rig.currentHeldItem = p.heldItem;
        while (rig.rightHandMount.children.length > 0) {
          const oldChild = rig.rightHandMount.children[0];
          rig.rightHandMount.remove(oldChild);
          disposeObject3D(oldChild);
        }
        if (p.heldItem !== 'none') {
          const itemMesh = buildHeldItemMesh(p.heldItem);
          itemMesh.scale.setScalar(0.85);
          rig.rightHandMount.add(itemMesh);
        }
      }

      // Sync diegetic 3D statuses (candles, oil slicks, curses, frost, jail, vote orbs)
      syncDiegeticStatuses(rig, p.visibleStatuses, p.voteCount);
    }

    // Remove departed players
    for (const [id, rig] of this.avatarRigs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(rig.root);
        disposeObject3D(rig.root);
        this.avatarRigs.delete(id);
      }
    }
  }

  public addCameraShake(amount: number) {
    this.cameraShake = Math.min(0.24, Math.max(this.cameraShake, amount));
  }

  public playLocalSkillCast(targetIds: string[], roleId: string) {
    if (!this.state) return;
    const role = getRole(roleId);
    const total = Math.max(4, this.state.players.length);
    const me = this.state.players.find((p) => p.id === this.state!.myPlayerId);
    const start = me
      ? this.getSeatWorldPos(me.seatIndex, total).setY(1.42)
      : new THREE.Vector3(0, 1.4, 0);
    const hex = role.faction === 'werewolf' ? 0xff4d54 : role.faction === 'neutral' ? 0x5cc8ff : 0x38d975;

    this.fpHands?.triggerActionSwing();
    for (const tid of targetIds) {
      const tp = this.state.players.find((p) => p.id === tid);
      if (!tp) continue;
      const end = this.getSeatWorldPos(tp.seatIndex, total).setY(1.42);
      if (role.category === 'info') {
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'truth_beam', start, end, 0x5cc8ff, 1.25));
      } else if (role.category === 'protect') {
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'holy_shield', start, end, 0x38d975, 1.25));
      } else if (role.category === 'kill') {
        if (role.heldItem === 'musket') {
          this.activeVfx.push(spawnDiegeticVfx(this.scene, 'gunshot', start, end, 0xffd166, 0.9));
        } else if (role.heldItem === 'potion_dual' || role.heldItem === 'poison_vial') {
          this.activeVfx.push(spawnDiegeticVfx(this.scene, 'potion', start, end, 0x9b5de5, 1.15));
        } else {
          this.activeVfx.push(spawnDiegeticVfx(this.scene, 'claw_slash', start, end, 0xff4d54, 1.05));
        }
      } else if (role.category === 'control') {
        if (role.heldItem === 'frost_orb') {
          this.activeVfx.push(spawnDiegeticVfx(this.scene, 'frost_shatter', start, end, 0x72efdd, 1.2));
        } else {
          this.activeVfx.push(spawnDiegeticVfx(this.scene, 'curse_vortex', start, end, 0xc77dff, 1.3));
        }
      } else {
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'potion', start, end, hex, 1.1));
      }
    }
  }

  public playDiegeticEvent(evt: DiegeticEvent) {
    if (!this.state) return;
    const total = Math.max(4, this.state.players.length);
    const getPos = (pid?: string) => {
      if (!pid) return new THREE.Vector3(0, 1.4, 0);
      const pl = this.state!.players.find((p) => p.id === pid);
      if (!pl) return new THREE.Vector3(0, 1.4, 0);
      const p = this.getSeatWorldPos(pl.seatIndex, total);
      return p.setY(1.45);
    };

    const start = getPos(evt.fromPlayerId);
    const end = getPos(evt.targetPlayerId);

    switch (evt.type) {
      case 'throw_potion': {
        const hex = evt.color ? new THREE.Color(evt.color).getHex() : 0x2ead5b;
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'potion', start, end, hex, 1.25));
        break;
      }
      case 'gunshot':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'gunshot', start, end, 0xffd166, 0.95));
        this.addCameraShake(0.11);
        break;
      case 'douse_oil':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'oil_splash', start, end, 0x1c1722, 1.15));
        break;
      case 'fire_burst':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'fire_pillar', start, end, 0xff6b1a, 1.45));
        this.addCameraShake(0.09);
        break;
      case 'frost_freeze':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'frost_shatter', start, end, 0x72efdd, 1.25));
        break;
      case 'curse_cast':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'curse_vortex', start, end, 0xc77dff, 1.45));
        break;
      case 'shield_glow':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'holy_shield', start, end, 0x38d975, 1.35));
        break;
      case 'heart_link':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'beam', start, end, 0xff5c8a, 1.45));
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'heart_bloom', start, start, 0xff5c8a, 1.35));
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'heart_bloom', end, end, 0xff5c8a, 1.35));
        break;
      case 'heart_break':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'heart_bloom', end, end, 0xff2a6d, 1.5));
        this.addCameraShake(0.07);
        break;
      case 'flute_notes':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'music_wave', start, end, 0xf5c542, 1.4));
        break;
      case 'reveal_flash':
      case 'seer_spark':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'truth_beam', start, end, 0xf5c542, 1.45));
        break;
      case 'night_death_slash':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'claw_slash', start, end, 0xd9383a, 1.35));
        this.addCameraShake(0.12);
        break;
      case 'poison_death':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'poison_cloud', start, end, 0x9ef01a, 1.5));
        this.addCameraShake(0.06);
        break;
      case 'soul_ascend':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'soul_ascend', end, end, 0x80ffea, 2.35));
        break;
      case 'bell_ring':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'shockwave', start, new THREE.Vector3(0, 0.14, 0), 0xf5c542, 1.25));
        break;
      case 'bear_growl':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'shockwave', start, start, 0xff7b29, 1.2));
        this.addCameraShake(0.08);
        break;
      case 'thunder_storm':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'lightning_bolt', start, new THREE.Vector3(1.2, 0, -1.0), 0xcaf0f8, 0.95));
        this.addCameraShake(0.14);
        break;
      case 'gallows_hang':
        this.executionElapsed = 0;
        this.executionRiseBurstFired = false;
        this.executionDropBurstFired = false;
        this.executionSoulFired = false;
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'wood_splinters', end, end.clone().setY(0.35), 0x8c5e3c, 1.1));
        this.addCameraShake(0.06);
        break;
      case 'crown_pass':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'projectile', start, end, 0xf5c542, 0.95));
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'truth_beam', start, end, 0xf5c542, 1.45));
        break;
      default:
        break;
    }
  }

  private getSeatWorldPos(seatIndex: number, totalSeats: number): THREE.Vector3 {
    const angle = (seatIndex / totalSeats) * Math.PI * 2;
    return new THREE.Vector3(
      Math.sin(angle) * CAMPFIRE_SEAT_RADIUS,
      0,
      Math.cos(angle) * CAMPFIRE_SEAT_RADIUS
    );
  }

  // =========================================================================
  // INPUT HANDLING (Drag-to-Look, Keyboard Look, Raycast Point/Click)
  // =========================================================================
  private bindEvents() {
    const el = this.renderer.domElement;
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);

    el.addEventListener('pointerdown', (e) => {
      this.isDragging = true;
      this.dragMoved = 0;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    });

    window.addEventListener('pointermove', (e) => {
      const rect = el.getBoundingClientRect();
      this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (this.isDragging) {
        const dx = e.clientX - this.lastPointerX;
        const dy = e.clientY - this.lastPointerY;
        this.dragMoved += Math.abs(dx) + Math.abs(dy);
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;

        const canRotate = this.state?.me ? this.state.me.canRotateCamera : true;
        if (canRotate) {
          this.targetRelYaw = THREE.MathUtils.clamp(this.targetRelYaw - dx * 0.0046, -2.15, 2.15);
          this.targetRelPitch = THREE.MathUtils.clamp(this.targetRelPitch - dy * 0.0038, -0.46, 0.65);
        }
      } else {
        this.updateHoverRaycast();
      }
    });

    window.addEventListener('pointerup', () => {
      if (this.isDragging && this.dragMoved < 9) {
        // Click! Raycast player to point / vote / target skill!
        this.updateHoverRaycast();
        if (this.hoveredPlayerId) {
          this.fpHands?.triggerActionSwing();
          this.callbacks.onClickPlayer(this.hoveredPlayerId);
        }
      }
      this.isDragging = false;
    });
  }

  private handleResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    this.keysDown.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keysDown.delete(e.code);
  };

  private updateHoverRaycast() {
    if (!this.state || this.state.phase === 'lobby' || this.state.me?.eyesClosed) {
      if (this.hoveredPlayerId !== null) {
        this.hoveredPlayerId = null;
        this.callbacks.onHoverPlayer(null);
      }
      return;
    }

    const hitBoxes: THREE.Object3D[] = [];
    for (const [id, rig] of this.avatarRigs.entries()) {
      if (rig.root.visible) {
        rig.hitBox.userData.playerId = id;
        hitBoxes.push(rig.hitBox);
      }
    }

    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const hits = this.raycaster.intersectObjects(hitBoxes, false);
    const nextHover = hits.length > 0 ? (hits[0].object.userData.playerId as string) : null;

    if (nextHover !== this.hoveredPlayerId) {
      this.hoveredPlayerId = nextHover;
      this.renderer.domElement.style.cursor = nextHover ? 'pointer' : 'grab';
      this.callbacks.onHoverPlayer(nextHover);
    }
  }

  // =========================================================================
  // MAIN RENDER LOOP
  // =========================================================================
  private animate = () => {
    if (this.disposed) return;
    this.animFrameId = requestAnimationFrame(this.animate);

    const dt = Math.min(0.05, this.clock.getDelta());
    const elapsed = this.clock.elapsedTime;

    const canRotate = this.state?.me ? this.state.me.canRotateCamera : true;
    const myEyesClosed = Boolean(this.state?.me?.eyesClosed);

    // Keyboard head-panning (locked when frozen/jailed/sleeping!)
    const turnSpeed = 1.9;
    if (canRotate) {
      if (this.keysDown.has('ArrowLeft') || this.keysDown.has('KeyA')) {
        this.targetRelYaw = THREE.MathUtils.clamp(this.targetRelYaw + turnSpeed * dt, -2.15, 2.15);
      }
      if (this.keysDown.has('ArrowRight') || this.keysDown.has('KeyD')) {
        this.targetRelYaw = THREE.MathUtils.clamp(this.targetRelYaw - turnSpeed * dt, -2.15, 2.15);
      }
      if (this.keysDown.has('ArrowUp') || this.keysDown.has('KeyW')) {
        this.targetRelPitch = THREE.MathUtils.clamp(this.targetRelPitch + 1.2 * dt, -0.46, 0.65);
      }
      if (this.keysDown.has('ArrowDown') || this.keysDown.has('KeyS')) {
        this.targetRelPitch = THREE.MathUtils.clamp(this.targetRelPitch - 1.2 * dt, -0.46, 0.65);
      }
    } else if (myEyesClosed) {
      // Respectful sleeping posture: bow first-person gaze gently downward toward campfire!
      this.targetRelYaw += (0 - this.targetRelYaw) * Math.min(1, dt * 4);
      this.targetRelPitch += (-0.28 - this.targetRelPitch) * Math.min(1, dt * 4);
    }

    this.relYaw += (this.targetRelYaw - this.relYaw) * Math.min(1, dt * 11);
    this.relPitch += (this.targetRelPitch - this.relPitch) * Math.min(1, dt * 11);

    // Smooth Day / Night sky & lighting transition
    const phase = this.state?.phase || 'lobby';
    const targetDay =
      phase === 'day_discuss' || phase === 'day_vote' || phase === 'day_verdict'
        ? 0.82
        : phase === 'day_defense' || phase === 'last_words' || phase === 'mayor_heir'
          ? 0.56
          : phase === 'execution'
            ? 0.24
            : phase === 'dawn'
              ? 0.62
              : phase === 'lobby'
                ? 0.12
                : 0.04;
    this.dayFactor += (targetDay - this.dayFactor) * Math.min(1, dt * 1.6);

    this.tmpSkyCol.copy(this.mapHandles.skyColorNight).lerp(this.mapHandles.skyColorDay, this.dayFactor);
    this.tmpFogCol.copy(this.mapHandles.fogColorNight).lerp(this.mapHandles.fogColorDay, this.dayFactor);
    (this.scene.background as THREE.Color).copy(this.tmpSkyCol);
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(this.tmpFogCol);
    const targetFog = this.state?.atmosphere.fogActive ? 0.088 : THREE.MathUtils.lerp(0.038, 0.022, this.dayFactor);
    this.fogDensityCurrent += (targetFog - this.fogDensityCurrent) * Math.min(1, dt * 1.8);
    fog.density = this.fogDensityCurrent;

    this.mapHandles.update(
      dt,
      elapsed,
      this.dayFactor,
      Boolean(this.state?.atmosphere.stormActive),
      Boolean(this.state?.atmosphere.bloodMoon)
    );

    // Update 3D Trial Overhead Spotlight & 4-Stage Trapdoor Wooden Gallows!
    let hangProgress = 0;
    const trialAccusedId = this.state?.trial?.accusedId || null;
    const showTrialRig = Boolean(
      this.state &&
        trialAccusedId &&
        (phase === 'day_defense' || phase === 'day_verdict' || phase === 'last_words' || phase === 'execution')
    );

    if (showTrialRig && this.state && trialAccusedId) {
      const accused = this.state.players.find((p) => p.id === trialAccusedId);
      if (accused) {
        const total = Math.max(4, this.state.players.length);
        const seatPos = this.getSeatWorldPos(accused.seatIndex, total);
        this.trialRigGroup.visible = true;
        this.trialRigGroup.position.copy(seatPos);
        this.trialRigGroup.lookAt(0, 0, 0);

        const isExec = phase === 'execution';
        const isLastWords = phase === 'last_words';
        const spotColor = isExec ? 0xd9383a : isLastWords ? 0xff7a22 : 0xffd166;
        this.spotlightConeMat.color.setHex(spotColor);
        this.spotlightConeMat.opacity = isExec
          ? 0.24 + Math.sin(elapsed * 9) * 0.05
          : 0.14 + Math.sin(elapsed * 3.5) * 0.03;
        this.spotlightPoint.color.setHex(spotColor);
        this.spotlightPoint.intensity = isExec ? 5.2 : 3.4;

        if (isExec) {
          this.executionElapsed += dt;
          hangProgress = THREE.MathUtils.clamp(this.executionElapsed / 6.2, 0, 1);
          this.gallowsGroup.visible = true;

          // Stage 1 (0..0.16): Gallows rises out of earth!
          const rise = THREE.MathUtils.smoothstep(hangProgress, 0.0, 0.16);
          this.gallowsGroup.position.y = THREE.MathUtils.lerp(-4.2, 0, rise);
          if (hangProgress >= 0.14 && !this.executionRiseBurstFired) {
            this.executionRiseBurstFired = true;
            const groundPos = seatPos.clone().setY(0.2);
            this.activeVfx.push(spawnDiegeticVfx(this.scene, 'wood_splinters', groundPos, groundPos, 0x724b2e, 1.0));
            this.addCameraShake(0.05);
          }

          // Lantern sway accelerates slightly at trapdoor slam
          const lanternBoost = hangProgress >= 0.40 ? Math.exp(-(hangProgress - 0.40) * 3) * 0.28 : 0.06;
          this.gallowsLanternPivot.rotation.z = Math.sin(elapsed * 3.6) * (0.08 + lanternBoost);

          // Stage 3 (0.40+): HINGED TRAPDOORS SLAM OPEN 82° DOWNWARD!
          const doorOpen = THREE.MathUtils.smoothstep(hangProgress, 0.40, 0.435);
          const doorBounce =
            hangProgress > 0.435 && hangProgress < 0.56
              ? Math.sin((hangProgress - 0.435) * 58) * 0.14 * Math.exp(-(hangProgress - 0.435) * 18)
              : 0;
          const flapAngle = doorOpen * 1.42 + doorBounce;
          this.gallowsTrapdoorL.rotation.z = -flapAngle;
          this.gallowsTrapdoorR.rotation.z = flapAngle;

          // Rope lengthens tautly on drop & swings in dampened pendulum!
          const ropeStretch = THREE.MathUtils.lerp(0.88, 1.38, THREE.MathUtils.smoothstep(hangProgress, 0.40, 0.47));
          this.gallowsRopePivot.scale.y = ropeStretch;
          if (hangProgress >= 0.40) {
            const damp = Math.exp(-(hangProgress - 0.40) * 2.4);
            this.gallowsRopePivot.rotation.z = Math.sin(elapsed * 4.3) * (0.04 + 0.14 * damp);
          } else {
            this.gallowsRopePivot.rotation.z = Math.sin(elapsed * 11) * 0.035;
          }

          // Stage 3 Impact Burst (p >= 0.41): Splinters + Crimson Shock + Camera Shake!
          if (hangProgress >= 0.41 && !this.executionDropBurstFired) {
            this.executionDropBurstFired = true;
            const deckPos = seatPos.clone().setY(1.1);
            this.activeVfx.push(spawnDiegeticVfx(this.scene, 'wood_splinters', deckPos, deckPos, 0x8c5e3c, 1.15));
            this.activeVfx.push(spawnDiegeticVfx(this.scene, 'shockwave', seatPos, seatPos.clone().setY(0.15), 0xd9383a, 1.1));
            this.addCameraShake(0.15);
          }

          // Stage 4 (p >= 0.54): Luminous Soul Orb Spirals Skyward!
          if (hangProgress >= 0.54 && !this.executionSoulFired) {
            this.executionSoulFired = true;
            const soulPos = seatPos.clone().setY(1.85);
            this.activeVfx.push(spawnDiegeticVfx(this.scene, 'soul_ascend', soulPos, soulPos, 0x80ffea, 2.5));
          }
        } else {
          this.gallowsGroup.visible = false;
          this.gallowsTrapdoorL.rotation.z = 0;
          this.gallowsTrapdoorR.rotation.z = 0;
        }
      } else {
        this.trialRigGroup.visible = false;
      }
    } else {
      this.trialRigGroup.visible = false;
      this.gallowsGroup.visible = false;
    }

    // Decay subtle impact camera shake
    if (this.cameraShake > 0.001) {
      this.cameraShake = Math.max(0, this.cameraShake - dt * 2.6);
    } else {
      this.cameraShake = 0;
    }
    const shakeX = this.cameraShake > 0 ? (Math.random() - 0.5) * this.cameraShake : 0;
    const shakeY = this.cameraShake > 0 ? (Math.random() - 0.5) * this.cameraShake : 0;
    const shakeRoll = this.cameraShake > 0 ? (Math.random() - 0.5) * this.cameraShake * 0.8 : 0;

    // Position Camera: Lobby Showcase Orbit vs First-Person Seated POV!
    const isLobby = !this.state || this.state.phase === 'lobby';
    if (isLobby) {
      const orbitAngle = elapsed * 0.14;
      this.camera.position.set(Math.sin(orbitAngle) * 8.2, 3.6, Math.cos(orbitAngle) * 8.2);
      this.camera.lookAt(0, 1.0, 0);
      if (this.fpHands) this.fpHands.root.visible = false;
    } else {
      const me = this.state!.players.find((p) => p.id === this.state!.myPlayerId);
      const total = Math.max(4, this.state!.players.length);
      if (me) {
        const seatPos = this.getSeatWorldPos(me.seatIndex, total);
        this.tmpInward.copy(seatPos).normalize().multiplyScalar(-0.12);
        const isMeHanging = phase === 'execution' && trialAccusedId === me.id;
        let fpLiftY = 0;
        let fpRoll = 0;
        let fpPitchOffset = 0;
        if (isMeHanging) {
          if (hangProgress < 0.40) {
            fpLiftY = THREE.MathUtils.smoothstep(hangProgress, 0.0, 0.16) * 1.16;
            fpRoll = Math.sin(elapsed * 11) * 0.04;
            fpPitchOffset = -0.05;
          } else {
            const dropT = Math.min(1, (hangProgress - 0.40) / 0.08);
            const damp = Math.exp(-(hangProgress - 0.40) * 2.4);
            fpLiftY = THREE.MathUtils.lerp(1.16, 0.64, dropT * dropT);
            fpRoll = Math.sin(elapsed * 4.3) * (0.04 + 0.16 * damp);
            fpPitchOffset = -0.22;
          }
        }

        this.camera.position.set(
          seatPos.x + this.tmpInward.x + shakeX * 0.35,
          1.62 + fpLiftY + Math.sin(elapsed * 1.8) * 0.014 + shakeY * 0.35,
          seatPos.z + this.tmpInward.z
        );
        this.tmpEuler.set(
          this.relPitch + fpPitchOffset + shakeY * 0.45,
          this.baseSeatYaw + this.relYaw + shakeX * 0.45,
          fpRoll + shakeRoll,
          'YXZ'
        );
        this.camera.quaternion.setFromEuler(this.tmpEuler);

        if (this.fpHands) {
          this.fpHands.root.visible = !myEyesClosed && !isMeHanging;
          const isPointing = Boolean(me.pointingAt || this.selectedTargets.size > 0);
          this.fpHands.update(dt, elapsed, isPointing, this.peekingCard);
        }

        // Delta-gated head look broadcast (zero traffic when sitting still or sleeping!)
        this.lookEmitTimer += dt;
        if (this.lookEmitTimer >= 0.16 && canRotate) {
          this.lookEmitTimer = 0;
          if (
            Math.abs(this.relYaw - this.lastSentYaw) > 0.035 ||
            Math.abs(this.relPitch - this.lastSentPitch) > 0.035
          ) {
            this.lastSentYaw = this.relYaw;
            this.lastSentPitch = this.relPitch;
            this.callbacks.onLookChanged(this.relYaw, this.relPitch);
          }
        }
      }
    }

    // Animate all avatars around the campfire
    if (this.state) {
      const total = Math.max(4, this.state.players.length);
      const seatPositions = new Map<string, THREE.Vector3>();
      for (const p of this.state.players) {
        const rig = this.avatarRigs.get(p.id);
        if (rig) {
          seatPositions.set(p.id, rig.root.position.clone().setY(1.3));
        } else {
          seatPositions.set(p.id, this.getSeatWorldPos(p.seatIndex, total).setY(1.3));
        }
      }

      const projected: ProjectedPlayerTag[] = [];
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      const myPointing = this.getMyPointingTarget();

      for (const p of this.state.players) {
        const rig = this.avatarRigs.get(p.id);
        if (!rig) continue;

        const pointPos = p.pointingAt ? seatPositions.get(p.pointingAt) || null : null;
        const isHanging = phase === 'execution' && trialAccusedId === p.id;
        const isOnStand =
          trialAccusedId === p.id &&
          (phase === 'day_defense' || phase === 'day_verdict' || phase === 'last_words' || phase === 'execution');

        animateAvatarRig(rig, dt, elapsed, {
          alive: p.alive,
          sleeping: p.sleeping,
          isHanging,
          hangProgress,
          isOnStand,
          verdictVote: p.verdictVote,
          deathCause: p.deathCause,
          lookYaw: p.lookYaw,
          lookPitch: p.lookPitch,
          speaking: p.speaking,
          speechLevel: p.speechLevel,
          emote: p.emote,
          pointingTargetPos: pointPos,
          isHovered: this.hoveredPlayerId === p.id,
          isSelected: this.selectedTargets.has(p.id) || myPointing === p.id,
        });

        // Project 3D head position to 2D screen for diegetic floating nameplate & speech bubbles!
        if (rig.root.visible && !isLobby) {
          this.tmpVec.copy(rig.root.position);
          const tagYOffset = isHanging
            ? hangProgress < 0.40
              ? 2.38 + THREE.MathUtils.smoothstep(hangProgress, 0.0, 0.16) * 1.16
              : 2.38 + THREE.MathUtils.lerp(1.16, 0.64, Math.min(1, (hangProgress - 0.40) / 0.08))
            : 2.38;
          this.tmpVec.y += tagYOffset;
          const dist = this.tmpVec.distanceTo(this.camera.position);
          this.tmpVec.project(this.camera);
          const inFront = this.tmpVec.z < 1;
          const sx = (this.tmpVec.x * 0.5 + 0.5) * w;
          const sy = (-this.tmpVec.y * 0.5 + 0.5) * h;
          projected.push({
            playerId: p.id,
            x: sx,
            y: sy,
            visible: inFront && sx > -80 && sx < w + 80 && sy > -40 && sy < h + 40,
            distance: dist,
          });
        }
      }

      this.callbacks.onProjectedTags(projected);
    }

    // Step transient 3D VFX
    stepActiveVfx(this.scene, this.activeVfx, dt);

    this.renderer.render(this.scene, this.camera);
  };

  private getMyPointingTarget(): string | null {
    if (!this.state) return null;
    return this.state.players.find((p) => p.id === this.state!.myPlayerId)?.pointingAt || null;
  }
}

// =========================================================================
// 3D CHARACTER WARDROBE LIVE PREVIEW RENDERER
// =========================================================================
export class WardrobePreview {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private rig: AvatarRig | null = null;
  private clock = new THREE.Clock();
  private raf = 0;
  private rotY = 0.25;
  private dragging = false;
  private lastX = 0;

  constructor(container: HTMLElement, initial: AvatarConfig) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#191f30');

    const w = container.clientWidth || 320;
    const h = container.clientHeight || 360;
    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 30);
    this.camera.position.set(0, 1.35, 3.4);
    this.camera.lookAt(0, 1.02, 0);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.appendChild(this.renderer.domElement);

    // Warm campfire rim + cool studio fill
    this.scene.add(new THREE.HemisphereLight(0x88a8d9, 0x1d1a26, 0.9));
    const warmKey = new THREE.PointLight(0xff9c45, 4.2, 12);
    warmKey.position.set(2.2, 2.4, 2.5);
    this.scene.add(warmKey);
    const coolRim = new THREE.DirectionalLight(0x60a5fa, 0.8);
    coolRim.position.set(-2.5, 2.5, -2.0);
    this.scene.add(coolRim);

    // Pedestal log
    const ped = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.22, 9),
      new THREE.MeshStandardMaterial({ color: '#5c3d28', flatShading: true })
    );
    ped.position.y = -0.11;
    this.scene.add(ped);

    this.setAvatar(initial);

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastX = e.clientX;
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.rotY += (e.clientX - this.lastX) * 0.012;
      this.lastX = e.clientX;
    });
    window.addEventListener('pointerup', () => {
      this.dragging = false;
    });

    this.loop();
  }

  public setAvatar(config: AvatarConfig) {
    if (this.rig) {
      this.scene.remove(this.rig.root);
      disposeObject3D(this.rig.root);
    }
    this.rig = buildLowPolyAvatar(config, 'preview', false);
    this.scene.add(this.rig.root);
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    if (!this.dragging) this.rotY += dt * 0.45;
    if (this.rig) {
      this.rig.root.rotation.y = this.rotY;
      this.rig.bodyGroup.position.y = Math.sin(t * 2.2) * 0.03;
    }
    this.renderer.render(this.scene, this.camera);
  };

  public dispose() {
    cancelAnimationFrame(this.raf);
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
