import * as THREE from 'three';

import * as CANNON from 'cannon-es';

// ─────────────────────────────────────────────
//  CONSTANTS
// ─────────────────────────────────────────────
export const HAND_SCALE           = 7;
export const HAND_Z_OFFSET        = 1.5;
export const LERP_HAND            = 0.45;
export const PINCH_ENTER          = 0.08;
export const PINCH_EXIT           = 0.12;
export const GESTURE_HOLD         = 1;
export const MOUSE_HOVER_RADIUS   = 2.2;

// Spring physics
export const SPRING_STIFFNESS     = 8.0;
export const SPRING_DAMPING       = 4.5;
export const MOVE_GAIN            = 3.0;
export const ROTATION_GAIN        = 2.5;

// Camera tracking
export const CAMERA_TRACK_SPEED   = 0.10;
export const SETTLE_VELOCITY_THR  = 0.1;
export const SETTLE_FRAME_COUNT   = 30;

// Scale limits
export const SCALE_MIN            = 0.2;
export const SCALE_MAX            = 5.0;

// Throw
export const THROW_VELOCITY_MULT  = 1.5;

// ─────────────────────────────────────────────
//  STATE
// ─────────────────────────────────────────────
export const state = {
    selectedObject: null,
    objects: [],
    pointerTarget: null,
    markerMesh: null,
    handLostAt: null,
    _started: false,
    cameraTracking: false,
    settleTimer: 0,
    cameraState: {
        mode: 'hud', // 'hud', 'cinematic_throw', 'returning'
        dragStartPos: new THREE.Vector3(),
        dragStartLookAt: new THREE.Vector3(),
        dragHandStart: new THREE.Vector3(),
        throwTarget: null,
        returnTimer: 0,
        lookAt: new THREE.Vector3(0, 0, 0),
        // Swipe pan inertia: applied each frame in animate.js, decays with friction
        panVelocity: new THREE.Vector3(0, 0, 0),
    },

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
            // Swipe tracking (raw MediaPipe landmark x, updated each frame)
            rawLmX: 0.5,       // current frame's wrist x in [0,1]
            prevRawLmX: 0.5,   // previous frame's wrist x
            swipeArmed: false, // true when hand is in the outer zone with Open gesture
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
            rawLmX: 0.5,
            prevRawLmX: 0.5,
            swipeArmed: false,
            releaseHold: 0,
            lostFrameCount: 0,
        },
    },
};

// ─────────────────────────────────────────────
//  THREE.JS SETUP
// ─────────────────────────────────────────────
const container = document.getElementById('canvas-container');
export const scene     = new THREE.Scene();
scene.background = new THREE.Color('#0d0f14');
scene.fog        = new THREE.FogExp2('#0d0f14', 0.018);

export const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 200);
camera.position.set(0, 5, 12);
camera.lookAt(0, 0, 0);

export const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
container.appendChild(renderer.domElement);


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
export const markerMesh = new THREE.Mesh(markerGeo, markerMat);
markerMesh.visible = false;
scene.add(markerMesh);
state.markerMesh = markerMesh;

// ─────────────────────────────────────────────
//  3D HAND SKELETON
// ─────────────────────────────────────────────
export const HAND_CONNECTIONS = [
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
export const jointMeshesLeft = jointMats.map(mat => {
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
export const boneMeshesLeft = HAND_CONNECTIONS.map(() => {
    const boneGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 6);
    const m = new THREE.Mesh(boneGeo, boneMatLeft.clone());
    m.visible = false;
    m.castShadow = false;
    scene.add(m);
    return m;
});

export const palmLightLeft = new THREE.PointLight(0x7c6dfa, 0, 4);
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

export const jointMeshesRight = jointMatsRight.map(mat => {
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
export const boneMeshesRight = HAND_CONNECTIONS.map(() => {
    const boneGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 6);
    const m = new THREE.Mesh(boneGeo, boneMatRight.clone());
    m.visible = false;
    m.castShadow = false;
    scene.add(m);
    return m;
});

export const palmLightRight = new THREE.PointLight(0x34d399, 0, 4);
scene.add(palmLightRight);

// ─────────────────────────────────────────────
//  CANNON-ES PHYSICS
// ─────────────────────────────────────────────
export const world = new CANNON.World();
world.gravity.set(0, -9.82, 0);
world.broadphase = new CANNON.NaiveBroadphase();
world.solver.iterations = 10;
world.allowSleep = true;

export const defaultMat = new CANNON.Material('default');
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
//  OBJECT DEFINITIONS
// ─────────────────────────────────────────────
export const OBJECT_DEFS = {
    cube:    { geo: () => new THREE.BoxGeometry(1,1,1),          color: 0xa78bfa, shape: () => new CANNON.Box(new CANNON.Vec3(0.5,0.5,0.5)) },
    sphere:  { geo: () => new THREE.SphereGeometry(0.6,32,32),   color: 0xf472b6, shape: () => new CANNON.Sphere(0.6) },
    cone:    { geo: () => new THREE.ConeGeometry(0.6,1.2,32),    color: 0xfb923c, shape: () => new CANNON.Cylinder(0,0.6,1.2,16) },
    torus:   { geo: () => new THREE.TorusGeometry(0.5,0.2,16,50),color: 0x2dd4bf, shape: () => new CANNON.Box(new CANNON.Vec3(0.6,0.6,0.22)) },
    diamond: { geo: () => new THREE.OctahedronGeometry(0.7),     color: 0x60a5fa, shape: () => new CANNON.Sphere(0.7) },
    star:    { geo: () => new THREE.IcosahedronGeometry(0.6,0),  color: 0xfacc15, shape: () => new CANNON.Sphere(0.6) },
};

// ─────────────────────────────────────────────
//  DOM ELEMENTS
// ─────────────────────────────────────────────
export const videoEl    = document.getElementById('video-input');
export const canvasEl   = document.getElementById('webcam-canvas');
export const canvasCtx  = canvasEl.getContext('2d');

// ─────────────────────────────────────────────
//  ANIMATION HELPERS
// ─────────────────────────────────────────────
export const clock     = new THREE.Clock();
export const STEP      = 1 / 60;

// ─────────────────────────────────────────────
//  MOUSE FALLBACK
// ─────────────────────────────────────────────
export const raycaster = new THREE.Raycaster();
export const mouse     = new THREE.Vector2();
