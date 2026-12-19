#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p build/Ailem.app/Contents/{MacOS,Resources} build/Ailem.iconset
APP="$PWD/build/Ailem.app"
SDK="$(xcrun --sdk macosx --show-sdk-path)"
for ARCH in x86_64 arm64; do
  xcrun --sdk macosx swiftc -swift-version 5 -parse-as-library -O -target "${ARCH}-apple-macos12.0" -sdk "$SDK" -framework AppKit -framework WebKit Ailem.swift -o "build/Ailem-${ARCH}"
done
lipo -create build/Ailem-x86_64 build/Ailem-arm64 -output "$APP/Contents/MacOS/Ailem"
cp Info.plist "$APP/Contents/Info.plist"
for s in 16 32 128 256 512; do
  python3 ../../mobile/shared/icon.py "$s" "build/Ailem.iconset/icon_${s}x${s}.png"
  python3 ../../mobile/shared/icon.py "$((2*s))" "build/Ailem.iconset/icon_${s}x${s}@2x.png"
done
iconutil -c icns build/Ailem.iconset -o "$APP/Contents/Resources/Ailem.icns"
plutil -lint "$APP/Contents/Info.plist"
lipo -info "$APP/Contents/MacOS/Ailem"
codesign --force --sign - --timestamp=none "$APP"
codesign --verify --deep --strict --verbose=2 "$APP"
"$APP/Contents/MacOS/Ailem" --self-test
ditto -c -k --sequesterRsrc --keepParent "$APP" build/Ailem_8_2_macOS_Pilot.zip
unzip -t build/Ailem_8_2_macOS_Pilot.zip
