import GameKit

/// Leaderboards and achievements. Off until GAME_CENTER_ENABLED = YES in Config/App.xcconfig (paid account, see docs/IOS.md); when it is on, every
/// failure is silent for the player and logged.
@MainActor
final class GameCenter {
    static let isEnabled = (Bundle.main.object(forInfoDictionaryKey: "VerticaleGameCenter") as? String) == "YES"

    /// The signed-in state changed.
    var onChange: () -> Void = {}
    private var hasStarted = false
    private var waitingScores: [String: Int] = [:]
    private var waitingAchievements: [String: Double] = [:]

    private var isAuthenticated: Bool { Self.isEnabled && GKLocalPlayer.local.isAuthenticated }

    var status: [String: Any] {
        ["enabled": Self.isEnabled, "authenticated": isAuthenticated, "name": isAuthenticated ? GKLocalPlayer.local.displayName : NSNull()]
    }

    func authenticate(from presenter: UIViewController) {
        guard Self.isEnabled, !hasStarted else { return }
        hasStarted = true
        GKLocalPlayer.local.authenticateHandler = { @Sendable [weak self, weak presenter] signIn, error in
            let reason = error?.localizedDescription
            Task { @MainActor [weak self, weak presenter] in
                if let signIn { presenter?.present(signIn, animated: true) }
                if let reason { Log.app.notice("Game Center: \(reason, privacy: .public)") }
                self?.stateChanged()
            }
        }
    }

    private func stateChanged() {
        onChange()
        guard isAuthenticated else { return }
        let scores = waitingScores, achievements = waitingAchievements
        waitingScores = [:]
        waitingAchievements = [:]
        for (board, value) in scores { submit(value, to: board) }
        for (id, percent) in achievements { report(id, percent: percent) }
    }

    func submit(_ value: Int, to board: String) {
        guard Self.isEnabled else { return }
        guard isAuthenticated else { waitingScores[board] = value; return }
        GKLeaderboard.submitScore(value, context: 0, player: GKLocalPlayer.local, leaderboardIDs: [board]) { error in
            if let error { Log.app.notice("Score \(board, privacy: .public): \(error.localizedDescription, privacy: .public)") }
        }
    }

    func report(_ id: String, percent: Double) {
        guard Self.isEnabled else { return }
        guard isAuthenticated else { waitingAchievements[id] = max(percent, waitingAchievements[id] ?? 0); return }
        let achievement = GKAchievement(identifier: id)
        achievement.percentComplete = percent
        achievement.showsCompletionBanner = true
        GKAchievement.report([achievement]) { error in
            if let error { Log.app.notice("Achievement \(id, privacy: .public): \(error.localizedDescription, privacy: .public)") }
        }
    }

    func showLeaderboards(_ board: String?) {
        guard isAuthenticated else { return }
        if let board, #available(iOS 18.0, *) {
            GKAccessPoint.shared.trigger(leaderboardID: board, playerScope: .global, timeScope: .allTime)
        } else {
            GKAccessPoint.shared.trigger(state: .leaderboards) {}
        }
    }
}
