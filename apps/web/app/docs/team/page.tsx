import { IconKey } from "../../components/Icons";
import { C, Guide, guideMetadata } from "../Guide";

export const metadata = guideMetadata("team");

export default function Page() {
  return (
    <Guide
      slug="team"
      icon={<IconKey />}
      title="Share the work, not the password."
      lede="Everyone signs in with their own email, and one server can run several channels."
      sections={[
        {
          id: "roles", title: "Choose a role", body: (
            <>
              <table>
                <thead><tr><th></th><th>Viewer</th><th>Editor</th><th>Owner</th></tr></thead>
                <tbody>
                  <tr><td>See what&apos;s playing, the library, uploads and analytics</td><td>Yes</td><td>Yes</td><td>Yes</td></tr>
                  <tr><td>Start, stop and skip</td><td>No</td><td>Yes</td><td>Yes</td></tr>
                  <tr><td>Change the library, destinations, schedule and settings</td><td>No</td><td>Yes</td><td>Yes</td></tr>
                  <tr><td>Review and post clips</td><td>No</td><td>Yes</td><td>Yes</td></tr>
                  <tr><td>See earnings and the server log</td><td>No</td><td>No</td><td>Yes</td></tr>
                  <tr><td>Manage channels and people</td><td>No</td><td>No</td><td>Yes</td></tr>
                </tbody>
              </table>
              <p>A role covers every channel on the server. You can&apos;t yet give someone access to only one.</p>
            </>
          ),
        },
        {
          id: "people", title: "Add and remove people", body: (
            <>
              <p>
                On the Team tab, enter an email, pick a role and press <em>Add person</em>. ForeverStream doesn&apos;t send an invitation, so send them the
                dashboard address yourself. They enter their email there and get a six-digit code.
              </p>
              <p>
                For codes to arrive by email, the server needs a mail server set in <C>SMTP_URL</C>. Without one, codes appear only in the
                server&apos;s console, which doesn&apos;t work well for a team.
              </p>
              <p>Turning off or removing an account signs that person out everywhere at once. The server always keeps at least one active owner.</p>
            </>
          ),
        },
        {
          id: "signin", title: "Sign-in", body: (
            <ul>
              <li>A code works once and lasts ten minutes. After five wrong tries, ask for a new one.</li>
              <li>You stay signed in on a device for 30 days. The Account tab lists your devices and lets you sign any of them out.</li>
              <li>The admin token has full owner access and never expires. Keep it for scripts and emergencies, and don&apos;t share it with your team.</li>
            </ul>
          ),
        },
        {
          id: "channels", title: "Run several channels", body: (
            <>
              <p>
                Owners add channels on the Channels tab, and everyone switches between them with the menu at the top. Each channel has its own videos,
                destinations, chat bot, schedule, clips and analytics. Its videos go in the folder named on the Channels tab, such as{" "}
                <C>media/speedrun-archive</C>.
              </p>
              <p>
                Channels on air at the same time each need their own CPU and upload speed. Two channels at 1080p 30fps need about twice as
                much as one. Channels that record from OBS also need a separate port each.
              </p>
              <p>
                Stop a channel before you remove it. Its videos stay in the media folder, and its settings and numbers move to{" "}
                <C>data/channels/deleted</C>, so a mistake can be undone.
              </p>
            </>
          ),
        },
        {
          id: "problems", title: "If someone can't sign in", body: (
            <ul>
              <li>The sign-in page never says whether an email has an account. Check the spelling on the Team tab.</li>
              <li>Codes are limited to one a minute and five an hour per email. Wait a little, and look in the spam folder.</li>
              <li>If nobody can sign in, use the admin token. It&apos;s in <C>ADMIN_TOKEN</C> or in <C>data/admin-token</C> on the server.</li>
            </ul>
          ),
        },
      ]}
    />
  );
}
