import StoreKit
import UIKit
import WebKit

/// Both directions of the conversation with the page. The messages are documented at the top of www/src/core/native.js.
@MainActor
final class Bridge: NSObject, WKScriptMessageHandler {
    weak var webView: WKWebView?
    private unowned let controller: GameViewController
    private let save: SaveMirror
    private let options: LaunchOptions
    private let haptics = Haptics()
    private let tilt = TiltSteering()
    private let gameCenter = GameCenter()
    private let launchID = UUID().uuidString
    private var isActive = false
    private var isObserving = false

    init(controller: GameViewController, save: SaveMirror, options: LaunchOptions) {
        self.controller = controller
        self.save = save
        self.options = options
        super.init()
        tilt.orientation = { [weak controller] in controller?.currentOrientation ?? .portrait }
        tilt.onSteer = { [weak self] in self?.sendTilt($0) }
        gameCenter.onChange = { [weak self] in
            guard let self else { return }
            self.send("gamecenter", self.gameCenter.status)
        }
    }

    /// Once, when the app is on screen.
    func start() {
        guard !isObserving else { return }
        isObserving = true
        DeviceStatus.observePower { [weak self] in self?.send("power", DeviceStatus.power) }
        AudioSession.observeInterruptions { [weak self] began in
            guard let self else { return }
            guard began else { self.resumeIfActive(); return }
            self.send("pause", ["reason": "audio"])
            // iOS does not promise the end of an interruption. The game is on its pause menu now: it may draw again if it is still in front.
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in self?.resumeIfActive() }
        }
        haptics.warmUp()
        gameCenter.authenticate(from: controller)
    }

    func pageScripts(crashes: Int, maxFps: Int) -> [String] {
        let device = DeviceStatus.facts(crashes: crashes, maxFps: maxFps, tilt: tilt.isAvailable, haptics: Haptics.isSupported)
        let boot = PageScripts.boot(facts: [
            "launch": launchID, "debug": device["debug"] ?? false, "save": save.entries(),
            "device": device, "power": DeviceStatus.power, "gameCenter": gameCenter.status,
        ])
        #if DEBUG
        if options.isAutomated { return [boot, PageScripts.probe] }
        #endif
        return [boot]
    }

    // MARK: App state

    func setActive(_ active: Bool, reason: String) {
        isActive = active
        if active {
            haptics.resume()
            tilt.resume()
            send("resume")
        } else {
            send("pause", ["reason": reason])
            haptics.suspend()
            tilt.suspend()
        }
    }

    private func resumeIfActive() {
        if isActive { send("resume") }
    }

    /// The page is gone: nothing it asked for must survive it.
    func pageWasLost() {
        haptics.stopEdge()
        setPlaying(false)
        setTilt(on: false, range: nil)
    }

    private func setPlaying(_ on: Bool) {
        UIApplication.shared.isIdleTimerDisabled = on
        controller.setPlaying(on)
        if on { haptics.warmUp() } else { haptics.stopEdge() }
    }

    @discardableResult
    private func setTilt(on: Bool, range: Double?) -> Bool {
        let running = on && tilt.start(range: range ?? 26)
        if !running { tilt.stop() }
        controller.setOrientationLocked(running)
        return running
    }

    // MARK: Swift → JavaScript

    func send(_ type: String, _ payload: Any = [String: Any]()) {
        webView?.evaluateJavaScript("window.__verticaleHost&&window.__verticaleHost.deliver(\(PageScripts.json(type)),\(PageScripts.json(payload)))",
                                    completionHandler: nil)
    }

    private func sendTilt(_ value: Double) {
        webView?.evaluateJavaScript("window.__verticaleHost&&window.__verticaleHost.deliver('tilt',\(String(format: "%.4f", value)))", completionHandler: nil)
    }

    // MARK: JavaScript → Swift

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.protocol == AssetSchemeHandler.scheme,
              let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        let on = body["on"] as? Bool ?? false
        switch type {
        case "haptic":
            haptics.play(body["kind"] as? String ?? "medium", intensity: body["intensity"] as? Double ?? 1)
        case "edge":
            haptics.edge(intensity: body["intensity"] as? Double ?? 0, sharpness: body["sharpness"] as? Double ?? 0.5)
        case "store":
            if let key = body["key"] as? String { save.store(key: key, value: body["value"] as? String) }
        case "awake":
            UIApplication.shared.isIdleTimerDisabled = on
        case "playing":
            setPlaying(on)
        case "orientation":
            controller.setOrientationLocked(body["lock"] as? Bool ?? false)
        case "tilt":
            if body["calibrate"] as? Bool == true { tilt.calibrate(); return }
            reply(to: body, with: setTilt(on: on, range: body["range"] as? Double))
        case "score":
            if let board = body["board"] as? String, let value = body["value"] as? Int { gameCenter.submit(value, to: board) }
        case "achievement":
            if let id = body["achievement"] as? String { gameCenter.report(id, percent: body["percent"] as? Double ?? 100) }
        case "leaderboards":
            gameCenter.showLeaderboards(body["board"] as? String)
        case "share":
            let id = body["id"] as? Int, data = body["data"] as? String ?? "", text = body["text"] as? String ?? ""
            Task { [weak self, controller] in
                let shared = await PhotoSharing.present(dataURL: data, text: text, from: controller)
                self?.reply(toID: id, with: shared)
            }
        case "review":
            if let scene = controller.view.window?.windowScene { AppStore.requestReview(in: scene) }
        case "log":
            Log.console(body["level"] as? String ?? "log", body["text"] as? String ?? "")
        case "painted":
            controller.pageDidPaint()
            if !isActive { send("pause", ["reason": "inactive"]) }      // the player had already left when the page started
        case "ci":
            automation(body)
        default:
            Log.app.error("Unknown message: \(type, privacy: .public)")
        }
    }

    private func reply(to body: [String: Any], with value: Bool) {
        reply(toID: body["id"] as? Int, with: value)
    }

    private func reply(toID id: Int?, with value: Bool) {
        if let id { send("reply", ["id": id, "value": value]) }
    }

    /// Reports of PageScripts.probe, forwarded to the script that drives the simulator.
    private func automation(_ report: [String: Any]) {
        #if DEBUG
        var report = report
        report["type"] = nil
        Log.trace("ci", PageScripts.json(report))
        guard report["event"] as? String == "ready", let delay = options.rotateAfter else { return }
        let next: UIInterfaceOrientationMask = options.orientation == .portrait ? .landscapeRight : .portrait
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
            self?.controller.turn(to: next)
            Log.trace("ci", PageScripts.json(["event": "rotated", "to": next == .portrait ? "portrait" : "landscape"]))
        }
        #endif
    }
}
