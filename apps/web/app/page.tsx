import {
  IconArrow,
  IconBell,
  IconBroadcast,
  IconChat,
  IconCheck,
  IconClock,
  IconFilm,
  IconGauge,
  IconKey,
  IconLibrary,
  IconLoop,
  IconPuzzle,
  IconServer,
  IconShield,
  IconShuffle,
  IconSpark,
  IconVote,
} from "./components/Icons";
import { LogoMark } from "./components/Logo";
import { REPO_URL } from "./site";

function Chip({ icon, children, dark = false }: { icon: React.ReactNode; children: React.ReactNode; dark?: boolean }) {
  return (
    <span className={`chip${dark ? " chip-dark" : ""}`}>
      <span className="chip-icon">{icon}</span>
      {children}
    </span>
  );
}

const small = { width: 12, height: 12 };

const libraryFeatures = [
  { icon: <IconLibrary />, title: "Any video you own.", body: "Drop files in a folder, paste a direct link, or import a past broadcast from YouTube or Twitch." },
  { icon: <IconShuffle />, title: "Your play order.", body: "Oldest to newest, newest first, shuffle, or a weighted shuffle that keeps repeats far apart." },
  { icon: <IconFilm />, title: "Stinger between videos.", body: "Play a short intro clip between every rerun so viewers know a new one is starting." },
  { icon: <IconClock />, title: "Pin a schedule.", body: "Queue a video for a time slot, or bump one to play next from the dashboard." },
  { icon: <IconGauge />, title: "Pick your quality.", body: "Stream your files as they are, or re-encode to 720p30, 1080p30 or 1080p60 with one setting." },
  { icon: <IconLoop />, title: "It never runs dry.", body: "When the library ends, the rotation starts again, reshuffled if you like." },
];

const chatFeatures = [
  { icon: <IconBell />, title: "Go-live alerts.", body: "When your main channel goes live, the 24/7 channel posts in chat and in Discord within a minute." },
  { icon: <IconChat />, title: "Chat commands.", body: "Viewers type !now, !next or !live and the bot answers with what is playing and where you are." },
  { icon: <IconVote />, title: "Chat picks what is next.", body: "Open a vote and let viewers choose the next rerun from three options." },
  { icon: <IconSpark />, title: "Your own wording.", body: "Every bot message is a template you write, with fields for the title, time left and your link." },
];

const stayOnAir = [
  { title: "Restarts before the time limit.", body: "Platforms end very long broadcasts. ForeverStream reconnects on its own schedule and picks the video up where it left off." },
  { title: "Recovers from crashes.", body: "If the encoder or your connection drops, it retries with backoff and resumes from the last position." },
  { title: "Clearly labelled reruns.", body: "Stream titles carry a rerun tag by default, so nobody mistakes the channel for you being live." },
  { title: "Only what you own.", body: "Built for your own broadcasts and content you have rights to. There are no view bots and no fake viewers." },
];

export default function Home() {
  return (
    <>
      {/* ---------- Hero ---------- */}
      <section className="hero">
        <div className="hero-stars" />
        <div style={{ position: "relative" }}>
          <Chip dark icon={<span className="live-dot" />}>On air, around the clock</Chip>
          <h1 className="h-hero">
            Your channel, live
            <br />
            <em>while you sleep.</em>
          </h1>
          <p className="lede">
            ForeverStream replays your past broadcasts on a second channel you own,{" "}
            <span className="hl">24 hours a day</span>, and tells that audience the moment you go live for real.
          </p>
          <div className="hero-ctas">
            <a className="btn btn-light" href="/self-host">
              Self-host free <IconArrow />
            </a>
            <a className="btn btn-ghost-light" href="#how">
              See how it works
            </a>
          </div>
          <p className="hero-note">Open source. Streams to Twitch, YouTube, Kick or any RTMP server.</p>
        </div>

        <div className="hero-stage">
          <div className="mock" role="img" aria-label="Example of a ForeverStream 24/7 channel with a rerun playing and chat beside it">
            <div className="mock-player">
              <div className="mock-scene" />
              <span className="mock-badge"><span className="live-dot" /> 24/7 Rerun</span>
              <span className="mock-viewers">128 watching</span>
              <div className="mock-bar">
                <div className="mock-title">Speedrun night, part 2</div>
                <div className="mock-sub">Originally streamed March 14 · 1:12:40 of 3:08:11</div>
                <div className="progress"><i /></div>
              </div>
            </div>
            <aside className="mock-side">
              <div className="mock-side-head">Chat</div>
              <ul className="chat">
                <li><b>pixelfern</b> this run is so clean</li>
                <li><b>m0th</b> <span className="cmd">!next</span></li>
                <li className="bot"><b>ForeverBot</b> Up next: Community games, March. Starts in 1h 55m.</li>
                <li className="alert"><b>ForeverBot</b> The main channel just went live. Come say hi!</li>
                <li><b>sunnyside</b> omw 🏃</li>
              </ul>
              <div className="upnext"><span>Up next</span> · Community games, March</div>
            </aside>
          </div>
        </div>
      </section>

      {/* ---------- Library ---------- */}
      <section className="section" id="features">
        <div className="container">
          <div className="section-head">
            <Chip icon={<IconLibrary {...small} />}>Library</Chip>
            <h2 className="h-section">Every past stream, back on air.</h2>
            <p className="lede">
              Point ForeverStream at your videos and it builds a <span className="hl">playlist that never ends</span>.
              Nothing to babysit and nothing to restart.
            </p>
          </div>
          <div className="feature-panel">
            <ul className="feature-list" style={{ marginTop: 0 }}>
              {libraryFeatures.map((f) => (
                <li key={f.title}>
                  <span className="f-icon">{f.icon}</span>
                  <div>
                    <h3>{f.title}</h3>
                    <p>{f.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ---------- Chat & alerts ---------- */}
      <section className="section">
        <div className="container split">
          <div className="section-head">
            <Chip icon={<IconBell {...small} />}>Alerts and chat</Chip>
            <h2 className="h-section">When you go live, your rerun channel <em>says so.</em></h2>
            <p className="lede">
              ForeverStream watches your main channel and <span className="hl">sends your night owls to you</span> the
              moment you start, then keeps chat friendly while you are away.
            </p>
            <ul className="feature-list" style={{ gridTemplateColumns: "1fr 1fr" }}>
              {chatFeatures.map((f) => (
                <li key={f.title}>
                  <span className="f-icon">{f.icon}</span>
                  <div>
                    <h3>{f.title}</h3>
                    <p>{f.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <div className="card" style={{ padding: 0, overflow: "hidden" }}>
            <div className="mock-side-head">Rerun channel chat</div>
            <ul className="chat" style={{ padding: 18, gap: 12, fontSize: 14 }}>
              <li><b>quietkeys</b> <span className="cmd">!now</span></li>
              <li className="bot"><b>ForeverBot</b> Now playing: Building a cozy base (from Feb 2). 41 minutes left.</li>
              <li><b>quietkeys</b> <span className="cmd">!vote 2</span></li>
              <li className="bot"><b>ForeverBot</b> Vote counted. Option 2 leads with 7 votes.</li>
              <li className="alert"><b>ForeverBot</b> 🔴 The main channel is live right now: Late night ranked. Jump over and say hi.</li>
              <li><b>driftwood</b> <span className="cmd">!live</span></li>
              <li className="bot"><b>ForeverBot</b> Live now for 6 minutes. Link pinned above.</li>
            </ul>
          </div>
        </div>
      </section>

      {/* ---------- Extension ---------- */}
      <section className="section">
        <div className="container split">
          <div className="ext-stage" aria-hidden="true">
            <div className="browser">
              <div className="browser-top">
                <i /><i /><i />
                <span className="url" />
                <span className="ext-btn"><LogoMark size={16} /></span>
              </div>
              <div className="browser-body" />
            </div>
            <div className="popup">
              <div className="popup-head">
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><LogoMark size={20} /> ForeverStream</span>
                <span className="pill-live"><span className="live-dot" /> On air</span>
              </div>
              <div className="popup-row">
                <small>Now playing</small>
                Speedrun night, part 2
                <div className="progress" style={{ marginTop: 8 }}><i /></div>
              </div>
              <div className="popup-row"><small>Up next</small>Community games, March</div>
              <div className="popup-row"><small>Main channel</small>Offline · last live 9 hours ago</div>
              <div className="popup-actions">
                <span className="btn btn-primary btn-sm" style={{ flex: 1 }}>Watch</span>
                <span className="btn btn-secondary btn-sm">Skip</span>
              </div>
            </div>
          </div>
          <div className="section-head">
            <Chip icon={<IconPuzzle {...small} />}>Chrome extension</Chip>
            <h2 className="h-section">The guide that lives in your toolbar.</h2>
            <p className="lede">
              See what is playing, what is next and whether you are live, <span className="hl">without opening a tab</span>.
              Get a desktop notification when the main channel starts.
            </p>
            <div className="hero-ctas" style={{ justifyContent: "flex-start" }}>
              <a className="btn btn-primary" href="/extension">Get the extension</a>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- Dashboard ---------- */}
      <section className="section">
        <div className="container">
          <div className="section-head">
            <Chip icon={<IconGauge {...small} />}>Dashboard</Chip>
            <h2 className="h-section">Run the channel <em>together.</em></h2>
            <p className="lede">
              Everyone signs in with a <span className="hl">code sent to their email</span>, no passwords to share, and sees
              the numbers that tell you the channel is working.
            </p>
          </div>
          <div className="grid-2" style={{ marginTop: 48 }}>
            <div className="card">
              <div className="card-kicker">Channels</div>
              <h3>Several channels on one server.</h3>
              <p>Run your gameplay archive and a music channel side by side, each with its own videos, destinations, chat bot and numbers.</p>
            </div>
            <div className="card">
              <div className="card-kicker">Sign in</div>
              <h3>Email codes, not passwords.</h3>
              <p>Type your email, get a six-digit code, and you are in. Codes work once and expire in ten minutes.</p>
            </div>
            <div className="card">
              <div className="card-kicker">Analytics</div>
              <h3>Uptime, viewers and chat.</h3>
              <p>Hours on air, average and peak viewers, chat activity and your most aired videos, over a day, a week or three months.</p>
            </div>
            <div className="card">
              <div className="card-kicker">Team</div>
              <h3>Several accounts, three roles.</h3>
              <p>Owners manage the team, editors run the library and the stream, and viewers can look without changing anything.</p>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- Auto clips (coming soon) ---------- */}
      <section className="section" id="clips">
        <div className="container split">
          <div className="section-head">
            <span className="chip"><span className="chip-icon"><IconSpark {...small} /></span>Auto clips · Coming soon</span>
            <h2 className="h-section">Your best moments, <em>clipped for you.</em></h2>
            <p className="lede">
              Auto clips will watch your streams for the moments worth sharing and turn them into{" "}
              <span className="hl">vertical clips ready for social feeds</span>. It isn&apos;t available yet.
            </p>
            <ul className="feature-list" style={{ gridTemplateColumns: "1fr 1fr" }}>
              {[
                { icon: <IconChat />, title: "Finds the moments.", body: "Spikes in chat, sudden volume and other stream signals mark what's worth clipping." },
                { icon: <IconGauge />, title: "Preset sensitivity.", body: "Pick a preset, or tune how big a spike must be and how long each clip runs." },
                { icon: <IconFilm />, title: "Laid out for phones.", body: "Your webcam and the game view are placed in a vertical layout made for short video." },
                { icon: <IconBroadcast />, title: "Posted to your feeds.", body: "Send clips to the social channels you connect, or keep them for review first." },
              ].map((f) => (
                <li key={f.title}>
                  <span className="f-icon">{f.icon}</span>
                  <div>
                    <h3>{f.title}</h3>
                    <p>{f.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <div className="clip-stage" aria-hidden="true">
            <div className="clip-phone">
              <span className="clip-soon">Coming soon</span>
              <div className="clip-cam" />
              <div className="clip-game" />
              <div className="clip-caption">That clutch at 2:14</div>
            </div>
            <div className="clip-meter">
              <small>Chat activity</small>
              <div className="clip-bars">{[3, 4, 3, 5, 4, 6, 5, 14, 18, 16, 7, 5, 4].map((h, i) => <i key={i} style={{ height: `${h * 5}%` }} className={h > 10 ? "hot" : ""} />)}</div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- Destinations ---------- */}
      <section className="section">
        <div className="container">
          <div className="section-head">
            <Chip icon={<IconBroadcast {...small} />}>Every platform</Chip>
            <h2 className="h-section">One encode, every destination.</h2>
            <p className="lede">
              ForeverStream encodes once and <span className="hl">sends the same stream to several places</span> at the
              same time, so extra platforms cost you no extra CPU.
            </p>
          </div>
          <div className="grid-4" style={{ marginTop: 48 }}>
            {[
              { k: "Twitch", t: "Twitch", b: "Paste your stream key. Chat bot and alerts work here." },
              { k: "YouTube", t: "YouTube Live", b: "Paste the key from YouTube Studio for a permanent live stream." },
              { k: "Kick", t: "Kick", b: "Use the RTMPS address and key from your Kick dashboard." },
              { k: "Custom", t: "Any RTMP server", b: "Your own server, a restream service, or a local OBS for testing." },
            ].map((d) => (
              <div className="card" key={d.k}>
                <div className="card-kicker">{d.k}</div>
                <h3>{d.t}</h3>
                <p>{d.b}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- Stay on air ---------- */}
      <section className="section">
        <div className="container">
          <div className="section-head">
            <Chip icon={<IconShield {...small} />}>Reliability</Chip>
            <h2 className="h-section">Built to stay on air.</h2>
            <p className="lede">
              A 24/7 channel is only worth it if it is <span className="hl">actually there at 4 a.m.</span> These are the
              parts that keep it there.
            </p>
          </div>
          <div className="grid-2" style={{ marginTop: 48 }}>
            {stayOnAir.map((s) => (
              <div className="card" key={s.title}>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- How it works ---------- */}
      <section className="section" id="how">
        <div className="container">
          <div className="section-head">
            <Chip icon={<IconLoop {...small} />}>How it works</Chip>
            <h2 className="h-section">From your archive to a channel that <em>never ends.</em></h2>
          </div>
          <div className="flow">
            <div className="flow-step">
              <span className="flow-num">1</span>
              <h3>Sources</h3>
              <ul><li>A media folder</li><li>Direct video links</li><li>YouTube and Twitch imports</li></ul>
            </div>
            <div className="flow-arrow"><IconArrow /></div>
            <div className="flow-step">
              <span className="flow-num">2</span>
              <h3>Library</h3>
              <ul><li>Titles and lengths</li><li>Enable or skip items</li><li>Watched counts</li></ul>
            </div>
            <div className="flow-arrow"><IconArrow /></div>
            <div className="flow-step">
              <span className="flow-num">3</span>
              <h3>Playlist</h3>
              <ul><li>Order or shuffle</li><li>Queue and votes</li><li>Stingers between items</li></ul>
            </div>
            <div className="flow-arrow"><IconArrow /></div>
            <div className="flow-step">
              <span className="flow-num">4</span>
              <h3>On air</h3>
              <ul><li>Twitch, YouTube, Kick</li><li>Chat bot and alerts</li><li>Status for the extension</li></ul>
            </div>
          </div>

          <ol className="steps">
            <li><h3>Run the container.</h3><p>One Docker command on any small server, home PC or NAS.</p></li>
            <li><h3>Add your videos.</h3><p>Copy files into the media folder or import past broadcasts.</p></li>
            <li><h3>Add a destination.</h3><p>Paste the stream key of the second channel you set up for reruns.</p></li>
            <li><h3>Press start.</h3><p>The dashboard shows what is playing. The extension shows it everywhere else.</p></li>
          </ol>

          <pre className="code" style={{ marginTop: 24 }}>
            <span className="c"># Run ForeverStream on any machine with Docker</span>{"\n"}
            <span className="p">$ </span>git clone {REPO_URL}.git{"\n"}
            <span className="p">$ </span>cd ForeverStream/apps/server{"\n"}
            <span className="p">$ </span>docker compose up -d{"\n"}
            <span className="c"># Open http://localhost:8080 and sign in with your admin token</span>
          </pre>
        </div>
      </section>

      {/* ---------- Pricing ---------- */}
      <section className="section" id="pricing">
        <div className="container">
          <div className="section-head">
            <Chip icon={<IconKey {...small} />}>Pricing</Chip>
            <h2 className="h-section">Free, because you run it.</h2>
            <p className="lede">ForeverStream is open source. The only cost is the machine you run it on.</p>
          </div>
          <div className="plans">
            <div className="plan featured">
              <div className="plan-name">Self-hosted <span className="plan-tag">Everything</span></div>
              <div className="plan-price">$0<span>forever</span></div>
              <p>The full server, dashboard, chat bot and extension.</p>
              <a className="btn btn-primary" href="/self-host">Install guide</a>
              <ul className="checks">
                {["Several channels per server", "Unlimited library", "Twitch, YouTube, Kick and custom RTMP", "Go-live alerts and chat bot", "Chat voting and stingers", "Chrome extension"].map((c) => (
                  <li key={c}><IconCheck width={18} height={18} />{c}</li>
                ))}
              </ul>
            </div>
            <div className="plan">
              <div className="plan-name">What you need</div>
              <div className="plan-price" style={{ fontSize: 32 }}>A small server</div>
              <p>Passing files through as they are needs very little. Re-encoding to 1080p60 needs about 4 CPU cores.</p>
              <ul className="checks">
                {["Docker, or Node 20 and ffmpeg", "Upload speed above your bitrate", "Disk space for your library"].map((c) => (
                  <li key={c}><IconServer width={18} height={18} />{c}</li>
                ))}
              </ul>
            </div>
            <div className="plan">
              <div className="plan-name">Contribute</div>
              <div className="plan-price" style={{ fontSize: 32 }}>Open source</div>
              <p>Found a bug or want a feature? Open an issue or a pull request on GitHub.</p>
              <a className="btn btn-secondary" href={REPO_URL}>View on GitHub</a>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- FAQ ---------- */}
      <section className="section" id="faq">
        <div className="container">
          <div className="section-head">
            <h2 className="h-section">Questions, answered.</h2>
          </div>
          <div className="faq">
            {[
              ["Is a 24/7 rerun channel allowed?", "Platforms generally allow rerun channels of content you own when they are clearly labelled and not used to fake views. Read your platform's current rules before you start. ForeverStream tags titles as reruns by default and never adds viewers."],
              ["Do I need a second account?", "Yes. Run reruns on a separate channel so your main channel stays yours. ForeverStream watches the main channel and points viewers to it when you go live."],
              ["What does it run on?", "Any Linux, macOS or Windows machine that runs Docker, or Node 20 with ffmpeg. A small cloud server works well because it stays online."],
              ["Can I import my old broadcasts?", "Yes. Paste a YouTube or Twitch video link and ForeverStream downloads it into your library with yt-dlp, which ships in the Docker image. Only import videos you own."],
              ["Can it save my live streams too?", "Yes. Stream from OBS to your ForeverStream server and it records with FFmpeg, passes the stream on to Twitch or Kick, then saves an MP4 to YouTube (private or unlisted), your own cloud storage, or the 24/7 library. It only records streams you send it."],
              ["What happens when a platform ends my broadcast?", "Some platforms stop very long broadcasts. ForeverStream restarts the output before that limit, on a timer you set, and resumes the current video from where it was."],
              ["Is the dashboard safe to expose to the internet?", "People sign in with a one-time code sent to their email, and each account has a role. Scripts can use the admin token. Only the read-only status feed is public, so the extension and overlays can read it. Put the dashboard behind HTTPS if it faces the internet."],
            ].map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- CTA ---------- */}
      <section className="cta">
        <h2 className="h-section" style={{ marginTop: 0 }}>Keep the lights on <em>tonight.</em></h2>
        <p className="lede">Set it up once. Your archive does the streaming from here.</p>
        <div className="hero-ctas">
          <a className="btn btn-light" href="/self-host">Self-host free <IconArrow /></a>
          <a className="btn btn-ghost-light" href="/extension">Get the extension</a>
        </div>
      </section>
    </>
  );
}
