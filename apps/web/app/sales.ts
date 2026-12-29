/** Choices on the hosted plan form. The API accepts only these values. */
export const STORAGE = [
  { value: "Up to 100 GB", hint: "about 35 hours" },
  { value: "100 to 500 GB", hint: "up to 185 hours" },
  { value: "500 GB to 2 TB", hint: "up to 740 hours" },
  { value: "2 to 10 TB", hint: "up to 3,700 hours" },
  { value: "Over 10 TB", hint: "a very big archive" },
  { value: "Not sure yet", hint: "we can work it out" },
];
export const PLATFORMS = ["Twitch", "YouTube", "Kick", "Other"];
export const CHANNELS = ["1", "2 to 3", "4 to 10", "More than 10"];
export const QUALITY = ["As uploaded", "720p30", "1080p30", "1080p60", "Not sure yet"];
export const TIMING = ["As soon as possible", "Within a month", "In 1 to 3 months", "Just looking"];
export const LIMITS = { name: 100, email: 200, channel: 300, notes: 2000 };
