import { cookies } from "next/headers";
import { endSession, readJson, reply, SESSION_COOKIE, SIGNED_IN_COOKIE } from "../../../accounts";

export async function POST(request: Request) {
  if (!(await readJson(request))) return reply(400, "The request could not be read.");
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) endSession(token);
  jar.delete(SESSION_COOKIE);
  jar.delete(SIGNED_IN_COOKIE);
  return reply(200);
}
