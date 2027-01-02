import CryptoKit
import Foundation

/// Photos are kept as files, encrypted by the phone until it is first unlocked after a restart.
nonisolated struct PhotoStore: Sendable {
    let folder: URL

    static let standard = PhotoStore(folder: .applicationSupportDirectory.appending(path: "Photos"))

    func url(_ photo: Report.Photo) -> URL { folder.appending(path: photo.fileName) }

    func save(_ jpeg: Data, taken: Date?, facing: Double?, fromLibrary: Bool) throws -> Report.Photo {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let photo = Report.Photo(id: UUID(), taken: taken, facing: facing, fromLibrary: fromLibrary, fingerprint: Self.fingerprint(jpeg))
        try jpeg.write(to: url(photo), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        return photo
    }

    func remove(_ photo: Report.Photo) { try? FileManager.default.removeItem(at: url(photo)) }

    static func fingerprint(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }
}
