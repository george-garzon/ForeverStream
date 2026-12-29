// Short help shown at the top of each dashboard tab. The full version of each is a guide on the website, in
// apps/web/app/docs/<guide> (empty links to the list of guides). When a feature changes, update both.
export const HELP = {
  overview: {
    title: "How the Overview works",
    guide: "broadcast",
    points: [
      "Start needs at least one destination that's on and one video that can play.",
      "New broadcast ends this one and starts a fresh one, resuming the same video. It also reconnects a platform that dropped out.",
      "Broadcasts restart on their own before Twitch's 48-hour limit. The card below shows when the next one is due.",
      "What plays next: queued videos first, then a chat vote's winner, then the normal order.",
    ],
  },
  library: {
    title: "How the library works",
    guide: "library",
    points: [
      "Copy videos into this channel's media folder and scan, or paste a link. Only videos with On ticked will play.",
      "Turn on all shown and Turn off all shown change only the videos your filters show.",
      "Remove takes a video off the list and keeps the file. The next scan adds it back, so turn it off to keep it out.",
      "A red message means a video failed and is being skipped. Turn it off and on again to give it another try.",
      "The play order is in Settings, under Playback.",
    ],
  },
  destinations: {
    title: "How destinations work",
    guide: "broadcast",
    points: [
      "Paste the stream key from each platform. Anyone with the key can stream to your channel, so keep it private.",
      "Use a separate channel for reruns. Kick shows its own server address in its dashboard.",
      "Saving a change while you're on air reconnects the stream, so viewers see a short break.",
      "If one platform drops out, the others keep going. Press New broadcast on the Overview tab to reconnect it.",
    ],
  },
  onair: {
    title: "How live relay, schedule and overlays work",
    guide: "on-air",
    points: [
      "Live relay from OBS needs recording turned on in the Uploads tab. The loop resumes where it left off when you stop.",
      "A schedule block plays one folder inside this channel's media folder. If blocks overlap, the higher one plays.",
      "When a block ends, the full rotation starts from the beginning. Smart shuffle avoids always replaying your oldest videos.",
      "Overlays need a Quality other than \"Send files as they are\". Give each overlay its own corner.",
    ],
  },
  uploads: {
    title: "How recording and uploads work",
    guide: "recording",
    points: [
      "OBS streams to this server, which records and passes the stream on to the platforms under Relay while recording.",
      "When you stop, the recording becomes an MP4, then goes to YouTube, storage and the library, whichever you turned on.",
      "If OBS can't connect, check that the port is open for UDP, not only TCP.",
      "The OBS address contains a passphrase. Don't show it on stream.",
      "For older streams, drop files in this channel's inbox folder while recording is turned on.",
    ],
  },
  analytics: {
    title: "What these numbers mean",
    guide: "analytics",
    points: [
      "Uptime is the share of the whole period the channel was on air, so a new channel starts low.",
      "Viewers and chat are counted on Twitch only, and need Twitch connected in Settings.",
      "Most aired videos are the ones that played longest, not the most watched.",
      "Reaching a monetization target doesn't mean a platform will accept a rerun channel. Read its rules first.",
    ],
  },
  clips: {
    title: "How auto clips works",
    guide: "clips",
    points: [
      "Find clips looks for loud moments and, when a chat log sits next to the video, busy chat.",
      "Too many weak clips? Raise the lowest score. Missing good ones? Lower the chat spike or volume jump.",
      "Draw a box around your webcam once, and every clip in this channel uses it.",
      "Nothing is posted by itself. Approve a clip, then press Post to YouTube.",
    ],
  },
  settings: {
    title: "How these settings work",
    guide: "",
    points: [
      "Smart shuffle plays the videos that have waited longest first. Best when regulars watch for hours.",
      "Send files as they are only when every video is H.264 and AAC at the same size and frame rate.",
      "Changing the quality, bitrate or encoder while you're on air reconnects the stream.",
      "The Twitch token must come from the rerun account, and the Client ID from the same app as the token.",
      "Twitch asks for titles of reruns to start with [Rerun].",
    ],
  },
  channels: {
    title: "How channels work",
    guide: "team",
    points: [
      "Each channel has its own videos, destinations, chat bot, schedule and analytics.",
      "Channels on air at the same time each need their own CPU and upload speed.",
      "Stop a channel before you remove it. Its videos stay in the media folder.",
    ],
  },
  team: {
    title: "How roles and sign-in work",
    guide: "team",
    points: [
      "Viewers can only look. Editors run the stream and change settings. Owners also manage people and channels, and see earnings.",
      "A role covers every channel on this server.",
      "No invitation is sent. Give people the dashboard address, and they sign in with their email.",
      "Removing someone, or turning their account off, signs them out everywhere.",
    ],
  },
};
