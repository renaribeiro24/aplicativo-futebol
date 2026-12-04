// Injected disposable PostgreSQL helpers only; never accepts a remote URL.
export async function runFinanceConcurrency({
  sql,
  sqlAsync,
  sleep,
  randomUUID,
}) {
  const user = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const session = (n) =>
    "begin;set session authorization authenticated;select set_config('request.jwt.claim.sub','" +
    user(n) +
    "',true);";
  const quote = (v) => "'" + String(v).replaceAll("'", "''") + "'";
  const payload = (p) => quote(JSON.stringify(p)) + "::jsonb";
  const last = (r) => r.stdout.trim().split("\n").at(-1);
  const rpc = (op, g, p = {}, req = randomUUID()) =>
    "select public.finance_command(" +
    quote(op) +
    "," +
    quote(g) +
    "," +
    quote(req) +
    "," +
    payload(p) +
    ");";
  const sports = (op, g, m, p = {}) =>
    "select public.sport_command(" +
    quote(op) +
    "," +
    quote(g) +
    "," +
    (m ? quote(m) : "null") +
    ",gen_random_uuid()," +
    payload(p) +
    ");";
  sql(
    "insert into auth.users(id,email,email_confirmed_at) select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'finance-race-'||n||'@example.invalid',now() from generate_series(801,804)n;",
  );
  for (let n = 801; n <= 804; n++)
    sql(
      session(n) +
        "select public.ensure_my_identity('Finance race synthetic " +
        n +
        "');commit;",
    );
  sql(
    session(801) +
      "select public.create_group('Finance race synthetic','finance-race-d');commit;",
  );
  const g = last(
    sql("select id from public.groups where slug='finance-race-d';"),
  );
  const today = last(
    sql("select(clock_timestamp()at time zone 'America/Sao_Paulo')::date;"),
  );
  sql(
    session(801) +
      "select public.member_command('create_invitation'," +
      quote(g) +
      ",gen_random_uuid()," +
      payload({
        email: "finance-race-803@example.invalid",
        token_hash: "8".repeat(64),
        delivery: "manual",
      }) +
      ");commit;",
  );
  sql(
    session(803) +
      "select public.member_command('accept',null,gen_random_uuid()," +
      payload({ kind: "individual", token_hash: "8".repeat(64) }) +
      ");commit;",
  );
  const admin = last(
    sql(
      "select m.id from public.group_members m join public.players p on p.id=m.player_id where m.group_id=" +
        quote(g) +
        " and p.user_id=" +
        quote(user(803)) +
        ";",
    ),
  );
  sql(
    session(801) +
      "select public.set_member_role(" +
      quote(g) +
      "," +
      quote(admin) +
      ",'admin');" +
      rpc("guest_price", g, { from: today, amount: 3200 }) +
      "commit;",
  );
  sql(
    session(801) +
      "insert into public.matches(group_id,title,starts_at,ends_at,capacity)values(" +
      quote(g) +
      ",'Finance race game',clock_timestamp(),clock_timestamp()+interval '1 hour',5);commit;",
  );
  const match = last(
    sql("select id from public.matches where group_id=" + quote(g) + ";"),
  );
  const guest = JSON.parse(
    last(
      sql(
        session(801) +
          sports("quick", g, match, { name: "Finance race guest" }) +
          "commit;",
      ),
    ),
  );
  sql(session(801) + sports("complete", g, match) + "commit;");
  const charge = { match, attendance: guest.id, kind: "guest", due: today };
  const first = sqlAsync(
    session(801) +
      rpc("issue_match", g, charge) +
      "select pg_sleep(0.4);commit;",
  );
  await sleep(100);
  const outcomes = await Promise.all([
    first,
    sqlAsync(session(803) + rpc("issue_match", g, charge) + "commit;"),
  ]);
  if (
    outcomes.some((x) => x.code !== 0) ||
    last(
      sql(
        "select count(*)=1 from private.financial_obligations where group_id=" +
          quote(g) +
          ";",
      ),
    ) !== "t"
  )
    throw Error("Finance obligation race failed");
  console.log(
    "FINANCE D concurrency PASS: different managers create one obligation per original participation",
  );
  const oid = last(
    sql(
      "select id from private.financial_obligations where group_id=" +
        quote(g) +
        ";",
    ),
  );
  const waiving = sqlAsync(
    session(801) +
      rpc("waive", g, { id: oid }) +
      "select pg_sleep(0.4);commit;",
  );
  await sleep(100);
  const waivers = await Promise.all([
    waiving,
    sqlAsync(session(803) + rpc("waive", g, { id: oid }) + "commit;"),
  ]);
  if (
    waivers.some((x) => x.code !== 0) ||
    last(
      sql(
        "select count(*)=1 from private.obligation_waivers where obligation_id=" +
          quote(oid) +
          ";",
      ),
    ) !== "t"
  )
    throw Error("Finance waiver race failed");
  console.log(
    "FINANCE D concurrency PASS: total waiver is unique under concurrent managers",
  );
  const originalPrice = last(
    sql("select id from private.guest_prices where group_id=" + quote(g) + ";"),
  );
  const tomorrow = last(sql("select " + quote(today) + "::date+1;"));
  sql(
    session(801) +
      rpc("close_guest_price", g, { id: originalPrice, until: tomorrow }) +
      "commit;",
  );
  const price = sqlAsync(
    session(801) +
      rpc("guest_price", g, { from: tomorrow, amount: 3300 }) +
      "select pg_sleep(0.4);commit;",
  );
  await sleep(100);
  const prices = await Promise.all([
    price,
    sqlAsync(
      session(801) +
        rpc("guest_price", g, { from: tomorrow, amount: 3400 }) +
        "commit;",
    ),
  ]);
  if (
    prices.filter((x) => x.code === 0).length !== 1 ||
    !prices.some((x) => x.stderr.includes("exclusion constraint"))
  )
    throw Error("Finance price race failed");
  console.log(
    "FINANCE D concurrency PASS: overlapping future guest prices have one winner",
  );
  const member = last(
    sql(
      "select player_id from public.group_members where id=" +
        quote(admin) +
        ";",
    ),
  );
  const starts = last(sql("select clock_timestamp()+interval '1 day';"));
  const request = randomUUID();
  const exemption = { player: member, kind: "casual", starts };
  const granting = sqlAsync(
    session(801) +
      rpc("exempt_period", g, exemption, request) +
      "select pg_sleep(0.4);commit;",
  );
  await sleep(100);
  const grants = await Promise.all([
    granting,
    sqlAsync(
      session(801) + rpc("exempt_period", g, exemption, request) + "commit;",
    ),
  ]);
  if (
    grants.some((x) => x.code !== 0) ||
    last(
      sql(
        "select count(*)=1 from private.financial_exemptions where group_id=" +
          quote(g) +
          ";",
      ),
    ) !== "t"
  )
    throw Error("Finance exemption retry raced");
  console.log(
    "FINANCE D concurrency PASS: repeated period grant creates one exemption",
  );
  const demoting = sqlAsync(
    session(801) +
      "select public.set_member_role(" +
      quote(g) +
      "," +
      quote(admin) +
      ",'player');select pg_sleep(0.4);commit;",
  );
  await sleep(100);
  const unauthorizedRequest = randomUUID();
  const waiting = await Promise.all([
    demoting,
    sqlAsync(
      session(803) +
        rpc("waive", g, { id: oid }, unauthorizedRequest) +
        "commit;",
    ),
  ]);
  if (
    waiting[0].code !== 0 ||
    waiting[1].code === 0 ||
    !waiting[1].stderr.includes("Financial access denied") ||
    last(
      sql(
        "select count(*)=0 from private.finance_receipts where request=" +
          quote(unauthorizedRequest) +
          ";",
      ),
    ) !== "t"
  )
    throw Error("Stale finance authority after lock");
  console.log(
    "FINANCE D concurrency PASS: demoted waiter denied before receipt or mutation",
  );
  const code = JSON.parse(
    last(
      sql(session(804) + "select public.sport_command('create_code');commit;"),
    ),
  ).code;
  sql(
    session(801) +
      sports("link", g, null, {
        player: guest.player,
        code,
        note: "Synthetic audited identity",
      }) +
      "commit;",
  );
  sql(session(801) + rpc("issue_match", g, charge) + "commit;");
  if (
    last(
      sql(
        "select count(*)=1 and min(player_id::text)=" +
          quote(guest.player) +
          " and min(amount_cents)=3200 from private.financial_obligations where group_id=" +
          quote(g) +
          ";",
      ),
    ) !== "t"
  )
    throw Error("Identity consolidation changed financial original");
  sql(
    session(801) +
      "select public.member_command('create_invitation'," +
      quote(g) +
      ",gen_random_uuid()," +
      payload({
        email: "finance-race-804@example.invalid",
        token_hash: "e1".repeat(32),
        delivery: "manual",
      }) +
      ");commit;",
  );
  sql(
    session(804) +
      "select public.member_command('accept',null,gen_random_uuid()," +
      payload({ kind: "individual", token_hash: "e1".repeat(32) }) +
      ");commit;",
  );
  const ownData = JSON.parse(
    last(sql(session(804) + rpc("data", g) + "commit;")),
  );
  if (
    ownData.obligations.length !== 1 ||
    ownData.obligations[0].amount !== 3200 ||
    ownData.obligations[0].player !== guest.player
  )
    throw Error("Admitted identity lost original financial history");
  console.log(
    "FINANCE D identity PASS: association preserves original beneficiary, amount and single obligation",
  );
  const rollbackMatch = last(
    sql(
      session(801) +
        "insert into public.matches(group_id,title,starts_at,ends_at,capacity)values(" +
        quote(g) +
        ",'Finance rollback game',clock_timestamp(),clock_timestamp()+interval '1 hour',5) returning id;commit;",
    ),
  );
  const rollbackGuest = JSON.parse(
    last(
      sql(
        session(801) +
          sports("quick", g, rollbackMatch, {
            name: "Finance rollback guest",
          }) +
          "commit;",
      ),
    ),
  );
  sql(session(801) + sports("complete", g, rollbackMatch) + "commit;");
  const rollbackRequest = randomUUID();
  const aborted = await sqlAsync(
    session(801) +
      rpc(
        "issue_match",
        g,
        {
          match: rollbackMatch,
          attendance: rollbackGuest.id,
          kind: "guest",
          due: today,
        },
        rollbackRequest,
      ) +
      "select 1/0;commit;",
  );
  if (
    aborted.code === 0 ||
    last(
      sql(
        "select count(*)=0 from private.financial_obligations where guest_attendance_id=" +
          quote(rollbackGuest.id) +
          ";",
      ),
    ) !== "t" ||
    last(
      sql(
        "select count(*)=0 from private.finance_receipts where request=" +
          quote(rollbackRequest) +
          ";",
      ),
    ) !== "t"
  )
    throw Error("Finance rollback leaked a charge or receipt");
  console.log(
    "FINANCE D transaction PASS: error rolls back obligation, receipt and audit together",
  );
}
