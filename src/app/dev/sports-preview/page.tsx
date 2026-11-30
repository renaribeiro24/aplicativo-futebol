import { SportInboxPanel } from "@/features/sports/inbox";
import { notFound } from "next/navigation";
import { SportMatchPanel, SportHistoryPanel } from "@/features/sports/panel";
export default async function SportDemo({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; state?: string; role?: string }>;
}) {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.SPORT_UI_DEMO !== "1"
  )
    notFound();
  const q = await searchParams;
  const player = "11111111-1111-4111-8111-111111111111";
  const id = "22222222-2222-4222-8222-222222222222";
  const event = "33333333-3333-4333-8333-333333333333";
  const history = {
    guests: [
      {
        player,
        name: "Convidado sintético",
        link: "44444444-4444-4444-8444-444444444444",
        targetName: "Perfil definitivo sintético",
        history: [
          {
            id: "55555555-5555-4555-8555-555555555555",
            targetName: "Perfil definitivo sintético",
            at: "2026-11-30T21:00:00Z",
            until: null,
            note: "Associação demonstrativa",
            actor: "Gestor sintético",
          },
        ],
      },
    ],
    stats: [
      {
        player,
        name: "Convidado sintético",
        games: 1,
        goals: 1,
        assists: 0,
        registered: 1,
      },
    ],
  };
  const match = {
    manager: q.role !== "player",
    title: "Partida demonstrativa — dados sintéticos",
    starts: "2026-11-30T20:00:00Z",
    status: q.state === "completed" ? "completed" : "scheduled",
    capacity: 10,
    participants: [
      {
        id,
        player,
        name: "Convidado sintético",
        kind: "guest",
        status: "confirmed",
      },
      {
        id: "66666666-6666-4666-8666-666666666666",
        player: "77777777-7777-4777-8777-777777777777",
        name: "Convidado sintético cancelado",
        kind: "guest",
        status: "cancelled",
      },
    ],
    stats: history.stats,
    invitations: [
      { id: event, name: "Conta técnica sintética", state: "pending" },
    ],
    events: [
      {
        id: event,
        revisions: [
          {
            version: 1,
            player,
            name: "Convidado sintético",
            kind: "goal",
            valid: true,
            note: "Registro demonstrativo",
            at: "2026-11-30T21:00:00Z",
            actor: "Gestor sintético",
          },
        ],
      },
    ],
  };
  return (
    <main className="mx-auto max-w-5xl p-4">
      {q.view === "inbox" ? (
        <SportInboxPanel
          demo
          code={{ code: player }}
          inbox={{
            invitations: [
              {
                id: event,
                title: "Partida demonstrativa",
                group: "Grupo sintético",
                starts: "2026-11-30T20:00:00Z",
                ends: "2026-11-30T21:00:00Z",
                timezone: "UTC",
                state: "pending",
                status: "scheduled",
              },
            ],
          }}
        />
      ) : q.view === "history" ? (
        <SportHistoryPanel data={history} slug="synthetic-only" demo />
      ) : (
        <SportMatchPanel
          data={match}
          history={history}
          slug="synthetic-only"
          match={id}
          demo
        />
      )}
    </main>
  );
}
