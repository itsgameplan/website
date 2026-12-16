import { NextResponse, type NextRequest } from "next/server";
import { requireDemos } from "@/lib/demo-access";
import { approvedRepositories, inspectRepository } from "@/lib/hosting/repositories";
import { failure, noStore } from "../../http";

/** GET ?search=: approved repositories. GET ?id=&branch=&folder=: one of them, with its newest commit and how it would be built. */
export async function GET(req: NextRequest) {
  try {
    await requireDemos(req);
    const q = req.nextUrl.searchParams;
    if (q.has("id")) return NextResponse.json(await inspectRepository(q.get("id"), q.get("branch"), q.get("folder")), { headers: noStore });
    return NextResponse.json({ repositories: await approvedRepositories(q.get("search") ?? "") }, { headers: noStore });
  } catch (err) { return failure(err, "api/admin/demo-hosting/repositories", "Could not read GitHub."); }
}
