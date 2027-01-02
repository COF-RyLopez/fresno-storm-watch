import Foundation
import Network
import Observation
import SwiftData

/// Saves on the phone first, then sends when it can.
@Observable
final class Outbox {
    private(set) var online = true
    private(set) var sending = false
    /// For practice: act as if there is no signal.
    var pretendOffline: Bool {
        didSet {
            settings.set(pretendOffline, forKey: "pretendOffline")
            if !pretendOffline { Task { await sendWaiting() } }
        }
    }
    var canSend: Bool { online && !pretendOffline }

    @ObservationIgnored let context: ModelContext
    @ObservationIgnored let photos: PhotoStore
    @ObservationIgnored private let receiver: any Receiver
    @ObservationIgnored private let key: PhoneKey
    @ObservationIgnored private let settings: UserDefaults
    @ObservationIgnored private let monitor = NWPathMonitor()

    init(context: ModelContext, photos: PhotoStore, receiver: any Receiver, key: PhoneKey, settings: UserDefaults = .standard) {
        pretendOffline = settings.bool(forKey: "pretendOffline")
        self.settings = settings
        self.context = context
        self.photos = photos
        self.receiver = receiver
        self.key = key
    }

    /// Runs as long as the app does, and sends whenever a connection comes back.
    func watchConnection() async {
        for await path in monitor {
            online = path.status == .satisfied
            await sendWaiting()
        }
    }

    /// Throws if the phone could not store the report, so the form can stay open with the words still in it.
    func save(_ report: Report) throws {
        let payload = try JSONEncoder.field.encode(report)
        let entry = Entry(report, payload: payload, signature: try key.signature(for: payload))
        context.insert(entry)
        do {
            try context.save()
        } catch {
            context.delete(entry)
            throw error
        }
    }

    func waiting() -> [Entry] {
        let notArrived = FetchDescriptor<Entry>(predicate: #Predicate { $0.arrived == nil }, sortBy: [SortDescriptor(\.recorded)])
        return (try? context.fetch(notArrived)) ?? []
    }

    func sendWaiting() async {
        guard canSend, !sending else { return }
        sending = true
        defer { sending = false }
        // Anything saved while sending is picked up by looking again. Each entry gets three tries a round.
        var tried: [UUID: Int] = [:]
        while canSend, let entry = waiting().first(where: { tried[$0.id, default: 0] < 3 }) {
            tried[entry.id, default: 0] += 1
            entry.tries += 1
            do {
                let files = entry.report?.photos.map(photos.url) ?? []
                try await receiver.receive(id: entry.id, payload: entry.payload, signature: entry.signature, photos: files)
                entry.arrived = .now
            } catch {
                // Still waiting. It stays on the phone and in the count.
            }
            try? context.save()
        }
    }
}
