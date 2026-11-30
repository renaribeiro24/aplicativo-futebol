import { notFound } from "next/navigation";
import { FinancePanel } from "@/features/finance/panel";
export default async function FinanceDemo({
  searchParams,
}: {
  searchParams: Promise<{ role?: string; view?: string }>;
}) {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.FINANCE_UI_DEMO !== "1"
  )
    notFound();
  const q = await searchParams;
  const manager = q.role !== "player",
    owner = manager && q.role !== "admin";
  const id = "11111111-1111-4111-8111-111111111111";
  const other = "22222222-2222-4222-8222-222222222222";
  const guest = "33333333-3333-4333-8333-333333333333";
  const data = {
    manager,
    owner,
    today: "2026-11-30",
    timezone: "America/Sao_Paulo",
    prices: [
      {
        id,
        monthly_enabled: true,
        monthly_amount_cents: 8000,
        casual_enabled: true,
        casual_amount_cents: 2500,
        due_day: 31,
        effective_from: "2026-11-01",
        effective_until: null,
      },
    ],
    guestPrices: [{ id: other, amount: 3500, from: "2026-11-01", until: null }],
    members: manager
      ? [
          {
            id,
            name: "Proprietário sintético",
            role: "owner",
            status: "active",
          },
          {
            id: other,
            name: "Jogador sintético",
            role: "player",
            status: "active",
          },
        ]
      : [],
    beneficiaries: manager
      ? [{ id: guest, name: "Convidado sintético", kind: "guest" }]
      : [],
    terms: [{ player: other, type: "casual", from: "2026-11-01", until: null }],
    eligible: manager
      ? [
          {
            id: other,
            match: id,
            name: "Jogador sintético",
            title: "Partida sintética concluída",
            kind: "casual",
          },
          {
            id: guest,
            match: id,
            name: "Convidado sintético",
            title: "Partida sintética concluída",
            kind: "guest",
          },
        ]
      : [],
    obligations: [
      {
        id: other,
        player: other,
        name: "Jogador sintético",
        kind: "casual",
        competence: null,
        match: "Partida sintética concluída",
        amount: 2500,
        due: "2026-12-01",
        state: "pending",
      },
      ...(manager
        ? [
            {
              id: guest,
              player: guest,
              name: "Convidado sintético",
              kind: "guest",
              competence: null,
              match: "Partida sintética concluída",
              amount: 3500,
              due: "2026-12-01",
              state: "exempt",
            },
          ]
        : []),
    ],
    exemptions: [
      {
        id,
        player: other,
        name: "Jogador sintético",
        kind: "monthly",
        from: "2026-12-01T00:00:00Z",
        until: null,
        revoked: null,
        actor: manager ? "Gestor sintético" : null,
        note: manager ? "Isenção sintética futura" : null,
      },
    ],
    audit: manager
      ? [
          {
            operation: "waive",
            actor: "Gestor sintético",
            at: "2026-11-30T12:00:00Z",
            note: "Demonstração sem persistência",
          },
        ]
      : [],
  };
  const empty = {
    ...data,
    prices: [],
    guestPrices: [],
    members: [],
    beneficiaries: [],
    terms: [],
    eligible: [],
    obligations: [],
    exemptions: [],
    audit: [],
  };
  return (
    <main className="mx-auto max-w-6xl space-y-4 p-4">
      <p role="status" className="rounded-lg border p-3">
        Demonstração sintética isolada. Gravações desabilitadas; não comprova
        persistência autenticada.
      </p>
      {q.view === "preparation" ? (
        <div>
          <h1 className="text-2xl font-bold">Financeiro em preparação</h1>
          <p>Nenhuma alteração foi salva.</p>
        </div>
      ) : (
        <FinancePanel
          slug="demonstracao-sintetica"
          data={q.view === "empty" ? empty : data}
          demo
        />
      )}
    </main>
  );
}
