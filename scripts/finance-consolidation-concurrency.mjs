// Real SQL sessions and locks in disposable PostgreSQL; not JWT/Data API evidence.
export async function runConsolidationConcurrency({
  sql,
  sqlAsync,
  sleep,
  randomUUID,
}) {
  const q = (v) => "'" + String(v).replaceAll("'", "''") + "'";
  const last = (r) => r.stdout.trim().split("\n").at(-1);
  const u = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const session = (n) =>
    "begin;set session authorization authenticated;select set_config('request.jwt.claim.sub'," +
    q(u(n)) +
    ",true);";
  const rpc = (op, g, p, req = randomUUID()) =>
    "select public.finance_command(" +
    [q(op), q(g), q(req), q(JSON.stringify(p)) + "::jsonb"].join(",") +
    ");";
  const assert = (v, msg) => {
    if (!v) throw Error("D5/D6 race FAIL: " + msg);
    console.log("FINANCE CONSOLIDATION concurrency PASS: " + msg);
  };
  sql(
    session(801) +
      "select public.create_group('Synthetic consolidation race','finance-consolidation-race');commit;",
  );
  // create_group returns UUID on this schema, resolve by synthetic slug rather than assuming JSON.
  const group = last(
    sql(
      "select id from public.groups where slug='finance-consolidation-race';",
    ),
  );
  const token = randomUUID().replaceAll("-", "").repeat(2);
  sql(
    session(801) +
      "select public.member_command('create_invitation'," +
      q(group) +
      ",gen_random_uuid()," +
      q(
        JSON.stringify({
          email: "finance-race-803@example.invalid",
          token_hash: token,
          delivery: "manual",
        }),
      ) +
      "::jsonb);commit;",
  );
  sql(
    session(803) +
      "select public.member_command('accept',null,gen_random_uuid()," +
      q(JSON.stringify({ kind: "individual", token_hash: token })) +
      "::jsonb);commit;",
  );
  const admin = last(
    sql(
      "select m.id from public.group_members m join public.players p on p.id=m.player_id where m.group_id=" +
        q(group) +
        "and p.user_id=" +
        q(u(803)) +
        ";",
    ),
  );
  sql(
    session(801) +
      "select public.set_member_role(" +
      q(group) +
      "," +
      q(admin) +
      ",'admin');commit;",
  );
  const competence = last(
    sql(
      "select(date_trunc('month',clock_timestamp()at time zone'America/Sao_Paulo')+interval'1 month')::date;",
    ),
  );
  const config = { competence, cut_day: 10, due_day: 15 };
  const first = sqlAsync(
    session(801) +
      rpc("cycle_set", group, config) +
      "select pg_sleep(0.3);commit;",
  );
  await sleep(60);
  const result = await Promise.all([
    first,
    sqlAsync(session(803) + rpc("cycle_set", group, config) + "commit;"),
  ]);
  assert(
    result.filter((x) => x.code === 0).length === 1 &&
      result.some((x) => x.stderr.includes("Configuration changed")),
    "optimistic configuration revision has one winner",
  );
  const today = last(
    sql("select(clock_timestamp()at time zone'America/Sao_Paulo')::date;"),
  );
  const revenue = {
      description: "Synthetic race contribution",
      amount: 1200,
      received: today,
      category: "contribution",
    },
    req = randomUUID();
  const a = sqlAsync(
    session(801) +
      rpc("revenue_create", group, revenue, req) +
      "select pg_sleep(0.3);commit;",
  );
  await sleep(60);
  const revenueResults = await Promise.all([
    a,
    sqlAsync(
      session(801) + rpc("revenue_create", group, revenue, req) + "commit;",
    ),
  ]);
  assert(
    revenueResults.every((x) => x.code === 0) &&
      last(
        sql(
          "select count(*)=1 and sum(amount_cents)=1200 from private.extra_revenues where group_id=" +
            q(group) +
            ";",
        ),
      ) === "t",
    "concurrent revenue retry creates one independent receipt",
  );
  const modeReq = randomUUID(),
    mode = { id: admin, type: "monthly", from: today };
  const m = sqlAsync(
    session(803) +
      rpc("mode_set", group, mode, modeReq) +
      "select pg_sleep(0.3);commit;",
  );
  await sleep(60);
  const modes = await Promise.all([
    m,
    sqlAsync(session(803) + rpc("mode_set", group, mode, modeReq) + "commit;"),
  ]);
  assert(
    modes.every((x) => x.code === 0) &&
      last(
        sql(
          "select count(*)=1 from private.financial_mode_events where group_id=" +
            q(group) +
            ";",
        ),
      ) === "t",
    "concurrent same-day modality retry appends once",
  );
  const bad = randomUUID();
  const aborted = await sqlAsync(
    session(803) +
      rpc(
        "revenue_create",
        group,
        { ...revenue, description: "Synthetic abort" },
        bad,
      ) +
      "select 1/0;commit;",
  );
  assert(
    aborted.code !== 0 &&
      last(
        sql(
          "select count(*)=0 from private.finance_receipts where request=" +
            q(bad) +
            ";",
        ),
      ) === "t" &&
      last(
        sql(
          "select count(*)=1 from private.extra_revenues where group_id=" +
            q(group) +
            ";",
        ),
      ) === "t",
    "receipt, revenue and audit rolled back atomically",
  );
  assert(
    last(
      sql(
        "select count(*)=0 from private.financial_obligations where group_id=" +
          q(group) +
          ";",
      ),
    ) === "t",
    "mode/revenue concurrency does not constitute or settle debt",
  );
}
