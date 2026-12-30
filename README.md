<div align="center">

<img src="public/icon.svg" width="64" alt="">

### [Remixloft](https://remixloft.com)

A full music studio, free in your browser.

[Start](#start)  ·  [Android app](../../releases/latest)  ·  [Host it yourself](docs/guide.md)

<br>

<a href="https://remixloft.com"><img src="docs/studio.webp" width="812" alt="A song called Neon Harbor playing in the studio, with eight tracks of coloured clips"></a>

<img src="docs/tile-together.webp" width="404" alt="Make it together. Work on one song at the same time, and chat under it."> <img src="docs/tile-notes.webp" width="404" alt="Write every note. Play it in, draw it, or start from a loop.">
<img src="docs/tile-mix.webp" width="404" alt="Mix it and master it. Effects on every track, and a finish in one tap."> <img src="docs/tile-phone.webp" width="404" alt="Take it with you. The same studio on your phone, and an Android app.">

</div>

<br>

### Start

**[Open the studio](https://remixloft.com/studio/new)** and make something. You don't need an account until you want to post, sync or work with someone.

On Android 10 or newer, **[download the app](../../releases/latest/download/Remixloft.apk)** and open it. [Building it](android/README.md) takes one command.

Coming from BandLab? Download your project's stems there and [drop the zip in](https://remixloft.com/library?import). Every stem lands on its own track.

<details><summary>Run it from the source instead</summary>

With Node 22 or newer:

```bash
npm install
npm run db:local
npm run dev
```

</details>

### What's in it

* **Studio.** Recording, instruments, drum kits, loops, a piano roll, effects, automation and mastering. Export MP3, WAV, stems, MIDI or a project file.
* **Community.** Post songs, remix the ones whose artists allow it, comment, follow, message and start groups.
* **Nothing locked.** Every feature is free. Each account gets 100 MB of cloud space, and projects kept on your device don't count.

### What remixloft.com keeps

* **Your sound stays with you.** Recording, mixing and exporting all happen on your device.
* **Only what you send.** A project reaches the cloud when you sync it, share it or allow remixes. A song does when you post it.
* **Your password never arrives.** It's scrambled on your device first, and the server stores a hash of that.

<sub>Free and open source under the [MIT licence](LICENSE). The recorded instruments come from free sample libraries and stay under their own licences, listed in [licences.txt](public/licences.txt). Remixloft is not connected to BandLab.</sub>
