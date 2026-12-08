use naga::{
    back::{glsl, hlsl},
    front::wgsl,
    valid::{Capabilities, ValidationFlags, Validator},
    ShaderStage,
};

const WGSL_SRC: &str = r#"
struct Uniforms { res: vec2<f32>, time: f32, reflectivity: f32, ior: f32, roughness: f32 };
@group(0) @binding(0) var<uniform> u: Uniforms;
@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let f0 = pow((1.0 - u.ior) / (1.0 + u.ior), 2.0);
    return vec4<f32>(uv * u.reflectivity, f0, 1.0);
}
"#;

fn compile_targets(src: &str) -> Result<(String, String), Box<dyn std::error::Error>> {
    let module = wgsl::parse_str(src)?;
    let info = Validator::new(ValidationFlags::all(), Capabilities::all()).validate(&module)?;

    let mut webgl_out = String::new();
    let glsl_opts = glsl::Options {
        version: glsl::Version::Embedded { version: 300, is_webgl: true },
        ..Default::default()
    };
    let pipe_opts = glsl::PipelineOptions {
        shader_stage: ShaderStage::Fragment,
        entry_point: "fs_main".into(),
        multiview: None,
    };
    glsl::Writer::new(&mut webgl_out, &module, &info, &glsl_opts, &pipe_opts, Default::default())?
        .write()?;

    let mut hlsl_out = String::new();
    let hlsl_opts = hlsl::Options {
        shader_model: hlsl::ShaderModel::V5_1,
        ..Default::default()
    };
    hlsl::Writer::new(&mut hlsl_out, &hlsl_opts).write(&module, &info, None)?;

    Ok((webgl_out, hlsl_out))
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let (webgl, hlsl) = compile_targets(WGSL_SRC)?;
    println!("=== WebGL2 (GLSL ES 3.00) ===\n{webgl}");
    println!("=== DirectX (HLSL SM 5.1) ===\n{hlsl}");
    Ok(())
}
