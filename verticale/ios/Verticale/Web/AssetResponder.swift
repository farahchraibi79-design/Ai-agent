import Foundation

/// Answers requests for the files of the bundled `www/` folder like a small static web server would. Pure Foundation, safe on any thread.
struct AssetResponder: Sendable {
    struct Reply: Sendable {
        var status: Int
        var headers: [String: String]
        var body: Data
    }

    let root: URL

    func reply(path: String, method: String = "GET", range: String? = nil) -> Reply {
        guard method == "GET" || method == "HEAD" else { return failure(405, "method not allowed") }
        guard let file = file(for: path), let data = try? Data(contentsOf: file) else { return failure(404, "not found: \(path)") }

        var headers = ["Content-Type": Self.contentType(of: file.pathExtension), "Accept-Ranges": "bytes", "Cache-Control": "no-cache"]
        var status = 200, body = data
        if let range, range.hasPrefix("bytes="), !range.contains(",") {         // media elements ask for pieces
            guard let slice = Self.byteRange(range, length: data.count) else {
                return Reply(status: 416, headers: ["Content-Range": "bytes */\(data.count)", "Content-Length": "0"], body: Data())
            }
            status = 206
            body = data.subdata(in: slice)
            headers["Content-Range"] = "bytes \(slice.lowerBound)-\(slice.upperBound - 1)/\(data.count)"
        }
        headers["Content-Length"] = String(body.count)
        return Reply(status: status, headers: headers, body: method == "HEAD" ? Data() : body)
    }

    /// Maps a decoded URL path to an existing regular file inside `root`; nil for anything else (parent folders, hidden files, folders).
    func file(for path: String) -> URL? {
        var parts = path.split(separator: "/").map(String.init)
        if parts.isEmpty || path.hasSuffix("/") { parts.append("index.html") }
        guard parts.allSatisfy({ !$0.hasPrefix(".") && !$0.contains("\\") && !$0.contains("\0") }) else { return nil }
        let file = parts.reduce(root) { $0.appendingPathComponent($1, isDirectory: false) }
        var isFolder: ObjCBool = false
        guard FileManager.default.fileExists(atPath: file.path, isDirectory: &isFolder), !isFolder.boolValue else { return nil }
        return file
    }

    /// "bytes=0-1", "bytes=500-", "bytes=-500". nil when it cannot be satisfied.
    static func byteRange(_ header: String, length: Int) -> Range<Int>? {
        let ends = header.dropFirst("bytes=".count).split(separator: "-", maxSplits: 1, omittingEmptySubsequences: false)
        guard ends.count == 2, length > 0 else { return nil }
        let first = Int(ends[0]), last = Int(ends[1])
        if ends[0].isEmpty {
            guard let last, last > 0 else { return nil }
            return max(0, length - last)..<length
        }
        guard let first, first >= 0, first < length, ends[1].isEmpty || last != nil else { return nil }
        let end = min(last ?? length - 1, length - 1)
        return first <= end ? first..<(end + 1) : nil
    }

    static func contentType(of pathExtension: String) -> String {
        types[pathExtension.lowercased()] ?? "application/octet-stream"
    }

    private static let types: [String: String] = [
        "html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "mjs": "text/javascript; charset=utf-8",
        "css": "text/css; charset=utf-8", "json": "application/json; charset=utf-8", "map": "application/json; charset=utf-8",
        "txt": "text/plain; charset=utf-8", "glsl": "text/plain; charset=utf-8", "md": "text/plain; charset=utf-8",
        "svg": "image/svg+xml", "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "webp": "image/webp", "avif": "image/avif",
        "gif": "image/gif", "ico": "image/x-icon", "ktx2": "image/ktx2", "hdr": "application/octet-stream", "bin": "application/octet-stream",
        "glb": "model/gltf-binary", "gltf": "model/gltf+json", "wasm": "application/wasm",
        "mp3": "audio/mpeg", "m4a": "audio/mp4", "aac": "audio/aac", "wav": "audio/wav", "ogg": "audio/ogg", "caf": "audio/x-caf",
        "mp4": "video/mp4", "webm": "video/webm", "woff2": "font/woff2", "woff": "font/woff", "ttf": "font/ttf", "otf": "font/otf",
    ]

    private func failure(_ status: Int, _ text: String) -> Reply {
        let body = Data(text.utf8)
        return Reply(status: status, headers: ["Content-Type": "text/plain; charset=utf-8", "Content-Length": String(body.count)], body: body)
    }
}
