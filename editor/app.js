const PRESETS = {
  interference: `#version 300 es
precision highp float;

uniform float u_time;
uniform vec2 u_resolution;
uniform vec2 u_mouse;
uniform float u_frequency;
uniform float u_contrast;

out vec4 fragColor;

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution.xy) / u_resolution.y;
  vec2 m = (u_mouse - 0.5) * 2.0;

  float d1 = length(uv - m * 0.35);
  float d2 = length(uv + m * 0.35);

  float wave = sin(d1 * u_frequency - u_time * 2.4) + cos(d2 * u_frequency + u_time * 1.8);
  float mono = smoothstep(-u_contrast, u_contrast, wave);

  fragColor = vec4(vec3(mono), 1.0);
}`,

  scanline: `#version 300 es
precision highp float;

uniform float u_time;
uniform vec2 u_resolution;
uniform vec2 u_mouse;
uniform float u_frequency;
uniform float u_contrast;

out vec4 fragColor;

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution.xy;
  vec2 grid = abs(fract(uv * u_frequency - 0.5) - 0.5) / fwidth(uv * u_frequency);
  float line = min(grid.x, grid.y);
  float gridMask = 1.0 - min(line, 1.0);

  float pulse = 0.5 + 0.5 * sin(uv.y * 12.0 - u_time * 3.0 + length(uv - u_mouse) * 6.0);
  float val = clamp(gridMask * (0.35 + 0.65 * pulse) * (1.0 + u_contrast), 0.0, 1.0);

  fragColor = vec4(vec3(val), 1.0);
}`,

  voronoi: `#version 300 es
precision highp float;

uniform float u_time;
uniform vec2 u_resolution;
uniform vec2 u_mouse;
uniform float u_frequency;
uniform float u_contrast;

out vec4 fragColor;

vec2 hash2(vec2 p) {
  return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
}

void main() {
  vec2 uv = (gl_FragCoord.xy / u_resolution.y) * (u_frequency * 0.25);
  vec2 n = floor(uv);
  vec2 f = fract(uv);

  float minDist = 1.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash2(n + g);
      o = 0.5 + 0.45 * sin(u_time + 6.2831 * o + u_mouse);
      float d = length(g + o - f);
      minDist = min(minDist, d);
    }
  }

  float edge = smoothstep(0.05, 0.05 + u_contrast * 0.5, minDist);
  fragColor = vec4(vec3(edge), 1.0);
}`
};

const VERTEX_SHADER = `#version 300 es
in vec2 a_position;
void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
}`;

// Application State
const state = {
  playing: true,
  startTime: performance.now(),
  elapsed: 0,
  mouse: [0.5, 0.5],
  uniforms: [
    { name: "u_frequency", value: 24.0, min: 2.0, max: 64.0, step: 0.5 },
    { name: "u_contrast", value: 0.25, min: 0.01, max: 1.0, step: 0.01 }
  ]
};

// DOM Elements
const canvas = document.getElementById("shader-canvas");
const gl = canvas.getContext("webgl2");
const editor = document.getElementById("shader-editor");
const uniformsList = document.getElementById("uniforms-list");
const errorConsole = document.getElementById("error-console");
const compileStatus = document.getElementById("compile-status");
const statusDot = document.getElementById("status-dot");

let program = null;
let quadVAO = null;

function initWebGL() {
  if (!gl) {
    showError("WebGL2 is not supported in this browser.");
    return;
  }

  quadVAO = gl.createVertexArray();
  gl.bindVertexArray(quadVAO);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW
  );

  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
}

function compileShader(type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

function buildProgram(fragSource) {
  if (!gl) return;
  try {
    const vs = compileShader(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl.FRAGMENT_SHADER, fragSource);
    const nextProgram = gl.createProgram();
    gl.attachShader(nextProgram, vs);
    gl.attachShader(nextProgram, fs);
    gl.bindAttribLocation(nextProgram, 0, "a_position");
    gl.linkProgram(nextProgram);

    if (!gl.getProgramParameter(nextProgram, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(nextProgram));
    }

    if (program) gl.deleteProgram(program);
    program = nextProgram;

    errorConsole.classList.add("hidden");
    compileStatus.textContent = "SHADER COMPILED";
    statusDot.classList.remove("err");
  } catch (err) {
    showError(err.message);
  }
}

function showError(msg) {
  errorConsole.textContent = `COMPILE ERROR // ${msg}`;
  errorConsole.classList.remove("hidden");
  compileStatus.textContent = "COMPILE FAILED";
  statusDot.classList.add("err");
}

function renderUniformControls() {
  uniformsList.innerHTML = "";
  state.uniforms.forEach((u, idx) => {
    const item = document.createElement("div");
    item.className = "uniform-item";
    item.innerHTML = `
      <div class="slider-header">
        <span>${u.name}</span>
        <span id="u-val-${idx}">${Number(u.value).toFixed(2)}</span>
      </div>
      <input
        type="range"
        class="slider"
        min="${u.min}"
        max="${u.max}"
        step="${u.step}"
        value="${u.value}"
      />
    `;
    const slider = item.querySelector("input");
    slider.addEventListener("input", (e) => {
      u.value = parseFloat(e.target.value);
      document.getElementById(`u-val-${idx}`).textContent = u.value.toFixed(2);
    });
    uniformsList.appendChild(item);
  });
}

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const w = Math.floor(rect.width * dpr);
  const h = Math.floor(rect.height * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    document.getElementById("hud-res").textContent = `${w} × ${h}`;
  }
}

let frameCount = 0;
let lastFpsUpdate = performance.now();

function renderLoop(now) {
  resizeCanvas();

  if (state.playing) {
    state.elapsed = (now - state.startTime) * 0.001;
  }

  frameCount++;
  if (now - lastFpsUpdate >= 500) {
    const fps = Math.round((frameCount * 1000) / (now - lastFpsUpdate));
    document.getElementById("fps-counter").textContent = `${fps} FPS`;
    frameCount = 0;
    lastFpsUpdate = now;
  }

  document.getElementById("hud-time").textContent = `T: ${state.elapsed.toFixed(2)}s`;

  if (gl && program) {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(program);
    gl.bindVertexArray(quadVAO);

    const locTime = gl.getUniformLocation(program, "u_time");
    const locRes = gl.getUniformLocation(program, "u_resolution");
    const locMouse = gl.getUniformLocation(program, "u_mouse");

    if (locTime) gl.uniform1f(locTime, state.elapsed);
    if (locRes) gl.uniform2f(locRes, canvas.width, canvas.height);
    if (locMouse) gl.uniform2f(locMouse, state.mouse[0], state.mouse[1]);

    state.uniforms.forEach((u) => {
      const loc = gl.getUniformLocation(program, u.name);
      if (loc) gl.uniform1f(loc, u.value);
    });

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  requestAnimationFrame(renderLoop);
}

// Code Generators
function generateExport(type) {
  const name = document.getElementById("comp-name").value.trim() || "TechShaderComponent";
  const glsl = editor.value;

  if (type === "glsl") return glsl;

  if (type === "ts") {
    const props = state.uniforms.map((u) => `  ${u.name}?: number;`).join("\n");
    return `export interface ${name}Props {\n  width?: number | string;\n  height?: number | string;\n${props}\n}\n`;
  }

  const propDefaults = state.uniforms
    .map((u) => `  ${u.name}: ${u.value},`)
    .join("\n");

  return `<script setup lang="ts">
import { onMounted, ref } from 'vue';

export interface ${name}Props {
${state.uniforms.map((u) => `  ${u.name}?: number;`).join("\n")}
}

const props = withDefaults(defineProps<${name}Props>(), {
${propDefaults}
});

const canvasRef = ref<HTMLCanvasElement | null>(null);
const fragmentSource = \`${glsl.replace(/`/g, "\\`")}\`;

onMounted(() => {
  // Initialize WebGL2 pipeline with fragmentSource & props
});
</script>

<template>
  <canvas ref="canvasRef" class="ts-shader-canvas" />
</template>`;
}

// Event Wiring
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const target = btn.dataset.tab;
    document.getElementById("view-creator").classList.toggle("hidden", target !== "creator");
    document.getElementById("view-library").classList.toggle("hidden", target !== "library");
  });
});

document.getElementById("preset-select").addEventListener("change", (e) => {
  editor.value = PRESETS[e.target.value];
  buildProgram(editor.value);
});

editor.addEventListener("input", () => {
  buildProgram(editor.value);
});

canvas.addEventListener("pointermove", (e) => {
  const rect = canvas.getBoundingClientRect();
  const x = (e.clientX - rect.left) / rect.width;
  const y = 1.0 - (e.clientY - rect.top) / rect.height;
  state.mouse = [x, y];
  document.getElementById("hud-mouse").textContent = `PTR: ${x.toFixed(2)}, ${y.toFixed(2)}`;
});

document.getElementById("btn-toggle-play").addEventListener("click", (e) => {
  state.playing = !state.playing;
  if (state.playing) {
    state.startTime = performance.now() - state.elapsed * 1000;
    e.target.textContent = "PAUSE";
  } else {
    e.target.textContent = "PLAY";
  }
});

document.getElementById("btn-reset-time").addEventListener("click", () => {
  state.elapsed = 0;
  state.startTime = performance.now();
});

document.getElementById("btn-add-uniform").addEventListener("click", () => {
  const index = state.uniforms.length + 1;
  const name = `u_param_${index}`;
        state.uniforms.push({ name, value: 0.5, min: 0.0, max: 1.0, step: 0.01 });
renderUniformControls();
});
// Export Modal Controls
const modal = document.getElementById("export-modal");
const modalCode = document.getElementById("modal-code");
const modalTitle = document.getElementById("modal-title");
function openExportModal(type) {
modalTitle.textContent = GENERATED ${type.toUpperCase()} OUTPUT;
modalCode.textContent = generateExport(type);
modal.classList.remove("hidden");
}
document.querySelectorAll("[data-export]").forEach((btn) => {
btn.addEventListener("click", () => openExportModal(btn.dataset.export));
});
document.getElementById("btn-export-bundle").addEventListener("click", () => openExportModal("vue"));
document.getElementById("btn-close-modal").addEventListener("click", () => modal.classList.add("hidden"));
document.getElementById("btn-copy-modal").addEventListener("click", (e) => {
navigator.clipboard.writeText(modalCode.textContent);
e.target.textContent = "COPIED";
setTimeout(() => (e.target.textContent = "COPY TO CLIPBOARD"), 1200);
});
window.addEventListener("keydown", (e) => {
if (e.key === "Escape") modal.classList.add("hidden");
});
// Boot
initWebGL();
editor.value = PRESETS.interference;
renderUniformControls();
buildProgram(editor.value);
requestAnimationFrame(renderLoop);
