-- Allow controlled employee bank evidence against an existing pure-wages payment.
-- No payments or journal entries are created by these matches.
drop index public.bank_reconciliation_liability_payment_once;
create unique index bank_reconciliation_liability_payment_whole_once
on public.bank_reconciliation_allocations(liability_payment_id)
where liability_payment_id is not null and pay_run_employee_id is null;
create unique index bank_reconciliation_liability_employee_once
on public.bank_reconciliation_allocations(liability_payment_id,pay_run_employee_id)
where liability_payment_id is not null and pay_run_employee_id is not null;

create or replace function frindly_settlement.guard_bank_allocation() returns trigger
language plpgsql security invoker set search_path='' as $$
declare p public.liability_payments%rowtype; tx public.bank_transactions%rowtype; used numeric;
begin
 if new.liability_payment_id is not null or new.allocation_type='liability_settlement' then
  if current_user in ('authenticated','anon') then raise exception 'Settlement bank matches must use the controlled payment workflow';end if;
  if new.liability_payment_id is null or new.allocation_type<>'liability_settlement' then raise exception 'Invalid settlement bank allocation';end if;
  perform pg_advisory_xact_lock(hashtextextended('frindly-settlement:'||new.business_id::text,0));
  select * into p from public.liability_payments where business_id=new.business_id and id=new.liability_payment_id for update;
  select * into tx from public.bank_transactions where business_id=new.business_id and id=new.bank_transaction_id;
  if p.id is null or tx.id is null or p.accounting_journal_id is distinct from new.accounting_journal_id
   or new.amount is distinct from abs(tx.amount) or p.bank_account_id is distinct from tx.bank_account_id
   or (p.direction='payment') is distinct from (tx.amount<0) then raise exception 'Settlement allocation does not agree with payment and bank transaction';end if;
  if new.pay_run_employee_id is null then
   if new.amount<>p.amount then raise exception 'Settlement allocation does not agree with payment and bank transaction';end if;
  else
   if p.direction<>'payment' or new.pay_run_id is null
    or not exists(select 1 from public.payroll_pay_runs where business_id=new.business_id and id=new.pay_run_id and status='finalised')
    or not exists(select 1 from public.payroll_pay_run_employees where business_id=new.business_id and id=new.pay_run_employee_id and pay_run_id=new.pay_run_id and round(net_pay,2)=new.amount)
    or not exists(select 1 from public.liability_payment_allocations where business_id=new.business_id and payment_id=p.id and kind='wages' and pay_run_id=new.pay_run_id)
    or exists(select 1 from public.liability_payment_allocations where business_id=new.business_id and payment_id=p.id and (kind<>'wages' or pay_run_id is distinct from new.pay_run_id))
    or p.amount<>(select sum(amount) from public.liability_payment_allocations where business_id=new.business_id and payment_id=p.id)
    or not exists(select 1 from public.accounting_journals where business_id=new.business_id and id=p.accounting_journal_id and status='posted')
    then raise exception 'Invalid employee match for recorded wages payment';end if;
   if exists(select 1 from public.bank_reconciliation_allocations where business_id=new.business_id and pay_run_employee_id=new.pay_run_employee_id and id is distinct from new.id) then raise exception 'Employee wages already matched';end if;
  end if;
  select coalesce(sum(amount),0) into used from public.bank_reconciliation_allocations where business_id=new.business_id and liability_payment_id=p.id and id is distinct from new.id;
  if used+new.amount>p.amount then raise exception 'Bank allocations exceed recorded payment';end if;
 end if;
 return new;
end $$;

-- Reuse an existing pure-wages payment; employee bank evidence creates no new journal.
create or replace function frindly_settlement.match_recorded_wages(p_tx_id uuid,p_run_id uuid,p_employee_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare b uuid; tx public.bank_transactions%rowtype; p public.liability_payments%rowtype;
 emp public.payroll_pay_run_employees%rowtype; n int; matched numeric; amount_due numeric;
begin
 b:=frindly_settlement.assert_access('bank',true);
 perform frindly_settlement.assert_access('payroll');
 perform pg_advisory_xact_lock(hashtextextended('frindly-settlement:'||b::text,0));
 select * into tx from public.bank_transactions where id=p_tx_id and business_id=b for update;
 if tx.id is null or tx.status<>'unreconciled' or tx.amount>=0 then raise exception 'Bank transaction unavailable for wages matching';end if;
 if exists(select 1 from public.bank_reconciliation_allocations where business_id=b and bank_transaction_id=tx.id) then raise exception 'Bank transaction already allocated';end if;
 if exists(select 1 from public.accounting_periods where business_id=b and status<>'open' and tx.transaction_date between period_start and period_end) then raise exception 'Accounting period is locked';end if;
 amount_due:=round(abs(tx.amount),2);
 -- Limit this extension to a single recorded wages payment dedicated to this run.
 select count(*) into n from public.liability_payments lp
 join public.accounting_journals j on j.id=lp.accounting_journal_id and j.business_id=b and j.status='posted'
 where lp.business_id=b and lp.direction='payment' and lp.bank_account_id=tx.bank_account_id
 and exists(select 1 from public.liability_payment_allocations a where a.business_id=b and a.payment_id=lp.id and a.kind='wages' and a.pay_run_id=p_run_id)
 and not exists(select 1 from public.liability_payment_allocations a where a.business_id=b and a.payment_id=lp.id and (a.kind<>'wages' or a.pay_run_id is distinct from p_run_id))
 and lp.amount=(select sum(a.amount) from public.liability_payment_allocations a where a.business_id=b and a.payment_id=lp.id)
 and lp.amount-coalesce((select sum(a.amount) from public.bank_reconciliation_allocations a where a.business_id=b and a.liability_payment_id=lp.id),0)>=amount_due;
 if n<>1 then raise exception 'A single recorded wages payment with sufficient unmatched balance could not be identified. Review payroll payment history';end if;
 select lp.* into p from public.liability_payments lp
 join public.accounting_journals j on j.id=lp.accounting_journal_id and j.business_id=b and j.status='posted'
 where lp.business_id=b and lp.direction='payment' and lp.bank_account_id=tx.bank_account_id
 and exists(select 1 from public.liability_payment_allocations a where a.business_id=b and a.payment_id=lp.id and a.kind='wages' and a.pay_run_id=p_run_id)
 and not exists(select 1 from public.liability_payment_allocations a where a.business_id=b and a.payment_id=lp.id and (a.kind<>'wages' or a.pay_run_id is distinct from p_run_id))
 and lp.amount=(select sum(a.amount) from public.liability_payment_allocations a where a.business_id=b and a.payment_id=lp.id)
 and lp.amount-coalesce((select sum(a.amount) from public.bank_reconciliation_allocations a where a.business_id=b and a.liability_payment_id=lp.id),0)>=amount_due for update of lp;
 if p_employee_id is null then
  if amount_due<>p.amount then raise exception 'Whole payroll match must equal the recorded payment';end if;
 else
  select * into emp from public.payroll_pay_run_employees where id=p_employee_id and business_id=b and pay_run_id=p_run_id;
  if emp.id is null or round(emp.net_pay,2)<>amount_due then raise exception 'Bank amount does not match employee net pay';end if;
  if exists(select 1 from public.bank_reconciliation_allocations where business_id=b and pay_run_employee_id=emp.id) then raise exception 'Employee wages already matched';end if;
 end if;
 insert into public.bank_reconciliation_allocations(business_id,bank_transaction_id,allocation_type,amount,accounting_journal_id,liability_payment_id,pay_run_id,pay_run_employee_id,created_by)
 values(b,tx.id,'liability_settlement',amount_due,p.accounting_journal_id,p.id,p_run_id,p_employee_id,auth.uid());
 update public.bank_transactions set status='reconciled',reconciliation_type='liability_settlement',reconciled_at=now(),reconciled_by=auth.uid(),updated_at=now(),updated_by=auth.uid() where id=tx.id and business_id=b;
 select coalesce(sum(amount),0) into matched from public.bank_reconciliation_allocations where business_id=b and liability_payment_id=p.id;
 insert into public.bank_reconciliation_audit(business_id,bank_transaction_id,action,details,created_by)
 values(b,tx.id,'recorded_wages_employee_matched',jsonb_build_object('payment_id',p.id,'pay_run_id',p_run_id,'pay_run_employee_id',p_employee_id,'amount',amount_due,'matched_amount',matched,'remaining_amount',p.amount-matched,'journal_preserved',true),auth.uid());
 return jsonb_build_object('ok',true,'existing_payment_matched',true,'payment_id',p.id,'amount',amount_due,'matched_amount',matched,'remaining_amount',p.amount-matched);
end $$;
revoke all on function frindly_settlement.match_recorded_wages(uuid,uuid,uuid) from public,anon,authenticated;


CREATE OR REPLACE FUNCTION public.v61109_reconcile_payroll_bank_transaction(p_bank_transaction_id uuid, p_pay_run_id uuid, p_pay_run_employee_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_bid uuid := public.current_business_id();
  v_uid uuid := auth.uid();
  v_tx public.bank_transactions%rowtype;
  v_amount numeric;
  v_expected numeric;
  v_run public.payroll_pay_runs%rowtype;
  v_employee public.payroll_pay_run_employees%rowtype;
  v_bank uuid;
  v_payable uuid;
  v_journal uuid;
  v_legacy_bank_posted boolean := false;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if v_bid is null then raise exception 'No active authorised business'; end if;
  if not public.v6147_can_write_area(v_bid,'bank') then raise exception 'Bank reconciliation write access denied'; end if;

  perform pg_advisory_xact_lock(hashtextextended('frindly-settlement:'||v_bid::text,0));
  select * into v_tx from public.bank_transactions where id = p_bank_transaction_id and business_id = v_bid for update;
  if v_tx.id is null then raise exception 'Bank transaction not found in the active business'; end if;
  if coalesce(v_tx.status,'unreconciled') <> 'unreconciled' then raise exception 'Only unreconciled bank transactions can be matched'; end if;
  if coalesce(v_tx.amount,0) >= 0 then raise exception 'Payroll payments must be matched to a money-out bank transaction'; end if;
  v_amount := round(abs(coalesce(v_tx.amount,0)),2);

  select * into v_run from public.payroll_pay_runs where id = p_pay_run_id and business_id = v_bid;
  if v_run.id is null then raise exception 'Pay run not found in active business'; end if;
  if v_run.status <> 'finalised' then raise exception 'Only finalised pay runs can be matched to bank payments'; end if;

  if p_pay_run_employee_id is not null then
    select * into v_employee
    from public.payroll_pay_run_employees
    where id = p_pay_run_employee_id
      and business_id = v_bid
      and pay_run_id = v_run.id;
    if v_employee.id is null then raise exception 'Pay run employee was not found in this pay run'; end if;
    v_expected := round(coalesce(v_employee.net_pay,0),2);
  else
    v_expected := round(coalesce(v_run.net_pay,0),2);
  end if;

  if v_expected <= 0 or v_amount <> v_expected then
    raise exception 'Bank amount % does not match payroll net amount %', v_amount, v_expected;
  end if;

  if exists (
    select 1 from public.accounting_periods p
    where p.business_id = v_bid
      and p.status <> 'open'
      and v_tx.transaction_date between p.period_start and p.period_end
  ) then
    raise exception 'The accounting period for this bank transaction is locked';
  end if;

  v_bank := public.v61109_bank_accounting_account(v_bid, v_tx.id);
  select id into v_payable from public.accounting_accounts where business_id = v_bid and not coalesce(archived,false) and (system_account_key = 'payroll_net_payable' or system_key = 'payroll_net_payable' or account_code = '266') order by account_code limit 1;
  if v_bank is null or v_payable is null then raise exception 'Bank or payroll payable account is not available'; end if;

  select exists(
    select 1
    from public.accounting_journals j
    join public.accounting_journal_lines l
      on l.journal_id = j.id
     and l.business_id = j.business_id
    join public.accounting_accounts a
      on a.id = l.account_id
     and a.business_id = l.business_id
    where j.business_id = v_bid
      and j.source_type = 'payroll'
      and j.source_id = v_run.id
      and j.status in ('posted','reversed')
      and l.credit > 0
      and (a.account_subtype = 'bank' or a.system_account_key = 'bank' or a.system_key in ('bank','bank_main') or a.account_code in ('090','1000'))
  ) into v_legacy_bank_posted;

  
 if v_legacy_bank_posted then
  perform pg_advisory_xact_lock(hashtextextended('frindly-settlement:'||v_bid::text,0));
  if v_amount+(select coalesce(sum(amount),0) from public.bank_reconciliation_allocations where business_id=v_bid and pay_run_id=v_run.id and allocation_type='payroll_pay_run')>v_run.net_pay then raise exception 'Bank allocations exceed legacy wages'; end if;
  if p_pay_run_employee_id is not null and exists(select 1 from public.bank_reconciliation_allocations where business_id=v_bid and pay_run_employee_id=p_pay_run_employee_id and allocation_type='payroll_pay_run') then raise exception 'Employee wages already matched'; end if;
 else
  if exists(select 1 from public.liability_payments lp join public.liability_payment_allocations la on la.payment_id=lp.id and la.business_id=lp.business_id where lp.business_id=v_bid and la.pay_run_id=v_run.id and la.kind='wages') then return frindly_settlement.match_recorded_wages(v_tx.id,v_run.id,p_pay_run_employee_id); end if;
  perform frindly_settlement.reconcile(v_tx.id,null,gen_random_uuid(),jsonb_build_array(jsonb_build_object('kind','wages','source_id',v_run.id,'account_id',v_payable,'amount',v_amount)));
  return jsonb_build_object('ok',true,'amount',v_amount,'shared_settlement',true);
 end if;
 if not v_legacy_bank_posted then
 
    v_journal := public.v6192_create_posted_journal(
      v_bid,
      v_tx.transaction_date,
      'bank',
      'payroll_bank_payment',
      v_tx.id,
      coalesce(nullif(v_tx.reference,''), v_run.pay_run_number),
      'Payroll bank payment for ' || coalesce(v_run.pay_run_number, 'pay run'),
      jsonb_build_array(
        jsonb_build_object('account_id',v_payable,'description','Clear net payroll payable','debit',v_amount,'credit',0,'tax_code','NO_GST','tax_rate',0,'tax_amount',0),
        jsonb_build_object('account_id',v_bank,'description','Payroll payment from bank','debit',0,'credit',v_amount,'tax_code','NO_GST','tax_rate',0,'tax_amount',0)
      )
    );
  end if;

  insert into public.bank_reconciliation_allocations(
    business_id, bank_transaction_id, allocation_type, amount, pay_run_id,
    pay_run_employee_id, accounting_journal_id, created_by
  ) values (
    v_bid, v_tx.id, 'payroll_pay_run', v_amount, v_run.id,
    p_pay_run_employee_id, v_journal, v_uid
  );

  update public.bank_transactions
  set status = 'reconciled',
      reconciliation_type = 'payroll_pay_run',
      reconciled_at = now(),
      reconciled_by = v_uid,
      updated_at = now(),
      updated_by = v_uid
  where id = v_tx.id and business_id = v_bid;

  insert into public.bank_reconciliation_audit(
    business_id, bank_transaction_id, action, details, created_by
  ) values (
    v_bid, v_tx.id, 'payroll_bank_reconciled',
    jsonb_build_object('pay_run_id',v_run.id,'pay_run_employee_id',p_pay_run_employee_id,'journal_id',v_journal,'legacy_bank_posted',v_legacy_bank_posted),
    v_uid
  );

  return jsonb_build_object('ok',true,'journal_id',v_journal,'legacy_bank_posted',v_legacy_bank_posted,'amount',v_amount);
end;
$function$;

CREATE OR REPLACE FUNCTION frindly_settlement.snapshot(p_kind text, p_source_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b uuid; area text; result jsonb;
begin
 if p_kind not in ('gst','wages','ird','all') then raise exception 'Invalid settlement kind'; end if;
 area:=case when p_kind='gst' then 'financials' when p_kind='all' then 'bank' else 'payroll' end;
 b:=frindly_settlement.assert_access(area);
 select jsonb_build_object('business_id',b,'obligations',coalesce((select jsonb_agg(o) from frindly_settlement.obligations(b) o where (p_kind='all' or o.kind=p_kind) and public.v6147_can_read_area(b,case when o.kind='gst' then 'financials' else 'payroll' end) and (p_source_id is null or o.source_id=p_source_id)),'[]'::jsonb),
 'existing_settlements',coalesce((select jsonb_agg(jsonb_build_object('payment_date',t.transaction_date,'amount',a.amount,'reference',t.reference,'matched',true,'legacy',a.accounting_journal_id is null)) from public.bank_reconciliation_allocations a join public.bank_transactions t on t.business_id=a.business_id and t.id=a.bank_transaction_id where a.business_id=b and a.allocation_type='payroll_pay_run' and a.liability_payment_id is null and (p_kind in ('wages','all')) and (p_source_id is null or a.pay_run_id=p_source_id) and public.v6147_can_read_area(b,'payroll')),'[]'::jsonb),
 'filing_status',case when p_kind='gst' and p_source_id is not null then (select case when exists(select 1 from public.ird_filing_batches f where f.business_id=b and f.filing_type='gst_return' and f.status='filed_in_myir' and (f.source_id=g.id or (f.period_start=g.period_start and f.period_end=g.period_end))) then 'Filed' else initcap(g.status) end from public.gst_returns g where g.business_id=b and g.id=p_source_id) end,
 'payments',coalesce((select jsonb_agg(q order by q.payment_date desc,q.created_at desc) from (
 select p.*,exists(select 1 from public.accounting_journals j where j.business_id=p.business_id and j.id=p.accounting_journal_id and j.status='reversed') reversed,
  public.v6147_can_write_area(p.business_id,'financials') and exists(select 1 from public.liability_payment_allocations a where a.business_id=p.business_id and a.payment_id=p.id and a.kind='gst')
  and not exists(select 1 from public.liability_payment_allocations a where a.business_id=p.business_id and a.payment_id=p.id and a.kind<>'gst') can_reverse_gst,
  (select ba.name from public.bank_accounts ba where ba.business_id=p.business_id and ba.id=p.bank_account_id) bank_name,coalesce((select jsonb_agg(a) from public.liability_payment_allocations a where a.business_id=b and a.payment_id=p.id),'[]'::jsonb) allocations,
 exists(select 1 from public.bank_reconciliation_allocations ba where ba.business_id=b and ba.liability_payment_id=p.id) matched,
 coalesce((select sum(ba.amount) from public.bank_reconciliation_allocations ba where ba.business_id=b and ba.liability_payment_id=p.id),0) matched_amount,
 greatest(0,p.amount-coalesce((select sum(ba.amount) from public.bank_reconciliation_allocations ba where ba.business_id=b and ba.liability_payment_id=p.id),0)) unmatched_amount,
 case when not exists(select 1 from public.bank_reconciliation_allocations ba where ba.business_id=b and ba.liability_payment_id=p.id) then 'unmatched'
 when coalesce((select sum(ba.amount) from public.bank_reconciliation_allocations ba where ba.business_id=b and ba.liability_payment_id=p.id),0)<p.amount then 'partial' else 'matched' end reconciliation_status
 from public.liability_payments p where p.business_id=b and not exists(select 1 from public.liability_payment_allocations z where z.business_id=b and z.payment_id=p.id and not public.v6147_can_read_area(b,case when z.kind='gst' then 'financials' else 'payroll' end)) and exists(select 1 from public.liability_payment_allocations a where a.business_id=b and a.payment_id=p.id and (p_kind='all' or a.kind=p_kind) and public.v6147_can_read_area(b,case when a.kind='gst' then 'financials' else 'payroll' end) and (p_source_id is null or coalesce(a.gst_return_id,a.pay_run_id)=p_source_id)))q),'[]'::jsonb)) into result;
 return result;
end $function$;

