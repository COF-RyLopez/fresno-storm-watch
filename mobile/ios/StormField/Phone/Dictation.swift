import AVFoundation
import Observation
import Speech

/// Turns speech into words on the phone itself. Nothing is recorded or sent, so it works with no signal.
@Observable
final class Dictation {
    private(set) var listening = false
    private(set) var problem: String?
    @ObservationIgnored private let engine = AVAudioEngine()
    @ObservationIgnored private var request: SFSpeechAudioBufferRecognitionRequest?
    @ObservationIgnored private var task: SFSpeechRecognitionTask?

    static var available: Bool { SFSpeechRecognizer()?.supportsOnDeviceRecognition ?? false }

    func start(onWords: @escaping (String) -> Void) async {
        problem = nil
        guard await Self.allowed() else {
            problem = "To dictate, allow the microphone and speech recognition in Settings. You can also type."
            return
        }
        guard let recognizer = SFSpeechRecognizer(), recognizer.supportsOnDeviceRecognition, recognizer.isAvailable else {
            problem = "Dictation isn't ready on this phone. You can type instead."
            return
        }
        do {
            try AVAudioSession.sharedInstance().setCategory(.record, mode: .measurement, options: .duckOthers)
            try AVAudioSession.sharedInstance().setActive(true)
            let request = SFSpeechAudioBufferRecognitionRequest()
            request.requiresOnDeviceRecognition = true
            request.addsPunctuation = true
            request.contextualStrings = ["culvert", "levee", "washout", "debris flow", "Trimmer Springs", "Los Gatos Creek", "Mill Creek", "Panoche"]
            Self.tap(engine.inputNode, into: request)
            engine.prepare()
            try engine.start()
            self.request = request
            listening = true
            task = Self.recognize(request, with: recognizer) { [weak self] words, done in
                if let words { onWords(words) }
                if done { self?.stop() }
            }
        } catch {
            stop()
            problem = "The microphone couldn't start. You can type instead."
        }
    }

    func stop() {
        guard listening || request != nil else { return }
        listening = false
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        request?.endAudio()
        request = nil
        task = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    // These three run off the main thread, so they must not belong to it.
    nonisolated private static func allowed() async -> Bool {
        let speech = await withCheckedContinuation { answer in
            SFSpeechRecognizer.requestAuthorization { answer.resume(returning: $0 == .authorized) }
        }
        guard speech else { return false }
        return await AVAudioApplication.requestRecordPermission()
    }
    nonisolated private static func tap(_ node: AVAudioInputNode, into request: SFSpeechAudioBufferRecognitionRequest) {
        node.installTap(onBus: 0, bufferSize: 1024, format: node.outputFormat(forBus: 0)) { buffer, _ in request.append(buffer) }
    }
    nonisolated private static func recognize(
        _ request: SFSpeechAudioBufferRecognitionRequest, with recognizer: SFSpeechRecognizer,
        update: @escaping @MainActor @Sendable (String?, Bool) -> Void
    ) -> SFSpeechRecognitionTask {
        recognizer.recognitionTask(with: request) { result, error in
            let words = result?.bestTranscription.formattedString
            let done = error != nil || result?.isFinal == true
            Task { @MainActor in update(words, done) }
        }
    }
}
