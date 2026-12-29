import WebKit

/// Serves `www/` to the web view at verticale://localhost/. The host is "localhost" on purpose: WebKit treats it as a trustworthy origin,
/// which is what makes secure-context APIs (AudioWorklet, WebGPU, crypto.subtle…) exist on a custom scheme.
@MainActor
final class AssetSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "verticale"
    static let host = "localhost"

    private let responder: AssetResponder
    private let queue = DispatchQueue(label: "verticale.assets", qos: .userInitiated, attributes: .concurrent)
    /// Tasks the web view still wants. WebKit raises an exception if a stopped task is answered, so everything goes through this set on the main thread.
    private var running: Set<ObjectIdentifier> = []

    init(root: URL) {
        responder = AssetResponder(root: root)
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: any WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url, url.host == Self.host else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }
        let request = urlSchemeTask.request
        let path = url.path, method = request.httpMethod ?? "GET", range = request.value(forHTTPHeaderField: "Range")
        let id = ObjectIdentifier(urlSchemeTask)
        let task = Unchecked(urlSchemeTask)                     // also keeps the task alive, so its identifier cannot be reused meanwhile
        running.insert(id)
        queue.async { [responder] in
            let reply = responder.reply(path: path, method: method, range: range)
            Task { @MainActor in self.finish(task.value, id: id, url: url, with: reply) }
        }
    }

    private func finish(_ task: any WKURLSchemeTask, id: ObjectIdentifier, url: URL, with reply: AssetResponder.Reply) {
        guard running.remove(id) != nil else { return }         // stopped in the meantime
        if reply.status >= 400 { Log.trace("warn", "\(reply.status) \(url.path)") }
        guard let response = HTTPURLResponse(url: url, statusCode: reply.status, httpVersion: "HTTP/1.1", headerFields: reply.headers) else {
            task.didFailWithError(URLError(.badServerResponse))
            return
        }
        task.didReceive(response)
        task.didReceive(reply.body)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: any WKURLSchemeTask) {
        running.remove(ObjectIdentifier(urlSchemeTask))
    }
}

/// Carries a value that is only ever touched on one thread across a closure that the compiler cannot check.
struct Unchecked<Value>: @unchecked Sendable {
    let value: Value
    init(_ value: Value) { self.value = value }
}
