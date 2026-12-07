const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const B='10000000-0000-0000-0000-000000000001',OTHER='10000000-0000-0000-0000-000000000002',OWNER='20000000-0000-0000-0000-000000000001',WRONG='20000000-0000-0000-0000-000000000002',EXP='30000000-0000-0000-0000-000000000001';
test('personally paid expenses resolve shared liability, preserve tenant guards and roll back failed postings',async()=>{
const db=new PGlite();await db.waitReady;
try{
await db.exec(`create schema auth;create schema frindly_cash;
create function auth.uid() returns uuid language sql as $$select '90000000-0000-0000-0000-000000000001'::uuid$$;
create function public.current_business_id() returns uuid language sql as $$select '${B}'::uuid$$;
create function public.v6147_current_business_role(uuid) returns text language sql as $$select 'owner'::text$$;
create table accounting_accounts(id uuid primary key default gen_random_uuid(),business_id uuid,account_code text,account_name text,account_type text,account_subtype text,normal_balance text,tax_default text,system_account_key text,system_key text,allow_manual_posting boolean,report_section text,is_system boolean,is_control boolean,xero_account_code text,xero_account_type text,xero_tax_type text,description text,created_by uuid,updated_by uuid,archived boolean default false,unique(business_id,account_code));
create table business_owners(id uuid primary key,business_id uuid,display_name text,status text);
create table expenses(id uuid primary key,business_id uuid,expense_number text,supplier_reference text,invoice_date date,total_amount numeric,business_use_percent numeric default 100,private_use_amount numeric default 0,payment_status text,lifecycle_state text default 'recorded',archived boolean default false);
create table expense_payments(id uuid primary key default gen_random_uuid(),business_id uuid,expense_id uuid,payment_date date,amount numeric,payment_method text,reference text,notes text,funding_source text,owner_id uuid,created_by uuid,bank_account text);
create table owner_current_account_entries(id uuid default gen_random_uuid(),business_id uuid,owner_id uuid,entry_date date,entry_type text,amount numeric,source_type text,source_id uuid,source_reference text,accounting_journal_id uuid,description text,created_by uuid);
create table accounting_journals(id uuid primary key default gen_random_uuid(),business_id uuid,source_type text,source_id uuid,journal_date date,status text,posting_version int);
create table bank_accounts(id uuid,business_id uuid,accounting_account_id uuid,archived boolean,is_default boolean,name text,account_number text);
create table customer_payments(id uuid,business_id uuid,bank_account_id uuid);
create table bank_transactions(id uuid,business_id uuid,bank_account_id uuid);
create table bank_reconciliation_allocations(business_id uuid,bank_transaction_id uuid,customer_payment_id uuid,existing_customer_payment_id uuid,expense_payment_id uuid);
create table frindly_cash.loans(id uuid,business_id uuid,account_id uuid);
create table frindly_cash.loan_supplier_payments(payment_id uuid,loan_id uuid,business_id uuid);
create function public.v6170b_account(uuid,text) returns uuid language sql as $$select id from accounting_accounts where business_id=$1 and system_account_key=$2 and not archived limit 1$$;
create function public.v6170b_post_source(t text,s uuid,origin text) returns uuid language plpgsql as $$declare j uuid;a uuid;begin
 if current_setting('test.fail_journal',true)='on' then raise exception 'Simulated journal failure';end if;
 if t='supplier_payment' then a:=public.v6170b_payment_account(public.current_business_id(),t,s);if a is null then raise exception 'Invalid account for active business';end if;end if;
 insert into accounting_journals(business_id,source_type,source_id,status,posting_version) values(public.current_business_id(),t,s,'posted',1) returning id into j;return j;end$$;
insert into business_owners values('${OWNER}','${B}','Test Director','active'),('${WRONG}','${OTHER}','Other Director','active');
insert into expenses(id,business_id,expense_number,invoice_date,total_amount,payment_status) values('${EXP}','${B}','EXP-TEST','2026-11-10',148,'unpaid');`);
await db.exec(fs.readFileSync(path.join(__dirname,'fixtures/owner-expense-posting-before.sql'),'utf8'));
await assert.rejects(db.query('select v61107u_record_owner_paid_expense($1,$2)',[EXP,OWNER]),/Invalid account for active business/);
assert.equal((await db.query('select count(*) n from expense_payments')).rows[0].n,0);
await db.exec(fs.readFileSync(path.join(__dirname,'../../supabase/migrations/20261207213318_owner_expense_loan_ledger_connection.sql'),'utf8'));
await assert.rejects(db.query('select v61107u_record_owner_paid_expense($1,$2)',[EXP,WRONG]),/not found in this business/);
assert.equal((await db.query('select count(*) n from accounting_accounts')).rows[0].n,0,'invalid owner must not seed a ledger');
await db.exec("select set_config('test.fail_journal','on',false)");
await assert.rejects(db.query('select v61107u_record_owner_paid_expense($1,$2)',[EXP,OWNER]),/Simulated journal failure/);
assert.equal((await db.query('select count(*) n from expense_payments')).rows[0].n,0);assert.equal((await db.query('select count(*) n from accounting_accounts')).rows[0].n,0,'failed posting rolls back account creation');
await db.exec("select set_config('test.fail_journal','off',false)");
const result=(await db.query('select v61107u_record_owner_paid_expense($1,$2) result',[EXP,OWNER])).rows[0].result;
assert.equal(result.ok,true);assert.equal(Number(result.amount),148);
const account=(await db.query("select * from accounting_accounts where system_account_key='owner_director_loan'")).rows[0];assert.equal(account.account_type,'liability');assert.equal(account.business_id,B);
const entry=(await db.query('select * from owner_current_account_entries')).rows[0];assert.equal(entry.owner_id,OWNER);assert.equal(Number(entry.amount),148);assert.equal(entry.source_id,result.payment_id);
assert.equal((await db.query('select count(*) n from accounting_journals')).rows[0].n,2);
await assert.rejects(db.query('select v61107u_record_owner_paid_expense($1,$2)',[EXP,OWNER]),/already fully paid/);
assert.equal((await db.query('select count(*) n from expense_payments')).rows[0].n,1);
// Legacy charts store the role only in system_key; the resolver must reuse, not duplicate it.
await db.exec("update accounting_accounts set system_account_key=null where system_key='owner_director_loan'");
const resolved=(await db.query('select v6170b_payment_account($1,$2,$3) a',[B,'supplier_payment',result.payment_id])).rows[0].a;assert.equal(resolved,account.id);
assert.equal((await db.query('select frindly_cash.owner_account($1,$2) a',[B,'owner_funds_introduced'])).rows[0].a,account.id);
assert.equal((await db.query('select count(*) n from accounting_accounts')).rows[0].n,1);
// Unrelated bank and financed-payment selection stays intact.
await db.query('insert into frindly_cash.loans values($1,$2,$3)',[WRONG,B,OWNER]);await db.query('insert into frindly_cash.loan_supplier_payments values($1,$2,$3)',[EXP,WRONG,B]);
assert.equal((await db.query('select v6170b_payment_account($1,$2,$3) a',[B,'supplier_payment',EXP])).rows[0].a,OWNER);
}finally{await db.close()}
});
