import { existsSync } from "node:fs";
import { join } from "node:path";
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
  IconPlus,
  IconPuzzle,
  IconServer,
  IconShield,
  IconShuffle,
  IconSpark,
  IconVote,
  IconHome,
  IconMoon,
  IconPlay,
  IconNext,
  IconUser,
} from "./components/Icons";
import { LogoMark } from "./components/Logo";
import { ClipPlayer } from "./components/ClipPlayer";
import { KickHome } from "./components/KickHome";
import { SalesEmail } from "./components/SalesEmail";
import { SalesForm } from "./components/SalesForm";
import { MockFrame } from "./components/Device";
import { LoopVideo } from "./components/LoopVideo";
import { ShortPlayer } from "./components/ShortPlayer";
import { SectionLabel } from "./components/SectionLabel";
import { Shot } from "./components/Shot";
import { Sky } from "./components/Sky";
import { TwitchChat } from "./components/TwitchChat";
import { alertsChat, heroChat } from "./chat-lines";
import { features, type Feature } from "./features";
import { HOSTED, REPO_URL } from "./site";
import type { ChatLine } from "./components/TwitchChat";

const CLIP = "ShySavoryWerewolfTTours-gtkYnILCafbYWyMJ";
/** Video files supplied by the clip owners. Without them the page falls back to the Twitch and YouTube players. */
const ownVideo = (name: string) => (existsSync(join(process.cwd(), "public", "clips", name)) ? `/clips/${name}` : "");
const HERO_VIDEO = ownVideo("hero.mp4");
const SHORT_VIDEO = ownVideo("short.mp4");

const libraryFeatures = [
  { icon: <IconLibrary />, title: "Any video you own.", body: "Drop files in a folder, paste a direct link, or import a past broadcast from YouTube or Twitch." },
  { icon: <IconShuffle />, title: "Your play order.", body: "Oldest to newest, newest first, shuffle, or a weighted shuffle that keeps repeats far apart." },
  { icon: <IconFilm />, title: "Stinger between videos.", body: "Play a short intro clip between every rerun so viewers know a new one is starting." },
  { icon: <IconClock />, title: "Plan the week.", body: "Play a folder at set times, or bump one video to play next from the dashboard.", feature: "SCHEDULE" },
  { icon: <IconGauge />, title: "Pick your quality.", body: "Stream your files as they are, or re-encode to 720p30, 1080p30 or 1080p60 with one setting." },
  { icon: <IconLoop />, title: "It never runs dry.", body: "When the library ends, the rotation starts again, reshuffled if you like." },
];

const chatFeatures = [
  { icon: <IconBell />, title: "Go-live alerts.", body: "When your main channel goes live, the 24/7 channel posts in chat and in Discord within a minute.", feature: "LIVE_ALERTS" },
  { icon: <IconChat />, title: "Chat commands.", body: "Viewers type !now, !next or !live and the bot answers with what is playing and where you are.", feature: "CHAT_BOT" },
  { icon: <IconVote />, title: "Chat picks what is next.", body: "Open a vote and let viewers choose the next rerun from three options.", feature: "CHAT_BOT" },
  { icon: <IconSpark />, title: "Your own wording.", body: "Every bot message is a template you write, with fields for the title, time left and your link.", feature: "CHAT_BOT" },
];

const desktopFeatures = [
  { icon: <IconLibrary />, title: "Your archive, as pictures.", body: "Add a folder and every video shows up with a thumbnail, its length and how often it has aired." },
  { icon: <IconBroadcast />, title: "Streams from your computer.", body: "No Docker and no server to rent. The channel stays on air while the app is open and the computer is awake." },
  { icon: <IconMoon />, title: "Light or dark.", body: "Pick a look, or let it follow your computer." },
];

const phoneFeatures = [
  { icon: <IconPlay />, title: "Start, skip or stop.", body: "The controls stay at the bottom of the screen on every page." },
  { icon: <IconNext />, title: "Choose what plays next.", body: "Search your videos, line one up, or take one out of the rotation." },
  { icon: <IconVote />, title: "See how it is doing.", body: "Time on air, viewers and chat activity, from the last day to the last three months.", feature: "ANALYTICS" },
];

const stayOnAir = [
  { title: "Restarts before the time limit.", body: "Platforms end very long broadcasts. ForeverStream reconnects on its own schedule and picks the video up where it left off." },
  { title: "Recovers from crashes.", body: "If the encoder or your connection drops, it retries with backoff and resumes from the last position." },
  { title: "Clearly labelled reruns.", body: "Stream titles carry a rerun tag by default, so nobody mistakes the channel for you being live." },
  { title: "Only what you own.", body: "Built for your own broadcasts and content you have rights to. There are no view bots and no fake viewers." },
];

/** A row that belongs to a feature shows only while that feature is switched on. */
type Row = { feature?: string };
const shown = <T extends Row>(rows: T[], on: Record<Feature, boolean>) => rows.filter((r) => !r.feature || on[r.feature as Feature]);

/** The demo chat without the bot's answers to commands, for while the chat bot is switched off. Go-live alerts stay. */
const withoutBot = (lines: ChatLine[]) => lines.filter((l) => !l.text.startsWith("!") && (l.user !== "ForeverBot" || l.announce));

export default function Home() {
  const f = features();
  const botChat = (lines: ChatLine[]) => (f.CHAT_BOT ? lines : withoutBot(lines));
  return (
    <>
      {/* ---------- Hero ---------- */}
      <section className="hero">
        <Sky />
        <div className="rise">
          <SectionLabel>On air, around the clock</SectionLabel>
          <h1 className="h-hero">
            Your channel, live <em>while you sleep.</em>
          </h1>
          <p className="lede">
            ForeverStream replays your past broadcasts on a second channel you own,{" "}
            <span className="hl">24 hours a day</span>, and tells that audience the moment you go live for real.
          </p>
          <div className="hero-ctas">
            <a className="btn btn-primary" href="/self-host">
              Self-host free
            </a>
            <a className="btn btn-secondary" href="#how">
              See how it works
              <span className="btn-disc"><IconArrow width={14} height={14} style={{ transform: "rotate(90deg)" }} /></span>
            </a>
          </div>
          <p className="hero-note">Open source. Streams to Twitch, YouTube, Kick or any RTMP server.</p>
        </div>

        <MockFrame device="iPad Pro" color="space-black" landscape className="hero-stage rise" style={{ "--d": "0.16s" } as React.CSSProperties}>
          <div className="wallpaper" aria-hidden="true" />
          <div className="mock">
            <div className="mock-main">
              {HERO_VIDEO ? <div className="mock-player"><LoopVideo src={HERO_VIDEO} title="Clip of xQc playing CS:GO" /></div> : <ClipPlayer clip={CLIP} title="Clip of xQc playing CS:GO, on Twitch" />}
              <div className="mock-channel">
                <span className="mock-avatar"><LogoMark size={44} /></span>
                <div>
                  <div className="mock-name">foreverstream_demo</div>
                  <div className="mock-title">The CS:GO teammate clip, again</div>
                  <div className="mock-tags"><span>Counter-Strike</span><span>Rerun</span><span>24/7</span></div>
                </div>
                <span className="mock-viewers"><span className="live-dot" /> 1,284</span>
              </div>
            </div>
            <TwitchChat className="mock-side" lines={botChat(heroChat)} pace={900} start={16} />
          </div>
        </MockFrame>
        <p className="hero-credit">
          Demo with a simulated chat and viewer count. Clip: <a href={`https://clips.twitch.tv/${CLIP}`}>xQc on Twitch</a>, who is not affiliated with ForeverStream.
        </p>
      </section>

      {/* ---------- Library ---------- */}
      <section className="section tone-blue" id="features">
        <div className="container">
          <div className="section-head">
            <SectionLabel icon={<IconLibrary />}>Library</SectionLabel>
            <h2 className="h-section">Every past stream, back on air.</h2>
            <p className="lede">
              Point ForeverStream at your videos and it builds a <span className="hl">playlist that never ends</span>.
              Nothing to babysit and nothing to restart.
            </p>
            <p className="guide-link"><a href="/docs/library">How the library works <IconArrow /></a></p>
          </div>
          <ul className="feature-list">
            {shown(libraryFeatures, f).map((f) => (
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
      </section>

      {/* ---------- Chat & alerts ---------- */}
      {(f.CHAT_BOT || f.LIVE_ALERTS) && (
      <section className="section tone-rose">
        <div className="container split">
          <div className="section-head">
            <SectionLabel icon={<IconBell />}>Alerts and chat</SectionLabel>
            <h2 className="h-section">When you go live, your rerun channel <em>says so.</em></h2>
            <p className="lede">
              ForeverStream watches your main channel and <span className="hl">sends your night owls to you</span> the
              moment you start{f.CHAT_BOT ? ", then keeps chat friendly while you are away" : ""}.
            </p>
            <p className="guide-link"><a href="/docs/chat">How the bot and alerts work <IconArrow /></a></p>
            <ul className="feature-rows">
              {shown(chatFeatures, f).map((f) => (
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
          <div className="stage chat-stage">
            <TwitchChat className="chat-window" lines={botChat(alertsChat)} pace={2200} start={11} />
          </div>
        </div>
      </section>
      )}

      {/* ---------- Extension ---------- */}
      <section className="section tone-violet">
        <div className="container split flip">
          <div className="stage ext-stage" aria-hidden="true">
            <div className="browser">
              <div className="browser-top">
                <i /><i /><i />
                <span className="url" />
                <span className="ext-btn"><LogoMark size={16} /></span>
              </div>
              <div className="browser-body"><KickHome /></div>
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
            <SectionLabel icon={<IconPuzzle />}>Chrome extension</SectionLabel>
            <h2 className="h-section">The guide that lives in your toolbar.</h2>
            <p className="lede">
              See what is playing, what is next and whether you are live, <span className="hl">without opening a tab</span>.
              Get a desktop notification when the main channel starts.
            </p>
            <div className="hero-ctas">
              <a className="btn btn-primary" href="/extension">Get the extension</a>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- Dashboard ---------- */}
      <section className="section tone-sky">
        <div className="container">
          <div className="section-head">
            <SectionLabel icon={<IconGauge />}>Dashboard</SectionLabel>
            <h2 className="h-section">Run the channel <em>together.</em></h2>
            <p className="lede">
              Everyone signs in with a <span className="hl">code sent to their email</span>, no passwords to share, and sees
              the numbers that tell you the channel is working.
            </p>
            {(f.TEAM || f.CHANNELS) && <p className="guide-link"><a href="/docs/team">How roles and channels work <IconArrow /></a></p>}
          </div>
          <div className="grid-2">
            {f.CHANNELS && <div className="card">
              <div className="card-kicker">Channels</div>
              <h3>Several channels on one server.</h3>
              <p>Run your gameplay archive and a music channel side by side, each with its own videos, destinations{f.CHAT_BOT ? ", chat bot" : ""} and numbers.</p>
            </div>}
            <div className="card">
              <div className="card-kicker">Sign in</div>
              <h3>Email codes, not passwords.</h3>
              <p>Type your email, get a six-digit code, and you are in. Codes work once and expire in ten minutes.</p>
            </div>
            {f.ANALYTICS && <div className="card">
              <div className="card-kicker">Analytics</div>
              <h3>Uptime, viewers and chat.</h3>
              <p>Hours on air, average and peak viewers, chat activity and your most aired videos, over a day, a week or three months.</p>
            </div>}
            {f.TEAM && <div className="card">
              <div className="card-kicker">Team</div>
              <h3>Several accounts, three roles.</h3>
              <p>Owners manage the team, editors run the library and the stream, and viewers can look without changing anything.</p>
            </div>}
          </div>
        </div>
      </section>

      {/* ---------- Desktop app ---------- */}
      <section className="section tone-blue" id="desktop">
        <div className="container">
          <div className="section-head">
            <SectionLabel icon={<IconHome />} tag="Coming soon">Desktop app</SectionLabel>
            <h2 className="h-section">Your whole channel, <em>in one window.</em></h2>
            <p className="lede">
              ForeverStream for Mac and Windows runs the channel <span className="hl">right on your own computer</span>.
              It isn&apos;t available to download yet.
            </p>
          </div>
          <div className="stage app-stage">
            <Shot name="app-library" width={2440} height={1580} alt="The ForeverStream app's library: six past streams with thumbnails, lengths and Play next buttons, beside a list of channels." />
          </div>
          <ul className="feature-list">
            {desktopFeatures.map((f) => (
              <li key={f.title}>
                <span className="f-icon">{f.icon}</span>
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </li>
            ))}
          </ul>
          <p className="hero-credit" style={{ textAlign: "center", marginTop: 32 }}>Also coming to the Mac app: sending your live stream straight from OBS.</p>
        </div>
      </section>

      {/* ---------- Live viewer counts ---------- */}
      <section className="section tone-rose" id="viewers">
        <div className="container split">
          <div className="section-head">
            <SectionLabel>Live at a glance</SectionLabel>
            <h2 className="h-section">Know who is watching <em>right now.</em></h2>
            <p className="lede">
              In the desktop app, every channel that is live on Twitch wears{" "}
              <span className="hl">a red bubble with its viewer count</span>. What is playing, what is next and whether
              your main channel is live sit right beside it.
            </p>
          </div>
          <div className="stage live-stage">
            <Shot name="app-live" width={1640} height={1140} alt="The app's overview with sample channels: Night Owl Reruns is on air with 1.3K viewers and Speedrun Archive with 37." />
          </div>
        </div>
      </section>

      {/* ---------- Auto clips (coming soon) ---------- */}
      {f.AUTO_CLIPS && (
      <section className="section tone-amber" id="clips">
        <div className="container split">
          <div className="section-head">
            <SectionLabel icon={<IconSpark />} tag="Coming soon">Auto clips</SectionLabel>
            <h2 className="h-section">Your best moments, <em>clipped for you.</em></h2>
            <p className="lede">
              Auto clips will watch your streams for the moments worth sharing and turn them into{" "}
              <span className="hl">vertical clips ready for social feeds</span>. It isn&apos;t available yet.
            </p>
            <ul className="feature-rows">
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
          <div className="stage clip-stage">
            <div className="clip-phone">
              <MockFrame device="iPhone 18 Pro" color="silver">
                <div className="clip-screen">
                  {SHORT_VIDEO ? <div className="short-player"><LoopVideo src={SHORT_VIDEO} title="A vertical clip of xQc playing Counter-Strike" /></div> : <ShortPlayer id="8G28XJVxa9U" title="A vertical clip of xQc playing Counter-Strike, on YouTube" />}
                  <p className="clip-by">Clip: <a href="https://www.youtube.com/shorts/8G28XJVxa9U">@valvesrejuicer</a> on YouTube</p>
                </div>
              </MockFrame>
            </div>
            <div className="clip-meter" aria-hidden="true">
              <small>Chat activity</small>
              <div className="clip-bars">{[3, 4, 3, 5, 4, 6, 5, 14, 18, 16, 7, 5, 4].map((h, i) => <i key={i} style={{ height: `${h * 5}%` }} className={h > 10 ? "hot" : ""} />)}</div>
            </div>
          </div>
        </div>
      </section>

      )}

      {/* ---------- Destinations ---------- */}
      <section className="section tone-slate">
        <div className="container">
          <div className="section-head">
            <SectionLabel icon={<IconBroadcast />}>Every platform</SectionLabel>
            <h2 className="h-section">One encode, every destination.</h2>
            <p className="lede">
              ForeverStream encodes once and <span className="hl">sends the same stream to several places</span> at the
              same time, so extra platforms cost you no extra CPU.
            </p>
            <p className="guide-link"><a href="/docs/broadcast">How destinations and quality work <IconArrow /></a></p>
          </div>
          <div className="grid-4">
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
      <section className="section tone-emerald">
        <div className="container">
          <div className="section-head">
            <SectionLabel icon={<IconShield />}>Reliability</SectionLabel>
            <h2 className="h-section">Built to stay on air.</h2>
            <p className="lede">
              A 24/7 channel is only worth it if it is <span className="hl">actually there at 4 a.m.</span> These are the
              parts that keep it there.
            </p>
            <p className="guide-link"><a href="/docs/broadcast#restarts">How restarts and recovery work <IconArrow /></a></p>
          </div>
          <div className="grid-2">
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
      <section className="section tone-blue" id="how">
        <div className="container">
          <div className="section-head">
            <SectionLabel icon={<IconLoop />}>How it works</SectionLabel>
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

          <pre className="code">
            <span className="c"># Run ForeverStream on any machine with Docker</span>{"\n"}
            <span className="p">$ </span>git clone {REPO_URL}.git{"\n"}
            <span className="p">$ </span>cd ForeverStream/apps/server{"\n"}
            <span className="p">$ </span>docker compose up -d{"\n"}
            <span className="c"># Open http://localhost:8080 and sign in with your admin token</span>
          </pre>
        </div>
      </section>

      {/* ---------- Pricing ---------- */}
      <section className="section tone-blue" id="pricing">
        <div className="container">
          <div className="section-head">
            <SectionLabel icon={<IconKey />}>Pricing</SectionLabel>
            <h2 className="h-section">Free, because you run it.</h2>
            <p className="lede">ForeverStream is open source. The only cost is the machine you run it on.{HOSTED && " Or let us host it."}</p>
          </div>
          <div className="plans">
            <div className="plan tone-blue">
              <div className="plan-name">Self-hosted <span className="plan-tag">Everything</span></div>
              <p>The full server, dashboard{f.CHAT_BOT ? ", chat bot" : ""} and extension.</p>
              <div className="plan-price">$0<span>forever</span></div>
              <a className="btn btn-primary" href="/self-host">Install guide</a>
              <ul className="checks">
                {[
                  f.CHANNELS && "Several channels per server",
                  "Unlimited library",
                  "Twitch, YouTube, Kick and custom RTMP",
                  [f.LIVE_ALERTS && "Go-live alerts", f.CHAT_BOT && "chat bot"].filter(Boolean).join(" and ").replace(/^./, (c) => c.toUpperCase()),
                  f.CHAT_BOT ? "Chat voting and stingers" : "Stingers between videos",
                  "Chrome extension",
                ].filter((c): c is string => !!c).map((c) => (
                  <li key={c}><IconCheck width={18} height={18} />{c}</li>
                ))}
              </ul>
            </div>
            {HOSTED && (
              <div className="plan tone-emerald">
                <div className="plan-name">Hosted</div>
                <p>No server? We run ForeverStream for you and size it to your archive.</p>
                <div className="plan-price is-words">Talk to us for pricing</div>
                <a className="btn btn-primary" href="#hosted">Talk to sales</a>
                <ul className="checks">
                  {["We run the machine", "Storage sized to your archive", "A quote for your setup"].map((c) => (
                    <li key={c}><IconCheck width={18} height={18} />{c}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="plan">
              <div className="plan-name">Contribute</div>
              <p>Found a bug or want a feature? Open an issue or a pull request on GitHub.</p>
              <div className="plan-price is-words">Open source</div>
              <a className="btn btn-secondary" href={REPO_URL}>View on GitHub</a>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- Hosted ---------- */}
      {HOSTED && (
        <section className="section tone-violet" id="hosted">
          <div className="container split split-top">
            <div className="section-head">
              <SectionLabel icon={<IconBroadcast />}>Hosted</SectionLabel>
              <h2 className="h-section">No server? <em>We can host it.</em></h2>
              <p className="lede">
                Tell us about your archive and <span className="hl">we will run ForeverStream for you</span>. The
                self-hosted version stays free.
              </p>
              <ul className="feature-rows">
                {[
                  { icon: <IconServer />, title: "We run the machine.", body: "No Docker, no updates and no home PC left on overnight." },
                  { icon: <IconLibrary />, title: "Sized to your archive.", body: "Storage is the biggest part of the cost, so a rough number helps us most." },
                  { icon: <IconChat />, title: "A quote for your setup.", body: "Your storage, quality and number of channels decide the price." },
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
            <div className="stage sales-stage">{f.SALES_FORM ? <SalesForm /> : <SalesEmail />}</div>
          </div>
        </section>
      )}

      {/* ---------- Control from anywhere (hosted) ---------- */}
      {HOSTED && f.HOSTED_DASHBOARD && (
        <section className="section tone-sky" id="anywhere">
          <div className="container split flip">
            <div className="stage phone-stage">
              <div className="clip-phone">
                <MockFrame device="iPhone 18 Pro" color="silver">
                  <div className="phone-screen"><Shot name="phone-overview" width={786} height={1596} alt="The hosted dashboard on a phone: the channel is on air, with Skip and Stop buttons." /></div>
                </MockFrame>
              </div>
              <div className="clip-phone">
                <MockFrame device="iPhone 18 Pro" color="silver">
                  <div className="phone-screen"><Shot name="phone-videos" width={786} height={1596} alt="The video list on a phone, with a switch and a Play next button for each video." /></div>
                </MockFrame>
              </div>
            </div>
            <div className="section-head">
              <SectionLabel icon={<IconUser />}>Hosted dashboard</SectionLabel>
              <h2 className="h-section">Run it from <em>any phone.</em></h2>
              <p className="lede">
                When we host your channel, you <span className="hl">log in on this website</span> from any phone or
                computer. There is nothing to install.
              </p>
              <ul className="feature-rows">
                {shown(phoneFeatures, f).map((f) => (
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
      )}

      {/* ---------- FAQ ---------- */}
      <section className="section tone-slate" id="faq">
        <div className="container faq-grid">
          <h2 className="h-section">Questions, answered.</h2>
          <div className="faq">
            {[
              ["Is a 24/7 rerun channel allowed?", "Platforms generally allow rerun channels of content you own when they are clearly labelled and not used to fake views. Read your platform's current rules before you start. ForeverStream tags titles as reruns by default and never adds viewers."],
              ["Do I need a second account?", "Yes. Run reruns on a separate channel so your main channel stays yours. ForeverStream watches the main channel and points viewers to it when you go live."],
              ["What does it run on?", "Any Linux, macOS or Windows machine that runs Docker, or Node 20 with ffmpeg. A small cloud server works well because it stays online. Passing files through as they are needs very little; re-encoding to 1080p60 needs about 4 CPU cores."],
              ["Can I import my old broadcasts?", "Yes. Paste a YouTube or Twitch video link and ForeverStream downloads it into your library with yt-dlp, which ships in the Docker image. Only import videos you own."],
              ["Can it save my live streams too?", "Yes. Stream from OBS to your ForeverStream server and it records with FFmpeg, passes the stream on to Twitch or Kick, then saves an MP4 to YouTube (private or unlisted), your own cloud storage, or the 24/7 library. It only records streams you send it."],
              ["What happens when a platform ends my broadcast?", "Some platforms stop very long broadcasts. ForeverStream restarts the output before that limit, on a timer you set, and resumes the current video from where it was."],
              ["Is the dashboard safe to expose to the internet?", "People sign in with a one-time code sent to their email, and each account has a role. Scripts can use the admin token. Only the read-only status feed is public, so the extension and overlays can read it. Put the dashboard behind HTTPS if it faces the internet."],
            ].map(([q, a]) => (
              <details key={q}>
                <summary>{q}<IconPlus /></summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- CTA ---------- */}
      <section className="cta">
        <h2 className="h-cta">Keep the lights on <em>tonight.</em></h2>
        <p className="lede">Set it up once. Your archive does the streaming from here.</p>
        <div className="hero-ctas">
          <a className="btn btn-primary" href="/self-host">Self-host free</a>
          <a className="btn btn-secondary" href="/extension">Get the extension</a>
        </div>
      </section>
    </>
  );
}
