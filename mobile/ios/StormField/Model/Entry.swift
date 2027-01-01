import Foundation
import SwiftData

/// A saved report and whether it has arrived. `payload` is the exact bytes that were signed, so it is never rewritten.
@Model
final class Entry {
    @Attribute(.unique) private(set) var id: UUID
    private(set) var recorded: Date
    private(set) var payload: Data
    private(set) var signature: Data
    var arrived: Date?
    var tries = 0

    init(_ report: Report, payload: Data, signature: Data) {
        id = report.id
        recorded = report.recorded
        self.payload = payload
        self.signature = signature
    }

    var report: Report? { try? JSONDecoder.field.decode(Report.self, from: payload) }
}

nonisolated extension JSONEncoder {
    static var field: JSONEncoder {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .millisecondsSince1970
        encoder.outputFormatting = .sortedKeys
        return encoder
    }
}
nonisolated extension JSONDecoder {
    static var field: JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .millisecondsSince1970
        return decoder
    }
}
