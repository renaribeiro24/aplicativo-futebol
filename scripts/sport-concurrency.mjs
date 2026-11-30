// Called only by the disposable network=none PostgreSQL runner. No URL/credentials accepted.
export async function runSportConcurrency({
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
  const cmd = (op, g, m, p = {}, request = randomUUID()) =>
    "select public.sport_command('" +
    op +
    "'," +
    (g ? "'" + g + "'" : "null") +
    "," +
    (m ? "'" + m + "'" : "null") +
    ",'" +
    request +
    "','" +
    JSON.stringify(p).replaceAll("'", "''") +
    "'::jsonb);";
  sql(
    "insert into auth.users(id,email,email_confirmed_at) select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'c-'||n||'@example.invalid',now() from generate_series(601,604)n;",
  );
  for (let n = 601; n <= 604; n++)
    sql(
      session(n) +
        "select public.ensure_my_identity('Synthetic C race " +
        n +
        "');" +
        cmd("create_code", null, null) +
        "commit;",
    );
  sql(
    session(601) +
      "select public.create_group('Synthetic C concurrency','sport-c-race');commit;",
  );
  const g = sql(
    "select id from public.groups where slug='sport-c-race';",
  ).stdout.trim();
  const match = (label, cap) => {
    sql(
      session(601) +
        "insert into public.matches(group_id,title,starts_at,ends_at,capacity) values('" +
        g +
        "','" +
        label +
        "',now()+interval '1 day',now()+interval '1 day 1 hour'," +
        cap +
        ");commit;",
    );
    return sql(
      "select id from public.matches where group_id='" +
        g +
        "' and title='" +
        label +
        "';",
    ).stdout.trim();
  };
  const first = match("Concurrent final seat", 1);
  const capWinner = sqlAsync(
    session(601) +
      "insert into public.match_attendance(group_id,match_id,player_id,status) select '" +
      g +
      "','" +
      first +
      "',id,'confirmed' from public.players where user_id='" +
      user(601) +
      "';select pg_sleep(0.4);commit;",
  );
  await sleep(100);
  const cap = await Promise.all([
    capWinner,
    sqlAsync(
      session(601) +
        cmd("quick", g, first, { name: "Must roll back no seat" }) +
        "commit;",
    ),
  ]);
  if (
    cap[0].code !== 0 ||
    cap[1].code === 0 ||
    !cap[1].stderr.includes("No seats")
  )
    throw Error("C shared capacity race failed");
  if (
    sql(
      "select count(*)=0 from public.players where origin_group_id='" +
        g +
        "' and name='Must roll back no seat';",
    ).stdout.trim() !== "t"
  )
    throw Error("C rejected capacity left orphan identity");
  console.log(
    "SPORT C concurrency PASS: permanent/occasional final seat and rollback",
  );
  const m = match("Sport event race", 5);
  const same = randomUUID();
  const quick = cmd("quick", g, m, { name: "Retry guest" }, same);
  const q1 = sqlAsync(session(601) + quick + "select pg_sleep(0.4);commit;");
  await sleep(100);
  if (
    (await Promise.all([q1, sqlAsync(session(601) + quick + "commit;")])).some(
      (r) => r.code !== 0,
    )
  )
    throw Error("C quick retry race failed");
  const pid = sql(
    "select id from public.players where origin_group_id='" +
      g +
      "' and name='Retry guest';",
  ).stdout.trim();
  if (
    sql(
      "select count(*)=1 from private.occasional_attendance where match_id='" +
        m +
        "' and player_id='" +
        pid +
        "';",
    ).stdout.trim() !== "t"
  )
    throw Error("C quick retry duplicated attendance");
  console.log(
    "SPORT C concurrency PASS: quick retry creates one identity/participation",
  );
  const code = sql(
    "select code from private.sport_codes c join public.players p on p.id=c.player_id where p.user_id='" +
      user(603) +
      "';",
  ).stdout.trim();
  sql(session(601) + cmd("invite", g, m, { code }) + "commit;");
  const iid = sql(
    "select id from private.sport_invitations where match_id='" + m + "';",
  ).stdout.trim();
  const key = randomUUID();
  const accept = cmd("accept", null, null, { id: iid }, key);
  const a1 = sqlAsync(session(603) + accept + "select pg_sleep(0.4);commit;");
  await sleep(100);
  if (
    (await Promise.all([a1, sqlAsync(session(603) + accept + "commit;")])).some(
      (r) => r.code !== 0,
    )
  )
    throw Error("C concurrent acceptance replay failed");
  if (
    sql(
      "select count(*)=0 from public.group_members gm join public.players p on p.id=gm.player_id where gm.group_id='" +
        g +
        "' and p.user_id='" +
        user(603) +
        "';",
    ).stdout.trim() !== "t"
  )
    throw Error("C acceptance created permanent member");
  console.log(
    "SPORT C concurrency PASS: authenticated SQL acceptance replay, no permanent admission",
  );
  sql(session(601) + cmd("complete", g, m) + "commit;");
  const ek = randomUUID(),
    payload = { player: pid, kind: "goal", note: "Synthetic concurrent goal" };
  const e1 = sqlAsync(
    session(601) +
      cmd("event", g, m, payload, ek) +
      "select pg_sleep(0.4);commit;",
  );
  await sleep(100);
  if (
    (
      await Promise.all([
        e1,
        sqlAsync(session(601) + cmd("event", g, m, payload, ek) + "commit;"),
      ])
    ).some((r) => r.code !== 0)
  )
    throw Error("C event retry failed");
  const event = sql(
    "select id from private.sport_event_roots where match_id='" + m + "';",
  ).stdout.trim();
  if (
    sql(
      "select count(*)=1 from private.sport_event_roots where match_id='" +
        m +
        "';",
    ).stdout.trim() !== "t"
  )
    throw Error("C event duplicated");
  console.log(
    "SPORT C concurrency PASS: one original event on concurrent retry",
  );
  const rev = {
    ...payload,
    id: event,
    version: 1,
    valid: false,
    note: "Synthetic correction",
  };
  const r1 = sqlAsync(
    session(601) + cmd("correct", g, m, rev) + "select pg_sleep(0.4);commit;",
  );
  await sleep(100);
  const revisions = await Promise.all([
    r1,
    sqlAsync(
      session(601) + cmd("correct", g, m, { ...rev, valid: true }) + "commit;",
    ),
  ]);
  if (
    revisions.filter((r) => r.code === 0).length !== 1 ||
    !revisions.some((r) => r.stderr.includes("Event changed"))
  )
    throw Error("C correction lost update");
  if (
    sql(
      "select count(*)=2 from private.sport_revisions where event_id='" +
        event +
        "';",
    ).stdout.trim() !== "t"
  )
    throw Error("C correction audit lost");
  console.log(
    "SPORT C concurrency PASS: correction optimistic version with one winner",
  );
  const code2 = sql(
    "select code from private.sport_codes c join public.players p on p.id=c.player_id where p.user_id='" +
      user(604) +
      "';",
  ).stdout.trim();
  const l1 = sqlAsync(
    session(601) +
      cmd("link", g, null, {
        player: pid,
        code: code2,
        note: "Synthetic binding",
      }) +
      "select pg_sleep(0.4);commit;",
  );
  await sleep(100);
  const links = await Promise.all([
    l1,
    sqlAsync(
      session(601) +
        cmd("link", g, null, {
          player: pid,
          code: code2,
          note: "Stale binding",
        }) +
        "commit;",
    ),
  ]);
  if (
    links.filter((r) => r.code === 0).length !== 1 ||
    !links.some((r) => r.stderr.includes("Link changed"))
  )
    throw Error("C identity association raced");
  console.log(
    "SPORT C concurrency PASS: identity binding expected-version check",
  );
  // Fresh manager check after waiting for group lock.
  sql(
    session(601) +
      "select public.member_command('create_invitation','" +
      g +
      '\',gen_random_uuid(),\'{"email":"c-602@example.invalid","delivery":"manual","token_hash":"' +
      "9".repeat(64) +
      "\"}');commit;",
  );
  sql(
    session(602) +
      'select public.member_command(\'accept\',null,null,\'{"kind":"individual","token_hash":"' +
      "9".repeat(64) +
      "\"}');commit;",
  );
  const admin = sql(
    "select gm.id from public.group_members gm join public.players p on p.id=gm.player_id where gm.group_id='" +
      g +
      "' and p.user_id='" +
      user(602) +
      "';",
  ).stdout.trim();
  sql(
    session(601) +
      "select public.set_member_role('" +
      g +
      "','" +
      admin +
      "','admin');commit;",
  );
  const am = match("Manager freshness", 4);
  sql(
    session(602) + cmd("quick", g, am, { name: "Admin permitted" }) + "commit;",
  );
  const demote = sqlAsync(
    session(601) +
      "select public.set_member_role('" +
      g +
      "','" +
      admin +
      "','player');select pg_sleep(0.4);commit;",
  );
  await sleep(100);
  const stale = await Promise.all([
    demote,
    sqlAsync(
      session(602) +
        cmd("quick", g, am, { name: "Denied stale manager" }) +
        "commit;",
    ),
  ]);
  if (
    stale[0].code !== 0 ||
    stale[1].code === 0 ||
    !stale[1].stderr.includes("Manager required")
  )
    throw Error("C stale manager retained access");
  if (
    sql(
      "select count(*)=0 from public.players where origin_group_id='" +
        g +
        "' and name='Denied stale manager';",
    ).stdout.trim() !== "t"
  )
    throw Error("C stale manager persisted identity");
  console.log("SPORT C concurrency PASS: admin allowed, demoted waiter denied");
}
