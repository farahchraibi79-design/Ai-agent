import Foundation

/// Copy of the save game (localStorage entries sent by www/src/core/storage.js) in UserDefaults, where iOS never purges it and iCloud backups include it.
@MainActor
final class SaveMirror {
    private static let prefix = "save/"
    private static let pageKeys = "verticale."
    private static let sizeLimit = 1 << 20                      // per entry; a ghost of a run is ~100 kB

    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    func store(key: String, value: String?) {
        guard key.hasPrefix(Self.pageKeys), key.count < 200 else { return }
        guard let value else { defaults.removeObject(forKey: Self.prefix + key); return }
        guard value.utf8.count <= Self.sizeLimit else {
            Log.app.error("Save entry too large, not mirrored: \(key, privacy: .public)")
            defaults.removeObject(forKey: Self.prefix + key)    // an outdated copy would be restored over the newer one
            return
        }
        defaults.set(value, forKey: Self.prefix + key)
    }

    func entries() -> [String: String] {
        var result: [String: String] = [:]
        for (key, value) in defaults.dictionaryRepresentation() where key.hasPrefix(Self.prefix) {
            if let text = value as? String { result[String(key.dropFirst(Self.prefix.count))] = text }
        }
        return result
    }
}
