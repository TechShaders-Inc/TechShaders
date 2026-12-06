using System;
using System.Collections.Generic;
using System.Numerics;

namespace TechShaders.Editor.Templates
{
    public enum PropertyType
    {
        Float,
        Range,
        Color,
        Vector2
    }

    public class ShaderProperty
    {
        public string Name { get; set; }
        public string UniformName { get; set; }
        public PropertyType Type { get; set; }
        public object DefaultValue { get; set; }
        public float Min { get; set; }
        public float Max { get; set; }
    }

    public class ShaderTemplate
    {
        public string Id { get; set; }
        public string DisplayName { get; set; }
        public string Category { get; set; }
        public List<ShaderProperty> Properties { get; set; } = new();
        public string FragmentCode { get; set; }
    }

    public static class BuiltInTemplates
    {
        public static List<ShaderTemplate> GetAll() => new()
        {
            CreateSdfTemplate(),
            CreateGlassReflectionTemplate()
        };

        /// <summary>
        /// Template 1: Smooth Signed Distance Field (SDF) with Glow & Anti-Aliasing
        /// </summary>
        public static ShaderTemplate CreateSdfTemplate()
        {
            return new ShaderTemplate
            {
                Id = "techshaders.sdf.basic",
                DisplayName = "SDF Shape & Rim Glow",
                Category = "Procedural / SDF",
                Properties = new List<ShaderProperty>
                {
                    new() { Name = "Radius", UniformName = "u_Radius", Type = PropertyType.Range, DefaultValue = 0.35f, Min = 0.05f, Max = 0.8f },
                    new() { Name = "Edge Softness", UniformName = "u_Softness", Type = PropertyType.Range, DefaultValue = 0.01f, Min = 0.001f, Max = 0.1f },
                    new() { Name = "Glow Intensity", UniformName = "u_Glow", Type = PropertyType.Range, DefaultValue = 0.15f, Min = 0.0f, Max = 1.0f },
                    new() { Name = "Shape Color", UniformName = "u_Color", Type = PropertyType.Color, DefaultValue = new Vector4(0.25f, 0.65f, 1.0f, 1.0f) }
                },
                FragmentCode = @"
#version 330 core
out vec4 FragColor;

uniform vec2 u_Resolution;
uniform float u_Time;
uniform float u_Radius;
uniform float u_Softness;
uniform float u_Glow;
uniform vec4 u_Color;

// Rounded Box SDF
float sdRoundedBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
    // Normalize UVs (-1 to 1) and correct aspect ratio
    vec2 uv = (gl_FragCoord.xy * 2.0 - u_Resolution.xy) / min(u_Resolution.x, u_Resolution.y);

    // Subtle breathing animation
    float animRadius = u_Radius + sin(u_Time * 2.0) * 0.02;
    float d = sdRoundedBox(uv, vec2(animRadius), 0.08);

    // Crisp anti-aliased fill
    float mask = 1.0 - smoothstep(-u_Softness, u_Softness, d);

    // Exponential outer glow based on distance
    float glow = exp(-abs(d) * 12.0) * u_Glow;

    vec3 finalCol = u_Color.rgb * (mask + glow);
    float alpha = clamp(mask + glow, 0.0, 1.0);

    FragColor = vec4(finalCol, alpha);
}"
            };
        }

        /// <summary>
        /// Template 2: Glass Reflection & Refraction using SDF Surface Gradients
        /// </summary>
        public static ShaderTemplate CreateGlassReflectionTemplate()
        {
            return new ShaderTemplate
            {
                Id = "techshaders.glass.reflection",
                DisplayName = "Glass Reflection & Refraction",
                Category = "Materials / Glass",
                Properties = new List<ShaderProperty>
                {
                    new() { Name = "Glass Scale", UniformName = "u_Scale", Type = PropertyType.Range, DefaultValue = 0.4f, Min = 0.1f, Max = 0.8f },
                    new() { Name = "Refraction Strength", UniformName = "u_Refraction", Type = PropertyType.Range, DefaultValue = 0.15f, Min = 0.0f, Max = 0.5f },
                    new() { Name = "Thickness", UniformName = "u_Thickness", Type = PropertyType.Range, DefaultValue = 0.12f, Min = 0.01f, Max = 0.4f },
                    new() { Name = "Fresnel Rim", UniformName = "u_Fresnel", Type = PropertyType.Range, DefaultValue = 0.6f, Min = 0.0f, Max = 1.5f },
                    new() { Name = "Light Angle", UniformName = "u_LightAngle", Type = PropertyType.Range, DefaultValue = 0.785f, Min = 0.0f, Max = 6.283f },
                    new() { Name = "Tint Color", UniformName = "u_Tint", Type = PropertyType.Color, DefaultValue = new Vector4(0.9f, 0.96f, 1.0f, 1.0f) }
                },
                FragmentCode = @"
#version 330 core
out vec4 FragColor;

uniform vec2 u_Resolution;
uniform float u_Time;
uniform sampler2D u_BackgroundTex;

uniform float u_Scale;
uniform float u_Refraction;
uniform float u_Thickness;
uniform float u_Fresnel;
uniform float u_LightAngle;
uniform vec4 u_Tint;

// 2D Circle/Lens SDF
float sdLens(vec2 p, float r) {
    return length(p) - r;
}

// Compute 2D normal from SDF via screen-space derivatives
vec2 getSdfNormal(float sdf) {
    vec2 grad = vec2(dFdx(sdf), dFdy(sdf));
    return normalize(grad + vec2(1e-5));
}

void main() {
    vec2 screenUv = gl_FragCoord.xy / u_Resolution.xy;
    vec2 centeredUv = (gl_FragCoord.xy * 2.0 - u_Resolution.xy) / min(u_Resolution.x, u_Resolution.y);

    float d = sdLens(centeredUv, u_Scale);

    // Outside the glass shape: render clean background
    if (d > 0.002) {
        FragColor = texture(u_BackgroundTex, screenUv);
        return;
    }

    // Edge factor: 1.0 at the border, 0.0 deep inside
    float edgeFactor = smoothstep(-u_Thickness, 0.0, d);
    vec2 normal = getSdfNormal(d);

    // 1. Chromatic Refraction (slight RGB split at thick edges)
    vec2 refractOffset = normal * pow(edgeFactor, 2.0) * u_Refraction;
    float r = texture(u_BackgroundTex, screenUv - refractOffset * 1.05).r;
    float g = texture(u_BackgroundTex, screenUv - refractOffset * 1.00).g;
    float b = texture(u_BackgroundTex, screenUv - refractOffset * 0.95).b;
    vec3 refractedBg = vec3(r, g, b) * u_Tint.rgb;

    // 2. Specular Directional Reflection Highlight
    vec2 lightDir = vec2(cos(u_LightAngle), sin(u_LightAngle));
    float spec = pow(max(dot(normal, lightDir), 0.0), 8.0) * edgeFactor;

    // 3. Fresnel Rim Reflection
    float fresnel = pow(edgeFactor, 3.0) * u_Fresnel;

    // Anti-aliased edge blend
    float aa = 1.0 - smoothstep(-0.004, 0.002, d);
    vec3 glassColor = refractedBg + vec3(spec + fresnel);
    vec3 bgColor = texture(u_BackgroundTex, screenUv).rgb;

    FragColor = vec4(mix(bgColor, glassColor, aa), 1.0);
}"
            };
        }
    }
}
