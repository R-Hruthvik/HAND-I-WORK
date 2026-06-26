import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as CANNON from 'cannon-es';

// ─────────────────────────────────────────────
//  CONSTANTS
// ─────────────────────────────────────────────
const HAND_SCALE           = 7;
const HAND_Z_OFFSET        = 1.5;
const LERP_HAND            = 0.45;
const PINCH_ENTER          = 0.08;
const PINCH_EXIT           = 0.12;
const GESTURE_HOLD         = 1;
const MOUSE_HOVER_RADIUS   = 2.2;

// Spring physics
const SPRING_STIFFNESS     = 8.0;
const SPRING_DAMPING       = 4.5;
const MOVE_GAIN            = 3.0;
const ROTATION_GAIN        = 2.5;

// Camera tracking
const CAMERA_TRACK_SPEED   = 0.10;
const SETTLE_VELOCITY_THR  = 0.1;
const SETTLE_FRAME_COUNT   = 30;

// Scale limits
const SCALE_MIN            = 0.2;
const SCALE_MAX            = 5.0;

// Throw
const THROW_VELOCITY_MULT  = 1.5;

// ─────────────────────────────────────────────
//  STATE
// ─────────────────────────────────────────────
const state = {
    selectedObject: null,
    objects: [],
    pointerTarget: null,
    markerMesh: null,
    handLostAt: null,
    _started: false,
    cameraTracking: false,
    settleTimer: 0,

    // Per-hand state (indexed by 'Left' | 'Right')
    hands: {
        Left: {
            detected: false,
            gesture: 'None',
            prevGesture: 'None',
            gestureHold: 0,
            pendingGesture: null,
            handPos: new THREE.Vector3(),
            palmNDC: new THREE.Vector2(),
            pinchDist: 0,
            indexTipWorld: new THREE.Vector3(),
            smoothedLm: null,
            smoothAlpha: 0.55,
            // Spring state
            isGrabbing: false,
            grabbedObject: null,
            springVel: new THREE.Vector3(),
            moveBaseHand: new THREE.Vector3(),
            moveBaseObj: new THREE.Vector3(),
            // Rotation state (for open-palm rotation)
            rotBaseQuat: new THREE.Quaternion(),
            rotBasePalmNrm: new THREE.Vector3(),
            // Scale state
            scaleBaseDist: 0,
            scaleBaseObjScale: 1,
            // Throw
            throwVelocity: new THREE.Vector3(),
            velHistory: [],
            releaseHold: 0,
            lostFrameCount: 0,
        },
        Right: {
            detected: false,
            gesture: 'None',
            prevGesture: 'None',
            gestureHold: 0,
            pendingGesture: null,
            handPos: new THREE.Vector3(),
            palmNDC: new THREE.Vector2(),
            pinchDist: 0,
            indexTipWorld: new THREE.Vector3(),
            smoothedLm: null,
            smoothAlpha: 0.55,
            isGrabbing: false,
            grabbedObject: null,
            springVel: new THREE.Vector3(),
            moveBaseHand: new THREE.Vector3(),
            moveBaseObj: new THREE.Vector3(),
            rotBaseQuat: new THREE.Quaternion(),
            rotBasePalmNrm: new THREE.Vector3(),
            scaleBaseDist: 0,
            scaleBaseObjScale: 1,
            throwVelocity: new THREE.Vector3(),
            velHistory: [],
            releaseHold: 0,
            lostFrameCount: 0,
        },
    },
};

// ─────────────────────────────────────────────
//  SPRING PHYSICS
// ─────────────────────────────────────────────
function springUpdate(velocity, current, target, dt) {
    const force = new THREE.Vector3()
        .copy(target)
        .sub(current)
        .multiplyScalar(SPRING_STIFFNESS)
        .sub(velocity.clone().multiplyScalar(SPRING_DAMPING));
    velocity.add(force.multiplyScalar(dt));
    return current.clone().add(velocity.clone().multiplyScalar(dt));
}

// ─────────────────────────────────────────────
//  HELPERS
// ─────────────────────────────────────────────
function getHand(label) {
    return state.hands[label] || null;
}

function otherHand(label) {
    return label === 'Left' ? state.hands.Right : state.hands.Left;
}

// ─────────────────────────────────────────────
//  THREE.JS SETUP
// ─────────────────────────────────────────────
const container = document.getElementById('canvas-container');
const scene     = new THREE.Scene();
scene.background = new THREE.Color('#0d0f14');
scene.fog        = new THREE.FogExp2('#0d0f14', 0.018);

const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 200);
camera.position.set(0, 5, 12);
camera.lookAt(0, 0, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI / 2 - 0.05;
controls.minDistance = 3;
controls.maxDistance = 30;

// Lighting
const ambient = new THREE.AmbientLight(0xffffff, 0.4);
scene.add(ambient);

const sun = new THREE.DirectionalLight(0xffeedd, 1.2);
sun.position.set(6, 12, 8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 0.5;
sun.shadow.camera.far  = 60;
sun.shadow.camera.left = sun.shadow.camera.bottom = -15;
sun.shadow.camera.right = sun.shadow.camera.top = 15;
sun.shadow.bias = -0.0003;
scene.add(sun);

const fill = new THREE.DirectionalLight(0xaaccff, 0.4);
fill.position.set(-8, 4, -4);
scene.add(fill);

const rimLight = new THREE.PointLight(0x7c6dfa, 1.5, 25);
rimLight.position.set(0, 8, -8);
scene.add(rimLight);

// Floor
const floorGeo = new THREE.PlaneGeometry(80, 80);
const floorMat = new THREE.ShadowMaterial({ opacity: 0.18, color: 0x000000 });
const floor = new THREE.Mesh(floorGeo, floorMat);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const grid = new THREE.GridHelper(60, 60, 0x1a1d2e, 0x13151f);
scene.add(grid);

// Pointer marker (shown when pointing at an object)
const markerGeo = new THREE.TorusGeometry(0.2, 0.04, 12, 32);
const markerMat = new THREE.MeshStandardMaterial({
    color: 0x7c6dfa, emissive: 0x7c6dfa, emissiveIntensity: 0.8,
    roughness: 0.3, metalness: 0.1,
});
const markerMesh = new THREE.Mesh(markerGeo, markerMat);
markerMesh.visible = false;
scene.add(markerMesh);
state.markerMesh = markerMesh;

// ─────────────────────────────────────────────
//  3D HAND SKELETON
// ─────────────────────────────────────────────
const HAND_CONNECTIONS = [
    [0,1],[1,2],[2,3],[3,4],
    [0,5],[5,6],[6,7],[7,8],
    [0,9],[9,10],[10,11],[11,12],
    [0,13],[13,14],[14,15],[15,16],
    [0,17],[17,18],[18,19],[19,20],
    [5,9],[9,13],[13,17]
];

const NUM_JOINTS = 21;
const jointGeo   = new THREE.SphereGeometry(0.045, 8, 8);

// Joint materials — tip joints glow brighter
const jointMats = Array.from({length: NUM_JOINTS}, (_, i) => {
    const isTip = [4,8,12,16,20].includes(i);
    return new THREE.MeshStandardMaterial({
        color:    isTip ? 0xf472b6 : 0x7c6dfa,
        emissive: isTip ? 0xf472b6 : 0x7c6dfa,
        emissiveIntensity: isTip ? 0.8 : 0.4,
        roughness: 0.3, metalness: 0.1,
    });
});

// ── Left hand (purple/pink) ──
const jointMeshesLeft = jointMats.map(mat => {
    const m = new THREE.Mesh(jointGeo, mat);
    m.visible = false;
    m.castShadow = false;
    scene.add(m);
    return m;
});

const boneMatLeft = new THREE.MeshStandardMaterial({
    color: 0x7c6dfa, emissive: 0x5a4fcc, emissiveIntensity: 0.3,
    roughness: 0.4, metalness: 0.1, transparent: true, opacity: 0.85,
});
const boneMeshesLeft = HAND_CONNECTIONS.map(() => {
    const boneGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 6);
    const m = new THREE.Mesh(boneGeo, boneMatLeft.clone());
    m.visible = false;
    m.castShadow = false;
    scene.add(m);
    return m;
});

const palmLightLeft = new THREE.PointLight(0x7c6dfa, 0, 4);
scene.add(palmLightLeft);

// ── Right hand (green/blue) ──
const jointMatsRight = Array.from({length: NUM_JOINTS}, (_, i) => {
    const isTip = [4,8,12,16,20].includes(i);
    return new THREE.MeshStandardMaterial({
        color:    isTip ? 0x60a5fa : 0x34d399,
        emissive: isTip ? 0x60a5fa : 0x34d399,
        emissiveIntensity: isTip ? 0.8 : 0.4,
        roughness: 0.3, metalness: 0.1,
    });
});

const jointMeshesRight = jointMatsRight.map(mat => {
    const m = new THREE.Mesh(jointGeo, mat);
    m.visible = false;
    m.castShadow = false;
    scene.add(m);
    return m;
});

const boneMatRight = new THREE.MeshStandardMaterial({
    color: 0x34d399, emissive: 0x2aab7a, emissiveIntensity: 0.3,
    roughness: 0.4, metalness: 0.1, transparent: true, opacity: 0.85,
});
const boneMeshesRight = HAND_CONNECTIONS.map(() => {
    const boneGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 6);
    const m = new THREE.Mesh(boneGeo, boneMatRight.clone());
    m.visible = false;
    m.castShadow = false;
    scene.add(m);
    return m;
});

const palmLightRight = new THREE.PointLight(0x34d399, 0, 4);
scene.add(palmLightRight);

function updateHandSkeleton(landmarks, handLabel, handState) {
    const isLeft = handLabel !== 'Right';
    const jointMeshes = isLeft ? jointMeshesLeft : jointMeshesRight;
    const boneMeshes = isLeft ? boneMeshesLeft : boneMeshesRight;
    const pLight = isLeft ? palmLightLeft : palmLightRight;

    if (!landmarks) {
        jointMeshes.forEach(m => m.visible = false);
        boneMeshes.forEach(m => m.visible = false);
        pLight.intensity = 0;
        return;
    }

    const wrist = landmarks[0];
    const HAND_SIZE = 4.0;
    const handQuat = getHandOrientation(handState.handPos);

    const worldPts = landmarks.map(lm => {
        const dx = -(lm.x - wrist.x) * HAND_SIZE;
        const dy = -(lm.y - wrist.y) * HAND_SIZE;
        const dz = (lm.z - wrist.z) * HAND_SIZE;
        const offset = new THREE.Vector3(dx, dy, dz);
        offset.applyQuaternion(handQuat);
        return handState.handPos.clone().add(offset);
    });

    handState.indexTipWorld.copy(worldPts[8]);

    jointMeshes.forEach((mesh, i) => {
        mesh.position.copy(worldPts[i]);
        mesh.visible = true;
    });

    HAND_CONNECTIONS.forEach(([a, b], i) => {
        const pA = worldPts[a];
        const pB = worldPts[b];
        if (!pA || !pB) return;
        const len = pA.distanceTo(pB);
        if (len < 0.001) { boneMeshes[i].visible = false; return; } // skip degenerate
        const mid = pA.clone().add(pB).multiplyScalar(0.5);
        const dir = pB.clone().sub(pA).normalize();
        const bone = boneMeshes[i];
        bone.position.copy(mid);
        bone.scale.set(1, len, 1);
        const up = new THREE.Vector3(0, 1, 0);
        const quat = new THREE.Quaternion().setFromUnitVectors(up, dir);
        bone.quaternion.copy(quat);
        bone.visible = true;
    });

    pLight.position.copy(worldPts[0]);
    pLight.intensity = 1.2;
}

// ─────────────────────────────────────────────
//  CANNON-ES PHYSICS
// ─────────────────────────────────────────────
const world = new CANNON.World();
world.gravity.set(0, -9.82, 0);
world.broadphase = new CANNON.NaiveBroadphase();
world.solver.iterations = 10;
world.allowSleep = true;

const defaultMat = new CANNON.Material('default');
world.addContactMaterial(new CANNON.ContactMaterial(defaultMat, defaultMat, {
    friction: 0.45, restitution: 0.48,
}));

// Static floor
const floorBody = new CANNON.Body({ mass: 0, material: defaultMat });
floorBody.addShape(new CANNON.Plane());
floorBody.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
world.addBody(floorBody);

// Invisible walls
const B = 12;
[[0,5,-B,40,20,1],[0,5,B,40,20,1],[-B,5,0,1,20,40],[B,5,0,1,20,40],[0,16,0,40,1,40]].forEach(([x,y,z,w,h,d]) => {
    const b = new CANNON.Body({ mass: 0, material: defaultMat });
    b.addShape(new CANNON.Box(new CANNON.Vec3(w/2, h/2, d/2)));
    b.position.set(x, y, z);
    world.addBody(b);
});

// ─────────────────────────────────────────────
//  OBJECT CREATION
// ─────────────────────────────────────────────
const OBJECT_DEFS = {
    cube:    { geo: () => new THREE.BoxGeometry(1,1,1),          color: 0xa78bfa, shape: () => new CANNON.Box(new CANNON.Vec3(0.5,0.5,0.5)) },
    sphere:  { geo: () => new THREE.SphereGeometry(0.6,32,32),   color: 0xf472b6, shape: () => new CANNON.Sphere(0.6) },
    cone:    { geo: () => new THREE.ConeGeometry(0.6,1.2,32),    color: 0xfb923c, shape: () => new CANNON.Cylinder(0,0.6,1.2,16) },
    torus:   { geo: () => new THREE.TorusGeometry(0.5,0.2,16,50),color: 0x2dd4bf, shape: () => new CANNON.Box(new CANNON.Vec3(0.6,0.6,0.22)) },
    diamond: { geo: () => new THREE.OctahedronGeometry(0.7),     color: 0x60a5fa, shape: () => new CANNON.Sphere(0.7) },
    star:    { geo: () => new THREE.IcosahedronGeometry(0.6,0),  color: 0xfacc15, shape: () => new CANNON.Sphere(0.6) },
};

window.spawnObject = function(type) {
    const def  = OBJECT_DEFS[type];
    if (!def) return;
    const x = (Math.random() - 0.5) * 5;
    const z = (Math.random() - 0.5) * 3;
    const y = 6;

    const mat  = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.35, metalness: 0.15 });
    const mesh = new THREE.Mesh(def.geo(), mat);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.position.set(x, y, z);
    scene.add(mesh);

    const body = new CANNON.Body({ mass: 1, material: defaultMat, shape: def.shape(),
        position: new CANNON.Vec3(x, y, z), linearDamping: 0.05, angularDamping: 0.1 });
    world.addBody(body);

    const obj = { mesh, body, type, baseColor: def.color, state: 'idle' };
    state.objects.push(obj);
    selectObject(obj);
    updateHUD();
    notify(`${type} spawned`);
    return obj;
};

// ─────────────────────────────────────────────
//  VISUAL OBJECT STATES
// ─────────────────────────────────────────────
// States: idle | hover | selected | dragging
function setObjVisualState(obj, s) {
    if (obj.state === s) return;
    obj.state = s;
    const m = obj.mesh.material;
    switch (s) {
        case 'idle':
            m.emissive.setHex(0x000000);
            m.emissiveIntensity = 0;
            obj.mesh.scale.setScalar(1);
            break;
        case 'hover':
            m.emissive.setHex(obj.baseColor);
            m.emissiveIntensity = 0.18;
            break;
        case 'selected':
            m.emissive.setHex(0x34d399);
            m.emissiveIntensity = 0.35;
            obj.mesh.scale.setScalar(1.06);
            break;
        case 'dragging':
            m.emissive.setHex(0xfbbf24);
            m.emissiveIntensity = 0.55;
            obj.mesh.scale.setScalar(1.1);
            break;
    }
}

function selectObject(obj) {
    if (state.selectedObject && state.selectedObject !== obj) {
        setObjVisualState(state.selectedObject, 'idle');
        // Release any active grabs on previous object
        for (const label of ['Left', 'Right']) {
            const h = state.hands[label];
            if (h.grabbedObject === state.selectedObject) {
                forceReleaseGrab(h);
            }
        }
    }
    state.selectedObject = obj;
    if (obj) setObjVisualState(obj, 'selected');
    updateHUD();
}

function removeObject(obj) {
    spawnBurst(obj.mesh.position.clone(), obj.baseColor);
    scene.remove(obj.mesh);
    obj.mesh.geometry.dispose();
    obj.mesh.material.dispose();
    world.removeBody(obj.body);
    state.objects = state.objects.filter(o => o !== obj);
    if (state.selectedObject === obj) state.selectedObject = null;
    // Release from any hand
    for (const label of ['Left', 'Right']) {
        const h = state.hands[label];
        if (h.grabbedObject === obj) {
            h.grabbedObject = null;
            h.isGrabbing = false;
            h.velHistory = [];
        }
    }
    updateHUD();
    notify('object removed');
}

// ─────────────────────────────────────────────
//  BURST PARTICLE EFFECT
// ─────────────────────────────────────────────
function spawnBurst(worldPos, hexColor) {
    const COUNT = 14;
    const geo   = new THREE.BufferGeometry();
    const pos   = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT; i++) {
        pos[i*3] = worldPos.x; pos[i*3+1] = worldPos.y; pos[i*3+2] = worldPos.z;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat    = new THREE.PointsMaterial({ color: hexColor, size: 0.18, transparent: true, opacity: 1 });
    const points = new THREE.Points(geo, mat);
    scene.add(points);

    const vels = Array.from({length: COUNT}, () => new THREE.Vector3(
        (Math.random() - 0.5) * 6,
        Math.random() * 5 + 1,
        (Math.random() - 0.5) * 6
    ));
    let life = 1.0;
    function tick() {
        life -= 0.035;
        if (life <= 0) { scene.remove(points); geo.dispose(); mat.dispose(); return; }
        const arr = geo.attributes.position.array;
        vels.forEach((v, i) => {
            arr[i*3]   += v.x * 0.016; arr[i*3+1] += v.y * 0.016; arr[i*3+2] += v.z * 0.016;
            v.y -= 0.12;
        });
        geo.attributes.position.needsUpdate = true;
        mat.opacity = life;
        requestAnimationFrame(tick);
    }
    tick();
}

// ─────────────────────────────────────────────
//  GESTURE DETECTION  (distance-to-wrist method)
// ─────────────────────────────────────────────
function dist3(a, b) {
    return Math.sqrt((a.x-b.x)**2 + (a.y-b.y)**2 + (a.z-b.z)**2);
}
// 2D distance only (ignores noisy z-coordinates from MediaPipe)
function dist2(a, b) {
    return Math.sqrt((a.x-b.x)**2 + (a.y-b.y)**2);
}

function detectGestures(lm, handState) {
    const wrist = lm[0];
    const pairs = [[8,5],[12,9],[16,13],[20,17]];

    // Pinch: thumb tip [4] close to index tip [8] — use 2D for stability
    const pinchD = dist2(lm[4], lm[8]);
    handState.pinchDist = pinchD;
    const enterPinch = (handState.gesture === 'Pinch') ? PINCH_EXIT : PINCH_ENTER;
    const nowPinch = pinchD < enterPinch;

    // Point: index extended (USE 3D — pointing toward camera is Z-axis movement),
    // other 3 fingers clearly curled (use 2D).
    // 3D captures forward extension toward camera; 2D alone misses it.
    const indexExtended = dist3(lm[8], wrist) > dist3(lm[5], wrist) * 1.1;
    const middleCurled  = dist2(lm[12], wrist) < dist2(lm[9], wrist) * 1.0;
    const ringCurled    = dist2(lm[16], wrist) < dist2(lm[13], wrist) * 1.0;
    const pinkyCurled   = dist2(lm[20], wrist) < dist2(lm[17], wrist) * 1.0;
    const othersCurled  = middleCurled && ringCurled && pinkyCurled;
    const nowPoint = indexExtended && othersCurled;

    // Open: all 4 fingertips extended past their MCPs — use 2D
    const allExtended = pairs.every(([tip, mcp]) =>
        dist2(lm[tip], wrist) > dist2(lm[mcp], wrist) * 1.05
    );
    // Thumb: tip further from wrist than thumb IP joint (landmark 3)
    const thumbExtended = dist2(lm[4], wrist) > dist2(lm[3], wrist) * 1.05;
    const nowOpen = allExtended && thumbExtended && !nowPinch;

    // Fist: ALL fingertips closer to wrist than their MCPs (curled) — use 2D
    const nowFist = pairs.every(([tip, mcp]) =>
        dist2(lm[tip], wrist) < dist2(lm[mcp], wrist) * 1.0
    );

    // Priority: Fist > Pinch > Point > Open
    let raw;
    if (nowFist)                        raw = 'Fist';
    else if (nowPinch && !nowPoint)     raw = 'Pinch';
    else if (nowPoint)                  raw = 'Point';
    else if (nowOpen)                   raw = 'Open';

    // Hold counter: require GESTURE_HOLD consecutive frames before committing
    if (!raw) {
        handState.gesture = 'None';
        handState.gestureHold = 0;
        handState.pendingGesture = null;
    } else if (raw === handState.pendingGesture) {
        handState.gestureHold++;
        if (handState.gestureHold >= GESTURE_HOLD) {
            handState.gesture = raw;
            handState.pendingGesture = null;
        }
    } else {
        handState.pendingGesture = raw;
        handState.gestureHold = 1;
    }

    return handState.gesture;
}

function getPalmNDC(lm) {
    const ids = [0, 5, 9, 13, 17];
    let sx = 0, sy = 0;
    ids.forEach(i => { sx += lm[i].x; sy += lm[i].y; });
    sx /= ids.length; sy /= ids.length;
    return new THREE.Vector2((sx - 0.5) * 2, -(sy - 0.5) * 2);
}

// ─────────────────────────────────────────────
//  HAND HELPERS
// ─────────────────────────────────────────────
function computePalmNormal(lm) {
    if (!lm || lm.length < 18) return new THREE.Vector3(0, 0, -1);
    const p0 = new THREE.Vector3(lm[0].x, lm[0].y, lm[0].z);
    const p1 = new THREE.Vector3(lm[5].x, lm[5].y, lm[5].z);
    const p2 = new THREE.Vector3(lm[17].x, lm[17].y, lm[17].z);
    const a = new THREE.Vector3().copy(p1).sub(p0);
    const b = new THREE.Vector3().copy(p2).sub(p0);
    const cross = new THREE.Vector3().crossVectors(a, b);
    if (cross.lengthSq() < 0.0001) return new THREE.Vector3(0, 0, -1);
    const nrm = cross.normalize();
    if (nrm.z > 0) nrm.negate();
    return nrm;
}

function getHandOrientation(handPos) {
    // Compute a quaternion so the hand's palm faces the sandbox (downward)
    // and fingers point toward the scene center.
    // MediaPipe axes: +Y = finger dir, +Z = palm dir, +X = thumb side
    // We map: MP+X → right, MP+Y → forward (toward center), MP+Z → down
    const toCenter = new THREE.Vector3().subVectors(
        new THREE.Vector3(0, 2, 0), handPos
    );
    if (toCenter.lengthSq() < 0.001) toCenter.set(0, 0, -1);
    toCenter.normalize();
    const forward = new THREE.Vector3(toCenter.x, 0, toCenter.z);
    if (forward.lengthSq() < 0.01) forward.set(0, 0, -1);
    forward.normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(forward, up);
    if (right.lengthSq() < 0.01) right.set(1, 0, 0);
    right.normalize();
    const m = new THREE.Matrix4().makeBasis(right, forward, up.clone().negate());
    return new THREE.Quaternion().setFromRotationMatrix(m);
}

function computeWorldPoints(lm, handPos) {
    const wrist = lm[0];
    const HAND_SIZE = 4.0;
    const handQuat = getHandOrientation(handPos);
    return lm.map(lmPt => {
        const dx = -(lmPt.x - wrist.x) * HAND_SIZE;
        const dy = -(lmPt.y - wrist.y) * HAND_SIZE;
        const dz = (lmPt.z - wrist.z) * HAND_SIZE;
        const offset = new THREE.Vector3(dx, dy, dz);
        offset.applyQuaternion(handQuat);
        return handPos.clone().add(offset);
    });
}

// ─────────────────────────────────────────────
//  MEDIAPIPE RESULTS HANDLER
// ─────────────────────────────────────────────
const videoEl    = document.getElementById('video-input');
const canvasEl   = document.getElementById('webcam-canvas');
const canvasCtx  = canvasEl.getContext('2d');

function startGrab(handState, label) {
    if (!state.selectedObject) return;
    handState.isGrabbing = true;
    handState.grabbedObject = state.selectedObject;
    handState.moveBaseHand.copy(handState.handPos);
    handState.moveBaseObj.copy(state.selectedObject.mesh.position);
    handState.springVel.setZero();
    handState.velHistory = [];

    // Store rotation base for open-palm mode
    if (handState.smoothedLm) {
        const palmNrm = computePalmNormal(handState.smoothedLm);
        handState.rotBasePalmNrm.copy(palmNrm);
        handState.rotBaseQuat.copy(state.selectedObject.mesh.quaternion);
    }

    // Store scale base for dual-pinch mode
    const other = otherHand(label);
    handState.scaleBaseDist = other.detected ? handState.handPos.distanceTo(other.handPos) : 1;
    handState.scaleBaseObjScale = state.selectedObject.mesh.scale.x;

    // Disable physics
    state.selectedObject.body.type = CANNON.Body.KINEMATIC;
    state.selectedObject.body.mass = 0;
    state.selectedObject.body.updateMassProperties();
    state.selectedObject.body.velocity.setZero();
    state.selectedObject.body.angularVelocity.setZero();

    setObjVisualState(state.selectedObject, 'dragging');
    controls.enabled = false;
}

function releaseGrab(handState, label, velocity) {
    if (!handState.grabbedObject) return;
    const obj = handState.grabbedObject;
    obj.body.type = CANNON.Body.DYNAMIC;
    obj.body.mass = 1;
    obj.body.updateMassProperties();
    obj.body.wakeUp();

    if (velocity && velocity.lengthSq() > 0.5) {
        obj.body.velocity.set(velocity.x, velocity.y, velocity.z);
        obj.body.angularVelocity.set(
            (Math.random() - 0.5) * 2,
            (Math.random() - 0.5) * 2,
            (Math.random() - 0.5) * 2
        );
        notify('thrown!');
    }

    setObjVisualState(obj, 'selected');
    handState.isGrabbing = false;
    handState.grabbedObject = null;
    controls.enabled = true;
}

function forceReleaseGrab(handState) {
    if (!handState.isGrabbing) return;
    const obj = handState.grabbedObject;
    if (obj) {
        obj.body.type = CANNON.Body.DYNAMIC;
        obj.body.mass = 1;
        obj.body.updateMassProperties();
        obj.body.wakeUp();
        obj.body.velocity.setZero();
        setObjVisualState(obj, 'selected');
    }
    handState.isGrabbing = false;
    handState.grabbedObject = null;
    controls.enabled = true;
}

function computeThrowVelocity(handState) {
    if (handState.velHistory.length < 2) return null;
    const last = handState.velHistory[handState.velHistory.length - 1];
    const first = handState.velHistory[0];
    const dt = (handState.velHistory.length - 1) * (1/60);
    const vel = new THREE.Vector3().copy(last).sub(first).multiplyScalar(THROW_VELOCITY_MULT / dt);
    return vel;
}

function onResults(results) {
    canvasCtx.save();
    canvasCtx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    canvasCtx.drawImage(results.image, 0, 0, canvasEl.width, canvasEl.height);

    try {
        const hands = results.multiHandLandmarks || [];
        const handednessList = results.multiHandedness || [];
        const numHands = Math.min(hands.length, handednessList.length || hands.length);
        // If one array is longer, cap to shortest to avoid index mismatch.

        // Reset all hand detections — they'll be set to true below if present
        for (const label of ['Left', 'Right']) {
            state.hands[label].detected = false;
        }
        let anyHandDetected = false;

        // Track which labels we've already assigned — MediaPipe sometimes
        // returns duplicate labels (e.g. "Left" & "Left") which would overwrite
        // the same hand slot and leave the other hand undetected.
        const usedLabels = new Set();

        // Process each detected hand
        for (let hi = 0; hi < numHands; hi++) {
            const raw = hands[hi];
            const info = handednessList[hi];
            const label = info ? info.label : (hi === 0 ? 'Left' : 'Right');

            // If label is missing or already used, assign the opposite
            // of whichever label is already taken.
            const finalLabel = (!label || usedLabels.has(label))
                ? (usedLabels.has('Left') ? 'Right' : 'Left')
                : label;
            usedLabels.add(finalLabel);

            // Ghost-hand filter: MediaPipe can hallucinate a second hand
            // (e.g. from face/body). Real hands have landmarks spread across
            // a reasonable area — ghosts are tiny/collapsed or at frame edges.
            const xs = raw.map(p => p.x);
            const ys = raw.map(p => p.y);
            const minX = Math.min(...xs), maxX = Math.max(...xs);
            const minY = Math.min(...ys), maxY = Math.max(...ys);
            const spanX = maxX - minX;
            const spanY = maxY - minY;
            // Very generous bound — only filters out truly collapsed detections
            if (spanX < 0.02 || spanY < 0.02) continue;

            const handState = getHand(finalLabel);
            if (!handState) continue; // safety: should never happen
            handState.detected = true;
            anyHandDetected = true;
            state.handLostAt = null;

            // Smooth landmarks
            if (!handState.smoothedLm || handState.smoothedLm.length !== raw.length) {
                handState.smoothedLm = raw.map(p => ({x: p.x, y: p.y, z: isFinite(p.z) ? p.z : 0}));
            }
            const a = handState.smoothAlpha;
            for (let i = 0; i < raw.length; i++) {
                if (!isFinite(raw[i].x) || !isFinite(raw[i].y) || !isFinite(raw[i].z)) continue;
                handState.smoothedLm[i].x += (raw[i].x - handState.smoothedLm[i].x) * a;
                handState.smoothedLm[i].y += (raw[i].y - handState.smoothedLm[i].y) * a;
                handState.smoothedLm[i].z += (raw[i].z - handState.smoothedLm[i].z) * a;
            }
            const lm = handState.smoothedLm;

            // Draw 2D skeleton on PiP canvas
            const drawColor = label === 'Right' ? '#34d399' : '#7c6dfa';
            drawConnectors(canvasCtx, lm, HAND_CONNECTIONS, { color: drawColor, lineWidth: 1.5 });
            drawLandmarks(canvasCtx, lm, { color: label === 'Right' ? '#60a5fa' : '#f472b6', lineWidth: 1, radius: 2.5 });

            // Save previous gesture BEFORE detectGestures updates it
            handState.prevGesture = handState.gesture;
            // Detect gesture for this hand
            const gesture = detectGestures(lm, handState);
            // detectGestures already writes to handState.gesture internally
            // handState.gesture is already set — no need to assign again

            // ── WORLD MAPPING ──
            // The PiP canvas is CSS-mirrored (scaleX(-1)), which means MediaPipe
            // sees a mirrored image. In a mirror, the physical left hand looks
            // like a right hand — so MediaPipe's handedness label is inverted.
            // We account for this by inverting the label→side mapping.
            // Ensure camera matrix is fresh (could have moved via OrbitControls).
            camera.updateMatrixWorld(true);
            const SPREAD_X = 16;
            const SPREAD_Y = 10;
            const BASE_DEPTH = -8;
            const reachZ = BASE_DEPTH + (lm[0].z * 20);
            // Invert: MediaPipe "Left" → physical right hand → right side (+1)
            const side = label === 'Left' ? 1 : -1;
            const localWrist = new THREE.Vector3(
                side * Math.abs(lm[0].x - 0.5) * SPREAD_X,
                -(lm[0].y - 0.5) * SPREAD_Y,
                reachZ
            );
            const targetWorldWrist = localWrist.applyMatrix4(camera.matrixWorld);
            targetWorldWrist.y = Math.max(0.5, targetWorldWrist.y);
            handState.handPos.lerp(targetWorldWrist, LERP_HAND);

            // Update 3D skeleton
            updateHandSkeleton(lm, label, handState);

            // Compute world points for pointing
            const worldPts = computeWorldPoints(lm, handState.handPos);
            handState.indexTipWorld.copy(worldPts[8]);

            // ── POINT: Select ──
            if (gesture === 'Point' && !handState.isGrabbing) {
                const rc = new THREE.Raycaster();
                const aimDir = handState.indexTipWorld.clone().sub(camera.position).normalize();
                rc.set(camera.position, aimDir);
                const hits = rc.intersectObjects(state.objects.map(o => o.mesh));
                if (hits.length > 0) {
                    const hitObj = state.objects.find(o => o.mesh === hits[0].object);
                    state.pointerTarget = hitObj;
                    state.markerMesh.visible = true;
                    state.markerMesh.position.copy(hits[0].point);
                    const normal = hits[0].face.normal.clone().transformDirection(hits[0].object.matrixWorld);
                    if (normal.lengthSq() > 0.001) {
                        state.markerMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1), normal.normalize());
                    }
                    if (state.selectedObject !== hitObj) {
                        selectObject(hitObj);
                    }
                } else {
                    // Only clear if no other hand is pointing
                    const other = otherHand(label);
                    if (!other.detected || other.gesture !== 'Point') {
                        state.pointerTarget = null;
                        state.markerMesh.visible = false;
                    }
                }
            } else if (!handState.isGrabbing && handState.prevGesture === 'Point') {
                const other = otherHand(label);
                if (!other.detected || other.gesture !== 'Point') {
                    state.pointerTarget = null;
                    state.markerMesh.visible = false;
                }
            }

            // ── PINCH: Grab ──
            if (gesture === 'Pinch' && state.selectedObject && !handState.isGrabbing) {
                startGrab(handState, label);
            }

            // ── FIST: Delete / Clear All ──
            if (gesture === 'Fist' && !handState.isGrabbing) {
                if (state.selectedObject) {
                    removeObject(state.selectedObject);
                    notify('deleted');
                } else if (state.objects.length > 0) {
                    [...state.objects].forEach(o => removeObject(o));
                    notify('cleared all');
                }
            }

            // Track velocity history for throw
            if (handState.isGrabbing) {
                handState.velHistory.push(handState.handPos.clone());
                if (handState.velHistory.length > 10) handState.velHistory.shift();
            }
        }

        // ── MULTI-HAND MANIPULATION MODES ──
        const leftHand = state.hands.Left;
        const rightHand = state.hands.Right;

        // Determine which hands are grabbing
        const bothGrabbing = leftHand.isGrabbing && rightHand.isGrabbing;
        const grabHand = leftHand.isGrabbing ? leftHand : (rightHand.isGrabbing ? rightHand : null);
        const other = grabHand ? otherHand(grabHand === leftHand ? 'Left' : 'Right') : null;

        if (grabHand && state.selectedObject) {
            const obj = state.selectedObject;
            const dt = 1 / 60;

            let targetPos;
            if (bothGrabbing) {
                // DUAL-GRAB: follow the midpoint of both hands
                const midHand = new THREE.Vector3().add(leftHand.handPos).add(rightHand.handPos).multiplyScalar(0.5);
                const midBase = new THREE.Vector3().add(leftHand.moveBaseHand).add(rightHand.moveBaseHand).multiplyScalar(0.5);
                const midObj  = new THREE.Vector3().add(leftHand.moveBaseObj).add(rightHand.moveBaseObj).multiplyScalar(0.5);
                targetPos = midObj.clone().add(midHand.clone().sub(midBase).multiplyScalar(MOVE_GAIN));
            } else {
                // SINGLE-GRAB: follow the grabbing hand
                targetPos = grabHand.moveBaseObj.clone().add(
                    grabHand.handPos.clone().sub(grabHand.moveBaseHand).multiplyScalar(MOVE_GAIN)
                );
            }

            const springPos = springUpdate(grabHand.springVel, obj.mesh.position, targetPos, dt);

            // Apply to physics body
            obj.body.position.set(springPos.x, springPos.y, springPos.z);
            obj.body.velocity.setZero();

            // --- Mode detection ---
            const otherGesture = other ? other.gesture : 'None';

            if (bothGrabbing) {
                // ── TRANSLATE + SCALE mode (both pinching) ──
                const d = leftHand.handPos.distanceTo(rightHand.handPos);
                // Use the average of both hands' base scales & distances
                const avgBaseDist = (leftHand.scaleBaseDist + rightHand.scaleBaseDist) / 2;
                const avgBaseScale = (leftHand.scaleBaseObjScale + rightHand.scaleBaseObjScale) / 2;
                const scaleFactor = avgBaseScale * (d / Math.max(0.01, avgBaseDist));
                const clamped = Math.max(SCALE_MIN, Math.min(SCALE_MAX, scaleFactor));
                obj.mesh.scale.setScalar(clamped);
            } else if (other && other.detected && otherGesture === 'Open' && !other.isGrabbing) {
                // ── TRANSLATE + ROTATE mode (one pinches, other opens palm) ──
                const palmNrm = computePalmNormal(other.smoothedLm);
                const currentPalmNrm = new THREE.Vector3(palmNrm.x, palmNrm.y, palmNrm.z);
                // Initialize base if first frame in Open gesture
                if (other.rotBasePalmNrm.lengthSq() < 0.001 || other.prevGesture !== 'Open') {
                    other.rotBasePalmNrm.copy(currentPalmNrm);
                    other.rotBaseQuat.copy(obj.mesh.quaternion);
                }
                const q = new THREE.Quaternion().setFromUnitVectors(other.rotBasePalmNrm, currentPalmNrm);
                const rotQuat = new THREE.Quaternion().copy(other.rotBaseQuat).premultiply(q);
                obj.mesh.quaternion.slerp(rotQuat, 0.15);
                obj.body.quaternion.copy(obj.mesh.quaternion);
            } else if (other && other.detected && !other.isGrabbing) {
                // Reset rotation base when not in Open gesture
                other.rotBasePalmNrm.set(0, 0, 0);
            }
            // else: TRANSLATE ONLY

            // Sync mesh
            obj.mesh.position.copy(obj.body.position);
        }

        // --- Throw detection (pinch released) ---
        for (const label of ['Left', 'Right']) {
            const h = state.hands[label];
            if (h.isGrabbing) {
                if (h.gesture !== 'Pinch') {
                    h.releaseHold = (h.releaseHold || 0) + 1;
                    // Require gesture != 'Pinch' for 3+ consecutive frames to release
                    if (h.releaseHold >= 3) {
                        const vel = computeThrowVelocity(h);
                        releaseGrab(h, label, vel);
                    }
                } else {
                    h.releaseHold = 0;
                }
            } else {
                h.releaseHold = 0;
            }
        }

        // --- Per-hand skeleton cleanup (debounced — 8-frame persistence) ---
        // Higher persistence prevents skeleton flicker during brief MediaPipe
        // tracking dropouts (common when fingers close for a pinch gesture).
        for (const label of ['Left', 'Right']) {
            const h = state.hands[label];
            if (!h.detected) {
                h.lostFrameCount = (h.lostFrameCount || 0) + 1;
                if (h.lostFrameCount >= 8) {
                    updateHandSkeleton(null, label, h);
                }
            } else {
                h.lostFrameCount = 0;
            }
        }

        // --- Both-hands lost cleanup (debounced) ---
        if (!anyHandDetected) {
            if (!state.handLostAt) state.handLostAt = Date.now();
            if (Date.now() - state.handLostAt > 500) {
                for (const label of ['Left', 'Right']) {
                    const h = state.hands[label];
                    if (h.isGrabbing) forceReleaseGrab(h);
                }
                state.pointerTarget = null;
                state.markerMesh.visible = false;
                updateGestureUI(null, null, null);
            }
        } else {
            state.handLostAt = null;
        }

        // --- UI updates ---
        if (leftHand.detected) updateGestureUI(leftHand.gesture, 'Left', leftHand);
        else updateGestureUI(null, 'Left', leftHand);
        if (rightHand.detected) updateGestureUI(rightHand.gesture, 'Right', rightHand);
        else updateGestureUI(null, 'Right', rightHand);

        // Show/hide right hand chip
        const rightChip = document.getElementById('gesture-chip-r');
        if (rightChip) rightChip.style.display = rightHand.detected ? 'inline-flex' : 'none';

    } catch (err) {
        console.error('onResults error', err);
        for (const label of ['Left', 'Right']) {
            const h = state.hands[label];
            if (h.isGrabbing) forceReleaseGrab(h);
            // Hide skeletons on error so they don't persist as ghosts
            updateHandSkeleton(null, label, h);
        }
        controls.enabled = true;
        state.pointerTarget = null;
        state.markerMesh.visible = false;
    }

    canvasCtx.restore();
}

// ─────────────────────────────────────────────
//  UI HELPERS
// ─────────────────────────────────────────────
function updateGestureUI(gesture, handedness, handState) {
    const isRight = handedness === 'Right';
    const chip    = document.getElementById(isRight ? 'gesture-chip-r' : 'gesture-chip');
    const val     = document.getElementById(isRight ? 'gesture-val-r' : 'gesture-val');
    const handEl  = document.getElementById('hand-chip');
    const handVal = document.getElementById('hand-val');
    const pip     = document.getElementById('pip-hand-status');

    if (!gesture || !handState || !handState.detected) {
        if (!isRight) {
            val.textContent = 'no hand';
            handEl.style.display = 'none';
            pip.className = '';
        }
        chip.className = 'status-chip';
        return;
    }

    chip.className = 'status-chip';
    val.textContent = gesture.toLowerCase();
    if (gesture === 'Point')   chip.classList.add('point');
    if (gesture === 'Pinch')   chip.classList.add('pinch');
    if (gesture === 'Open')    chip.classList.add('open');
    if (gesture === 'Fist')    chip.classList.add('fist');

    if (!isRight) {
        handVal.textContent = handedness + ' hand';
        handEl.style.display = 'inline-flex';
        pip.className = 'on';
    }
}

function updateHUD() {
    const cnt = document.getElementById('obj-count-chip');
    const sel = document.getElementById('selected-chip');
    cnt.textContent = `${state.objects.length} object${state.objects.length !== 1 ? 's' : ''}`;
    if (state.selectedObject) {
        sel.textContent = `▸ ${state.selectedObject.type}`;
        sel.style.display = 'inline-flex';
    } else {
        sel.style.display = 'none';
    }
}

let _notifTimer = null;
function notify(msg) {
    const area = document.getElementById('notif');
    const el   = document.createElement('div');
    el.className    = 'notif-msg';
    el.textContent  = msg;
    area.appendChild(el);
    setTimeout(() => el.remove(), 1900);
}

// ─────────────────────────────────────────────
//  MOUSE FALLBACK (click to select)
// ─────────────────────────────────────────────
const raycaster = new THREE.Raycaster();
const mouse     = new THREE.Vector2();

window.addEventListener('pointerdown', e => {
    if (state.hands.Left.detected || state.hands.Right.detected) return;
    if (e.target.closest('#library, #gesture-guide, #webcam-pip')) return;
    mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    raycaster.setFromCamera(mouse, camera);
    const hits = raycaster.intersectObjects(state.objects.map(o => o.mesh));
    selectObject(hits.length ? state.objects.find(o => o.mesh === hits[0].object) : null);
});

// ─────────────────────────────────────────────
//  MEDIAPIPE INIT
// ─────────────────────────────────────────────
const handsModel = new Hands({ locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${f}` });
handsModel.setOptions({
    maxNumHands: 2,
    modelComplexity: 1,
    minDetectionConfidence: 0.55,
    minTrackingConfidence: 0.5,
});
handsModel.onResults(onResults);

const camUtil = new Camera(videoEl, {
    onFrame: async () => { await handsModel.send({ image: videoEl }); },
    width: 320, height: 240,
});

camUtil.start()
    .then(() => {
        const loader = document.getElementById('loader');
        loader.style.opacity = '0';
        setTimeout(() => loader.remove(), 600);
    })
    .catch(err => {
        console.error(err);
        document.getElementById('loader-sub').textContent = 'camera access denied';
    });

// ─────────────────────────────────────────────
//  ANIMATION LOOP
// ─────────────────────────────────────────────
const clock     = new THREE.Clock();
const STEP      = 1 / 60;
let   fpsFrames = 0, fpsLast = performance.now(), fpsVal = 60;

function animate() {
    requestAnimationFrame(animate);

    const dt = clock.getDelta();
    world.step(STEP, dt, 3);

    // Check if any hand is grabbing
    const isGrabbed = state.hands.Left.isGrabbing || state.hands.Right.isGrabbing;

    // Sync meshes to physics
    state.objects.forEach(obj => {
        const heldByLeft = state.hands.Left.grabbedObject === obj;
        const heldByRight = state.hands.Right.grabbedObject === obj;
        if (heldByLeft || heldByRight) {
            // Held — mesh position set by spring system in onResults
            obj.mesh.position.copy(obj.body.position);
        } else {
            obj.mesh.position.copy(obj.body.position);
            obj.mesh.quaternion.copy(obj.body.quaternion);
        }
        // Safety reset if fallen through floor
        if (obj.mesh.position.y < -15) {
            obj.body.position.set((Math.random()-0.5)*4, 6, (Math.random()-0.5)*4);
            obj.body.velocity.setZero();
            obj.body.wakeUp();
        }
    });

    // ── Camera tracking ──
    if (state.selectedObject) {
        const objPos = state.selectedObject.mesh.position;
        if (isGrabbed) {
            state.cameraTracking = true;
            state.settleTimer = 0;
        }
        if (state.cameraTracking) {
            controls.target.lerp(objPos, CAMERA_TRACK_SPEED);
            if (!isGrabbed) {
                const vel = state.selectedObject.body.velocity.lengthSq();
                if (vel < SETTLE_VELOCITY_THR) {
                    state.settleTimer++;
                    if (state.settleTimer > SETTLE_FRAME_COUNT) {
                        state.cameraTracking = false;
                        state.settleTimer = 0;
                    }
                } else {
                    state.settleTimer = 0;
                }
            }
        }
    }

    // ── Throw indicator ──
    const grabHand = state.hands.Left.isGrabbing ? state.hands.Left : (state.hands.Right.isGrabbing ? state.hands.Right : null);
    const throwBar = document.getElementById('throw-indicator');
    const throwFill = document.getElementById('throw-bar-fill');
    if (grabHand && grabHand.velHistory.length > 1) {
        const vel = computeThrowVelocity(grabHand);
        const power = vel ? Math.min(1, vel.length() / 15) : 0;
        throwFill.style.width = (power * 100) + '%';
        throwBar.classList.add('visible');
    } else {
        throwBar.classList.remove('visible');
        throwFill.style.width = '0%';
    }

    // FPS counter (update every 30 frames)
    fpsFrames++;
    if (fpsFrames >= 30) {
        const now = performance.now();
        fpsVal = Math.round(30000 / (now - fpsLast));
        fpsLast = now; fpsFrames = 0;
        const fpEl = document.getElementById('fps-val');
        if (fpEl) fpEl.textContent = fpsVal;
        const fpChip = document.getElementById('fps-chip');
        if (fpChip) {
            fpChip.querySelector('.dot').style.background =
                fpsVal > 50 ? 'var(--green)' : fpsVal > 30 ? 'var(--amber)' : 'var(--red)';
        }
    }

    controls.update();
    renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
});

animate();

// Pre-spawn a few objects so the scene isn't empty
setTimeout(() => {
    spawnObject('cube');
    spawnObject('sphere');
    spawnObject('diamond');
}, 800);