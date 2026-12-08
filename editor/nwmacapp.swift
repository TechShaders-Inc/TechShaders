import Foundation
import Metal
import MetalKit
import SwiftUI

public struct ShaderUniforms {
    public var time: Float
    public var resolution: SIMD2<Float>
    public var intensity: Float
    public var monochromeMix: Float

    public init(time: Float = 0.0, resolution: SIMD2<Float> = SIMD2<Float>(800, 600), intensity: Float = 1.0, monochromeMix: Float = 1.0) {
        self.time = time
        self.resolution = resolution
        self.intensity = intensity
        self.monochromeMix = monochromeMix
    }
}

public struct TechShaderComponent: Identifiable, Codable {
    public let id: UUID
    public var name: String
    public var metalSource: String
    public var fragmentEntry: String
    public var vertexEntry: String

    public init(id: UUID = UUID(), name: String, metalSource: String, vertexEntry: String = "techVertex", fragmentEntry: String = "techFragment") {
        self.id = id
        self.name = name
        self.metalSource = metalSource
        self.vertexEntry = vertexEntry
        self.fragmentEntry = fragmentEntry
    }
}

public enum TechShaderError: Error, LocalizedError {
    case deviceUnavailable
    case libraryCompilationFailed(String)
    case missingShaderFunction(String)
    case pipelineCreationFailed(String)

    public var errorDescription: String? {
        switch self {
        case .deviceUnavailable: return "Metal GPU device is unavailable."
        case .libraryCompilationFailed(let msg): return "Compilation failed: \(msg)"
        case .missingShaderFunction(let fn): return "Missing function: \(fn)"
        case .pipelineCreationFailed(let msg): return "Pipeline failed: \(msg)"
        }
    }
}

public final class TechShaderEngine {
    public let device: MTLDevice
    public let commandQueue: MTLCommandQueue
    private var pipelineCache: [UUID: MTLRenderPipelineState] = [:]

    public init() throws {
        guard let metalDevice = MTLCreateSystemDefaultDevice(),
              let queue = metalDevice.makeCommandQueue() else {
            throw TechShaderError.deviceUnavailable
        }
        self.device = metalDevice
        self.commandQueue = queue
    }

    public func compile(component: TechShaderComponent, pixelFormat: MTLPixelFormat = .bgra8Unorm) throws -> MTLRenderPipelineState {
        if let cached = pipelineCache[component.id] {
            return cached
        }
        let library: MTLLibrary
        do {
            library = try device.makeLibrary(source: component.metalSource, options: nil)
        } catch {
            throw TechShaderError.libraryCompilationFailed(error.localizedDescription)
        }
        guard let vertexFunc = library.makeFunction(name: component.vertexEntry) else {
            throw TechShaderError.missingShaderFunction(component.vertexEntry)
        }
        guard let fragmentFunc = library.makeFunction(name: component.fragmentEntry) else {
            throw TechShaderError.missingShaderFunction(component.fragmentEntry)
        }
        let descriptor = MTLRenderPipelineDescriptor()
        descriptor.label = component.name
        descriptor.vertexFunction = vertexFunc
        descriptor.fragmentFunction = fragmentFunc
        descriptor.colorAttachments[0].pixelFormat = pixelFormat

        do {
            let state = try device.makeRenderPipelineState(descriptor: descriptor)
            pipelineCache[component.id] = state
            return state
        } catch {
            throw TechShaderError.pipelineCreationFailed(error.localizedDescription)
        }
    }

    public func invalidateCache(for id: UUID) {
        pipelineCache.removeValue(forKey: id)
    }

    public func clearCache() {
        pipelineCache.removeAll()
    }
}

public final class TechShaderRenderer: NSObject, MTKViewDelegate {
    private let engine: TechShaderEngine
    private var component: TechShaderComponent
    private var pipelineState: MTLRenderPipelineState?
    private var uniforms = ShaderUniforms()
    private var startTime = CFAbsoluteTimeGetCurrent()
    public var intensity: Float = 1.0
    public var monochromeMix: Float = 1.0

    public init(engine: TechShaderEngine, component: TechShaderComponent) {
        self.engine = engine
        self.component = component
        super.init()
        self.pipelineState = try? engine.compile(component: component)
    }

    public func updateComponent(_ newComponent: TechShaderComponent) {
        self.component = newComponent
        engine.invalidateCache(for: newComponent.id)
        self.pipelineState = try? engine.compile(component: newComponent)
    }

    public func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {
        uniforms.resolution = SIMD2<Float>(Float(size.width), Float(size.height))
    }

    public func draw(in view: MTKView) {
        guard let drawable = view.currentDrawable,
              let descriptor = view.currentRenderPassDescriptor,
              let pipeline = pipelineState,
              let commandBuffer = engine.commandQueue.makeCommandBuffer(),
              let encoder = commandBuffer.makeRenderCommandEncoder(descriptor: descriptor) else {
            return
        }

        uniforms.time = Float(CFAbsoluteTimeGetCurrent() - startTime)
        uniforms.intensity = intensity
        uniforms.monochromeMix = monochromeMix

        encoder.setRenderPipelineState(pipeline)
        encoder.setFragmentBytes(&uniforms, length: MemoryLayout<ShaderUniforms>.stride, index: 0)
        encoder.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
        encoder.endEncoding()

        commandBuffer.present(drawable)
        commandBuffer.commit()
    }
}

public struct TechShaderPresets {
    public static let monochromeGrid = TechShaderComponent(
        name: "Monochrome Tech Grid",
        metalSource: """
        #include <metal_stdlib>
        using namespace metal;
        struct Uniforms { float time; float2 resolution; float intensity; float monochromeMix; };
        struct VertexOut { float4 position [[position]]; float2 uv; };
        vertex VertexOut techVertex(uint vid [[vertex_id]]) {
            float2 pos[4] = { {-1.0, -1.0}, {1.0, -1.0}, {-1.0, 1.0}, {1.0, 1.0} };
            VertexOut out;
            out.position = float4(pos[vid], 0.0, 1.0);
            out.uv = pos[vid] * 0.5 + 0.5;
            return out;
        }
        fragment float4 techFragment(VertexOut in [[stage_in]], constant Uniforms &u [[buffer(0)]]) {
            float2 grid = abs(fract(in.uv * 16.0 - 0.5) - 0.5) / fwidth(in.uv * 16.0);
            float line = min(grid.x, grid.y);
            float pulse = 0.5 + 0.5 * sin(u.time * 2.0 + in.uv.x * 6.28);
            float shade = (1.0 - min(line, 1.0)) * u.intensity * pulse;
            float3 baseColor = mix(float3(0.1, 0.8, 0.9), float3(shade), u.monochromeMix);
            return float4(baseColor * shade, 1.0);
        }
        """
    )
}
