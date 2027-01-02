import MapKit
import PhotosUI
import SwiftUI

struct NewReportView: View {
    @Environment(Outbox.self) private var outbox
    @Environment(\.dismiss) private var dismiss
    @AppStorage("person") private var person = ""
    @AppStorage("agency") private var agency = ""

    @State private var draft = Draft.saved()
    @State private var whereabouts = Whereabouts()
    @State private var dictation = Dictation()
    @State private var suggestion: Suggestion?
    @State private var looking = false
    @State private var showingCamera = false
    @State private var showingMeasure = false
    @State private var showingPlace = false
    @State private var confirmingDiscard = false
    @State private var picked: [PhotosPickerItem] = []
    @State private var problem: String?
    @State private var saved = false

    var body: some View {
        NavigationStack {
            Form {
                photos
                if looking || suggestion != nil { offered }
                what
                words
                place
                size
            }
            .navigationTitle("New Report")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel", role: .cancel) { if draft.isEmpty { discard() } else { confirmingDiscard = true } }
                        .confirmationDialog("Keep this report for later?", isPresented: $confirmingDiscard, titleVisibility: .visible) {
                            Button("Keep Draft") { dismiss() }
                            Button("Delete Draft", role: .destructive, action: discard)
                        }
                }
                ToolbarItem(placement: .confirmationAction) { Button("Save", action: save).disabled(draft.missing != nil) }
            }
            .alert("Not Saved", isPresented: .constant(problem != nil), presenting: problem) { _ in Button("OK") { problem = nil } } message: { Text($0) }
        }
        .interactiveDismissDisabled(!draft.isEmpty)
        .sensoryFeedback(.success, trigger: saved)
        .onChange(of: draft) { if !saved { draft.keep() } }
        .onChange(of: whereabouts.place) { _, now in if draft.place?.movedByHand != true, let now { draft.place = now } }
        .onChange(of: picked) { addPicked() }
        .onAppear { whereabouts.start() }
        .onDisappear {
            whereabouts.stop()
            dictation.stop()
        }
        .fullScreenCover(isPresented: $showingCamera) {
            Camera { add($0, facing: whereabouts.facing, fromLibrary: false) }.ignoresSafeArea()
        }
        .fullScreenCover(isPresented: $showingMeasure) { MeasureView { draft.measuredMeters = $0 } }
        .sheet(isPresented: $showingPlace) { PlacePicker(place: $draft.place) }
    }

    // MARK: Sections

    private var photos: some View {
        Section {
            if !draft.photos.isEmpty {
                ScrollView(.horizontal) {
                    HStack {
                        ForEach(Array(draft.photos.enumerated()), id: \.element.id) { index, photo in
                            PhotoThumbnail(url: outbox.photos.url(photo))
                                .accessibilityLabel("Photo \(index + 1)" + (photo.facing.map { ", facing \(Report.direction($0))" } ?? ""))
                                .contextMenu { Button("Remove Photo", systemImage: "trash", role: .destructive) { remove(photo) } }
                                .accessibilityAction(named: "Remove Photo") { remove(photo) }
                        }
                    }
                }
                .scrollIndicators(.hidden)
            }
            if Camera.available {
                Button("Take Photo", systemImage: "camera") { showingCamera = true }
            }
            PhotosPicker(selection: $picked, maxSelectionCount: 10, matching: .images) { Label("Choose from Library", systemImage: "photo.on.rectangle") }
        } footer: {
            Text(draft.photos.isEmpty ? "Take one wide and one close, with something in it for size." : "Touch and hold a photo to remove it.")
        }
    }

    private var offered: some View {
        Section {
            if let suggestion {
                VStack(alignment: .leading, spacing: 4) {
                    if let hazard = suggestion.hazard { Label(hazard.name, systemImage: hazard.symbol).font(.headline) }
                    Text(suggestion.words)
                }
                Button("Use This") { use(suggestion) }
                Button("Ignore") { self.suggestion = nil }
            } else {
                HStack { ProgressView(); Text("Looking at the photo…").foregroundStyle(.secondary) }
            }
        } header: {
            Label("Suggested by your iPhone", systemImage: "apple.intelligence")
        } footer: {
            Text("Worked out on this iPhone. It can be wrong, so check it first.")
        }
    }

    private var what: some View {
        Section("What is it?") {
            Picker("Type", selection: $draft.hazard) {
                Text("Choose").tag(Report.Hazard?.none)
                ForEach(Report.Hazard.allCases) { Label($0.name, systemImage: $0.symbol).tag(Optional($0)) }
            }
            if draft.asksPassable {
                Picker("Can vehicles get through?", selection: $draft.passable) {
                    Text("Choose").tag(Report.Passable?.none)
                    ForEach(Report.Passable.allCases) { Text($0.name).tag(Optional($0)) }
                }
            }
        }
    }

    private var words: some View {
        Section {
            TextField("What do you see?", text: $draft.text, axis: .vertical).lineLimit(3...10)
            if Dictation.available {
                Button(dictation.listening ? "Stop Dictating" : "Dictate", systemImage: dictation.listening ? "stop.circle.fill" : "mic") { dictate() }
                    .symbolEffect(.pulse, isActive: dictation.listening)
            }
        } header: {
            Text("Details")
        } footer: {
            if let problem = dictation.problem { Text(problem) }
        }
    }

    private var place: some View {
        Section {
            if let place = draft.place {
                PlaceMap(place: place).frame(height: 140).listRowInsets(.init()).accessibilityHidden(true)
            }
            Button(draft.place == nil ? "Set on Map" : "Adjust on Map", systemImage: "mappin.and.ellipse") { showingPlace = true }
        } header: {
            Text("Where")
        } footer: {
            Text(placeNote)
        }
    }

    private var size: some View {
        Section("Size") {
            if let meters = draft.measuredMeters {
                LabeledContent("Measured, estimate", value: Length.text(meters))
                Button("Remove Measurement", role: .destructive) { draft.measuredMeters = nil }
            }
            if MeasureView.available {
                Button(draft.measuredMeters == nil ? "Measure with Camera" : "Measure Again", systemImage: "ruler") { showingMeasure = true }
            } else if draft.measuredMeters == nil {
                Text("Write the size in Details. This device can't measure.").foregroundStyle(.secondary)
            }
        }
    }

    private var placeNote: String {
        if draft.place?.movedByHand == true { return "You placed this pin." }
        if let accuracy = draft.place?.accuracy { return "From GPS, within about \(Length.text(accuracy))." }
        return whereabouts.refused ? "Location is off for this app. Set the place on the map, or turn it on in Settings." : "Finding where you are…"
    }

    // MARK: Actions

    private func add(_ jpeg: Data, facing: Double?, fromLibrary: Bool) {
        do {
            let photo = try outbox.photos.save(jpeg, taken: fromLibrary ? nil : .now, facing: facing, fromLibrary: fromLibrary)
            draft.photos.append(photo)
            if draft.photos.count == 1 { look(at: photo) }
        } catch {
            problem = "The iPhone couldn't save that photo. Free up some storage and try again."
        }
    }

    private func addPicked() {
        let items = picked
        guard !items.isEmpty else { return }
        picked = []
        Task {
            for item in items {
                if let data = try? await item.loadTransferable(type: Data.self), let jpeg = UIImage(data: data)?.jpegData(compressionQuality: 0.85) {
                    add(jpeg, facing: nil, fromLibrary: true)
                } else {
                    problem = "One photo couldn't be opened. It may still be in iCloud."
                }
            }
        }
    }

    private func look(at photo: Report.Photo) {
        looking = true
        let url = outbox.photos.url(photo)
        Task {
            let found = await PhotoReader.look(at: url)
            looking = false
            // Nothing is offered for a photo that has since been removed.
            if draft.photos.contains(photo) { suggestion = found }
        }
    }

    private func use(_ offer: Suggestion) {
        draft.hazard = draft.hazard ?? offer.hazard
        draft.text = draft.text.isEmpty ? offer.words : draft.text + "\n" + offer.words
        draft.phoneWords = offer.words
        suggestion = nil
    }

    private func remove(_ photo: Report.Photo) {
        draft.photos.removeAll { $0 == photo }
        outbox.photos.remove(photo)
        if draft.photos.isEmpty { suggestion = nil }
    }

    private func dictate() {
        if dictation.listening { return dictation.stop() }
        let before = draft.text.isEmpty ? "" : draft.text + " "
        Task { await dictation.start { draft.text = before + $0 } }
    }

    private func discard() {
        draft.photos.forEach(outbox.photos.remove)
        saved = true
        Draft.clear()
        dismiss()
    }

    private func save() {
        dictation.stop()
        do {
            try outbox.save(draft.report(person: person.isEmpty ? "Sample Person" : person, agency: agency.isEmpty ? "Sample Agency" : agency, at: .now))
            saved = true
            Draft.clear()
            Task { await outbox.sendWaiting() }
            dismiss()
        } catch {
            problem = "The iPhone couldn't save this report. It's still here. Free up some storage and try again."
        }
    }
}

struct PhotoThumbnail: View {
    let url: URL
    @State private var image: UIImage?
    var body: some View {
        RoundedRectangle(cornerRadius: 12)
            .fill(.quaternary)
            .frame(width: 96, height: 96)
            .overlay { if let image { Image(uiImage: image).resizable().scaledToFill() } }
            .clipShape(.rect(cornerRadius: 12))
            .accessibilityElement()
            .accessibilityAddTraits(.isImage)
            .task(id: url) { image = await UIImage(contentsOfFile: url.path)?.byPreparingThumbnail(ofSize: .init(width: 400, height: 400)) }
    }
}
