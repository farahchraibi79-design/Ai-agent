import UIKit

/// Share sheet for the photo mode.
@MainActor
enum PhotoSharing {
    static func present(dataURL: String, text: String, from presenter: UIViewController) async -> Bool {
        guard let file = await Task.detached(priority: .userInitiated, operation: { write(dataURL) }).value,
              presenter.presentedViewController == nil else { return false }
        let sheet = UIActivityViewController(activityItems: text.isEmpty ? [file] : [file, text], applicationActivities: nil)
        if let popover = sheet.popoverPresentationController {  // iPad
            popover.sourceView = presenter.view
            popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1)
            popover.permittedArrowDirections = []
        }
        return await withCheckedContinuation { continuation in
            sheet.completionWithItemsHandler = { [weak sheet] _, completed, _, _ in
                sheet?.completionWithItemsHandler = nil         // UIKit may call it again if the player tries another activity
                continuation.resume(returning: completed)
            }
            presenter.present(sheet, animated: true)
        }
    }

    /// "data:image/png;base64,…" → a file with a decent name in the temporary folder. nil for anything that is not a picture.
    nonisolated static func write(_ dataURL: String) -> URL? {
        guard let comma = dataURL.firstIndex(of: ",") else { return nil }
        let header = dataURL[..<comma]
        guard header == "data:image/png;base64" || header == "data:image/jpeg;base64",
              let data = Data(base64Encoded: String(dataURL[dataURL.index(after: comma)...])), !data.isEmpty else { return nil }
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(header.contains("png") ? "Verticale.png" : "Verticale.jpg")
        do { try data.write(to: file, options: .atomic) } catch { return nil }
        return file
    }
}
