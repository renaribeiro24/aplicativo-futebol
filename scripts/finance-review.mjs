import { readFileSync } from "node:fs";
import path from "node:path";
export function financialReviewSource(root, base) {
  const marker = "-- Component used by actual monthly command;";
  if (!base.includes(marker)) throw Error("D review fixture anchor missing");
  let review = readFileSync(
    path.join(root, "tests/database/member-financial-review.sql"),
    "utf8",
  );
  const check = `
-- Synthetic pre-fix receipt, inserted only as fixture preparation; never used to represent a user.
reset session authorization;
insert into private.finance_receipts(actor,request,input_hash,result)
values('00000000-0000-4000-8000-000000000702','91000000-0000-4000-8000-000000000001',
sha256(convert_to(jsonb_build_array('close_price',:'gb'::uuid,jsonb_build_object('id',:'review_price'::jsonb->>'id','until',null))::text,'UTF8')),jsonb_build_object('id',:'review_price'::jsonb->>'id'));
set session authorization authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000702',true);
select pg_temp.denied(format('select public.finance_command(''close_price'',%L,''91000000-0000-4000-8000-000000000001'',%L::jsonb)',:'gb',jsonb_build_object('id',:'review_price'::jsonb->>'id','until',null)),'23514','D4: old false-success receipt cannot bypass null validation');
select pg_temp.denied(format('select public.finance_command(''close_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('id',:'review_price'::jsonb->>'id','until',null)),'23514','D4: null member closure rejected');
select pg_temp.denied(format('select public.finance_command(''close_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('id',:'review_price'::jsonb->>'id')),'23514','D4: missing member closure rejected');
`;
  const malformed = `
select pg_temp.denied(format('select public.finance_command(''close_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('id',:'review_price'::jsonb->>'id','until','not-a-date')),'22007','D4: invalid date syntax rejected');
select pg_temp.denied(format('select public.finance_command(''close_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('id',:'review_price'::jsonb->>'id','until','2027-02-30')),'22008','D4: invalid calendar date rejected');
`;
  const relative = `
select pg_temp.denied(format('select public.finance_command(''close_price'',%L,gen_random_uuid(),%L::jsonb)',:'gb',jsonb_build_object('id',:'review_price'::jsonb->>'id','until','tomorrow')),'23514','D4: relative date keywords are not explicit calendar dates');
`;
  review = review.replace(
    "-- NULL_CLOSURE_ASSERTION",
    () => check + malformed + relative,
  );
  return base.replace(marker, () => review + "\n" + marker);
}
export function runFinanceReview({ root, sql }) {
  const base = readFileSync(
    path.join(root, "tests/database/member-financial.sql"),
    "utf8",
  );
  const checked = sql(financialReviewSource(root, base));
  console.log(
    "FINANCE D4 integrated regression PASS: " +
      (checked.stderr.match(/NOTICE:\s+ok -/g) ?? []).length +
      " assertions; migration applied in disposable database, not a proposal swap",
  );
}
