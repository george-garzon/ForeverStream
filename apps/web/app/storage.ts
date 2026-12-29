import { createHash, createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/** The bucket we keep hosted customers' videos in. These keys only need to read and list. */
export interface Bucket {
  endpoint: string;
  region: string;
  name: string;
  accessKeyId: string;
  secretAccessKey: string;
}
export interface StoredFile { key: string; size: number; lastModified: string }

export function bucket(): Bucket | null {
  const e = process.env;
  if (!e.HOSTED_S3_ENDPOINT || !e.HOSTED_S3_BUCKET || !e.HOSTED_S3_ACCESS_KEY_ID || !e.HOSTED_S3_SECRET_ACCESS_KEY) return null;
  return { endpoint: e.HOSTED_S3_ENDPOINT, region: e.HOSTED_S3_REGION || "auto", name: e.HOSTED_S3_BUCKET, accessKeyId: e.HOSTED_S3_ACCESS_KEY_ID, secretAccessKey: e.HOSTED_S3_SECRET_ACCESS_KEY };
}

/**
 * The folder in our bucket that holds an account's videos, or null when we don't host its storage.
 * It comes from "storage" in DATA_DIR/hosts.json, the list of hosted customers by email. Read each time,
 * so adding or removing a customer needs no restart.
 */
export function storageFor(email: string): string | null {
  const dir = process.env.DATA_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "data");
  const file = path.join(/* turbopackIgnore: true */ dir, "hosts.json");
  if (!existsSync(file)) return null;
  try {
    const all = JSON.parse(readFileSync(file, "utf8")) as Record<string, { storage?: unknown }>;
    const storage = Object.entries(all).find(([key]) => key.trim().toLowerCase() === email)?.[1]?.storage;
    if (storage === undefined) return null;
    // An empty folder would publish every customer's videos, and one without the slash would also match "name-2/".
    const folder = typeof storage === "string" ? storage.trim().replace(/^\/+|\/+$/g, "") : "";
    if (!folder) throw new Error("storage must name a folder in the bucket");
    return `${folder}/`;
  } catch (err) {
    console.error(`[channels] hosts.json can't be used: ${(err as Error).message}`);
    return null;
  }
}

const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const hmac = (key: Buffer | string, data: string) => createHmac("sha256", key).update(data).digest();

/** A link that lets anyone read one file (or, with no key, list the bucket) until it expires. AWS Signature Version 4. */
export function signedUrl(b: Bucket, key: string, seconds: number, query: Record<string, string> = {}, now = new Date()): string {
  const base = new URL(b.endpoint);
  const at = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const scope = `${at.slice(0, 8)}/${b.region}/s3/aws4_request`;
  const pathname = `/${enc(b.name)}${key ? `/${key.split("/").map(enc).join("/")}` : ""}`;
  const params = Object.entries({
    ...query,
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${b.accessKeyId}/${scope}`,
    "X-Amz-Date": at,
    "X-Amz-Expires": String(seconds),
    "X-Amz-SignedHeaders": "host",
  }).map(([k, v]) => `${enc(k)}=${enc(v)}`).sort().join("&");
  const request = ["GET", pathname, params, `host:${base.host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", at, scope, createHash("sha256").update(request).digest("hex")].join("\n");
  const signing = hmac(hmac(hmac(hmac(`AWS4${b.secretAccessKey}`, at.slice(0, 8)), b.region), "s3"), "aws4_request");
  return `${base.origin}${pathname}?${params}&X-Amz-Signature=${createHmac("sha256", signing).update(toSign).digest("hex")}`;
}

async function read(url: string): Promise<string> {
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`storage answered ${res.status}`);
  return res.text();
}

const unescapeXml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");

/** Every file in a folder. Throws rather than return part of the list, so a caller can trust what is missing. */
export async function listFiles(b: Bucket, prefix: string): Promise<StoredFile[]> {
  const files: StoredFile[] = [];
  let token = "";
  do {
    const xml = await read(signedUrl(b, "", 60, { "list-type": "2", prefix, ...(token ? { "continuation-token": token } : {}) }));
    if (!xml.includes("<ListBucketResult")) throw new Error("storage did not answer with a file list");
    for (const [, item] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const get = (tag: string) => unescapeXml(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(item)?.[1] ?? "");
      files.push({ key: get("Key"), size: Number(get("Size")) || 0, lastModified: get("LastModified") });
    }
    token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? unescapeXml(/<NextContinuationToken>([^<]+)</.exec(xml)?.[1] ?? "") : "";
  } while (token);
  return files;
}

export const readText = (b: Bucket, key: string) => read(signedUrl(b, key, 60));
