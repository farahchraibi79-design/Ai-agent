import UIKit

/// Command-line switches of Debug builds, used by the automated simulator run (ios/ci/ci.py). Release builds ignore them.
///
///     -VerticaleQuery "ci=1&autostart=1"   query string given to index.html
///     -VerticaleOrientation landscape      forces an orientation at launch (portrait | landscape)
///     -VerticaleRotateAfter 12             seconds after the game is ready: switch to the other orientation
struct LaunchOptions {
    var query = ""
    var orientation: UIInterfaceOrientationMask?
    var rotateAfter: Double?

    /// The page is being driven by a script: measure it and report on standard output.
    var isAutomated: Bool { query.split(separator: "&").contains("ci=1") }

    static let current = LaunchOptions(arguments: ProcessInfo.processInfo.arguments)

    init(arguments: [String]) {
        #if DEBUG
        func value(_ name: String) -> String? {
            guard let index = arguments.firstIndex(of: name), index + 1 < arguments.count else { return nil }
            return arguments[index + 1]
        }
        query = value("-VerticaleQuery") ?? ""
        rotateAfter = value("-VerticaleRotateAfter").flatMap(Double.init)
        switch value("-VerticaleOrientation") {
        case "portrait": orientation = .portrait
        case "landscape": orientation = .landscapeRight
        default: orientation = nil
        }
        #endif
    }
}
