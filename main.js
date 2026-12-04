import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const JSZip = window.JSZip;

// --- Constantes de configuración ---
const EYE_HEIGHT = 1.7; // metros
const WALK_SPEED = 4.0; // m/s
const RUN_SPEED = 11.0; // m/s
const KEY_TURN_SPEED = 1.8; // rad/s
const MOUSE_SENSITIVITY = 0.0032;
const MIN_SPAWN_DISTANCE = 1.2; // metros
const MAX_SPAWN_DISTANCE = 6.0; // metros

// --- Referencias UI ---
const viewport = document.getElementById('viewport');
const btnFly = document.getElementById('btn-fly');
const flyStatus = document.getElementById('fly-status');
const flyHelp = document.getElementById('fly-help');
const btnSpawnOrigin = document.getElementById('btn-spawn-origin');
const btnSpawnCamera = document.getElementById('btn-spawn-camera');
const btnSelect = document.getElementById('btn-select');
const selectStatus = document.getElementById('select-status');
const selectionInfo = document.getElementById('selection-info');
const selectedNameEl = document.getElementById('selected-name');
const selectedDimsEl = document.getElementById('selected-dims');
const btnCenterOrigin = document.getElementById('btn-center-origin');
const btnDelete = document.getElementById('btn-delete');
const btnSaveZip = document.getElementById('btn-save-zip');
const btnLoadZip = document.getElementById('btn-load-zip');
const zipFileInput = document.getElementById('zip-file-input');
const lightAzimuthInput = document.getElementById('light-azimuth');
const lightAzimuthVal = document.getElementById('light-azimuth-val');
const lightElevationInput = document.getElementById('light-elevation');
const lightElevationVal = document.getElementById('light-elevation-val');
const animControls = document.getElementById('anim-controls');
const animSelectWrap = document.getElementById('anim-select-wrap');
const animSelect = document.getElementById('anim-select');
const btnAnimPlay = document.getElementById('btn-anim-play');
const btnAnimPause = document.getElementById('btn-anim-pause');
const btnAnimLoop = document.getElementById('btn-anim-loop');
const btnInspect360 = document.getElementById('btn-inspect-360');
const btnExit360 = document.getElementById('btn-exit-360');
const btnViewScenario = document.getElementById('btn-view-scenario');
const btnView360 = document.getElementById('btn-view-360');
const menuEl = document.getElementById('menu');
const controlsHelp = document.getElementById('controls-help');
const inspectHelp = document.getElementById('inspect-help');
const dropOverlay = document.getElementById('drop-overlay');
const dropHint = document.getElementById('drop-hint');
const toastEl = document.getElementById('toast');

// --- Estado de la aplicación ---
let isFlying = false;
let isInspecting360 = false;
let savedView = null;
let selectionEnabled = false;
let spawnMode = 'origin'; // 'origin' | 'camera'
let selectedModel = null;
const loadedModels = [];

// Estado de cámara e input
const keys = new Set();
let yaw = 0;
let pitch = -0.12;
let isDraggingCamera = false;
let isDraggingGizmo = false;
let pointerDownPos = { x: 0, y: 0 };
let lastPointerPos = { x: 0, y: 0 };
let toastTimer = null;

// --- Escena, Cámara y Renderer ---
const scene = new THREE.Scene();
const skyColor = new THREE.Color('#8ec5eb');
const neutralGrayColor = new THREE.Color('#6e737b');
const sceneFog = new THREE.Fog(skyColor, 55, 220);
scene.background = skyColor;
scene.fog = sceneFog;

const camera = new THREE.PerspectiveCamera(
  60,
  window.innerWidth / window.innerHeight,
  0.05,
  500
);
camera.rotation.order = 'YXZ';
camera.position.set(0, EYE_HEIGHT, 6);
camera.rotation.set(pitch, yaw, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
viewport.appendChild(renderer.domElement);

// --- Iluminación básica ---
const hemiLight = new THREE.HemisphereLight(0xf0f7ff, 0x6b7280, 0.9);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xffffff, 1.35);
sunLight.position.set(18, 30, 15);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 1;
sunLight.shadow.camera.far = 90;
const shadowBounds = 30;
sunLight.shadow.camera.left = -shadowBounds;
sunLight.shadow.camera.right = shadowBounds;
sunLight.shadow.camera.top = shadowBounds;
sunLight.shadow.camera.bottom = -shadowBounds;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);

// --- Cubemap / Entorno procedural para reflejos en metales ---
function setupEnvironmentCubemap() {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();

  const domeGeo = new THREE.SphereGeometry(50, 32, 24);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 zenith = vec3(0.32, 0.58, 0.88);
        vec3 horizon = vec3(0.86, 0.93, 0.98);
        vec3 ground = vec3(0.55, 0.58, 0.62);
        vec3 col = h >= 0.0
          ? mix(horizon, zenith, pow(h, 0.55))
          : mix(horizon, ground, pow(-h, 0.45));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // Disco solar y paneles suaves para dar contraste a los reflejos metálicos
  const sunGeo = new THREE.SphereGeometry(3.2, 16, 16);
  const sunMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.9, 3.6) });
  const sunDisc = new THREE.Mesh(sunGeo, sunMat);
  sunDisc.position.set(18, 30, 15);
  envScene.add(sunDisc);

  const panelGeo = new THREE.PlaneGeometry(18, 10);
  const panelMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.4, 1.45, 1.5),
    side: THREE.DoubleSide,
  });
  const panel1 = new THREE.Mesh(panelGeo, panelMat);
  panel1.position.set(-22, 14, -18);
  panel1.lookAt(0, 0, 0);
  envScene.add(panel1);

  const panel2 = new THREE.Mesh(panelGeo, panelMat);
  panel2.position.set(20, 8, -22);
  panel2.lookAt(0, 0, 0);
  envScene.add(panel2);

  const envRT = pmrem.fromScene(envScene, 0.03);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.85;

  domeGeo.dispose();
  domeMat.dispose();
  sunGeo.dispose();
  sunMat.dispose();
  panelGeo.dispose();
  panelMat.dispose();
  pmrem.dispose();
}

setupEnvironmentCubemap();

const LIGHT_RADIUS = 38;
const INITIAL_LIGHT_AZIMUTH_RAD = THREE.MathUtils.degToRad(50);

function updateSkyLight() {
  const azDeg = Number(lightAzimuthInput.value);
  const elDeg = Number(lightElevationInput.value);
  lightAzimuthVal.textContent = `${azDeg}°`;
  lightElevationVal.textContent = `${elDeg}°`;

  const az = THREE.MathUtils.degToRad(azDeg);
  const el = THREE.MathUtils.degToRad(elDeg);
  const cosEl = Math.cos(el);

  sunLight.position.set(
    LIGHT_RADIUS * cosEl * Math.sin(az),
    LIGHT_RADIUS * Math.sin(el),
    LIGHT_RADIUS * cosEl * Math.cos(az)
  );

  // Rotar el cubemap en sincronía con el giro horizontal del sol
  scene.environmentRotation.y = az - INITIAL_LIGHT_AZIMUTH_RAD;
}

updateSkyLight();
lightAzimuthInput.addEventListener('input', updateSkyLight);
lightElevationInput.addEventListener('input', updateSkyLight);

// --- Piso de pruebas (1 metro y subdivisiones de 10 cm) ---
function createTestFloor() {
  const floorGroup = new THREE.Group();
  const size = 240;

  // Base receptora de sombras
  const baseGeo = new THREE.PlaneGeometry(size, size);
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0xd8dde3,
    roughness: 0.92,
    metalness: 0.02,
  });
  const baseMesh = new THREE.Mesh(baseGeo, baseMat);
  baseMesh.rotation.x = -Math.PI / 2;
  baseMesh.receiveShadow = true;
  floorGroup.add(baseMesh);

  // Cuadrícula procedural anti-aliased: 10 cm (0.1 m), 1 m y ejes en (0, 0, 0)
  const gridMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uSubColor: { value: new THREE.Color('#a6b0bc') },
      uMainColor: { value: new THREE.Color('#5a6573') },
      uAxisXColor: { value: new THREE.Color('#dc2626') },
      uAxisZColor: { value: new THREE.Color('#2563eb') },
      uFadeStart: { value: 35.0 },
      uFadeEnd: { value: 110.0 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      varying vec3 vWorldPos;
      uniform vec3 uSubColor;
      uniform vec3 uMainColor;
      uniform vec3 uAxisXColor;
      uniform vec3 uAxisZColor;
      uniform float uFadeStart;
      uniform float uFadeEnd;

      float gridLine(vec2 coord, float scale, float thickness) {
        vec2 scaled = coord / scale;
        vec2 derivative = fwidth(scaled);
        vec2 grid = abs(fract(scaled - 0.5) - 0.5) / max(derivative, vec2(0.0001));
        float line = min(grid.x, grid.y);
        return 1.0 - min(line / thickness, 1.0);
      }

      void main() {
        vec2 pos = vWorldPos.xz;
        float dist = length(pos - cameraPosition.xz);
        float distFade = 1.0 - smoothstep(uFadeStart, uFadeEnd, dist);
        if (distFade <= 0.001) discard;

        // Subdivisiones cada 10 cm (0.1 m)
        float subFade = 1.0 - smoothstep(8.0, 28.0, dist);
        float sub = gridLine(pos, 0.1, 1.0) * 0.45 * subFade;

        // Cuadrícula principal cada 1 m
        float main = gridLine(pos, 1.0, 1.35) * 0.85;

        // Ejes centrales X (Z=0) y Z (X=0)
        vec2 deriv = fwidth(pos);
        float axisX = 1.0 - min(abs(pos.y) / max(deriv.y * 2.0, 0.002), 1.0);
        float axisZ = 1.0 - min(abs(pos.x) / max(deriv.x * 2.0, 0.002), 1.0);

        vec3 color = uSubColor;
        float alpha = sub;

        if (main > alpha) {
          color = uMainColor;
          alpha = main;
        }
        if (axisX > 0.05) {
          color = mix(color, uAxisXColor, axisX);
          alpha = max(alpha, axisX * 0.9);
        }
        if (axisZ > 0.05) {
          color = mix(color, uAxisZColor, axisZ);
          alpha = max(alpha, axisZ * 0.9);
        }

        gl_FragColor = vec4(color, alpha * distFade);
      }
    `,
  });

  const gridMesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), gridMat);
  gridMesh.rotation.x = -Math.PI / 2;
  gridMesh.position.y = 0.002;
  floorGroup.add(gridMesh);

  return floorGroup;
}

const floorGroup = createTestFloor();
scene.add(floorGroup);

// --- Controles de órbita 360° ---
const orbitControls = new OrbitControls(camera, renderer.domElement);
orbitControls.enableDamping = true;
orbitControls.dampingFactor = 0.08;
orbitControls.enablePan = false;
orbitControls.enabled = false;

// --- Herramientas de Selección y Movimiento ---
const transformControls = new TransformControls(camera, renderer.domElement);
transformControls.setMode('translate');
transformControls.visible = false;
transformControls.enabled = false;
scene.add(transformControls.getHelper());

let dragStartPos = null;
const undoStack = [];
const redoStack = [];
const MAX_HISTORY = 50;

function pushHistory(action) {
  undoStack.push(action);
  if (undoStack.length > MAX_HISTORY) undoStack.shift();
  redoStack.length = 0;
}

function addModelToScene(model) {
  if (!loadedModels.includes(model)) loadedModels.push(model);
  if (model.parent !== scene) scene.add(model);
  if (selectionEnabled) selectModel(model);
}

function removeModelFromScene(model) {
  if (selectedModel === model) selectModel(null);
  const idx = loadedModels.indexOf(model);
  if (idx !== -1) loadedModels.splice(idx, 1);
  scene.remove(model);
}

function undo() {
  const action = undoStack.pop();
  if (!action) {
    showToast('Nada que deshacer');
    return;
  }
  redoStack.push(action);

  if (action.type === 'add') {
    removeModelFromScene(action.model);
  } else if (action.type === 'delete') {
    addModelToScene(action.model);
  } else if (action.type === 'move') {
    action.model.position.copy(action.from);
    if (selectedModel === action.model) updateSelectionUI();
  }
  showToast('Deshacer');
}

function redo() {
  const action = redoStack.pop();
  if (!action) {
    showToast('Nada que rehacer');
    return;
  }
  undoStack.push(action);

  if (action.type === 'add') {
    addModelToScene(action.model);
  } else if (action.type === 'delete') {
    removeModelFromScene(action.model);
  } else if (action.type === 'move') {
    action.model.position.copy(action.to);
    if (selectedModel === action.model) updateSelectionUI();
  }
  showToast('Rehacer');
}

transformControls.addEventListener('dragging-changed', (event) => {
  isDraggingGizmo = event.value;
  if (event.value && selectedModel) {
    dragStartPos = selectedModel.position.clone();
  } else if (!event.value && selectedModel && dragStartPos) {
    const endPos = selectedModel.position.clone();
    if (!endPos.equals(dragStartPos)) {
      pushHistory({ type: 'move', model: selectedModel, from: dragStartPos, to: endPos });
    }
    dragStartPos = null;
  }
});

const selectionBox = new THREE.BoxHelper(new THREE.Object3D(), 0x38bdf8);
selectionBox.visible = false;
scene.add(selectionBox);

const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.add('hidden');
  }, 2800);
}

function updateSelectionUI() {
  if ((!selectionEnabled && !isInspecting360) || !selectedModel) {
    selectionInfo.classList.add('hidden');
    selectionBox.visible = false;
    transformControls.detach();
    transformControls.visible = false;
    transformControls.enabled = false;
    return;
  }

  selectionInfo.classList.remove('hidden');
  selectedNameEl.textContent = selectedModel.userData.fileName || 'Modelo';

  const box = new THREE.Box3().setFromObject(selectedModel);
  const size = new THREE.Vector3();
  box.getSize(size);
  selectedDimsEl.textContent = `X: ${size.x.toFixed(2)} m · Y: ${size.y.toFixed(2)} m · Z: ${size.z.toFixed(2)} m`;

  if (!isInspecting360) {
    selectionBox.setFromObject(selectedModel);
    selectionBox.visible = true;
    transformControls.attach(selectedModel);
    transformControls.visible = true;
    transformControls.enabled = true;
  } else {
    selectionBox.visible = false;
    transformControls.detach();
    transformControls.visible = false;
    transformControls.enabled = false;
  }

  const anims = selectedModel.userData.animations;
  if (anims && anims.length > 0) {
    animControls.classList.remove('hidden');

    if (anims.length > 1) {
      animSelect.innerHTML = '';
      anims.forEach((clip, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = clip.name || `Animación ${idx + 1}`;
        animSelect.appendChild(opt);
      });
      animSelect.value = String(selectedModel.userData.activeAnimIndex ?? 0);
      animSelectWrap.classList.remove('hidden');
    } else {
      animSelectWrap.classList.add('hidden');
    }

    const loopOn = Boolean(selectedModel.userData.animLoop);
    btnAnimLoop.classList.toggle('active', loopOn);
    btnAnimLoop.setAttribute('aria-pressed', String(loopOn));
    btnAnimLoop.textContent = loopOn ? 'Loop: ON' : 'Loop: OFF';
  } else {
    animControls.classList.add('hidden');
  }

  if (!isInspecting360) {
    transformControls.attach(selectedModel);
    transformControls.visible = true;
    transformControls.enabled = true;
  }
}

function selectModel(model) {
  selectedModel = model;
  updateSelectionUI();
}

function findLoadedRoot(object) {
  let curr = object;
  while (curr) {
    if (loadedModels.includes(curr)) return curr;
    curr = curr.parent;
  }
  return null;
}

function deleteSelectedModel() {
  if (!selectedModel) return;
  const target = selectedModel;
  removeModelFromScene(target);
  pushHistory({ type: 'delete', model: target });
  showToast('Modelo eliminado');
}

// --- Carga de modelos GLB / GLTF por Drag & Drop ---
function getCameraSpawnTarget(maxDim = 0.5) {
  const forward = new THREE.Vector3();
  camera.getWorldDirection(forward);
  const dist = Math.max(MIN_SPAWN_DISTANCE, Math.min(maxDim * 1.8, MAX_SPAWN_DISTANCE));
  return camera.position.clone().addScaledVector(forward, dist);
}

function applyActionLoop(action, loopOn) {
  if (!action) return;
  if (loopOn) {
    action.setLoop(THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = false;
  } else {
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
  }
}

function setupModelAnimations(model, animations, initialIndex = 0, loopOn = false) {
  if (!animations || animations.length === 0) return;
  const mixer = new THREE.AnimationMixer(model);
  const idx = Math.max(0, Math.min(initialIndex, animations.length - 1));
  model.userData.animations = animations;
  model.userData.mixer = mixer;
  model.userData.activeAnimIndex = idx;
  model.userData.animLoop = loopOn;

  const action = mixer.clipAction(animations[idx]);
  applyActionLoop(action, loopOn);
  action.play();
  model.userData.currentAction = action;
}

function playModelAnimation(model, index) {
  const mixer = model?.userData?.mixer;
  const anims = model?.userData?.animations;
  if (!mixer || !anims || !anims[index]) return;
  mixer.stopAllAction();
  const action = mixer.clipAction(anims[index]);
  applyActionLoop(action, Boolean(model.userData.animLoop));
  action.reset().play();
  model.userData.activeAnimIndex = index;
  model.userData.currentAction = action;
}

animSelect.addEventListener('change', (e) => {
  if (!selectedModel) return;
  playModelAnimation(selectedModel, Number(e.target.value));
});

btnAnimPlay.addEventListener('click', () => {
  const action = selectedModel?.userData?.currentAction;
  if (!action) return;
  if (action.paused) {
    action.paused = false;
  } else if (!action.isRunning()) {
    action.reset().play();
  }
});

btnAnimPause.addEventListener('click', () => {
  const action = selectedModel?.userData?.currentAction;
  if (!action) return;
  action.paused = true;
});

btnAnimLoop.addEventListener('click', () => {
  if (!selectedModel) return;
  const nextLoop = !Boolean(selectedModel.userData.animLoop);
  selectedModel.userData.animLoop = nextLoop;

  const action = selectedModel.userData.currentAction;
  if (action) {
    applyActionLoop(action, nextLoop);
    if (nextLoop && !action.isRunning() && !action.paused) {
      action.reset().play();
    }
  }
  updateSelectionUI();
});

function loadDroppedFiles(fileList) {
  const files = Array.from(fileList);
  const zipFile = files.find((f) => /\.zip$/i.test(f.name));
  if (zipFile) {
    loadSceneZip(zipFile);
    return;
  }

  const mainFile = files.find((f) => /\.(glb|gltf)$/i.test(f.name));

  if (!mainFile) {
    showToast('Suelta un archivo .glb o .gltf válido');
    return;
  }

  const fileURLs = new Map();
  files.forEach((file) => {
    fileURLs.set(file.name, URL.createObjectURL(file));
  });

  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    const fileName = url.split('/').pop().split('?')[0];
    if (fileURLs.has(fileName)) {
      return fileURLs.get(fileName);
    }
    return url;
  });

  const loader = new GLTFLoader(manager);
  const mainUrl = fileURLs.get(mainFile.name);

  loader.load(
    mainUrl,
    (gltf) => {
      const model = gltf.scene;
      model.userData.fileName = mainFile.name;
      model.userData.sourceFiles = files;
      setupModelAnimations(model, gltf.animations, 0);

      model.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });

      if (isInspecting360) {
        model.position.set(0, 0, 0);
        model.userData.loadedIn360 = true;
        addModelToScene(model);
        selectedModel = model;
        loadedModels.forEach((m) => {
          m.visible = m === model;
        });
        focusOrbitOnModel(model);
        updateSelectionUI();
      } else {
        if (spawnMode === 'camera') {
          model.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(model);
          const center = new THREE.Vector3();
          const size = new THREE.Vector3();
          box.getCenter(center);
          box.getSize(size);
          const maxDim = Math.max(size.x, size.y, size.z);
          const target = getCameraSpawnTarget(maxDim);
          model.position.set(
            target.x - center.x,
            target.y - center.y,
            target.z - center.z
          );
        } else {
          model.position.set(0, 0, 0);
        }

        addModelToScene(model);
        pushHistory({ type: 'add', model });
      }

      showToast(`Cargado: ${mainFile.name}`);
      fileURLs.forEach((u) => URL.revokeObjectURL(u));
    },
    undefined,
    (err) => {
      console.error(err);
      showToast(`Error al cargar ${mainFile.name}`);
      fileURLs.forEach((u) => URL.revokeObjectURL(u));
    }
  );
}

// --- Eventos de UI ---
btnFly.addEventListener('click', () => {
  isFlying = !isFlying;
  btnFly.classList.toggle('active', isFlying);
  btnFly.setAttribute('aria-pressed', String(isFlying));
  flyStatus.textContent = isFlying ? 'ON' : 'OFF';
  flyHelp.classList.toggle('hidden', !isFlying);

  if (!isFlying) {
    camera.position.y = EYE_HEIGHT;
  }
});

function setSpawnMode(mode) {
  spawnMode = mode;
  const isOrigin = mode === 'origin';
  btnSpawnOrigin.classList.toggle('active', isOrigin);
  btnSpawnOrigin.setAttribute('aria-pressed', String(isOrigin));
  btnSpawnCamera.classList.toggle('active', !isOrigin);
  btnSpawnCamera.setAttribute('aria-pressed', String(!isOrigin));
  dropHint.textContent = isOrigin
    ? 'Se colocará en (0, 0, 0)'
    : 'Se colocará centrado frente a la cámara';
}

btnSpawnOrigin.addEventListener('click', () => setSpawnMode('origin'));
btnSpawnCamera.addEventListener('click', () => setSpawnMode('camera'));

btnSelect.addEventListener('click', () => {
  selectionEnabled = !selectionEnabled;
  btnSelect.classList.toggle('active', selectionEnabled);
  btnSelect.setAttribute('aria-pressed', String(selectionEnabled));
  selectStatus.textContent = selectionEnabled ? 'ON' : 'OFF';

  if (!selectionEnabled) {
    selectModel(null);
  } else {
    updateSelectionUI();
  }
});

btnCenterOrigin.addEventListener('click', () => {
  if (!selectedModel) return;
  const from = selectedModel.position.clone();
  const to = new THREE.Vector3(0, 0, 0);
  if (!from.equals(to)) {
    selectedModel.position.copy(to);
    pushHistory({ type: 'move', model: selectedModel, from, to });
    updateSelectionUI();
  }
});

btnDelete.addEventListener('click', deleteSelectedModel);

function focusOrbitOnModel(model) {
  if (!model) {
    orbitControls.target.set(0, 0, 0);
    camera.position.set(0, 0.8, 2.5);
    orbitControls.minDistance = 0.1;
    orbitControls.maxDistance = 30;
    orbitControls.update();
    return;
  }

  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  box.getCenter(center);
  box.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z, 0.1);
  const dist = Math.max(0.45, maxDim * 1.9);

  orbitControls.target.copy(center);
  camera.position.set(center.x, center.y + maxDim * 0.25, center.z + dist);
  orbitControls.minDistance = Math.max(0.1, maxDim * 0.35);
  orbitControls.maxDistance = Math.max(12, maxDim * 12);
  orbitControls.update();
}

function enterInspect360() {
  if (isInspecting360) return;
  isInspecting360 = true;

  savedView = {
    position: camera.position.clone(),
    yaw,
    pitch,
    selectedModel,
  };

  if (!selectedModel && loadedModels.length > 0) {
    selectedModel = loadedModels[loadedModels.length - 1];
  }

  // Ocultar piso, niebla, demás modelos y gizmo
  floorGroup.visible = false;
  scene.background = neutralGrayColor;
  scene.fog = null;

  loadedModels.forEach((m) => {
    m.visible = m === selectedModel;
  });

  orbitControls.enabled = true;
  focusOrbitOnModel(selectedModel);

  menuEl.classList.add('inspect-mode');
  btnViewScenario.classList.remove('active');
  btnViewScenario.setAttribute('aria-pressed', 'false');
  btnView360.classList.add('active');
  btnView360.setAttribute('aria-pressed', 'true');
  btnExit360.classList.remove('hidden');
  controlsHelp.classList.add('hidden');
  inspectHelp.classList.remove('hidden');
  dropHint.textContent = 'Se abrirá directo en Vista 360°';

  updateSelectionUI();
}

function exitInspect360() {
  if (!isInspecting360) return;
  isInspecting360 = false;

  orbitControls.enabled = false;

  floorGroup.visible = true;
  scene.background = skyColor;
  scene.fog = sceneFog;

  // Eliminar modelos cargados únicamente en Vista 360°
  for (let i = loadedModels.length - 1; i >= 0; i--) {
    const m = loadedModels[i];
    if (m.userData.loadedIn360) {
      removeModelFromScene(m);
      m.traverse((child) => {
        if (child.isMesh) {
          child.geometry?.dispose();
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          mats.forEach((mat) => mat?.dispose?.());
        }
      });
    }
  }

  loadedModels.forEach((m) => {
    m.visible = true;
  });

  if (savedView) {
    camera.position.copy(savedView.position);
    yaw = savedView.yaw;
    pitch = savedView.pitch;
    camera.rotation.set(pitch, yaw, 0);
    selectedModel = loadedModels.includes(savedView.selectedModel)
      ? savedView.selectedModel
      : null;
    savedView = null;
  }

  menuEl.classList.remove('inspect-mode');
  btnViewScenario.classList.add('active');
  btnViewScenario.setAttribute('aria-pressed', 'true');
  btnView360.classList.remove('active');
  btnView360.setAttribute('aria-pressed', 'false');
  btnExit360.classList.add('hidden');
  controlsHelp.classList.remove('hidden');
  inspectHelp.classList.add('hidden');
  dropHint.textContent =
    spawnMode === 'origin'
      ? 'Se colocará en (0, 0, 0)'
      : 'Se colocará centrado frente a la cámara';

  updateSelectionUI();
}

btnInspect360.addEventListener('click', enterInspect360);
btnExit360.addEventListener('click', exitInspect360);
btnViewScenario.addEventListener('click', exitInspect360);
btnView360.addEventListener('click', enterInspect360);

// --- Guardar y Cargar Escena en ZIP ---
function loadGltfFromFiles(files, mainFileName) {
  return new Promise((resolve, reject) => {
    const fileURLs = new Map();
    files.forEach((f) => fileURLs.set(f.name, URL.createObjectURL(f)));

    const manager = new THREE.LoadingManager();
    manager.setURLModifier((url) => {
      const name = url.split('/').pop().split('?')[0];
      return fileURLs.has(name) ? fileURLs.get(name) : url;
    });

    const loader = new GLTFLoader(manager);
    const mainUrl = fileURLs.get(mainFileName);
    loader.load(
      mainUrl,
      (gltf) => {
        fileURLs.forEach((u) => URL.revokeObjectURL(u));
        resolve({ scene: gltf.scene, animations: gltf.animations });
      },
      undefined,
      (err) => {
        fileURLs.forEach((u) => URL.revokeObjectURL(u));
        reject(err);
      }
    );
  });
}

async function saveSceneZip() {
  if (loadedModels.length === 0) {
    showToast('No hay modelos en la escena para guardar');
    return;
  }

  showToast('Generando ZIP...');
  const zip = new JSZip();
  const modelsMeta = [];

  for (let i = 0; i < loadedModels.length; i++) {
    const model = loadedModels[i];
    const sourceFiles = model.userData.sourceFiles || [];
    const folderPath = `models/${i}`;

    for (const file of sourceFiles) {
      zip.file(`${folderPath}/${file.name}`, file);
    }

    modelsMeta.push({
      id: i,
      fileName: model.userData.fileName,
      files: sourceFiles.map((f) => f.name),
      position: model.position.toArray(),
      rotation: [model.rotation.x, model.rotation.y, model.rotation.z],
      scale: model.scale.toArray(),
      activeAnimIndex: model.userData.activeAnimIndex ?? 0,
      animLoop: Boolean(model.userData.animLoop),
    });
  }

  const sceneData = {
    version: 1,
    camera: {
      position: camera.position.toArray(),
      yaw,
      pitch,
      isFlying,
    },
    models: modelsMeta,
  };

  zip.file('scene.json', JSON.stringify(sceneData, null, 2));

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `escena_${new Date().toISOString().slice(0, 10)}.zip`;
  a.click();
  URL.revokeObjectURL(url);

  showToast(`Escena guardada (${loadedModels.length} modelos)`);
}

async function loadSceneZip(zipFile) {
  try {
    showToast('Cargando ZIP...');
    const zip = await JSZip.loadAsync(zipFile);
    const sceneEntry = zip.file('scene.json');
    if (!sceneEntry) {
      showToast('El ZIP no contiene scene.json');
      return;
    }

    const sceneData = JSON.parse(await sceneEntry.async('string'));

    // Limpiar escena e historial actuales
    selectModel(null);
    while (loadedModels.length > 0) {
      removeModelFromScene(loadedModels[loadedModels.length - 1]);
    }
    undoStack.length = 0;
    redoStack.length = 0;

    // Restaurar cámara si existe
    if (sceneData.camera) {
      if (Array.isArray(sceneData.camera.position)) {
        camera.position.fromArray(sceneData.camera.position);
      }
      if (typeof sceneData.camera.yaw === 'number') yaw = sceneData.camera.yaw;
      if (typeof sceneData.camera.pitch === 'number') pitch = sceneData.camera.pitch;
      if (typeof sceneData.camera.isFlying === 'boolean' && sceneData.camera.isFlying !== isFlying) {
        btnFly.click();
      }
    }

    // Cargar modelos
    let loadedCount = 0;
    for (const item of sceneData.models || []) {
      const files = [];
      for (const name of item.files || []) {
        const entry = zip.file(`models/${item.id}/${name}`);
        if (entry) {
          const blob = await entry.async('blob');
          files.push(new File([blob], name));
        }
      }

      if (files.length === 0) continue;

      const loaded = await loadGltfFromFiles(files, item.fileName);
      const model = loaded.scene;
      model.userData.fileName = item.fileName;
      model.userData.sourceFiles = files;
      setupModelAnimations(
        model,
        loaded.animations,
        item.activeAnimIndex ?? 0,
        Boolean(item.animLoop)
      );

      model.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });

      if (Array.isArray(item.position)) model.position.fromArray(item.position);
      if (Array.isArray(item.rotation)) model.rotation.set(...item.rotation);
      if (Array.isArray(item.scale)) model.scale.fromArray(item.scale);

      addModelToScene(model);
      loadedCount++;
    }

    showToast(`Escena cargada (${loadedCount} modelos)`);
  } catch (err) {
    console.error(err);
    showToast('Error al cargar el archivo ZIP');
  }
}

btnSaveZip.addEventListener('click', saveSceneZip);
btnLoadZip.addEventListener('click', () => zipFileInput.click());
zipFileInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (file) {
    loadSceneZip(file);
    zipFileInput.value = '';
  }
});

// --- Eventos de Drag & Drop ---
let dragCounter = 0;

window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragCounter++;
  dropOverlay.classList.remove('hidden');
});

window.addEventListener('dragover', (e) => {
  e.preventDefault();
});

window.addEventListener('dragleave', (e) => {
  e.preventDefault();
  dragCounter = Math.max(0, dragCounter - 1);
  if (dragCounter === 0) {
    dropOverlay.classList.add('hidden');
  }
});

window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragCounter = 0;
  dropOverlay.classList.add('hidden');
  if (e.dataTransfer?.files?.length) {
    loadDroppedFiles(e.dataTransfer.files);
  }
});

// --- Eventos de Teclado y Ratón ---
window.addEventListener('keydown', (e) => {
  const code = e.code;

  if (code === 'Escape' && isInspecting360) {
    exitInspect360();
    return;
  }

  if (isInspecting360) return;

  if (e.ctrlKey || e.metaKey) {
    if (code === 'KeyZ') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (code === 'KeyY') {
      e.preventDefault();
      redo();
      return;
    }
  }

  keys.add(code);

  if ((code === 'Delete' || code === 'Backspace') && selectionEnabled && selectedModel) {
    deleteSelectedModel();
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

window.addEventListener('blur', () => {
  keys.clear();
  isDraggingCamera = false;
});

renderer.domElement.addEventListener('pointerdown', (e) => {
  if (isInspecting360 || e.button !== 0 || isDraggingGizmo) return;
  isDraggingCamera = true;
  pointerDownPos = { x: e.clientX, y: e.clientY };
  lastPointerPos = { x: e.clientX, y: e.clientY };
});

window.addEventListener('pointermove', (e) => {
  if (!isDraggingCamera || isDraggingGizmo) return;
  const dx = e.clientX - lastPointerPos.x;
  const dy = e.clientY - lastPointerPos.y;
  lastPointerPos = { x: e.clientX, y: e.clientY };

  yaw -= dx * MOUSE_SENSITIVITY;
  pitch -= dy * MOUSE_SENSITIVITY;
  const maxPitch = Math.PI * 0.47;
  pitch = Math.max(-maxPitch, Math.min(maxPitch, pitch));
});

window.addEventListener('pointerup', (e) => {
  if (!isDraggingCamera) return;
  isDraggingCamera = false;

  // Si fue un clic corto (sin arrastrar) y el modo selección está activo, seleccionar objeto
  const moveDist = Math.hypot(
    e.clientX - pointerDownPos.x,
    e.clientY - pointerDownPos.y
  );

  if (selectionEnabled && !isDraggingGizmo && moveDist < 5) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointerNDC, camera);
    const hits = raycaster.intersectObjects(loadedModels, true);
    if (hits.length > 0) {
      const root = findLoadedRoot(hits[0].object);
      selectModel(root);
    } else {
      selectModel(null);
    }
  }
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Bucle principal ---
const clock = new THREE.Clock();
const moveVec = new THREE.Vector3();
const forwardVec = new THREE.Vector3();
const rightVec = new THREE.Vector3();
const upVec = new THREE.Vector3(0, 1, 0);

function updateMovement(dt) {
  // Giro con teclas Q / E solo al caminar (al volar Q/E bajan/suben)
  if (!isFlying) {
    if (keys.has('KeyQ')) yaw += KEY_TURN_SPEED * dt;
    if (keys.has('KeyE')) yaw -= KEY_TURN_SPEED * dt;
  }

  camera.rotation.set(pitch, yaw, 0);

  const isRunning = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const speed = isRunning ? RUN_SPEED : WALK_SPEED;

  const forwardInput =
    (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
    (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const strafeInput =
    (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
    (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);

  moveVec.set(0, 0, 0);

  if (isFlying) {
    camera.getWorldDirection(forwardVec);
    rightVec.crossVectors(forwardVec, upVec).normalize();

    moveVec.addScaledVector(forwardVec, forwardInput);
    moveVec.addScaledVector(rightVec, strafeInput);

    if (keys.has('Space') || keys.has('KeyE')) moveVec.y += 1;
    if (keys.has('KeyC') || keys.has('KeyQ')) moveVec.y -= 1;
  } else {
    forwardVec.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    rightVec.set(Math.cos(yaw), 0, -Math.sin(yaw));

    moveVec.addScaledVector(forwardVec, forwardInput);
    moveVec.addScaledVector(rightVec, strafeInput);
  }

  if (moveVec.lengthSq() > 0) {
    moveVec.normalize().multiplyScalar(speed * dt);
    camera.position.add(moveVec);
  }

  if (!isFlying) {
    camera.position.y = EYE_HEIGHT;
  }
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.1);

  if (isInspecting360) {
    orbitControls.update();
  } else {
    updateMovement(dt);
  }

  for (const model of loadedModels) {
    model.userData.mixer?.update(dt);
  }

  if (!isInspecting360 && selectionEnabled && selectedModel && selectionBox.visible) {
    selectionBox.update();
  }

  renderer.render(scene, camera);
}

animate();
