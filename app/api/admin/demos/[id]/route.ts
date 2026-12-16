import { NextResponse, type NextRequest } from "next/server";
import { assertFolderAllowed, requireDemo } from "@/lib/demo-access";
import { cleanUrl, deleteDemo, demoOwner, MAX_IMAGE_BYTES, updateDemo } from "@/lib/demos";
import { demoFolderId, moveDemoToFolder } from "@/lib/demo-folders";
import { hostingOf } from "@/lib/hosting/read";
import { failure, idParam, noStore, str } from "../../http";
import { isAdmin } from "@/lib/permissions";

/**
 * PATCH JSON {folderId}: file the demo under a folder (null = no folder).
 * PATCH multipart {title, url, description?, folderId?, image?, removeImage?}: edit the demo's details; a new image
 * replaces the cover, removeImage=1 clears it.
 */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/admin/demos/[id]">) {
  try {
    const user = await requireDemo(req, (await ctx.params).id, { write: true });
    if ((req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
      const id = idParam((await ctx.params).id);
      if (!id) return NextResponse.json({ error: "Bad demo id." }, { status: 400 });
      if (Number(req.headers.get("content-length")) > MAX_IMAGE_BYTES + 64 * 1024) return NextResponse.json({ error: "The image must be 5 MB or smaller." }, { status: 413 });
      const form = await req.formData().catch(() => null);
      if (!form) return NextResponse.json({ error: "Send the demo as a form." }, { status: 400 });
      const title = str(form.get("title"), 160);
      const url = cleanUrl(form.get("url"));
      const image = form.get("image");
      if (!title) return NextResponse.json({ error: "Title is required." }, { status: 400 });
      const hosted = (await hostingOf([id])).has(id); // its link comes from Cloudflare, not from the form
      if (!url && !hosted) return NextResponse.json({ error: "The link must be a full http(s) address, e.g. https://demo.example.com." }, { status: 400 });
      const folder = form.has("folderId") ? await demoFolderId(str(form.get("folderId"), 20)) : undefined;
      if (folder) await assertFolderAllowed(user, folder);
      await updateDemo(id, {
        title, ...(hosted ? {} : { url: url! }), description: str(form.get("description"), 600) || null,
        ...(folder !== undefined ? { folderId: folder } : {}),
        ...(form.has("ownerId") && isAdmin(user) ? { ownerId: await demoOwner(form.get("ownerId")) } : {}),
        image: image instanceof File ? image : null, removeImage: form.get("removeImage") === "1",
      });
      return NextResponse.json({ ok: true }, { headers: noStore });
    }
    const body = await req.json().catch(() => ({}));
    if (body?.folderId) await assertFolderAllowed(user, await demoFolderId(body.folderId));
    return NextResponse.json(await moveDemoToFolder((await ctx.params).id, body?.folderId ?? null), { headers: noStore });
  } catch (err) { return failure(err, "api/admin/demos/[id]", "Could not move the demo."); }
}

/** DELETE: remove the demo, its image and all of its guests. */
export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/admin/demos/[id]">) {
  try { await requireDemo(req, (await ctx.params).id, { write: true }); } catch (err) { return failure(err, "api/admin/demos/[id]", "Invalid request."); }
  const id = idParam((await ctx.params).id);
  if (!id) return NextResponse.json({ error: "Bad demo id." }, { status: 400 });
  try {
    await deleteDemo(id);
    return NextResponse.json({ ok: true });
  } catch (err) { return failure(err, "api/admin/demos/[id]", "Could not remove the demo."); }
}
