import { NextResponse, type NextRequest } from "next/server";
import { requireProjectAccess, PermissionError, assertSameOrigin } from "@/lib/permissions";
import { canModerateProject, listDocuments, projectFinanceLevel, uploadDocument, MAX_DOCUMENT_BYTES, CollaborationError } from "@/lib/collaboration";
type Context = { params: Promise<{ id: string }> };
const fail = (error: unknown) => NextResponse.json({ error: error instanceof PermissionError || error instanceof CollaborationError ? error.message : "Could not process document." }, { status: error instanceof PermissionError || error instanceof CollaborationError ? error.status : 500, headers: { "Cache-Control": "no-store" } });
export async function GET(req: NextRequest, { params }: Context) {
  const { id } = await params;
  try { const user = await requireProjectAccess(req.headers, id); return NextResponse.json({ documents: await listDocuments(id, { userId: user.id, canModerate: await canModerateProject(user, id), finance: await projectFinanceLevel(user, id) }) }, { headers: { "Cache-Control": "no-store" } }); }
  catch (error) { return fail(error); }
}
export async function POST(req: NextRequest, { params }: Context) {
  const { id } = await params;
  try {
    assertSameOrigin(req);
    const user = await requireProjectAccess(req.headers, id);
    const limit = MAX_DOCUMENT_BYTES + 65536;
    if (Number(req.headers.get("content-length")) > limit) throw new CollaborationError("Document must be 20 MB or smaller.", 413);
    if (!req.body) throw new CollaborationError("Choose a file.");
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); throw new CollaborationError("Document must be 20 MB or smaller.", 413); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const form = await new Request(req.url, { method: "POST", headers: { "content-type": req.headers.get("content-type") || "" }, body: bytes }).formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new CollaborationError("Choose a file.");
    // financeOnly=1: a signed contract, hidden from everyone without access to the project's finance
    const financeOnly = form.get("financeOnly") === "1";
    if (financeOnly && (await projectFinanceLevel(user, id)) !== "edit") throw new CollaborationError("Finance edit access required.", 403);
    const documentId = await uploadDocument(id, user.id, file, String(form.get("description") || ""), financeOnly);
    return NextResponse.json({ id: documentId }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return fail(error); }
}
