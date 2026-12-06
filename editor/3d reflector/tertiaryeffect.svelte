<script>
  import { onMount } from 'svelte';

  const TEMPLATES = {
    sdf: {
      id: 'techshaders.sdf.basic',
      name: 'SDF Shape & Rim Glow',
      properties: [
        { name: 'Radius', uniform: 'u_Radius', type: 'range', value: 0.35, min: 0.05, max: 0.8, step: 0.01 },
        { name: 'Edge Softness', uniform: 'u_Softness', type: 'range', value: 0.01, min: 0.001, max: 0.1, step: 0.001 },
        { name: 'Glow Intensity', uniform: 'u_Glow', type: 'range', value: 0.15, min: 0.0, max: 1.0, step: 0.01 },
        { name: 'Shape Color', uniform: 'u_Color', type: 'color', value: '#40a6ff' }
      ],
      hlsl: `cbuffer TechShadersParams : register(b0) {
    float2 u_Resolution;
    float  u_Time;
    float  u_Radius;
    float  u_Softness;
    float  u_Glow;
    float4 u_Color;
};

float sdRoundedBox(float2 p, float2 b, float r) {
    float2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float4 PSMain(float4 pos : SV_POSITION, float2 uvIn : TEXCOORD0) : SV_TARGET {
    float2 uv = (uvIn * u_Resolution * 2.0 - u_Resolution) / min(u_Resolution.x, u_Resolution.y);
    float d = sdRoundedBox(uv, float2(u_Radius + sin(u_Time * 2.0) * 0.02, u_Radius), 0.08);
    float mask = 1.0 - smoothstep(-u_Softness, u_Softness, d);
    float glow = exp(-abs(d) * 12.0) * u_Glow;
    return float4(u_Color.rgb * (mask + glow), saturate(mask + glow));
}`,
      glsl: `#version 300 es
precision highp float;
out vec4 FragColor;
uniform vec2 u_Resolution;
uniform float u_Time;
uniform float u_Radius;
uniform float u_Softness;
uniform float u_Glow;
uniform vec4 u_Color;

float sdRoundedBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
    vec2 uv = (gl_FragCoord.xy * 2.0 - u_Resolution.xy) / min(u_Resolution.x, u_Resolution.y);
    float animR = u_Radius + sin(u_Time * 2.0) * 0.02;
    float d = sdRoundedBox(uv, vec2(animR), 0.08);
    float mask = 1.0 - smoothstep(-u_Softness, u_Softness, d);
    float glow = exp(-abs(d) * 12.0) * u_Glow;
    FragColor = vec4(u_Color.rgb * (mask + glow), clamp(mask + glow, 0.0, 1.0));
}`
    },
    glass: {
      id: 'techshaders.glass.reflection',
      name: 'Glass Reflection & Refraction',
      properties: [
        { name: 'Glass Scale', uniform: 'u_Scale', type: 'range', value: 0.42, min: 0.1, max: 0.8, step: 0.01 },
        { name: 'Refraction Strength', uniform: 'u_Refraction', type: 'range', value: 0.15, min: 0.0, max: 0.5, step: 0.01 },
        { name: 'Thickness', uniform: 'u_Thickness', type: 'range', value: 0.14, min: 0.01, max: 0.4, step: 0.01 },
        { name: 'Fresnel Rim', uniform: 'u_Fresnel', type: 'range', value: 0.65, min: 0.0, max: 1.5, step: 0.05 },
        { name: 'Light Angle', uniform: 'u_LightAngle', type: 'range', value: 0.785, min: 0.0, max: 6.283, step: 0.05 },
        { name: 'Tint Color', uniform: 'u_Tint', type: 'color', value: '#e6f5ff' }
      ],
      hlsl: `cbuffer TechShadersParams : register(b0) {
    float2 u_Resolution;
    float  u_Time;
    float  u_Scale;
    float  u_Refraction;
    float  u_Thickness;
    float  u_Fresnel;
    float  u_LightAngle;
    float4 u_Tint;
};

Texture2D u_BackgroundTex : register(t0);
SamplerState LinearSampler : register(s0);

float2 getSdfNormal(float sdf) {
    return normalize(float2(ddx(sdf), ddy(sdf)) + float2(1e-5, 1e-5));
}

float4 PSMain(float4 pos : SV_POSITION, float2 screenUv : TEXCOORD0) : SV_TARGET {
    float2 uv = (screenUv * u_Resolution * 2.0 - u_Resolution) / min(u_Resolution.x, u_Resolution.y);
    float d = length(uv) - u_Scale;
    if (d > 0.002) return u_BackgroundTex.Sample(LinearSampler, screenUv);

    float edge = smoothstep(-u_Thickness, 0.0, d);
    float2 n = getSdfNormal(d);
    float2 off = n * pow(edge, 2.0) * u_Refraction;

    float3 refracted = float3(
        u_BackgroundTex.Sample(LinearSampler, screenUv - off * 1.05).r,
        u_BackgroundTex.Sample(LinearSampler, screenUv - off * 1.00).g,
        u_BackgroundTex.Sample(LinearSampler, screenUv - off * 0.95).b
    ) * u_Tint.rgb;

    float2 lightDir = float2(cos(u_LightAngle), sin(u_LightAngle));
    float spec = pow(max(dot(n, lightDir), 0.0), 8.0) * edge;
    float fresnel = pow(edge, 3.0) * u_Fresnel;

    float aa = 1.0 - smoothstep(-0.004, 0.002, d);
    float3 bg = u_BackgroundTex.Sample(LinearSampler, screenUv).rgb;
    return float4(lerp(bg, refracted + (spec + fresnel), aa), 1.0);
}`,
      glsl: `#version 300 es
precision highp float;
out vec4 FragColor;
uniform vec2 u_Resolution;
uniform float u_Time;
uniform float u_Scale;
uniform float u_Refraction;
uniform float u_Thickness;
uniform float u_Fresnel;
uniform float u_LightAngle;
uniform vec4 u_Tint;

// Procedural backdrop so glass refraction is visible without external images
vec3 sampleBackdrop(vec2 uv) {
    vec2 grid = abs(fract(uv * 10.0 - 0.5) - 0.5) / fwidth(uv * 10.0);
    float line = min(grid.x, grid.y);
    float gridMask = 1.0 - min(line, 1.0);
    vec3 grad = mix(vec3(0.08, 0.11, 0.18), vec3(0.22, 0.45, 0.85), uv.y + sin(uv.x * 3.0 + u_Time) * 0.2);
    return mix(grad, vec3(0.95), gridMask * 0.35);
}

vec2 getSdfNormal(float sdf) {
    return normalize(vec2(dFdx(sdf), dFdy(sdf)) + vec2(1e-5));
}

void main() {
    vec2 screenUv = gl_FragCoord.xy / u_Resolution.xy;
    vec2 uv = (gl_FragCoord.xy * 2.0 - u_Resolution.xy) / min(u_Resolution.x, u_Resolution.y);
    float d = length(uv) - u_Scale;

    if (d > 0.002) {
        FragColor = vec4(sampleBackdrop(screenUv), 1.0);
        return;
    }

    float edge = smoothstep(-u_Thickness, 0.0, d);
    vec2 n = getSdfNormal(d);
    vec2 off = n * pow(edge, 2.0) * u_Refraction;

    vec3 refracted = vec3(
        sampleBackdrop(screenUv - off * 1.05).r,
        sampleBackdrop(screenUv - off * 1.00).g,
        sampleBackdrop(screenUv - off * 0.95).b
    ) * u_Tint.rgb;

    vec2 lightDir = vec2(cos(u_LightAngle), sin(u_LightAngle));
    float spec = pow(max(dot(n, lightDir), 0.0), 8.0) * edge;
    float fresnel = pow(edge, 3.0) * u_Fresnel;

    float aa = 1.0 - smoothstep(-0.004, 0.002, d);
    FragColor = vec4(mix(sampleBackdrop(screenUv), refracted + vec3(spec + fresnel), aa), 1.0);
}`
    }
  };

  let activeKey = $state('glass');
  let props = $state(structuredClone(TEMPLATES.glass.properties));
  let copied = $state(false);
  let canvasEl;

  function selectTemplate(key) {
    activeKey = key;
    props = structuredClone(TEMPLATES[key].properties);
  }

  function hexToRgba(hex) {
    const num = parseInt(hex.replace('#', ''), 16);
    return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255, 1.0];
  }

  function copyHlsl() {
    navigator.clipboard.writeText(TEMPLATES[activeKey].hlsl);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }

  onMount(() => {
    const gl = canvasEl.getContext('webgl2');
    if (!gl) return;

    const vsSrc = `#version 300 es
      in vec2 a_Pos;
      void main() { gl_Position = vec4(a_Pos, 0.0, 1.0); }`;

    let program = null;
    let currentCompiledKey = '';

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    function compile(fragSrc) {
      if (program) gl.deleteProgram(program);
      const vs = gl.createShader(gl.VERTEX_SHADER);
      gl.shaderSource(vs, vsSrc);
      gl.compileShader(vs);

      const fs = gl.createShader(gl.FRAGMENT_SHADER);
      gl.shaderSource(fs, fragSrc);
      gl.compileShader(fs);

      program = gl.createProgram();
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      gl.useProgram(program);

      const loc = gl.getAttribLocation(program, 'a_Pos');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    }

    let raf;
    const start = performance.now();

    function render(now) {
      if (currentCompiledKey !== activeKey) {
        compile(TEMPLATES[activeKey].glsl);
        currentCompiledKey = activeKey;
      }

      gl.viewport(0, 0, canvasEl.width, canvasEl.height);
      gl.clearColor(0.05, 0.05, 0.07, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.uniform2f(gl.getUniformLocation(program, 'u_Resolution'), canvasEl.width, canvasEl.height);
      gl.uniform1f(gl.getUniformLocation(program, 'u_Time'), (now - start) * 0.001);

      for (const p of props) {
        const loc = gl.getUniformLocation(program, p.uniform);
        if (!loc) continue;
        if (p.type === 'range') gl.uniform1f(loc, p.value);
        if (p.type === 'color') gl.uniform4fv(loc, hexToRgba(p.value));
      }

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      raf = requestAnimationFrame(render);
    }

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  });
</script>

<div class="editor-shell">
  <aside class="inspector">
    <header>
      <span class="badge">TechShaders</span>
      <h2>Shader Templates</h2>
    </header>

    <div class="tabs">
      <button class:active={activeKey === 'sdf'} onclick={() => selectTemplate('sdf')}>SDF Shape</button>
      <button class:active={activeKey === 'glass'} onclick={() => selectTemplate('glass')}>Glass Reflection</button>
    </div>

    <div class="controls">
      {#each props as prop}
        <label class="control-row">
          <div class="label-head">
            <span>{prop.name}</span>
            <code>{prop.type === 'range' ? prop.value.toFixed(2) : prop.value}</code>
          </div>
          {#if prop.type === 'range'}
            <input type="range" min={prop.min} max={prop.max} step={prop.step} bind:value={prop.value} />
          {:else if prop.type === 'color'}
            <input type="color" bind:value={prop.value} />
          {/if}
        </label>
      {/each}
    </div>
  </aside>

  <main class="workspace">
    <div class="viewport">

border-radius: 8px;
border: 1px solid #1f2430;
overflow: hidden;
}
.code-header {
display: flex;
justify-content: space-between;
align-items: center;
padding: 0.5rem 0.85rem;
background: #181c27;
font-size: 0.78rem;
color: #9ca3af;
}
.code-header button {
background: #262c3d;
border: none;
color: #e4e7ec;
padding: 0.3rem 0.65rem;
border-radius: 4px;
cursor: pointer;
font-size: 0.75rem;
}
pre {
margin: 0;
padding: 0.85rem;
font-size: 0.78rem;
overflow-x: auto;
color: #cbd5e1;
line-height: 1.45;
}

