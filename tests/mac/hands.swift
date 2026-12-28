import AppKit
import CoreGraphics

// «Руки» перевірки на Mac: справжні клавіші та кліки, без керування чужими програмами через скрипти.
let arguments = CommandLine.arguments
func wait() { usleep(60_000) }

func press(_ code: CGKeyCode, _ flags: CGEventFlags = []) {
    for down in [true, false] {
        let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)!
        event.flags = flags
        event.post(tap: .cghidEventTap)
        wait()
    }
}

switch arguments[1] {
case "click":
    let point = CGPoint(x: Double(arguments[2])!, y: Double(arguments[3])!)
    for type in [CGEventType.mouseMoved, .leftMouseDown, .leftMouseUp] {
        let event = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: .left)!
        // Без цього система не вважає натискання кліком.
        if type != .mouseMoved { event.setIntegerValueField(.mouseEventClickState, value: 1) }
        event.post(tap: .cghidEventTap)
        usleep(120_000)
    }
case "type":
    let codes: [Character: CGKeyCode] = ["a": 0, "c": 8, "e": 14, "h": 4, "k": 40, "q": 12, "x": 7, "z": 6, "1": 18]
    for letter in arguments[2] { press(codes[letter]!) }
case "key":
    var flags: CGEventFlags = []
    for name in arguments.dropFirst(3) {
        flags.insert(["command": .maskCommand, "control": .maskControl, "shift": .maskShift][name]!)
    }
    press(CGKeyCode(arguments[2])!, flags)
case "front":
    print(NSWorkspace.shared.frontmostApplication?.localizedName ?? "nothing")
case "windows":
    let all = CGWindowListCopyWindowInfo([.optionAll, .excludeDesktopElements], kCGNullWindowID) as! [[String: Any]]
    print(all.filter { window in
        let bounds = window[kCGWindowBounds as String] as? [String: Double] ?? [:]
        return window[kCGWindowOwnerName as String] as? String == arguments[2] && window[kCGWindowLayer as String] as? Int == 0 && (bounds["Height"] ?? 0) > 300
    }.count)
default:
    exit(2)
}
