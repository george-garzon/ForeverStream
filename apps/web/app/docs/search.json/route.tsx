import { buildSearchIndex } from "../searchIndex";

// Built once with the site. The .tsx name keeps it in the static export, which skips route.ts files.
export const dynamic = "force-static";

export function GET() {
  return Response.json(buildSearchIndex());
}
