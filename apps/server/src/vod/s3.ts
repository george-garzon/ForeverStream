import { createHash, createHmac } from "node:crypto";
import { createWriteStream } from "node:fs";
import { open, rename, stat, unlink } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

/** Minimal S3-compatible client (AWS, Cloudflare R2, Backblaze B2, MinIO, Wasabi): multipart upload with SigV4. */
export interface S3Config {
  endpoint: string; // e.g. https://s3.us-east-1.amazonaws.com or https://<account>.r2.cloudflarestorage.com
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  prefix: string;
  pathStyle: boolean;
}

const PART = 64 * 1024 * 1024;
const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
const hmac = (key: Buffer | string, data: string) => createHmac("sha256", key).update(data).digest();

/** RFC 3986 encoding, as SigV4 wants. */
function enc(s: string, keepSlash = false): string {
  const out = encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  return keepSlash ? out.replace(/%2F/g, "/") : out;
}

export function objectUrl(cfg: S3Config, key: string): URL {
  const base = new URL(cfg.endpoint);
  if (cfg.pathStyle) return new URL(`${base.origin}/${enc(cfg.bucket)}/${enc(key, true)}`);
  return new URL(`${base.protocol}//${cfg.bucket}.${base.host}/${enc(key, true)}`);
}

/** Sign a request with AWS Signature Version 4. Exported for tests. */
export function sign(cfg: S3Config, method: string, url: URL, payloadHash: string, now = new Date()): Record<string, string> {
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const day = amzDate.slice(0, 8);
  const query = [...url.searchParams.entries()].map(([k, v]) => [enc(k), enc(v)]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("&");
  const headers: Record<string, string> = { host: url.host, "x-amz-content-sha256": payloadHash, "x-amz-date": amzDate };
  const names = Object.keys(headers).sort();
  const canonical = [method, url.pathname, query, names.map((n) => `${n}:${headers[n]}\n`).join(""), names.join(";"), payloadHash].join("\n");
  const scope = `${day}/${cfg.region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join("\n");
  const key = hmac(hmac(hmac(hmac(`AWS4${cfg.secretAccessKey}`, day), cfg.region), "s3"), "aws4_request");
  const signature = createHmac("sha256", key).update(toSign).digest("hex");
  return {
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`,
  };
}

async function call(cfg: S3Config, method: string, url: URL, body?: Buffer, contentType?: string): Promise<Response> {
  const payload = body ?? Buffer.alloc(0);
  const headers = sign(cfg, method, url, sha256(payload));
  const res = await fetch(url, {
    method,
    headers: { ...headers, ...(contentType ? { "Content-Type": contentType } : {}) },
    body: method === "GET" || method === "HEAD" ? undefined : new Uint8Array(payload),
    signal: AbortSignal.timeout(15 * 60_000),
  });
  if (!res.ok) throw new Error(`Storage answered ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
  return res;
}

export async function uploadFile(cfg: S3Config, file: string, key: string, onProgress?: (f: number) => void, contentType = "video/mp4"): Promise<string> {
  if (!cfg.endpoint || !cfg.bucket || !cfg.accessKeyId || !cfg.secretAccessKey) throw new Error("Storage needs an endpoint, bucket and access keys");
  const size = (await stat(file)).size;
  const target = objectUrl(cfg, key);
  const fh = await open(file, "r");
  try {
    if (size <= PART) {
      const buf = Buffer.alloc(size);
      await fh.read(buf, 0, size, 0);
      await call(cfg, "PUT", target, buf, contentType);
      onProgress?.(1);
      return target.toString();
    }
    const createUrl = new URL(target);
    createUrl.searchParams.set("uploads", "");
    const created = await (await call(cfg, "POST", createUrl, undefined, contentType)).text();
    const uploadId = /<UploadId>([^<]+)<\/UploadId>/.exec(created)?.[1];
    if (!uploadId) throw new Error("Storage didn't start a multipart upload");
    const etags: string[] = [];
    try {
      for (let n = 1, offset = 0; offset < size; n++, offset += PART) {
        const len = Math.min(PART, size - offset);
        const buf = Buffer.alloc(len);
        await fh.read(buf, 0, len, offset);
        const partUrl = new URL(target);
        partUrl.searchParams.set("partNumber", String(n));
        partUrl.searchParams.set("uploadId", uploadId);
        let etag = "";
        for (let attempt = 1; ; attempt++) {
          try {
            etag = (await call(cfg, "PUT", partUrl, buf)).headers.get("etag") ?? "";
            break;
          } catch (err) {
            if (attempt >= 4) throw err;
            await new Promise((r) => setTimeout(r, 2000 * attempt));
          }
        }
        etags.push(etag);
        onProgress?.((offset + len) / size);
      }
      const doneUrl = new URL(target);
      doneUrl.searchParams.set("uploadId", uploadId);
      const xml = `<CompleteMultipartUpload>${etags.map((e, i) => `<Part><PartNumber>${i + 1}</PartNumber><ETag>${e}</ETag></Part>`).join("")}</CompleteMultipartUpload>`;
      await call(cfg, "POST", doneUrl, Buffer.from(xml), "application/xml");
    } catch (err) {
      const abortUrl = new URL(target);
      abortUrl.searchParams.set("uploadId", uploadId);
      await call(cfg, "DELETE", abortUrl).catch(() => undefined);
      throw err;
    }
    return target.toString();
  } finally {
    await fh.close();
  }
}

export interface S3Object {
  key: string;
  size: number;
  etag: string;
  lastModified: string;
}

const xmlText = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** List every object under a prefix (ListObjectsV2, following continuation tokens). */
export async function listObjects(cfg: S3Config, prefix: string, limit = 10_000): Promise<S3Object[]> {
  if (!cfg.endpoint || !cfg.bucket || !cfg.accessKeyId || !cfg.secretAccessKey) throw new Error("Storage needs an endpoint, bucket and access keys");
  const base = new URL(cfg.endpoint);
  const out: S3Object[] = [];
  let token = "";
  do {
    const url = cfg.pathStyle ? new URL(`${base.origin}/${enc(cfg.bucket)}`) : new URL(`${base.protocol}//${cfg.bucket}.${base.host}/`);
    url.searchParams.set("list-type", "2");
    if (prefix) url.searchParams.set("prefix", prefix);
    if (token) url.searchParams.set("continuation-token", token);
    const xml = await (await call(cfg, "GET", url)).text();
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const get = (tag: string) => xmlText(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(m[1])?.[1] ?? "");
      out.push({ key: get("Key"), size: Number(get("Size")) || 0, etag: get("ETag").replace(/"/g, ""), lastModified: get("LastModified") });
    }
    token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? xmlText(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(xml)?.[1] ?? "") : "";
  } while (token && out.length < limit);
  return out;
}

/** Download one object to a file. Writes to a .part file first, so a cut-off download never looks finished. */
export async function downloadObject(cfg: S3Config, key: string, dest: string): Promise<void> {
  const url = objectUrl(cfg, key);
  const res = await fetch(url, { headers: sign(cfg, "GET", url, sha256("")), signal: AbortSignal.timeout(6 * 3600_000) });
  if (!res.ok || !res.body) throw new Error(`Storage answered ${res.status} for ${key}`);
  const part = dest + ".part";
  try {
    await pipeline(Readable.fromWeb(res.body as any), createWriteStream(part));
    await rename(part, dest);
  } catch (err) {
    await unlink(part).catch(() => undefined);
    throw err;
  }
}
