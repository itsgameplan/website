import { NextResponse } from "next/server";
import { requireDemo } from "@/lib/demo-access";
import { conversionOptions, convertDemo } from "@/lib/demo-conversion";
import { body, privateHeaders, projectFailure } from "@/lib/projects-http";

type Context = { params: Promise<{ id: string }> };

/** GET: what the conversion form needs. Admins, and the salesperson who owns the demo. */
export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const user = await requireDemo(request, id);
    return NextResponse.json(await conversionOptions(id, user), { headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}

/**
 * POST {title, clientName, description?, startDate?, dueDate?, folderId? | newFolderName?, managerId?, memberIds?, contactName?, contactEmail?}:
 * makes the project. 201 the first time; repeating it answers 200 with the same project.
 */
export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const user = await requireDemo(request, id, { write: true });
    const result = await convertDemo(id, await body(request), user);
    return NextResponse.json(result, { status: result.created ? 201 : 200, headers: privateHeaders });
  } catch (error) { return projectFailure(error); }
}
