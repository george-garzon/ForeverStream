import { Scene } from "./Scene";

const channels = [
  { name: "pixelharbor", game: "Just Chatting", viewers: "12.1K", from: "#ffb36b", to: "#e0457b" },
  { name: "NoraPlays", game: "Speedruns", viewers: "3.4K", from: "#7cc6ff", to: "#3a5bdc" },
  { name: "latencylad", game: "Shooters", viewers: "871", from: "#c9a2ff", to: "#6a35c9" },
  { name: "cozycactus", game: "Farming Sims", viewers: "640", from: "#b4ec7a", to: "#2f8f5b" },
  { name: "TurboTess", game: "Racing", viewers: "512", from: "#ffe07a", to: "#e8742c" },
  { name: "moonmoth", game: "Music", viewers: "334", from: "#8df0dc", to: "#1f7f94" },
  { name: "rookmate", game: "Chess", viewers: "207", from: "#e3e7ee", to: "#6d7889" },
  { name: "bytebakery", game: "Cooking", viewers: "158", from: "#ffb3c7", to: "#c43d5d" },
];

const categories = [
  { name: "Just Chatting", tag: "Casual", viewers: "169K", from: "#5be36a", to: "#0c5a3a", art: "M20 28h60v40H46L32 82V68H20z" },
  { name: "Racing", tag: "Driving", viewers: "113K", from: "#ffb74a", to: "#b5311f", art: "M22 24h8v60h-8zM32 26h48L68 42l12 16H32z" },
  { name: "Chess", tag: "Strategy", viewers: "55K", from: "#58d5dc", to: "#134f74", art: "M28 26h10v8h7v-8h10v8h7v-8h10v20H62v22h10v12H28V68h10V46H28z" },
  { name: "Music", tag: "Creative", viewers: "30K", from: "#c08bff", to: "#43208f", art: "M40 24h36v44a10 10 0 1 1-8-10V38H48v36a10 10 0 1 1-8-10z" },
  { name: "Speedruns", tag: "Retro", viewers: "18K", from: "#ff86a8", to: "#7a1b4d", art: "M54 20 26 58h20l-6 28 32-42H52z" },
];

/** A cropped streaming front page, laid out like Kick's. Channels, numbers and artwork are made up. Purely decorative. */
export function KickHome() {
  return (
    <div className="kick">
      <div className="kick-nav">
        <b className="kick-word">KICK</b>
        <span className="is-on">Home</span>
        <span>Following</span>
        <span>Browse</span>
      </div>
      <div className="kick-side">
        <b>You might also like</b>
        {channels.map((c) => (
          <div className="kick-channel" key={c.name}>
            <i style={{ background: `linear-gradient(145deg, ${c.from}, ${c.to})` }} />
            <span><b>{c.name}</b>{c.game}</span>
            <em>{c.viewers}</em>
          </div>
        ))}
      </div>
      <div className="kick-main">
        <div className="kick-featured"><Scene id="ext" /></div>
        <b className="kick-heading">Top live categories</b>
        <div className="kick-cats">
          {categories.map((c) => (
            <div key={c.name}>
              <div className="kick-cover" style={{ background: `linear-gradient(160deg, ${c.from}, ${c.to})` }}>
                <em>{c.viewers}</em>
                <svg viewBox="0 0 100 100"><path d={c.art} fill="#fff" fillOpacity=".92" /></svg>
              </div>
              <b>{c.name}</b>
              <small>{c.tag}</small>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
