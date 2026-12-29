import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        AudioSession.configure()
        return true
    }
    // The scene is described in Config/Info.plist (UIApplicationSceneManifest) and handled by SceneDelegate.
}
