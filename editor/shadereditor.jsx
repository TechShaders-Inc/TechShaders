import React, { useState, useEffect, useRef } from 'react';

const DEFAULT_FRAGMENT_SHADER = `precision mediump float;

uniform vec2 u_resolution;
uniform float u_time;
uniform vec2 u_mouse;

void main() {
    // Normalize pixel coordinates (from 0 to 1)
    vec2 uv = gl_FragCoord.xy / u_resolution.xy;
    vec2 mouse = u_mouse / u_resolution.xy;

    // Animated color gradient reacting to time and cursor
    vec3 col = 0.5 + 0.5 * cos(u_time + uv.xyx + vec3(0.0, 2.0, 4.0));
    float dist = distance(uv, mouse);
    col += smoothstep(0.25, 0.0, dist) * 0.4;

    gl_FragColor = vec4(col, 1.0);
}`;

const VERTEX_SHADER = `
attribute vec2 a_position;
void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

export default function ShaderEditor() {
  const [code, setCode] = useState(DEFAULT_FRAGMENT_SHADER);
  const [error, setError] = useState(null);
  const canvasRef = useRef(null);
  const mouseRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl');
    if (!gl) {
      setError('WebGL is not supported in your browser.');
      return;
    }

    // Helper to compile individual shaders
    const compileShader = (source, type) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const info = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        throw new Error(info);
      }
      return shader;
    };

    let program;
    try {
      const vert = compileShader(VERTEX_SHADER, gl.VERTEX_SHADER);
      const frag = compileShader(code, gl.FRAGMENT_SHADER);

      program = gl.createProgram();
      gl.attachShader(program, vert);
      gl.attachShader(program, frag);
      gl.linkProgram(program);

      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(program));
      }

      setError(null);
    } catch (err) {
      setError(err.message);
      return; // Keep previous frame or halt rendering until syntax is fixed
    }

    // Create a full-screen quad (two triangles covering clip space)
    const positionBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([
        -1.0, -1.0,
         1.0, -1.0,
        -1.0,  1.0,
        -1.0,  1.0,
         1.0, -1.0,
         1.0,  1.0,
      ]),
      gl.STATIC_DRAW
    );

    const posLoc = gl.getAttribLocation(program, 'a_position');
    const resLoc = gl.getUniformLocation(program, 'u_resolution');
    const timeLoc = gl.getUniformLocation(program, 'u_time');
    const mouseLoc = gl.getUniformLocation(program, 'u_mouse');

    let animationFrameId;
    const startTime = performance.now();

    const render = (now) => {
      // Match canvas internal resolution to display size
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(program);

      gl.enableVertexAttribArray(posLoc);
      gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

      // Update uniforms
      gl.uniform2f(resLoc, canvas.width, canvas.height);
      gl.uniform1f(timeLoc, (now - startTime) * 0.001);
      gl.uniform2f(mouseLoc, mouseRef.current.x, mouseRef.current.y);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
      animationFrameId = requestAnimationFrame(render);
    };

    animationFrameId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animationFrameId);
      if (program) gl.deleteProgram(program);
    };
  }, [code]);

  const handleMouseMove = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    mouseRef.current = {
      x: e.clientX - rect.left,
      y: rect.height - (e.clientY - rect.top), // Flip Y for WebGL coordinates
    };
  };

  return (
    <div style={styles.container}>
      {/* Left Pane: GLSL Code Editor */}
      <div style={styles.editorPane}>
        <div style={styles.header}>
          <span>Fragment Shader (GLSL)</span>
          <button style={styles.resetBtn} onClick={() => setCode(DEFAULT_FRAGMENT_SHADER)}>
            Reset
          </button>
        </div>
        <textarea
          value={code}
          onChange={(e) => setCode(e.target.value)}
          spellCheck={false}
          style={styles.textarea}
        />
        {error && <pre style={styles.errorBox}>{error}</pre>}
      </div>

      {/* Right Pane: Live WebGL Canvas */}
      <div style={styles.previewPane}>
        <canvas
          ref={canvasRef}
          onMouseMove={handleMouseMove}
          style={styles.canvas}
        />
      </div>
    </div>
  );
}

const styles = {
  container: {
    display: 'flex',
    height: '100vh',
    width: '100%',
    backgroundColor: '#121212',
    color: '#e0e0e0',
    fontFamily: 'monospace',
  },
  editorPane: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    borderRight: '1px solid #2d2d2d',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '10px 16px',
    backgroundColor: '#1e1e1e',
    borderBottom: '1px solid #2d2d2d',
    fontSize: '14px',
    fontWeight: 'bold',
  },
  resetBtn: {
    backgroundColor: '#333',
    color: '#fff',
    border: 'none',
    padding: '4px 10px',
    borderRadius: '4px',
    cursor: 'pointer',
  },
  textarea: {
    flex: 1,
    backgroundColor: '#181818',
    color: '#d4d4d4',
    border: 'none',
    padding: '16px',
    fontSize: '14px',
    lineHeight: '1.5',
    resize: 'none',
    outline: 'none',
    fontFamily: 'inherit',
  },
  errorBox: {
    margin: 0,
    padding: '12px 16px',
    backgroundColor: '#3b1219',
    color: '#ff8080',
    borderTop: '1px solid #7a1c2b',
    fontSize: '13px',
    whiteSpace: 'pre-wrap',
    maxHeight: '150px',
    overflowY: 'auto',
  },
  previewPane: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#000',
  },
  canvas: {
    width: '100%',
    height: '100%',
    display: 'block',
  },
};
            
