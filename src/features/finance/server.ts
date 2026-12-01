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

export async function loadRevenues(
  group: string,
  today: string,
  filters: Record<string, string | undefined> = {},
) {
  const from = filters.income_from || today.slice(0, 8) + "01";
  const until = filters.income_until || today;
  const category = filters.income_category || "";
  const offset = filters.income_offset || "0";
  const validDate = (v: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(v) &&
    Number.isFinite(Date.parse(v + "T00:00:00Z")) &&
    new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v;
  if (
    !validDate(from) ||
    !validDate(until) ||
    until < from ||
    !/^\d{1,7}$/.test(offset) ||
    Number(offset) > 1000000 ||
    (category &&
      !["contribution", "sponsorship", "donation", "event", "other"].includes(
        category,
      ))
  )
    throw Error("Filtros de receitas inválidos.");
  const db = await financeClient();
  const r = await db.rpc("finance_command", {
    p_operation: "revenues",
    p_group_id: group,
    p_payload: { from, until, category, offset: Number(offset), limit: 50 },
  });
  if (r.error) throw Error(financialError(r.error.code));
  return record(r.data);
}
