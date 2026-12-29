import type { Channel, Collection, Listing, Video } from "../channels";
import { IconFilm, IconPlay } from "./Icons";
import { SortSelect } from "./SortSelect";
import { VodPlayer } from "./VodPlayer";

interface Query { q: string; sort: string; page: number }
const VIDEO_SORTS = [["newest", "Newest first"], ["oldest", "Oldest first"], ["longest", "Longest first"]];
const COLLECTION_SORTS = [["recent", "Recently streamed"], ["most", "Most videos"], ["name", "Name"]];

const day = (t: number) => new Date(t).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "UTC" });
const count = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;
export function clock(sec: number) {
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(sec / 3600);
  return h ? `${h}:${pad(Math.floor(sec / 60) % 60)}:${pad(sec % 60)}` : `${Math.floor(sec / 60)}:${pad(sec % 60)}`;
}
const site = (link: string) => new URL(link).hostname.replace(/^www\./, "");

function ChannelHeader({ channel, tab }: { channel: Channel; tab: "videos" | "library" }) {
  const base = `/channel/${channel.slug}`;
  return (
    <>
      {!channel.published && <p className="ch-notice"><b>Only you can see this page.</b> <a href="/account/channel">Publish it</a> when it&apos;s ready.</p>}
      <header className="ch-head">
        <h1>{channel.name}</h1>
        {channel.about && <p>{channel.about}</p>}
        {channel.links.length > 0 && (
          <ul className="ch-links" aria-label="Links">
            {channel.links.map((l, i) => <li key={i}><a href={l} rel="nofollow noreferrer ugc">{site(l)}</a></li>)}
          </ul>
        )}
      </header>
      <nav className="ch-tabs" aria-label={channel.name}>
        <a href={base} aria-current={tab === "videos" ? "page" : undefined}>Videos</a>
        <a href={`${base}/library`} aria-current={tab === "library" ? "page" : undefined}>Library</a>
      </nav>
    </>
  );
}

/** A plain form, so searching works without scripts and every result has its own address. */
function Finder({ label, query, sorts }: { label: string; query: Query; sorts: string[][] }) {
  return (
    <form className="ch-find field" role="search">
      <input type="search" name="q" defaultValue={query.q} placeholder={label} aria-label={label} />
      <SortSelect value={query.sort} options={sorts} />
      <button className="btn btn-secondary" type="submit">Search</button>
    </form>
  );
}

function Pager({ list, query }: { list: Listing<unknown>; query: Query }) {
  if (list.pages < 2) return null;
  const href = (page: number) => `?${new URLSearchParams({ ...(query.q ? { q: query.q } : {}), sort: query.sort, page: String(page) })}`;
  const near = [...new Set([1, list.page - 1, list.page, list.page + 1, list.pages])].filter((p) => p >= 1 && p <= list.pages);
  return (
    <nav className="ch-pager" aria-label="Pages">
      {list.page > 1 && <a href={href(list.page - 1)}>Previous</a>}
      {near.map((p, i) => (
        <span key={p}>
          {i > 0 && p - near[i - 1] > 1 && <span aria-hidden>…</span>}
          <a href={href(p)} aria-label={`Page ${p}`} aria-current={p === list.page ? "page" : undefined}>{p}</a>
        </span>
      ))}
      {list.page < list.pages && <a href={href(list.page + 1)}>Next</a>}
    </nav>
  );
}

const Picture = ({ src }: { src: string | null }) => (src ? <img src={src} alt="" loading="lazy" /> : <IconFilm size={28} />);

function VideoGrid({ base, videos }: { base: string; videos: Video[] }) {
  return (
    <ul className="ch-videos">
      {videos.map((v) => (
        <li key={v.id}>
          <a href={`${base}/watch/${v.id}`}>
            <span className="ch-picture"><Picture src={v.poster} />{v.durationSec !== null && <small>{clock(v.durationSec)}</small>}</span>
            <b>{v.title}</b>
            <span>{day(v.date)}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function ChannelVideos({ channel, collection, query, list }: { channel: Channel; collection?: { slug: string; name: string }; query: Query; list: Listing<Video> }) {
  const base = `/channel/${channel.slug}`;
  return (
    <div className="container ch tone-blue">
      <ChannelHeader channel={channel} tab={collection ? "library" : "videos"} />
      <div className="ch-bar">
        <div>
          {collection && <a className="ch-back" href={`${base}/library`}>All collections</a>}
          <h2>{collection ? collection.name : "Videos"} <small>{count(list.total, "video")}</small></h2>
        </div>
        <Finder label="Search videos" query={query} sorts={VIDEO_SORTS} />
      </div>
      {list.items.length ? <VideoGrid base={base} videos={list.items} /> : <p className="ch-empty">{query.q ? `No videos match "${query.q}".` : "No videos here yet."}</p>}
      <Pager list={list} query={query} />
    </div>
  );
}

export function ChannelLibrary({ channel, query, list }: { channel: Channel; query: Query; list: Listing<Collection> }) {
  const base = `/channel/${channel.slug}/library`;
  return (
    <div className="container ch tone-blue">
      <ChannelHeader channel={channel} tab="library" />
      <div className="ch-bar">
        <h2>Library <small>{count(list.total, "collection")}</small></h2>
        <Finder label="Search collections" query={query} sorts={COLLECTION_SORTS} />
      </div>
      {list.items.length ? (
        <ul className="ch-covers">
          {list.items.map((c) => (
            <li key={c.id}>
              <a href={`${base}/${encodeURIComponent(c.slug)}`}>
                <span className="ch-picture"><Picture src={c.poster} /></span>
                <b>{c.name}</b>
                <span>{count(c.count, "video")}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : <p className="ch-empty">{query.q ? `No collections match "${query.q}".` : "No collections yet."}</p>}
      <Pager list={list} query={query} />
    </div>
  );
}

export function ChannelWatch({ channel, video, src, collections, more }: { channel: Channel; video: Video; src: string; collections: Array<{ slug: string; name: string }>; more: Video[] }) {
  const base = `/channel/${channel.slug}`;
  return (
    <div className="container ch tone-blue">
      <a className="ch-back" href={base}>{channel.name}</a>
      <VodPlayer key={video.id} src={src} poster={video.poster} title={video.title} />
      <h1 className="ch-title">{video.title}</h1>
      <p className="ch-meta">Streamed {day(video.date)}{video.durationSec !== null && `, ${clock(video.durationSec)} long`}</p>
      {collections.length > 0 && (
        <ul className="ch-links" aria-label="Collections">
          {collections.map((c) => <li key={c.slug}><a href={`${base}/library/${encodeURIComponent(c.slug)}`}>{c.name}</a></li>)}
        </ul>
      )}
      {more.length > 0 && (
        <>
          <div className="ch-bar"><h2>More from {channel.name}</h2><a className="btn btn-secondary btn-sm" href={base}><IconPlay /> All videos</a></div>
          <VideoGrid base={base} videos={more} />
        </>
      )}
    </div>
  );
}
