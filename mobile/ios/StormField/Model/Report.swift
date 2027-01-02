import Foundation

/// One entry in the event record. It never changes once saved: a correction is a new entry that points at the old one.
/// The same rules are written out for the Android app in mobile/REPORT-RULES.md.
nonisolated struct Report: Codable, Identifiable, Hashable, Sendable {
    enum Kind: String, Codable, Sendable { case checkIn, checkOut, field, correction }

    enum Hazard: String, Codable, CaseIterable, Identifiable, Sendable {
        case floodedRoad, treeDown, slide, creekLevee, power, damage, other
        var id: Self { self }
        var name: String {
            switch self {
            case .floodedRoad: "Flooded road"
            case .treeDown: "Tree or debris"
            case .slide: "Mud or rock slide"
            case .creekLevee: "Creek or levee"
            case .power: "Power line"
            case .damage: "Damage"
            case .other: "Something else"
            }
        }
        var symbol: String {
            switch self {
            case .floodedRoad: "road.lanes"
            case .treeDown: "tree"
            case .slide: "mountain.2"
            case .creekLevee: "water.waves"
            case .power: "bolt"
            case .damage: "house.lodge"
            case .other: "ellipsis.circle"
            }
        }
    }

    enum Passable: String, Codable, CaseIterable, Identifiable, Sendable {
        case yes, no, unsure
        var id: Self { self }
        var name: String {
            switch self {
            case .yes: "Passable"
            case .no: "Blocked"
            case .unsure: "Not sure"
            }
        }
    }

    struct Place: Codable, Hashable, Sendable {
        var latitude: Double
        var longitude: Double
        /// Metres either way. Nil when the person placed the pin by hand.
        var accuracy: Double?
        var movedByHand = false
    }

    struct Photo: Codable, Hashable, Identifiable, Sendable {
        var id: UUID
        var taken: Date?
        /// Where the camera pointed, in degrees from true north. Only for photos taken in the app.
        var facing: Double?
        var fromLibrary: Bool
        /// SHA-256 of the saved file, so a later change shows.
        var fingerprint: String
        var fileName: String { id.uuidString + ".jpg" }
    }

    var id = UUID()
    var kind: Kind
    var recorded: Date
    var person: String
    var agency: String
    var text = ""
    var hazard: Hazard?
    var passable: Passable?
    var place: Place?
    var photos: [Photo] = []
    var measuredMeters: Double?
    /// The check-in this check-out closes, or the report this correction is about.
    var about: UUID?
    /// True when the phone drafted the words and the person kept any of them.
    var draftedByPhone = false
}

nonisolated extension Report {
    static let compass = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"]
    static func direction(_ degrees: Double) -> String {
        compass[Int((degrees.truncatingRemainder(dividingBy: 360) + 382.5) / 45) % 8]
    }

    var title: String {
        switch kind {
        case .checkIn: "Checked in"
        case .checkOut: "Checked out"
        case .correction: "Correction"
        case .field: hazard?.name ?? "Report"
        }
    }
    var symbol: String {
        switch kind {
        case .checkIn: "person.badge.plus"
        case .checkOut: "person.badge.minus"
        case .correction: "pencil"
        case .field: hazard?.symbol ?? "doc.text"
        }
    }
}
