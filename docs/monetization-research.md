# Monetizing 24/7 rerun channels: platform rules

Checked on **29 December 2026** from each platform's own help pages and API docs. These rules change often,
so the numbers the dashboard uses live in one file,
[`apps/server/src/monetization/requirements.ts`](../apps/server/src/monetization/requirements.ts), with the
same links and date. Update both when a platform changes its rules.

## The short version

| Platform | Can a 24/7 rerun channel earn? | What to watch |
| --- | --- | --- |
| Twitch | Yes, if every rerun is labelled as one. | Tick the Rerun box, start the title and go-live notice with `[Rerun]`, no Drops farming. |
| YouTube | Possibly, but the whole channel is reviewed against the reused and inauthentic content policies. | Only your own content, and live streams over 12 hours may not be archived, which can cost watch hours. |
| Kick | Subscriptions, yes. The Kick Partner Program, no. | Kick lists pre-recorded content as grounds to refuse or remove partner status. |

## YouTube

### Eligibility ([YouTube Partner Program overview](https://support.google.com/youtube/answer/72851), [expanded YPP](https://support.google.com/youtube/answer/13429240), [changes from 1 Feb 2027](https://support.google.com/youtube/answer/12843009), [YouTube blog, 10 Aug 2026](https://blog.youtube/news-and-events/youtube-partner-program-updates-2027-new-opportunities-earn/))

- **Early features** (memberships, Super Chat, Super Stickers, Super Thanks, Shopping): 500 subscribers, 3 public uploads in the last 90 days, and either 3,000 public watch hours in the last 12 months or 3 million Shorts views in the last 90 days. Unchanged in 2027. Only in the countries the expanded YPP page lists.
- **Ad and Premium revenue, until 31 January 2027:** 1,000 subscribers and either 4,000 public watch hours in the last 12 months or 10 million Shorts views in the last 90 days.
- **Ad and Premium revenue for new applicants from 1 February 2027:** 1,000 subscribers and either 8,000 public watch hours in the last 365 days or 20 million Shorts views in the last 90 days. Channels already in YPP aren't affected, but have to accept the new terms in YouTube Studio by 31 January 2027 to keep earning from the changed features.
- **Watch hours that don't count:** live streams that are unlisted, deleted or not converted to a video on demand. The page doesn't say outright that a public, archived live stream counts.
- **Rejected applications** can be appealed within 21 days, or reapplied for after 30 days (90 days after later rejections).

### Policy for rerun channels ([channel monetization policies](https://support.google.com/youtube/answer/1311392), [archive live streams](https://support.google.com/youtube/answer/6247592), [spam policy](https://support.google.com/youtube/answer/2801973))

- **Reused content** applies to the whole channel and covers live streams. Content "already on YouTube or another online source" without significant original changes isn't eligible, "even if you have permission". Rebroadcasting your own past streams isn't addressed either way.
- **Inauthentic content** (renamed from "repetitious" on 15 July 2025) covers content that's "repetitive or mass-produced".
- Reviewers look at the channel's main theme, top and newest videos and the share of watch time, so a channel whose watch time is mostly loops is judged on the loops.
- **Live archives:** streams under 12 hours can be archived automatically. A stream over 12 hours "may not be captured at all". ForeverStream restarts every 47.5 hours by default, so most of a 24/7 broadcast may never become a video, and its watch hours may not count.

## Twitch

### Eligibility ([Affiliate FAQ](https://help.twitch.tv/s/article/twitch-affiliate-program-faq), [Partner application tips](https://help.twitch.tv/s/article/tips-for-applying-to-the-partner-program), [Monetization for All, 13 May 2026](https://blog.twitch.tv/en/2026/05/13/monetization-for-all/))

- **Since May 2026** every streamer can turn on subs, Bits and Channel Points, but only Affiliates and Partners get paid out.
- **Affiliate:** 25 followers, 4 hours streamed, 4 different days, and 3 average viewers on 4 stream days, all within 30 days. 2FA is required. Monetization works on at most 5 accounts per person.
- **Partner (apply):** 6 streams with 75 or more average viewers in the last 30 days and 6 more in the 30 days before, recent past broadcasts published, and no suspension in 60 days. Embedded and front-page viewers don't count.
- **Payouts:** 50/50 sub split by default (60/40 or 70/30 through the Plus Program), $50 minimum payout.

### Policy for rerun channels ([On-Demand Content on Twitch](https://help.twitch.tv/s/article/video-on-demand), [Community Guidelines](https://safety.twitch.tv/s/article/Community-Guidelines))

- Reruns are allowed. Twitch asks you to tick **Rerun** in Edit Stream Info, start the stream title with `[Rerun]`, and start the go-live notification with `[Rerun]`.
- Since April 2020 the guidelines bar "cheating a Twitch rewards system (such as the Drops or channel points systems)", which was written for 24/7 VOD channels farming Drops.
- I couldn't find anything from Twitch that says whether rerun hours count toward the Affiliate and Partner achievements. Twitch's pages neither include nor exclude them.

## Kick

### Eligibility ([enable subscriptions](https://help.kick.com/en/articles/12273402-how-to-become-a-kick-partner-and-how-kick-streaming-works), [verification](https://help.kick.com/en/articles/7135949-how-to-become-verified-on-kick-com), [Kick Partner Program](https://help.kick.com/en/articles/8894103-how-to-join-the-kick-partner-program))

- **Subscriptions:** 5 hours streamed in total. Streamers keep 95% of sub revenue.
- **Verified:** in the last 30 days, 15 hours streamed, 50 average viewers, 100 unique chatters and 10 active subs, plus 2FA, 2 VODs in the last 7 days and no rule breaks in 30 days.
- **Kick Partner Program:** in the last 30 days, 75 average viewers, 30 hours streamed, 25 active subs, 250 unique chatters and 3 VODs, plus 250 followers and a verified channel. Meeting these lets you apply; it doesn't guarantee entry.

### Policy for rerun channels ([grounds for refusal or removal](https://help.kick.com/en/articles/7901645-grounds-for-revoking-or-refusing-verification-or-the-kick-partner-program), [multistreaming](https://help.kick.com/en/articles/11091744-multistreaming-and-the-kick-partner-program))

- Kick says to "avoid mirror streams, blank streams, or pre-recorded content" and to "stream original, live content". A 24/7 rerun channel is pre-recorded, so it shouldn't expect Kick Partner payouts, and partner status could be removed.
- Kick Partners who also stream to Twitch or YouTube must turn on the Multistreaming toggle while live, or risk reduced earnings and removal.

## What each platform's API shows about earnings

| Platform | Exposed | Not exposed |
| --- | --- | --- |
| YouTube | Super Chat and Super Stickers from the last 30 days ([superChatEvents.list](https://developers.google.com/youtube/v3/live/docs/superChatEvents/list), works with the uploader's existing `youtube` scope). Subscriber and video counts. | Ad and Premium revenue need the [YouTube Analytics API](https://developers.google.com/youtube/analytics/channel_reports) with the `yt-analytics-monetary.readonly` scope and a channel already in YPP. Watch hours need `yt-analytics.readonly`. Neither is in the uploader's sign-in today. |
| Twitch | Follower total ([Get Channel Followers](https://dev.twitch.tv/docs/api/reference/channels#get-channel-followers), any user token), sub total and sub points ([Get Broadcaster Subscriptions](https://dev.twitch.tv/docs/api/reference/subscriptions#get-broadcaster-subscriptions), `channel:read:subscriptions`), Bits cheered ([Get Bits Leaderboard](https://dev.twitch.tv/docs/api/reference/bits#get-bits-leaderboard), `bits:read`). | No endpoint returns revenue, ad earnings or payouts. |
| Kick | Sub, gifted sub and KICKs events by webhook ([event types](https://docs.kick.com/events/event-types)), KICKs leaderboard ([KICKs API](https://docs.kick.com/apis/kicks), `kicks:read`). | No revenue or payout endpoint. Webhooks need a public address. |

## What I couldn't confirm

- Whether Twitch counts rerun hours toward Affiliate and Partner achievements.
- Whether YouTube counts watch hours from a public live stream that was archived. Its page only lists what doesn't count.
- How YouTube's reused content policy treats a creator rebroadcasting their own past streams. The policy doesn't mention it.
- Kick's rules on pre-recorded content for plain subscriptions, outside the partner program. Its subscription page doesn't mention it.
- Kick's verification page doesn't say what verification unlocks.
