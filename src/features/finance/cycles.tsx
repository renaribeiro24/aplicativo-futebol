"use client";
import { useState } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { FinanceForm as Form } from "./form";
import { Input, fieldClass, hidden } from "./fields";
import { type FinanceRow, items, text, record, category, money } from "./view";
export function FinancialCycles({
  data,
  slug,
  demo = false,
}: {
  data: FinanceRow;
  slug: string;
  demo?: boolean;
}) {
  const today = text(data, "today"),
    current = today.slice(0, 8) + "01";
  const [effective, setEffective] = useState(current.slice(0, 7));
  if (!data.cyclePreview) return null;
  const plan = record(data.cyclePreview),
    next = data.cycleNextPreview ? record(data.cycleNextPreview) : null;
  const settings = items(data.cycleSettings),
    existing = settings.find((s) => text(s, "from") === effective + "-01");
  const manager = data.manager === true;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Ciclos e modalidades</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <p>
          Fuso do grupo: {text(data, "timezone")}. O dia de corte é inclusivo. A
          consolidação só fica disponível após o encerramento desse dia. Sem
          pró-rata.
        </p>
        <dl className="grid gap-3 sm:grid-cols-3">
          <div>
            <dt>Competência atual</dt>
            <dd>{current}</dd>
          </div>
          <div>
            <dt>Corte atual</dt>
            <dd>{text(plan, "cut_on") || "Não configurado"}</dd>
          </div>
          <div>
            <dt>Vencimento</dt>
            <dd>
              {text(plan, "due_on") || "Aguardando configuração ou decisão"}
            </dd>
          </div>
        </dl>
        {next && (
          <p>
            Próximo ciclo: corte {text(next, "cut_on")} · vencimento{" "}
            {text(next, "due_on") || "a definir"}. Dias inexistentes no mês usam
            o último dia. Quando o vencimento antecede o corte, utiliza-se o
            próximo mês.
          </p>
        )}
        {manager && (
          <>
            <h3 className="font-semibold">Configuração atual e futura</h3>
            <p>
              Datas podem ser configuradas por Proprietário e Administradores.
              Valores permanecem exclusivos do Proprietário. Alterações produzem
              efeito em competências futuras; a configuração inicial da atual é
              permitida somente quando o servidor confirmar sua segurança.
            </p>
            <Form
              slug={slug}
              op="cycle_set"
              label="Registrar datas financeiras"
              demo={demo}
            >
              <label className="block text-sm">
                Competência de início
                <input
                  aria-label="Competência de início"
                  className={fieldClass}
                  type="month"
                  name="competence"
                  required
                  min={current.slice(0, 7)}
                  value={effective}
                  onChange={(e) => setEffective(e.target.value)}
                />
              </label>
              {existing && hidden("expected", text(existing, "id"))}
              <Input
                name="cut_day"
                label="Dia de corte"
                type="number"
                min="1"
                max="31"
                required
              />
              <Input
                name="due_day"
                label="Dia de vencimento do ciclo"
                type="number"
                min="1"
                max="31"
                required
              />
            </Form>
            <ul className="divide-y">
              {settings.map((s) => (
                <li className="py-2" key={text(s, "id")}>
                  A partir de {text(s, "from")} · corte {text(s, "cut")} ·
                  vencimento {text(s, "due")} · revisão {text(s, "revision")} ·{" "}
                  {text(s, "actor")}
                </li>
              ))}
            </ul>
            <h3 className="font-semibold">Modalidade financeira</h3>
            <p>
              A mudança para Mensalista pode ocorrer hoje ou ser agendada. Hoje,
              vale a partir do registro; o pagamento depende da modalidade
              vigente ao fim do corte. Obrigações anteriores permanecem
              inalteradas.
            </p>
            <Form
              slug={slug}
              op="mode_set"
              label="Registrar modalidade"
              demo={demo}
            >
              <label className="block text-sm">
                Integrante
                <select
                  aria-label="Integrante da modalidade"
                  name="id"
                  required
                  className={fieldClass}
                >
                  <option value="">Selecione</option>
                  {items(data.currentModes).map((m) => (
                    <option key={text(m, "member")} value={text(m, "member")}>
                      {text(m, "name")} · {category(m.type)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                Modalidade
                <select
                  aria-label="Modalidade financeira"
                  name="type"
                  className={fieldClass}
                >
                  <option value="casual">Avulso</option>
                  <option value="monthly">Mensalista</option>
                </select>
              </label>
              <Input
                name="from"
                label="Início da modalidade"
                type="date"
                min={today}
                required
              />
            </Form>
          </>
        )}
        <ul className="divide-y">
          {items(data.currentModes).map((m) => (
            <li className="py-2" key={text(m, "member")}>
              {manager ? text(m, "name") : "Sua modalidade"}: {category(m.type)}
            </li>
          ))}
        </ul>
        <details>
          <summary>Histórico de alterações de modalidade</summary>
          <ul>
            {items(data.modeHistory).map((m) => (
              <li className="py-2" key={text(m, "id")}>
                {manager ? text(m, "name") : "Sua modalidade"} ·{" "}
                {category(m.type)} · {text(m, "effectiveAt")} · fuso{" "}
                {text(m, "timezone")}
                {manager && " · " + text(m, "actor")}
                {m.scopeCurrent === false && (
                  <p>Período encerrado: sem efeito no retorno.</p>
                )}
              </li>
            ))}
          </ul>
          <p>
            Classificações legadas são preservadas no histórico anterior. Uma
            nova revisão não apaga a anterior.
          </p>
        </details>
        {manager && (
          <>
            <h3 className="font-semibold">Consolidar mensalidades</h3>
            <p>
              Apenas competência corrente, sem backfill. Cada integrante pode
              ter uma única mensalidade por competência. Não há baixa de
              pagamentos.
            </p>
            {data.cycleCanClose === true ? (
              <Form
                slug={slug}
                op="cycle_close"
                label="Consolidar ciclo atual"
                demo={demo}
              >
                {hidden("competence", current)}
              </Form>
            ) : (
              <p>
                Consolidação indisponível: aguarde o fechamento inclusivo do
                corte e confira configuração e preço.
              </p>
            )}
            <ul>
              {items(data.eligibleMonthly).map((m) => (
                <li className="space-y-2 border-b py-3" key={text(m, "player")}>
                  <p>
                    {text(m, "name")}
                    {m.active !== true &&
                      " · período inativo, constituição bloqueada"}
                  </p>
                  {m.active === true && (
                    <Form
                      slug={slug}
                      op="issue_monthly"
                      label="Constituir mensalidade"
                      demo={demo}
                    >
                      {hidden("player", text(m, "player"))}
                      {hidden("competence", current)}
                    </Form>
                  )}
                </li>
              ))}
            </ul>
            <details>
              <summary>Histórico dos ciclos</summary>
              <ul>
                {items(data.cycles).map((c) => (
                  <li className="py-2" key={text(c, "id")}>
                    {text(c, "competence")} · corte {text(c, "cut_on")} ·
                    vencimento {text(c, "due_on")} · {money(c.amount_cents)}
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}
      </CardContent>
    </Card>
  );
}
