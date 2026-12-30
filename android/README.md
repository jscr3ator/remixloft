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

Raise `versionCode` and `versionName` in [`app/build.gradle.kts`](app/build.gradle.kts), commit, then push a matching tag:

```bash
git tag v1.1
git push origin v1.1
```

[GitHub builds it](../.github/workflows/android.yml), signs it and adds it to [Releases](../../../releases).

The key comes from two repository secrets: `ANDROID_KEY`, the keystore in base64, and `ANDROID_KEY_PASSWORD`. Keep your own copy as well, since GitHub never shows a secret again and every update must be signed with the same key. Its fingerprint is in [`assetlinks.json`](../public/.well-known/assetlinks.json), which lets remixloft.com links open in the app.

To sign on your own computer instead, put the keystore in this folder with a `key.properties` that has `file`, `alias` and `password`, and run `gradle assembleRelease`. Git ignores both.
