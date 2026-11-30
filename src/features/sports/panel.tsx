import { randomUUID } from "node:crypto";
import Link from "next/link";
import { Card, CardHeader, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { SportForm } from "./form";
import {
  rows,
  row,
  field,
  instant,
  matchLabel,
  attendanceLabel,
  type SportRow,
} from "./view";
const hidden = (name: string, value: string) => (
  <input type="hidden" name={name} value={value} />
);
function Note() {
  return (
    <label className="grid gap-2 text-sm">
      Justificativa para auditoria
      <textarea name="note" required maxLength={500} className="form-control" />
    </label>
  );
}
function Code() {
  return (
    <label className="grid gap-2 text-sm">
      Código compartilhado pela conta
      <input name="code" required className="form-control" autoComplete="off" />
      <span className="text-muted-foreground">
        A pessoa gera este código na página Participações. Não é senha e não
        concede acesso ao grupo.
      </span>
    </label>
  );
}
function Choices({ people, value }: { people: SportRow[]; value?: string }) {
  return (
    <label className="grid gap-2 text-sm">
      Participante
      <select
        aria-label="Participante"
        name="player"
        className="form-control"
        defaultValue={value}
        required
      >
        {people.map((p) => (
          <option key={field(p, "player")} value={field(p, "player")}>
            {field(p, "name")}
          </option>
        ))}
      </select>
    </label>
  );
}
function Kind({ value = "goal" }: { value?: string }) {
  return (
    <label className="grid gap-2 text-sm">
      Evento
      <select
        aria-label="Evento"
        className="form-control"
        name="kind"
        defaultValue={value}
      >
        <option value="goal">Gol</option>
        <option value="assist">Assistência</option>
      </select>
    </label>
  );
}
export function SportStats({ data }: { data: unknown }) {
  const stats = rows(data);
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">Histórico esportivo acumulado</h2>
      <p className="text-sm text-muted-foreground">
        Partidas disputadas contam confirmações em jogos concluídos. Os números
        abaixo são eventos registrados, não um placar presumido.
      </p>
      {stats.length ? (
        <ul className="divide-y divide-border">
          {stats.map((s) => (
            <li
              className="py-3 [overflow-wrap:anywhere]"
              key={field(s, "player")}
            >
              <strong>{field(s, "name")}</strong>
              <p className="text-sm">
                {field(s, "games")} partida(s) concluída(s) ·{" "}
                {Number(field(s, "registered")) === 0
                  ? "Sem gols ou assistências registrados"
                  : field(s, "goals") +
                    " gols registrados · " +
                    field(s, "assists") +
                    " assistências registradas"}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p>Nenhuma participação ou estatística registrada.</p>
      )}
    </section>
  );
}
export function SportMatchPanel({
  data,
  history,
  slug,
  match,
  demo = false,
  timezone = "UTC",
}: {
  data: SportRow;
  history: SportRow | null;
  slug: string;
  match: string;
  demo?: boolean;
  timezone?: string;
}) {
  const people = rows(data.participants);
  const confirmed = people.filter((p) => p.status === "confirmed");
  const manager = data.manager === true;
  const guests = rows(history?.guests);
  const form = (op: string, label: string, children?: React.ReactNode) => (
    <SportForm
      slug={slug}
      match={match}
      op={op}
      request={randomUUID()}
      label={label}
      disabled={demo}
    >
      {children}
    </SportForm>
  );
  return (
    <div className="min-w-0 space-y-6">
      {demo && (
        <p role="status" className="feedback-error">
          Demonstração sintética isolada. Gravações desativadas; não comprova
          persistência real.
        </p>
      )}
      <header className="brand-surface space-y-3 rounded-xl border border-border p-5">
        <Badge>{matchLabel(data.status)}</Badge>
        <h1 className="text-3xl font-semibold [overflow-wrap:anywhere]">
          {field(data, "title")}
        </h1>
        <p>{instant(field(data, "starts"), timezone)}</p>
        <p>
          Capacidade: {field(data, "capacity")} · {confirmed.length}{" "}
          confirmado(s)
        </p>
        <p className="text-sm text-muted-foreground">
          Convidados desta partida não se tornam integrantes permanentes.
        </p>
      </header>
      <Card>
        <CardHeader>
          <h2 className="text-xl font-semibold">Participantes da partida</h2>
        </CardHeader>
        <CardContent className="space-y-4">
          {people.length ? (
            <ul className="divide-y divide-border">
              {people.map((p) => (
                <li key={field(p, "id")} className="space-y-3 py-3">
                  <strong className="[overflow-wrap:anywhere]">
                    {field(p, "name")}
                  </strong>
                  <p className="text-sm">
                    {p.kind === "guest" ? "Convidado ocasional" : "Integrante"}{" "}
                    · {attendanceLabel(p.status)}
                  </p>
                  {manager &&
                    p.kind === "guest" &&
                    p.status === "confirmed" &&
                    form(
                      "cancel",
                      "Cancelar participação",
                      <>
                        {hidden("id", field(p, "id"))}
                        <Note />
                      </>,
                    )}
                  {manager &&
                    data.status !== "cancelled" &&
                    p.kind === "guest" &&
                    p.status === "cancelled" &&
                    form(
                      "restore",
                      "Restaurar participação com auditoria",
                      <>
                        {hidden("id", field(p, "id"))}
                        <Note />
                      </>,
                    )}
                </li>
              ))}
            </ul>
          ) : (
            <p>Nenhum participante registrado.</p>
          )}
        </CardContent>
      </Card>
      {manager && data.status === "scheduled" && (
        <Card>
          <CardHeader>
            <h2 className="text-xl font-semibold">
              Convidados somente para esta partida
            </h2>
          </CardHeader>
          <CardContent className="grid gap-6 lg:grid-cols-2">
            <section className="space-y-3">
              <h3 className="font-semibold">Cadastro rápido, sem conta</h3>
              {form(
                "quick",
                "Adicionar convidado",
                <label className="grid gap-2 text-sm">
                  Nome do convidado
                  <input
                    name="name"
                    required
                    maxLength={100}
                    className="form-control"
                  />
                </label>,
              )}
              <p className="text-sm text-muted-foreground">
                Um novo cadastro cria uma identidade separada. Nomes iguais não
                são associados automaticamente.
              </p>
            </section>
            <section className="space-y-3">
              <h3 className="font-semibold">
                Reutilizar histórico explicitamente
              </h3>
              {guests.length ? (
                form(
                  "quick",
                  "Adicionar histórico selecionado",
                  <label className="grid gap-2 text-sm">
                    Histórico a reutilizar
                    <select
                      aria-label="Histórico a reutilizar"
                      name="player"
                      required
                      className="form-control"
                    >
                      {guests.map((g) => (
                        <option
                          key={field(g, "player")}
                          value={field(g, "player")}
                        >
                          {field(g, "name")}
                          {g.targetName
                            ? " · associado a " + field(g, "targetName")
                            : ""}
                        </option>
                      ))}
                    </select>
                  </label>,
                )
              ) : (
                <p>Nenhum histórico de convidado disponível neste grupo.</p>
              )}
            </section>
            <section className="space-y-3">
              <h3 className="font-semibold">Convidar conta BoraFute</h3>
              {form("invite", "Registrar convite no aplicativo", <Code />)}
              <p className="text-sm text-muted-foreground">
                Aceite autenticado obrigatório. Nenhum e-mail é enviado.
                Integrantes permanentes usam a presença normal; inativos
                retornam pelo convite individual de B.
              </p>
            </section>
            <section className="space-y-3">
              <h3 className="font-semibold">Encerrar o jogo</h3>
              {form(
                "complete",
                "Marcar partida como concluída",
                <p className="text-sm text-muted-foreground">
                  Confirme somente depois do jogo, para liberar os registros
                  esportivos.
                </p>,
              )}
            </section>
          </CardContent>
        </Card>
      )}
      {manager && (
        <Card>
          <CardHeader>
            <h2 className="text-xl font-semibold">Convites desta partida</h2>
          </CardHeader>
          <CardContent>
            {rows(data.invitations).length ? (
              <ul className="space-y-4">
                {rows(data.invitations).map((i) => (
                  <li key={field(i, "id")} className="space-y-2">
                    <p>
                      {field(i, "name")} ·{" "}
                      {(
                        {
                          pending: "Pendente",
                          accepted: "Aceito",
                          declined: "Recusado",
                          revoked: "Revogado",
                        } as Record<string, string>
                      )[field(i, "state")] ?? "Indisponível"}
                    </p>
                    {i.state === "pending" &&
                      form(
                        "revoke",
                        "Revogar convite",
                        hidden("id", field(i, "id")),
                      )}
                  </li>
                ))}
              </ul>
            ) : (
              <p>Nenhum convite registrado.</p>
            )}
          </CardContent>
        </Card>
      )}
      {manager && data.status === "completed" && (
        <Card>
          <CardHeader>
            <h2 className="text-xl font-semibold">
              Registrar gols e assistências
            </h2>
          </CardHeader>
          <CardContent>
            {confirmed.length ? (
              form(
                "event",
                "Registrar evento esportivo",
                <>
                  <Choices people={confirmed} />
                  <Kind />
                  <Note />
                </>,
              )
            ) : (
              <p>Não há participante confirmado para receber eventos.</p>
            )}
          </CardContent>
        </Card>
      )}
      {manager && (
        <Card>
          <CardHeader>
            <h2 className="text-xl font-semibold">
              Eventos e correções auditadas
            </h2>
          </CardHeader>
          <CardContent className="space-y-5">
            {rows(data.events).length ? (
              rows(data.events).map((e) => {
                const revisions = rows(e.revisions);
                const latest = row(revisions[0]);
                return (
                  <article
                    key={field(e, "id")}
                    className="space-y-3 rounded-lg border border-border p-4"
                  >
                    <p className="font-medium">
                      {field(latest, "name")} ·{" "}
                      {latest.kind === "goal" ? "Gol" : "Assistência"} ·{" "}
                      {latest.valid === true ? "Válido" : "Anulado"}
                    </p>
                    <details>
                      <summary className="cursor-pointer text-primary">
                        Ver trilha de correções
                      </summary>
                      <ul className="space-y-2 pt-3">
                        {revisions.map((v) => (
                          <li
                            key={field(v, "version")}
                            className="text-sm [overflow-wrap:anywhere]"
                          >
                            {field(v, "name")} ·{" "}
                            {v.kind === "goal" ? "Gol" : "Assistência"} ·{" "}
                            {v.valid === true ? "Válido" : "Anulado"} ·{" "}
                            {field(v, "note")} · responsável:{" "}
                            {field(v, "actor")} · {field(v, "at")}
                          </li>
                        ))}
                      </ul>
                    </details>
                    {data.status === "completed" &&
                      form(
                        "correct",
                        "Salvar correção auditada",
                        <>
                          {hidden("id", field(e, "id"))}
                          {hidden("version", field(latest, "version"))}
                          <Choices
                            people={confirmed}
                            value={field(latest, "player")}
                          />
                          <Kind value={field(latest, "kind")} />
                          <label className="grid gap-2 text-sm">
                            Situação do evento
                            <select
                              name="valid"
                              className="form-control"
                              defaultValue={String(latest.valid)}
                            >
                              <option value="true">Válido</option>
                              <option value="false">Anulado</option>
                            </select>
                          </label>
                          <Note />
                        </>,
                      )}
                  </article>
                );
              })
            ) : (
              <p>
                Nenhum evento esportivo registrado. Não há estatísticas
                presumidas.
              </p>
            )}
          </CardContent>
        </Card>
      )}
      <Card>
        <CardContent className="pt-6">
          <SportStats data={data.stats} />
        </CardContent>
      </Card>
      {manager && (
        <Link
          className="text-primary underline"
          href={"/groups/" + slug + "/guests"}
        >
          Histórico e vinculação de convidados deste grupo
        </Link>
      )}
      <Link
        className="block text-primary underline"
        href={"/groups/" + slug + "/matches"}
      >
        Voltar às partidas
      </Link>
    </div>
  );
}
export function SportHistoryPanel({
  data,
  slug,
  demo = false,
}: {
  data: SportRow;
  slug: string;
  demo?: boolean;
}) {
  return (
    <div className="min-w-0 space-y-6">
      {demo && <p role="status">Demonstração sintética — sem gravações.</p>}
      <h1 className="text-3xl font-semibold">Histórico de convidados</h1>
      <p>
        Identidades ocasionais não são integrantes permanentes. A associação
        exige confirmação administrativa e nunca é feita por nomes semelhantes.
      </p>
      {rows(data.guests).length ? (
        rows(data.guests).map((g) => (
          <Card key={field(g, "player")}>
            <CardHeader>
              <h2 className="text-xl font-semibold [overflow-wrap:anywhere]">
                {field(g, "name")}
              </h2>
              <p>
                {g.targetName
                  ? "Histórico associado a " + field(g, "targetName")
                  : "Sem associação a conta definitiva"}
              </p>
            </CardHeader>
            <CardContent className="space-y-5">
              <h3 className="font-semibold">
                Partidas associadas a este histórico
              </h3>
              <ul className="space-y-2">
                {rows(g.participations).map((part, index) => (
                  <li key={index} className="text-sm">
                    {field(part, "title")} · {instant(field(part, "starts"))} ·{" "}
                    {part.status === "confirmed" ? "Confirmado" : "Cancelado"}
                  </li>
                ))}
              </ul>
              <SportForm
                slug={slug}
                op="link"
                request={randomUUID()}
                label="Confirmar associação administrativa"
                disabled={demo}
              >
                {hidden("player", field(g, "player"))}
                {hidden("expected", field(g, "link"))}
                <Code />
                <Note />
              </SportForm>
              {Boolean(g.link) && (
                <SportForm
                  slug={slug}
                  op="unlink"
                  request={randomUUID()}
                  label="Encerrar associação equivocada"
                  disabled={demo}
                >
                  {hidden("player", field(g, "player"))}
                  {hidden("expected", field(g, "link"))}
                  <Note />
                </SportForm>
              )}
              <details>
                <summary className="cursor-pointer text-primary">
                  Auditoria de associações
                </summary>
                <ul className="space-y-2 pt-3">
                  {rows(g.history).map((h) => (
                    <li
                      key={field(h, "id")}
                      className="text-sm [overflow-wrap:anywhere]"
                    >
                      {field(h, "targetName")} · {field(h, "note")} ·
                      responsável: {field(h, "actor")} · {field(h, "at")}
                      {h.until
                        ? " · encerrada em " + field(h, "until")
                        : " · vigente"}
                    </li>
                  ))}
                </ul>
              </details>
            </CardContent>
          </Card>
        ))
      ) : (
        <p>Nenhum convidado registrado neste grupo.</p>
      )}
      <SportStats data={data.stats} />
      <Link
        href={"/groups/" + slug + "/matches"}
        className="text-primary underline"
      >
        Voltar às partidas
      </Link>
    </div>
  );
}
