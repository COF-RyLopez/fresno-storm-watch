import CryptoKit
import Foundation
import SwiftData
import Testing
import UIKit
@testable import StormField

@MainActor
struct StormFieldTests {
    private func outbox(losesAnswers: Bool = true) throws -> (Outbox, PracticeEOC, PhoneKey, URL) {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        let container = try ModelContainer(for: Entry.self, configurations: .init(isStoredInMemoryOnly: true))
        let eoc = PracticeEOC(folder: folder.appending(path: "eoc"), losesAnswers: losesAnswers), key = PhoneKey.temporary()
        let box = Outbox(context: ModelContext(container), photos: PhotoStore(folder: folder.appending(path: "photos")), receiver: eoc, key: key,
                         settings: try #require(UserDefaults(suiteName: UUID().uuidString)))
        return (box, eoc, key, folder)
    }
    private func report(photos: [Report.Photo] = []) -> Report {
        Report(kind: .field, recorded: .now, person: "Sample Person", agency: "Sample Roads", text: "Water over the road", hazard: .floodedRoad, photos: photos)
    }

    /// The plan's test for this step: 20 reports with photos made with no signal all arrive once, even when answers get lost.
    @Test func twentyReportsWithNoSignalArriveOnce() async throws {
        let (box, eoc, _, folder) = try outbox()
        box.pretendOffline = true
        var ids: Set<UUID> = []
        for number in 0..<20 {
            let photo = try box.photos.save(Data("photo \(number)".utf8), taken: .now, facing: 90, fromLibrary: false)
            var one = report(photos: [photo])
            // Every third id makes the pretend EOC lose its answer, so at least some always do.
            one.id = UUID(uuid: (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, UInt8(number), UInt8(number)))
            try box.save(one)
            ids.insert(one.id)
        }
        await box.sendWaiting()
        #expect(box.waiting().count == 20)
        #expect(await eoc.arrived().isEmpty)

        box.pretendOffline = false
        while !box.waiting().isEmpty { await box.sendWaiting(); try await Task.sleep(for: .milliseconds(10)) }
        let arrived = await eoc.arrived()
        #expect(arrived.count == 20 && Set(arrived) == ids)
        for id in ids {
            let files = try FileManager.default.contentsOfDirectory(atPath: folder.appending(path: "eoc/\(id.uuidString)").path)
            #expect(files.count == 3)
        }
        #expect(try box.context.fetch(FetchDescriptor<Entry>()).contains { $0.tries == 2 })
    }

    @Test func aDamagedPhotoNeverCountsAsArrived() async throws {
        let (box, eoc, _, _) = try outbox(losesAnswers: false)
        box.pretendOffline = true
        let photo = try box.photos.save(Data("first".utf8), taken: .now, facing: nil, fromLibrary: false)
        try Data("changed".utf8).write(to: box.photos.url(photo))
        try box.save(report(photos: [photo]))
        box.pretendOffline = false
        await box.sendWaiting()
        #expect(await eoc.arrived().isEmpty)
        #expect(box.waiting().count == 1)
    }

    @Test func theSignatureCoversWhatWasSaved() throws {
        let (box, _, key, _) = try outbox()
        box.pretendOffline = true
        let one = report()
        try box.save(one)
        let entry = try #require(box.waiting().first), signature = try P256.Signing.ECDSASignature(derRepresentation: entry.signature)
        #expect(key.publicKey.isValidSignature(signature, for: entry.payload))
        #expect(!key.publicKey.isValidSignature(signature, for: entry.payload + Data([0])))
        #expect(entry.report?.id == one.id)
    }

    @Test func aReportNeedsAKindAndSomethingToShow() {
        var draft = Draft()
        #expect(draft.missing != nil)
        draft.hazard = .treeDown
        #expect(draft.missing != nil)
        draft.text = "  \n"
        #expect(draft.missing != nil)
        draft.text = "Oak across both lanes"
        #expect(draft.missing == nil)
        draft.passable = .no
        draft.hazard = .damage
        #expect(draft.report(person: "A", agency: "B", at: .now).passable == nil)
    }

    @Test(arguments: [(0.0, "north"), (359, "north"), (22, "north"), (23, "northeast"), (90, "east"), (181, "south"), (315, "northwest")])
    func directions(degrees: Double, name: String) { #expect(Report.direction(degrees) == name) }

    @Test func signsInAPhotoAreReadOnThePhone() async throws {
        let picture = UIGraphicsImageRenderer(size: .init(width: 1200, height: 600)).image { canvas in
            UIColor.white.setFill()
            canvas.fill(.init(x: 0, y: 0, width: 1200, height: 600))
            ("ROAD CLOSED" as NSString).draw(at: .init(x: 120, y: 220), withAttributes: [.font: UIFont.boldSystemFont(ofSize: 130)])
        }
        let url = URL.temporaryDirectory.appending(path: UUID().uuidString + ".jpg")
        try #require(picture.jpegData(compressionQuality: 0.9)).write(to: url)
        #expect(await PhotoReader.readSigns(in: url)?.contains("ROAD CLOSED") == true)
    }
}
