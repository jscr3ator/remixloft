<div align="center">

<img src="../public/icon.svg" width="64" alt="">

### Remixloft for Android

Listen, post and make music from your phone. Android 10 or newer.

</div>

<br>

Songs, profiles, groups, messages and projects are native screens, written in Kotlin and Compose. The studio is the one from remixloft.com, opened inside the app and joined to it by [`src/lib/host.ts`](../src/lib/host.ts).

### Build it

You need JDK 21, Gradle 8.11 and Android SDK 36.

```bash
cd android
gradle assembleDebug
```

Add `-Psite=http://localhost:5173` to point it at a site on your own computer, after `adb reverse tcp:5173 tcp:5173`.

### Release it

Put a signing key next to `key.properties`, which names it:

```properties
file=remixloft.jks
alias=remixloft
password=...
```

```bash
gradle assembleRelease
```

Neither file belongs in Git. Every update must be signed with the same key. Its fingerprint is in [`assetlinks.json`](../public/.well-known/assetlinks.json), which lets remixloft.com links open in the app.
