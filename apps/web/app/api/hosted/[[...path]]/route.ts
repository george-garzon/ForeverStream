import { currentAccount, readJson, reply } from "../../../accounts";
import { act, hostFor, read, type Host } from "../../../hosting";

type Context = { params: Promise<{ path?: string[] }> };

async function signedInHost(): Promise<Host | Response> {
  const account = await currentAccount();
  if (!account) return reply(401, "Log in first.");
  return hostFor(account.email) ?? reply(404, "This account has no hosted channel.");
}

export async function GET(request: Request, { params }: Context) {
  const host = await signedInHost();
  if (host instanceof Response) return host;
  const { status, body } = await read(host, (await params).path ?? [], new URL(request.url).searchParams.get("range") ?? "");
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, { params }: Context) {
  const host = await signedInHost();
  if (host instanceof Response) return host;
  const input = await readJson(request);
  if (!input) return reply(400, "The request could not be read.");
  const { status, body } = await act(host, (await params).path ?? [], input);
  return Response.json(body, { status });
}
