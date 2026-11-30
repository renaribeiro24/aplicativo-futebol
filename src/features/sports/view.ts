export type SportRow = Record<string, unknown>;
export function row(value: unknown): SportRow {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Resposta esportiva inválida.");
  return value as SportRow;
}
export function rows(value: unknown): SportRow[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw Error("Lista esportiva inválida.");
  return value.map(row);
}
export function field(value: SportRow, key: string): string {
  const v = value[key];
  if (v === null || v === undefined) return "";
  if (typeof v !== "string" && typeof v !== "number")
    throw Error("Campo esportivo inválido.");
  return String(v);
}
export function uuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}
export function sportError(code?: string) {
  if (code === "PGRST202" || code === "42883")
    return "Convidados e histórico em preparação neste ambiente. Nenhuma alteração foi salva.";
  if (code === "23505")
    return "Há participação ou associação duplicada/conflitante. Revise os registros originais.";
  if (code === "P4090")
    return "O registro mudou ou já foi processado. Atualize a página.";
  if (code === "42501")
    return "Ação não autorizada ou recurso indisponível para esta conta.";
  if (code === "23514")
    return "Confira a capacidade, a situação da partida, o participante e a justificativa.";
  return "Não foi possível confirmar a operação. Atualize a página antes de tentar novamente.";
}
export const writeOperations = [
  "quick",
  "invite",
  "revoke",
  "cancel",
  "restore",
  "complete",
  "event",
  "correct",
  "link",
  "unlink",
] as const;

export function instant(value: string, zone = "UTC") {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Horário não informado";
  try {
    return date.toLocaleString("pt-BR", { timeZone: zone });
  } catch {
    return date.toLocaleString("pt-BR", { timeZone: "UTC" }) + " UTC";
  }
}

export function matchLabel(value: unknown) {
  return value === "completed"
    ? "Concluída"
    : value === "cancelled"
      ? "Cancelada"
      : value === "scheduled"
        ? "Agendada"
        : "Indisponível";
}
export function attendanceLabel(value: unknown) {
  return value === "confirmed"
    ? "Confirmado"
    : value === "cancelled"
      ? "Cancelado"
      : value === "waitlisted"
        ? "Lista de espera"
        : value === "declined"
          ? "Recusado"
          : "Situação não informada";
}
