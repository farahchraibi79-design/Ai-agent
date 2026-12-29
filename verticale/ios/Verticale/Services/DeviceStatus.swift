import UIKit

/// What the game wants to know about the machine: identity once, heat and low-power mode whenever they change.
@MainActor
enum DeviceStatus {
    static func facts(crashes: Int, maxFps: Int, tilt: Bool, haptics: Bool) -> [String: Any] {
        let info = Bundle.main.infoDictionary ?? [:], process = ProcessInfo.processInfo
        var facts: [String: Any] = [
            "model": model, "system": UIDevice.current.systemVersion,
            "idiom": UIDevice.current.userInterfaceIdiom == .pad ? "pad" : "phone",
            "cores": process.activeProcessorCount,
            "memoryGB": Int((Double(process.physicalMemory) / 1_073_741_824).rounded()),
            "maxFps": maxFps,
            "haptics": haptics, "tilt": tilt, "crashes": crashes,
            "version": info["CFBundleShortVersionString"] as? String ?? "", "build": info["CFBundleVersion"] as? String ?? "",
        ]
        #if targetEnvironment(simulator)
        facts["simulator"] = true
        #else
        facts["simulator"] = false
        #endif
        #if DEBUG
        facts["debug"] = true
        #else
        facts["debug"] = false
        #endif
        return facts
    }

    /// "iPhone17,1"
    private static var model: String {
        if let simulated = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] { return simulated }
        var system = utsname()
        uname(&system)
        return withUnsafeBytes(of: &system.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
    }

    static var power: [String: Any] {
        let thermal: String
        switch ProcessInfo.processInfo.thermalState {
        case .nominal: thermal = "nominal"
        case .fair: thermal = "fair"
        case .serious: thermal = "serious"
        case .critical: thermal = "critical"
        @unknown default: thermal = "serious"
        }
        return ["lowPower": ProcessInfo.processInfo.isLowPowerModeEnabled, "thermal": thermal]
    }

    static func observePower(_ handler: @escaping @MainActor @Sendable () -> Void) {
        for name in [ProcessInfo.thermalStateDidChangeNotification, Notification.Name.NSProcessInfoPowerStateDidChange] {
            _ = NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { _ in
                MainActor.assumeIsolated { handler() }
            }
        }
    }
}
