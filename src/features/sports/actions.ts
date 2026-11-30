"use server";
import { revalidatePath } from "next/cache";
import { loadManagedGroup } from "@/features/groups/server";
import type { AuthState } from "@/types/auth";
import { sportClient } from "./server";
import { uuid, sportError, writeOperations } from "./view";
export async function sportAction(
  slug: string | null,
  match: string | null,
  _: AuthState,
  form: FormData,
): Promise<AuthState> {
  const op = String(form.get("op") ?? "");
  const request = String(form.get("request_id") ?? "");
  if (!uuid(request))
    return { error: "Atualize o formulário e tente novamente." };
  const own = ["create_code", "accept", "decline"].includes(op);
  if (!own && !writeOperations.some((x) => x === op))
    return { error: "Operação inválida." };
  let group: string | undefined;
  if (!own) {
    if (!slug) return { error: "Grupo indisponível." };
    group = (await loadManagedGroup(slug)).group.id;
  }
  if (match && !uuid(match)) return { error: "Partida inválida." };
  const payload: Record<string, string | number | boolean | null> = {};
  for (const key of ["id", "player", "code", "expected"]) {
    const value = String(form.get(key) ?? "").trim();
    if (value && !uuid(value))
      return { error: "Seleção inválida. Atualize a página." };
    if (value) payload[key] = value;
  }
  for (const key of ["name", "note"]) {
    const value = String(form.get(key) ?? "").trim();
    if (value.length > (key === "name" ? 100 : 500))
      return { error: "Confira o tamanho do texto informado." };
    if (value) payload[key] = value;
  }
  if (op === "event" || op === "correct") {
    const kind = String(form.get("kind") ?? "");
    if (!["goal", "assist"].includes(kind) || !payload.player || !payload.note)
      return { error: "Selecione participante, evento e justificativa." };
    payload.kind = kind;
    if (op === "correct") {
      const version = String(form.get("version") ?? "");
      const valid = String(form.get("valid") ?? "");
      if (
        !/^[1-9][0-9]{0,7}$/.test(version) ||
        !["true", "false"].includes(valid)
      )
        return { error: "Revisão inválida." };
      payload.version = Number(version);
      payload.valid = valid === "true";
    }
  }
  if (op === "quick" && !payload.player && !payload.name)
    return { error: "Informe o nome ou selecione um histórico." };
  if (["invite", "link"].includes(op) && !payload.code)
    return { error: "Informe o código compartilhado pela conta destinatária." };
  if (["cancel", "restore", "link", "unlink"].includes(op) && !payload.note)
    return { error: "Informe a justificativa para auditoria." };
  const db = await sportClient();
  const result = await db.rpc("sport_command", {
    p_operation: op,
    p_group_id: group,
    p_match_id: match ?? undefined,
    p_request_id: request,
    p_payload: payload,
  });
  if (result.error) return { error: sportError(result.error.code) };
  if (
    !result.data ||
    typeof result.data !== "object" ||
    Array.isArray(result.data)
  )
    return { error: sportError() };
  revalidatePath("/participations");
  if (slug) {
    revalidatePath("/groups/" + slug + "/matches");
    revalidatePath("/groups/" + slug + "/guests");
    if (match) revalidatePath("/groups/" + slug + "/matches/" + match);
  }
  return {
    message:
      op === "accept"
        ? "Participação confirmada somente nesta partida. Você não se tornou integrante permanente."
        : op === "invite"
          ? "Convite registrado no aplicativo. Nenhum e-mail foi enviado."
          : op === "create_code"
            ? "Código disponível. Compartilhe somente com quem poderá convidar você para uma partida."
            : "Operação confirmada e registrada com auditoria.",
  };
}
