cbuffer TechShadersParams : register(b0)
{
    float2 u_Resolution;
    float  u_Time;
    float  u_Scale;
    float  u_Refraction;
    float  u_Thickness;
    float  u_Fresnel;
    float  u_LightAngle;
    float4 u_Tint;
};

Texture2D    u_BackgroundTex : register(t0);
SamplerState LinearSampler   : register(s0);

struct PSInput
{
    float4 Position : SV_POSITION;
    float2 TexCoord : TEXCOORD0;
};

float sdLens(float2 p, float r)
{
    return length(p) - r;
}

float2 getSdfNormal(float sdf)
{
    float2 grad = float2(ddx(sdf), ddy(sdf));
    return normalize(grad + float2(1e-5, 1e-5));
}

float4 PSMain(PSInput input) : SV_TARGET
{
    float2 screenUv = input.TexCoord;
    float2 fragCoord = screenUv * u_Resolution;
    float2 centeredUv = (fragCoord * 2.0 - u_Resolution) / min(u_Resolution.x, u_Resolution.y);

    float d = sdLens(centeredUv, u_Scale);

    if (d > 0.002)
    {
        return u_BackgroundTex.Sample(LinearSampler, screenUv);
    }

    float edgeFactor = smoothstep(-u_Thickness, 0.0, d);
    float2 normal = getSdfNormal(d);

    // 1. Chromatic Refraction
    float2 refractOffset = normal * pow(edgeFactor, 2.0) * u_Refraction;
    float r = u_BackgroundTex.Sample(LinearSampler, screenUv - refractOffset * 1.05).r;
    float g = u_BackgroundTex.Sample(LinearSampler, screenUv - refractOffset * 1.00).g;
    float b = u_BackgroundTex.Sample(LinearSampler, screenUv - refractOffset * 0.95).b;
    float3 refractedBg = float3(r, g, b) * u_Tint.rgb;

    // 2. Directional Specular Highlight
    float2 lightDir = float2(cos(u_LightAngle), sin(u_LightAngle));
    float spec = pow(max(dot(normal, lightDir), 0.0), 8.0) * edgeFactor;

    // 3. Fresnel Rim
    float fresnel = pow(edgeFactor, 3.0) * u_Fresnel;

    float aa = 1.0 - smoothstep(-0.004, 0.002, d);
    float3 glassColor = refractedBg + float3(spec + fresnel, spec + fresnel, spec + fresnel);
    float3 bgColor = u_BackgroundTex.Sample(LinearSampler, screenUv).rgb;

    return float4(lerp(bgColor, glassColor, aa), 1.0);
}
