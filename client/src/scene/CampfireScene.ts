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

  // Reusable 3D Trial Spotlight & Low-Poly Wooden Gallows Rig (zero shadow pass!)
  private trialRigGroup: THREE.Group;
  private spotlightCone: THREE.Mesh;
  private spotlightConeMat: THREE.MeshBasicMaterial;
  private spotlightPoint: THREE.PointLight;
  private gallowsGroup: THREE.Group;
  private gallowsRopePivot: THREE.Group;
  private executionElapsed = 0;
  private executionDropBurstFired = false;
  private lastTrialFocusKey = '';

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

    // Build reusable 3D Trial Spotlight & Gallows Rig (hidden until day_defense / execution!)
    const builtRig = this.buildTrialAndGallowsRig();
    this.trialRigGroup = builtRig.root;
    this.spotlightCone = builtRig.spotlightCone;
    this.spotlightConeMat = builtRig.spotlightConeMat;
    this.spotlightPoint = builtRig.spotlightPoint;
    this.gallowsGroup = builtRig.gallowsGroup;
    this.gallowsRopePivot = builtRig.gallowsRopePivot;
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
    const spotlightCone = new THREE.Mesh(new THREE.ConeGeometry(1.55, 5.2, 12, 1, true), spotlightConeMat);
    spotlightCone.position.set(0, 2.6, 0);
    root.add(spotlightCone);

    const spotlightPoint = new THREE.PointLight(0xffd166, 3.6, 8);
    spotlightPoint.position.set(0, 3.5, 0.35);
    root.add(spotlightPoint);

    // Low-poly Indie-Comic Wooden Gallows Post + Beam + Swaying Rope!
    const gallowsGroup = new THREE.Group();
    const timberMat = toonMat('#5e3d26', { roughness: 0.88 });
    const ropeMat = toonMat('#d4b072', { roughness: 0.92 });

    // Thick base plinth
    const plinth = withOutline(new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.18, 1.3), timberMat), 1.04);
    plinth.position.set(0, 0.09, -0.42);
    gallowsGroup.add(plinth);

    // Upright timber post behind the stump
    const upright = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.85, 0.24), timberMat), 1.05);
    upright.position.set(0, 1.92, -0.78);
    gallowsGroup.add(upright);

    // Overhanging horizontal beam stretching above the condemned seat
    const crossbar = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 1.35), timberMat), 1.05);
    crossbar.position.set(0, 3.74, -0.25);
    gallowsGroup.add(crossbar);

    // Angled diagonal wooden brace
    const brace = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.82, 0.14), timberMat), 1.06);
    brace.position.set(0, 3.38, -0.52);
    brace.rotation.x = Math.PI / 4;
    gallowsGroup.add(brace);

    // Hanging braided rope + knot loop attached to overhang tip
    const gallowsRopePivot = new THREE.Group();
    gallowsRopePivot.position.set(0, 3.64, 0.04);

    const ropeLine = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 1.25, 6), ropeMat), 1.08);
    ropeLine.position.y = -0.62;
    gallowsRopePivot.add(ropeLine);

    const ropeKnot = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.18, 6), ropeMat), 1.08);
    ropeKnot.position.y = -1.2;
    gallowsRopePivot.add(ropeKnot);

    const nooseLoop = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.034, 5, 10), ropeMat);
    nooseLoop.position.y = -1.36;
    gallowsRopePivot.add(nooseLoop);

    gallowsGroup.add(gallowsRopePivot);
    gallowsGroup.visible = false;
    root.add(gallowsGroup);

    return { root, spotlightCone, spotlightConeMat, spotlightPoint, gallowsGroup, gallowsRopePivot };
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
      this.executionDropBurstFired = false;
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

        // Equip held item & role card texture
        this.fpHands.setHeldItem(p.heldItem);
        if (snapshot.me) {
          const dispRole = getRole(snapshot.me.displayRoleId);
          this.fpHands.setCardTexture(dispRole.cardCode);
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
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'projectile', start, end, hex, 0.85));
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'burst', end, end, hex, 0.9));
        break;
      }
      case 'gunshot':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'beam', start, end, 0xffd166, 0.35));
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'burst', end, end, 0xff5a5f, 0.8));
        break;
      case 'douse_oil':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'projectile', start, end, 0x1c1917, 0.75));
        break;
      case 'fire_burst':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'burst', end, end, 0xff6b1a, 1.1));
        break;
      case 'frost_freeze':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'burst', end, end, 0x72efdd, 1.0));
        break;
      case 'curse_cast':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'projectile', start, end, 0xc77dff, 0.9));
        break;
      case 'shield_glow':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'burst', end, end, 0x52d17c, 0.85));
        break;
      case 'heart_link':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'beam', start, end, 0xff5c8a, 1.4));
        break;
      case 'flute_notes':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'projectile', start, end, 0xf5c542, 0.95));
        break;
      case 'reveal_flash':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'burst', end, end, 0xf5c542, 1.1));
        break;
      case 'night_death_slash': {
        // Dramatic crimson claw slash & spectral burst over Dawn night victim!
        const slashA = end.clone().add(new THREE.Vector3(-0.55, 0.5, 0));
        const slashB = end.clone().add(new THREE.Vector3(0.55, -0.45, 0));
        const slashC = end.clone().add(new THREE.Vector3(0.55, 0.5, 0));
        const slashD = end.clone().add(new THREE.Vector3(-0.55, -0.45, 0));
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'beam', slashA, slashB, 0xd9383a, 0.65));
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'beam', slashC, slashD, 0xff5a5f, 0.65));
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'burst', end, end, 0xd9383a, 1.25));
        break;
      }
      case 'gallows_hang':
        this.executionElapsed = 0;
        this.executionDropBurstFired = false;
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'burst', end, end, 0xd9383a, 0.8));
        break;
      case 'crown_pass':
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'projectile', start, end, 0xf5c542, 0.95));
        this.activeVfx.push(spawnDiegeticVfx(this.scene, 'burst', end, end, 0xf5c542, 1.0));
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

    // Update 3D Trial Overhead Spotlight & Low-Poly Wooden Gallows!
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
          ? 0.22 + Math.sin(elapsed * 8) * 0.04
          : 0.14 + Math.sin(elapsed * 3.5) * 0.03;
        this.spotlightPoint.color.setHex(spotColor);
        this.spotlightPoint.intensity = isExec ? 4.8 : 3.4;

        if (isExec) {
          this.executionElapsed += dt;
          hangProgress = THREE.MathUtils.clamp((this.executionElapsed - 0.85) / 3.4, 0, 1);
          this.gallowsGroup.visible = true;
          const rise = THREE.MathUtils.smoothstep(this.executionElapsed, 0, 0.85);
          this.gallowsGroup.position.y = THREE.MathUtils.lerp(-3.8, 0, rise);
          const swayAmp = hangProgress > 0.45 ? 0.12 : 0.03;
          this.gallowsRopePivot.rotation.z = Math.sin(elapsed * 4.2) * swayAmp;

          // Dramatic ghostly soul-burst at the exact drop moment!
          if (hangProgress >= 0.65 && !this.executionDropBurstFired) {
            this.executionDropBurstFired = true;
            const burstPos = seatPos.clone().setY(2.2);
            this.activeVfx.push(spawnDiegeticVfx(this.scene, 'burst', burstPos, burstPos, 0xd9383a, 1.3));
            this.activeVfx.push(spawnDiegeticVfx(this.scene, 'burst', burstPos, burstPos, 0x7df9ff, 1.4));
          }
        } else {
          this.gallowsGroup.visible = false;
        }
      } else {
        this.trialRigGroup.visible = false;
      }
    } else {
      this.trialRigGroup.visible = false;
      this.gallowsGroup.visible = false;
    }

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
        const fpLiftY = isMeHanging ? THREE.MathUtils.smoothstep(hangProgress, 0.08, 0.58) * 1.05 : 0;
        const fpRoll = isMeHanging ? Math.sin(elapsed * 4.2) * (hangProgress > 0.45 ? 0.14 : 0.04) : 0;
        const fpPitchOffset = isMeHanging ? -0.18 * hangProgress : 0;

        this.camera.position.set(
          seatPos.x + this.tmpInward.x,
          1.62 + fpLiftY + Math.sin(elapsed * 1.8) * 0.014,
          seatPos.z + this.tmpInward.z
        );
        this.tmpEuler.set(this.relPitch + fpPitchOffset, this.baseSeatYaw + this.relYaw, fpRoll, 'YXZ');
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
          this.tmpVec.y += isHanging ? 2.38 + THREE.MathUtils.smoothstep(hangProgress, 0.08, 0.58) * 1.05 : 2.38;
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
    if (this.rig) this.scene.remove(this.rig.root);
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
