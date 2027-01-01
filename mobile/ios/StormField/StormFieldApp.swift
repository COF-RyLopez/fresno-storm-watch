import ActivityKit
import AppIntents
import SwiftData
import SwiftUI

@main
struct StormFieldApp: App {
    private let container: ModelContainer
    @State private var outbox: Outbox

    init() {
        do {
            container = try ModelContainer(for: Entry.self)
            _outbox = State(initialValue: Outbox(context: container.mainContext, photos: .standard, receiver: PracticeEOC(), key: try .load()))
        } catch {
            fatalError("The phone could not open its report storage: \(error)")
        }
    }

    var body: some Scene {
        WindowGroup {
            HomeView()
                .environment(outbox)
                .environment(Router.shared)
                .task { await outbox.watchConnection() }
        }
        .modelContainer(container)
    }
}

/// Makes the new report available to Siri, Spotlight and the Action button without any setup.
struct FieldShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: NewReportIntent(), phrases: ["New report in \(.applicationName)", "Start a \(.applicationName) report"],
                    shortTitle: "New Report", systemImageName: "camera.badge.ellipsis")
    }
}

/// Keeps the Lock Screen in step with the shift.
enum LockScreen {
    static func show(place: String, started: Date, waiting: Int) {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        _ = try? Activity.request(attributes: ShiftAttributes(place: place, started: started),
                                  content: .init(state: .init(waiting: waiting), staleDate: nil))
    }
    static func update(waiting: Int) async {
        for shift in Activity<ShiftAttributes>.activities { await shift.update(.init(state: .init(waiting: waiting), staleDate: nil)) }
    }
    static func end() async {
        for shift in Activity<ShiftAttributes>.activities { await shift.end(nil, dismissalPolicy: .immediate) }
    }
}
