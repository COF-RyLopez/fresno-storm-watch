import ActivityKit
import AppIntents
import SwiftUI

/// What the Lock Screen shows while someone is checked in.
nonisolated struct ShiftAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var waiting: Int
    }
    var place: String
    var started: Date
}

/// Where a shortcut, the Action button or the Lock Screen should land in the app.
@Observable
final class Router {
    static let shared = Router()
    var reporting = false
    private init() {}
}

/// Runs from the Action button, Siri, Spotlight, Control Center and the Lock Screen.
struct NewReportIntent: AppIntent {
    static let title: LocalizedStringResource = "New Field Report"
    static let description = IntentDescription("Opens a new report with the camera ready.")
    static let openAppWhenRun = true

    @MainActor func perform() async throws -> some IntentResult {
        Router.shared.reporting = true
        return .result()
    }
}
