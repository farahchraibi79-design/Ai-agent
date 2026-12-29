import CoreHaptics
import UIKit

/// Vibration. Taps for events (landing, gate, medal) and one continuous "edge" vibration that follows the pressure of the ski edge on the snow.
@MainActor
final class Haptics {
    static let isSupported = CHHapticEngine.capabilitiesForHardware().supportsHaptics

    private var engine: CHHapticEngine?
    private var edgePlayer: (any CHHapticAdvancedPatternPlayer)?
    private var lastEdge = 0.0
    private var watchdog: Timer?
    private var isSuspended = false

    // MARK: Engine

    /// Starting the engine takes tens of milliseconds: do it before the first tap is needed.
    func warmUp() {
        guard !isSuspended else { return }
        _ = runningEngine()
    }

    private func runningEngine() -> CHHapticEngine? {
        guard Self.isSupported else { return nil }
        if let engine { return engine }
        do {
            let engine = try CHHapticEngine()
            engine.playsHapticsOnly = true                      // no audio session involved, lower latency
            engine.isAutoShutdownEnabled = true
            // Both handlers are called on a private thread.
            engine.stoppedHandler = { @Sendable [weak self] _ in Task { @MainActor [weak self] in self?.discardEngine() } }
            engine.resetHandler = { @Sendable [weak self] in Task { @MainActor [weak self] in self?.discardEngine() } }
            try engine.start()
            self.engine = engine
            return engine
        } catch {
            Log.app.error("Haptic engine: \(error.localizedDescription, privacy: .public)")
            return nil
        }
    }

    /// The next tap or edge update creates a new engine.
    private func discardEngine() {
        watchdog?.invalidate()
        watchdog = nil
        edgePlayer = nil
        engine = nil
    }

    func suspend() {
        isSuspended = true
        stopEdge()
        engine?.stop(completionHandler: nil)
        discardEngine()
    }

    func resume() {
        isSuspended = false
    }

    // MARK: Taps

    func play(_ kind: String, intensity: Double) {
        guard !isSuspended, intensity > 0.01 else { return }
        let strength = Float(min(intensity, 1))
        guard let engine = runningEngine() else { return playFallback(kind, intensity: strength) }
        do {
            let pattern = try CHHapticPattern(events: Self.events(kind, strength), parameters: [])
            try engine.makePlayer(with: pattern).start(atTime: CHHapticTimeImmediate)
        } catch {
            discardEngine()                                     // stopped behind our back; the next one starts afresh
        }
    }

    private static func events(_ kind: String, _ strength: Float) -> [CHHapticEvent] {
        func tap(_ intensity: Float, _ sharpness: Float, at time: TimeInterval = 0) -> CHHapticEvent {
            CHHapticEvent(eventType: .hapticTransient, parameters: [
                CHHapticEventParameter(parameterID: .hapticIntensity, value: intensity * strength),
                CHHapticEventParameter(parameterID: .hapticSharpness, value: sharpness),
            ], relativeTime: time)
        }
        func rumble(_ intensity: Float, _ sharpness: Float, at time: TimeInterval, for duration: TimeInterval) -> CHHapticEvent {
            CHHapticEvent(eventType: .hapticContinuous, parameters: [
                CHHapticEventParameter(parameterID: .hapticIntensity, value: intensity * strength),
                CHHapticEventParameter(parameterID: .hapticSharpness, value: sharpness),
                CHHapticEventParameter(parameterID: .decayTime, value: Float(duration)),
                CHHapticEventParameter(parameterID: .sustained, value: 0),
            ], relativeTime: time, duration: duration)
        }
        switch kind {
        case "selection": return [tap(0.4, 0.8)]
        case "light": return [tap(0.5, 0.6)]
        case "heavy": return [tap(1, 0.35), rumble(0.8, 0.1, at: 0.015, for: 0.22)]     // a body landing on snow
        case "success": return [tap(0.6, 0.5), tap(1, 0.7, at: 0.14)]
        case "error": return [tap(0.9, 0.9), tap(0.7, 0.7, at: 0.1), tap(0.9, 0.4, at: 0.2)]
        default: return [tap(0.75, 0.45)]
        }
    }

    /// The engine is not available (or busy): the simpler system generators.
    private func playFallback(_ kind: String, intensity: Float) {
        switch kind {
        case "selection": UISelectionFeedbackGenerator().selectionChanged()
        case "success": UINotificationFeedbackGenerator().notificationOccurred(.success)
        case "error": UINotificationFeedbackGenerator().notificationOccurred(.error)
        case "light": UIImpactFeedbackGenerator(style: .light).impactOccurred(intensity: CGFloat(intensity))
        case "heavy": UIImpactFeedbackGenerator(style: .heavy).impactOccurred(intensity: CGFloat(intensity))
        default: UIImpactFeedbackGenerator(style: .medium).impactOccurred(intensity: CGFloat(intensity))
        }
    }

    // MARK: Edge

    /// One looping vibration whose strength and texture are changed while it plays: no gap, no queue, no lag.
    func edge(intensity: Double, sharpness: Double) {
        guard !isSuspended, Self.isSupported else { return }
        lastEdge = CACurrentMediaTime()
        guard intensity > 0 || edgePlayer != nil else { return }
        do {
            guard let player = try edgePlayer ?? makeEdgePlayer() else { return }
            try player.sendParameters([
                // Intensity multiplies the event's (1); sharpness is added to the event's (0.5).
                CHHapticDynamicParameter(parameterID: .hapticIntensityControl, value: Float(min(max(intensity, 0), 1)), relativeTime: 0),
                CHHapticDynamicParameter(parameterID: .hapticSharpnessControl, value: Float(min(max(sharpness, 0), 1)) - 0.5, relativeTime: 0),
            ], atTime: CHHapticTimeImmediate)
        } catch {
            discardEngine()
        }
    }

    private func makeEdgePlayer() throws -> (any CHHapticAdvancedPatternPlayer)? {
        guard let engine = runningEngine() else { return nil }
        let hum = CHHapticEvent(eventType: .hapticContinuous, parameters: [
            CHHapticEventParameter(parameterID: .hapticIntensity, value: 1),
            CHHapticEventParameter(parameterID: .hapticSharpness, value: 0.5),
        ], relativeTime: 0, duration: 20)
        let player = try engine.makeAdvancedPlayer(with: CHHapticPattern(events: [hum], parameters: [
            CHHapticDynamicParameter(parameterID: .hapticIntensityControl, value: 0, relativeTime: 0),     // silent until the first update
        ]))
        player.loopEnabled = true
        try player.start(atTime: CHHapticTimeImmediate)
        edgePlayer = player
        // The page normally sends 0 itself. If it stalls, reloads or forgets, the hand must not keep buzzing.
        watchdog?.invalidate()
        watchdog = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self, CACurrentMediaTime() - self.lastEdge > 0.5 else { return }
                self.stopEdge()
            }
        }
        return player
    }

    func stopEdge() {
        watchdog?.invalidate()
        watchdog = nil
        try? edgePlayer?.stop(atTime: CHHapticTimeImmediate)
        edgePlayer = nil
    }
}
