import CoreMotion
import UIKit

/// The device as a steering wheel: rolls it left or right → -1 … 1, sixty times per second, whatever the interface orientation.
@MainActor
final class TiltSteering {
    private let manager = CMMotionManager()
    private var geometry = TiltGeometry()
    private var lastSent = Double.nan
    private var isWanted = false

    /// Current interface orientation, asked at every sample because the player may change hands.
    var orientation: () -> UIInterfaceOrientation = { .portrait }
    var onSteer: (Double) -> Void = { _ in }

    var isAvailable: Bool { manager.isDeviceMotionAvailable }

    func start(range: Double) -> Bool {
        guard isAvailable else { return false }
        geometry = TiltGeometry(range: range, zero: geometry.zero)
        isWanted = true
        resume()
        return true
    }

    func stop() {
        isWanted = false
        suspend()
    }

    /// The way the device is held now becomes "straight ahead".
    func calibrate() {
        geometry.calibrate()
    }

    func resume() {
        guard isWanted, !manager.isDeviceMotionActive else { return }
        lastSent = .nan
        geometry.restart()
        manager.deviceMotionUpdateInterval = 1.0 / 60
        manager.startDeviceMotionUpdates(to: .main) { [weak self] motion, _ in
            guard let gravity = motion?.gravity else { return }
            let x = gravity.x, y = gravity.y
            MainActor.assumeIsolated { self?.update(x: x, y: y) }
        }
    }

    func suspend() {
        manager.stopDeviceMotionUpdates()
    }

    private func update(x: Double, y: Double) {
        let steer = geometry.steer(x: x, y: y, orientation: orientation().tiltAxis)
        guard lastSent.isNaN || abs(steer - lastSent) > 0.0015 || (steer == 0) != (lastSent == 0) else { return }
        lastSent = steer
        onSteer(steer)
    }
}

/// Pure geometry, same as `onOrientation` and `steering` in www/src/core/native.js.
struct TiltGeometry {
    /// Which way the right-hand side of the interface points on the device.
    enum Axis { case portrait, portraitUpsideDown, landscapeLeft, landscapeRight }

    var range = 26.0
    private(set) var zero = 0.0
    private var roll: Double?

    init(range: Double = 26, zero: Double = 0) {
        self.range = min(max(range, 8), 60)
        self.zero = zero
    }

    mutating func restart() { roll = nil }

    mutating func calibrate() { zero = min(max(roll ?? 0, -20), 20) }

    /// `x`, `y`: gravity along the device's own right and top. The component along the right-hand side of the interface is the sine of the roll,
    /// however flat or upright the device is held.
    mutating func steer(x: Double, y: Double, orientation: Axis) -> Double {
        let right: Double
        switch orientation {
        case .portrait: right = x
        case .portraitUpsideDown: right = -x
        case .landscapeRight: right = -y                        // top of the device to the left
        case .landscapeLeft: right = y                          // top of the device to the right
        }
        let measured = asin(min(max(right, -1), 1)) * 180 / .pi
        let smooth = roll.map { $0 + (measured - $0) * 0.45 } ?? measured
        roll = smooth
        let angle = smooth - zero
        let amount = min(max((abs(angle) - 1.5) / max(5, range - 1.5), 0), 1)   // 1.5° dead zone
        return pow(amount, 1.2) * (angle < 0 ? -1 : 1)
    }
}

extension UIInterfaceOrientation {
    var tiltAxis: TiltGeometry.Axis {
        switch self {
        case .landscapeLeft: return .landscapeLeft
        case .landscapeRight: return .landscapeRight
        case .portraitUpsideDown: return .portraitUpsideDown
        default: return .portrait
        }
    }
}
