import "server-only";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/features/auth/session";
import type { Database } from "@/types/database.finance.types";
import { record, financialError } from "./view";
export async function financeClient() {
  await requireUser();
  return createClient<Database>();
}
export async function loadFinance(group: string) {
  const db = await financeClient();
  const r = await db.rpc("finance_command", {
    p_operation: "data",
    p_group_id: group,
  });
  if (r.error) {
    if (["PGRST202", "42883"].includes(r.error.code)) return null;
    throw Error(financialError(r.error.code));
  }
  return record(r.data);
}
