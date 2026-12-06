cbuffer TechShadersParams : register(b0)
{
    float2 u_Resolution;
    float  u_Time;
    float  u_Radius;
    float  u_Softness;
    float  u_Glow;
    float4 u_Color;
};

struct PSInput
{
    float4 Position : SV_POSITION;
    float2 TexCoord : TEXCOORD0;
};

float sdRoundedBox(float2 p, float2 b, float r)
{
    float2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float4 PSMain(PSInput input) : SV_TARGET
{
    float2 fragCoord = input.TexCoord * u_Resolution;
    float2 uv = (fragCoord * 2.0 - u_Resolution) / min(u_Resolution.x, u_Resolution.y);

    float animRadius = u_Radius + sin(u_Time * 2.0) * 0.02;
    float d = sdRoundedBox(uv, float2(animRadius, animRadius), 0.08);

    float mask = 1.0 - smoothstep(-u_Softness, u_Softness, d);
    float glow = exp(-abs(d) * 12.0) * u_Glow;

    float3 finalCol = u_Color.rgb * (mask + glow);
    float alpha = saturate(mask + glow);

    return float4(finalCol, alpha);
}
