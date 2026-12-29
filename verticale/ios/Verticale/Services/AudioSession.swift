import AVFAudio

/// Game audio: mixes with the player's own music and is silenced by the ring/silent switch. The page asks WebKit for the same thing
/// (navigator.audioSession.type = 'ambient' in native.js), since WebKit manages the session of the sound it plays.
@MainActor
enum AudioSession {
    static func configure() {
        do { try AVAudioSession.sharedInstance().setCategory(.ambient, mode: .default) } catch {
            Log.app.error("Audio session: \(error.localizedDescription, privacy: .public)")
        }
    }

    /// Reports the start (true) and the end (false) of interruptions: phone call, alarm, Siri…
    static func observeInterruptions(_ handler: @escaping @MainActor @Sendable (Bool) -> Void) {
        _ = NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { note in
            guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt else { return }
            let began = raw == AVAudioSession.InterruptionType.began.rawValue
            MainActor.assumeIsolated { handler(began) }
        }
    }
}
