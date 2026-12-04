"use client";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { FinanceForm as Form } from "./form";
import { Input, Note, fieldClass } from "./fields";
import {
  type FinanceRow,
  items,
  text,
  money,
  revenueMoney,
  revenueCategories,
} from "./view";
export function ExtraRevenues({
  data,
  revenues,
  slug,
  demo = false,
}: {
  data: FinanceRow;
  revenues?: FinanceRow;
  slug: string;
  demo?: boolean;
}) {
  if (data.manager !== true) return null;
  if (data.revenuesReady !== true)
    return (
      <p>
        Receitas avulsas em preparação neste ambiente. Nenhuma alteração foi
        salva.
      </p>
    );
  const today = text(data, "today");
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Receitas Avulsas</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <p>
          Entradas efetivamente recebidas, independentes das obrigações. Não
          quitam mensalidades, não geram dívidas ou créditos e não alteram
          modalidades. Receita avulsa não é a modalidade Avulso.
        </p>
        <Form
          slug={slug}
          op="revenue_create"
          label="Registrar receita recebida"
          demo={demo}
        >
          <Input name="description" label="Descrição da receita" required />
          <Input name="amount" label="Valor recebido (R$)" required />
          <Input
            name="received"
            label="Data efetiva de recebimento"
            type="date"
            max={today}
            required
          />
          <label className="block text-sm">
            Categoria
            <select
              aria-label="Categoria da receita"
              name="category"
              className={fieldClass}
            >
              {Object.entries(revenueCategories).map(([v, n]) => (
                <option key={v} value={v}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            Jogador (opcional)
            <select
              aria-label="Jogador da receita (opcional)"
              name="player"
              className={fieldClass}
            >
              <option value="">Sem vínculo com jogador</option>
              {items(data.members).map((m) => (
                <option key={text(m, "id")} value={text(m, "id")}>
                  {text(m, "name")}
                </option>
              ))}
            </select>
          </label>
          <Note />
        </Form>
        <h3 className="font-semibold">Consultar receitas</h3>
        <form
          method="get"
          action={"/groups/" + slug + "/finance"}
          className="grid gap-3 sm:grid-cols-2"
        >
          <label>
            Recebidas desde
            <input
              className={fieldClass}
              aria-label="Recebidas desde"
              type="date"
              name="income_from"
              required
              defaultValue={
                revenues ? text(revenues, "from") : today.slice(0, 8) + "01"
              }
            />
          </label>
          <label>
            Recebidas até
            <input
              className={fieldClass}
              aria-label="Recebidas até"
              type="date"
              name="income_until"
              required
              defaultValue={revenues ? text(revenues, "until") : today}
            />
          </label>
          <label>
            Filtrar categoria
            <select
              className={fieldClass}
              aria-label="Filtrar categoria"
              name="income_category"
              defaultValue={revenues ? text(revenues, "category") : ""}
            >
              <option value="">Todas</option>
              {Object.entries(revenueCategories).map(([v, n]) => (
                <option key={v} value={v}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <button
            className="rounded-md bg-primary p-2 font-semibold text-primary-foreground"
            disabled={demo}
          >
            Filtrar receitas
          </button>
        </form>
        {revenues ? (
          <>
            <p className="font-semibold">
              Total de Receitas Avulsas do período:{" "}
              {revenueMoney(revenues.total_cents)}
            </p>
            <p>
              Este total não representa saldo disponível em caixa. Obrigações
              pendentes não são receitas recebidas.
            </p>
            {items(revenues.entries).length === 0 && (
              <p>Nenhuma receita registrada neste período.</p>
            )}
            <ul className="divide-y">
              {items(revenues.entries).map((r) => (
                <li key={text(r, "id")} className="space-y-1 py-3">
                  <p className="font-semibold">
                    {text(r, "description")} · {money(r.amount_cents)}
                  </p>
                  <p>
                    {text(r, "received_on")} ·{" "}
                    {
                      revenueCategories[
                        text(r, "category") as keyof typeof revenueCategories
                      ]
                    }{" "}
                    · registrado por {text(r, "actor")}
                  </p>
                  <p>
                    {text(r, "player") || "Sem vínculo com jogador"}
                    {!!r.note && " · " + text(r, "note")}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Registro: {text(r, "created_at")}
                  </p>
                </li>
              ))}
            </ul>
            {revenues.has_more === true && (
              <a
                className="text-primary underline"
                href={
                  "/groups/" +
                  slug +
                  "/finance?" +
                  new URLSearchParams({
                    income_from: text(revenues, "from"),
                    income_until: text(revenues, "until"),
                    income_category: text(revenues, "category"),
                    income_offset: String(
                      Number(revenues.offset) + Number(revenues.limit),
                    ),
                  })
                }
              >
                Próxima página
              </a>
            )}
          </>
        ) : (
          <p>
            Consulta de receitas indisponível. Nenhum resultado foi presumido.
          </p>
        )}
        <p>
          Registros não podem ser editados ou excluídos. Correção ou estorno
          auditável depende de aprovação específica.
        </p>
      </CardContent>
    </Card>
  );
}
