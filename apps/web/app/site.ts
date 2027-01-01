export const REPO_URL = "https://github.com/george-garzon/ForeverStream";
export const SITE_NAME = "ForeverStream";
export const SITE_DESCRIPTION =
  "ForeverStream replays your past streams around the clock on a second channel you own. Open source and self-hosted, with go-live alerts, a chat bot and a Chrome extension.";
/** The hosted plan form needs a server, so a static export leaves it out. */
export const HOSTED = !process.env.STATIC_EXPORT;
/** The hosted plan form is the SALES_FORM feature switch (features.ts). While it's off, the site asks people to email CONTACT_EMAIL instead. */
export const CONTACT_EMAIL = "george.garzon@outlook.com";
// Website accounts are the ACCOUNTS feature switch (features.ts). While it's off, the login page says "Coming soon",
// Register is hidden and no codes are sent.
