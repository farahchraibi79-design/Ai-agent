import UIKit
import WebKit

/// The whole app: one full-screen web view that runs the game bundled in `www/`, covered by the launch screen until the page has painted.
final class GameViewController: UIViewController {
    private let options = LaunchOptions.current
    private let save = SaveMirror()
    private let assets = AssetSchemeHandler(root: Bundle.main.bundleURL.appendingPathComponent("www", isDirectory: true))
    private lazy var bridge = Bridge(controller: self, save: save, options: options)
    private var webView: WKWebView!

    private var splash: UIViewController?
    private var isActive = false
    private var hasStarted = false
    private var needsReload = false
    private var recentCrashes: [Date] = []
    private var crashCount = 0

    /// A run is in progress. Accidental edge swipes must not leave the game: the home indicator stays (dimmed) and needs two swipes.
    private var isPlaying = false
    /// Set while the device itself is the steering wheel, so that turning it does not rotate the interface.
    private var lockedOrientation: UIInterfaceOrientationMask?

    // MARK: Life cycle

    override func loadView() {
        view = UIView()
        view.backgroundColor = .navy
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        lockedOrientation = options.orientation

        webView = WKWebView(frame: view.bounds, configuration: makeConfiguration())
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.navigationDelegate = self
        webView.backgroundColor = .navy
        webView.underPageBackgroundColor = .navy
        webView.allowsLinkPreview = false
        webView.allowsBackForwardNavigationGestures = false
        let scrollView = webView.scrollView
        scrollView.backgroundColor = .navy
        scrollView.contentInsetAdjustmentBehavior = .never      // the page handles the safe areas with env(safe-area-inset-*)
        scrollView.isScrollEnabled = false
        scrollView.bounces = false
        scrollView.delaysContentTouches = false
        scrollView.showsVerticalScrollIndicator = false
        scrollView.showsHorizontalScrollIndicator = false
        #if DEBUG
        webView.isInspectable = true
        #endif
        view.addSubview(webView)
        bridge.webView = webView
        showSplash()
    }

    /// The page starts once the view has its real size: it chooses its layout and its first picture from it.
    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        guard !hasStarted, view.window != nil, !view.bounds.isEmpty else { return }
        hasStarted = true
        loadGame()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if let orientation = options.orientation { turn(to: orientation) }
        webView.becomeFirstResponder()                          // hardware keyboards
        bridge.start()
    }

    override func didReceiveMemoryWarning() {
        super.didReceiveMemoryWarning()
        bridge.send("memory")
    }

    /// Called by the scene: in front and usable, or not (call, notification centre, app switcher, background).
    func setActive(_ active: Bool) {
        guard active != isActive else { return }
        isActive = active
        bridge.setActive(active, reason: "inactive")
        if active, needsReload { loadGame() }
    }

    // MARK: Page

    private func makeConfiguration() -> WKWebViewConfiguration {
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(assets, forURLScheme: AssetSchemeHandler.scheme)
        configuration.userContentController.add(bridge, name: "verticale")
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.allowsPictureInPictureMediaPlayback = false
        configuration.allowsAirPlayForMediaPlayback = false
        configuration.dataDetectorTypes = []
        configuration.preferences.isTextInteractionEnabled = false
        configuration.defaultWebpagePreferences.preferredContentMode = .mobile
        return configuration
    }

    /// (Re)starts the page. The scripts are rebuilt each time because they carry the current save game.
    private func loadGame() {
        needsReload = false
        showSplash()
        let scripts = webView.configuration.userContentController
        scripts.removeAllUserScripts()
        for source in bridge.pageScripts(crashes: crashCount, maxFps: view.window?.windowScene?.screen.maximumFramesPerSecond ?? 60) {
            scripts.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        var address = URLComponents()
        address.scheme = AssetSchemeHandler.scheme
        address.host = AssetSchemeHandler.host
        address.path = "/index.html"
        if !options.query.isEmpty { address.query = options.query }
        guard let url = address.url else { return }
        webView.load(URLRequest(url: url))
    }

    /// The launch screen again, as a view, so that nothing white or empty is ever visible while the page starts.
    private func showSplash() {
        guard splash == nil, let cover = UIStoryboard(name: "LaunchScreen", bundle: nil).instantiateInitialViewController() else { return }
        addChild(cover)
        cover.view.frame = view.bounds
        cover.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(cover.view)
        cover.didMove(toParent: self)
        splash = cover
    }

    /// The page has drawn its first frame (or will never do so and has something to say): uncover it.
    func pageDidPaint() {
        guard let cover = splash else { return }
        splash = nil
        cover.willMove(toParent: nil)
        UIView.animate(withDuration: 0.2, delay: 0, options: [.curveEaseOut]) {
            cover.view.alpha = 0
        } completion: { _ in
            cover.view.removeFromSuperview()
            cover.removeFromParent()
        }
    }

    private func offerRestart(_ detail: String) {
        Log.app.error("Giving up: \(detail, privacy: .public)")
        guard presentedViewController == nil else { return }
        let alert = UIAlertController(title: "Verticale s’est interrompu",
                                      message: "Fermer les autres apps libère de la mémoire. Votre progression est enregistrée.",
                                      preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Relancer", style: .default) { [weak self] _ in
            self?.recentCrashes = []
            self?.loadGame()
        })
        present(alert, animated: true)
    }

    // MARK: Requests from the game

    func setPlaying(_ playing: Bool) {
        guard playing != isPlaying else { return }
        isPlaying = playing
        setNeedsUpdateOfHomeIndicatorAutoHidden()
        setNeedsUpdateOfScreenEdgesDeferringSystemGestures()
    }

    var currentOrientation: UIInterfaceOrientation {
        view.window?.windowScene?.effectiveGeometry.interfaceOrientation ?? .portrait
    }

    func setOrientationLocked(_ locked: Bool) {
        guard options.orientation == nil else { return }        // already forced by the command line
        lockedOrientation = locked ? currentOrientation.mask : nil
        orientationRulesChanged()
    }

    private func orientationRulesChanged() {
        setNeedsUpdateOfSupportedInterfaceOrientations()
        if #available(iOS 26.0, *) { setNeedsUpdateOfPrefersInterfaceOrientationLocked() }
    }

    /// Automated runs only.
    func turn(to orientation: UIInterfaceOrientationMask) {
        lockedOrientation = orientation
        orientationRulesChanged()
        view.window?.windowScene?.requestGeometryUpdate(.iOS(interfaceOrientations: orientation)) { error in
            Log.app.error("Rotation refused: \(error.localizedDescription, privacy: .public)")
        }
    }

    // MARK: System behaviour

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { !isPlaying }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        if let lockedOrientation { return lockedOrientation }
        return traitCollection.userInterfaceIdiom == .pad ? .all : .allButUpsideDown
    }
    @available(iOS 26.0, *)
    override var prefersInterfaceOrientationLocked: Bool { lockedOrientation != nil && options.orientation == nil }
}

// MARK: - Navigation

extension GameViewController: WKNavigationDelegate {
    /// Only the bundled game is ever loaded here; web links (credits, licences) open in Safari.
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { return decisionHandler(.cancel) }
        if url.scheme == AssetSchemeHandler.scheme { return decisionHandler(.allow) }
        if url.scheme == "https", navigationAction.navigationType == .linkActivated || navigationAction.targetFrame == nil {
            UIApplication.shared.open(url)
        }
        decisionHandler(.cancel)
    }

    /// Also covers a reload asked by the page itself: nothing the previous page had switched on (vibration, tilt, screen lock) may stay on.
    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        bridge.pageWasLost()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
        loadingFailed(error as NSError)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
        loadingFailed(error as NSError)
    }

    private func loadingFailed(_ error: NSError) {
        let replacedByAnotherLoad = error.domain == NSURLErrorDomain && error.code == NSURLErrorCancelled
        let stoppedByUs = error.domain == "WebKitErrorDomain" && error.code == 102      // a web link sent to Safari
        if !replacedByAnotherLoad && !stoppedByUs { offerRestart("\(error.domain) \(error.code) \(error.localizedDescription)") }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        // A long press must not lift the pictures of the menus off the page.
        for interaction in webView.scrollView.subviews.flatMap(\.interactions) { (interaction as? UIDragInteraction)?.isEnabled = false }
        // The page normally says itself when it has painted; this is the safety net.
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in self?.pageDidPaint() }
    }

    /// iOS killed the page, nearly always for lack of memory. In the background that is routine: start again when the player comes back.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        bridge.pageWasLost()
        showSplash()
        guard isActive else { needsReload = true; return }
        crashCount += 1
        let now = Date()
        recentCrashes = recentCrashes.filter { now.timeIntervalSince($0) < 60 } + [now]
        Log.trace("error", "The web content process was terminated (\(crashCount))")
        if recentCrashes.count < 3 { loadGame() } else { offerRestart("three crashes in a minute") }
    }
}

private extension UIInterfaceOrientation {
    var mask: UIInterfaceOrientationMask {
        switch self {
        case .landscapeLeft: return .landscapeLeft
        case .landscapeRight: return .landscapeRight
        case .portraitUpsideDown: return .portraitUpsideDown
        default: return .portrait
        }
    }
}
