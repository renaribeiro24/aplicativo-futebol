import { readFileSync } from "node:fs";
import path from "node:path";
export function financialReviewSource(root, base, proposed) {
  const marker = "-- Component used by actual monthly command;";
  if (!base.includes(marker)) throw Error("D review fixture anchor missing");
  let review = readFileSync(
    path.join(root, "tests/database/member-financial-review.sql"),
    "utf8",
  );
  const check = proposed
    ? `
-- Synthetic pre-fix receipt, inserted only as fixture preparation; never used to represent a user.
reset session authorization;
insert into private.finance_receipts(actor,request,input_hash,result)
values('00000000-0000-4000-8000-000000000702','91000000-0000-4000-8000-000000000001',
sha256(convert_to(jsonb_build_array('close_price',:'gb'::uuid,jsonb_build_object('id',:'review_price'::jsonb->>'id','until',null))::text,'UTF8')),jsonb_build_object('id',:'review_price'::jsonb->>'id'));
set session authorization authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000702',true);
select pg_temp.denied(format('select public.finance_command(''close_price'',%L,''91000000-0000-4000-8000-000000000001'',%L::jsonb)',:'gb',jsonb_build_object('id',:'review_price'::jsonb->>'id','until',null)),'23514','proposal: old false-success receipt cannot bypass null validation');
select pg_temp.denied(format('select public.finance_command(''close_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('id',:'review_price'::jsonb->>'id','until',null)),'23514','proposal: null member closure rejected');
select pg_temp.denied(format('select public.finance_command(''close_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('id',:'review_price'::jsonb->>'id')),'23514','proposal: missing member closure rejected');
`
    : `
savepoint observe_null_closure;
select public.finance_command('close_price',:'gb',gen_random_uuid(),jsonb_build_object('id',:'review_price'::jsonb->>'id','until',null)) as observed_null \\gset
select pg_temp.ok(:'observed_null'::jsonb->>'id'=:'review_price'::jsonb->>'id' and (select x->>'effective_until' is null from jsonb_array_elements(public.finance_command('data',:'gb')->'prices')x where x->>'id'=:'review_price'::jsonb->>'id'),'KNOWN DEFECT reproduced: null close_price returns success and leaves policy open');
select public.finance_command('close_price',:'gb',gen_random_uuid(),jsonb_build_object('id',:'review_price'::jsonb->>'id')) as observed_missing \\gset
select pg_temp.ok(:'observed_missing'::jsonb->>'id'=:'review_price'::jsonb->>'id','KNOWN DEFECT reproduced: missing closure also returns success');
rollback to observe_null_closure;
release savepoint observe_null_closure;
`;
  review = review.replace("-- NULL_CLOSURE_ASSERTION", () => check);
  return base.replace(marker, () => review + "\n" + marker);
}
export function financeReviewProposal(root) {
  return readFileSync(
    path.join(root, "docs/proposals/member-financial-close-price.sql"),
    "utf8",
  );
}
export function runFinanceReview({ root, sql }) {
  const base = readFileSync(
    path.join(root, "tests/database/member-financial.sql"),
    "utf8",
  );
  const original = sql(
    "select md5(pg_get_functiondef('private.finance_command_impl(text,uuid,uuid,jsonb)'::regprocedure));",
  ).stdout.trim();
  const acl = sql(
    "select md5(proowner::text||coalesce(proacl::text,'')) from pg_proc where oid='private.finance_command_impl(text,uuid,uuid,jsonb)'::regprocedure;",
  ).stdout.trim();
  const baseline = sql(financialReviewSource(root, base, false));
  console.log(
    "FINANCE REVIEW baseline: " +
      (baseline.stderr.match(/NOTICE:\s+ok -/g) ?? []).length +
      " assertions; includes explicit KNOWN DEFECT observations, not approval",
  );
  const body = financialReviewSource(root, base, true)
    .replace("\nbegin;", "\n")
    .replace(/\nrollback;\s*$/, "\n");
  const patched = sql(
    "begin;" + financeReviewProposal(root) + ";" + body + ";rollback;",
  );
  console.log(
    "FINANCE REVIEW proposal PASS: " +
      (patched.stderr.match(/NOTICE:\s+ok -/g) ?? []).length +
      " assertions; correction evaluated only inside rolled-back transaction",
  );
  if (
    sql(
      "select md5(pg_get_functiondef('private.finance_command_impl(text,uuid,uuid,jsonb)'::regprocedure));",
    ).stdout.trim() !== original ||
    sql(
      "select md5(proowner::text||coalesce(proacl::text,'')) from pg_proc where oid='private.finance_command_impl(text,uuid,uuid,jsonb)'::regprocedure;",
    ).stdout.trim() !== acl
  )
    throw Error("Review changed committed implementation or security");
  console.log(
    "FINANCE REVIEW preservation PASS: original function, owner and grants retained",
  );
}
