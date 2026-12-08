<script>
  import { onMount } from 'svelte';

  let canvas;
  let frameCount = 0;
  let gl, prog, pingPong = [], quadVao;
  let params = {
    reflectivity: 0.95,
    ior: 1.55,
    roughness: 0.08,
    bounces: 4,
    aperture: 0.015,
    lightIntensity: 2.8,
    orbitX: 0.25,
    orbitY: 0.35
  };

  let dragging = false;
  let lastMouse = { x: 0, y: 0 };

  const VERT_SRC = `#version 300 es
  in vec2 a_pos;
  out vec2 v_uv;
  void main() {
    v_uv = a_pos * 0.5 + 0.5;
    gl_Position = vec4(a_pos, 0.0, 1.0);
  }`;

  const TRACE_FRAG_SRC = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  out vec4 fragColor;

  uniform sampler2D u_prevFrame;
  uniform vec2 u_res;
  uniform float u_frame;
  uniform float u_reflectivity;
  uniform float u_ior;
  uniform float u_roughness;
  uniform int u_bounces;
  uniform float u_aperture;
  uniform float u_lightIntensity;
  uniform vec2 u_orbit;

  uint seed;
  uint hash(uint x) {
    x += (x << 10u); x ^= (x >> 6u);
    x += (x << 3u);  x ^= (x >> 11u);
    x += (x << 15u);
    return x;
  }
  float rand() {
    seed = hash(seed);
    return float(seed) / 4294967295.0;
  }
  vec3 randomUnitVector() {
    float z = rand() * 2.0 - 1.0;
    float a = rand() * 6.2831853;
    float r = sqrt(max(0.0, 1.0 - z * z));
    return vec3(r * cos(a), r * sin(a), z);
  }
  vec3 randomCosineHemisphere(vec3 n) {
    return normalize(n + randomUnitVector() * 0.999);
  }

  float sdSphere(vec3 p, float r) { return length(p) - r; }
  float sdBox(vec3 p, vec3 b) {
    vec3 q = abs(p) - b;
    return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
  }

  vec2 map(vec3 p) {
    float dMain = sdSphere(p - vec3(0.0, 0.15, 0.0), 0.78);
    float dOrb1 = sdSphere(p - vec3(-1.15, -0.15, 0.55), 0.45);
    float dOrb2 = sdBox(p - vec3(1.15, -0.22, -0.35), vec3(0.36));
    float dFloor = p.y + 0.62;
    vec2 res = vec2(dMain, 1.0);
    if (dOrb1 < res.x) res = vec2(dOrb1, 2.0);
    if (dOrb2 < res.x) res = vec2(dOrb2, 3.0);
    if (dFloor < res.x) res = vec2(dFloor, 4.0);
    return res;
  }

  vec3 calcNormal(vec3 p) {
    vec2 e = vec2(0.0008, 0.0);
    return normalize(vec3(
      map(p + e.xyy).x - map(p - e.xyy).x,
      map(p + e.yxy).x - map(p - e.yxy).x,
      map(p + e.yyx).x - map(p - e.yyx).x
    ));
  }

  vec3 skyRadiance(vec3 rd) {
    float t = clamp(rd.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 sky = mix(vec3(0.03, 0.04, 0.06), vec3(0.45, 0.62, 0.88), pow(t, 2.0));
    vec3 sunDir = normalize(vec3(0.65, 0.75, -0.45));
    float sun = smoothstep(0.992, 0.998, dot(rd, sunDir));
    return sky + vec3(1.0, 0.94, 0.84) * sun * u_lightIntensity * 6.0;
  }

  float schlick(float cosTheta, float ior) {
    float f0 = pow((1.0 - ior) / (1.0 + ior), 2.0);
    return f0 + (1.0 - f0) * pow(1.0 - cosTheta, 5.0);
  }

  vec3 pathTrace(vec3 ro, vec3 rd) {
    vec3 radiance = vec3(0.0);
    vec3 throughput = vec3(1.0);

    for (int b = 0; b < 6; b++) {
      if (b >= u_bounces) break;
      float t = 0.005, mat = 0.0;
      for (int i = 0; i < 80; i++) {
        vec2 h = map(ro + rd * t);
        if (h.x < 0.0008) { mat = h.y; break; }
        t += h.x;
        if (t > 22.0) break;
      }
      if (mat == 0.0) {
        radiance += throughput * skyRadiance(rd);
        break;
      }

      vec3 p = ro + rd * t;
      vec3 n = calcNormal(p);
      vec3 albedo = vec3(0.8);
      float localRough = u_roughness;
      float metallic = 0.0;

      if (mat == 1.0) { albedo = vec3(0.92, 0.95, 1.0); metallic = 1.0; }
      else if (mat == 2.0) { albedo = vec3(0.95, 0.35, 0.22); localRough = 0.22; }
      else if (mat == 3.0) { albedo = vec3(0.22, 0.85, 0.68); localRough = 0.14; }
      else {
        float checker = mod(floor(p.x * 2.0) + floor(p.z * 2.0), 2.0);
        albedo = mix(vec3(0.06), vec3(0.24), checker);
        localRough = mix(0.04, 0.32, checker);
      }

      float fres = clamp(schlick(max(dot(-rd, n), 0.0), u_ior) * u_reflectivity, 0.0, 1.0);
      bool isSpecular = (metallic > 0.5) || (rand() < fres);

      ro = p + n * 0.003;
      if (isSpecular) {
        vec3 refl = reflect(rd, n);
        rd = normalize(mix(refl, randomCosineHemisphere(n), localRough * localRough));
        throughput *= mix(vec3(1.0), albedo, metallic);
      } else {
        rd = randomCosineHemisphere(n);
        throughput *= albedo;
      }
    }
    return radiance;
  }

  void main() {
    uvec2 pix = uvec2(gl_FragCoord.xy);
    seed = pix.x * 1973u + pix.y * 9277u + uint(u_frame) * 26699u + 1u;

    vec2 jitter = (vec2(rand(), rand()) - 0.5) / u_res;
    vec2 uv = ((v_uv + jitter) * 2.0 - 1.0) * vec2(u_res.x / u_res.y, 1.0);

    float cx = sin(u_orbit.x) * 3.1;
    float cz = -cos(u_orbit.x) * 3.1;
    vec3 ro = vec3(cx, 0.55 + u_orbit.y * 1.6, cz);
    vec3 target = vec3(0.0, 0.05, 0.0);
    vec3 fwd = normalize(target - ro);
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
    vec3 up = cross(fwd, right);
    vec3 rd = normalize(fwd * 1.55 + right * uv.x + up * uv.y);

    vec3 focalPt = ro + rd * 2.8;
    vec2 lens = (vec2(rand(), rand()) * 2.0 - 1.0) * u_aperture;
    ro += right * lens.x + up * lens.y;
    rd = normalize(focalPt - ro);

    vec3 sampleCol = pathTrace(ro, rd);
    vec3 prevCol = texture(u_prevFrame, v_uv).rgb;
    float weight = 1.0 / (u_frame + 1.0);
    fragColor = vec4(mix(prevCol, sampleCol, weight), 1.0);
  }`;

  const DISPLAY_FRAG_SRC = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  out vec4 fragColor;
  uniform sampler2D u_tex;
  void main() {
    vec3 col = texture(u_tex, v_uv).rgb;
    col = col / (col + vec3(1.0));
    fragColor = vec4(pow(col, vec3(0.4545)), 1.0);
  }`;

  function resetAccumulation() {
    frameCount = 0;
  }

  function handlePointerMove(e) {
    if (!dragging) return;
    params.orbitX += (e.clientX - lastMouse.x) * 0.008;
    params.orbitY = Math.max(-0.2, Math.min(0.95, params.orbitY + (e.clientY - lastMouse.y) * 0.006));
    lastMouse = { x: e.clientX, y: e.clientY };
    resetAccumulation();
  }

  onMount(() => {
    gl = canvas.getContext('webgl2');
    gl.getExtension('EXT_color_buffer_float');

    const buildProg = (fs) => {
      const p = gl.createProgram();
      const add = (t, s) => {
        const sh = gl.createShader(t);
        gl.shaderSource(sh, s);
        gl.compileShader(sh);
        gl.attachShader(p, sh);
      };
      add(gl.VERTEX_SHADER, VERT_SRC);
      add(gl.FRAGMENT_SHADER, fs);
      gl.linkProgram(p);
      return p;
    };

    prog = { trace: buildProg(TRACE_FRAG_SRC), display: buildProg(DISPLAY_FRAG_SRC) };
    quadVao = gl.createVertexArray();
    gl.bindVertexArray(quadVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    for (let i = 0; i < 2; i++) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, canvas.width, canvas.height, 0, gl.RGBA, gl.HALF_FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      pingPong.push({ tex, fbo });
    }

    let raf;
    const loop = () => {
      const read = pingPong[frameCount % 2];
      const write = pingPong[(frameCount + 1) % 2];

      gl.bindFramebuffer(gl.FRAMEBUFFER, write.fbo);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(prog.trace);
      gl.bindTexture(gl.TEXTURE_2D, read.tex);
      gl.uniform2f(gl.getUniformLocation(prog.trace, 'u_res'), canvas.width, canvas.height);
      gl.uniform1f(gl.getUniformLocation(prog.trace, 'u_frame'), frameCount);
      gl.uniform1f(gl.getUniformLocation(prog.trace, 'u_reflectivity'), params.reflectivity);
      gl.uniform1f(gl.getUniformLocation(prog.trace, 'u_ior'), params.ior);
      gl.uniform1f(gl.getUniformLocation(prog.trace, 'u_roughness'), params.roughness);
      gl.uniform1i(gl.getUniformLocation(prog.trace, 'u_bounces'), params.bounces);
      gl.uniform1f(gl.getUniformLocation(prog.trace, 'u_aperture'), params.aperture);
      gl.uniform1f(gl.getUniformLocation(prog.trace, 'u_lightIntensity'), params.lightIntensity);
      gl.uniform2f(gl.getUniformLocation(prog.trace, 'u_orbit'), params.orbitX, params.orbitY);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.useProgram(prog.display);
      gl.bindTexture(gl.TEXTURE_2D, write.tex);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      frameCount += 1;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  });
</script>

<div class="ts-shell">
  <header>
    <span>TECHSHADERS // RTX_PATH_REFLECTOR</span>
    <span>SPP: {frameCount}</span>
  </header>
  <canvas bind:this={canvas} width={720} height={405} on:pointerdown={(e) => { dragging = true; lastMouse = { x: e.clientX, y: e.clientY }; }} on:pointermove={handlePointerMove} on:pointerup={() => (dragging = false)} />
  <div class="controls">
    <label>REFLECTIVITY ({params.reflectivity.toFixed(2)})<input type="range" min="0" max="1" step="0.01" bind:value={params.reflectivity} on:input={resetAccumulation} /></label>
    <label>IOR ({params.ior.toFixed(2)})<input type="range" min="1" max="2.5" step="0.01" bind:value={params.ior} on:input={resetAccumulation} /></label>
    <label>ROUGHNESS ({params.roughness.toFixed(2)})<input type="range" min="0" max="0.6" step="0.01" bind:value={params.roughness} on:input={resetAccumulation} /></label>
    RTX BOUNCES ({params.bounces})
DOF APERTURE ({params.aperture.toFixed(3)})
SUN INTENSITY ({params.lightIntensity.toFixed(1)})
.ts-shell { background: #09090b; color: #e4e4e7; font-family: monospace; padding: 14px; border: 1px solid #27272a; max-width: 748px; }
header { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 10px; color: #a1a1aa; }
canvas { width: 100%; display: block; border: 1px solid #27272a; cursor: grab; }
.controls { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 12px; font-size: 11px; }
    label { display: flex; flex-direction: column; gap: 4px; }
