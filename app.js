import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const VERSION = "1.6.0";
const $ = (selector) => document.querySelector(selector);
const elements = {
  port: $("#portLabel"), projectName: $("#projectName"), dropZone: $("#dropZone"), fileInput: $("#fileInput"), browse: $("#browseButton"), example: $("#exampleButton"), headerImport: $("#headerImportButton"), importShortcut: $("#importShortcut"),
  viewport: $("#viewport"), canvasHost: $("#canvasHost"), statusLine: $("#statusLine"), status: $("#statusText"), modelStats: $("#modelStats"), captureFrame: $("#captureFrame"), frameLabel: $("#frameLabel"),
  viewportModeLabel: $("#viewportModeLabel"), viewportHint: $("#viewportHint"),
  play: $("#playButton"), previousFrame: $("#previousFrameButton"), nextFrame: $("#nextFrameButton"), timeline: $("#timelineInput"), timelineTime: $("#timelineTime"),
  reset: $("#resetButton"), focus: $("#focusButton"), front: $("#frontButton"), toggleFrame: $("#toggleFrameButton"),
  compassDial: $("#compassDial"), compassValue: $("#compassValue"), compassLabel: $("#compassLabel"), compassNeedle: $("#compassNeedle"),
  animation: $("#animationSelect"), form: $("#settingsForm"), savedState: $("#savedState"),
  directions: $("#directionsInput"), frames: $("#framesInput"), width: $("#widthInput"), height: $("#heightInput"),
  elevation: $("#elevationInput"), elevationOutput: $("#elevationOutput"), margin: $("#marginInput"), marginOutput: $("#marginOutput"),
  frontYaw: $("#frontInput"), frontOutput: $("#frontOutput"), setFront: $("#setFrontButton"), resetFront: $("#resetFrontButton"),
  color: $("#colorInput"), customColor: $("#customColorOption"), sheetMath: $("#sheetMath"), totalFrames: $("#totalFrames"), sheetWarning: $("#sheetWarning"),
  generate: $("#generateButton"), generateLabel: $("#generateButton .button-label"), buttonProgress: $("#buttonProgress"), generateHint: $("#generateHint"),
  resultInfo: $("#resultInfo"), resultEmpty: $("#resultEmpty"), preview: $("#sheetPreview"), packageName: $("#packageName"), staleBanner: $("#staleBanner"),
  download: $("#downloadButton"), downloadSheet: $("#downloadSheetButton"), dockToggle: $("#dockToggle"), resultPanel: $("#resultPanel"), studio: $(".studio"),
  sheetTab: $("#sheetTab"), directionsTab: $("#directionsTab"), sheetPane: $("#sheetPane"), directionPane: $("#directionPane"),
  directionPlay: $("#directionPlayButton"), directionAnimationName: $("#directionAnimationName"), directionFrameCounter: $("#directionFrameCounter"),
};
const directionImages = [...document.querySelectorAll(".direction-card")].map((card) => ({ card, image: card.querySelector("img"), direction: Number(card.dataset.direction) }));
const isMac = /Mac|iPhone|iPad/i.test(navigator.userAgentData?.platform || navigator.platform || navigator.userAgent);
const modKey = isMac ? "⌘" : "Ctrl+";

elements.port.textContent = location.port || "HTTPS";
elements.importShortcut.textContent = `${modKey}O`;

/*
 * Direction convention (shared by the viewport, compass, nine-grid, file names and metadata):
 * direction index 0 is the character facing the camera ("↓ 下 · 正面"); each following index turns the
 * character clockwise on screen (↓ → ↙ → ← → ↖ → ↑ → ↗ → → → ↘). The camera azimuth is frontYaw + facing.
 */
const NAMED_DIRECTIONS = [
  { arrow: "↓", name: "下", note: "正面", slug: "down" },
  { arrow: "↙", name: "左下", slug: "down-left" },
  { arrow: "←", name: "左", slug: "left" },
  { arrow: "↖", name: "左上", slug: "up-left" },
  { arrow: "↑", name: "上", note: "背面", slug: "up" },
  { arrow: "↗", name: "右上", slug: "up-right" },
  { arrow: "→", name: "右", slug: "right" },
  { arrow: "↘", name: "右下", slug: "down-right" },
];

function formatAngle(value) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function directionInfo(index, count) {
  const facing = (index * 360) / Math.max(1, count);
  const octant = facing / 45;
  if (Math.abs(octant - Math.round(octant)) < 1e-6) {
    const named = NAMED_DIRECTIONS[Math.round(octant) % 8];
    return { ...named, facing, label: named.note ? `${named.name} · ${named.note}` : named.name };
  }
  return { arrow: "·", name: `${formatAngle(facing)}°`, label: `${formatAngle(facing)}°`, slug: `angle-${facing.toFixed(1).replace(".", "_").padStart(5, "0")}`, facing };
}

function normalizeYaw(value) {
  return ((((value + 180) % 360) + 360) % 360) - 180;
}

function safeSlug(value) {
  return String(value || "static").normalize("NFKD").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "static";
}

let modelGroup = null;
let mixer = null;
let clips = [];
let activeAction = null;
let modelRadius = 1;
let sourceName = "model";
let modelToken = 0;
let isPlaying = true;
let isGenerating = false;
let cancelRequested = false;
let selectedBackground = "transparent";
let zipBlob = null;
let sheetPngBlob = null;
let resultSignature = null;
let resultNames = null;
let previewUrl = null;
let objectUrls = [];
let previewDirection = 0;
let viewMode = "export";
let showCaptureMask = true;
let directionFrameUrls = [];
let directionPreviewPlaying = true;
let directionPreviewFrame = 0;
let directionPreviewLastTick = 0;
let directionPreviewStepMs = 125;
let savedFlashTimer = 0;

const scene = new THREE.Scene();
const previewCamera = new THREE.PerspectiveCamera(34, 1, 0.01, 1000);
const viewCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 1000);
const captureCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 1000);
const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
elements.canvasHost.appendChild(renderer.domElement);
const controls = new OrbitControls(previewCamera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.target.set(0, 0, 0);
controls.enabled = false;
let captureRenderer = null;

scene.add(new THREE.HemisphereLight(0xffffff, 0x303936, 2.25));
const keyLight = new THREE.DirectionalLight(0xffffff, 2.8);
keyLight.position.set(4, 7, 5);
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0x7dffe1, 1.25);
rimLight.position.set(-5, 2, -4);
scene.add(rimLight);
const clock = new THREE.Clock();

function setStatus(message, kind = "idle") {
  elements.status.textContent = message;
  elements.statusLine.dataset.kind = kind;
}

/* ---------- Settings ---------- */

function numeric(element, min, max) {
  return Math.max(min, Math.min(max, Number.parseInt(element.value, 10) || min));
}

function settings() {
  return {
    directions: numeric(elements.directions, 1, 64),
    frames: clips.length ? numeric(elements.frames, 1, 64) : 1,
    width: numeric(elements.width, 16, 2048),
    height: numeric(elements.height, 16, 2048),
    elevation: Number(elements.elevation.value),
    margin: Number(elements.margin.value) / 100,
    frontYaw: Number(elements.frontYaw.value),
    background: selectedBackground,
    animationIndex: Number(elements.animation.value),
  };
}

function cameraAzimuth(directionIndex, value = settings()) {
  return value.frontYaw + directionInfo(directionIndex, value.directions).facing;
}

function currentSignature() {
  const value = settings();
  return JSON.stringify({ ...value, modelToken });
}

function loadFrontMap() {
  try { return JSON.parse(localStorage.getItem("spritely-front") || "{}") || {}; } catch { return {}; }
}

function saveFrontYaw() {
  if (!modelGroup) return;
  const map = loadFrontMap();
  map[sourceName] = Number(elements.frontYaw.value);
  localStorage.setItem("spritely-front", JSON.stringify(map));
}

function flashSaved() {
  elements.savedState.textContent = "已保存";
  elements.savedState.classList.add("flash");
  clearTimeout(savedFlashTimer);
  savedFlashTimer = setTimeout(() => {
    elements.savedState.classList.remove("flash");
    elements.savedState.textContent = "设置自动保存";
  }, 1400);
}

function updateSheetLimits(value) {
  const sheetWidth = value.width * value.frames;
  const sheetHeight = value.height * value.directions;
  const tooLarge = sheetWidth > 32767 || sheetHeight > 32767 || sheetWidth * sheetHeight > 120_000_000;
  const megabytes = (sheetWidth * sheetHeight * 4) / 1024 / 1024;
  let message = "";
  if (tooLarge) message = `图集 ${sheetWidth} × ${sheetHeight} 超出浏览器上限，请降低单帧尺寸、方向数或帧数。`;
  else if (sheetWidth > 4096 || sheetHeight > 4096) message = `图集超过 4096 px，部分移动端 GPU 无法直接加载；渲染约占 ${Math.round(megabytes)} MB 内存。`;
  elements.sheetWarning.hidden = !message;
  elements.sheetWarning.textContent = message;
  elements.sheetWarning.dataset.kind = tooLarge ? "error" : "warning";
  return { sheetWidth, sheetHeight, tooLarge };
}

function updateGenerateState() {
  const value = settings();
  const { tooLarge } = updateSheetLimits(value);
  if (isGenerating) {
    elements.generate.disabled = false;
    elements.generateHint.hidden = true;
    return;
  }
  const reason = !modelGroup ? "请先导入模型，或载入 Fox 示例" : tooLarge ? "图集尺寸过大，无法生成" : "";
  elements.generate.disabled = Boolean(reason);
  elements.generateHint.hidden = !reason;
  elements.generateHint.textContent = reason;
}

function updateMath({ persist = true } = {}) {
  const value = settings();
  elements.sheetMath.textContent = `${value.width * value.frames} × ${value.height * value.directions} PX`;
  elements.totalFrames.textContent = String(value.directions * value.frames);
  elements.elevationOutput.value = `${value.elevation}°`;
  elements.marginOutput.value = `${Math.round(value.margin * 100)}%`;
  elements.frontOutput.value = `${value.frontYaw > 0 ? "+" : ""}${value.frontYaw}°`;
  previewDirection %= Math.max(1, value.directions);
  document.querySelectorAll(".segmented button").forEach((button) => {
    const active = Number(button.dataset.value) === value.directions;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  document.querySelectorAll(".size-presets button").forEach((button) => {
    const active = Number(button.dataset.size) === value.width && value.width === value.height;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  if (persist) {
    localStorage.setItem("spritely-settings", JSON.stringify({ directions: value.directions, frames: numeric(elements.frames, 1, 64), width: value.width, height: value.height, elevation: value.elevation, margin: Math.round(value.margin * 100), background: value.background }));
    saveFrontYaw();
    flashSaved();
  }
  updateDirectionUi();
  updateGenerateState();
  refreshStale();
  if (viewMode === "free" && modelGroup && persist) focusModel();
}

function restoreSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem("spritely-settings") || "null");
    if (!saved) return;
    for (const [element, value] of [[elements.directions, saved.directions], [elements.frames, saved.frames], [elements.width, saved.width], [elements.height, saved.height], [elements.elevation, saved.elevation], [elements.margin, saved.margin]]) {
      if (value !== undefined) element.value = String(value);
    }
    if (saved.background) selectedBackground = saved.background;
  } catch { /* Ignore invalid settings from older versions. */ }
  syncBackgroundUi();
}

function syncBackgroundUi() {
  let matched = false;
  document.querySelectorAll(".bg-option").forEach((button) => {
    const active = button.dataset.background === selectedBackground;
    matched ||= active;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  elements.customColor.classList.toggle("active", !matched);
  if (!matched && /^#[0-9a-f]{6}$/i.test(selectedBackground)) elements.color.value = selectedBackground;
}

/* ---------- Stale result ---------- */

function refreshStale() {
  const stale = Boolean(zipBlob && resultSignature && resultSignature !== currentSignature());
  elements.resultPanel.classList.toggle("stale", stale);
  elements.staleBanner.hidden = !stale;
  const title = stale ? "当前结果基于旧设置生成，下载内容与现在的设置不一致" : "";
  elements.download.title = title;
  elements.downloadSheet.title = title;
}

/* ---------- Viewport ---------- */

function fitOrthoCamera(camera, azimuthDegrees, elevationDegrees, width, height, margin) {
  const azimuth = THREE.MathUtils.degToRad(azimuthDegrees);
  const tilt = THREE.MathUtils.degToRad(elevationDegrees);
  const distance = modelRadius * 4;
  camera.position.set(Math.sin(azimuth) * Math.cos(tilt) * distance, Math.sin(tilt) * distance, Math.cos(azimuth) * Math.cos(tilt) * distance);
  camera.up.set(0, 1, 0);
  camera.lookAt(0, 0, 0);
  const aspect = width / height;
  const base = modelRadius * (1 + margin);
  const halfWidth = aspect >= 1 ? base * aspect : base;
  const halfHeight = aspect >= 1 ? base : base / aspect;
  camera.left = -halfWidth; camera.right = halfWidth;
  camera.top = halfHeight; camera.bottom = -halfHeight;
  camera.near = Math.max(0.001, distance - modelRadius * 2.5);
  camera.far = distance + modelRadius * 2.5;
  camera.updateProjectionMatrix();
  return { halfWidth, halfHeight };
}

/** Export view: the exact capture camera, letterboxed into the viewport; the safe frame maps 1:1 to the output. */
function updateExportView() {
  const value = settings();
  const { halfWidth, halfHeight } = fitOrthoCamera(viewCamera, cameraAzimuth(previewDirection, value), value.elevation, value.width, value.height, value.margin);
  const rect = elements.canvasHost.getBoundingClientRect();
  const viewportWidth = Math.max(1, rect.width);
  const viewportHeight = Math.max(1, rect.height);
  const fill = viewportWidth < 600 ? 0.8 : 0.68;
  const scale = Math.min((viewportWidth * fill) / (2 * halfWidth), (viewportHeight * fill) / (2 * halfHeight));
  viewCamera.left = -viewportWidth / (2 * scale); viewCamera.right = viewportWidth / (2 * scale);
  viewCamera.top = viewportHeight / (2 * scale); viewCamera.bottom = -viewportHeight / (2 * scale);
  viewCamera.updateProjectionMatrix();
  elements.captureFrame.style.width = `${2 * halfWidth * scale}px`;
  elements.captureFrame.style.height = `${2 * halfHeight * scale}px`;
}

function resizePreview() {
  const { width, height } = elements.canvasHost.getBoundingClientRect();
  renderer.setSize(Math.max(1, width), Math.max(1, height), false);
  previewCamera.aspect = width / Math.max(1, height);
  previewCamera.updateProjectionMatrix();
  updateExportView();
}
new ResizeObserver(resizePreview).observe(elements.canvasHost);

function focusModel(azimuthDegrees = cameraAzimuth(previewDirection)) {
  if (!modelGroup) return;
  const value = settings();
  const azimuth = THREE.MathUtils.degToRad(azimuthDegrees);
  const elevation = THREE.MathUtils.degToRad(value.elevation);
  const distance = modelRadius * 3.55 * (1 + value.margin);
  previewCamera.position.set(Math.sin(azimuth) * Math.cos(elevation) * distance, Math.sin(elevation) * distance, Math.cos(azimuth) * Math.cos(elevation) * distance);
  previewCamera.near = Math.max(0.001, modelRadius / 100);
  previewCamera.far = modelRadius * 30;
  previewCamera.updateProjectionMatrix();
  controls.target.set(0, 0, 0);
  controls.minDistance = modelRadius * 0.8;
  controls.maxDistance = modelRadius * 12;
  controls.update();
}

function setViewMode(mode) {
  viewMode = mode === "free" ? "free" : "export";
  elements.viewport.dataset.mode = viewMode;
  controls.enabled = viewMode === "free";
  document.querySelectorAll(".view-mode button").forEach((button) => {
    const active = button.dataset.mode === viewMode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-checked", String(active));
  });
  if (viewMode === "free") {
    focusModel();
    elements.viewportModeLabel.textContent = "自由观察 · 透视 · 不影响导出";
    elements.viewportHint.textContent = "拖动旋转 · 滚轮缩放 · 右键平移 · 按 V 回到导出视角";
    elements.setFront.textContent = "将当前视角设为正面";
  } else {
    updateExportView();
    elements.viewportModeLabel.textContent = "导出视角 · 正交 · 与输出一致";
    elements.viewportHint.textContent = "遮罩外的区域不会被导出 · 点罗盘或按 1–8 切换方向";
    elements.setFront.textContent = "将当前方向设为正面";
  }
}

function updateDirectionUi() {
  const value = settings();
  const info = directionInfo(previewDirection, value.directions);
  elements.compassValue.textContent = info.arrow;
  elements.compassLabel.textContent = `${info.note || info.name} ${previewDirection + 1}/${value.directions}`;
  elements.compassNeedle.style.transform = `rotate(${180 + info.facing}deg)`;
  elements.compassDial.setAttribute("aria-label", `当前方向：${info.label}，第 ${previewDirection + 1} / ${value.directions} 个，点击切换`);
  elements.frameLabel.textContent = `${value.width} × ${value.height} · ${info.arrow} ${info.label}`;
  updateExportView();
}

function setPreviewDirection(index) {
  const count = settings().directions;
  previewDirection = ((index % count) + count) % count;
  updateDirectionUi();
  if (viewMode === "free") focusModel();
}

function previewLoop() {
  requestAnimationFrame(previewLoop);
  const delta = Math.min(clock.getDelta(), 0.05);
  if (mixer && isPlaying && !isGenerating) mixer.update(delta);
  if (activeAction && !isGenerating) {
    const duration = activeAction.getClip().duration || 1;
    const progress = Math.min(1, activeAction.time / duration);
    elements.timeline.value = String(Math.round(progress * 1000));
    elements.timeline.style.setProperty("--timeline-progress", `${progress * 100}%`);
    elements.timelineTime.value = formatTime(activeAction.time);
  }
  if (viewMode === "free") {
    controls.update();
    renderer.render(scene, previewCamera);
  } else {
    renderer.render(scene, viewCamera);
  }
}
previewLoop();

/* ---------- Eight-direction preview ---------- */

function revokeDirectionPreview() {
  for (const frames of directionFrameUrls) for (const url of frames) URL.revokeObjectURL(url);
  directionFrameUrls = [];
  directionImages.forEach(({ image }) => image.removeAttribute("src"));
  elements.directionsTab.disabled = true;
}

function renderDirectionPreviewFrame(frameIndex) {
  if (!directionFrameUrls.length) return;
  directionPreviewFrame = frameIndex % directionFrameUrls[0].length;
  for (const { image, direction } of directionImages) image.src = directionFrameUrls[direction][directionPreviewFrame];
  elements.directionFrameCounter.value = `${String(directionPreviewFrame + 1).padStart(2, "0")} / ${String(directionFrameUrls[0].length).padStart(2, "0")}`;
}

function directionPreviewLoop(timestamp) {
  requestAnimationFrame(directionPreviewLoop);
  if (!directionPreviewPlaying || !directionFrameUrls.length || elements.directionPane.hidden) return;
  if (timestamp - directionPreviewLastTick < directionPreviewStepMs) return;
  directionPreviewLastTick = timestamp;
  renderDirectionPreviewFrame(directionPreviewFrame + 1);
}
requestAnimationFrame(directionPreviewLoop);

function setOutputPreviewMode(mode) {
  const directions = mode === "directions" && !elements.directionsTab.disabled;
  elements.sheetPane.hidden = directions;
  elements.directionPane.hidden = !directions;
  elements.sheetTab.classList.toggle("active", !directions);
  elements.sheetTab.setAttribute("aria-selected", String(!directions));
  elements.directionsTab.classList.toggle("active", directions);
  elements.directionsTab.setAttribute("aria-selected", String(directions));
  elements.studio.classList.toggle("direction-preview-mode", directions);
  if (directions) {
    elements.resultPanel.classList.remove("collapsed");
    elements.dockToggle.innerHTML = "收起 <span>⌄</span>";
    renderDirectionPreviewFrame(directionPreviewFrame);
  }
}

function prepareDirectionPreview(frameBlobs, clip) {
  revokeDirectionPreview();
  if (frameBlobs.length !== 8 || frameBlobs.some((frames) => !frames.length)) {
    elements.directionsTab.title = "方向数为 8 时可用，请将方向数设置为 8 后重新生成";
    setOutputPreviewMode("sheet");
    return;
  }
  directionFrameUrls = frameBlobs.map((frames) => frames.map((blob) => URL.createObjectURL(blob)));
  directionPreviewFrame = 0;
  directionPreviewPlaying = true;
  directionPreviewLastTick = performance.now();
  directionPreviewStepMs = Math.max(70, Math.min(500, ((clip?.duration || 1) * 1000) / frameBlobs[0].length));
  elements.directionAnimationName.textContent = clip?.name || "STATIC";
  elements.directionPlay.querySelector("i").textContent = frameBlobs[0].length > 1 ? "❚❚" : "■";
  elements.directionPlay.querySelector("small").textContent = "同步播放";
  elements.directionPlay.disabled = frameBlobs[0].length <= 1;
  elements.directionsTab.disabled = false;
  elements.directionsTab.title = "以九宫格同步预览八个方向";
  renderDirectionPreviewFrame(0);
  setOutputPreviewMode("directions");
}

function formatTime(seconds = 0) {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const wholeSeconds = Math.floor(safe % 60);
  const milliseconds = Math.floor((safe % 1) * 1000);
  return `${String(minutes).padStart(2, "0")}:${String(wholeSeconds).padStart(2, "0")}.${String(milliseconds).padStart(3, "0")}`;
}

/* ---------- Model loading ---------- */

function revokeObjectUrls() {
  for (const url of objectUrls) URL.revokeObjectURL(url);
  objectUrls = [];
}

function disposeModel() {
  if (!modelGroup) return;
  scene.remove(modelGroup);
  modelGroup.traverse((node) => {
    if (!node.isMesh) return;
    node.geometry?.dispose();
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      if (!material) continue;
      for (const value of Object.values(material)) if (value?.isTexture) value.dispose();
      material.dispose();
    }
  });
  modelGroup = null;
  mixer = null;
  clips = [];
  activeAction = null;
}

function normalizeModel(object) {
  modelGroup = new THREE.Group();
  modelGroup.add(object);
  let triangles = 0;
  object.traverse((node) => {
    if (!node.isMesh) return;
    node.frustumCulled = false;
    const geometry = node.geometry;
    if (geometry) triangles += Math.round((geometry.index ? geometry.index.count : geometry.attributes.position?.count || 0) / 3);
    if (!node.material) node.material = new THREE.MeshStandardMaterial({ color: 0xbac6bd });
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) { material.side = THREE.DoubleSide; material.needsUpdate = true; }
  });
  modelGroup.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(modelGroup);
  if (box.isEmpty()) throw new Error("模型没有可渲染的几何体");
  const center = box.getCenter(new THREE.Vector3());
  object.position.sub(center);
  modelGroup.updateMatrixWorld(true);
  const sphere = new THREE.Box3().setFromObject(modelGroup).getBoundingSphere(new THREE.Sphere());
  modelRadius = Math.max(sphere.radius, 0.001);
  scene.add(modelGroup);
  return { triangles };
}

function fileLookup(files) {
  const urls = new Map();
  for (const file of files) {
    const url = URL.createObjectURL(file);
    objectUrls.push(url);
    urls.set(file.name, url);
    if (file.webkitRelativePath) urls.set(file.webkitRelativePath, url);
  }
  return urls;
}

async function loadFiles(fileList) {
  if (isGenerating) { setStatus("正在渲染中，请先取消或等待完成", "warning"); return; }
  const files = [...fileList];
  const main = files.find((file) => /\.(glb|gltf|obj)$/i.test(file.name));
  if (!main) throw new Error("没有找到 GLB、glTF 或 OBJ 模型文件");
  disposeModel();
  revokeObjectUrls();
  setStatus(`正在解析 ${main.name}…`, "busy");
  elements.generate.disabled = true;
  sourceName = main.name.replace(/\.[^.]+$/, "");
  const urls = fileLookup(files);
  const missing = new Set();
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    if (url.startsWith("blob:") || url.startsWith("data:")) return url;
    const decoded = decodeURIComponent(url).replace(/^\.\//, "");
    const found = urls.get(decoded) || urls.get(decoded.split("/").pop());
    if (!found) missing.add(decoded.split("/").pop());
    return found || url;
  });
  const mainUrl = urls.get(main.name);
  let object;
  if (/\.obj$/i.test(main.name)) {
    object = await new OBJLoader(manager).loadAsync(mainUrl);
    clips = object.animations || [];
  } else {
    const gltf = await new GLTFLoader(manager).loadAsync(mainUrl);
    object = gltf.scene;
    clips = gltf.animations || [];
  }
  const { triangles } = normalizeModel(object);
  modelToken += 1;
  mixer = clips.length ? new THREE.AnimationMixer(modelGroup) : null;
  const savedFront = loadFrontMap()[sourceName];
  elements.frontYaw.value = String(Number.isFinite(savedFront) ? savedFront : 0);
  previewDirection = 0;
  populateAnimations();
  elements.dropZone.classList.add("loaded");
  elements.projectName.textContent = sourceName.toUpperCase();
  elements.modelStats.textContent = `${main.name} · ${clips.length} 个动画 · ${triangles.toLocaleString()} 个三角面`;
  elements.play.disabled = !clips.length;
  elements.previousFrame.disabled = !clips.length;
  elements.nextFrame.disabled = !clips.length;
  elements.timeline.disabled = !clips.length;
  updateMath({ persist: false });
  if (viewMode === "free") focusModel();
  if (missing.size) setStatus(`已载入 ${main.name}，但缺少 ${missing.size} 个关联文件：${[...missing].slice(0, 3).join("、")}${missing.size > 3 ? "…" : ""}。请连同 .bin / 贴图一起拖入`, "warning");
  else setStatus(`已载入 ${main.name}。确认第 1 个方向是角色正面，再开始生成`, "success");
}

async function loadExampleModel() {
  const defaultLabel = elements.example.innerHTML;
  elements.example.disabled = true;
  elements.example.textContent = "正在载入示例…";
  try {
    const response = await fetch("./examples/Fox.glb");
    if (!response.ok) throw new Error(`示例模型下载失败（HTTP ${response.status}）`);
    const blob = await response.blob();
    const file = new File([blob], "Fox.glb", { type: "model/gltf-binary" });
    await loadFiles([file]);
    setStatus("Fox 示例已载入：可切换 Survey、Walk、Run 动画", "success");
  } finally {
    elements.example.disabled = false;
    elements.example.innerHTML = defaultLabel;
  }
}

function populateAnimations() {
  elements.animation.innerHTML = "";
  if (!clips.length) {
    elements.animation.add(new Option("静态模型", "-1"));
    elements.animation.disabled = true;
    elements.frames.disabled = true;
    elements.timeline.disabled = true;
    return;
  }
  clips.forEach((clip, index) => elements.animation.add(new Option(`${clip.name || `Animation ${index + 1}`} · ${clip.duration.toFixed(2)}s`, String(index))));
  elements.animation.disabled = false;
  elements.frames.disabled = false;
  selectAnimation(0);
}

function setPlayIcon() {
  elements.play.querySelector("span").textContent = isPlaying ? "❚❚" : "▶";
}

function selectAnimation(index) {
  if (!mixer || index < 0 || !clips[index]) return;
  mixer.stopAllAction();
  activeAction = mixer.clipAction(clips[index]);
  activeAction.reset().play();
  isPlaying = true;
  setPlayIcon();
  elements.timeline.value = "0";
  elements.timeline.style.setProperty("--timeline-progress", "0%");
  elements.timelineTime.value = formatTime(0);
  refreshStale();
}

/* ---------- Generation ---------- */

function setGenerationProgress(percent, label = "正在渲染") {
  const safe = Math.max(0, Math.min(100, percent));
  elements.generate.style.setProperty("--render-progress", `${safe}%`);
  elements.buttonProgress.textContent = safe >= 100 ? "已完成" : `${label} ${Math.round(safe)}%`;
}

function canvasBlob(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("无法编码 PNG")), "image/png"));
}

const yieldToBrowser = () => new Promise((resolve) => setTimeout(resolve, 0));

function getCaptureRenderer() {
  if (!captureRenderer) {
    captureRenderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    captureRenderer.outputColorSpace = THREE.SRGBColorSpace;
    captureRenderer.setPixelRatio(1);
  }
  return captureRenderer;
}

function setGeneratingUi(active) {
  isGenerating = active;
  elements.generate.classList.toggle("running", active);
  elements.generateLabel.textContent = active ? "取消渲染" : "生成 Sprite Sheet";
  document.querySelectorAll(".view-mode button").forEach((button) => { button.disabled = active; });
  updateGenerateState();
}

async function generateSprites(event) {
  event.preventDefault();
  if (isGenerating) {
    cancelRequested = true;
    elements.buttonProgress.textContent = "正在取消…";
    return;
  }
  if (!modelGroup) return;
  const config = settings();
  const { sheetWidth, sheetHeight, tooLarge } = updateSheetLimits(config);
  if (tooLarge) {
    setStatus("图集尺寸过大，请降低单帧尺寸、方向数或帧数", "error");
    return;
  }
  const signature = currentSignature();
  const restoreDirection = previewDirection;
  cancelRequested = false;
  setGeneratingUi(true);
  elements.download.disabled = true;
  elements.downloadSheet.disabled = true;
  revokeDirectionPreview();
  setOutputPreviewMode("sheet");
  setGenerationProgress(0);
  setStatus("正在渲染 Sprite 帧…（视窗实时显示当前帧）", "busy");
  const capture = getCaptureRenderer();
  capture.setSize(config.width, config.height, false);
  if (config.background === "transparent") capture.setClearColor(0x000000, 0);
  else capture.setClearColor(new THREE.Color(config.background), 1);

  const sheet = document.createElement("canvas");
  sheet.width = sheetWidth;
  sheet.height = sheetHeight;
  const context = sheet.getContext("2d");
  const zip = new window.JSZip();
  const frameFolder = zip.folder("frames");
  const directionFrameBlobs = Array.from({ length: config.directions }, () => []);
  const clip = config.animationIndex >= 0 ? clips[config.animationIndex] : null;
  if (mixer && clip) { mixer.stopAllAction(); activeAction = mixer.clipAction(clip); activeAction.reset().play(); }
  const records = [];
  const total = config.directions * config.frames;
  let completed = 0;
  try {
    for (let direction = 0; direction < config.directions; direction += 1) {
      const info = directionInfo(direction, config.directions);
      const azimuth = config.frontYaw + info.facing;
      previewDirection = direction;
      updateDirectionUi();
      for (let frame = 0; frame < config.frames; frame += 1) {
        if (cancelRequested) throw new Error("CANCELLED");
        const time = clip ? (frame / config.frames) * clip.duration : 0;
        if (mixer && clip) { mixer.setTime(time); modelGroup.updateMatrixWorld(true); }
        fitOrthoCamera(captureCamera, azimuth, config.elevation, config.width, config.height, config.margin);
        capture.render(scene, captureCamera);
        context.drawImage(capture.domElement, frame * config.width, direction * config.height);
        const frameBlob = await canvasBlob(capture.domElement);
        directionFrameBlobs[direction][frame] = frameBlob;
        const file = `${String(direction + 1).padStart(2, "0")}-${info.slug}_frame-${String(frame + 1).padStart(2, "0")}.png`;
        frameFolder.file(file, frameBlob);
        records.push({ file: `frames/${file}`, direction: direction + 1, directionName: info.label, directionSlug: info.slug, facing: info.facing, cameraAzimuth: normalizeYaw(azimuth), frame: frame + 1, time, x: frame * config.width, y: direction * config.height, width: config.width, height: config.height });
        completed += 1;
        setGenerationProgress((completed / total) * 78);
        elements.buttonProgress.textContent = `${info.arrow} ${direction + 1}/${config.directions} · 帧 ${frame + 1}/${config.frames}`;
        await yieldToBrowser();
      }
    }
    sheetPngBlob = await canvasBlob(sheet);
    zip.file("sheet.png", sheetPngBlob);
    const metadata = {
      generator: `Spritely Foundry WebUI ${VERSION}`,
      generatedAt: new Date().toISOString(),
      source: sourceName,
      animation: clip?.name || "Static",
      duration: clip?.duration || 0,
      layout: { columns: config.frames, rows: config.directions },
      frameSize: { width: config.width, height: config.height },
      directionConvention: "row 1 = character facing camera (down); following rows turn clockwise on screen: down, down-left, left, up-left, up, up-right, right, down-right",
      directions: Array.from({ length: config.directions }, (_, index) => { const info = directionInfo(index, config.directions); return { row: index + 1, name: info.label, slug: info.slug, facing: info.facing }; }),
      frontYaw: config.frontYaw,
      elevation: config.elevation,
      margin: config.margin,
      background: config.background,
      frames: records,
    };
    zip.file("metadata.json", `${JSON.stringify(metadata, null, 2)}\n`);
    setGenerationProgress(82, "正在打包");
    zipBlob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } }, ({ percent }) => {
      setGenerationProgress(82 + percent * 0.18, "正在打包");
    });
    const baseName = `${safeSlug(sourceName)}-${safeSlug(clip?.name)}-${config.directions}dir-${config.width}x${config.height}`;
    resultNames = { zip: `${baseName}.zip`, sheet: `${baseName}-sheet.png` };
    resultSignature = signature;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(sheetPngBlob);
    elements.preview.src = previewUrl;
    elements.preview.hidden = false;
    elements.resultEmpty.hidden = true;
    elements.resultInfo.textContent = `${clip?.name || "静态"} · ${config.directions} 方向 × ${config.frames} 帧 · ${(zipBlob.size / 1024 / 1024).toFixed(2)} MB`;
    elements.packageName.textContent = resultNames.zip;
    elements.download.disabled = false;
    elements.downloadSheet.disabled = false;
    prepareDirectionPreview(directionFrameBlobs, clip);
    setGenerationProgress(100);
    setStatus(`生成完成：${total} 帧已打包，可下载 ZIP`, "success");
  } catch (error) {
    if (error.message === "CANCELLED") {
      setGenerationProgress(0);
      elements.buttonProgress.textContent = "已取消";
      setStatus("已取消渲染，之前的结果保持不变", "idle");
      if (zipBlob) { elements.download.disabled = false; elements.downloadSheet.disabled = false; }
    } else {
      console.error(error);
      setStatus(`生成失败：${error.message}`, "error");
    }
  } finally {
    previewDirection = restoreDirection;
    setGeneratingUi(false);
    updateDirectionUi();
    refreshStale();
    if (activeAction) { activeAction.paused = false; isPlaying = true; setPlayIcon(); }
  }
}

function downloadBlob(blob, fileName) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function resetProject() {
  if (isGenerating) return;
  if (zipBlob && !confirm("新建会清空当前模型和已生成的结果，确定继续吗？")) return;
  disposeModel();
  revokeObjectUrls();
  revokeDirectionPreview();
  setOutputPreviewMode("sheet");
  modelToken += 1;
  elements.dropZone.classList.remove("loaded");
  elements.fileInput.value = "";
  elements.animation.innerHTML = "<option>请先载入模型</option>";
  elements.animation.disabled = true;
  elements.download.disabled = true;
  elements.downloadSheet.disabled = true;
  elements.play.disabled = true;
  elements.previousFrame.disabled = true;
  elements.nextFrame.disabled = true;
  elements.timeline.disabled = true;
  elements.frames.disabled = false;
  elements.frontYaw.value = "0";
  elements.modelStats.textContent = "等待导入 3D 模型";
  elements.projectName.textContent = "UNTITLED ASSET";
  elements.preview.hidden = true;
  elements.resultEmpty.hidden = false;
  elements.resultInfo.textContent = "生成后可在这里核对图集";
  elements.packageName.textContent = "等待输出";
  zipBlob = null;
  sheetPngBlob = null;
  resultSignature = null;
  resultNames = null;
  previewDirection = 0;
  setGenerationProgress(0, "开始渲染");
  elements.buttonProgress.textContent = "开始渲染";
  updateMath({ persist: false });
  setStatus("准备就绪", "idle");
}

/* ---------- Events ---------- */

const reportError = (error) => { console.error(error); setStatus(error.message, "error"); };

elements.browse.addEventListener("click", (event) => { event.preventDefault(); elements.fileInput.click(); });
elements.example.addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  loadExampleModel().catch(reportError);
});
elements.headerImport.addEventListener("click", () => elements.fileInput.click());
elements.fileInput.addEventListener("change", () => loadFiles(elements.fileInput.files).catch(reportError));

// Accept files dropped anywhere in the window, even after a model has been loaded.
let dragDepth = 0;
const hasFiles = (event) => [...(event.dataTransfer?.types || [])].includes("Files");
window.addEventListener("dragenter", (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  dragDepth += 1;
  document.body.classList.add("file-dragging");
});
window.addEventListener("dragover", (event) => { if (hasFiles(event)) event.preventDefault(); });
window.addEventListener("dragleave", (event) => {
  if (!hasFiles(event)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) document.body.classList.remove("file-dragging");
});
window.addEventListener("drop", (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  dragDepth = 0;
  document.body.classList.remove("file-dragging");
  if (event.dataTransfer.files.length) loadFiles(event.dataTransfer.files).catch(reportError);
});

elements.animation.addEventListener("change", () => selectAnimation(Number(elements.animation.value)));
elements.play.addEventListener("click", () => { isPlaying = !isPlaying; setPlayIcon(); });
elements.timeline.addEventListener("input", () => {
  if (!activeAction || !mixer) return;
  isPlaying = false;
  setPlayIcon();
  const time = (Number(elements.timeline.value) / 1000) * activeAction.getClip().duration;
  mixer.setTime(time);
  elements.timeline.style.setProperty("--timeline-progress", `${Number(elements.timeline.value) / 10}%`);
  elements.timelineTime.value = formatTime(time);
});

function stepAnimation(direction) {
  if (!activeAction || !mixer || isGenerating) return;
  isPlaying = false;
  setPlayIcon();
  const clip = activeAction.getClip();
  const step = clip.duration / Math.max(1, numeric(elements.frames, 1, 64));
  const current = Math.round(activeAction.time / step);
  const time = (((current + direction) % numeric(elements.frames, 1, 64)) + numeric(elements.frames, 1, 64)) % numeric(elements.frames, 1, 64) * step;
  mixer.setTime(time);
}
elements.previousFrame.addEventListener("click", () => stepAnimation(-1));
elements.nextFrame.addEventListener("click", () => stepAnimation(1));
elements.reset.addEventListener("click", resetProject);
elements.focus.addEventListener("click", () => { if (viewMode === "free") focusModel(); else updateExportView(); });
elements.front.addEventListener("click", () => setPreviewDirection(0));
elements.compassDial.addEventListener("click", (event) => setPreviewDirection(previewDirection + (event.shiftKey ? -1 : 1)));
elements.toggleFrame.addEventListener("click", () => {
  showCaptureMask = !showCaptureMask;
  elements.captureFrame.classList.toggle("hidden", !showCaptureMask);
  elements.toggleFrame.classList.toggle("active", showCaptureMask);
  elements.toggleFrame.setAttribute("aria-pressed", String(showCaptureMask));
});
document.querySelectorAll(".view-mode button").forEach((button) => button.addEventListener("click", () => setViewMode(button.dataset.mode)));

function setFrontYaw(value) {
  elements.frontYaw.value = String(Math.round(normalizeYaw(value)));
  previewDirection = 0;
  updateMath();
}
elements.setFront.addEventListener("click", () => {
  if (!modelGroup) { setStatus("请先导入模型", "warning"); return; }
  if (viewMode === "free") {
    const offset = previewCamera.position.clone().sub(controls.target);
    setFrontYaw(THREE.MathUtils.radToDeg(Math.atan2(offset.x, offset.z)));
    setViewMode("export");
  } else {
    setFrontYaw(cameraAzimuth(previewDirection));
  }
  setStatus("已更新正面朝向：第 1 个方向（↓ 下）现在是角色正面", "success");
});
elements.resetFront.addEventListener("click", () => setFrontYaw(0));

elements.form.addEventListener("submit", generateSprites);
elements.download.addEventListener("click", () => zipBlob && downloadBlob(zipBlob, resultNames?.zip || `${sourceName}-sprites.zip`));
elements.downloadSheet.addEventListener("click", () => sheetPngBlob && downloadBlob(sheetPngBlob, resultNames?.sheet || `${sourceName}-sheet.png`));
elements.staleBanner.addEventListener("click", () => elements.form.requestSubmit());
elements.sheetTab.addEventListener("click", () => setOutputPreviewMode("sheet"));
elements.directionsTab.addEventListener("click", () => setOutputPreviewMode("directions"));
document.querySelector(".preview-tabs").addEventListener("keydown", (event) => {
  if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
  const next = event.key === "ArrowRight" && !elements.directionsTab.disabled ? "directions" : "sheet";
  setOutputPreviewMode(next);
  (next === "directions" ? elements.directionsTab : elements.sheetTab).focus();
});
elements.directionPlay.addEventListener("click", () => {
  directionPreviewPlaying = !directionPreviewPlaying;
  elements.directionPlay.querySelector("i").textContent = directionPreviewPlaying ? "❚❚" : "▶";
  elements.directionPlay.querySelector("small").textContent = directionPreviewPlaying ? "同步播放" : "继续播放";
  directionPreviewLastTick = performance.now();
});
elements.dockToggle.addEventListener("click", () => {
  elements.resultPanel.classList.toggle("collapsed");
  const collapsed = elements.resultPanel.classList.contains("collapsed");
  elements.dockToggle.innerHTML = `${collapsed ? "展开" : "收起"} <span>${collapsed ? "⌃" : "⌄"}</span>`;
});
for (const input of [elements.directions, elements.frames, elements.width, elements.height, elements.elevation, elements.margin, elements.frontYaw]) input.addEventListener("input", () => updateMath());
document.querySelectorAll(".segmented button").forEach((button) => button.addEventListener("click", () => { elements.directions.value = button.dataset.value; updateMath(); }));
document.querySelectorAll(".size-presets button").forEach((button) => button.addEventListener("click", () => { elements.width.value = button.dataset.size; elements.height.value = button.dataset.size; updateMath(); }));
document.querySelectorAll(".stepper button").forEach((button) => button.addEventListener("click", () => {
  const input = document.getElementById(button.dataset.for);
  if (input.disabled) return;
  const next = Math.max(Number(input.min), Math.min(Number(input.max), Number(input.value) + Number(button.dataset.step)));
  input.value = String(next); updateMath();
}));
document.querySelectorAll(".bg-option").forEach((button) => button.addEventListener("click", () => {
  selectedBackground = button.dataset.background; syncBackgroundUi(); updateMath();
}));
elements.color.addEventListener("input", () => { selectedBackground = elements.color.value; syncBackgroundUi(); updateMath(); });

document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "o") { event.preventDefault(); elements.fileInput.click(); return; }
  if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); if (!elements.generate.disabled) elements.form.requestSubmit(); return; }
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const target = event.target;
  if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(target.tagName))) return;
  if (event.key === " ") { if (!elements.play.disabled) { event.preventDefault(); elements.play.click(); } }
  else if (event.key === "ArrowLeft") { event.preventDefault(); stepAnimation(-1); }
  else if (event.key === "ArrowRight") { event.preventDefault(); stepAnimation(1); }
  else if (/^[1-9]$/.test(event.key)) setPreviewDirection(Number(event.key) - 1);
  else if (event.key.toLowerCase() === "f") elements.focus.click();
  else if (event.key.toLowerCase() === "v" && !isGenerating) setViewMode(viewMode === "export" ? "free" : "export");
});

restoreSettings();
updateMath({ persist: false });
setViewMode("export");
