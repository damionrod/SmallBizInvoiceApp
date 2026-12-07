-- Connect personally paid expenses to the existing shared owner-loan resolver.
-- Preserve caller authorization, journal validation, GST and bank/capital branches.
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
 -- Resolve/create the same repayable liability used by cash entry and reconciliation.
 perform frindly_cash.owner_account(v_bid,'owner_funds_introduced');
 insert into public.expense_payments(business_id,expense_id,payment_date,amount,payment_method,reference,notes,funding_source,owner_id,created_by) values(v_bid,v_exp.id,coalesce(p_payment_date,v_exp.invoice_date,current_date),v_remaining,'Owner/shareholder personal funds',v_exp.supplier_reference,'Paid personally by '||v_owner.display_name,'owner_personal',v_owner.id,v_uid) returning id into v_payment_id;
 v_exp_journal:=public.v6170b_post_source('expense',v_exp.id,'v61107u_owner_personal');
 v_pay_journal:=public.v6170b_post_source('supplier_payment',v_payment_id,'v61107u_owner_personal');
 insert into public.owner_current_account_entries(business_id,owner_id,entry_date,entry_type,amount,source_type,source_id,source_reference,accounting_journal_id,description,created_by) values(v_bid,v_owner.id,coalesce(p_payment_date,v_exp.invoice_date,current_date),'expense_paid_personally',v_remaining,'expense_payment',v_payment_id,v_exp.expense_number,v_pay_journal,'Personally paid business expense '||v_exp.expense_number,v_uid);
 return jsonb_build_object('ok',true,'expense_id',v_exp.id,'payment_id',v_payment_id,'expense_journal_id',v_exp_journal,'payment_journal_id',v_pay_journal,'owner_id',v_owner.id,'amount',v_remaining);
end $function$;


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
  if v_funding='owner_personal' then
   select a.id into v_account from public.accounting_accounts a
   where a.business_id=p_bid and not coalesce(a.archived,false) and a.account_type='liability'
     and (a.system_account_key='owner_director_loan' or a.system_key='owner_director_loan')
   order by a.account_code limit 1;
   if v_account is null then raise exception 'Director current-account ledger is missing. Record this payment through the director-funded expense workflow.'; end if;
   return v_account;
  end if;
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


CREATE OR REPLACE FUNCTION public.frindly_correct_expense_payment_funding_v2(p_payment_id uuid, p_funding text, p_owner_id uuid DEFAULT NULL::uuid, p_bank_id uuid DEFAULT NULL::uuid, p_reason text DEFAULT NULL::text, p_treatment text DEFAULT 'repayable'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare bid uuid; ep public.expense_payments%rowtype; ex public.expenses%rowtype; old_j public.accounting_journals%rowtype; old_account uuid; new_account uuid; bank_name text; owner_name text; rev uuid; replacement uuid; lines jsonb; version_no int; 
begin
 bid:=public.current_business_id();
 if auth.uid() is null or bid is null or not public.v6169a_accountant_centre_access(bid,true) or public.v6147_current_business_role(bid) not in ('owner','admin','bookkeeper') then raise exception 'You do not have permission to correct payments'; end if;
 if length(btrim(coalesce(p_reason,'')))<10 or length(p_reason)>500 then raise exception 'Enter a reason of 10 to 500 characters';end if;
 if p_treatment not in ('repayable','capital') or (p_funding='business_funds' and p_treatment<>'repayable') then raise exception 'Invalid funding treatment';end if;
 if p_funding not in ('owner_personal','business_funds') then raise exception 'Choose a valid funding source';end if;
 select * into ep from public.expense_payments where id=p_payment_id and business_id=bid for update;
 if not found then raise exception 'Payment not found';end if;
 select * into ex from public.expenses where id=ep.expense_id and business_id=bid for update;
 if not found or ex.lifecycle_state is distinct from 'recorded' or coalesce(ex.archived,false) then raise exception 'Only active recorded expenses can be corrected';end if;
 if ep.funding_source='owner_personal' then raise exception 'Existing director-funded payments require a separate review';end if;
 if ep.batch_payment_id is not null or coalesce(ep.reconciled,false) or ep.reconciled_at is not null or ep.bank_transaction_reference is not null or exists(select 1 from public.expense_reconciliations er where er.business_id=bid and er.payment_id=ep.id) or exists(select 1 from public.bank_reconciliation_allocations ra where ra.business_id=bid and (ra.expense_payment_id=ep.id or ra.expense_id=ex.id and ra.expense_payment_id is null)) then raise exception 'This payment is linked to a bank reconciliation or batch. Unmatch or review it first';end if;
 if exists(select 1 from frindly_cash.loan_supplier_payments lp where lp.business_id=bid and lp.payment_id=ep.id) then raise exception 'Financed supplier payments require a separate review';end if;
 if not public.v6170a_period_is_open(bid,current_date) or not public.v6170a_period_is_open(bid,ep.payment_date) then raise exception 'The payment or correction accounting period is locked';end if;
 if exists(select 1 from public.gst_returns g where g.business_id=bid and g.status='finalised' and ep.payment_date between g.period_start and g.period_end and (select coalesce(f.gst_accounting_basis,'invoice') from public.financial_settings f where f.business_id=bid limit 1) in ('payments','hybrid')) then raise exception 'Payment is in a finalised payments-basis GST period. Review required';end if;
 select * into old_j from public.accounting_journals j where j.business_id=bid and j.source_type='supplier_payment' and j.source_id=ep.id and j.status='posted' order by j.posting_version desc limit 1 for update;
 if not found then raise exception 'No posted payment journal found. Review required';end if;
 if exists(select 1 from public.accounting_journal_lines jl where jl.business_id=bid and jl.journal_id=old_j.id and (coalesce(jl.tax_amount,0)<>0 or jl.tax_code is not null and jl.tax_code not in ('','NONE'))) then raise exception 'Tax-bearing payment journal requires review';end if;
 if p_funding='owner_personal' then
   if p_owner_id is null or p_bank_id is not null then raise exception 'Choose one director or shareholder';end if;
   select display_name into owner_name from public.business_owners where id=p_owner_id and business_id=bid and status='active';
   if owner_name is null then raise exception 'Choose an active director or shareholder';end if;
   if p_treatment='capital' then
     if not exists(select 1 from public.financial_settings where business_id=bid and business_entity_type='company') then raise exception 'Capital contribution requires company equity review';end if;
     new_account:=frindly_cash.owner_account(bid,'capital_contribution');
     if not frindly_cash.capital_equity_account(bid,new_account) then raise exception 'Capital contribution account needs accountant review';end if;
   else
     new_account:=frindly_cash.owner_account(bid,'owner_funds_introduced');
   end if;
 else
   if p_bank_id is null or p_owner_id is not null then raise exception 'Choose one business bank account';end if;
   select ba.name,ba.accounting_account_id into bank_name,new_account from public.bank_accounts ba join public.accounting_accounts aa on aa.id=ba.accounting_account_id and aa.business_id=bid and not aa.archived and (aa.account_type='bank' or aa.account_type='asset' and aa.account_subtype='bank') where ba.id=p_bank_id and ba.business_id=bid and not ba.archived;
   if new_account is null then raise exception 'Select a bank account linked to the accounting ledger';end if;
 end if;
 select jl.account_id into old_account from public.accounting_journal_lines jl where jl.journal_id=old_j.id and jl.business_id=bid and jl.credit=ep.amount limit 1;
 if old_account is null then raise exception 'Original payment journal does not match amount';end if;
 if new_account=old_account then raise exception 'This payment already uses that ledger account';end if;
 rev:=public.v6170a_reverse_journal(old_j.id,'Payment funding correction: '||p_reason);
 update public.expense_payments set funding_source=p_funding,owner_id=case when p_funding='owner_personal' then p_owner_id else null end,bank_account=case when p_funding='business_funds' then p_bank_id::text else null end,payment_method=case when p_funding='owner_personal' then 'Owner/shareholder personal funds' else 'Bank transfer' end,reconciliation_requirement=case when p_funding='owner_personal' then 'not_required' else 'bank_match' end where id=ep.id and business_id=bid;
 select coalesce(max(posting_version),0)+1 into version_no from public.accounting_journals where business_id=bid and source_type='supplier_payment' and source_id=ep.id;
 lines:=jsonb_build_array(jsonb_build_object('account_id',public.v6170b_account(bid,'accounts_payable'),'debit',ep.amount,'credit',0),jsonb_build_object('account_id',new_account,'debit',0,'credit',ep.amount));
 replacement:=public.v6170a_post_journal(ep.payment_date,'supplier_payment',ep.id,ex.expense_number,'Corrected payment funding: '||p_reason,'supplier_payment',lines,version_no,'frindly_funding_correction_v1');
 if p_funding='owner_personal' and p_treatment='repayable' then
  insert into public.owner_current_account_entries(business_id,owner_id,entry_date,entry_type,amount,source_type,source_id,source_reference,accounting_journal_id,description,created_by) values(bid,p_owner_id,ep.payment_date,'expense_paid_personally',ep.amount,'expense_payment',ep.id,ex.expense_number,replacement,'Payment funding corrected: '||p_reason,auth.uid());
 end if;
 insert into public.accounting_audit_log(business_id,entity_type,entity_id,action,details,created_by) values(bid,'expense_payment',ep.id,'funding_corrected',jsonb_build_object('expense_id',ex.id,'old_funding',ep.funding_source,'old_bank',ep.bank_account,'new_funding',p_funding,'new_bank_id',p_bank_id,'new_owner_id',p_owner_id,'treatment',p_treatment,'reason',p_reason,'reversal_journal_id',rev,'replacement_journal_id',replacement),auth.uid());
 return jsonb_build_object('ok',true,'payment_id',ep.id,'expense_id',ex.id,'reversal_journal_id',rev,'replacement_journal_id',replacement);
end $function$;

