import { NextResponse, type NextRequest } from "next/server";
import { adminSession } from "@/lib/admins";
import { cleanUrl, createDemo, listDemos, MAX_IMAGE_BYTES } from "@/lib/demos";
import { demoFolderId } from "@/lib/demo-folders";
import { failure, noStore, str, unauthorized } from "../http";
import { assertSameOrigin } from "@/lib/permissions";

/** GET: every demo with its guests. POST multipart {title, url, description?, image?, folderId?}: a new demo. */
export async function GET(req: NextRequest) {
  if (!(await adminSession(req.headers))) return unauthorized();
  try {
    return NextResponse.json({ demos: await listDemos() }, { headers: noStore });
  } catch (err) { return failure(err, "api/admin/demos", "Could not load the demos."); }
}

export async function POST(req: NextRequest) {
  if (!(await adminSession(req.headers))) return unauthorized();
  try { assertSameOrigin(req); } catch (err) { return failure(err, "api/admin/demos", "Invalid request."); }
  if (Number(req.headers.get("content-length")) > MAX_IMAGE_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "The image must be 5 MB or smaller." }, { status: 413 });
  }
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Send the demo as a form." }, { status: 400 });
  const title = str(form.get("title"), 160);
  const url = cleanUrl(form.get("url"));
  const image = form.get("image");
  if (!title) return NextResponse.json({ error: "Title is required." }, { status: 400 });
  if (!url) return NextResponse.json({ error: "The link must be a full http(s) address, e.g. https://demo.example.com." }, { status: 400 });
  try {
    const folderId = await demoFolderId(str(form.get("folderId"), 20));
    const id = await createDemo({ title, url, description: str(form.get("description"), 600) || null, image: image instanceof File ? image : null, folderId });
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) { return failure(err, "api/admin/demos", "Could not save the demo."); }
}
