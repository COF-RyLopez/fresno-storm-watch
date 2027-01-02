import SwiftData
import SwiftUI

struct HomeView: View {
    @Environment(Outbox.self) private var outbox
    @Environment(Router.self) private var router
    @Query(filter: #Predicate<Entry> { $0.arrived == nil }) private var waiting: [Entry]

    var body: some View {
        @Bindable var router = router
        TabView {
            Tab("Today", systemImage: "sun.horizon") { TodayView() }
            Tab("Reports", systemImage: "list.bullet.rectangle") { ReportsView() }
            Tab("Map", systemImage: "map") { ReportsMap() }
        }
        .sheet(isPresented: $router.reporting) { NewReportView() }
        .task(id: waiting.count) { await LockScreen.update(waiting: waiting.count) }
    }
}

struct TodayView: View {
    @Environment(Outbox.self) private var outbox
    @Environment(Router.self) private var router
    @Query(sort: \Entry.recorded, order: .reverse) private var entries: [Entry]
    @State private var checkingIn = false
    @State private var checkingOut = false
    @State private var problem: String?

    private var shift: Report? {
        guard let last = entries.lazy.compactMap(\.report).first(where: { [.checkIn, .checkOut].contains($0.kind) }), last.kind == .checkIn else { return nil }
        return last
    }
    private var waiting: Int { entries.count { $0.arrived == nil } }

    var body: some View {
        @Bindable var outbox = outbox
        NavigationStack {
            List {
                Section {
                    Button { router.reporting = true } label: {
                        Label("New Report", systemImage: "camera.fill").labelStyle(.titleAndIcon).foregroundStyle(.white).frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.extraLarge)
                    .listRowInsets(.init())
                    .listRowBackground(Color.clear)
                } footer: {
                    Text("If someone is in danger, call 911 or use your radio first.").foregroundStyle(Color.primary)
                }

                Section("Shift") {
                    if let shift {
                        LabeledContent {
                            Text(shift.recorded, style: .timer).monospacedDigit()
                        } label: {
                            Text(shift.text)
                            Text("\(shift.person), \(shift.agency)")
                        }
                        Button("Check Out") { checkingOut = true }
                            .confirmationDialog("Check out of \(shift.text)?", isPresented: $checkingOut, titleVisibility: .visible) {
                                Button("Check Out") { checkOut(shift) }
                            }
                    } else {
                        Button("Check In", systemImage: "person.badge.plus") { checkingIn = true }
                    }
                }

                Section {
                    SendStatus(waiting: waiting)
                    if waiting > 0 {
                        Button("Send Now") { Task { await outbox.sendWaiting() } }.disabled(outbox.sending || !outbox.canSend)
                    }
                    Toggle("Pretend there's no signal", isOn: $outbox.pretendOffline)
                } header: {
                    Text("Sending")
                } footer: {
                    Text("This is a practice app. Reports go to a pretend EOC on this iPhone and nowhere else. Use made-up names.")
                }
            }
            .navigationTitle("Storm Field")
            .sheet(isPresented: $checkingIn) { CheckInView() }
            .alert("Not Saved", isPresented: .constant(problem != nil), presenting: problem) { _ in Button("OK") { problem = nil } } message: { Text($0) }
        }
    }

    private func checkOut(_ shift: Report) {
        do {
            try outbox.save(Report(kind: .checkOut, recorded: .now, person: shift.person, agency: shift.agency, text: shift.text, about: shift.id))
            Task {
                await LockScreen.end()
                await outbox.sendWaiting()
            }
        } catch {
            problem = "The iPhone couldn't save your check-out. Free up some storage and try again."
        }
    }
}

struct SendStatus: View {
    @Environment(Outbox.self) private var outbox
    let waiting: Int
    var body: some View {
        if waiting == 0 {
            Label("Everything is sent", systemImage: "checkmark.circle.fill").foregroundStyle(.primary, .green)
        } else {
            Label {
                Text("^[\(waiting) report](inflect: true) waiting")
                Text(outbox.sending ? "Sending…" : outbox.canSend ? "Ready to send" : "Saved here. Sends when there's a signal.")
            } icon: {
                Image(systemName: "clock.arrow.circlepath").foregroundStyle(.orange)
            }
        }
    }
}

struct CheckInView: View {
    @Environment(Outbox.self) private var outbox
    @Environment(\.dismiss) private var dismiss
    @AppStorage("person") private var person = ""
    @AppStorage("agency") private var agency = ""
    @State private var place = ""
    @State private var problem: String?

    private var ready: Bool { [person, agency, place].allSatisfy { !$0.trimmingCharacters(in: .whitespaces).isEmpty } }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    LabeledContent("Name") { TextField("Name", text: $person, prompt: Text("Sample Person")) }
                    LabeledContent("Agency") { TextField("Agency", text: $agency, prompt: Text("Sample Roads")) }
                    LabeledContent("Working at") { TextField("Working at", text: $place, prompt: Text("Trimmer Springs Road")) }
                } footer: {
                    Text(problem ?? "Use a made-up name for practice.")
                }
                .textInputAutocapitalization(.words)
                .multilineTextAlignment(.trailing)
            }
            .navigationTitle("Check In")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Check In", action: checkIn).disabled(!ready) }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func checkIn() {
        let report = Report(kind: .checkIn, recorded: .now, person: person, agency: agency, text: place.trimmingCharacters(in: .whitespaces))
        do {
            try outbox.save(report)
            LockScreen.show(place: report.text, started: report.recorded, waiting: outbox.waiting().count)
            Task { await outbox.sendWaiting() }
            dismiss()
        } catch {
            problem = "The iPhone couldn't save this. Free up some storage and try again."
        }
    }
}
