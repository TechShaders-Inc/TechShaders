import os
import re
import time
import shutil
import subprocess
import tempfile
import threading
from pathlib import Path
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
import uvicorn
import webview  # pip install pywebview fastapi uvicorn

app = FastAPI()
WATCH_DIR = Path.cwd()


def fallback_hlsl_to_glsl(hlsl_code: str) -> str:
    """
    Lightweight built-in HLSL -> GLSL ES 3.00 transpiler so previews work
    even if Microsoft DXC / SPIRV-Cross are not installed on macOS.
    """
    # Extract cbuffer fields
    cbuffer_match = re.search(r"cbuffer\s+\w+\s*(?::\s*register\(b0\))?\s*\{(.*?)\};", hlsl_code, re.S)
    uniforms = []
    if cbuffer_match:
        for line in cbuffer_match.group(1).splitlines():
            line = line.strip().rstrip(";")
            if not line or line.startswith("//"):
                continue
            parts = line.split()
            if len(parts) >= 2:
                hlsl_type, name = parts[0], parts[1]
                glsl_type = {
                    "float": "float",
                    "float2": "vec2",
                    "float3": "vec3",
                    "float4": "vec4",
                }.get(hlsl_type, hlsl_type)
                uniforms.append(f"uniform {glsl_type} {name};")

    # Extract PSMain body
    ps_match = re.search(r"float4\s+PSMain\s*\([^)]*\)\s*(?::\s*SV_TARGET)?\s*\{(.*)\}", hlsl_code, re.S)
    body = ps_match.group(1) if ps_match else "return float4(input.uv, 0.5, 1.0);"

    # Map HLSL intrinsics & types to GLSL
    replacements = [
        (r"\bfloat2\b", "vec2"),
        (r"\bfloat3\b", "vec3"),
        (r"\bfloat4\b", "vec4"),
        (r"\blerp\b", "mix"),
        (r"\bfrac\b", "fract"),
        (r"\batan2\b", "atan"),
        (r"\binput\.uv\b", "v_uv"),
        (r"\breturn\s+", "fragColor = "),
    ]
    for pattern, repl in replacements:
        body = re.sub(pattern, repl, body)

    uniform_block = "\n".join(uniforms)
    return f"""#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

{uniform_block}

void main() {{
{body}
}}
"""


def compile_hlsl_to_glsl(hlsl_path: Path) -> dict:
    hlsl_source = hlsl_path.read_text(encoding="utf-8")

    # If native dxc + spirv-cross are available via Homebrew, use them for full HLSL support
    if shutil.which("dxc") and shutil.which("spirv-cross"):
        with tempfile.TemporaryDirectory() as tmp:
            spv_file = Path(tmp) / "shader.spv"
            dxc_res = subprocess.run(
                ["dxc", "-spirv", "-T", "ps_6_0", "-E", "PSMain", str(hlsl_path), "-Fo", str(spv_file)],
                capture_output=True,
                text=True,
            )
            if dxc_res.returncode != 0:
                return {"ok": False, "error": dxc_res.stderr}

            sc_res = subprocess.run(
                ["spirv-cross", "--es", "--version", "300", str(spv_file)],
                capture_output=True,
                text=True,
            )
            if sc_res.returncode != 0:
                return {"ok": False, "error": sc_res.stderr}

            return {"ok": True, "compiler": "dxc + spirv-cross", "glsl": sc_res.stdout}

    # Otherwise use the built-in Python transpiler
    return {
        "ok": True,
        "compiler": "python-builtin-transpiler",
        "glsl": fallback_hlsl_to_glsl(hlsl_source),
    }


@app.get("/")
def index():
    return FileResponse("previewer.html")


@app.get("/api/shaders")
def list_shaders():
    files = sorted([f.name for f in WATCH_DIR.glob("*.hlsl")])
    return {"files": files}


@app.get("/api/shader/{filename}")
def get_compiled_shader(filename: str):
    target = (WATCH_DIR / filename).resolve()
    if not str(target).startswith(str(WATCH_DIR.resolve())) or not target.exists():
        raise HTTPException(status_code=404, detail="Shader file not found")

    result = compile_hlsl_to_glsl(target)
    result["mtime"] = target.stat().st_mtime
    return result


def start_api():
    uvicorn.run(app, host="127.0.0.1", port=8765, log_level="warning")


if __name__ == "__main__":
    threading.Thread(target=start_api, daemon=True).start()
    time.sleep(0.4)
    # Opens a native macOS WKWebView desktop window
    webview.create_window(
        "TechShaders Desktop Previewer",
        "http://127.0.0.1:8765",
        width=1100,
        height=720,
        background_color="#0b0c10",
    )
    webview.start()
