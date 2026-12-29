# ForeverStream for Windows (preview)

The ForeverStream server and dashboard in one app. It plays recordings straight from your PC, so a 24-hour stream doesn't have to be copied or uploaded first.

## Use it

1. On the **Library** tab, choose **Add a folder** and pick where your recordings are, for example the folder OBS records to. External drives work.
2. On the **Destinations** tab, add your rerun channel and its stream key.
3. Press **Start** on the Overview tab.

- **New recordings** are added by themselves a minute or two after they finish.
- **Closing the window** keeps the stream running. Use the icon next to the clock to open the dashboard, start, stop or quit.
- **Sleep:** the app keeps the PC awake while it streams. It can't stop you closing a laptop lid or Windows restarting for updates. After sleep it reconnects and continues the same video.
- **After a restart:** turn on "Open when I sign in to Windows" in the tray menu and "Start streaming when ForeverStream opens" in Settings.
- **Internet:** 24/7 at 4.5 Mbps sends about 50 GB a day to each destination. Check your plan's data cap.

Settings are in `%APPDATA%\ForeverStream`, with logs in its `logs` folder. Downloads from links go to `Videos\ForeverStream`.

## Build it

On Windows, from the repository root:

```sh
npm install
npm install --prefix apps/desktop
npm start --prefix apps/desktop      # run without packaging
npm run dist --prefix apps/desktop   # writes apps/desktop/dist/ForeverStream-Setup-<version>.exe
```

The first build downloads a pinned ffmpeg (about 115 MB) and checks its hash. To run a test copy with separate data, set `FOREVERSTREAM_USER_DATA` to an empty folder.

## How it works

- `src/main.mjs` owns the window, tray and sleep blocker. `src/server.mjs` runs `apps/server` in a background process that only accepts connections from this PC.
- The window signs in with a token made fresh at every start. The page never sees it.
- `apps/server/public/desktop.js` and `desktop.css` give the dashboard its desktop layout. Preview it in a browser at `/?demo&desktop`.
- `src/ytdlp.mjs` downloads yt-dlp from its GitHub releases, checks the hash, and looks for updates daily.

## Not done yet

- The installer isn't signed, so Windows SmartScreen warns about it.
- The app doesn't update itself.
- No auto clips.
- The Mac app (`npm run dist:mac --prefix apps/desktop`, Apple silicon only) isn't signed with an Apple developer account, so other Macs warn about it.

## Licences

The installer includes ffmpeg, a GPL build from [gyan.dev](https://www.gyan.dev/ffmpeg/builds/). Its licence and source details are in the `resources\ffmpeg` folder of the installed app.
