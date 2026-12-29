import UIKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var game: GameViewController?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        // iPad and resizable iPhone windows: the interface works from 320 points up.
        windowScene.sizeRestrictions?.minimumSize = CGSize(width: 360, height: 360)

        let game = GameViewController()
        let window = UIWindow(windowScene: windowScene)
        window.backgroundColor = .navy
        window.overrideUserInterfaceStyle = .dark
        window.rootViewController = game
        window.makeKeyAndVisible()
        self.window = window
        self.game = game
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        game?.setActive(true)
    }

    func sceneWillResignActive(_ scene: UIScene) {
        game?.setActive(false)
    }
}

extension UIColor {
    /// #0d1b2a: the launch screen, the page and everything that could be seen between them.
    static let navy = UIColor(red: 13 / 255, green: 27 / 255, blue: 42 / 255, alpha: 1)
}
