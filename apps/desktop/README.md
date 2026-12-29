# ForeverStream for Mac and Windows (preview)

The ForeverStream server and dashboard in one app. It plays recordings straight from your PC, so a 24-hour stream doesn't have to be copied or uploaded first.

## Use it

1. On the **Library** tab, choose **Add a folder** and pick where your recordings are, for example the folder OBS records to. External drives work.
2. On the **Destinations** tab, choose **Sign in with Twitch** and approve the code with your rerun account. For other platforms, or without signing in, add the channel and its stream key.
3. Press **Start** on the Overview tab.

- **New recordings** are added by themselves a minute or two after they finish.
- **Closing the window** keeps the stream running. Use the icon next to the clock to open the dashboard, start, stop or quit.
- **Sleep:** the app keeps the PC awake while it streams. It can't stop you closing a laptop lid or Windows restarting for updates. After sleep it reconnects and continues the same video.
- **After a restart:** turn on "Open when I sign in to Windows" in the tray menu and "Start streaming when ForeverStream opens" in Settings.
- **Internet:** 24/7 at 4.5 Mbps sends about 50 GB a day to each destination. Check your plan's data cap.

Settings are in `%APPDATA%\ForeverStream`, with logs in its `logs` folder. Downloads go to `Videos\ForeverStream` (`Movies/ForeverStream` on a Mac). To use another folder or an external drive, choose **Change** next to "New downloads go here" on the **Library** tab.

## Build it

On Windows, from the repository root:

```sh
npm install
npm install --prefix apps/desktop
npm start --prefix apps/desktop      # run without packaging
npm run dist --prefix apps/desktop   # writes apps/desktop/dist/ForeverStream-Setup-<version>.exe
```

The first build downloads a pinned ffmpeg (about 115 MB) and checks its hash. To run a test copy with separate data, set `FOREVERSTREAM_USER_DATA` to an empty folder.

### Sign in with Twitch

The button needs a Twitch application, and stays hidden without one:

1. At [dev.twitch.tv/console](https://dev.twitch.tv/console), register an application. Set **Client Type** to **Public** and the redirect URL to `http://localhost:3000` (it's required but not used).
2. Put its Client ID in `TWITCH_CLIENT_ID` in `src/server.mjs`. It isn't a secret. To try one without editing the file, set the `TWITCH_CLIENT_ID` environment variable.

## Release it

GitHub builds both installers (`.github/workflows/desktop-release.yml`):

1. Set the new `version` in `apps/desktop/package.json`, and write what changed in `apps/desktop/release-notes/<version>.md`.
2. Once that is on `main`, tag it: `git tag v<version> && git push origin v<version>`.
3. When the run finishes, open the draft on the [Releases page](https://github.com/george-garzon/ForeverStream/releases), try the installers, then choose **Publish release**.

Pull requests that change the app or server also build both installers, and keep them on the run's page.

## How it works

- `src/main.mjs` owns the window, tray and sleep blocker. `src/server.mjs` runs `apps/server` in a background process that only accepts connections from this PC.
- The window signs in with a token made fresh at every start. The page never sees it.
- `apps/server/public/desktop.js` and `desktop.css` give the dashboard its layout, in the app and in browsers. Preview the app's version in a browser at `/?demo&desktop`.
- `src/ytdlp.mjs` downloads yt-dlp from its GitHub releases, checks the hash, and looks for updates daily.

## Not done yet

- The installer isn't signed, so Windows SmartScreen warns about it.
- The app doesn't update itself.
- No auto clips.
- The Mac app (`npm run dist:mac --prefix apps/desktop`, Apple silicon only) isn't signed with an Apple developer account, so other Macs warn about it.

## Licences

The installer includes ffmpeg, a GPL build from [gyan.dev](https://www.gyan.dev/ffmpeg/builds/). Its licence and source details are in the `resources\ffmpeg` folder of the installed app.
