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
    today: "2026-12-20",
    revenuesReady: true,
    cycleCompletionReady: true,
    monthlyWindows: manager
      ? [
          {
            competence: "2026-11-01",
            cut: "2026-11-30",
            due: "2026-12-15",
            timezone: "America/Sao_Paulo",
            opensAt: "2026-12-01T00:00:00-03:00",
            endsAt: "2026-12-21T00:00:00-03:00",
            lastCutDay: "2026-12-20",
            pastDue: true,
            sealed: false,
            priceReady: true,
            amount: 8000,
            eligible: [
              {
                player: other,
                name: "Jogador sintético",
                periodStart: "2026-10-01T00:00:00-03:00",
                periodEnd: "2026-12-03T12:00:00-03:00",
                inactiveAfterCut: true,
                active: false,
                obligation: null,
              },
            ],
          },
        ]
      : [],
    cyclePreview: {
      competence: "2026-12-01",
      cut_on: "2026-12-20",
      due_on: "2027-01-20",
    },
    cycleNextPreview: { cut_on: "2027-01-15", due_on: "2027-01-20" },
    cycleCanClose: false,
    cycleSettings: manager
      ? [
          {
            id: "55555555-5555-4555-8555-555555555555",
            from: "2027-01-01",
            revision: 1,
            cut: 15,
            due: 20,
            actor: "Gestor sintético",
          },
          {
            id,
            from: "2026-12-01",
            revision: 1,
            cut: 20,
            due: 20,
            actor: "Gestor sintético",
          },
          {
            id: "66666666-6666-4666-8666-666666666666",
            from: "2026-11-01",
            revision: 1,
            cut: 30,
            due: 15,
            actor: "Gestor sintético",
          },
          {
            id: "77777777-7777-4777-8777-777777777777",
            from: "2026-10-01",
            revision: 1,
            cut: 31,
            due: 15,
            actor: "Gestor sintético",
          },
        ]
      : [],
    cycles: manager
      ? [
          {
            id,
            competence: "2026-10-01",
            cut_on: "2026-10-31",
            due_on: "2026-11-15",
            amount_cents: 8000,
          },
        ]
      : [],
    eligibleMonthly: manager
      ? [{ player: other, name: "Jogador sintético", active: true }]
      : [],
    currentModes: [
      {
        member: other,
        player: other,
        name: "Jogador sintético",
        type: "monthly",
        effectiveAt: "2026-12-10T20:00:00-03:00",
      },
    ],
    modeHistory: [],
    timezone: "America/Sao_Paulo",
    prices: [
      {
        id,
        monthly_enabled: true,
        monthly_amount_cents: 8000,
        casual_enabled: true,
        casual_amount_cents: 2500,
        due_day: 15,
        effective_from: "2026-10-01",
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
        id: "44444444-4444-4444-8444-444444444444",
        player: other,
        name: "Jogador sintético",
        kind: "monthly",
        competence: "2026-10-01",
        cut: "2026-10-31",
        cycle: id,
        amount: 8000,
        due: "2026-11-15",
        state: "pending",
      },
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
    cycleSettings: [],
    cycles: [],
    eligibleMonthly: [],
    monthlyWindows: [],
    currentModes: [],
    modeHistory: [],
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
          revenues={
            manager
              ? {
                  from: "2026-12-01",
                  until: "2026-12-20",
                  category: "",
                  offset: 0,
                  limit: 50,
                  has_more: false,
                  total_cents: q.view === "empty" ? "0" : "4000",
                  entries:
                    q.view === "empty"
                      ? []
                      : [
                          {
                            id,
                            description:
                              "Contribuição extraordinária sintética",
                            amount_cents: 4000,
                            received_on: "2026-12-19",
                            category: "contribution",
                            actor: "Gestor sintético",
                            created_at: "2026-12-19T12:00:00-03:00",
                            player: null,
                            note: "Demonstração sem persistência",
                          },
                        ],
                }
              : undefined
          }
          demo
        />
      )}
    </main>
  );
}
