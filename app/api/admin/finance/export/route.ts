import { NextResponse, type NextRequest } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { requireFinanceAccess, PermissionError } from "@/lib/permissions";
import { FinanceError } from "@/lib/finance";
import { financeExportRows, QueryError } from "@/lib/admin-data";
import { FINANCE_CSV_HEADER, financeCsvLine } from "@/lib/finance-csv";
import { MAX_EXPORT_ROWS } from "@/lib/finance-report";
import { adminToday } from "@/lib/format";

const noStore = { "Cache-Control": "no-store" };

/**
 * The finance report as CSV: every project matching search / status / currency (the date range only narrows the trend, not
 * the table, so it does not apply), one row per project with its currency and exact amounts in minor units. Rows are read
 * and sent page by page, so memory stays flat. Over MAX_EXPORT_ROWS projects the request is refused with a 400 asking for
 * a filter, before anything is sent. A UTF-8 byte-order mark makes Excel read Arabic client names correctly.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await requireFinanceAccess(req.headers);
    const q = req.nextUrl.searchParams;
    const pages = financeExportRows(user, { search: q.get("search") ?? "", status: q.get("status") ?? "", currency: q.get("currency") ?? "" });
    const first = await pages.next(); // validates the filters and the size limit before the response starts
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(encoder.encode(`﻿${FINANCE_CSV_HEADER}\r\n`));
        if (!first.done) controller.enqueue(encoder.encode(first.value.map((r) => `${financeCsvLine(r)}\r\n`).join("")));
      },
      async pull(controller) {
        try {
          const next = first.done ? first : await pages.next();
          if (next.done) { controller.close(); return; }
          controller.enqueue(encoder.encode(next.value.map((r) => `${financeCsvLine(r)}\r\n`).join("")));
        } catch (error) { console.error("[finance-export]", error); controller.error(error); }
      },
      async cancel() { await pages.return(undefined); },
    });
    return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="gameplan-finance-${adminToday()}.csv"`, "X-Max-Export-Rows": String(MAX_EXPORT_ROWS), ...noStore } });
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof FinanceError || error instanceof QueryError || error instanceof PermissionError) return NextResponse.json({ error: error.message }, { status: error.status, headers: noStore });
    console.error("[finance-export]", error);
    return NextResponse.json({ error: "Could not export finance report." }, { status: 500, headers: noStore });
  }
}
