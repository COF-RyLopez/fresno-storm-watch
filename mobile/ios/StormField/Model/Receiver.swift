import Foundation

/// Whatever takes the reports. The practice version keeps them on this phone; the staff site replaces it later.
nonisolated protocol Receiver: Sendable {
    func receive(id: UUID, payload: Data, signature: Data, photos: [URL]) async throws
}

nonisolated enum SendProblem: Error { case lostAnswer, damagedPhoto }

/// A pretend EOC on this phone. Like a real one on a bad connection, it sometimes saves a report and then the answer
/// gets lost, so the phone sends it again. It must keep one copy.
actor PracticeEOC: Receiver {
    private let folder: URL
    private let losesAnswers: Bool

    init(folder: URL = .applicationSupportDirectory.appending(path: "PracticeEOC"), losesAnswers: Bool = true) {
        self.folder = folder
        self.losesAnswers = losesAnswers
    }

    func receive(id: UUID, payload: Data, signature: Data, photos: [URL]) async throws {
        let place = folder.appending(path: id.uuidString)
        if FileManager.default.fileExists(atPath: place.path) { return }
        let report = try JSONDecoder.field.decode(Report.self, from: payload)
        // Put everything in a side folder and move it in one step, so a half-received report never counts.
        let side = folder.appending(path: "incoming-" + id.uuidString)
        try? FileManager.default.removeItem(at: side)
        try FileManager.default.createDirectory(at: side, withIntermediateDirectories: true)
        try payload.write(to: side.appending(path: "report.json"))
        try signature.write(to: side.appending(path: "signature"))
        for (photo, url) in zip(report.photos, photos) {
            let data = try Data(contentsOf: url)
            guard PhotoStore.fingerprint(data) == photo.fingerprint else { throw SendProblem.damagedPhoto }
            try data.write(to: side.appending(path: photo.fileName))
        }
        try FileManager.default.moveItem(at: side, to: place)
        if losesAnswers, id.uuid.15 % 3 == 0 { throw SendProblem.lostAnswer }
    }

    /// The ids that arrived whole.
    func arrived() -> [UUID] {
        ((try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []).compactMap(UUID.init(uuidString:))
    }
}
