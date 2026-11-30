"use server";
import { revalidatePath } from "next/cache";
import { loadManagedGroup } from "@/features/groups/server";
import type { AuthState } from "@/types/auth";
import { financeClient } from "./server";
import { cents, financialError, operations } from "./view";
import { uuid } from "@/features/sports/view";
export async function financeAction(
  slug: string,
  _: AuthState,
  form: FormData,
): Promise<AuthState> {
  const op = String(form.get("op") ?? "");
  const request = String(form.get("request_id") ?? "");
  if (!operations.some((x) => x === op) || !uuid(request))
    return { error: "Atualize o formulário e confira a operação." };
  const { group } = await loadManagedGroup(slug);
  const payload: Record<string, string | number | boolean | null> = {};
  for (const key of ["id", "player", "match", "attendance"]) {
    const v = String(form.get(key) ?? "").trim();
    if (v) {
      if (!uuid(v)) return { error: "Seleção inválida." };
      payload[key] = v;
    }
  }
  for (const key of ["from", "until", "due", "competence"]) {
    const v = String(form.get(key) ?? "").trim();
    if (v) {
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
        !Number.isFinite(Date.parse(v + "T00:00:00Z")) ||
        new Date(v + "T00:00:00Z").toISOString().slice(0, 10) !== v
      )
        return { error: "Data inválida." };
      payload[key] = v;
    }
  }
  for (const key of ["starts", "ends"]) {
    const v = String(form.get(key) ?? "").trim();
    if (v) {
      if (
        !/^\d{4}-\d{2}-\d{2}T.+(Z|[+-]\d{2}:\d{2})$/.test(v) ||
        !Number.isFinite(Date.parse(v))
      )
        return { error: "Horário inválido." };
      payload[key] = new Date(v).toISOString();
    }
  }
  const note = String(form.get("note") ?? "").trim();
  if (note.length > 500) return { error: "Justificativa muito longa." };
  if (note) payload.note = note;
  const kind = String(form.get("kind") ?? "");
  if (kind) {
    if (!["monthly", "casual", "guest"].includes(kind))
      return { error: "Modalidade inválida." };
    payload.kind = kind;
  }
  if (op === "guest_price") {
    const n = cents(String(form.get("amount") ?? "").trim());
    if (n === null)
      return { error: "Informe um valor válido em reais, sem valor negativo." };
    payload.amount = n;
  }
  if (op === "price") {
    for (const key of ["monthly", "casual"]) {
      const enabled = form.get(key + "_enabled") === "on";
      payload[key + "_enabled"] = enabled;
      const n = cents(String(form.get(key + "_amount") ?? "").trim());
      if (enabled && n === null)
        return { error: "Informe o valor da modalidade habilitada." };
      payload[key + "_amount_cents"] = enabled ? n : null;
    }
    const day = String(form.get("due_day") ?? "");
    if (
      payload.monthly_enabled &&
      (!/^[0-9]{1,2}$/.test(day) || Number(day) < 1 || Number(day) > 31)
    )
      return { error: "Vencimento deve ser de 1 a 31." };
    payload.due_day = payload.monthly_enabled ? Number(day) : null;
  }
  if (["issue_monthly", "exempt_period"].includes(op) && !payload.player)
    return { error: "Selecione o beneficiário." };
  if (op === "issue_monthly" && !payload.competence)
    return { error: "Informe o primeiro dia da competência atual." };
  if (
    op === "issue_match" &&
    (!payload.match ||
      !payload.attendance ||
      !["casual", "guest"].includes(kind) ||
      !payload.due)
  )
    return { error: "Selecione a participação e informe o vencimento." };
  if (["guest_price", "price"].includes(op) && !payload.from)
    return { error: "Informe o início da vigência." };
  if (op === "exempt_period" && (!payload.starts || !kind))
    return { error: "Informe a modalidade e o início da isenção." };
  const db = await financeClient();
  const r = await db.rpc("finance_command", {
    p_operation: op,
    p_group_id: group.id,
    p_request_id: request,
    p_payload: payload,
  });
  if (r.error) return { error: financialError(r.error.code) };
  if (
    !r.data ||
    typeof r.data !== "object" ||
    Array.isArray(r.data) ||
    typeof r.data.id !== "string" ||
    !uuid(r.data.id)
  )
    return { error: "A operação não foi confirmada. Atualize a página." };
  revalidatePath("/groups/" + slug + "/finance");
  return { message: "Operação financeira confirmada. Confira o histórico." };
}
