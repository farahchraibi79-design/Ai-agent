#!/usr/bin/env python3
"""Builds the iOS app and plays it in a simulator, on a GitHub macOS runner or on any Mac. Standard library only.

    python3 ios/ci/ci.py xcode       pick the newest stable Xcode whose simulator is installed (writes DEVELOPER_DIR for the next steps)
    python3 ios/ci/ci.py build       Debug build for the simulator
    python3 ios/ci/ci.py play        install, launch, wait for the game to run, take pictures in landscape and portrait
    python3 ios/ci/ci.py preview     small versions of the pictures as annotations (readable without downloading the artifacts)
    python3 ios/ci/ci.py ipa         unsigned Release build for iPhone and iPad, packaged as an .ipa for sideloading tools
    python3 ios/ci/ci.py decode annotations.json out/     the reverse of `preview` (GitHub API: check-runs/<id>/annotations)

Everything important is printed as a GitHub annotation (::error, ::warning, ::notice), so it can be read without opening the log.
"""
import base64
import json
import os
import plistlib
import re
import shutil
import statistics
import struct
import subprocess
import sys
import threading
import time
import zlib
from pathlib import Path

IOS = Path(__file__).resolve().parent.parent
REPO = Path(os.environ.get("GITHUB_WORKSPACE") or IOS.parent.parent)
OUT = IOS / "build"
DERIVED = OUT / "derived"
SHOTS = OUT / "screenshots"
SIM_APP = DERIVED / "Build/Products/Debug-iphonesimulator/Verticale.app"
DEVICE_APP = DERIVED / "Build/Products/Release-iphoneos/Verticale.app"
READY_TIMEOUT = int(os.environ.get("READY_TIMEOUT", "540"))


# ---------------------------------------------------------------- annotations

def annotate(kind, title, message, **where):
    """One annotation. GitHub keeps 10 of each kind per step and 4096 characters of each."""
    esc = lambda s: str(s).replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")
    prop = lambda s: esc(s).replace(":", "%3A").replace(",", "%2C")
    props = ",".join(f"{k}={prop(v)}" for k, v in {**where, "title": title}.items())
    print(f"::{kind} {props}::{esc(str(message)[:4000])}", flush=True)


def summary(text):
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if path:
        with open(path, "a", encoding="utf-8") as f:
            f.write(text + "\n")


def run(*cmd, timeout=120, check=True):
    print("$", " ".join(map(str, cmd)), flush=True)
    try:
        r = subprocess.run([str(c) for c in cmd], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace", timeout=timeout)
    except subprocess.TimeoutExpired:
        if check:
            raise
        print(f"no answer after {timeout} s, ignored", flush=True)     # simctl hangs now and then on a loaded runner
        return ""
    if check and r.returncode:
        raise RuntimeError(f"{' '.join(map(str, cmd))[:200]} -> {r.returncode}\n{r.stdout[-1500:]}")
    return r.stdout


# ---------------------------------------------------------------- xcode

def versions(text):
    return tuple(int(n) for n in re.findall(r"\d+", text))


def select_xcode():
    runtimes = {".".join(r["version"].split(".")[:2]) for r in json.loads(run("xcrun", "simctl", "list", "runtimes", "-j", timeout=300))["runtimes"]
                if r.get("isAvailable") and r.get("platform", "iOS") == "iOS" and "iOS" in r.get("name", "")}
    found = {}
    for app in Path("/Applications").glob("Xcode*.app"):
        real = app.resolve()
        if re.search(r"beta|candidate|_rc", real.name, re.I) or not (real / "Contents/version.plist").exists():
            continue
        version = plistlib.loads((real / "Contents/version.plist").read_bytes())["CFBundleShortVersionString"]
        found[versions(version)] = (version, real)
    for _, (version, path) in sorted(found.items(), reverse=True):
        developer = path / "Contents/Developer"
        sdk = subprocess.run(["xcrun", "--sdk", "iphonesimulator", "--show-sdk-version"], capture_output=True, text=True,
                             env={**os.environ, "DEVELOPER_DIR": str(developer)}).stdout.strip()
        print(f"Xcode {version}: iOS SDK {sdk}, runtimes {sorted(runtimes)}")
        if sdk in runtimes:
            if os.environ.get("GITHUB_ENV"):
                with open(os.environ["GITHUB_ENV"], "a") as f:
                    f.write(f"DEVELOPER_DIR={developer}\n")
            annotate("notice", "Xcode", f"Xcode {version}, iOS SDK {sdk} ({path})")
            return
    annotate("warning", "Xcode", f"No stable Xcode matches an installed simulator ({sorted(runtimes)}): keeping the default one\n{run('xcodebuild', '-version', check=False)}")


# ---------------------------------------------------------------- build

LOCATED = re.compile(r"^(/[^:]+):(\d+)(?::(\d+))?: (fatal error|error|warning): (.*)$")
GENERAL = re.compile(r"^(?:[\w./ -]+: )?(?:fatal )?error: (.*)$")


def xcodebuild(name, *args):
    """Runs xcodebuild, keeps the whole log, reports the first errors as annotations on the source lines."""
    OUT.mkdir(parents=True, exist_ok=True)
    log = OUT / f"{name}.log"
    cmd = ["xcodebuild", "-project", str(IOS / "Verticale.xcodeproj"), "-scheme", "Verticale", "-derivedDataPath", str(DERIVED), *args, "build"]
    print("$", " ".join(cmd), flush=True)
    start = time.time()
    with open(log, "w", encoding="utf-8") as f:
        code = subprocess.run(cmd, stdout=f, stderr=subprocess.STDOUT, timeout=1200).returncode
    lines = log.read_text(encoding="utf-8", errors="replace").splitlines()

    seen, located, general, warnings = set(), [], [], []
    for line in lines:
        m = LOCATED.match(line)
        if m:
            key = (m[1], m[2], m[5])
            if key in seen:
                continue
            seen.add(key)
            (warnings if m[4] == "warning" else located).append(m)
        else:
            m = GENERAL.match(line)
            if m and m[1] not in seen:
                seen.add(m[1])
                general.append(m[1])
    path = lambda p: os.path.relpath(p, REPO) if p.startswith(str(REPO)) else p
    for m in warnings[:8]:
        annotate("warning", f"{name}: warning", m[5], file=path(m[1]), line=m[2])
    if code == 0:
        annotate("notice", name, f"Built in {time.time() - start:.0f} s, {len(warnings)} warnings")
        return
    for m in located[:7]:
        annotate("error", f"{name}: compiler", m[5], file=path(m[1]), line=m[2], col=m[3] or 1)
    everything = [f"{path(m[1])}:{m[2]}: {m[5]}" for m in located] + general
    if len(everything) > 7 or general or not located:
        annotate("error", f"{name}: {len(everything)} errors", "\n".join(everything)[:3900] or "\n".join(lines[-40:]))
    print("\n".join(lines[-80:]))
    summary(f"### {name} failed\n```\n" + "\n".join(everything[:60]) + "\n```")
    sys.exit(1)


UNSIGNED = ["CODE_SIGNING_ALLOWED=NO", "CODE_SIGNING_REQUIRED=NO", "CODE_SIGN_IDENTITY="]


def build():
    xcodebuild("simulator build", "-configuration", "Debug", "-sdk", "iphonesimulator", "-destination", "generic/platform=iOS Simulator",
               f"ARCHS={os.uname().machine}", "ONLY_ACTIVE_ARCH=NO", *UNSIGNED)
    inspect(SIM_APP)


def inspect(app):
    """The bundle contains what the App Store and the game need."""
    info = plistlib.loads((app / "Info.plist").read_bytes())
    www = IOS.parent / "www"
    count = lambda folder: sum(1 for p in folder.rglob("*") if p.is_file() and p.name != ".DS_Store")
    missing = [p for p in ("Assets.car", "LaunchScreen.storyboardc", "PrivacyInfo.xcprivacy", "www/index.html", "www/src/main.js",
                           "fr.lproj/InfoPlist.strings", "en.lproj/InfoPlist.strings") if not (app / p).exists()]
    if count(app / "www") != count(www):
        missing.append(f"www: {count(app / 'www')} files instead of {count(www)}")
    if "CFBundleIcons" not in info:
        missing.append("CFBundleIcons (app icon)")
    size = sum(p.stat().st_size for p in app.rglob("*") if p.is_file()) / 1e6
    facts = (f"{info['CFBundleIdentifier']} {info['CFBundleShortVersionString']} ({info['CFBundleVersion']}), iOS {info.get('MinimumOSVersion')}+, "
             f"SDK {info.get('DTSDKName')}, {size:.1f} MB, {count(www)} game files")
    if missing:
        annotate("error", "Bundle incomplete", "\n".join(missing) + "\n" + facts)
        sys.exit(1)
    annotate("notice", f"Bundle {app.parent.name}", facts)


# ---------------------------------------------------------------- simulator

def pick_device():
    wanted = ["iPhone 17 Pro", "iPhone 18 Pro", "iPhone 17", "iPhone 16 Pro", "iPhone 16"]
    best = None
    for runtime, devices in json.loads(run("xcrun", "simctl", "list", "devices", "available", "-j", timeout=300))["devices"].items():
        m = re.search(r"SimRuntime\.iOS-([\d-]+)$", runtime)
        if not m:
            continue
        for d in devices:
            if d["name"].startswith("iPhone"):
                rank = (versions(m[1]), d["name"] in wanted, -wanted.index(d["name"]) if d["name"] in wanted else 0)
                if best is None or rank > best[0]:
                    best = (rank, d["udid"], f"{d['name']}, iOS {m[1].replace('-', '.')}")
    if not best:
        raise RuntimeError("no iPhone simulator available")
    return best[1], best[2]


class Session:
    """The app running in the simulator, with its standard output parsed on a thread."""
    LINE = re.compile(r"^\[\[verticale:(\w+)\]\] ?(.*)$")

    def __init__(self, udid, bundle, log, *args):
        self.events, self.errors, self.warnings, self.status, self.loads = [], [], [], [], []
        self.log = open(log, "a", encoding="utf-8")
        cmd = ["xcrun", "simctl", "launch", "--console", "--terminate-running-process", udid, bundle, *args]
        print("$", " ".join(cmd), flush=True)
        self.process = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
        threading.Thread(target=self.read, daemon=True).start()

    def read(self):
        for raw in self.process.stdout:
            self.log.write(raw)
            self.log.flush()
            m = self.LINE.match(raw.rstrip("\n"))
            if m and "[verticale] load" in m[2]:
                self.loads.append(m[2][m[2].index("[verticale]"):])
            if not m:
                continue
            channel, text = m[1], m[2]
            if channel == "ci":
                try:
                    report = json.loads(text)
                except ValueError:
                    continue
                (self.status if report.get("event") == "status" else self.events).append(report)
            elif channel == "error":
                self.errors.append(text)
                print("JS error:", text[:300], flush=True)
            elif channel == "warn":
                self.warnings.append(text)

    def event(self, name):
        return next((e for e in self.events if e["event"] == name), None)

    @property
    def alive(self):
        return self.process.poll() is None

    def wait(self, name, timeout, each=None):
        start = time.time()
        while time.time() - start < timeout:
            found = self.event(name)
            if found:
                return found
            if not self.alive:
                time.sleep(2)
                return self.event(name)
            if each:
                each(time.time() - start)
            time.sleep(1)
        return None


def screenshot(udid, name, landscape):
    SHOTS.mkdir(parents=True, exist_ok=True)
    path = SHOTS / f"{name}.png"
    try:
        run("xcrun", "simctl", "io", udid, "screenshot", "--type=png", path, timeout=60)
    except Exception as e:
        print("screenshot failed:", e)
        return None
    width, height = struct.unpack(">II", path.read_bytes()[16:24])
    if landscape and height > width:            # the simulator delivers the panel as it is mounted: portrait
        run("sips", "-r", "270", path, check=False)
    return path


def pixels(path):
    """Decodes a PNG without any library: [(r, g, b), ...], 8 bits each."""
    data, pos, idat = path.read_bytes(), 8, b""
    while pos < len(data):
        length, kind = struct.unpack(">I4s", data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + length]
        if kind == b"IHDR":
            width, height, depth, color, _, _, interlace = struct.unpack(">IIBBBBB", body)
        elif kind == b"IDAT":
            idat += body
        pos += 12 + length
    channels = {0: 1, 2: 3, 4: 2, 6: 4}[color]
    assert depth in (8, 16) and not interlace
    wide = depth // 8
    raw, step, stride, result = zlib.decompress(idat), channels * wide, width * channels * wide, []
    previous = bytearray(stride)
    for y in range(height):
        kind, row = raw[y * (stride + 1)], bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        for i in range(stride):
            a, b = row[i - step] if i >= step else 0, previous[i]
            c = previous[i - step] if i >= step else 0
            if kind == 1:
                row[i] = (row[i] + a) & 255
            elif kind == 2:
                row[i] = (row[i] + b) & 255
            elif kind == 3:
                row[i] = (row[i] + (a + b) // 2) & 255
            elif kind == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                row[i] = (row[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        previous = row
        for x in range(0, stride, step):
            result.append((row[x], row[x + wide], row[x + 2 * wide]) if channels >= 3 else (row[x],) * 3)
    return result


def describe(path):
    """Enough numbers to tell a rendered mountain from a black or empty screen."""
    if not path:
        return "no picture"
    small = OUT / "small.png"
    run("sips", "-Z", "160", path, "--out", small, check=False)
    try:
        px = pixels(small)
    except Exception as e:
        return f"unreadable: {e}"
    luma = [0.2126 * r + 0.7152 * g + 0.0722 * b for r, g, b in px]
    mean = [round(sum(c) / len(px)) for c in zip(*px)]
    distinct = len({(r >> 3, g >> 3, b >> 3) for r, g, b in px})
    navy = sum(abs(r - 13) < 6 and abs(g - 27) < 6 and abs(b - 42) < 6 for r, g, b in px) / len(px)
    verdict = "looks EMPTY" if distinct < 40 or statistics.pstdev(luma) < 6 else "looks like a scene"
    return f"{path.name}: {verdict}, mean rgb {mean}, contrast {statistics.pstdev(luma):.0f}, {distinct} colours, {navy:.0%} navy"


def crash_reports(since):
    folder = Path.home() / "Library/Logs/DiagnosticReports"
    return [p for p in sorted(folder.glob("*.ips")) if p.stat().st_mtime > since and re.match(r"Verticale|com\.apple\.WebKit", p.name)] if folder.exists() else []


def play():
    started = time.time()
    udid, device = pick_device()
    annotate("notice", "Simulator", device)
    bundle = plistlib.loads((SIM_APP / "Info.plist").read_bytes())["CFBundleIdentifier"]
    run("xcrun", "simctl", "boot", udid, check=False)
    run("xcrun", "simctl", "bootstatus", udid, "-b", timeout=600)
    run("xcrun", "simctl", "install", udid, SIM_APP, timeout=300)
    container = next((c for c in (run("xcrun", "simctl", "get_app_container", udid, bundle, "data", check=False).strip() for _ in range(2)) if c.startswith("/")), None)
    print(f"Simulator ready after {time.time() - started:.0f} s", flush=True)

    # 1. The game itself: starts in landscape, turns to portrait 25 s after it is ready.
    log = OUT / "console.log"
    log.unlink(missing_ok=True)
    query = os.environ.get("GAME_QUERY", "ci=1&autostart=1&q=low")
    game = Session(udid, bundle, log, "-VerticaleQuery", query, "-VerticaleOrientation", "landscape", "-VerticaleRotateAfter", "25")
    marks = [15, 60, 150, 300, 480]

    def progress(t):
        # No picture while the loading time is being measured: on the shared runner, simctl can hold the whole simulator for a minute.
        if marks and t > marks[0]:
            mark = marks.pop(0)
            if mark >= 300:
                screenshot(udid, f"loading-{mark}s", True)
            print("status:", game.status[-1] if game.status else "nothing received yet", flush=True)

    ready = game.wait("ready", READY_TIMEOUT, progress)
    pictures = []
    if ready:
        for i, pause in enumerate((1, 5, 6), 1):
            time.sleep(pause)
            pictures.append(screenshot(udid, f"landscape-{i}", True))
        if game.wait("rotated", 120):
            for i, pause in enumerate((6, 5), 1):
                time.sleep(pause)
                pictures.append(screenshot(udid, f"portrait-{i}", False))
        else:
            annotate("warning", "Rotation", "The app did not report its rotation to portrait")
    else:
        pictures.append(screenshot(udid, "not-ready", True))
    survived = game.alive

    # 2. The menu, as a player sees it.
    if ready:
        menu = Session(udid, bundle, log, "-VerticaleQuery", "ci=1&q=low", "-VerticaleOrientation", "portrait")
        if menu.wait("ready", 180):
            time.sleep(6)
            pictures.append(screenshot(udid, "menu-portrait", False))
        else:
            annotate("warning", "Menu", f"The menu was not ready after 180 s. Last status: {menu.status[-1:]}")
        game.errors += [e for e in menu.errors if e not in game.errors]

        # 3. What a picture costs, part by part (www/src/core/bench.js), at the two ends of the quality range.
        for tier in ("low", "high"):
            measure = Session(udid, bundle, log, "-VerticaleQuery", f"ci=1&autostart=1&bench=1&mode=gs&course=gs1&q={tier}", "-VerticaleOrientation", "portrait")
            result = measure.wait("bench", 200)
            if result:
                result = {k: v for k, v in result.items() if k not in ("type", "event")}
            annotate("notice" if result else "warning", f"Cost of a picture, {tier}", (json.dumps(result) if result else f"nothing after 200 s: {measure.status[-1:]}") + "\n" + "\n".join(measure.loads))
            game.errors += [e for e in measure.errors if e not in game.errors]
    run("xcrun", "simctl", "terminate", udid, bundle, check=False)

    # 4. The save game reached the native mirror: the measurement above saves its result with core/storage.js.
    time.sleep(3)
    preferences = Path(container or "/nonexistent") / f"Library/Preferences/{bundle}.plist"
    keys = sorted(k[len("save/verticale."):] for k in plistlib.loads(preferences.read_bytes()) if k.startswith("save/verticale.")) if preferences.exists() else []
    if ready and container and not keys:
        annotate("warning", "Save game", f"No entry reached the native copy ({preferences.name} {'exists' if preferences.exists() else 'is missing'})")
    system = run("xcrun", "simctl", "spawn", udid, "log", "show", "--last", "15m", "--style", "compact", "--predicate",
                 f'subsystem == "{bundle}" OR (process == "Verticale" AND messageType == error) OR (process CONTAINS "WebContent" AND messageType == error)',
                 timeout=240, check=False)
    (OUT / "system.log").write_text(system, encoding="utf-8")

    # Report
    unique = list(dict.fromkeys(game.errors))
    for text in unique[-7:]:
        annotate("error", "JavaScript console", text.replace(" ⏎ ", "\n"))
    if game.warnings:
        annotate("warning", f"{len(game.warnings)} console warnings", "\n".join(list(dict.fromkeys(game.warnings))[:12]))
    crashes = crash_reports(started)
    for p in crashes:
        shutil.copy(p, OUT / p.name)
    if crashes:
        text = crashes[-1].read_text(errors="replace")
        keep = [m for m in re.findall(r'"(?:exception|termination|asi|faultingThread|lastExceptionBacktrace)"\s*:\s*[^\n]{0,900}', text)]
        annotate("error", f"Crash report {crashes[-1].name}", "\n".join(keep) or text[:1500])
    last = (game.status or [{}])[-1]
    running = [s for s in game.status if ready and s.get("t", 0) > ready.get("t", 0)]
    if ready:
        fps = [s["fps"] for s in running if s.get("fps")]
        text = (f"Running {ready['t']} s after launch ({'STARTED BY THE PROBE: autostart=1 is not handled' if ready.get('forced') else 'autostart ok'})\n"
                f"Renderer: {ready.get('renderer')} / {ready.get('version')}\n"
                f"Frame rate in the simulator: median {statistics.median(fps) if fps else '?'} fps (min {min(fps, default='?')}, max {max(fps, default='?')}), tier {last.get('tier')}, dpr {last.get('dpr')}\n"
                f"Last frame: {last.get('calls')} calls, {last.get('triangles')} triangles, map {last.get('map')}, {last.get('kmh')} km/h, {last.get('moved')} m skied, page {last.get('size')}\n"
                + "".join(f"{line[:900]}\n" for line in game.loads) +
                f"JS errors: {len(unique)}, warnings: {len(game.warnings)}, still alive at the end: {survived}\n"
                f"Save entries mirrored natively: {', '.join(keys) or ('NONE' if container else 'not checked, simctl did not answer')}")
        annotate("notice", "Game ready", text)
        summary(f"### Verticale runs in the simulator ({device})\n```\n{text}\n```")
    pictures = [describe(p) for p in pictures]
    annotate("notice", "Pictures", "\n".join(pictures))
    if not ready or not survived:
        reason = "The app stopped" if not survived else f"No ready signal after {READY_TIMEOUT} s"
        tail = "\n".join(log.read_text(errors="replace").splitlines()[-25:]) if log.exists() else ""
        annotate("error", reason, f"Last status: {json.dumps(last, ensure_ascii=False)}\n{tail}")
        sys.exit(1)


# ---------------------------------------------------------------- previews

CHUNK, CHUNKS = 3900, 5


def preview():
    """Two small JPEGs, base64, cut into notices: 10 per step is the limit."""
    for name in ("landscape-2", "portrait-1"):
        source, small = SHOTS / f"{name}.png", OUT / f"{name}.jpg"
        if not source.exists():
            source = next(iter(sorted(SHOTS.glob("*.png"), reverse=True)), None)
            if source is None:
                return
        for size, quality in ((480, 55), (480, 42), (480, 30), (400, 30), (400, 20), (320, 20), (240, 20)):
            run("sips", "-Z", size, "-s", "format", "jpeg", "-s", "formatOptions", quality, source, "--out", small, check=False)
            data = base64.b64encode(small.read_bytes()).decode()
            if len(data) <= CHUNK * CHUNKS:
                break
        parts = [data[i:i + CHUNK] for i in range(0, len(data), CHUNK)][:CHUNKS]
        for i, part in enumerate(parts, 1):
            annotate("notice", f"preview {name} {i}/{len(parts)}", part)


def decode(source, folder):
    pages = json.loads(Path(source).read_text())
    images = {}
    for a in pages:
        m = re.match(r"preview (\S+) (\d+)/(\d+)", a.get("title") or "")
        if m:
            images.setdefault(m[1], {})[int(m[2])] = a["message"].strip()
    Path(folder).mkdir(parents=True, exist_ok=True)
    for name, parts in images.items():
        (Path(folder) / f"{name}.jpg").write_bytes(base64.b64decode("".join(parts[i] for i in sorted(parts))))
        print(Path(folder) / f"{name}.jpg")


# ---------------------------------------------------------------- device build

def ipa():
    xcodebuild("device build", "-configuration", "Release", "-sdk", "iphoneos", "-destination", "generic/platform=iOS", *UNSIGNED)
    inspect(DEVICE_APP)
    binary = (DEVICE_APP / "Verticale").read_bytes()
    if b"ci: autostart" in binary:
        annotate("error", "Release build", "The automation probe is in the Release binary")
        sys.exit(1)
    payload = OUT / "ipa/Payload"
    shutil.rmtree(payload.parent, ignore_errors=True)
    payload.mkdir(parents=True)
    shutil.copytree(DEVICE_APP, payload / "Verticale.app", symlinks=True)
    target = OUT / "Verticale-unsigned.ipa"
    target.unlink(missing_ok=True)
    subprocess.run(["zip", "-qry", str(target), "Payload"], cwd=payload.parent, check=True)
    annotate("notice", "Unsigned IPA", f"{target.name}, {target.stat().st_size / 1e6:.1f} MB. Not installable as it is: it must be signed (see verticale/docs/IOS.md)")


if __name__ == "__main__":
    commands = {"xcode": select_xcode, "build": build, "play": play, "preview": preview, "ipa": ipa, "decode": decode}
    if len(sys.argv) < 2 or sys.argv[1] not in commands:
        sys.exit(__doc__)
    try:
        commands[sys.argv[1]](*sys.argv[2:])
    except Exception as error:
        annotate("error", f"ci.py {sys.argv[1]}", f"{type(error).__name__}: {error}")
        raise
