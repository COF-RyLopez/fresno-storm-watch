import Foundation

/// The report being written. It is kept on the phone as it changes, so a call, a crash or a dead battery loses nothing.
nonisolated struct Draft: Codable, Equatable, Sendable {
    var id = UUID()
    var hazard: Report.Hazard?
    var passable: Report.Passable?
    var text = ""
    var place: Report.Place?
    var photos: [Report.Photo] = []
    var measuredMeters: Double?
    var phoneWords: String?

    /// A report needs to say what it is, and needs a photo or a few words.
    var missing: String? {
        if hazard == nil { return "Choose what it is." }
        if photos.isEmpty && text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "Add a photo or a few words." }
        return nil
    }
    var isEmpty: Bool { hazard == nil && text.isEmpty && photos.isEmpty && measuredMeters == nil }
    var asksPassable: Bool { [.floodedRoad, .treeDown, .slide, .power].contains(hazard) }

    func report(person: String, agency: String, at time: Date) -> Report {
        Report(id: id, kind: .field, recorded: time, person: person, agency: agency,
               text: text.trimmingCharacters(in: .whitespacesAndNewlines), hazard: hazard, passable: asksPassable ? passable : nil,
               place: place, photos: photos, measuredMeters: measuredMeters,
               draftedByPhone: phoneWords.map { text.contains($0) } ?? false)
    }

    private static let file = URL.applicationSupportDirectory.appending(path: "draft.json")
    static func saved() -> Draft {
        (try? Data(contentsOf: file)).flatMap { try? JSONDecoder.field.decode(Draft.self, from: $0) } ?? Draft()
    }
    func keep() {
        try? FileManager.default.createDirectory(at: .applicationSupportDirectory, withIntermediateDirectories: true)
        try? JSONEncoder.field.encode(self).write(to: Self.file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
    static func clear() { try? FileManager.default.removeItem(at: file) }
}
