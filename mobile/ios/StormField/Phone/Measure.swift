import ARKit
import RealityKit
import SwiftUI

/// Measures between two points through the camera. Phones with a depth sensor do it better, and every result says it is an estimate.
struct MeasureView: View {
    static var available: Bool { ARWorldTrackingConfiguration.isSupported }
    let onDone: (Double) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var ruler = Ruler()

    var body: some View {
        NavigationStack {
            RulerView(ruler: ruler)
                .ignoresSafeArea()
                .overlay {
                    Image(systemName: "plus")
                        .font(.largeTitle.weight(.light))
                        .foregroundStyle(.white)
                        .shadow(radius: 3)
                        .accessibilityHidden(true)
                }
                .safeAreaInset(edge: .bottom) {
                    VStack(spacing: 12) {
                        Text(message).font(.headline).multilineTextAlignment(.center)
                        HStack {
                            if ruler.start != nil { Button("Start Over") { ruler.reset() }.buttonStyle(.glass) }
                            if let meters = ruler.meters {
                                Button("Use This") { onDone(meters); dismiss() }.buttonStyle(.glassProminent)
                            } else {
                                Button(ruler.start == nil ? "Mark Start" : "Mark End") { ruler.mark() }.buttonStyle(.glassProminent)
                            }
                        }
                        .controlSize(.large)
                    }
                    .padding()
                    .glassEffect(in: .rect(cornerRadius: 24))
                    .padding()
                }
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } } }
        }
        .sensoryFeedback(.impact, trigger: ruler.start)
        .sensoryFeedback(.success, trigger: ruler.meters)
    }

    private var message: String {
        if let meters = ruler.meters { return "About \(Length.text(meters))" }
        if ruler.missed { return "No surface found there. Move closer, or aim at the ground." }
        return ruler.start == nil ? "Aim the cross at one side, from a safe spot." : "Aim at the other side."
    }
}

enum Length {
    static func text(_ meters: Double) -> String {
        let feet = Measurement(value: meters, unit: UnitLength.meters).converted(to: .feet)
        return feet.formatted(.measurement(width: .wide, usage: .asProvided, numberFormatStyle: .number.precision(.fractionLength(feet.value < 10 ? 1 : 0))))
    }
}

@Observable
final class Ruler {
    private(set) var start: SIMD3<Float>?
    private(set) var meters: Double?
    private(set) var missed = false
    @ObservationIgnored weak var view: ARView?

    func mark() {
        guard let view, let hit = view.raycast(from: CGPoint(x: view.bounds.midX, y: view.bounds.midY), allowing: .estimatedPlane, alignment: .any).first else {
            missed = true
            return
        }
        missed = false
        let column = hit.worldTransform.columns.3
        let point = SIMD3(column.x, column.y, column.z)
        let anchor = AnchorEntity(world: point)
        anchor.addChild(ModelEntity(mesh: .generateSphere(radius: 0.02), materials: [UnlitMaterial(color: .systemYellow)]))
        view.scene.addAnchor(anchor)
        if let start { meters = Double(simd_distance(start, point)) } else { start = point }
    }
    func reset() {
        start = nil
        meters = nil
        missed = false
        view?.scene.anchors.removeAll()
    }
}

private struct RulerView: UIViewRepresentable {
    let ruler: Ruler
    func makeUIView(context: Context) -> ARView {
        let view = ARView(frame: .zero)
        let setup = ARWorldTrackingConfiguration()
        setup.planeDetection = [.horizontal, .vertical]
        if ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh) { setup.sceneReconstruction = .mesh }
        view.session.run(setup)
        ruler.view = view
        return view
    }
    func updateUIView(_ view: ARView, context: Context) {}
    static func dismantleUIView(_ view: ARView, coordinator: ()) { view.session.pause() }
}
