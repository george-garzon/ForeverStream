import { CONTACT_EMAIL } from "../site";
import { IconCheck, IconMail } from "./Icons";

const ASK = [
  "Your name",
  "Link to your channel",
  "How much storage you need, or roughly how many hours of video",
  "Where it will stream: Twitch, YouTube, Kick or somewhere else",
  "How many 24/7 channels",
  "Stream quality, for example 1080p30",
  "When you want to start",
];
const BODY = ["Name:", "Channel link:", "Storage or hours of video:", "Streams to:", "24/7 channels:", "Quality:", "Start:", "", "Anything else:", ""].join("\r\n");

/** Stands in for the hosted plan form while the SALES_FORM feature is switched off (FEATURE_SALES_FORM). */
export function SalesEmail() {
  return (
    <div className="sales-form sales-email">
      <h3>Email us <em>about hosting.</em></h3>
      <p>Include these in your email, so we can work out a quote:</p>
      <ul className="checks">
        {ASK.map((a) => <li key={a}><IconCheck width={18} height={18} />{a}</li>)}
      </ul>
      <a className="btn btn-primary" href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("ForeverStream hosting")}&body=${encodeURIComponent(BODY)}`}>
        <IconMail /> Write the email
      </a>
      <p className="field-hint">Or send it yourself to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
    </div>
  );
}
