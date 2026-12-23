# Ailem 8.7 source layout

The published compatibility entry point remains `../Ailem_8_3.html`. The ordered source components are the maintainable source of truth for the generated single-file build. They share the existing global application scope intentionally; they are not isolated ES modules yet. This keeps current Android, iOS and Windows loaders and existing IndexedDB records compatible.

- 01: data, family models, encrypted vault and enrollment helpers
- 02: device security, account lifecycle and common UI
- 03: Assistant, web search and website tools
- 04: family dashboard, utilities, games and messaging
- 05: legacy networking, backups and additional panels
- 06: relay synchronization and new-device enrollment
- 07: calls, permission checks and device capability detection
- 08: web/device update mechanism
- 09: UI animation effects and application startup
- style.css: interface and responsive rules
- shell.html / bootstrap.js: application document and startup
- build.py: deterministic assembly and executable-script CSP hashes

Build from the repository root with `python3 ailem-src/build.py`. Check the exact published file with `python3 ailem-src/build.py --check`. Run `node ailem-src/security-test.cjs` for new security and compatibility tests.

8.7 uses the current encrypted vault format, relay protocol, account identifiers and native package versions. Device security preferences live in the existing encrypted configuration, never in messages or server synchronization. The optional re-lock is an unattended-session protection, not per-account encryption or a change to the shared family password. The cooldown is local app friction, not server or offline brute-force protection. Device feature detection is not a physical hardware test.
