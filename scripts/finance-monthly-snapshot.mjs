// A fresh database restored from the runner's synthetic data, never a hosted backup.
// Seed historical financial state BEFORE restoring post-data triggers/constraints.
// Tests execute only AFTER all guards/ACLs/ownership have been restored and validated.
export function runMonthlySnapshot({
  docker,
  sql,
  sqlArgs,
  container,
  randomUUID,
}) {
  if (!container.startsWith("futebol-db-test-"))
    throw Error("Disposable container required");
  const db = "finance_monthly_snapshot";
  const q = (v) => "'" + String(v).replaceAll("'", "''") + "'";
  const local = (text) => docker([...sqlArgs, "--dbname=" + db], text);
  const last = (r) => r.stdout.trim().split("\n").at(-1);
  const sourceBefore = last(
    sql(
      "select md5(coalesce(jsonb_agg(to_jsonb(x)order by id)::text,'[]')) from private.financial_obligations x;",
    ),
  );
  const dump = (section) =>
    docker([
      "exec",
      container,
      "pg_dump",
      "-U",
      "postgres",
      "--dbname=postgres",
      "--section=" + section,
    ]).stdout;
  const pre = dump("pre-data"),
    data = dump("data"),
    post = dump("post-data");
  sql("create database " + db + ";");
  // pg_dump expects the standard public schema in a fresh database.
  if (
    last(
      local("select count(*)=0 from pg_tables where schemaname=\'public\';"),
    ) !== "t"
  )
    throw Error("New snapshot database is not empty");
  local(pre);
  local(data);
  local(`do $$declare g uuid;p uuid;begin
 select id into g from public.groups where slug='finance-race-d';
 select id into p from public.players where user_id='00000000-0000-4000-8000-000000000803';
 if g is null or p is null then raise exception 'Synthetic snapshot seed missing';end if;
 update public.group_members set created_at=date_trunc('month',clock_timestamp())-interval '1 day' where group_id=g and player_id=p;
 update public.member_participation_periods set started_at=(date_trunc('month',clock_timestamp()at time zone 'America/Sao_Paulo')-interval '1 day')at time zone 'America/Sao_Paulo' where group_id=g and player_id=p and ended_at is null;
 update public.member_billing_terms set billing_type='monthly',effective_from=date_trunc('month',clock_timestamp()at time zone 'America/Sao_Paulo')::date where group_id=g and player_id=p and effective_until is null;
 insert into public.group_pricing_policies(group_id,monthly_enabled,monthly_amount_cents,casual_enabled,casual_amount_cents,due_day,effective_from)
 values(g,true,9000,false,null,31,date_trunc('month',clock_timestamp()at time zone 'America/Sao_Paulo')::date);
 -- A legacy classification and an explicit current-period classification can coexist.
 select id into p from public.players where user_id='00000000-0000-4000-8000-000000000804';
 update public.member_participation_periods set source='observed_at_migration',started_at=(date_trunc('month',clock_timestamp()at time zone 'America/Sao_Paulo')-interval '1 day')at time zone 'America/Sao_Paulo' where group_id=g and player_id=p and ended_at is null;
 update public.member_billing_terms set effective_from=date_trunc('month',clock_timestamp()at time zone 'America/Sao_Paulo')::date where group_id=g and player_id=p and effective_until is null;
 insert into public.member_billing_terms(group_id,player_id,billing_type,effective_from)values(g,p,'monthly',date_trunc('month',clock_timestamp()at time zone 'America/Sao_Paulo')::date);
 end$$;`);
  local(post);
  if (
    last(
      local(
        "select pg_get_userbyid(proowner)='app_executor' from pg_proc where oid='private.finance_command_impl(text,uuid,uuid,jsonb)'::regprocedure;",
      ),
    ) !== "t" ||
    last(
      local(
        "select relrowsecurity and not has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE') from pg_class where oid='private.financial_obligations'::regclass;",
      ),
    ) !== "t"
  )
    throw Error("Snapshot did not restore actual security");
  const g = last(
    local("select id from public.groups where slug='finance-race-d';"),
  );
  const p = last(
    local(
      "select id from public.players where user_id='00000000-0000-4000-8000-000000000803';",
    ),
  );
  const d = last(
    local(
      "select date_trunc('month',clock_timestamp()at time zone 'America/Sao_Paulo')::date;",
    ),
  );
  const payload = q(JSON.stringify({ player: p, competence: d })) + "::jsonb";
  const session = (n) =>
    "begin;set session authorization authenticated;select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-" +
    String(n).padStart(12, "0") +
    "',true);";
  const command = (req) =>
    "select public.finance_command('issue_monthly'," +
    q(g) +
    "," +
    q(req) +
    "," +
    payload +
    ");";
  const first = JSON.parse(
    last(local(session(801) + command(randomUUID()) + "commit;")),
  );
  const again = JSON.parse(
    last(local(session(801) + command(randomUUID()) + "commit;")),
  );
  if (first.id !== again.id) throw Error("Monthly competence duplicated");
  const own = JSON.parse(
    last(
      local(
        session(803) +
          "select public.finance_command('data'," +
          q(g) +
          ");commit;",
      ),
    ),
  );
  if (
    own.obligations.length !== 1 ||
    own.obligations[0].amount !== 9000 ||
    own.obligations[0].kind !== "monthly"
  )
    throw Error("Monthly original amount or private read failed");
  if (
    last(
      local(
        "select due_on=(date_trunc('month',service_at at time zone 'America/Sao_Paulo')+interval '1 month -1 day')::date from private.financial_obligations where id=" +
          q(first.id) +
          ";",
      ),
    ) !== "t"
  )
    throw Error("Monthly due-day clamp failed");
  const casualPlayer = last(
    local(
      "select id from public.players where user_id='00000000-0000-4000-8000-000000000804';",
    ),
  );
  const overridden = docker(
    [...sqlArgs, "--dbname=" + db],
    session(801) +
      "select public.finance_command('issue_monthly'," +
      q(g) +
      ",gen_random_uuid()," +
      q(JSON.stringify({ player: casualPlayer, competence: d })) +
      "::jsonb);commit;",
    true,
  );
  if (
    overridden.status === 0 ||
    !overridden.stderr.includes("Applicable monthly participation")
  )
    throw Error(
      "Legacy monthly term overrode explicit current casual classification",
    );
  const past = JSON.stringify({
    player: p,
    competence: last(
      local("select " + q(d) + "::date-interval '1 month';"),
    ).slice(0, 10),
  });
  const refused = docker(
    [...sqlArgs, "--dbname=" + db],
    session(801) +
      "select public.finance_command('issue_monthly'," +
      q(g) +
      ",gen_random_uuid()," +
      q(past) +
      "::jsonb);commit;",
    true,
  );
  if (
    refused.status === 0 ||
    !refused.stderr.includes("Explicit current competence only")
  )
    throw Error("Retroactive monthly obligation accepted");
  const mutation = docker(
    [...sqlArgs, "--dbname=" + db],
    "update private.financial_obligations set amount_cents=1 where id=" +
      q(first.id) +
      ";",
    true,
  );
  if (
    mutation.status === 0 ||
    !mutation.stderr.includes("Financial history is append-only")
  )
    throw Error("Restored immutable ledger guard missing");
  if (
    last(
      sql(
        "select md5(coalesce(jsonb_agg(to_jsonb(x)order by id)::text,'[]')) from private.financial_obligations x;",
      ),
    ) !== sourceBefore
  )
    throw Error("Snapshot changed original test database");
  console.log(
    "FINANCE D monthly snapshot PASS: historical synthetic restore; authenticated SQL creation, unique competence, own-only read, exact amount, due clamp, retroactive denial and immutable guard; NOT real JWT",
  );
}
