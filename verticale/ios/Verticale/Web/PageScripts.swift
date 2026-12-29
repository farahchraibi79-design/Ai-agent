import Foundation

/// JavaScript that the app injects before the first script of the page.
enum PageScripts {
    /// Restores the save game, creates `window.__verticaleHost` (read by www/src/core/native.js), forwards the console and signals the first paint.
    /// `facts`: { launch, debug, save: {key: json}, device, power, gameCenter }
    static func boot(facts: [String: Any]) -> String {
        "(\(bootSource))(\(json(facts)));"
    }

    static func json(_ value: Any) -> String {
        guard JSONSerialization.isValidJSONObject([value]),
              let data = try? JSONSerialization.data(withJSONObject: [value]),
              let text = String(data: data, encoding: .utf8) else { return "null" }
        return String(text.dropFirst().dropLast())              // wrapped in an array so that plain strings and numbers are accepted too
    }

    private static let bootSource = #"""
    (facts) => {
      if (window.__verticaleHost) return;
      const post = (m) => { try { window.webkit.messageHandlers.verticale.postMessage(m); } catch (e) { /* never break the page */ } };

      // Save game: the app keeps a copy that survives a purge of the web storage. Restored once per launch, because afterwards
      // localStorage is the most recent of the two (a reload of the page must not bring an older save back).
      try {
        if (sessionStorage.getItem('verticale.launch') !== facts.launch) {
          for (const [key, value] of Object.entries(facts.save)) localStorage.setItem(key, value);
          sessionStorage.setItem('verticale.launch', facts.launch);
        }
      } catch (e) { post({ type: 'log', level: 'error', text: 'save restore: ' + e }); }

      // Messages from the app wait here until native.js is ready.
      let sink = null; const inbox = [];
      window.__verticaleHost = {
        device: facts.device, power: facts.power, gameCenter: facts.gameCenter,
        deliver(type, data) { if (sink) sink(type, data); else if (type !== 'tilt') inbox.push([type, data]); },
        connect(fn) { sink = fn; for (const [type, data] of inbox.splice(0)) fn(type, data); },
      };

      // Console and errors. Release builds only forward warnings and errors.
      let budget = 200; setInterval(() => { budget = 200; }, 10000);
      const text = (v) => {
        if (v instanceof Error) return v.name + ': ' + v.message + (v.stack ? '\n' + v.stack : '');
        if (typeof v !== 'object' || v === null) return String(v);
        try { return JSON.stringify(v); } catch (e) { return String(v); }
      };
      const log = (level, parts) => { if (budget-- > 0) post({ type: 'log', level, text: parts.map(text).join(' ').slice(0, 4000) }); };
      for (const level of facts.debug ? ['debug', 'log', 'info', 'warn', 'error'] : ['warn', 'error']) {
        const original = console[level].bind(console);
        console[level] = (...parts) => { original(...parts); log(level, parts); };
      }
      addEventListener('error', (e) => {
        const t = e.target;
        if (t && t !== window && t.tagName) log('error', ['cannot load <' + t.tagName.toLowerCase() + '> ' + (t.currentSrc || t.src || t.href)]);
        else log('error', [(e.message || 'error') + ' (' + e.filename + ':' + e.lineno + ':' + e.colno + ')', e.error && e.error.stack ? e.error.stack : '']);
      }, true);
      addEventListener('unhandledrejection', (e) => log('error', ['unhandled rejection:', e.reason]));

      // First paint: lets the app remove its launch screen.
      const painted = () => {
        if (document.body && document.body.childElementCount) requestAnimationFrame(() => requestAnimationFrame(() => post({ type: 'painted' })));
        else requestAnimationFrame(painted);
      };
      requestAnimationFrame(painted);
    }
    """#

    #if DEBUG
    /// Automated runs: once a second, says what the game is doing. Needs `window.__game`; `autostart=1` is handled by www/src/main.js.
    static let probe = #"""
    (() => {
      const post = (m) => { try { window.webkit.messageHandlers.verticale.postMessage({ type: 'ci', ...m }); } catch (e) { console.error('ci', e); } };
      const autostart = new URLSearchParams(location.search).has('autostart'), t0 = performance.now();
      let frames = 0, ready = false, forced = false, gl = null, start = null, last = t0, idle = 0;
      const count = () => { frames++; requestAnimationFrame(count); }; requestAnimationFrame(count);
      const describe = (g) => {
        const c = g.ctx.renderer.getContext(), x = c.getExtension('WEBGL_debug_renderer_info');
        return { renderer: String(x ? c.getParameter(x.UNMASKED_RENDERER_WEBGL) : c.getParameter(c.RENDERER)), version: String(c.getParameter(c.VERSION)) };
      };
      setInterval(() => {
        try {
          const now = performance.now(), fps = Math.round((frames * 10000) / (now - last)) / 10; frames = 0; last = now;
          const g = window.__game, s = g?.physics?.state, r = g?.ctx?.renderer, boot = document.getElementById('boot');
          if (r && !gl) gl = describe(g);
          const loading = Boolean(boot && !boot.classList.contains('out')), phase = g?.phase ?? null;
          const running = Boolean(s && g.mode && !g.demo && (phase === null || phase === 'run'));
          if (running && !start) start = s.pos.toArray();
          const moved = running && start ? Math.hypot(...s.pos.toArray().map((v, i) => v - start[i])) : 0;
          const status = { t: Math.round((now - t0) / 1000), fps, phase, loading, map: g?.ctx?.map?.id ?? null, kmh: s ? Math.round(s.speed * 3.6) : null, moved: Math.round(moved),
            calls: r?.info.render.calls ?? null, triangles: r?.info.render.triangles ?? null, tier: g?.ctx?.quality?.tier ?? null, dpr: r?.getPixelRatio() ?? null,
            size: [innerWidth, innerHeight], bootText: loading ? document.getElementById('boot-text')?.textContent ?? null : null, forced, ...gl };
          post({ event: 'status', ...status });
          if (!ready && fps > 0 && (autostart ? running && moved > 3 : Boolean(g) && !loading)) { ready = true; post({ event: 'ready', ...status }); }
          // The page is up but nobody started a run: the autostart hook is missing or broken. Start one from here so that the pictures are still useful.
          idle = autostart && !ready && !forced && g?.ctx?.map && !loading && !running ? idle + 1 : 0;
          if (idle > 12) { forced = true; console.warn('ci: autostart=1 did not start a run, forcing one'); g.ui?.close?.(); g.startRun({ mode: 'free', autopilot: true, skipCountdown: true }); }
        } catch (e) { console.error('ci probe', e); }
      }, 1000);
    })();
    """#
    #endif
}
