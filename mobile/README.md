# Ailem 8.2 mobile pilot (Android + iPhone/iPad)
 
These are native installable app containers (Android WebView and iOS WKWebView), not PWAs. They load the original, HTTPS Ailem 8.1 interface at the existing first-party GitHub Pages origin. The existing Worker, D1 database, individual local vault encryption and account setup are not changed. This is a separate pilot branch, not a public-store rollout.

## Security boundary
- Only the original Ailem 8.1 page may navigate inside the app. User-initiated external HTTPS links open outside it. TLS certificate problems fail closed; Android cleartext and mixed content are disabled.
- No family password, enrollment credential, app signing secret, device identity, or message is packaged in the wrapper. No data is sent to the build system. The existing web app stores its device vault separately inside each native app; an existing browser vault is **not** copied into the new container. Follow the original 8.1 password/new-device setup with a properly enrolled family device.
- The microphone is requested only for first-party voice capture; the operating-system consent prompt is used. The document chooser is used for importing files, and the native export adapter accepts only first-party main-frame data/blob downloads, max 16 MiB per export, with user-selected output. Actual voice, media, file-picker and backup behavior require real device verification.
- The native app cannot guarantee background messages or system notifications: the existing service is polling-based. External ChatGPT small-window behavior opens outside the app rather than an arbitrary untrusted web window.
- No public Android store listing is created. 8.1 is a one-family app, so public distribution would need explicit review. Do not publish the debug APK as a production build.

## Build
The GitHub workflow runs on standard Linux and macOS runners when the separate branch is pushed. Android Gradle Plugin 8.9.2 uses Gradle 8.11.1, JDK 17 and SDK 35. The iOS build uses Xcode's iPhoneOS SDK and packages an arm64 executable for iOS/iPadOS 15 or later. The IPA's ad-hoc signature is only for subsequent re-signing by AltStore Classic, not App Store distribution.

Android outputs a debug-signed test APK (not the long-term store signing key). On future releases, a permanent signing key must be generated and held securely by the owner, never committed in the repository. Do not rely on the debug build to accept a future signed update. Before switching signing keys, ensure the user has an encrypted backup/new-device access.

iOS requires a correctly configured AltStore Classic and AltServer. Free personal signing must generally be refreshed within seven days.
 
## Verification before any real use
- Build logs and verified archive/APK signature; then actual Android and iOS device tests.
- Try a disposable/authorized existing family account on a real device; verify messaging in both directions, re-opening/reboot, voice permission, media file input, encrypted backup/export, user links and lock.
- Do not use this pilot as a production app until those tests pass.
