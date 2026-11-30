import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database.sports.types";
import { requireUser } from "@/features/auth/session";
import { row, sportError } from "./view";
export async function sportClient() {
  await requireUser();
  return createClient<Database>();
}
export async function readSport(op: string, group?: string, match?: string) {
  const db = await sportClient();
  const result = await db.rpc("sport_command", {
    p_operation: op,
    p_group_id: group,
    p_match_id: match,
  });
  if (result.error) {
    if (result.error.code === "PGRST202" || result.error.code === "42883")
      return null;
    throw Error(sportError(result.error.code));
  }
  return row(result.data);
}
