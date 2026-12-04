// Process-clock tests in disposable PostgreSQL, no host-clock capability or remote URL.
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
export async function runFinancialCalendar({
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
        "FAKETIME=" + stamp.replace(".000000", ""),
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
      "do $$declare g uuid;p uuid;m uuid;pp uuid;n int;d int;begin\n perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000801',true);\n select id into g from public.groups where slug='finance-race-d';\n if g is null then raise exception 'Synthetic source missing';end if;\n update public.group_members set role='admin'where group_id=g and player_id=(select id from public.players where user_id='00000000-0000-4000-8000-000000000803');\n insert into private.financial_cycle_settings(group_id,effective_competence,revision,cut_day,due_day,timezone,actor)\n values(g,'2026-12-01',1,10,15,'America/Sao_Paulo','00000000-0000-4000-8000-000000000801');\n insert into public.group_pricing_policies(group_id,monthly_enabled,monthly_amount_cents,casual_enabled,casual_amount_cents,due_day,effective_from)\n values(g,true,8000,true,2500,15,'2026-12-01');\n for n in 1201..1206 loop\n insert into auth.users(id,email,email_confirmed_at)values(('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'calendar-'||n||'@example.invalid','2026-12-01');\n insert into public.profiles(id,display_name)values(('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'Calendar synthetic '||n);\n insert into public.players(user_id,name,created_by)values(('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'Calendar synthetic '||n,'00000000-0000-4000-8000-000000000801')returning id into p;\n insert into public.group_members(group_id,player_id,role,status)values(g,p,'player','active')returning id into m;\n insert into public.member_participation_periods(group_id,member_id,player_id,started_at,source,started_by)\n values(g,m,p,'2026-12-01 00:00:00-03','invitation_accepted','00000000-0000-4000-8000-000000000801')returning id into pp;\n insert into public.member_billing_terms(group_id,player_id,participation_period_id,billing_type,effective_from)values(g,p,pp,'casual','2026-12-01');\n d:=case n when 1201 then 2 when 1202 then 9 when 1203 then null when 1204 then 11 when 1205 then 18 else 28 end;\n if d is not null then\n insert into private.financial_mode_events(group_id,player_id,participation_period_id,billing_type,effective_at,timezone,actor)\n values(g,p,pp,'monthly',make_timestamptz(2026,12,d,12,0,0,'America/Sao_Paulo'),'America/Sao_Paulo','00000000-0000-4000-8000-000000000801');\n end if;\n end loop;end$$;";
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
    const assert = (v, label) => {
      if (!v) throw Error("Calendar FAIL: " + label);
      console.log("FINANCE CALENDAR PASS: " + label);
    };
    local(
      session(803) +
        rpc("mode_set", g, {
          id: member(1203),
          type: "monthly",
          from: "2026-12-10",
        }) +
        "commit;",
    );
    local(
      session(803) +
        rpc("mode_set", g, {
          id: member(1203),
          type: "casual",
          from: "2026-12-10",
        }) +
        rpc("mode_set", g, {
          id: member(1203),
          type: "monthly",
          from: "2026-12-10",
        }) +
        "commit;",
    );
    assert(
      last(
        local(
          "select count(*)=3 from public.players p cross join lateral private.financial_monthly_candidate(" +
            q(g) +
            ",p.id,'2026-12-01')x where p.user_id between " +
            q(uid(1201)) +
            "and" +
            q(uid(1206)) +
            ";",
        ),
      ) === "t",
      "before/on cutoff including final second eligible; after cutoff excluded",
    );
    const early = local(
      session(801) +
        rpc("cycle_close", g, { competence: "2026-12-01" }) +
        "commit;",
      true,
    );
    assert(
      early.status !== 0 &&
        early.stderr.includes("Cutoff day has not finished"),
      "no sealing before inclusive cutoff closes",
    );
    snapshot = dump(phase.name);
    phase = await start("2026-12-20 15:00:00.000000");
    local = phase.local;

    const race = async (commands, label) => {
      const lock = holdGroupLock(g, phase.name);
      await lock.ready;
      const jobs = commands.map((command) => sqlAsync(command, phase.name));
      let queued = false;
      for (let i = 0; i < 40; i++) {
        if (
          last(
            local(
              "select count(*)>=2 from pg_stat_activity where wait_event_type='Lock'and query like'%public.finance_command%';",
            ),
          ) === "t"
        ) {
          queued = true;
          break;
        }
        await sleep(25);
      }
      lock.finish();
      const results = await Promise.all(jobs);
      const released = await lock.done;
      assert(
        queued && released.code === 0 && results.every((r) => r.code === 0),
        label,
      );
    };
    await race(
      [
        session(801) +
          rpc("cycle_close", g, { competence: "2026-12-01" }) +
          "commit;",
        session(803) +
          rpc("mode_set", g, {
            id: member(1201),
            type: "casual",
            from: "2026-12-20",
          }) +
          "commit;",
      ],
      "cycle close and post-cut modality change serialize under real group-lock contention",
    );
    await race(
      [
        session(801) +
          rpc("issue_monthly", g, {
            player: player(1201),
            competence: "2026-12-01",
          }) +
          "commit;",
        session(803) +
          rpc("issue_monthly", g, {
            player: player(1201),
            competence: "2026-12-01",
          }) +
          "commit;",
      ],
      "two managers constitute one monthly obligation under verified contention",
    );
    const monthlyRollback = randomUUID();
    const abortedMonthly = local(
      session(801) +
        rpc(
          "issue_monthly",
          g,
          { player: player(1202), competence: "2026-12-01" },
          monthlyRollback,
        ) +
        "select 1/0;commit;",
      true,
    );
    assert(
      abortedMonthly.status !== 0 &&
        last(
          local(
            "select count(*)=0 from private.finance_receipts where request=" +
              q(monthlyRollback) +
              ";",
          ),
        ) === "t" &&
        last(
          local(
            "select count(*)=0 from private.financial_obligations where group_id=" +
              q(g) +
              "and player_id=" +
              q(player(1202)) +
              ";",
          ),
        ) === "t",
      "monthly obligation and receipt roll back together",
    );

    for (let n = 1201; n <= 1203; n++) {
      const command = rpc(
        "issue_monthly",
        g,
        { player: player(n), competence: "2026-12-01" },
        randomUUID(),
      );
      const a = JSON.parse(last(local(session(801) + command + "commit;")));
      const b = JSON.parse(last(local(session(801) + command + "commit;")));
      assert(a.id === b.id, "monthly request replay " + n);
    }
    assert(
      last(
        local(
          "select count(*)=3 and min(amount_cents)=8000 and min(due_on)='2026-12-15'and min(service_at)='2026-12-11 02:59:59.999999+00'from private.financial_obligations where group_id=" +
            q(g) +
            "and kind='monthly';",
        ),
      ) === "t",
      "full amount, original cutoff/due snapshots, no proration",
    );
    for (let n = 1204; n <= 1206; n++) {
      const r = local(
        session(801) +
          rpc("issue_monthly", g, {
            player: player(n),
            competence: "2026-12-01",
          }) +
          "commit;",
        true,
      );
      assert(
        r.status !== 0 && r.stderr.includes("Not eligible at inclusive cutoff"),
        "after cutoff first competence next month " + n,
      );
    }
    const own = JSON.parse(
      last(local(session(1201) + rpc("data", g) + "commit;")),
    );
    assert(
      own.obligations.length === 1 &&
        own.currentModes[0].type === "casual" &&
        own.audit.length === 0 &&
        own.cycleSettings.length === 0,
      "player own-only debt preserves monthly cutoff source despite current casual mode",
    );
    local(
      session(803) +
        rpc("cycle_set", g, {
          competence: "2027-01-01",
          cut_day: 15,
          due_day: 20,
        }) +
        "commit;",
    );
    local(
      session(801) +
        rpc("mode_set", g, {
          id: member(1201),
          type: "monthly",
          from: "2027-01-01",
        }) +
        "commit;",
    );
    const fingerprint = () =>
      last(
        local(
          "select md5(jsonb_agg(to_jsonb(x)order by id)::text)from private.financial_obligations x where group_id=" +
            q(g) +
            ";",
        ),
      );
    const original = fingerprint();
    const pol = last(
      local(
        "select id from public.group_pricing_policies where group_id=" +
          q(g) +
          "and monthly_enabled;",
      ),
    );
    local(
      session(801) +
        rpc("close_price", g, { id: pol, until: "2027-01-01" }) +
        rpc("price", g, {
          from: "2027-01-01",
          monthly_enabled: true,
          monthly_amount_cents: 9000,
          casual_enabled: true,
          casual_amount_cents: 2600,
        }) +
        "commit;",
    );
    assert(
      fingerprint() === original,
      "future date/mode/price changes preserve recorded obligations",
    );

    // Existing debt is preserved; a retired period's future modality/exemption never migrates.
    const oldPeriod = last(
      local(
        "select participation_period_id from private.financial_obligations where group_id=" +
          q(g) +
          "and player_id=" +
          q(player(1201)) +
          "and competence='2026-12-01';",
      ),
    );
    const oldDebt = last(
      local(
        "select id from private.financial_obligations where group_id=" +
          q(g) +
          "and player_id=" +
          q(player(1201)) +
          "and competence='2026-12-01';",
      ),
    );
    const oldMember = member(1201);
    local(
      session(801) +
        "select public.set_member_role(" +
        q(g) +
        "," +
        q(oldMember) +
        ",'admin');commit;",
    );
    local(
      session(801) +
        rpc("exempt_period", g, {
          player: player(1201),
          kind: "monthly",
          starts: "2027-01-01T00:00:00-03:00",
        }) +
        "select public.set_member_status(" +
        q(g) +
        "," +
        q(oldMember) +
        " ,'suspended');commit;",
    );
    const inactiveRead = local(
      session(1201) + rpc("data", g) + "commit;",
      true,
    );
    assert(
      inactiveRead.status !== 0 &&
        inactiveRead.stderr.includes("Financial access denied"),
      "inactivation blocks private financial access",
    );
    const directReturn = local(
      session(801) +
        "select public.set_member_status(" +
        q(g) +
        "," +
        q(oldMember) +
        ",'active');commit;",
      true,
    );
    assert(
      directReturn.status !== 0 &&
        directReturn.stderr.includes("Retorno exige novo convite e aceite"),
      "direct reactivation remains forbidden",
    );
    snapshot = dump(phase.name);
    phase = await start("2026-12-20 15:00:01.000000");
    local = phase.local;
    const invitationToken = randomUUID().replaceAll("-", "").repeat(2);
    local(
      session(801) +
        "select public.member_command('create_invitation'," +
        q(g) +
        ",gen_random_uuid()," +
        q(
          JSON.stringify({
            email: "calendar-1201@example.invalid",
            token_hash: invitationToken,
            delivery: "manual",
          }),
        ) +
        "::jsonb);commit;",
    );
    local(
      session(1201) +
        "select public.member_command('accept',null,gen_random_uuid()," +
        q(JSON.stringify({ kind: "individual", token_hash: invitationToken })) +
        "::jsonb);commit;",
    );
    const returned = JSON.parse(
      last(local(session(1201) + rpc("data", g) + "commit;")),
    );
    assert(
      returned.manager === false &&
        returned.currentModes[0].type === "casual" &&
        returned.obligations.some((o) => o.id === oldDebt) &&
        fingerprint() === original,
      "return is casual, with original identity and debt preserved",
    );
    assert(
      returned.exemptions.length === 1 &&
        returned.exemptions[0].scopeCurrent === false &&
        returned.modeHistory.length > 0 &&
        returned.modeHistory.every((e) => e.scopeCurrent === false),
      "old exemption and future modality are labeled as retired-period history",
    );
    const memberProjection = JSON.parse(
      last(
        local(
          session(1201) +
            "select public.member_command('data'," +
            q(g) +
            ");commit;",
        ),
      ),
    );
    const self = memberProjection.members.find((m) => m.id === oldMember);
    assert(
      self.role === "player" &&
        self.status === "active" &&
        self.billing === "casual" &&
        self.terms.some(
          (t) =>
            t.revision &&
            t.periodClosed &&
            t.type === "monthly" &&
            t.from === "2027-01-01",
        ),
      "member projection cannot present retired future monthly revision as the returned member current mode",
    );
    assert(
      last(
        local(
          "select count(*)=2 and count(*)filter(where ended_at is null)=1 from public.member_participation_periods where group_id=" +
            q(g) +
            "and player_id=" +
            q(player(1201)) +
            ";",
        ),
      ) === "t" &&
        last(
          local(
            "select count(*)=1 from public.players where user_id=" +
              q(uid(1201)) +
              ";",
          ),
        ) === "t",
      "return opens one new participation period without duplicating player identity",
    );
    const debtReplay = JSON.parse(
      last(
        local(
          session(801) +
            rpc("issue_monthly", g, {
              player: player(1201),
              competence: "2026-12-01",
            }) +
            "commit;",
        ),
      ),
    );
    assert(
      debtReplay.id === oldDebt,
      "return cannot duplicate an already constituted competence",
    );
    assert(
      last(
        local(
          "select ended_at is not null from public.member_participation_periods where id=" +
            q(oldPeriod) +
            ";",
        ),
      ) === "t",
      "original participation period remains auditable",
    );
    const req = randomUUID();
    const aborted = local(
      session(803) +
        rpc(
          "revenue_create",
          g,
          {
            description: "Synthetic rollback",
            amount: 100,
            received: "2026-12-20",
            category: "donation",
          },
          req,
        ) +
        "select 1/0;commit;",
      true,
    );
    assert(
      aborted.status !== 0 &&
        last(
          local(
            "select count(*)=0 from private.finance_receipts where request=" +
              q(req) +
              ";",
          ),
        ) === "t" &&
        last(
          local(
            "select count(*)=0 from private.extra_revenues where group_id=" +
              q(g) +
              ";",
          ),
        ) === "t",
      "revenue and receipt transactional rollback",
    );
    snapshot = dump(phase.name);
    phase = await start("2027-01-16 15:00:00.000000");
    local = phase.local;
    local(
      session(801) +
        rpc("cycle_close", g, { competence: "2027-01-01" }) +
        "commit;",
    );
    for (let n = 1202; n <= 1206; n++)
      local(
        session(803) +
          rpc("issue_monthly", g, {
            player: player(n),
            competence: "2027-01-01",
          }) +
          "commit;",
      );
    assert(
      last(
        local(
          "select count(*)=5 and min(amount_cents)=9000 and min(due_on)='2027-01-20'from private.financial_obligations where group_id=" +
            q(g) +
            "and competence='2027-01-01';",
        ),
      ) === "t",
      "December after-cut members enter January under future dates/prices once",
    );
    assert(
      last(
        local(
          "select count(*)=3 and min(amount_cents)=8000 and min(due_on)='2026-12-15'from private.financial_obligations where group_id=" +
            q(g) +
            "and competence='2026-12-01';",
        ),
      ) === "t",
      "December history unchanged after January transition",
    );
    const back = local(
      session(801) +
        rpc("issue_monthly", g, {
          player: player(1204),
          competence: "2026-12-01",
        }) +
        "commit;",
      true,
    );
    assert(
      back.status !== 0 && back.stderr.includes("Explicit current competence"),
      "no backfill activated",
    );

    // A new, explicit post-return modality takes effect now, never from the retired plan.
    local(
      session(801) +
        rpc("mode_set", g, {
          id: member(1201),
          type: "monthly",
          from: "2027-01-16",
        }) +
        "commit;",
    );
    const lateNewPeriod = local(
      session(801) +
        rpc("issue_monthly", g, {
          player: player(1201),
          competence: "2027-01-01",
        }) +
        "commit;",
      true,
    );
    assert(
      lateNewPeriod.status !== 0 &&
        lateNewPeriod.stderr.includes("Not eligible at inclusive cutoff"),
      "late post-return monthly change cannot reopen the consolidated January cohort",
    );
    snapshot = dump(phase.name);
    phase = await start("2027-02-16 15:00:00.000000");
    local = phase.local;
    local(
      session(803) +
        rpc("issue_monthly", g, {
          player: player(1201),
          competence: "2027-02-01",
        }) +
        "commit;",
    );
    const freshPeriod = JSON.parse(
      last(local(session(1201) + rpc("data", g) + "commit;")),
    );
    const feb = freshPeriod.obligations.find(
      (o) => o.competence === "2027-02-01",
    );
    assert(
      feb &&
        feb.amount === 9000 &&
        feb.state === "pending" &&
        freshPeriod.obligations.filter((o) => o.kind === "monthly").length ===
          2,
      "new period monthly obligation does not inherit old exemption or create a duplicate old competence",
    );
    assert(sourceHash() === before, "original disposable source unchanged");
    console.log(
      "FINANCE CALENDAR process-clock tests completed; NOT real JWT or hosted evidence",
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
