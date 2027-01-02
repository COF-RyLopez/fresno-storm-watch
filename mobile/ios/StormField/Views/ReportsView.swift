import SwiftData
import SwiftUI

struct ReportsView: View {
    @Environment(Outbox.self) private var outbox
    @Environment(Router.self) private var router
    @Query(sort: \Entry.recorded, order: .reverse) private var entries: [Entry]

    var body: some View {
        NavigationStack {
            List(entries) { entry in
                if let report = entry.report {
                    NavigationLink { ReportDetail(entry: entry, report: report) } label: { ReportRow(entry: entry, report: report) }
                }
            }
            .overlay {
                if entries.isEmpty {
                    ContentUnavailableView {
                        Label("No Reports Yet", systemImage: "camera")
                    } description: {
                        Text("Reports you save show up here, even with no signal.")
                    } actions: {
                        Button("New Report") { router.reporting = true }.buttonStyle(.borderedProminent)
                    }
                }
            }
            .refreshable { await outbox.sendWaiting() }
            .navigationTitle("Reports")
            .toolbar { ToolbarItem(placement: .primaryAction) { Button("New Report", systemImage: "plus") { router.reporting = true } } }
        }
    }
}

struct ReportRow: View {
    let entry: Entry
    let report: Report
    var body: some View {
        HStack {
            Label {
                Text(report.title)
                if !report.text.isEmpty { Text(report.text).lineLimit(2) }
                Text(report.recorded, format: .dateTime.weekday().hour().minute())
            } icon: {
                Image(systemName: report.symbol)
            }
            Spacer()
            // The symbol differs as well as the color, so it reads without color.
            Image(systemName: entry.arrived == nil ? "clock.arrow.circlepath" : "checkmark.circle.fill")
                .foregroundStyle(entry.arrived == nil ? .orange : .green)
                .accessibilityLabel(entry.arrived == nil ? "Waiting to send" : "Sent")
        }
        .accessibilityElement(children: .combine)
    }
}

struct ReportDetail: View {
    @Environment(Outbox.self) private var outbox
    let entry: Entry
    let report: Report
    @Query(sort: \Entry.recorded) private var entries: [Entry]
    @State private var correcting = false

    private var corrections: [Report] { entries.compactMap(\.report).filter { $0.kind == .correction && $0.about == report.id } }

    var body: some View {
        List {
            if !report.photos.isEmpty {
                ScrollView(.horizontal) {
                    HStack {
                        ForEach(report.photos) { photo in
                            VStack(alignment: .leading) {
                                PhotoThumbnail(url: outbox.photos.url(photo)).accessibilityLabel("Photo")
                                Text(photo.facing.map { "Facing \(Report.direction($0))" } ?? (photo.fromLibrary ? "From library" : "No direction")).font(.caption)
                            }
                        }
                    }
                }
            }
            if !report.text.isEmpty {
                Section("Details") {
                    Text(report.text)
                    if report.draftedByPhone { Text("Includes words suggested by the iPhone.").font(.footnote).foregroundStyle(.secondary) }
                }
            }
            if !corrections.isEmpty {
                Section("Corrections") {
                    ForEach(corrections) { one in
                        VStack(alignment: .leading) {
                            Text(one.text)
                            Text(one.recorded, format: .dateTime.weekday().hour().minute()).font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                }
            }
            Section {
                if let passable = report.passable { LabeledContent("Vehicles", value: passable.name) }
                if let meters = report.measuredMeters { LabeledContent("Measured, estimate", value: Length.text(meters)) }
                if let place = report.place {
                    PlaceMap(place: place).frame(height: 140).listRowInsets(.init()).accessibilityHidden(true)
                    LabeledContent("Place", value: place.latitude.formatted(.number.precision(.fractionLength(5))) + ", " + place.longitude.formatted(.number.precision(.fractionLength(5))))
                        .textSelection(.enabled)
                }
                LabeledContent("By", value: "\(report.person), \(report.agency)")
                LabeledContent("Recorded", value: report.recorded.formatted(date: .abbreviated, time: .standard))
                LabeledContent("Arrived", value: entry.arrived?.formatted(date: .abbreviated, time: .standard) ?? "Waiting to send")
            } footer: {
                Text("Saved reports can't be changed. Add a correction instead.")
            }
        }
        .navigationTitle(report.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if report.kind == .field { ToolbarItem(placement: .primaryAction) { Button("Correct", systemImage: "pencil") { correcting = true } } }
        }
        .sheet(isPresented: $correcting) { CorrectionView(report: report) }
    }
}

struct CorrectionView: View {
    let report: Report
    @Environment(Outbox.self) private var outbox
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var problem: String?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("What should it say?", text: $text, axis: .vertical).lineLimit(3...10)
                } footer: {
                    Text(problem ?? "The first report stays in the record, with this added to it.")
                }
            }
            .navigationTitle("Correction")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save", action: save).disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func save() {
        do {
            try outbox.save(Report(kind: .correction, recorded: .now, person: report.person, agency: report.agency, text: text, about: report.id))
            Task { await outbox.sendWaiting() }
            dismiss()
        } catch {
            problem = "The iPhone couldn't save this. Free up some storage and try again."
        }
    }
}
