import { NextResponse, type NextRequest } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { requireFinanceAccess, PermissionError } from "@/lib/permissions";
import { FinanceError } from "@/lib/finance";
import { financeReport, QueryError } from "@/lib/admin-data";
import { csvCell } from "@/lib/finance-csv";

export async function GET(req: NextRequest) {
  try {
    const user=await requireFinanceAccess(req.headers);
    const q=req.nextUrl.searchParams;
    const report=await financeReport(user,{search:q.get("search")??"",status:q.get("status")??"",currency:q.get("currency")??"",limit:100,offset:0});
    if (report.total>100) throw new FinanceError("CSV export is limited to 100 projects. Apply a filter.",400);
    const columns=["title","client_name","status","currency","contract_minor","development_minor","bonus_minor","additional_minor","cancellation_minor","mrr_minor","due_minor","collected_minor","outstanding_minor"];
    const csv=[columns.join(","),...report.rows.map(row=>columns.map(key=>csvCell((row as Record<string,unknown>)[key])).join(","))].join("\r\n");
    return new Response(csv,{headers:{"Content-Type":"text/csv; charset=utf-8","Content-Disposition":"attachment; filename=gameplan-finance.csv","Cache-Control":"no-store"}});
  } catch(error) {
    unstable_rethrow(error);
    if(error instanceof FinanceError || error instanceof QueryError || error instanceof PermissionError) return NextResponse.json({error:error.message},{status:error.status,headers:{"Cache-Control":"no-store"}});
    console.error("[finance-export]",error);
    return NextResponse.json({error:"Could not export finance report."},{status:500,headers:{"Cache-Control":"no-store"}});
  }
}
