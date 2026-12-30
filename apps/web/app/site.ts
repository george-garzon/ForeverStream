export const REPO_URL = "https://github.com/george-garzon/ForeverStream";
export const SITE_NAME = "ForeverStream";
export const SITE_DESCRIPTION =
  "ForeverStream replays your past streams around the clock on a second channel you own. Open source and self-hosted, with go-live alerts, a chat bot and a Chrome extension.";
/** The hosted plan form needs a server, so a static export leaves it out. */
export const HOSTED = !process.env.STATIC_EXPORT;
/** The hosted plan form. While false, the site asks people to email CONTACT_EMAIL instead.
 *  Set it to true once SMTP_URL, MAIL_FROM and SALES_EMAIL are set on the server. */
export const SALES_FORM_OPEN: boolean = false;
export const CONTACT_EMAIL = "george.garzon@outlook.com";
/** Website accounts. While false, the login page says "Coming soon", Register is hidden and no codes are sent.
 *  Before setting it to true, give DATA_DIR a disk that survives deploys, or accounts are lost. */
export const ACCOUNTS_OPEN: boolean = false;
