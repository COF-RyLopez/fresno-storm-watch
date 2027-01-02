import Foundation
import FoundationModels
import Vision

/// What the phone thinks a photo shows. It is only ever offered; the person decides.
nonisolated struct Suggestion: Equatable, Sendable {
    var hazard: Report.Hazard?
    var words: String
}

@Generable(description: "What a storm field photo shows")
nonisolated struct PhotoFacts {
    @Generable
    enum Subject { case floodedRoad, treeOrDebrisDown, mudOrRockSlide, creekOrLevee, powerLine, buildingOrRoadDamage, unclear }
    var subject: Subject
    @Guide(description: "One plain sentence, under 20 words, naming only what is visible. No causes, depths, distances, places or advice.")
    var sentence: String
}

nonisolated enum PhotoReader {
    /// Reads signs and looks at the photo, all on the phone. Nil when this phone has nothing useful to offer.
    static func look(at url: URL) async -> Suggestion? {
        let signs = await readSigns(in: url)
        var suggestion = await describe(url)
        if let signs {
            let line = "Words in the photo: \(signs)."
            suggestion = Suggestion(hazard: suggestion?.hazard, words: [suggestion?.words, line].compactMap(\.self).joined(separator: " "))
        }
        return suggestion
    }

    private static func describe(_ url: URL) async -> Suggestion? {
        guard #available(iOS 27.0, *), case .available = SystemLanguageModel.default.availability else { return nil }
        let session = LanguageModelSession(instructions: """
            You describe photos for a storm field report. Say only what can be seen. \
            If the photo is blurry, dark or not about storm damage, the subject is unclear.
            """)
        let answer = try? await session.respond(generating: PhotoFacts.self, options: GenerationOptions(samplingMode: .greedy)) {
            "Describe this photo."
            Attachment(imageURL: url)
        }
        guard let facts = answer?.content else { return nil }
        let hazard: Report.Hazard? = switch facts.subject {
        case .floodedRoad: .floodedRoad
        case .treeOrDebrisDown: .treeDown
        case .mudOrRockSlide: .slide
        case .creekOrLevee: .creekLevee
        case .powerLine: .power
        case .buildingOrRoadDamage: .damage
        case .unclear: nil
        }
        return hazard.map { Suggestion(hazard: $0, words: facts.sentence) }
    }

    /// Clear, short text such as a road sign or a mile marker.
    static func readSigns(in url: URL) async -> String? {
        var request = RecognizeTextRequest()
        request.recognitionLevel = .accurate
        let found = (try? await request.perform(on: url)) ?? []
        let lines = found.compactMap { $0.topCandidates(1).first }
            .filter { $0.confidence >= 0.8 && (3...40).contains($0.string.count) && $0.string.count(where: \.isLetter) >= 3 }
            .prefix(3).map(\.string)
        return lines.isEmpty ? nil : lines.joined(separator: ", ")
    }
}
