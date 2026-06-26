<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>MindMotion 3D</title>

    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@300;400;500;600&family=Space+Mono:wght@400;700&display=swap" rel="stylesheet">

    <script type="importmap">
    {
        "imports": {
            "three": "https://unpkg.com/three@0.160.0/build/three.module.js",
            "three/addons/": "https://unpkg.com/three@0.160.0/examples/jsm/",
            "cannon-es": "https://unpkg.com/cannon-es@0.20.0/dist/cannon-es.js"
        }
    }
    </script>

    <script src="https://cdn.jsdelivr.net/npm/@mediapipe/hands/hands.js" crossorigin="anonymous"></script>
    <script src="https://cdn.jsdelivr.net/npm/@mediapipe/camera_utils/camera_utils.js" crossorigin="anonymous"></script>
    <script src="https://cdn.jsdelivr.net/npm/@mediapipe/drawing_utils/drawing_utils.js" crossorigin="anonymous"></script>

    <style>
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

        :root {
            --bg: #0d0f14;
            --surface: rgba(255,255,255,0.04);
            --surface-hover: rgba(255,255,255,0.08);
            --border: rgba(255,255,255,0.08);
            --border-bright: rgba(255,255,255,0.18);
            --text-primary: #f0f0f5;
            --text-secondary: #8b8d98;
            --text-dim: #464852;
            --accent: #7c6dfa;
            --accent-glow: rgba(124,109,250,0.3);
            --green: #34d399;
            --amber: #fbbf24;
            --red: #f87171;
            --cyan: #22d3ee;
            --font-ui: 'Space Grotesk', sans-serif;
            --font-mono: 'Space Mono', monospace;
            --r-sm: 8px;
            --r-md: 12px;
            --r-lg: 18px;
        }

        body {
            margin: 0; overflow: hidden;
            background: var(--bg);
            font-family: var(--font-ui);
            color: var(--text-primary);
        }

        /* ── Canvas ── */
        #canvas-container {
            position: absolute; inset: 0; z-index: 1;
        }
        #video-input { display: none; }

        /* ── Loading ── */
        #loader {
            position: fixed; inset: 0; z-index: 100;
            background: var(--bg);
            display: flex; flex-direction: column;
            align-items: center; justify-content: center; gap: 16px;
            transition: opacity 0.6s ease;
        }
        #loader-ring {
            width: 56px; height: 56px;
            border: 2px solid var(--border);
            border-top-color: var(--accent);
            border-radius: 50%;
            animation: spin 0.9s linear infinite;
        }
        #loader h2 {
            font-size: 15px; font-weight: 500;
            color: var(--text-secondary);
            letter-spacing: 0.05em;
        }
        #loader-sub {
            font-size: 12px; color: var(--text-dim);
            font-family: var(--font-mono);
        }
        @keyframes spin { to { transform: rotate(360deg); } }

        /* ── UI overlay shell ── */
        #ui-layer {
            position: absolute; inset: 0; z-index: 20;
            pointer-events: none;
        }
        .panel {
            background: var(--surface);
            border: 1px solid var(--border);
            backdrop-filter: blur(16px);
            -webkit-backdrop-filter: blur(16px);
        }

        /* ── Top bar ── */
        #topbar {
            position: absolute; top: 20px; left: 20px; right: 20px;
            display: flex; justify-content: space-between; align-items: flex-start;
            pointer-events: none;
        }

        #brand {
            display: flex; flex-direction: column; gap: 6px;
            pointer-events: auto;
        }
        #brand-title {
            font-size: 22px; font-weight: 600;
            letter-spacing: -0.02em;
            color: var(--text-primary);
        }
        #brand-title span {
            color: var(--accent);
        }
        #status-row {
            display: flex; align-items: center; gap: 8px;
        }
        .status-chip {
            display: inline-flex; align-items: center; gap: 5px;
            padding: 3px 9px;
            border-radius: 20px;
            font-size: 11px; font-weight: 500;
            font-family: var(--font-mono);
            border: 1px solid var(--border);
            background: var(--surface);
            color: var(--text-secondary);
            letter-spacing: 0.03em;
            text-transform: uppercase;
        }
        .status-chip .dot {
            width: 6px; height: 6px; border-radius: 50%;
            background: var(--text-dim);
            flex-shrink: 0;
        }
        .status-chip.active .dot { background: var(--green); box-shadow: 0 0 6px var(--green); }
        .status-chip.fist .dot { background: var(--red); box-shadow: 0 0 6px var(--red); }
        .status-chip.pinch .dot { background: var(--amber); box-shadow: 0 0 6px var(--amber); }
        .status-chip.point .dot { background: var(--cyan); box-shadow: 0 0 6px var(--cyan); }
        .status-chip.open .dot { background: var(--green); box-shadow: 0 0 6px var(--green); }
        #fps-chip { color: var(--text-dim); }

        /* ── Gesture guide (top right) ── */
        #gesture-guide {
            pointer-events: auto;
            border-radius: var(--r-lg);
            padding: 14px 16px;
            min-width: 200px;
        }
        #gesture-guide .guide-title {
            font-size: 10px; font-weight: 600;
            color: var(--text-dim);
            letter-spacing: 0.12em; text-transform: uppercase;
            margin-bottom: 10px;
        }
        .gesture-row {
            display: flex; align-items: center; gap: 10px;
            padding: 5px 0;
            border-bottom: 1px solid var(--border);
        }
        .gesture-row:last-child { border-bottom: none; }
        .gesture-icon {
            font-size: 16px; width: 26px; text-align: center;
            flex-shrink: 0;
        }
        .gesture-desc { font-size: 12px; color: var(--text-secondary); }
        .gesture-key {
            margin-left: auto;
            font-size: 10px; font-family: var(--font-mono);
            color: var(--accent); opacity: 0.7;
        }

        /* ── Object library sidebar ── */
        #library {
            position: absolute; left: 20px; top: 50%;
            transform: translateY(-50%);
            border-radius: var(--r-lg);
            padding: 12px 10px;
            display: flex; flex-direction: column; gap: 6px;
            pointer-events: auto;
            max-height: 80vh; overflow-y: auto;
        }
        #library::-webkit-scrollbar { width: 3px; }
        #library::-webkit-scrollbar-track { background: transparent; }
        #library::-webkit-scrollbar-thumb { background: var(--border-bright); border-radius: 2px; }

        #library-label {
            font-size: 9px; font-weight: 600;
            color: var(--text-dim);
            letter-spacing: 0.15em; text-transform: uppercase;
            text-align: center; padding-bottom: 6px;
            border-bottom: 1px solid var(--border);
            margin-bottom: 2px;
        }
        .obj-btn {
            width: 60px; height: 60px;
            border-radius: var(--r-md);
            border: 1px solid var(--border);
            background: transparent;
            cursor: pointer;
            display: flex; flex-direction: column;
            align-items: center; justify-content: center; gap: 4px;
            transition: background 0.15s, border-color 0.15s, transform 0.15s;
            color: var(--text-primary);
            font-family: var(--font-ui);
        }
        .obj-btn:hover {
            background: var(--surface-hover);
            border-color: var(--accent);
            transform: translateY(-2px);
        }
        .obj-btn:active { transform: scale(0.95); }
        .obj-btn .obj-icon {
            width: 28px; height: 28px;
            display: flex; align-items: center; justify-content: center;
        }
        .obj-btn .obj-label {
            font-size: 9px; font-weight: 500;
            color: var(--text-secondary);
            letter-spacing: 0.04em;
            text-transform: uppercase;
        }

        /* Shape icons */
        .shape-cube { width: 20px; height: 20px; background: #a78bfa; border-radius: 3px; transform: rotate(15deg); box-shadow: 3px 3px 0 rgba(0,0,0,0.3); }
        .shape-sphere { width: 22px; height: 22px; background: #f472b6; border-radius: 50%; }
        .shape-cone { width: 0; height: 0; border-left: 11px solid transparent; border-right: 11px solid transparent; border-bottom: 22px solid #fb923c; }
        .shape-torus { width: 22px; height: 22px; border: 5px solid #2dd4bf; border-radius: 50%; }
        .shape-gem { width: 16px; height: 22px; background: #60a5fa; clip-path: polygon(50% 0%, 100% 35%, 75% 100%, 25% 100%, 0% 35%); }
        .shape-star { font-size: 22px; color: #facc15; line-height: 1; }

        /* ── Webcam PiP ── */
        #webcam-pip {
            position: absolute; bottom: 20px; right: 20px;
            width: 240px; height: 180px;
            border-radius: var(--r-lg);
            overflow: hidden;
            border: 1px solid var(--border-bright);
            pointer-events: auto;
            cursor: grab;
            transition: box-shadow 0.2s;
            background: #000;
        }
        #webcam-pip:hover {
            box-shadow: 0 0 0 1px var(--accent), 0 8px 32px rgba(0,0,0,0.5);
        }
        #webcam-canvas {
            width: 100%; height: 100%;
            object-fit: cover;
            transform: scaleX(-1);
            display: block;
        }
        #pip-label {
            position: absolute; bottom: 8px; left: 10px;
            font-size: 9px; font-family: var(--font-mono);
            color: rgba(255,255,255,0.45);
            letter-spacing: 0.08em; text-transform: uppercase;
            pointer-events: none;
        }
        #pip-hand-status {
            position: absolute; top: 8px; right: 8px;
            width: 8px; height: 8px; border-radius: 50%;
            background: var(--text-dim);
            transition: background 0.2s, box-shadow 0.2s;
        }
        #pip-hand-status.on {
            background: var(--green);
            box-shadow: 0 0 8px var(--green);
        }

        /* ── Object count HUD (bottom left) ── */
        #hud-bottom {
            position: absolute; bottom: 20px; left: 20px;
            display: flex; gap: 8px; align-items: center;
            pointer-events: none;
        }
        #obj-count-chip {
            font-size: 11px; font-family: var(--font-mono);
            color: var(--text-dim);
            padding: 4px 10px;
            border-radius: 20px;
            border: 1px solid var(--border);
            background: var(--surface);
        }
        #selected-chip {
            font-size: 11px; font-family: var(--font-mono);
            padding: 4px 10px;
            border-radius: 20px;
            border: 1px solid var(--border);
            background: var(--surface);
            color: var(--accent);
            display: none;
        }

        /* ── Throw indicator bar ── */
        #throw-indicator {
            position: absolute; bottom: 56px; right: 20px;
            width: 240px;
            pointer-events: none;
            opacity: 0;
            transition: opacity 0.2s;
        }
        #throw-indicator.visible { opacity: 1; }
        #throw-bar-track {
            height: 3px; width: 100%;
            background: var(--border);
            border-radius: 2px; overflow: hidden;
        }
        #throw-bar-fill {
            height: 100%;
            background: linear-gradient(90deg, var(--green), var(--amber), var(--red));
            width: 0%;
            border-radius: 2px;
            transition: width 0.05s;
        }
        #throw-label {
            font-size: 9px; font-family: var(--font-mono);
            color: var(--text-dim);
            text-transform: uppercase; letter-spacing: 0.08em;
            margin-bottom: 4px;
            text-align: right;
        }

        /* ── Burst particles (injected by JS) ── */
        .burst-canvas {
            position: absolute; inset: 0;
            pointer-events: none; z-index: 30;
        }

        /* ── Notifications ── */
        #notif {
            position: absolute; top: 80px; left: 50%;
            transform: translateX(-50%);
            pointer-events: none;
            display: flex; flex-direction: column; align-items: center; gap: 6px;
            z-index: 40;
        }
        .notif-msg {
            font-size: 12px; font-family: var(--font-mono);
            color: var(--text-secondary);
            padding: 5px 14px;
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 20px;
            backdrop-filter: blur(12px);
            animation: notif-in 0.2s ease, notif-out 0.3s ease 1.5s forwards;
        }
        @keyframes notif-in { from { opacity:0; transform: translateY(-6px); } to { opacity:1; transform: translateY(0); } }
        @keyframes notif-out { to { opacity:0; transform: translateY(-6px); } }
    </style>
</head>

<body>

<!-- Loading screen -->
<div id="loader">
    <div id="loader-ring"></div>
    <h2>Initializing</h2>
    <p id="loader-sub">loading hand model...</p>
</div>

<!-- UI layer -->
<div id="ui-layer">

    <!-- Top bar -->
    <div id="topbar">
        <div id="brand">
            <div id="brand-title">Mind<span>Motion</span> 3D</div>
            <div id="status-row">
                <div class="status-chip" id="fps-chip">
                    <span class="dot"></span>
                    <span id="fps-val">–</span> fps
                </div>
                <div class="status-chip" id="gesture-chip">
                    <span class="dot"></span>
                    <span id="gesture-val">no hand</span>
                </div>
                <div class="status-chip" id="hand-chip" style="display:none">
                    <span class="dot active"></span>
                    <span id="hand-val">–</span>
                </div>
            </div>
        </div>

        <div id="gesture-guide" class="panel">
            <div class="guide-title">Controls</div>
            <div class="gesture-row">
                <span class="gesture-icon">👆</span>
                <span class="gesture-desc">Point to select</span>
                <span class="gesture-key">open palm</span>
            </div>
            <div class="gesture-row">
                <span class="gesture-icon">👌</span>
                <span class="gesture-desc">Move selected</span>
                <span class="gesture-key">pinch</span>
            </div>
            <div class="gesture-row">
                <span class="gesture-icon">🖱</span>
                <span class="gesture-desc">Click to select</span>
                <span class="gesture-key">mouse</span>
            </div>
        </div>
    </div>

    <!-- Object library -->
    <div id="library" class="panel">
        <div id="library-label">Spawn</div>

        <button class="obj-btn" onclick="spawnObject('cube')">
            <div class="obj-icon"><div class="shape-cube"></div></div>
            <span class="obj-label">Cube</span>
        </button>
        <button class="obj-btn" onclick="spawnObject('sphere')">
            <div class="obj-icon"><div class="shape-sphere"></div></div>
            <span class="obj-label">Sphere</span>
        </button>
        <button class="obj-btn" onclick="spawnObject('cone')">
            <div class="obj-icon"><div class="shape-cone"></div></div>
            <span class="obj-label">Cone</span>
        </button>
        <button class="obj-btn" onclick="spawnObject('torus')">
            <div class="obj-icon"><div class="shape-torus"></div></div>
            <span class="obj-label">Torus</span>
        </button>
        <button class="obj-btn" onclick="spawnObject('diamond')">
            <div class="obj-icon"><div class="shape-gem"></div></div>
            <span class="obj-label">Gem</span>
        </button>
        <button class="obj-btn" onclick="spawnObject('star')">
            <div class="obj-icon"><div class="shape-star">★</div></div>
            <span class="obj-label">Star</span>
        </button>
    </div>

    <!-- Webcam PiP -->
    <div id="webcam-pip">
        <canvas id="webcam-canvas"></canvas>
        <div id="pip-label">live · hand cam</div>
        <div id="pip-hand-status"></div>
    </div>

    <!-- Throw power indicator -->
    <div id="throw-indicator">
        <div id="throw-label">throw power</div>
        <div id="throw-bar-track"><div id="throw-bar-fill"></div></div>
    </div>

    <!-- Bottom HUD -->
    <div id="hud-bottom">
        <div id="obj-count-chip">0 objects</div>
        <div id="selected-chip">— none selected</div>
    </div>

    <!-- Notification area -->
    <div id="notif"></div>

</div>

<!-- Three.js canvas mount -->
<div id="canvas-container"></div>
<video id="video-input" playsinline></video>

<script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as CANNON from 'cannon-es';

// ─────────────────────────────────────────────
//  CONSTANTS
// ─────────────────────────────────────────────
const HAND_SCALE      = 7;          // world-unit spread of hand
const HAND_Z_OFFSET   = 1.5;        // how far into scene the hand sits
const LERP_HAND       = 0.25;       // hand position smoothing
const LERP_DRAG       = 0.22;       // object-follows-hand smoothing
const PINCH_ENTER     = 0.05;
const PINCH_EXIT      = 0.08;
const GESTURE_HOLD    = 2;
const MOUSE_HOVER_RADIUS = 2.2;

// ─────────────────────────────────────────────
//  STATE
// ─────────────────────────────────────────────
const state = {
    handDetected:   false,
    handType:       null,
    gesture:        'None',       // 'None'|'Point'|'Open'|'Pinch'
    prevGesture:    'None',
    isGrabbing:     false,
    grabbedObject:  null,
    selectedObject: null,
    objects:        [],
    handPos:        new THREE.Vector3(),
    palmNDC:        new THREE.Vector2(),
    pinchDist:      0,
    handLostAt:     null,
    gestureHold:    0,
    pointerTarget:  null,
    markerMesh:     null,
    indexTipWorld:  new THREE.Vector3(),
    isMoving:       false,
    moveBaseHand:   new THREE.Vector3(),
    moveBaseObj:    new THREE.Vector3(),
    pendingGesture: null,
    smoothedLm:     null,
    smoothAlpha:    0.35,
    _started:       false,
};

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

const jointMeshes = jointMats.map(mat => {
    const m = new THREE.Mesh(jointGeo, mat);
    m.visible = false;
    m.castShadow = false;
    scene.add(m);
    return m;
});

// Bone segments (cylinders between joints)
const boneMat = new THREE.MeshStandardMaterial({
    color: 0x7c6dfa, emissive: 0x5a4fcc, emissiveIntensity: 0.3,
    roughness: 0.4, metalness: 0.1, transparent: true, opacity: 0.85,
});
const boneMeshes = HAND_CONNECTIONS.map(() => {
    const boneGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 6);
    const m = new THREE.Mesh(boneGeo, boneMat.clone());
    m.visible = false;
    m.castShadow = false;
    scene.add(m);
    return m;
});

// Palm glow point light that follows the hand
const palmLight = new THREE.PointLight(0x7c6dfa, 0, 4);
scene.add(palmLight);

function updateHandSkeleton(landmarks) {
    if (!landmarks) {
        jointMeshes.forEach(m => m.visible = false);
        boneMeshes.forEach(m => m.visible = false);
        palmLight.intensity = 0;
        return;
    }

    const wrist = landmarks[0];
    const HAND_SIZE = 4.0; // The physical size of the 3D hand

    // Calculate each joint's position based on the camera's rotation
    const worldPts = landmarks.map(lm => {
        // Delta from wrist
        const dx = -(lm.x - wrist.x) * HAND_SIZE;
        const dy = -(lm.y - wrist.y) * HAND_SIZE;
        const dz = (lm.z - wrist.z) * HAND_SIZE;
        
        const offset = new THREE.Vector3(dx, dy, dz);
        
        // Rotate the hand so the fingers always face "forward" away from the camera
        offset.applyQuaternion(camera.quaternion); 
        
        // Add the offset to the global hand position
        return state.handPos.clone().add(offset);
    });

    // Store the 3D index tip position so we can shoot a laser pointer from it!
    state.indexTipWorld.copy(worldPts[8]);

    // Update joints
    jointMeshes.forEach((mesh, i) => {
        mesh.position.copy(worldPts[i]);
        mesh.visible = true;
    });

    // Update bones
    HAND_CONNECTIONS.forEach(([a, b], i) => {
        const pA = worldPts[a];
        const pB = worldPts[b];
        const mid = pA.clone().add(pB).multiplyScalar(0.5);
        const len = pA.distanceTo(pB);
        const dir = pB.clone().sub(pA).normalize();

        const bone = boneMeshes[i];
        bone.position.copy(mid);
        bone.scale.set(1, len, 1);

        const up = new THREE.Vector3(0, 1, 0);
        const quat = new THREE.Quaternion().setFromUnitVectors(up, dir);
        bone.quaternion.copy(quat);
        bone.visible = true;
    });

    // Palm light follows wrist
    palmLight.position.copy(worldPts[0]);
    palmLight.intensity = 1.2;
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
    if (state.grabbedObject  === obj) { state.grabbedObject = null; state.isGrabbing = false; }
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

function detectGestures(lm) {
    const wrist = lm[0];
    const pairs = [[8,5],[12,9],[16,13],[20,17]];

    // Pinch: thumb tip [4] close to index tip [8]
    const pinchD = dist3(lm[4], lm[8]);
    state.pinchDist = pinchD;
    const enterPinch = (state.gesture === 'Pinch') ? PINCH_EXIT : PINCH_ENTER;
    const nowPinch = pinchD < enterPinch;

    // Point: index extended, other fingers curled
    const indexExtended = dist3(lm[8], wrist) > dist3(lm[5], wrist) * 1.5;
    const othersCurled = pairs.slice(1).every(([tip, mcp]) =>
        dist3(lm[tip], wrist) < dist3(lm[mcp], wrist) * 1.5
    );
    const nowPoint = indexExtended && othersCurled;

    // Open: all fingertips extended past their MCPs
    const allExtended = pairs.every(([tip, mcp]) =>
        dist3(lm[tip], wrist) > dist3(lm[mcp], wrist) * 1.35
    );
    const thumbExtended = dist3(lm[4], lm[2]) > dist3(lm[4], lm[5]) * 1.2;
    const nowOpen = allExtended && thumbExtended;

    // Priority: Point wins over Open, Pinch wins only when not pointing
    let raw;
    if (nowPinch && !nowPoint)      raw = 'Pinch';
    else if (nowPoint)              raw = 'Point';
    else if (nowOpen)               raw = 'Open';

    // Hold counter: require GESTURE_HOLD consecutive frames before committing
    if (!raw) {
        state.gesture = 'None';
        state.gestureHold = 0;
        state.pendingGesture = null;
    } else if (raw === state.pendingGesture) {
        state.gestureHold++;
        if (state.gestureHold >= GESTURE_HOLD) {
            state.gesture = raw;
            state.pendingGesture = null;
        }
    } else {
        state.pendingGesture = raw;
        state.gestureHold = 1;
    }

    return state.gesture;
}

function getPalmNDC(lm) {
    const ids = [0, 5, 9, 13, 17];
    let sx = 0, sy = 0;
    ids.forEach(i => { sx += lm[i].x; sy += lm[i].y; });
    sx /= ids.length; sy /= ids.length;
    return new THREE.Vector2((sx - 0.5) * 2, -(sy - 0.5) * 2);
}

// ─────────────────────────────────────────────
//  MEDIAPIPE RESULTS HANDLER
// ─────────────────────────────────────────────
const videoEl    = document.getElementById('video-input');
const canvasEl   = document.getElementById('webcam-canvas');
const canvasCtx  = canvasEl.getContext('2d');

function onResults(results) {
    canvasCtx.save();
    canvasCtx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    canvasCtx.drawImage(results.image, 0, 0, canvasEl.width, canvasEl.height);

    try {
        const hasHand = results.multiHandLandmarks?.length > 0;

        if (hasHand) {
            state.handLostAt  = null;
            state.handDetected = true;

            const raw         = results.multiHandLandmarks[0];
            const handedness = results.multiHandedness[0].label;
            state.handType   = handedness;

            if (!state.smoothedLm || state.smoothedLm.length !== raw.length) {
                state.smoothedLm = raw.map(p => ({x: p.x, y: p.y, z: isFinite(p.z) ? p.z : 0}));
            }
            const a = state.smoothAlpha;
            for (let i = 0; i < raw.length; i++) {
                if (!isFinite(raw[i].x) || !isFinite(raw[i].y) || !isFinite(raw[i].z)) continue;
                state.smoothedLm[i].x += (raw[i].x - state.smoothedLm[i].x) * a;
                state.smoothedLm[i].y += (raw[i].y - state.smoothedLm[i].y) * a;
                state.smoothedLm[i].z += (raw[i].z - state.smoothedLm[i].z) * a;
            }
            const lm = state.smoothedLm;

            // Draw 2D skeleton on PiP canvas
            drawConnectors(canvasCtx, lm, HAND_CONNECTIONS, { color: '#7c6dfa', lineWidth: 1.5 });
            drawLandmarks(canvasCtx, lm, { color: '#f472b6', lineWidth: 1, radius: 2.5 });

            // Gesture
            const gesture   = detectGestures(lm);
            const prevGest  = state.gesture;
            state.gesture   = gesture;
            state.prevGesture = prevGest;

            // Update UI chips
            updateGestureUI(gesture, handedness);

            // ── GOD-VIEW WORLD MAPPING ──
            const SPREAD_X = 16;      // How wide you can reach left/right
            const SPREAD_Y = 10;      // How high you can reach up/down
            const BASE_DEPTH = -8;    // How far in front of you the hand hovers

            // Push forward into the scene based on hand distance (z)
            const reachZ = BASE_DEPTH + (lm[0].z * 20);

            // Vector representing hand coordinates strictly in front of the camera
            const localWrist = new THREE.Vector3(
                -(lm[0].x - 0.5) * SPREAD_X,
                -(lm[0].y - 0.5) * SPREAD_Y,
                reachZ
            );

            // Apply camera rotation matrix so the hand comes with you around the table
            const targetWorldWrist = localWrist.applyMatrix4(camera.matrixWorld);
            
            // Safety: Prevent hand from clipping straight down through the floor
            targetWorldWrist.y = Math.max(0.5, targetWorldWrist.y);

            // Smoothly glide the hand to the new world position
            state.handPos.lerp(targetWorldWrist, LERP_HAND);

            // Update 3D skeleton based on this physical position
            updateHandSkeleton(lm);

            // ── Point: Auto-Select (No Open Hand Required) ──
            if (gesture === 'Point' && !state.isMoving) {
                const rc = new THREE.Raycaster();
                
                // Aim laser straight through your physical 3D finger
                const aimDir = state.indexTipWorld.clone().sub(camera.position).normalize();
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

                    // INSTANT SELECT: If we point at it, it becomes the selected object immediately
                    if (state.selectedObject !== hitObj) {
                        selectObject(hitObj);
                    }

                } else {
                    state.pointerTarget = null;
                    state.markerMesh.visible = false;
                }
            } else if (!state.isMoving && prevGest !== 'Point') {
                state.pointerTarget = null;
                state.markerMesh.visible = false;
            }

            // (Removed the old "Point -> Open" lock selection code here entirely)

            // ── Pinch: Free 3D Dragging ──
            if (gesture === 'Pinch' && state.selectedObject && !state.isMoving) {
                // When pinch begins, remember where the hand and object are
                state.moveBaseHand.copy(state.handPos);
                state.moveBaseObj.copy(state.selectedObject.mesh.position);
                state.isMoving = true;
                state.grabbedObject = state.selectedObject;
                state.isGrabbing = true;
                
                // Disable physics so we can freely move it
                state.grabbedObject.body.type = CANNON.Body.KINEMATIC;
                state.grabbedObject.body.mass = 0;
                state.grabbedObject.body.updateMassProperties();
                state.grabbedObject.body.velocity.setZero();
                state.grabbedObject.body.angularVelocity.setZero();
                
                setObjVisualState(state.selectedObject, 'dragging');
                controls.enabled = false;
            }
            
            if (state.isMoving && gesture === 'Pinch') {
                // As the hand moves, apply that exact 3D movement to the object
                const delta = state.handPos.clone().sub(state.moveBaseHand);
                const target = state.moveBaseObj.clone().add(delta);
                state.grabbedObject.body.position.set(target.x, target.y, target.z);
                state.grabbedObject.body.velocity.setZero();
            }
            
            if ((gesture !== 'Pinch') && state.isMoving) {
                // Drop the object and turn physics back on
                state.grabbedObject.body.type = CANNON.Body.DYNAMIC;
                state.grabbedObject.body.mass = 1;
                state.grabbedObject.body.updateMassProperties();
                state.grabbedObject.body.wakeUp();
                state.grabbedObject.body.velocity.setZero();
                
                setObjVisualState(state.grabbedObject, 'selected');
                state.isMoving = false;
                state.isGrabbing = false;
                state.grabbedObject = null;
                controls.enabled = true;
            }

        } else {
            // Debounced hand-lost
            if (!state.handLostAt) state.handLostAt = Date.now();
            if (Date.now() - state.handLostAt > 500) {
                if (state.isMoving) {
                    const obj = state.grabbedObject;
                    if (obj) {
                        obj.body.type = CANNON.Body.DYNAMIC;
                        obj.body.mass = 1;
                        obj.body.updateMassProperties();
                        obj.body.wakeUp();
                        obj.body.velocity.setZero();
                        setObjVisualState(obj, 'selected');
                    }
                    state.isMoving = false;
                    state.isGrabbing = false;
                    state.grabbedObject = null;
                    controls.enabled = true;
                }
                state.handDetected = false;
                state.gesture = 'None';
                state.gestureHold = 0;
                state.pointerTarget = null;
                state.markerMesh.visible = false;
                state.smoothedLm = null;
                updateHandSkeleton(null);
                updateGestureUI(null, null);
            }
        }
    } catch (err) {
        console.error('onResults error', err);
        state.isMoving = false;
        state.isGrabbing = false;
        state.grabbedObject = null;
        controls.enabled = true;
        state.handDetected = false;
        state.gesture = 'None';
        state.pointerTarget = null;
        state.markerMesh.visible = false;
        state.smoothedLm = null;
    }

    canvasCtx.restore();
}

// ─────────────────────────────────────────────
//  UI HELPERS
// ─────────────────────────────────────────────
function updateGestureUI(gesture, handedness) {
    const chip    = document.getElementById('gesture-chip');
    const val     = document.getElementById('gesture-val');
    const handEl  = document.getElementById('hand-chip');
    const handVal = document.getElementById('hand-val');
    const pip     = document.getElementById('pip-hand-status');

    chip.className = 'status-chip';
    if (!gesture) {
        val.textContent = 'no hand';
        handEl.style.display = 'none';
        pip.className = '';
        return;
    }

    val.textContent = gesture.toLowerCase();
    if (gesture === 'Point')   chip.classList.add('point');
    if (gesture === 'Pinch')   chip.classList.add('pinch');
    if (gesture === 'Open')   chip.classList.add('open');

    handVal.textContent = handedness + ' hand';
    handEl.style.display = 'inline-flex';
    pip.className = 'on';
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
    if (state.handDetected) return;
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
    maxNumHands: 1,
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

    // Sync meshes to physics
    state.objects.forEach(obj => {
        if (obj === state.grabbedObject) {
            // Held — physics drives mesh position (already set above)
            obj.mesh.position.copy(obj.body.position);
            // Keep mesh rotation stable while held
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

</script>
</body>
</html>
