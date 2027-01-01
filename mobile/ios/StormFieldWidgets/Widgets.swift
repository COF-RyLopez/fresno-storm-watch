import ActivityKit
import SwiftUI
import WidgetKit

@main
struct FieldWidgets: WidgetBundle {
    var body: some Widget {
        NewReportControl()
        ShiftActivity()
    }
}

/// A button for Control Center, the Lock Screen and the Action button.
struct NewReportControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "field.stormwatch.new-report") {
            ControlWidgetButton(action: NewReportIntent()) {
                Label("New Field Report", systemImage: "camera.badge.ellipsis")
            }
        }
        .displayName("New Field Report")
        .description("Start a report with the camera ready.")
    }
}

struct ShiftActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: ShiftAttributes.self) { context in
            HStack {
                VStack(alignment: .leading) {
                    Text("Checked in at \(context.attributes.place)").font(.headline)
                    WaitingLabel(waiting: context.state.waiting).font(.subheadline)
                }
                Spacer()
                Text(context.attributes.started, style: .timer)
                    .font(.title3.monospacedDigit())
                    .multilineTextAlignment(.trailing)
                    .frame(maxWidth: 90)
                    .accessibilityLabel("Time on shift")
            }
            .padding()
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label(context.attributes.place, systemImage: "person.badge.clock")
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(context.attributes.started, style: .timer).monospacedDigit().frame(maxWidth: 80)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    HStack {
                        WaitingLabel(waiting: context.state.waiting)
                        Spacer()
                        Button("New Report", intent: NewReportIntent())
                    }
                }
            } compactLeading: {
                Image(systemName: "person.badge.clock").accessibilityLabel("Checked in")
            } compactTrailing: {
                Text(context.attributes.started, style: .timer).monospacedDigit().frame(maxWidth: 50)
            } minimal: {
                Image(systemName: "person.badge.clock").accessibilityLabel("Checked in")
            }
        }
    }
}

struct WaitingLabel: View {
    let waiting: Int
    var body: some View {
        if waiting == 0 {
            Label("All reports sent", systemImage: "checkmark.circle")
        } else {
            Label("^[\(waiting) report](inflect: true) waiting to send", systemImage: "clock.arrow.circlepath")
        }
    }
}
