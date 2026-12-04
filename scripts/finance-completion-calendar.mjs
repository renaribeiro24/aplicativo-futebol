// Process-clock tests in disposable PostgreSQL, no host-clock capability or remote URL.
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
export async function runFinancialCompletionCalendar({
  docker,
  sql,
  container,
  image,
  randomUUID,
  sleep,
  sqlAsync,
  holdGroupLock,
}) {
  if (!container.startsWith("futebol-db-test-"))
    throw Error("Disposable source required");
  const q = (v) => "'" + String(v).replaceAll("'", "''") + "'";
  const last = (r) => r.stdout.trim().split("\n").at(-1);
  const uid = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const session = (n) =>
    "begin;set session authorization authenticated;select set_config('request.jwt.claim.sub'," +
    q(uid(n)) +
    ",true);";
  const rpc = (op, g, p = {}, req = randomUUID()) =>
    "select public.finance_command(" +
    [q(op), q(g), q(req), q(JSON.stringify(p)) + "::jsonb"].join(",") +
    ");";
  const ctx = mkdtempSync(path.join(tmpdir(), "borafute-clock-")),
    tag = "borafute-clock-" + randomUUID(),
    clocks = [],
    volumes = [];
  const sourceHash = () =>
    last(
      sql(
        "select md5(coalesce(jsonb_agg(to_jsonb(x)order by id)::text,'[]'))from private.financial_obligations x;",
      ),
    );
  const before = sourceHash();
  const dump = (name) =>
    ["pre-data", "data", "post-data"].map(
      (section) =>
        docker([
          "exec",
          name,
          "pg_dump",
          "-U",
          "postgres",
          "--section=" + section,
        ]).stdout,
    );
  const roles = docker([
    "exec",
    container,
    "pg_dumpall",
    "-U",
    "postgres",
    "--roles-only",
  ]).stdout.replace(/^CREATE ROLE postgres;$/m, "");
  let snapshot = dump(container);
  try {
    writeFileSync(
      path.join(ctx, "Dockerfile"),
      "FROM " +
        image +
        "\nRUN apt-get update && apt-get install -y --no-install-recommends libfaketime && rm -rf /var/lib/apt/lists/*\n",
    );
    docker(["build", "--tag", tag, ctx]);
    const start = async (stamp, seed) => {
      const name = "futebol-db-test-clock-" + randomUUID(),
        volume = name + "-data";
      clocks.push(name);
      volumes.push(volume);
      docker([
        "run",
        "--detach",
        "--rm",
        "--network",
        "none",
        "--name",
        name,
        "--volume",
        volume + ":/var/lib/postgresql/data",
        "--env",
        "POSTGRES_HOST_AUTH_METHOD=trust",
        tag,
      ]);
      let ready = false;
      for (let i = 0; i < 100; i++) {
        if (
          docker(
            [
              "exec",
              name,
              "sh",
              "-c",
              'test "$(cat /proc/1/comm)" = postgres && pg_isready -U postgres',
            ],
            undefined,
            true,
          ).status === 0
        ) {
          ready = true;
          break;
        }
        await sleep(200);
      }
      if (!ready) throw Error("Process-clock PostgreSQL unavailable");
      const args = [
        "exec",
        "-i",
        name,
        "psql",
        "-X",
        "-q",
        "-t",
        "-A",
        "-U",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
      ];
      const local = (s, fail = false) => docker(args, s, fail);
      local(roles);
      local(snapshot[0]);
      local(snapshot[1]);
      if (seed) local(seed);
      local(snapshot[2]);
      local(
        "copy(select " +
          q(stamp) +
          ")to '/var/lib/postgresql/data/borafute-test-clock';",
      );
      docker(["stop", name]);
      docker([
        "run",
        "--detach",
        "--user",
        "postgres",
        "--network",
        "none",
        "--name",
        name,
        "--volume",
        volume + ":/var/lib/postgresql/data",
        "--env",
        "LD_PRELOAD=/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1",
        "--env",
        "FAKETIME_DONT_FAKE_MONOTONIC=1",
        "--env",
        "FAKETIME_TIMESTAMP_FILE=/var/lib/postgresql/data/borafute-test-clock",
        "--env",
        "FAKETIME_NO_CACHE=1",
        tag,
      ]);
      ready = false;
      for (let i = 0; i < 100; i++) {
        if (
          docker(
            ["exec", name, "pg_isready", "-U", "postgres"],
            undefined,
            true,
          ).status === 0
        ) {
          ready = true;
          break;
        }
        await sleep(200);
      }
      if (!ready) {
        const logs = docker(["logs", name], undefined, true);
        throw Error(
          "Frozen PostgreSQL unavailable: " + logs.stderr + logs.stdout,
        );
      }
      if (
        last(
          local(
            "select to_char(clock_timestamp()at time zone'UTC','YYYY-MM-DD HH24:MI:SS.US');",
          ),
        ) !== stamp
      )
        throw Error("PostgreSQL process clock not controlled");
      if (
        last(
          local(
            "select relrowsecurity and not has_table_privilege('authenticated',oid,'INSERT,UPDATE,DELETE,SELECT')from pg_class where oid='private.financial_cycles'::regclass;",
          ),
        ) !== "t" ||
        last(
          local(
            "select pg_get_userbyid(proowner)='app_executor'from pg_proc where oid='private.finance_command_impl(text,uuid,uuid,jsonb)'::regprocedure;",
          ),
        ) !== "t"
      )
        throw Error("Restored security missing");
      return { name, local };
    };

    const seed =
      "do $$declare g uuid;p uuid;mem uuid;pp uuid;n int;ending timestamptz;begin " +
      "select id into g from public.groups where slug='finance-race-d';if g is null then raise exception 'Synthetic source missing';end if;" +
      "perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000801',true);" +
      "update public.group_members set role='admin'where group_id=g and player_id=(select id from public.players where user_id='00000000-0000-4000-8000-000000000803');" +
      "insert into private.financial_cycle_settings(group_id,effective_competence,revision,cut_day,due_day,timezone,actor)values(g,'2026-12-01',1,10,10,'America/Sao_Paulo','00000000-0000-4000-8000-000000000801'),(g,'2027-01-01',1,15,20,'America/Sao_Paulo','00000000-0000-4000-8000-000000000801');" +
      "insert into public.group_pricing_policies(group_id,monthly_enabled,monthly_amount_cents,casual_enabled,casual_amount_cents,due_day,effective_from)values(g,true,8000,true,2500,10,'2026-12-01');" +
      "for n in 1301..1314 loop " +
      "insert into auth.users(id,email,email_confirmed_at)values(('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'completion-'||n||'@example.invalid','2026-12-01');" +
      "insert into public.profiles(id,display_name)values(('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'Completion synthetic '||n);" +
      "insert into public.players(user_id,name,created_by)values(('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'Completion synthetic '||n,'00000000-0000-4000-8000-000000000801')returning id into p;" +
      "ending:=case n when 1302 then '2026-12-09 12:00:00-03'::timestamptz when 1303 then '2026-12-10 18:00:00-03'::timestamptz end;" +
      "insert into public.group_members(group_id,player_id,role,status)values(g,p,'player',case when ending is null then 'active'else 'suspended'end)returning id into mem;" +
      "insert into public.member_participation_periods(group_id,member_id,player_id,started_at,ended_at,source,started_by,ended_by,end_reason)values(g,mem,p,'2026-12-01 00:00:00-03',ending,'invitation_accepted','00000000-0000-4000-8000-000000000801',case when ending is not null then '00000000-0000-4000-8000-000000000801'::uuid end,case when ending is not null then 'inactive'end)returning id into pp;" +
      "insert into public.member_billing_terms(group_id,player_id,participation_period_id,billing_type,effective_from)values(g,p,pp,'monthly',case when n=1307 then '2026-12-11'::date else '2026-12-02'::date end);" +
      "if n=1310 then insert into private.financial_exemptions(group_id,player_id,participation_period_id,kind,starts_at,actor)values(g,p,pp,'monthly','2026-12-02','00000000-0000-4000-8000-000000000801');end if;" +
      "end loop;end$$;";
    let phase = await start("2026-12-11 02:59:59.000000", seed),
      local = phase.local;
    const g = last(
      local("select id from public.groups where slug='finance-race-d';"),
    );
    const player = (n) =>
      last(
        local("select id from public.players where user_id=" + q(uid(n)) + ";"),
      );
    const member = (n) =>
      last(
        local(
          "select id from public.group_members where group_id=" +
            q(g) +
            "and player_id=" +
            q(player(n)) +
            ";",
        ),
      );
    let count = 0;
    const assert = (v, label) => {
      if (!v) throw Error("D8-D10 FAIL: " + label);
      count++;
      console.log("FINANCE COMPLETION PASS: " + label);
    };
    const denied = (command, label, message) => {
      const r = local(command, true);
      assert(r.status !== 0 && (!message || r.stderr.includes(message)), label);
    };
    const call = (op, p, n = 801, req = randomUUID()) =>
      JSON.parse(last(local(session(n) + rpc(op, g, p, req) + "commit;")));
    const hash = () =>
      last(
        local(
          "select md5(coalesce(jsonb_agg(to_jsonb(x)order by id)::text,'[]'))from private.financial_obligations x where group_id=" +
            q(g) +
            ";",
        ),
      );
    const advance = (stamp) =>
      local(
        "copy(select " +
          q(stamp) +
          ")to '/var/lib/postgresql/data/borafute-test-clock';",
      );
    const contention = async (commands, stamp) => {
      const lock = holdGroupLock(g, phase.name);
      await lock.ready;
      const jobs = commands.map((c) => sqlAsync(c, phase.name));
      let queued = false;
      for (let i = 0; i < 60; i++) {
        if (
          last(
            local(
              "select count(*)>=" +
                commands.length +
                " from pg_stat_activity where wait_event_type='Lock'and query like'%public.%';",
            ),
          ) === "t"
        ) {
          queued = true;
          break;
        }
        await sleep(25);
      }
      if (stamp) advance(stamp);
      lock.finish();
      const results = await Promise.all(jobs);
      const release = await lock.done;
      assert(
        queued && release.code === 0,
        "actual group lock queue witnessed" +
          (stamp ? " across controlled clock boundary" : ""),
      );
      return results;
    };
    denied(
      session(801) +
        rpc("issue_monthly", g, {
          player: player(1301),
          competence: "2026-12-01",
        }) +
        "commit;",
      "before inclusive cutoff close denied",
      "Cutoff day has not finished",
    );
    const opened = await contention(
      [
        session(801) +
          rpc("cycle_close", g, { competence: "2026-12-01" }) +
          "commit;",
        session(803) +
          rpc("issue_monthly", g, {
            player: player(1301),
            competence: "2026-12-01",
          }) +
          "commit;",
      ],
      "2026-12-11 03:00:00.000000",
    );
    assert(
      opened.every((r) => r.code === 0),
      "window opens at exact next midnight even after lock wait",
    );
    for (const n of [1302, 1303, 1307])
      denied(
        session(801) +
          rpc("issue_monthly", g, {
            player: player(n),
            competence: "2026-12-01",
          }) +
          "commit;",
        "not eligible when inactive before/during cutoff or classified after cutoff " +
          n,
        "Not eligible",
      );
    const suspended = (n) =>
      local(
        session(801) +
          "select public.set_member_status(" +
          q(g) +
          "," +
          q(member(n)) +
          ",'suspended');commit;",
      );
    suspended(1304);
    call(
      "issue_monthly",
      { player: player(1304), competence: "2026-12-01" },
      803,
    );
    assert(
      last(
        local(
          "select status='suspended'from public.group_members where id=" +
            q(member(1304)) +
            ";",
        ),
      ) === "t",
      "inactivation at exact close still permits historical debt without reactivation",
    );
    denied(
      session(1304) + rpc("data", g) + "commit;",
      "inactive debtor has no financial access",
      "Financial access denied",
    );
    // Close before later inactivation and return. Original coorte/source is never replaced.
    snapshot = dump(phase.name);
    phase = await start("2026-12-20 15:00:00.000000");
    local = phase.local;
    suspended(1305);
    suspended(1306);
    suspended(1310);
    const oldPeriod = last(
      local(
        "select id from public.member_participation_periods where group_id=" +
          q(g) +
          "and player_id=" +
          q(player(1306)) +
          "order by started_at limit 1;",
      ),
    );
    const token = randomUUID().replaceAll("-", "").repeat(2);
    local(
      session(801) +
        "select public.member_command('create_invitation'," +
        q(g) +
        ",gen_random_uuid()," +
        q(
          JSON.stringify({
            email: "completion-1306@example.invalid",
            token_hash: token,
            delivery: "manual",
          }),
        ) +
        "::jsonb);commit;",
    );
    local(
      session(1306) +
        "select public.member_command('accept',null,gen_random_uuid()," +
        q(JSON.stringify({ kind: "individual", token_hash: token })) +
        "::jsonb);commit;",
    );
    const returnedDebt = call(
      "issue_monthly",
      { player: player(1306), competence: "2026-12-01" },
      803,
    );
    assert(
      last(
        local(
          "select participation_period_id=" +
            q(oldPeriod) +
            "from private.financial_obligations where id=" +
            q(returnedDebt.id) +
            ";",
        ),
      ) === "t",
      "return before constitution uses original closed participation period",
    );
    assert(
      last(
        local(
          "select m.role='player'and m.status='active'and md.billing_type='casual'from public.group_members m join public.member_participation_periods pp on pp.member_id=m.id and pp.ended_at is null cross join lateral private.financial_mode_at(m.group_id,m.player_id,pp.id,clock_timestamp())md where m.id=" +
            q(member(1306)) +
            ";",
        ),
      ) === "t",
      "return remains player/casual with new period, not restored administrator/monthly",
    );
    call("issue_monthly", { player: player(1305), competence: "2026-12-01" });
    const exDebt = call("issue_monthly", {
      player: player(1310),
      competence: "2026-12-01",
    });
    assert(
      last(
        local(
          "select count(*)=1 from private.obligation_waivers where obligation_id=" +
            q(exDebt.id) +
            ";",
        ),
      ) === "t",
      "cutoff exemption retained for historical inactive period",
    );
    const races = await contention([
      session(801) +
        rpc("issue_monthly", g, {
          player: player(1308),
          competence: "2026-12-01",
        }) +
        "commit;",
      session(803) +
        rpc("issue_monthly", g, {
          player: player(1308),
          competence: "2026-12-01",
        }) +
        "commit;",
    ]);
    assert(
      races.every((r) => r.code === 0) &&
        last(
          local(
            "select count(*)=1 from private.financial_obligations where group_id=" +
              q(g) +
              "and player_id=" +
              q(player(1308)) +
              ";",
          ),
        ) === "t",
      "two managers constitute exactly one historical monthly debt",
    );

    const inactiveRace = await contention([
      session(801) +
        rpc("issue_monthly", g, {
          player: player(1311),
          competence: "2026-12-01",
        }) +
        "commit;",
      session(803) +
        "select public.set_member_status(" +
        q(g) +
        "," +
        q(member(1311)) +
        ",'suspended');commit;",
    ]);
    assert(
      inactiveRace.every((r) => r.code === 0) &&
        last(
          local(
            "select count(*)=1 from private.financial_obligations where group_id=" +
              q(g) +
              "and player_id=" +
              q(player(1311)) +
              ";",
          ),
        ) === "t",
      "inactivation and historical constitution serialize without deleting debt or granting access",
    );
    const modeRace = await contention([
      session(801) +
        rpc("issue_monthly", g, {
          player: player(1312),
          competence: "2026-12-01",
        }) +
        "commit;",
      session(803) +
        rpc("mode_set", g, {
          id: member(1312),
          type: "casual",
          from: "2026-12-20",
        }) +
        "commit;",
    ]);
    assert(
      modeRace.every((r) => r.code === 0) &&
        last(
          local(
            "select count(*)=1 from private.financial_obligations where group_id=" +
              q(g) +
              "and player_id=" +
              q(player(1312)) +
              ";",
          ),
        ) === "t",
      "concurrent current modality cannot rewrite historical monthly eligibility",
    );
    denied(
      "begin;set session authorization anon;" + rpc("data", g) + "commit;",
      "anonymous financial API denied",
    );
    denied(
      session(802) + rpc("data", g) + "commit;",
      "another tenant cannot access historical window or cohort",
      "Financial access denied",
    );
    denied(
      session(1301) +
        rpc("cycle_close", g, { competence: "2026-12-01" }) +
        "commit;",
      "player cannot consolidate historical window",
      "Financial access denied",
    );
    denied(
      session(803) +
        rpc("price", g, {
          from: "2027-01-01",
          monthly_enabled: true,
          monthly_amount_cents: 1,
          casual_enabled: false,
        }) +
        "commit;",
      "admin cannot alter prices through new monthly path",
    );
    const rollback = randomUUID(),
      original = hash();
    const bad = local(
      session(801) +
        rpc(
          "issue_monthly",
          g,
          { player: player(1309), competence: "2026-12-01" },
          rollback,
        ) +
        "select 1/0;commit;",
      true,
    );
    assert(
      bad.status !== 0 &&
        hash() === original &&
        last(
          local(
            "select count(*)=0 from private.finance_receipts where request=" +
              q(rollback) +
              ";",
          ),
        ) === "t",
      "failed monthly transaction rolls back obligation receipt and audit",
    );
    const saved = hash();
    local(
      session(801) +
        rpc("mode_set", g, {
          id: member(1301),
          type: "casual",
          from: "2026-12-20",
        }) +
        "commit;",
    );
    assert(
      hash() === saved,
      "post-cut modality change leaves constituted values and sources unchanged",
    );
    const d = call("data", {}, 803);
    assert(
      d.monthlyWindows.length === 1 &&
        d.monthlyWindows[0].competence === "2026-12-01" &&
        d.monthlyWindows[0].due === "2027-01-10" &&
        d.monthlyWindows[0].eligible.some(
          (e) => e.player === player(1305) && e.inactiveAfterCut,
        ),
      "manager projection includes historical inactive cohort without private identifiers in UI",
    );
    for (const n of [1301, 1306]) {
      const personal = call("data", {}, n);
      assert(
        personal.monthlyWindows.length === 0 &&
          personal.audit.length === 0 &&
          personal.cycleSettings.length === 0 &&
          personal.obligations.every((o) => o.player === player(n)),
        "player projection has own-only finance, no administration " + n,
      );
    }
    const replayReq = randomUUID();
    const replay = call(
      "issue_monthly",
      { player: player(1301), competence: "2026-12-01" },
      801,
      replayReq,
    );

    local(
      session(801) +
        "select public.create_group('Synthetic last day cycle','completion-last-day-cycle');commit;",
    );
    const lastGroup = last(
      local(
        "select id from public.groups where slug='completion-last-day-cycle';",
      ),
    );
    const ownerPlayer = last(
      local("select id from public.players where user_id=" + q(uid(801)) + ";"),
    );
    const lastMember = last(
      local(
        "select id from public.group_members where group_id=" +
          q(lastGroup) +
          "and player_id=" +
          q(ownerPlayer) +
          ";",
      ),
    );
    const lastCall = (op, p, req = randomUUID()) =>
      JSON.parse(
        last(local(session(801) + rpc(op, lastGroup, p, req) + "commit;")),
      );
    lastCall("cycle_set", {
      competence: "2026-12-01",
      cut_day: 31,
      due_day: 31,
    });
    lastCall("price", {
      from: "2026-12-20",
      monthly_enabled: true,
      monthly_amount_cents: 8100,
      casual_enabled: false,
    });
    lastCall("mode_set", {
      id: lastMember,
      type: "monthly",
      from: "2026-12-20",
    });

    const lastToken = randomUUID().replaceAll("-", "").repeat(2);
    local(
      session(801) +
        "select public.member_command('create_invitation'," +
        q(lastGroup) +
        ",gen_random_uuid()," +
        q(
          JSON.stringify({
            email: "completion-1304@example.invalid",
            token_hash: lastToken,
            delivery: "manual",
          }),
        ) +
        "::jsonb);commit;",
    );
    local(
      session(1304) +
        "select public.member_command('accept',null,gen_random_uuid()," +
        q(JSON.stringify({ kind: "individual", token_hash: lastToken })) +
        "::jsonb);commit;",
    );
    const lastHistoricalMember = last(
      local(
        "select id from public.group_members where group_id=" +
          q(lastGroup) +
          "and player_id=" +
          q(player(1304)) +
          ";",
      ),
    );
    lastCall("mode_set", {
      id: lastHistoricalMember,
      type: "monthly",
      from: "2026-12-20",
    });
    snapshot = dump(phase.name);
    phase = await start("2027-01-01 03:00:00.000000");
    local = phase.local;

    local(
      session(801) +
        "select public.set_member_status(" +
        q(lastGroup) +
        "," +
        q(lastHistoricalMember) +
        ",'suspended');commit;",
    );
    const lateSealed = lastCall("issue_monthly", {
      player: player(1304),
      competence: "2026-12-01",
    });
    assert(
      last(
        local(
          "select count(*)=1 from private.financial_obligations where id=" +
            q(lateSealed.id) +
            ";",
        ),
      ) === "t",
      "first consolidation after inactivation reconstructs cutoff eligibility from original period",
    );
    const decLast = lastCall("issue_monthly", {
      player: ownerPlayer,
      competence: "2026-12-01",
    });
    assert(
      last(
        local(
          "select competence='2026-12-01'and due_on='2027-01-31'and amount_cents=8100 from private.financial_obligations where id=" +
            q(decLast.id) +
            ";",
        ),
      ) === "t",
      "December 31 closes January 1 and issues December with next-month due",
    );
    snapshot = dump(phase.name);
    phase = await start("2027-01-15 20:59:59.000000");
    local = phase.local;
    const finalDay = call("issue_monthly", {
      player: player(1309),
      competence: "2026-12-01",
    });
    assert(
      last(
        local(
          "select competence='2026-12-01'and due_on='2027-01-10'and amount_cents=8000 and created_at>due_on::timestamp from private.financial_obligations where id=" +
            q(finalDay.id) +
            ";",
        ),
      ) === "t",
      "next competence last cutoff day permits past-due constitution preserving December original due and value",
    );
    assert(
      call("data", {}, 803).monthlyWindows[0].pastDue === true,
      "administrative projection warns original due already passed, not delinquency",
    );
    // Actual window END occurs Jan16 00 local, not Jan15 start.
    advance("2027-01-16 02:59:59.000000");
    const boundaryReq = randomUUID(),
      beforeBoundary = hash();
    const endWait = await contention(
      [
        session(801) +
          rpc(
            "issue_monthly",
            g,
            { player: player(1307), competence: "2026-12-01" },
            boundaryReq,
          ) +
          "commit;",
        session(803) +
          rpc("cycle_close", g, { competence: "2026-12-01" }) +
          "commit;",
      ],
      "2027-01-16 03:00:00.000000",
    );
    assert(
      endWait.every(
        (r) =>
          r.code !== 0 &&
          r.stderr.includes("Monthly constitution window ended"),
      ) && hash() === beforeBoundary,
      "expired window rejected after wait at exact endpoint without writes",
    );
    assert(
      last(
        local(
          "select count(*)=0 from private.finance_receipts where request=" +
            q(boundaryReq) +
            ";",
        ),
      ) === "t",
      "expired command produces no receipt or audit",
    );
    assert(
      call(
        "issue_monthly",
        { player: player(1301), competence: "2026-12-01" },
        801,
        replayReq,
      ).id === replay.id,
      "completed exact replay remains valid after endpoint",
    );
    denied(
      session(801) +
        rpc(
          "issue_monthly",
          g,
          { player: player(1301), competence: "2026-12-01" },
          replayReq,
        ).replace('"2026-12-01"', '"2027-01-01"') +
        "commit;",
      "changed replay cannot move competence",
      "Request changed",
    );
    for (const n of [1302, 1303, 1304, 1305, 1310, 1306])
      denied(
        session(801) +
          rpc("issue_monthly", g, {
            player: player(n),
            competence: "2027-01-01",
          }) +
          "commit;",
        "no later monthly for inactive or returned casual period " + n,
        "Not eligible",
      );
    assert(
      last(
        local(
          "select count(*)=1 from private.financial_obligations where group_id=" +
            q(g) +
            "and player_id=" +
            q(player(1306)) +
            "and competence='2026-12-01';",
        ),
      ) === "t",
      "historical return cannot duplicate original competence",
    );
    // A separate restored, synthetic calendar proves last-day cycles without a remote DB.
    snapshot = dump(phase.name);

    phase = await start("2027-02-01 03:00:00.000000");
    local = phase.local;
    const janLast = lastCall("issue_monthly", {
      player: ownerPlayer,
      competence: "2027-01-01",
    });
    assert(
      last(
        local(
          "select competence='2027-01-01'and due_on='2027-02-28'from private.financial_obligations where id=" +
            q(janLast.id) +
            ";",
        ),
      ) === "t",
      "January 31 cutoff issues in February with clamped February 28 due",
    );
    assert(
      last(
        local(
          "select due_on='2027-01-31'from private.financial_obligations where id=" +
            q(decLast.id) +
            ";",
        ),
      ) === "t",
      "later cycle never changes December saved due",
    );
    snapshot = dump(phase.name);
    const lastDaySeed =
      "do $$declare g uuid;begin select id into g from public.groups where slug='finance-race-d';insert into private.financial_cycle_settings(group_id,effective_competence,revision,cut_day,due_day,timezone,actor)values(g,'2027-02-01',1,31,31,'America/Sao_Paulo','00000000-0000-4000-8000-000000000801');end$$;";
    phase = await start("2027-03-01 03:00:00.000000", lastDaySeed);
    local = phase.local;
    const feb = call("issue_monthly", {
      player: player(1307),
      competence: "2027-02-01",
    });
    assert(
      last(
        local(
          "select competence='2027-02-01'and due_on='2027-03-31'from private.financial_obligations where id=" +
            q(feb.id) +
            ";",
        ),
      ) === "t",
      "February clamped cutoff opens in March while preserving February competence and March due",
    );
    assert(
      call("data", {}, 803).monthlyWindows[0].competence === "2027-02-01",
      "UI projection exposes previous competence during its actual window",
    );
    assert(sourceHash() === before, "original disposable source preserved");
    console.log(
      "FINANCE COMPLETION TOTAL " +
        count +
        "; controlled SQL process-clock and claims, NOT JWT/hosted proof",
    );
  } finally {
    for (const name of clocks)
      docker(["rm", "--force", "--volumes", name], undefined, true);
    for (const volume of volumes)
      docker(["volume", "rm", "--force", volume], undefined, true);
    docker(["image", "rm", "--force", tag], undefined, true);
    rmSync(ctx, { recursive: true, force: true });
  }
}
