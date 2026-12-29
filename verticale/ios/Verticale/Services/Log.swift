import Foundation
import os

/// Unified logging (Console.app, `log stream`), doubled on standard output in Debug so that `simctl launch --console` can read it.
enum Log {
    private static let subsystem = Bundle.main.bundleIdentifier ?? "verticale"
    static let app = Logger(subsystem: subsystem, category: "app")
    static let web = Logger(subsystem: subsystem, category: "web")

    /// A line of the page's console.
    static func console(_ level: String, _ text: String) {
        switch level {
        case "error": web.error("\(text, privacy: .public)")
        case "warn": web.warning("\(text, privacy: .public)")
        default: web.debug("\(text, privacy: .public)")
        }
        trace(level, text)
    }

    /// One line, always on a single row: `[[verticale:<channel>]] text`. Debug only.
    static func trace(_ channel: String, _ text: String) {
        #if DEBUG
        let row = text.replacingOccurrences(of: "\r", with: "").replacingOccurrences(of: "\n", with: " ⏎ ")
        try? FileHandle.standardOutput.write(contentsOf: Data("[[verticale:\(channel)]] \(row)\n".utf8))
        #endif
    }
}
