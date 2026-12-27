# Ailem Browser 8.9.1 pilot
The existing Ailem family relay, vault, accounts and server protocol are unchanged.
The Windows and Android shells use a distinct native browser surface, HTTPS navigation, tabs, back/forward and reload. Windows supports a user-confirmed file download. Android downloads are disabled in this first pilot. Camera, microphone, location and notifications are not granted by the browser; no family JS bridge is installed. Ailem's own permission system stays in the family view.
The separate browser browser profile does not share family storage. Browser cookies may persist in that profile, shared with other users on the same device; this is not a private/incognito browser. No assistant readout, password synchronization or cross-device web history.
Windows keeps its existing Ailem profile. Save a family backup first; Windows is unsigned. Android has a separate debug-signed app ID, Android 9 or newer; keep existing APK installed. iOS is not part of this pilot.
The new Browser button is accessible in the native shell. The web panel is changed only when the shell advertises browser capability; ordinary web browser visitors see the existing web search panel.
