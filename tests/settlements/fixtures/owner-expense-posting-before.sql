CREATE OR REPLACE FUNCTION public.v6170b_payment_account(p_bid uuid, p_source_type text, p_source_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_account uuid;v_funding text;v_requested text;v_selected uuid;
begin
 if p_source_type='customer_payment' then
  select cp.bank_account_id into v_selected from public.customer_payments cp where cp.business_id=p_bid and cp.id=p_source_id;
  if v_selected is not null then
   select ba.accounting_account_id into v_account from public.bank_accounts ba
   join public.accounting_accounts aa on aa.id=ba.accounting_account_id and aa.business_id=ba.business_id
   where ba.business_id=p_bid and ba.id=v_selected and not coalesce(ba.archived,false)
   and not aa.archived and (aa.account_type='bank' or (aa.account_type='asset' and aa.account_subtype='bank'));
   if v_account is null then raise exception 'Selected receiving bank account is not linked to an active bank ledger'; end if;
   return v_account;
  end if;
  select ba.accounting_account_id into v_account from public.bank_reconciliation_allocations ra
  join public.bank_transactions bt on bt.id=ra.bank_transaction_id and bt.business_id=ra.business_id
  join public.bank_accounts ba on ba.id=bt.bank_account_id and ba.business_id=bt.business_id
  where ra.business_id=p_bid and (ra.customer_payment_id=p_source_id or ra.existing_customer_payment_id=p_source_id) limit 1;
 
 elsif p_source_type='supplier_payment' then
  select l.account_id into v_account
  from frindly_cash.loan_supplier_payments f join frindly_cash.loans l on l.id=f.loan_id and l.business_id=f.business_id
  where f.payment_id=p_source_id and f.business_id=p_bid;
  if found then return v_account;end if;
 
  select ep.funding_source,nullif(btrim(ep.bank_account),'') into v_funding,v_requested
  from public.expense_payments ep where ep.id=p_source_id and ep.business_id=p_bid;
  if v_funding='owner_personal' then return public.v6170b_account(p_bid,'owner_director_loan'); end if;
  select ba.accounting_account_id into v_account from public.bank_reconciliation_allocations ra
  join public.bank_transactions bt on bt.id=ra.bank_transaction_id and bt.business_id=ra.business_id
  join public.bank_accounts ba on ba.id=bt.bank_account_id and ba.business_id=bt.business_id
  where ra.business_id=p_bid and ra.expense_payment_id=p_source_id and ba.accounting_account_id is not null limit 1;
  if v_account is null and v_requested is not null then
   if v_requested ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select ba.accounting_account_id into v_account from public.bank_accounts ba
    join public.accounting_accounts aa on aa.id=ba.accounting_account_id and aa.business_id=ba.business_id
    where ba.business_id=p_bid and ba.id=v_requested::uuid and not coalesce(ba.archived,false)
    and not aa.archived and (aa.account_type='bank' or (aa.account_type='asset' and aa.account_subtype='bank'));
    if v_account is null then raise exception 'Selected bank account is not linked to an active bank ledger'; end if;
   else
    select ba.accounting_account_id into v_account from public.bank_accounts ba
    where ba.business_id=p_bid and not coalesce(ba.archived,false) and ba.accounting_account_id is not null
    and (ba.name=v_requested or ba.account_number=v_requested)
    and (select count(*) from public.bank_accounts bx where bx.business_id=p_bid
     and not coalesce(bx.archived,false) and bx.accounting_account_id is not null
     and (bx.name=v_requested or bx.account_number=v_requested))=1 limit 1;
   end if;
  end if;
  if v_account is null then
   select ba.accounting_account_id into v_account from public.bank_accounts ba
   where ba.business_id=p_bid and not coalesce(ba.archived,false) and ba.is_default
   and ba.accounting_account_id is not null
   and (select count(*) from public.bank_accounts bx where bx.business_id=p_bid
    and not coalesce(bx.archived,false) and bx.is_default and bx.accounting_account_id is not null)=1 limit 1;
  end if;
 end if;
 return coalesce(v_account,public.v6170b_account(p_bid,'payment_clearing'));
end $function$;


CREATE OR REPLACE FUNCTION public.v61107u_record_owner_paid_expense(p_expense_id uuid, p_owner_id uuid, p_payment_date date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_bid uuid;v_uid uuid;v_exp public.expenses%rowtype;v_owner public.business_owners%rowtype;v_remaining numeric;v_payment_id uuid;v_exp_journal uuid;v_pay_journal uuid;
begin
 v_uid:=auth.uid();v_bid:=public.current_business_id();
 if v_uid is null or v_bid is null then raise exception 'Authentication and an active business are required'; end if;
 if public.v6147_current_business_role(v_bid) not in ('owner','admin','bookkeeper') then raise exception 'You do not have permission to record an owner-funded expense'; end if;
 select * into v_exp from public.expenses where id=p_expense_id and business_id=v_bid for update;
 if not found then raise exception 'Expense not found in active business'; end if;
 if coalesce(v_exp.archived,false) or coalesce(v_exp.lifecycle_state,'recorded')='voided' or v_exp.payment_status='draft' then raise exception 'Only an active non-draft expense can be paid personally'; end if;
 if coalesce(v_exp.business_use_percent,100)<99.995 or coalesce(v_exp.private_use_amount,0)>0.005 then raise exception 'Owner-funded payment currently requires full business use. Record mixed/private-use bills separately.'; end if;
 select * into v_owner from public.business_owners where id=p_owner_id and business_id=v_bid and status='active';
 if not found then raise exception 'Active owner/shareholder not found in this business'; end if;
 select round(v_exp.total_amount-coalesce(sum(ep.amount),0),2) into v_remaining from public.expense_payments ep where ep.business_id=v_bid and ep.expense_id=v_exp.id;
 if v_remaining<=0.005 then raise exception 'This expense is already fully paid'; end if;
 insert into public.expense_payments(business_id,expense_id,payment_date,amount,payment_method,reference,notes,funding_source,owner_id,created_by) values(v_bid,v_exp.id,coalesce(p_payment_date,v_exp.invoice_date,current_date),v_remaining,'Owner/shareholder personal funds',v_exp.supplier_reference,'Paid personally by '||v_owner.display_name,'owner_personal',v_owner.id,v_uid) returning id into v_payment_id;
 v_exp_journal:=public.v6170b_post_source('expense',v_exp.id,'v61107u_owner_personal');
 v_pay_journal:=public.v6170b_post_source('supplier_payment',v_payment_id,'v61107u_owner_personal');
 insert into public.owner_current_account_entries(business_id,owner_id,entry_date,entry_type,amount,source_type,source_id,source_reference,accounting_journal_id,description,created_by) values(v_bid,v_owner.id,coalesce(p_payment_date,v_exp.invoice_date,current_date),'expense_paid_personally',v_remaining,'expense_payment',v_payment_id,v_exp.expense_number,v_pay_journal,'Personally paid business expense '||v_exp.expense_number,v_uid);
 return jsonb_build_object('ok',true,'expense_id',v_exp.id,'payment_id',v_payment_id,'expense_journal_id',v_exp_journal,'payment_journal_id',v_pay_journal,'owner_id',v_owner.id,'amount',v_remaining);
end $function$;


CREATE OR REPLACE FUNCTION frindly_cash.owner_account(v_bid uuid, p_equity_type text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_counterpart uuid;v_uid uuid:=auth.uid();v_is_short_chart boolean;v_code text;
begin
  if p_equity_type in ('owner_funds_introduced','director_loan_received','repay_owner_loan','director_payment') then
    -- Temporary owner/director funding is a liability, not permanent equity.
    select a.id into v_counterpart
    from public.accounting_accounts a
    where a.business_id=v_bid
      and not coalesce(a.archived,false)
      and a.account_type='liability'
      and (a.system_account_key='owner_director_loan' or a.system_key='owner_director_loan')
    order by a.account_code
    limit 1;

    if v_counterpart is null then
      select exists(
        select 1 from public.accounting_accounts a
        where a.business_id=v_bid and length(regexp_replace(coalesce(a.account_code,''),'[^0-9]','','g'))=3
      ) and not exists(
        select 1 from public.accounting_accounts a
        where a.business_id=v_bid and length(regexp_replace(coalesce(a.account_code,''),'[^0-9]','','g'))=4
      ) into v_is_short_chart;

      if v_is_short_chart then
        select lpad(gs::text,3,'0') into v_code
        from generate_series(270,279) gs
        where not exists (
          select 1 from public.accounting_accounts a
          where a.business_id=v_bid and a.account_code=lpad(gs::text,3,'0')
        )
        order by gs limit 1;
      else
        select gs::text into v_code
        from generate_series(2300,2399) gs
        where not exists (
          select 1 from public.accounting_accounts a
          where a.business_id=v_bid and a.account_code=gs::text
        )
        order by gs limit 1;
      end if;

      if v_code is null then raise exception 'No free owner/director loan liability account code is available'; end if;

      insert into public.accounting_accounts(
        business_id,account_code,account_name,account_type,account_subtype,normal_balance,tax_default,
        system_account_key,system_key,allow_manual_posting,report_section,is_system,is_control,
        xero_account_code,xero_account_type,xero_tax_type,description,created_by,updated_by
      ) values (
        v_bid,v_code,'Owner / Director Loan','liability','owner_loan','credit','NO_GST',
        'owner_director_loan','owner_director_loan',true,'current_liabilities',true,false,
        v_code,'CURRLIAB','NONE','Temporary funds introduced by, or repaid to, owners/directors. No GST.',v_uid,v_uid
      )
      returning id into v_counterpart;
    end if;

  elsif p_equity_type='capital_contribution' then
    -- Reuse the production permanent-equity account (3000 Owner funds / share capital).
    select a.id into v_counterpart
    from public.accounting_accounts a
    where a.business_id=v_bid
      and not coalesce(a.archived,false)
      and a.account_type='equity'
      and a.normal_balance='credit'
      and (
        a.system_account_key in ('owner_contributions','owner_funds','owner_capital')
        or a.system_key in ('owner_funds','owner_capital','opening_balance_equity')
        or a.account_subtype='capital'
        or a.account_code in ('859','3000')
      )
    order by case
      when a.system_account_key='owner_contributions' then 0
      when a.system_key='owner_funds' then 1
      when a.account_subtype='capital' then 2
      when a.account_code='3000' then 3
      else 4 end,
      a.account_code
    limit 1;
    if v_counterpart is null then
      raise exception 'Owner funds / share capital ledger account is not available for this business';
    end if;

  else
    -- Drawings/distributions reduce equity and therefore carry a debit normal balance.
    select a.id into v_counterpart
    from public.accounting_accounts a
    where a.business_id=v_bid
      and not coalesce(a.archived,false)
      and a.account_type='equity'
      and a.normal_balance='debit'
      and (
        a.system_account_key='owner_drawings'
        or a.system_key='owner_drawings'
        or a.account_subtype='drawings'
        or a.account_code in ('800','3100')
      )
    order by case
      when a.system_account_key='owner_drawings' then 0
      when a.system_key='owner_drawings' then 1
      when a.account_subtype='drawings' then 2
      when a.account_code='3100' then 3
      else 4 end,
      a.account_code
    limit 1;
    if v_counterpart is null then
      raise exception 'Owner drawings ledger account is not available for this business';
    end if;
  end if;

  if v_counterpart is null then raise exception 'Required owner/equity accounting account is not available'; end if;


return v_counterpart;
end $function$;

