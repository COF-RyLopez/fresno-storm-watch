import CryptoKit
import Foundation
import Security

/// A key that stays in this phone's security chip and signs each report. The simulator has no chip, so it uses a throwaway key.
nonisolated struct PhoneKey: Sendable {
    private let sign: @Sendable (Data) throws -> Data
    let publicKey: P256.Signing.PublicKey

    func signature(for data: Data) throws -> Data { try sign(data) }

    static func load() throws -> PhoneKey {
        guard SecureEnclave.isAvailable else { return temporary() }
        let key: SecureEnclave.P256.Signing.PrivateKey
        if let saved = read() {
            key = try .init(dataRepresentation: saved)
        } else {
            key = try .init()
            try write(key.dataRepresentation)
        }
        return PhoneKey(sign: { try key.signature(for: $0).derRepresentation }, publicKey: key.publicKey)
    }

    static func temporary() -> PhoneKey {
        let key = P256.Signing.PrivateKey()
        return PhoneKey(sign: { try key.signature(for: $0).derRepresentation }, publicKey: key.publicKey)
    }

    private static var item: [CFString: Any] { [
        kSecClass: kSecClassGenericPassword, kSecAttrService: "field-report-key", kSecAttrAccount: "this-phone",
    ] }
    private static func read() -> Data? {
        var found: CFTypeRef?
        let query = item.merging([kSecReturnData: true]) { $1 }
        return SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess ? found as? Data : nil
    }
    private static func write(_ data: Data) throws {
        let attributes = item.merging([
            kSecValueData: data, kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]) { $1 }
        let status = SecItemAdd(attributes as CFDictionary, nil)
        guard status == errSecSuccess else { throw NSError(domain: NSOSStatusErrorDomain, code: Int(status)) }
    }
}
