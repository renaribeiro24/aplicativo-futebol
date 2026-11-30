export type FinanceRow = Record<string, unknown>;
export function record(value: unknown): FinanceRow {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Resposta financeira inválida.");
  return value as FinanceRow;
}
export function items(value: unknown): FinanceRow[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw Error("Lista financeira inválida.");
  return value.map(record);
}
export function text(r: FinanceRow, key: string) {
  const v = r[key];
  if (v === null || v === undefined) return "";
  if (typeof v !== "string" && typeof v !== "number")
    throw Error("Campo financeiro inválido.");
  return String(v);
}
export function cents(value: string): number | null {
  if (!/^(0|[1-9][0-9]{0,7})([,.][0-9]{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.replace(",", ".").split(".");
  const n = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(n) && n <= 2147483647 ? n : null;
}
export function money(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw Error("Valor financeiro inválido.");
  return (
    "R$ " +
    Math.floor(value / 100).toLocaleString("pt-BR") +
    "," +
    String(value % 100).padStart(2, "0")
  );
}
export function financialError(code?: string) {
  if (code === "PGRST202" || code === "42883")
    return "Financeiro em preparação neste ambiente. Nenhuma alteração foi salva.";
  if (code === "42501")
    return "Operação não autorizada ou registro indisponível.";
  if (code === "23P01" || code === "23505")
    return "Há uma vigência ou obrigação conflitante. Atualize a página e confira o histórico.";
  if (
    code === "23514" ||
    code === "23503" ||
    code === "22023" ||
    code === "22P02"
  )
    return "Confira a vigência, a modalidade, a participação e os valores informados.";
  return "Não foi possível confirmar a operação. Atualize a página antes de tentar novamente.";
}
export const operations = [
  "guest_price",
  "close_guest_price",
  "price",
  "close_price",
  "issue_monthly",
  "issue_match",
  "exempt_period",
  "revoke_exemption",
  "waive",
] as const;
export function category(s: unknown) {
  return s === "monthly"
    ? "Mensalidade"
    : s === "casual"
      ? "Avulso"
      : s === "guest"
        ? "Convidado"
        : "Não informado";
}

export function operationLabel(op: unknown) {
  const labels: Record<string, string> = {
    guest_price: "Preço de convidado cadastrado",
    close_guest_price: "Preço de convidado encerrado",
    price: "Política cadastrada",
    close_price: "Política encerrada",
    issue_monthly: "Mensalidade constituída",
    issue_match: "Obrigação de participação constituída",
    exempt_period: "Isenção futura concedida",
    revoke_exemption: "Isenção futura revogada",
    waive: "Isenção total concedida",
  };
  return typeof op === "string"
    ? (labels[op] ?? "Operação financeira")
    : "Operação financeira";
}
