"use client";
import { useState } from "react";
import Link from "next/link";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { FinanceForm as Form } from "./form";
import { Input, hidden, Note, fieldClass } from "./fields";
import { FinancialCycles } from "./cycles";
import { ExtraRevenues } from "./revenues";
import {
  type FinanceRow,
  items,
  text,
  money,
  revenueMoney,
  category,
  operationLabel,
} from "./view";
export function FinancePanel({
  data,
  slug,
  demo = false,
  revenues,
}: {
  data: FinanceRow;
  slug: string;
  demo?: boolean;
  revenues?: FinanceRow;
}) {
  const manager = data.manager === true;
  const owner = data.owner === true;
  const today = text(data, "today");
  const [stateFilter, setStateFilter] = useState("");
  const [kindFilter, setKindFilter] = useState("");
  const [memberFilter, setMemberFilter] = useState("");
  const [competence, setCompetence] = useState("");
  const allObligations = items(data.obligations);
  const summaryMetrics = [
    ["Obrigações registradas", allObligations.length],
    ["Pendentes", allObligations.filter((o) => o.state === "pending").length],
    ["Isentas", allObligations.filter((o) => o.state === "exempt").length],
  ] as const;
  const obligations = allObligations.filter(
    (o) =>
      (!stateFilter || o.state === stateFilter) &&
      (!kindFilter || o.kind === kindFilter) &&
      (!memberFilter ||
        o.player === memberFilter ||
        o.canonical === memberFilter) &&
      (!competence || text(o, "competence").startsWith(competence)),
  );
  const members = items(data.members);
  const guests = items(data.beneficiaries);
  const memberNames = new Map(
    members.map((m) => [text(m, "id"), text(m, "name")]),
  );
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold">
          {manager ? "Gestão financeira" : "Meu financeiro"}
        </h1>
        <p className="text-muted-foreground">
          Valores em reais. Isenção total não significa pagamento. Nenhuma
          cobrança externa ou baixa de pagamento é realizada aqui.
        </p>
        <Link className="text-primary underline" href={"/groups/" + slug}>
          Voltar ao grupo
        </Link>
        {manager && (
          <Link
            className="ml-4 text-primary underline"
            href={"/groups/" + slug + "/settings"}
          >
            Administração
          </Link>
        )}
      </header>
      <section aria-label="Resumo financeiro" className="space-y-3">
        <h2 className="text-xl font-semibold">Resumo financeiro</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {summaryMetrics.map(([label, count]) => (
            <Card key={label}>
              <CardHeader>
                <CardTitle>
                  <h3>{label}</h3>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold [overflow-wrap:anywhere]">
                  {count}
                </p>
              </CardContent>
            </Card>
          ))}
          {manager && (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h3>Receitas avulsas do período</h3>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <p className="text-2xl font-semibold [overflow-wrap:anywhere]">
                  {revenues
                    ? revenueMoney(revenues.total_cents)
                    : "Consulta indisponível"}
                </p>
                <p className="text-sm text-muted-foreground">
                  Total recebido no filtro consultado. Não é saldo de caixa.
                </p>
              </CardContent>
            </Card>
          )}
        </div>
      </section>
      <FinancialCycles data={data} slug={slug} demo={demo} />
      <ExtraRevenues data={data} revenues={revenues} slug={slug} demo={demo} />
      {owner && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Valores e vigências</h2>
            </CardTitle>
            <CardDescription>
              Preços existentes não são substituídos automaticamente. Encerre a
              vigência em operação independente antes de criar uma versão que
              conflite.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6 lg:grid-cols-2">
            <div>
              <h2 className="mb-3 font-semibold">Mensalidade e avulso</h2>
              <Form
                slug={slug}
                op="price"
                label="Salvar nova política"
                demo={demo}
              >
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="monthly_enabled" />
                  Habilitar mensalidade
                </label>
                <Input name="monthly_amount" label="Mensalidade (R$)" />
                {!data.cyclePreview && (
                  <Input
                    name="due_day"
                    label="Dia de vencimento mensal"
                    type="number"
                    min="1"
                    max="31"
                  />
                )}
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="casual_enabled" />
                  Habilitar valor avulso
                </label>
                <Input name="casual_amount" label="Avulso por partida (R$)" />
                <Input
                  name="from"
                  label="Início da política"
                  type="date"
                  min={today}
                  required
                />
                <Input
                  name="until"
                  label="Fim exclusivo da política (opcional)"
                  type="date"
                  min={today}
                />
              </Form>
            </div>
            <div>
              <h2 className="mb-3 font-semibold">Convidados ocasionais</h2>
              <Form
                slug={slug}
                op="guest_price"
                label="Salvar preço de convidado"
                demo={demo}
              >
                <Input
                  name="amount"
                  label="Convidado por partida (R$)"
                  required
                />
                <Input
                  name="from"
                  label="Início do preço de convidado"
                  type="date"
                  min={today}
                  required
                />
                <Input
                  name="until"
                  label="Fim exclusivo do preço (opcional)"
                  type="date"
                  min={today}
                />
              </Form>
            </div>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Histórico de preços</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div>
            <h2 className="font-semibold">Mensalidade / avulso</h2>
            {items(data.prices).length === 0 && (
              <p>Nenhuma política cadastrada.</p>
            )}
            {items(data.prices).map((p) => (
              <div key={text(p, "id")} className="space-y-2 border-b py-3">
                <p>
                  {text(p, "effective_from")} até{" "}
                  {text(p, "effective_until") || "sem encerramento"}
                </p>
                <p>
                  Mensalidade:{" "}
                  {p.monthly_enabled
                    ? money(p.monthly_amount_cents)
                    : "desabilitada"}{" "}
                  · Avulso:{" "}
                  {p.casual_enabled
                    ? money(p.casual_amount_cents)
                    : "desabilitado"}
                </p>
                {p.monthly_enabled === true && !data.cyclePreview && (
                  <p>
                    Vencimento: dia {text(p, "due_day")} (último dia nos meses
                    mais curtos).
                  </p>
                )}
                {owner && !p.effective_until && (
                  <Form
                    slug={slug}
                    op="close_price"
                    label="Encerrar política em data futura"
                    demo={demo}
                  >
                    {hidden("id", text(p, "id"))}
                    <Input
                      name="until"
                      label="Encerramento exclusivo"
                      type="date"
                      min={today}
                      required
                    />
                  </Form>
                )}
              </div>
            ))}
          </div>
          <div>
            <h2 className="font-semibold">Convidados</h2>
            {items(data.guestPrices).length === 0 && (
              <p>
                Preço de convidado não configurado. Nenhum valor avulso será
                presumido.
              </p>
            )}
            {items(data.guestPrices).map((p) => (
              <div key={text(p, "id")} className="space-y-2 border-b py-3">
                <p>
                  {money(p.amount)} · {text(p, "from")} até{" "}
                  {text(p, "until") || "sem encerramento"}
                </p>
                {owner && !p.until && (
                  <Form
                    slug={slug}
                    op="close_guest_price"
                    label="Encerrar preço de convidado"
                    demo={demo}
                  >
                    {hidden("id", text(p, "id"))}
                    <Input
                      name="until"
                      label="Encerramento do preço"
                      type="date"
                      min={today}
                      required
                    />
                  </Form>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>
              {data.cyclePreview
                ? "Histórico anterior de modalidades e períodos"
                : "Modalidades e períodos"}
            </h2>
          </CardTitle>
          <CardDescription>
            Registros originais preservados; revisões acima podem substituir a
            classificação atual sem reescrever estes registros. Modalidade
            independe do papel administrativo. Novas admissões e retornos
            começam como Avulso. Alterações vigem a partir do registro ou da
            data agendada e preservam obrigações anteriores.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {manager && (
            <Link
              className="text-primary underline"
              href={"/groups/" + slug + "/members"}
            >
              Administrar modalidades em Integrantes
            </Link>
          )}
          {items(data.terms).length === 0 && (
            <p>Nenhuma modalidade disponível.</p>
          )}
          <ul className="divide-y">
            {items(data.terms).map((t, i) => (
              <li key={i} className="py-3">
                {manager
                  ? (memberNames.get(text(t, "player")) ?? "Integrante")
                  : "Sua modalidade"}{" "}
                · {category(t.type)} · {text(t, "from")} até{" "}
                {text(t, "until") || "sem encerramento"} ·{" "}
                {t.period
                  ? "Período de participação: " +
                    text(t, "periodStart") +
                    " até " +
                    (text(t, "periodEnd") || "ativo")
                  : "Classificação legada preservada"}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      {manager && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Constituir obrigações</h2>
            </CardTitle>
            <CardDescription>
              Operações manuais, sem geração retroativa automática. Mensalidade
              integral segue a modalidade e a participação no fechamento
              inclusivo do corte, sem pró-rata. Avulso e convidado exigem
              confirmação em partida concluída de hoje.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <h2 className="font-semibold">Participações para conferência</h2>
            <p className="text-sm text-muted-foreground">
              O servidor revalida modalidade, vigência, participação e preço
              antes de gravar. Não há débito por falta de configuração.
            </p>
            {items(data.eligible).length === 0 && (
              <p>
                Nenhuma participação confirmada em partida concluída de hoje.
              </p>
            )}
            {items(data.eligible).map((p) => (
              <Form
                key={text(p, "id")}
                slug={slug}
                op="issue_match"
                label="Constituir obrigação da participação"
                demo={demo}
              >
                <p>
                  {text(p, "name")} · {text(p, "title")} · {category(p.kind)}
                </p>
                {hidden("match", text(p, "match"))}
                {hidden("attendance", text(p, "id"))}
                {hidden("kind", text(p, "kind"))}
                <Input
                  name="due"
                  label="Vencimento explícito da participação"
                  type="date"
                  min={today}
                  required
                />
              </Form>
            ))}
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Obrigações e situação</h2>
          </CardTitle>
          <CardDescription>
            Pendente indica obrigação constituída; isenta indica dispensa total,
            nunca pagamento. Valores originais são preservados.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-sm">
              Situação
              <select
                className={fieldClass}
                value={stateFilter}
                onChange={(e) => setStateFilter(e.target.value)}
              >
                <option value="">Todas</option>
                <option value="pending">Pendente</option>
                <option value="exempt">Isenta</option>
              </select>
            </label>
            <label className="text-sm">
              Modalidade
              <select
                className={fieldClass}
                aria-label="Modalidade"
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value)}
              >
                <option value="">Todas</option>
                <option value="monthly">Mensalidade</option>
                <option value="casual">Avulso</option>
                <option value="guest">Convidado</option>
              </select>
            </label>
            {manager && (
              <label className="text-sm">
                Integrante
                <select
                  className={fieldClass}
                  aria-label="Filtrar integrante"
                  value={memberFilter}
                  onChange={(e) => setMemberFilter(e.target.value)}
                >
                  <option value="">Todos</option>
                  {[...members, ...guests].map((m) => (
                    <option key={text(m, "id")} value={text(m, "id")}>
                      {text(m, "name")}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="text-sm">
              Competência
              <input
                className={fieldClass}
                type="month"
                value={competence}
                onChange={(e) => setCompetence(e.target.value)}
              />
            </label>
          </div>
          {obligations.length === 0 ? (
            <p>Nenhuma obrigação para os filtros selecionados.</p>
          ) : (
            <ul aria-label="Obrigações financeiras" className="space-y-4">
              {obligations.map((o) => (
                <li
                  key={text(o, "id")}
                  className="space-y-2 rounded-xl border p-4 [overflow-wrap:anywhere]"
                >
                  <p className="font-semibold">
                    {text(o, "name")} · {money(o.amount)}
                  </p>
                  <p>
                    {category(o.kind)} ·{" "}
                    {text(o, "competence") || text(o, "match")} · Vencimento{" "}
                    {text(o, "due")}
                  </p>
                  {o.kind === "monthly" && text(o, "cut") !== "" && (
                    <p>Data de corte desta competência: {text(o, "cut")}</p>
                  )}
                  <p>
                    {o.state === "exempt" ? "Isenta integralmente" : "Pendente"}
                  </p>
                  {manager && o.state === "pending" && (
                    <Form
                      slug={slug}
                      op="waive"
                      label="Conceder isenção total desta obrigação"
                      demo={demo}
                    >
                      {hidden("id", text(o, "id"))}
                      <Note />
                    </Form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      {manager && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Isenções por período</h2>
            </CardTitle>
            <CardDescription>
              Somente totais, para fatos futuros. Modalidades de integrantes
              ficam vinculadas ao período de participação; retorno não restaura
              isenções. Revogar não reabre obrigações já isentas.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Form
              slug={slug}
              op="exempt_period"
              label="Conceder isenção total futura"
              demo={demo}
            >
              <label className="block text-sm">
                Beneficiário
                <select className={fieldClass} name="player" required>
                  <option value="">Selecione</option>
                  {[
                    ...members.filter((m) => m.status === "active"),
                    ...guests,
                  ].map((m) => (
                    <option key={text(m, "id")} value={text(m, "id")}>
                      {text(m, "name")}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                Abrangência
                <select className={fieldClass} name="kind" required>
                  <option value="monthly">Mensalidade</option>
                  <option value="casual">Avulso</option>
                  <option value="guest">Convidado ocasional</option>
                </select>
              </label>
              <Input
                name="starts"
                label="Início da isenção (horário deste dispositivo)"
                type="datetime-local"
                required
              />
              <Input
                name="ends"
                label="Fim exclusivo da isenção (opcional)"
                type="datetime-local"
              />
              <Note />
            </Form>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Histórico de isenções</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {items(data.exemptions).length === 0 && (
            <p>Nenhuma isenção por período.</p>
          )}
          {items(data.exemptions).map((e) => (
            <div
              key={text(e, "id")}
              className="space-y-2 border-b py-4 [overflow-wrap:anywhere]"
            >
              <p>
                {text(e, "name")} · {category(e.kind)} · {text(e, "from")} até{" "}
                {text(e, "until") || "sem encerramento"}
              </p>
              <p>
                {e.revoked
                  ? "Revogada para efeitos futuros"
                  : "Vigência registrada"}
              </p>
              {e.scopeCurrent === false && (
                <p>Período encerrado: esta isenção não se aplica ao retorno.</p>
              )}
              {manager && (
                <p>
                  {text(e, "actor")} · {text(e, "note")}
                </p>
              )}
              {manager && !e.revoked && (
                <Form
                  slug={slug}
                  op="revoke_exemption"
                  label="Revogar efeitos futuros"
                  demo={demo}
                >
                  {hidden("id", text(e, "id"))}
                  <Note />
                </Form>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
      {manager && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Auditoria financeira recente</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {items(data.audit).map((a, i) => (
                <li key={i} className="py-3 text-sm [overflow-wrap:anywhere]">
                  {operationLabel(a.operation)} · {text(a, "actor")} ·{" "}
                  {text(a, "at")} · {text(a, "note")}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
