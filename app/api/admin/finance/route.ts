import { NextResponse, type NextRequest } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { requireFinanceAccess, PermissionError } from "@/lib/permissions";
import { FinanceError } from "@/lib/finance";
import { financeReport, QueryError } from "@/lib/admin-data";

export async function GET(req: NextRequest) {
  try {
    const user = await requireFinanceAccess(req.headers);
    const q = req.nextUrl.searchParams;
    const report = await financeReport(user,{ search:q.get("search")??"",status:q.get("status")??"",currency:q.get("currency")??"",from:q.get("from")??"",to:q.get("to")??"",sort:q.get("sort")??"",dir:q.get("dir")??"",limit:Number(q.get("limit")),offset:Number(q.get("offset")) });
    return NextResponse.json(report,{headers:{"Cache-Control":"no-store"}});
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof FinanceError || error instanceof QueryError || error instanceof PermissionError) return NextResponse.json({error:error.message},{status:error.status,headers:{"Cache-Control":"no-store"}});
    console.error("[finance-report]",error);
    return NextResponse.json({error:"Could not load finance report."},{status:500,headers:{"Cache-Control":"no-store"}});
  }
}
