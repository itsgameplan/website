import { NextResponse, type NextRequest } from "next/server";
import { assertFolderAllowed, demoScope, requireDemos } from "@/lib/demo-access";
import { cleanUrl, createDemo, demoOwner, listDemos, MAX_IMAGE_BYTES } from "@/lib/demos";
import { demoFolderId } from "@/lib/demo-folders";
import { createHostedDemo } from "@/lib/hosting/demo-hosting";
import { failure, noStore, str } from "../http";
import { isAdmin } from "@/lib/permissions";

/** GET: every demo with its guests (sales: their own). POST multipart {title, url, description?, image?, folderId?}: a new demo.
 * With source=github: {title, description?, image?, folderId?, requestKey, repositoryId, branch?, rootDir?, visibility?, buildCommand?, outputDir?} deploys a repository instead of taking a link. */
export async function GET(req: NextRequest) {
  try {
    return NextResponse.json({ demos: await listDemos(demoScope(await requireDemos(req))) }, { headers: noStore });
  } catch (err) { return failure(err, "api/admin/demos", "Could not load the demos."); }
}

export async function POST(req: NextRequest) {
  let user;
  try { user = await requireDemos(req, { write: true }); } catch (err) { return failure(err, "api/admin/demos", "Invalid request."); }
  if (Number(req.headers.get("content-length")) > MAX_IMAGE_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "The image must be 5 MB or smaller." }, { status: 413 });
  }
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Send the demo as a form." }, { status: 400 });
  const title = str(form.get("title"), 160);
  const url = cleanUrl(form.get("url"));
  const image = form.get("image");
  if (!title) return NextResponse.json({ error: "Title is required." }, { status: 400 });
  const github = form.get("source") === "github";
  if (!url && !github) return NextResponse.json({ error: "The link must be a full http(s) address, e.g. https://demo.example.com." }, { status: 400 });
  try {
    const folderId = await demoFolderId(str(form.get("folderId"), 20));
    await assertFolderAllowed(user, folderId);
    // a salesperson owns what they add; an admin may give it to someone
    const ownerId = isAdmin(user) ? await demoOwner(form.get("ownerId")) : user.id;
    const details = { title, description: str(form.get("description"), 600) || null, image: image instanceof File ? image : null, folderId, ownerId };
    if (github) {
      const made = await createHostedDemo({ ...details, requestKey: form.get("requestKey"), repositoryId: form.get("repositoryId"), branch: form.get("branch"), rootDir: form.get("rootDir"), visibility: form.get("visibility"),
        build: form.has("buildCommand") || form.has("outputDir") ? { buildCommand: form.get("buildCommand"), outputDir: form.get("outputDir") } : null }, user);
      return NextResponse.json({ id: made.id }, { status: made.created ? 201 : 200 });
    }
    const id = await createDemo({ ...details, url: url! });
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) { return failure(err, "api/admin/demos", "Could not save the demo."); }
}
