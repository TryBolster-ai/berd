#!/usr/bin/env bash
# Create a styled macOS DMG from a built Bolster HQ.app bundle.

set -euo pipefail

usage() {
  cat >&2 <<'USAGE'
Usage: scripts/package-macos-dmg.sh path/to/Bolster HQ.app path/to/bolster-hq.dmg

Creates a styled drag-to-Applications DMG with a Bolster dot-grid & arrow background.
USAGE
  exit 1
}

[[ $# -eq 2 ]] || usage

app_path="$1"
out_dmg="$2"
app_name="$(basename "$app_path")"
vol_name="${VOL_NAME:-Bolster HQ}"
work_root="$(mktemp -d "${TMPDIR:-/tmp}/BolsterHQ-dmg.XXXXXX")"
rw_dmg="$work_root/rw-BolsterHQ.dmg"
dmg_root="$work_root/root"
background="$work_root/background.png"
applescript="$work_root/style-dmg.applescript"

cleanup() {
  hdiutil detach "/Volumes/$vol_name" >/dev/null 2>&1 || true
  rm -rf "$work_root"
}
trap cleanup EXIT

if [[ ! -d "$app_path" ]]; then
  echo "App bundle not found: $app_path" >&2
  exit 1
fi

detach_existing_mounts() {
  local mount
  while IFS= read -r mount; do
    [[ -n "$mount" ]] || continue
    echo "Detaching existing DMG mount $mount" >&2
    hdiutil detach "$mount" >/dev/null 2>&1 || hdiutil detach -force "$mount" >/dev/null 2>&1 || true
  done < <(find /Volumes -maxdepth 1 \( -name "$vol_name" -o -name "$vol_name *" -o -name "Berd" -o -name "Berd *" \) -print 2>/dev/null || true)
}

generate_background() {
  local output="$1"
  local generator="$work_root/generate-dmg-background.swift"
  cat >"$generator" <<'SWIFT'
import AppKit
import Foundation

let output = URL(fileURLWithPath: CommandLine.arguments[1])
let canvas = NSSize(width: 800, height: 420)
let image = NSImage(size: canvas)

func color(_ hex: UInt32, alpha: CGFloat = 1.0) -> NSColor {
  NSColor(
    calibratedRed: CGFloat((hex >> 16) & 0xff) / 255,
    green: CGFloat((hex >> 8) & 0xff) / 255,
    blue: CGFloat(hex & 0xff) / 255,
    alpha: alpha
  )
}

func bezierPoint(
  from start: NSPoint,
  controlPoint1: NSPoint,
  controlPoint2: NSPoint,
  to end: NSPoint,
  progress: CGFloat
) -> NSPoint {
  let inverse = 1 - progress
  return NSPoint(
    x: inverse * inverse * inverse * start.x
      + 3 * inverse * inverse * progress * controlPoint1.x
      + 3 * inverse * progress * progress * controlPoint2.x
      + progress * progress * progress * end.x,
    y: inverse * inverse * inverse * start.y
      + 3 * inverse * inverse * progress * controlPoint1.y
      + 3 * inverse * progress * progress * controlPoint2.y
      + progress * progress * progress * end.y
  )
}

func drawBrushStroke(
  from start: NSPoint,
  controlPoint1: NSPoint,
  controlPoint2: NSPoint,
  to end: NSPoint,
  width: CGFloat,
  seed: Int
) {
  let stampCount = 84
  for index in 0..<stampCount {
    let progress = CGFloat(index) / CGFloat(stampCount - 1)
    let point = bezierPoint(
      from: start,
      controlPoint1: controlPoint1,
      controlPoint2: controlPoint2,
      to: end,
      progress: progress
    )
    let edgeNoise = CGFloat((index * 37 + seed * 19) % 100) / 100
    let sideNoise = CGFloat((index * 53 + seed * 31) % 100) / 100 - 0.5
    let radius = width * (0.42 + edgeNoise * 0.1)
    NSBezierPath(
      ovalIn: NSRect(
        x: point.x + sideNoise * 2.0 - radius,
        y: point.y + (edgeNoise - 0.5) * 2.0 - radius,
        width: radius * 2,
        height: radius * 2
      )
    ).fill()
  }
}

image.lockFocus()

// Bolster Pitch Black canvas with subtle dot-grid and Level Yellow drag arrow
let bg = color(0x1c1a1b)
let dot = color(0x363234)
let bolsterYellow = color(0xfbff00)
let muted = color(0x9a9497)

bg.setFill()
NSRect(origin: .zero, size: canvas).fill()

dot.setFill()
for y in stride(from: 16.0, through: 404.0, by: 28.0) {
  for x in stride(from: 16.0, through: 784.0, by: 28.0) {
    NSBezierPath(ovalIn: NSRect(x: x - 1.1, y: y - 1.1, width: 2.2, height: 2.2)).fill()
  }
}

bolsterYellow.setFill()

// Curved bold Bolster Yellow arrow pointing from Bolster HQ -> Applications
drawBrushStroke(
  from: NSPoint(x: 300, y: 230),
  controlPoint1: NSPoint(x: 355, y: 274),
  controlPoint2: NSPoint(x: 435, y: 274),
  to: NSPoint(x: 486, y: 234),
  width: 14,
  seed: 2
)
drawBrushStroke(
  from: NSPoint(x: 468, y: 262),
  controlPoint1: NSPoint(x: 478, y: 252),
  controlPoint2: NSPoint(x: 486, y: 243),
  to: NSPoint(x: 496, y: 231),
  width: 13,
  seed: 3
)
drawBrushStroke(
  from: NSPoint(x: 462, y: 204),
  controlPoint1: NSPoint(x: 474, y: 213),
  controlPoint2: NSPoint(x: 485, y: 222),
  to: NSPoint(x: 496, y: 231),
  width: 13,
  seed: 4
)

// Subtle instruction text at bottom center
let caption = "Drag Bolster HQ into Applications to install" as NSString
let paragraph = NSMutableParagraphStyle()
paragraph.alignment = .center
let attrs: [NSAttributedString.Key: Any] = [
  .font: NSFont.systemFont(ofSize: 13, weight: .medium),
  .foregroundColor: muted,
  .paragraphStyle: paragraph
]
caption.draw(in: NSRect(x: 0, y: 34, width: 800, height: 24), withAttributes: attrs)

image.unlockFocus()

guard let tiff = image.tiffRepresentation,
      let rep = NSBitmapImageRep(data: tiff),
      let png = rep.representation(using: .png, properties: [:]) else {
  fatalError("failed to render DMG background")
}
try png.write(to: output)
SWIFT

  /usr/bin/swift "$generator" "$output"
}

detach_retry() {
  local device="$1"
  local attempt
  for attempt in 1 2 3 4 5; do
    if hdiutil detach "$device" >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  hdiutil detach -force "$device" >/dev/null
}

detach_existing_mounts
mkdir -p "$dmg_root/.background"
ditto "$app_path" "$dmg_root/$app_name"
ln -s /Applications "$dmg_root/Applications"
generate_background "$background"
cp "$background" "$dmg_root/.background/background.png"

rm -f "$rw_dmg" "$out_dmg"
hdiutil create -volname "$vol_name" -srcfolder "$dmg_root" -ov -format UDRW "$rw_dmg" >/dev/null

# Attach WITHOUT -nobrowse so Finder can open the window and persist .DS_Store layout + arrow background
mount_output="$(hdiutil attach -readwrite -noverify -noautoopen "$rw_dmg")"
device="$(printf '%s\n' "$mount_output" | awk '/^\/dev\// { print $1; exit }')"
mount_dir="$(printf '%s\n' "$mount_output" | awk '/\/Volumes\// { for (i=3; i<=NF; i++) { printf "%s%s", (i==3 ? "" : " "), $i }; printf "\n"; exit }')"
if [[ -z "$device" || -z "$mount_dir" ]]; then
  echo "Failed to attach writable DMG" >&2
  exit 1
fi

if command -v SetFile >/dev/null 2>&1; then
  SetFile -a V "$mount_dir/.background" || true
  if [[ -f "$mount_dir/$app_name/Contents/Resources/icon.icns" ]]; then
    cp "$mount_dir/$app_name/Contents/Resources/icon.icns" "$mount_dir/.VolumeIcon.icns" || true
    SetFile -c icnC "$mount_dir/.VolumeIcon.icns" || true
    SetFile -a V "$mount_dir/.VolumeIcon.icns" || true
    SetFile -a C "$mount_dir" || true
  fi
fi

cat >"$applescript" <<'APPLESCRIPT'
on run argv
  set volName to item 1 of argv
  set appName to item 2 of argv
  tell application "Finder"
    tell disk volName
      open
      set dmgWindow to container window
      set current view of dmgWindow to icon view
      set toolbar visible of dmgWindow to false
      set statusbar visible of dmgWindow to false
      set the bounds of dmgWindow to {200, 120, 1000, 540}
      set opts to the icon view options of dmgWindow
      set arrangement of opts to not arranged
      set icon size of opts to 144
      set text size of opts to 14
      set background picture of opts to file ".background:background.png"
      set position of item appName of dmgWindow to {195, 195}
      set position of item "Applications" of dmgWindow to {605, 195}
      set the extension hidden of item appName of dmgWindow to true
      update without registering applications
      delay 2
      close
    end tell
  end tell
end run
APPLESCRIPT

if command -v osascript >/dev/null 2>&1; then
  /usr/bin/osascript "$applescript" "$vol_name" "$app_name"
fi

if [[ -f "$mount_dir/.DS_Store" ]]; then
  echo "Verified Finder .DS_Store persisted in DMG."
fi

sync
detach_retry "$device"
hdiutil convert "$rw_dmg" -format UDZO -imagekey zlib-level=9 -o "$out_dmg" >/dev/null
echo "Styled DMG ready: $out_dmg"
