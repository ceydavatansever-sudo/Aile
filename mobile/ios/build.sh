#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(pwd)"
OUT="$ROOT/build"
APP="$OUT/Payload/Ailem.app"
mkdir -p "$APP"
SDK="$(xcrun --sdk iphoneos --show-sdk-path)"
# Build only for actual arm64 iPhone/iPad. AltStore Classic re-signs the IPA on install.
xcrun --sdk iphoneos swiftc -parse-as-library -O -target arm64-apple-ios15.0 -sdk "$SDK" -framework UIKit -framework WebKit -framework Security -framework LocalAuthentication Ailem.swift -o "$APP/Ailem"
cp Info.plist "$APP/Info.plist"
cp ../shared/download.js "$APP/download.js"
python3 ../shared/icon.py 120 "$APP/AppIcon60x60@2x.png"
python3 ../shared/icon.py 180 "$APP/AppIcon60x60@3x.png"
python3 ../shared/icon.py 76 "$APP/AppIcon76x76.png"
python3 ../shared/icon.py 152 "$APP/AppIcon76x76@2x.png"
python3 ../shared/icon.py 167 "$APP/AppIcon83.5x83.5@2x.png"
plutil -lint "$APP/Info.plist"
file "$APP/Ailem"
# Local ad-hoc signature is intentionally NOT an App Store / distribution signature.
codesign --force --sign - --timestamp=none "$APP"
(cd "$OUT"; /usr/bin/zip -qry Ailem_8_2_1_iOS_Pilot.ipa Payload)
unzip -t "$OUT/Ailem_8_2_1_iOS_Pilot.ipa"
