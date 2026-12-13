
DO $verify$
DECLARE
 bid uuid; uid uuid; inv uuid; r public.invoices; jid uuid;
 before_accounts jsonb; before_invoices jsonb; before_journals jsonb;
 n integer; other_user uuid; new_bid uuid; denied boolean;
BEGIN
 SELECT jsonb_object_agg(id::text,to_jsonb(a)) INTO before_accounts FROM public.accounting_accounts a;
 SELECT jsonb_object_agg(id::text,to_jsonb(i)) INTO before_invoices FROM public.invoices i;
 SELECT jsonb_object_agg(id::text,to_jsonb(j)) INTO before_journals FROM public.accounting_journals j;
 BEGIN
  EXECUTE $migration$-- Fix missing invoice control accounts and chart identifier compatibility.
-- Existing account rows, journals, invoice data and access grants are preserved.
CREATE OR REPLACE FUNCTION maintenance_private.frindly_ensure_invoice_accounts(p_business_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'public'
AS $function$
declare inserted integer := 0;
begin
  -- Called only by trusted business setup/issuing functions, never as an RPC.
  perform 1 from public.businesses where id=p_business_id for update;
  if not found then raise exception 'Business not found'; end if;

  with defaults(account_code, account_name, account_type, normal_balance, report_section, system_key, xero_account_type, description) as (
    values
      ('090','Business Bank','bank','debit','asset','bank_main','BANK','Primary bank or transaction account.'),
      ('095','Payment Clearing','current_asset','debit','asset','payment_clearing','CURRENT','Temporary control account for refunds awaiting the matching bank transaction.'),
      ('120','Accounts Receivable','current_asset','debit','asset','accounts_receivable','CURRENT','Customer balances owing.'),
      ('140','Inventory - Stock for Sale','inventory','debit','asset','inventory_stock','INVENTORY','Goods bought for resale; accountant-reviewed postings only.'),
      ('145','Materials and Consumables on Hand','inventory','debit','asset','materials_on_hand','INVENTORY','Work materials or consumables not yet expensed.'),
      ('150','Fixed Assets - Equipment','fixed_asset','debit','asset','fixed_assets_equipment','FIXED','Equipment kept by the business.'),
      ('155','Accumulated Depreciation - Equipment','fixed_asset','credit','asset','accum_depn_equipment','FIXED','Contra-asset for posted depreciation.'),
      ('200','Sales','income','credit','revenue','sales','REVENUE','Default sales income.'),
      ('205','Other Income','income','credit','revenue','other_income','REVENUE','Other operating income.'),
      ('260','GST Collected','tax','credit','liability','gst_collected','CURRLIAB','GST on sales.'),
      ('261','GST Paid','tax','debit','asset','gst_paid','CURRLIAB','GST on purchases.'),
      ('265','PAYE / Payroll Liabilities','current_liability','credit','liability','payroll_liability','CURRLIAB','Payroll deductions and employer obligations.'),
      ('300','Purchases / Cost of Sales','cost_of_sales','debit','cost_of_sales','cost_of_sales','DIRECTCOSTS','Posted cost of goods sold or direct purchases.'),
      ('310','Materials and Consumables Used','cost_of_sales','debit','cost_of_sales','materials_used','DIRECTCOSTS','Work supplies consumed on jobs.'),
      ('315','Depreciation Expense','expense','debit','expense','depreciation_expense','EXPENSE','Posted book depreciation.'),
      ('400','Advertising and Marketing','expense','debit','expense','advertising','EXPENSE','Advertising, marketing and promotion.'),
      ('404','Bank Fees','expense','debit','expense','bank_fees','EXPENSE','Bank and merchant fees.'),
      ('420','Motor Vehicle Expenses','expense','debit','expense','motor_vehicle','EXPENSE','Vehicle running costs.'),
      ('429','General Expenses','expense','debit','expense','general_expenses','EXPENSE','Fallback expense account.'),
      ('477','Telephone and Internet','expense','debit','expense','telephone_internet','EXPENSE','Phone and internet costs.'),
      ('800','Owner Drawings / Private Use','equity','debit','equity','owner_drawings','EQUITY','Private-use or owner drawings allocation.'),
      ('860','Retained Earnings','equity','credit','equity','retained_earnings','EQUITY','Prior year retained profit.')
  ), upserted as (
    insert into public.accounting_accounts(
      business_id, account_code, account_name, account_type, normal_balance,
      report_section, system_key, system_account_key, xero_account_code, xero_account_type,
      description, is_system, is_control, created_by, updated_by
    )
    select p_business_id, d.account_code, d.account_name, d.account_type, d.normal_balance,
      d.report_section, d.system_key, d.system_key, d.account_code, d.xero_account_type,
      d.description, true, d.system_key in ('accounts_receivable','gst_collected','gst_paid','payroll_liability','retained_earnings'), auth.uid(), auth.uid()
    from defaults d
    where (
      not exists (select 1 from public.accounting_accounts a where a.business_id=p_business_id)
      or d.system_key in ('accounts_receivable','sales','gst_collected')
    )
    and not exists (
      select 1 from public.accounting_accounts a
      where a.business_id=p_business_id
        and (a.system_key=d.system_key or a.system_account_key=d.system_key
          or (d.system_key='gst_collected' and
              (a.system_key='gst_payable' or a.system_account_key='gst_payable')))
    )
    -- Never overwrite customised accounts, or silently reactivate archived ones.
    on conflict (business_id, account_code) do nothing
    returning 1
  )
  select count(*) into inserted from upserted;

  return inserted;
end $function$;

REVOKE ALL ON FUNCTION maintenance_private.frindly_ensure_invoice_accounts(uuid) FROM PUBLIC, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION public.v6191_seed_default_chart(p_business_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare inserted integer := 0;
begin
  if auth.uid() is null or public.current_business_id() is distinct from p_business_id then
    raise exception 'Business access denied';
  end if;
  if not public.v6147_can_write_area(p_business_id,'business_settings') then
    raise exception 'Settings access is required';
  end if;

  with defaults(account_code, account_name, account_type, normal_balance, report_section, system_key, xero_account_type, description) as (
    values
      ('090','Business Bank','bank','debit','asset','bank_main','BANK','Primary bank or transaction account.'),
      ('095','Payment Clearing','current_asset','debit','asset','payment_clearing','CURRENT','Temporary control account for refunds awaiting the matching bank transaction.'),
      ('120','Accounts Receivable','current_asset','debit','asset','accounts_receivable','CURRENT','Customer balances owing.'),
      ('140','Inventory - Stock for Sale','inventory','debit','asset','inventory_stock','INVENTORY','Goods bought for resale; accountant-reviewed postings only.'),
      ('145','Materials and Consumables on Hand','inventory','debit','asset','materials_on_hand','INVENTORY','Work materials or consumables not yet expensed.'),
      ('150','Fixed Assets - Equipment','fixed_asset','debit','asset','fixed_assets_equipment','FIXED','Equipment kept by the business.'),
      ('155','Accumulated Depreciation - Equipment','fixed_asset','credit','asset','accum_depn_equipment','FIXED','Contra-asset for posted depreciation.'),
      ('200','Sales','income','credit','revenue','sales','REVENUE','Default sales income.'),
      ('205','Other Income','income','credit','revenue','other_income','REVENUE','Other operating income.'),
      ('260','GST Collected','tax','credit','liability','gst_collected','CURRLIAB','GST on sales.'),
      ('261','GST Paid','tax','debit','asset','gst_paid','CURRLIAB','GST on purchases.'),
      ('265','PAYE / Payroll Liabilities','current_liability','credit','liability','payroll_liability','CURRLIAB','Payroll deductions and employer obligations.'),
      ('300','Purchases / Cost of Sales','cost_of_sales','debit','cost_of_sales','cost_of_sales','DIRECTCOSTS','Posted cost of goods sold or direct purchases.'),
      ('310','Materials and Consumables Used','cost_of_sales','debit','cost_of_sales','materials_used','DIRECTCOSTS','Work supplies consumed on jobs.'),
      ('315','Depreciation Expense','expense','debit','expense','depreciation_expense','EXPENSE','Posted book depreciation.'),
      ('400','Advertising and Marketing','expense','debit','expense','advertising','EXPENSE','Advertising, marketing and promotion.'),
      ('404','Bank Fees','expense','debit','expense','bank_fees','EXPENSE','Bank and merchant fees.'),
      ('420','Motor Vehicle Expenses','expense','debit','expense','motor_vehicle','EXPENSE','Vehicle running costs.'),
      ('429','General Expenses','expense','debit','expense','general_expenses','EXPENSE','Fallback expense account.'),
      ('477','Telephone and Internet','expense','debit','expense','telephone_internet','EXPENSE','Phone and internet costs.'),
      ('800','Owner Drawings / Private Use','equity','debit','equity','owner_drawings','EQUITY','Private-use or owner drawings allocation.'),
      ('860','Retained Earnings','equity','credit','equity','retained_earnings','EQUITY','Prior year retained profit.')
  ), upserted as (
    insert into public.accounting_accounts(
      business_id, account_code, account_name, account_type, normal_balance,
      report_section, system_key, system_account_key, xero_account_code, xero_account_type,
      description, is_system, is_control, created_by, updated_by
    )
    select p_business_id, d.account_code, d.account_name, d.account_type, d.normal_balance,
      d.report_section, d.system_key, d.system_key, d.account_code, d.xero_account_type,
      d.description, true, d.system_key in ('accounts_receivable','gst_collected','gst_paid','payroll_liability','retained_earnings'), auth.uid(), auth.uid()
    from defaults d
    on conflict (business_id, account_code) do update
      set account_name = excluded.account_name,
          account_type = excluded.account_type,
          normal_balance = excluded.normal_balance,
          report_section = excluded.report_section,
          system_key = coalesce(public.accounting_accounts.system_key, excluded.system_key),
          xero_account_code = coalesce(public.accounting_accounts.xero_account_code, excluded.xero_account_code),
          xero_account_type = coalesce(public.accounting_accounts.xero_account_type, excluded.xero_account_type),
          description = coalesce(public.accounting_accounts.description, excluded.description),
          is_system = true,
          updated_at = now(),
          updated_by = auth.uid()
    returning 1
  )
  select count(*) into inserted from upserted;

  return inserted;
end $function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  b_id uuid;
  trial_plan_id uuid;
  trial_modules text[];
  business_name text;
  trial_end timestamptz := now() + interval '14 days';
begin
  business_name := coalesce(nullif(new.raw_user_meta_data->>'business_name',''), split_part(new.email,'@',1), 'My Business');

  insert into public.businesses(name,address,phone)
  values (business_name, new.raw_user_meta_data->>'business_address', new.raw_user_meta_data->>'phone')
  returning id into b_id;

  insert into public.profiles(id,business_id,active_business_id,full_name,email,role)
  values (new.id,b_id,b_id,new.raw_user_meta_data->>'full_name',new.email,'owner');

  insert into public.business_memberships(business_id,user_id,role,status,joined_at)
  values (b_id,new.id,'owner','active',now())
  on conflict (business_id,user_id) do update
    set role='owner', status='active', joined_at=coalesce(public.business_memberships.joined_at,excluded.joined_at), updated_at=now();

  select id,included_modules
    into trial_plan_id,trial_modules
  from public.plans
  where slug='trial'
  limit 1;

  if trial_plan_id is null then
    raise exception 'Trial plan is not configured';
  end if;

  insert into public.subscriptions(business_id,plan_id,status,trial_ends_at,current_period_start,current_period_end)
  values (b_id,trial_plan_id,'trialing',trial_end,now(),trial_end);

  insert into public.business_modules(business_id,module_id,status,trial_ends_at)
  select b_id,m.id,'trialing',trial_end
  from public.modules m
  where m.is_active=true
    and m.slug = any(coalesce(trial_modules,array[]::text[]))
  on conflict (business_id,module_id) do update
    set status='trialing', trial_ends_at=excluded.trial_ends_at;

  perform maintenance_private.frindly_ensure_invoice_accounts(b_id);
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.v6169b_add_business(p_name text, p_country text DEFAULT 'NZ'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_user uuid:=auth.uid(); v_current uuid; v_role text; v_business uuid; v_trial_plan uuid; v_modules text[]; v_trial_end timestamptz:=now()+interval '14 days'; v_name text:=btrim(coalesce(p_name,'')); v_country text:=upper(btrim(coalesce(p_country,'NZ')));
begin
 if v_user is null then raise exception 'Authentication required'; end if; if v_name='' or length(v_name)>160 then raise exception 'Enter a valid business name'; end if; if v_country !~ '^[A-Z]{2}$' then raise exception 'Country must be a 2-letter code'; end if;
 v_current:=public.current_business_id(); if v_current is null then raise exception 'An active authorised business is required'; end if;
 select bm.role into v_role from public.business_memberships bm where bm.user_id=v_user and bm.business_id=v_current and bm.status='active'; if v_role<>'owner' and not public.is_super_admin() then raise exception 'Only an Owner can add another business'; end if;
 select p.id,p.included_modules into v_trial_plan,v_modules from public.plans p where p.slug='trial' limit 1; if v_trial_plan is null then raise exception 'Trial plan is not configured'; end if;
 insert into public.businesses(name,settings) values(v_name,jsonb_build_object('company',v_name,'trading',v_name,'country',v_country,'currency',case v_country when 'NZ' then 'NZD' when 'AU' then 'AUD' when 'GB' then 'GBP' when 'US' then 'USD' else 'NZD' end,'invoicePrefix','INV','_settingsBusinessId','pending')) returning id into v_business;
 update public.businesses set settings=jsonb_set(settings,'{_settingsBusinessId}',to_jsonb(v_business::text),true) where id=v_business;
 insert into public.business_memberships(business_id,user_id,role,status,joined_at) values(v_business,v_user,'owner','active',now());
 insert into public.subscriptions(business_id,plan_id,status,trial_ends_at,current_period_start,current_period_end) values(v_business,v_trial_plan,'trialing',v_trial_end,now(),v_trial_end);
 insert into public.business_modules(business_id,module_id,status,trial_ends_at) select v_business,m.id,'trialing',v_trial_end from public.modules m where m.is_active=true and m.slug=any(coalesce(v_modules,array[]::text[]));
 insert into public.financial_settings(business_id) values(v_business) on conflict(business_id) do nothing;
 insert into public.financial_category_mappings(business_id,source_type,source_key,display_name,classification) values (v_business,'payroll_type','wage_expense','Payroll Wages','direct_cost'),(v_business,'payroll_type','employer_contribution_expense','Employer Contributions','indirect_cost'),(v_business,'payroll_type','reimbursement_expense','Payroll Reimbursements','direct_cost'),(v_business,'payroll_type','paye_payable','PAYE Payable','liability'),(v_business,'payroll_type','kiwisaver_payable','KiwiSaver Payable','liability') on conflict do nothing;
 insert into public.expense_categories(business_id,name,group_name,sort_order,created_by,updated_by) values (v_business,'Materials & Supplies','Direct Costs',10,null,null),(v_business,'Subcontractors','Direct Costs',20,null,null),(v_business,'Labour','Direct Costs',30,null,null),(v_business,'Fuel','Direct Costs',40,null,null),(v_business,'Equipment Hire','Direct Costs',50,null,null),(v_business,'Job Expenses','Direct Costs',60,null,null),(v_business,'Advertising & Marketing','Operating Expenses',110,null,null),(v_business,'Vehicle Expenses','Operating Expenses',120,null,null),(v_business,'Insurance','Operating Expenses',130,null,null),(v_business,'Rent','Operating Expenses',140,null,null),(v_business,'Utilities','Operating Expenses',150,null,null),(v_business,'Phone & Internet','Operating Expenses',160,null,null),(v_business,'Software & Subscriptions','Operating Expenses',170,null,null),(v_business,'Bank Fees','Operating Expenses',180,null,null),(v_business,'Accounting & Legal','Operating Expenses',190,null,null),(v_business,'Office Expenses','Operating Expenses',200,null,null),(v_business,'Repairs & Maintenance','Operating Expenses',210,null,null),(v_business,'Training','Operating Expenses',220,null,null),(v_business,'Travel','Operating Expenses',230,null,null),(v_business,'Other','Operating Expenses',999,null,null) on conflict(business_id,name) do nothing;
 insert into public.payroll_settings(business_id,country_code,currency) values(v_business,v_country,case v_country when 'NZ' then 'NZD' when 'AU' then 'AUD' when 'GB' then 'GBP' when 'US' then 'USD' else 'NZD' end) on conflict(business_id) do nothing;
 update public.profiles set active_business_id=v_business,updated_at=now() where id=v_user; perform maintenance_private.frindly_ensure_invoice_accounts(v_business); return v_business;
end; $function$;

CREATE OR REPLACE FUNCTION public.v6170c1_issue_invoice(p_invoice_id uuid)
 RETURNS invoices
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
 bid uuid := public.current_business_id();
 r public.invoices;
 v_ar uuid; v_sales uuid; v_gst uuid;
 v_net numeric(18,2); v_tax numeric(18,2); v_total numeric(18,2);
 v_lines jsonb; v_journal uuid; v_period text;
BEGIN
 IF bid IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='No active business access.'; END IF;
 SELECT * INTO r FROM public.invoices WHERE id=p_invoice_id AND business_id=bid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Invoice not found for the active business.'; END IF;
 IF r.lifecycle_version IS NULL THEN RETURN r; END IF;
 IF r.lifecycle_state='issued' THEN RETURN r; END IF;
 IF r.lifecycle_state<>'draft' THEN RAISE EXCEPTION 'This invoice cannot be issued from its current state.'; END IF;
 IF r.total IS NULL OR r.total<0 THEN RAISE EXCEPTION 'Please check the invoice total before sending.'; END IF;
 SELECT status INTO v_period FROM public.accounting_periods
 WHERE business_id=bid AND r.invoice_date BETWEEN period_start AND period_end
 ORDER BY period_start DESC LIMIT 1;
 IF v_period='closed' THEN RAISE EXCEPTION 'Accounting period is closed'; END IF;
 PERFORM maintenance_private.frindly_ensure_invoice_accounts(bid);
 SELECT id INTO v_ar FROM public.accounting_accounts
 WHERE business_id=bid AND (system_account_key='accounts_receivable' OR system_key='accounts_receivable') AND archived=false ORDER BY CASE WHEN system_account_key='accounts_receivable' THEN 0 ELSE 1 END, account_code, id LIMIT 1;
 SELECT id INTO v_sales FROM public.accounting_accounts
 WHERE business_id=bid AND (system_account_key='sales' OR system_key='sales') AND archived=false ORDER BY CASE WHEN system_account_key='sales' THEN 0 ELSE 1 END, account_code, id LIMIT 1;
 SELECT id INTO v_gst FROM public.accounting_accounts
 WHERE business_id=bid AND (system_account_key='gst_collected' OR system_key='gst_collected') AND archived=false ORDER BY CASE WHEN system_account_key='gst_collected' THEN 0 ELSE 1 END, account_code, id LIMIT 1;
 IF v_ar IS NULL OR v_sales IS NULL THEN RAISE EXCEPTION 'Invoice accounting accounts are not configured'; END IF;
 v_total:=round(r.total,2);
 v_tax:=round(coalesce(r.gst,0),2);
 v_net:=v_total-v_tax;
 IF v_tax<0 OR v_net<0 THEN RAISE EXCEPTION 'Invalid invoice tax amounts'; END IF;
 IF v_tax>0 AND v_gst IS NULL THEN SELECT id INTO v_gst FROM public.accounting_accounts WHERE business_id=bid AND (system_account_key='gst_payable' OR system_key='gst_payable') AND archived=false ORDER BY CASE WHEN system_account_key='gst_payable' THEN 0 ELSE 1 END, account_code, id LIMIT 1; END IF; IF v_tax>0 AND v_gst IS NULL THEN RAISE EXCEPTION 'GST accounting account is not configured'; END IF;
 PERFORM set_config('finlo.c1_controlled','on',true);
 UPDATE public.invoices SET lifecycle_state='issued',issued_at=now(),issued_by=auth.uid(),financial_locked_at=now(),updated_at=now()
 WHERE id=r.id AND business_id=bid RETURNING * INTO r;
 PERFORM set_config('finlo.c1_controlled','off',true);
 IF v_total>0 AND NOT EXISTS (
  SELECT 1 FROM public.accounting_journals WHERE business_id=bid AND source_type='invoice'
  AND source_id=r.id AND status IN ('posted','reversed')
 ) THEN
  v_lines:=jsonb_build_array(
   jsonb_build_object('account_id',v_ar,'debit',v_total,'credit',0,'customer_id',r.customer_id),
   jsonb_build_object('account_id',v_sales,'debit',0,'credit',v_net,'customer_id',r.customer_id)
  );
  IF v_tax>0 THEN v_lines:=v_lines||jsonb_build_array(jsonb_build_object('account_id',v_gst,'debit',0,'credit',v_tax)); END IF;
  v_journal:=public.v6192_create_posted_journal(bid,r.invoice_date,'invoice','invoice',r.id,r.invoice_number,'Invoice '||r.invoice_number,v_lines);
 END IF;
 INSERT INTO public.accounting_audit_log(business_id,entity_type,entity_id,action,details,created_by)
 VALUES(bid,'invoice',r.id,'invoice_issued',jsonb_build_object('invoice_number',r.invoice_number,'total',r.total,'posting_boundary','atomic_invoice_journal','journal_id',v_journal),auth.uid());
 RETURN r;
EXCEPTION WHEN OTHERS THEN
 PERFORM set_config('finlo.c1_controlled','off',true);
 RAISE;
END
$function$;

CREATE OR REPLACE FUNCTION public.frindly_recurring_issue_invoice(p_invoice_id uuid, p_business_id uuid)
 RETURNS invoices
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
 bid uuid := p_business_id;
 r public.invoices;
 v_ar uuid; v_sales uuid; v_gst uuid;
 v_net numeric(18,2); v_tax numeric(18,2); v_total numeric(18,2);
 v_lines jsonb; v_journal uuid; v_period text;
BEGIN
 IF bid IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='No active business access.'; END IF;
 SELECT * INTO r FROM public.invoices WHERE id=p_invoice_id AND business_id=bid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Invoice not found for the active business.'; END IF;
 IF r.lifecycle_version IS NULL THEN RETURN r; END IF;
 IF r.lifecycle_state='issued' THEN RETURN r; END IF;
 IF r.lifecycle_state<>'draft' THEN RAISE EXCEPTION 'This invoice cannot be issued from its current state.'; END IF;
 IF r.total IS NULL OR r.total<0 THEN RAISE EXCEPTION 'Please check the invoice total before sending.'; END IF;
 SELECT status INTO v_period FROM public.accounting_periods
 WHERE business_id=bid AND r.invoice_date BETWEEN period_start AND period_end
 ORDER BY period_start DESC LIMIT 1;
 IF v_period='closed' THEN RAISE EXCEPTION 'Accounting period is closed'; END IF;
 PERFORM maintenance_private.frindly_ensure_invoice_accounts(bid);
 SELECT id INTO v_ar FROM public.accounting_accounts
 WHERE business_id=bid AND (system_account_key='accounts_receivable' OR system_key='accounts_receivable') AND archived=false ORDER BY CASE WHEN system_account_key='accounts_receivable' THEN 0 ELSE 1 END, account_code, id LIMIT 1;
 SELECT id INTO v_sales FROM public.accounting_accounts
 WHERE business_id=bid AND (system_account_key='sales' OR system_key='sales') AND archived=false ORDER BY CASE WHEN system_account_key='sales' THEN 0 ELSE 1 END, account_code, id LIMIT 1;
 SELECT id INTO v_gst FROM public.accounting_accounts
 WHERE business_id=bid AND (system_account_key='gst_collected' OR system_key='gst_collected') AND archived=false ORDER BY CASE WHEN system_account_key='gst_collected' THEN 0 ELSE 1 END, account_code, id LIMIT 1;
 IF v_ar IS NULL OR v_sales IS NULL THEN RAISE EXCEPTION 'Invoice accounting accounts are not configured'; END IF;
 v_total:=round(r.total,2);
 v_tax:=round(coalesce(r.gst,0),2);
 v_net:=v_total-v_tax;
 IF v_tax<0 OR v_net<0 THEN RAISE EXCEPTION 'Invalid invoice tax amounts'; END IF;
 IF v_tax>0 AND v_gst IS NULL THEN SELECT id INTO v_gst FROM public.accounting_accounts WHERE business_id=bid AND (system_account_key='gst_payable' OR system_key='gst_payable') AND archived=false ORDER BY CASE WHEN system_account_key='gst_payable' THEN 0 ELSE 1 END, account_code, id LIMIT 1; END IF; IF v_tax>0 AND v_gst IS NULL THEN RAISE EXCEPTION 'GST accounting account is not configured'; END IF;
 PERFORM set_config('finlo.c1_controlled','on',true);
 UPDATE public.invoices SET lifecycle_state='issued',issued_at=now(),issued_by=auth.uid(),financial_locked_at=now(),updated_at=now()
 WHERE id=r.id AND business_id=bid RETURNING * INTO r;
 PERFORM set_config('finlo.c1_controlled','off',true);
 IF v_total>0 AND NOT EXISTS (
  SELECT 1 FROM public.accounting_journals WHERE business_id=bid AND source_type='invoice'
  AND source_id=r.id AND status IN ('posted','reversed')
 ) THEN
  v_lines:=jsonb_build_array(
   jsonb_build_object('account_id',v_ar,'debit',v_total,'credit',0,'customer_id',r.customer_id),
   jsonb_build_object('account_id',v_sales,'debit',0,'credit',v_net,'customer_id',r.customer_id)
  );
  IF v_tax>0 THEN v_lines:=v_lines||jsonb_build_array(jsonb_build_object('account_id',v_gst,'debit',0,'credit',v_tax)); END IF;
  v_journal:=public.v6192_create_posted_journal(bid,r.invoice_date,'invoice','invoice',r.id,r.invoice_number,'Invoice '||r.invoice_number,v_lines);
 END IF;
 INSERT INTO public.accounting_audit_log(business_id,entity_type,entity_id,action,details,created_by)
 VALUES(bid,'invoice',r.id,'invoice_issued',jsonb_build_object('invoice_number',r.invoice_number,'total',r.total,'posting_boundary','atomic_invoice_journal','journal_id',v_journal),auth.uid());
 RETURN r;
EXCEPTION WHEN OTHERS THEN
 PERFORM set_config('finlo.c1_controlled','off',true);
 RAISE;
END
$function$;

-- Additive repair for existing businesses. Healthy charts receive no writes.
DO $repair$
DECLARE b record;
BEGIN
 FOR b IN SELECT id FROM public.businesses ORDER BY id LOOP
  PERFORM maintenance_private.frindly_ensure_invoice_accounts(b.id);
 END LOOP;
END $repair$;
$migration$;
  IF EXISTS(SELECT 1 FROM public.accounting_accounts a WHERE before_accounts ? a.id::text AND before_accounts->a.id::text IS DISTINCT FROM to_jsonb(a)) THEN RAISE EXCEPTION 'Existing account changed'; END IF;
  IF before_invoices IS DISTINCT FROM (SELECT jsonb_object_agg(id::text,to_jsonb(i)) FROM public.invoices i) THEN RAISE EXCEPTION 'Invoice changed during repair'; END IF;
  IF before_journals IS DISTINCT FROM (SELECT jsonb_object_agg(id::text,to_jsonb(j)) FROM public.accounting_journals j) THEN RAISE EXCEPTION 'Journal changed during repair'; END IF;
  SELECT i.id,i.business_id INTO inv,bid FROM public.invoices i JOIN public.businesses b ON b.id=i.business_id WHERE b.name='Sielen Diva' AND i.invoice_number='INV-0001';
  SELECT user_id INTO uid FROM public.business_memberships WHERE business_id=bid AND role='owner' AND status='active' LIMIT 1;
  IF inv IS NULL OR uid IS NULL THEN RAISE EXCEPTION 'Fixture missing'; END IF;
  IF has_function_privilege('authenticated','maintenance_private.frindly_ensure_invoice_accounts(uuid)','EXECUTE') OR has_function_privilege('anon','maintenance_private.frindly_ensure_invoice_accounts(uuid)','EXECUTE') THEN RAISE EXCEPTION 'Private helper exposed'; END IF;
  SELECT count(*) INTO n FROM public.accounting_accounts;
  PERFORM maintenance_private.frindly_ensure_invoice_accounts(bid);
  IF n<>(SELECT count(*) FROM public.accounting_accounts) THEN RAISE EXCEPTION 'Initialisation not idempotent'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',uid,'role','authenticated')::text,true);
  PERFORM set_config('request.jwt.claim.sub',uid::text,true);
  -- Manual non-GST issue, balanced single journal and repeat idempotence.
  BEGIN
   r:=public.v6170c1_issue_invoice(inv);
   IF r.lifecycle_state<>'issued' THEN RAISE EXCEPTION 'Invoice not issued'; END IF;
   SELECT id INTO jid FROM public.accounting_journals WHERE business_id=bid AND source_id=inv AND source_type='invoice' AND status='posted';
   IF jid IS NULL OR (SELECT sum(debit)<>2000 OR sum(credit)<>2000 OR count(*)<>2 FROM public.accounting_journal_lines WHERE journal_id=jid) THEN RAISE EXCEPTION 'Bad non-GST journal'; END IF;
   PERFORM public.v6170c1_issue_invoice(inv);
   IF (SELECT count(*) FROM public.accounting_journals WHERE business_id=bid AND source_id=inv AND source_type='invoice')<>1 THEN RAISE EXCEPTION 'Duplicate journal'; END IF;
   RAISE SQLSTATE 'ZX001';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL; END;
  -- GST and recurring issue, including system_key-only charts.
  BEGIN
   UPDATE public.accounting_accounts SET system_account_key=NULL WHERE business_id=bid;
   UPDATE public.invoices SET gst=300,total=2300,balance_due=2300 WHERE id=inv;
   r:=public.frindly_recurring_issue_invoice(inv,bid);
   SELECT id INTO jid FROM public.accounting_journals WHERE business_id=bid AND source_id=inv AND source_type='invoice' AND status='posted';
   IF r.lifecycle_state<>'issued' OR jid IS NULL OR (SELECT sum(debit)<>2300 OR sum(credit)<>2300 OR count(*)<>3 FROM public.accounting_journal_lines WHERE journal_id=jid) THEN RAISE EXCEPTION 'Bad recurring GST journal'; END IF;
   RAISE SQLSTATE 'ZX001';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL; END;
  -- Manual issuing must support the same system_key-only chart.
  BEGIN
   UPDATE public.accounting_accounts SET system_account_key=NULL WHERE business_id=bid;
   r:=public.v6170c1_issue_invoice(inv);
   IF r.lifecycle_state<>'issued' THEN RAISE EXCEPTION 'Manual compatibility failed'; END IF;
   RAISE SQLSTATE 'ZX001';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL; END;
  -- Legacy identifier-only chart remains supported.
  BEGIN
   UPDATE public.accounting_accounts SET system_key=NULL WHERE business_id=bid;
   r:=public.v6170c1_issue_invoice(inv);
   IF r.lifecycle_state<>'issued' THEN RAISE EXCEPTION 'Legacy compatibility failed'; END IF;
   RAISE SQLSTATE 'ZX001';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL; END;
  -- Closed periods continue to reject issuing.
  BEGIN
   UPDATE public.accounting_periods SET status='closed' WHERE business_id=bid;
   denied:=false;
   BEGIN PERFORM public.v6170c1_issue_invoice(inv); EXCEPTION WHEN OTHERS THEN
    IF SQLERRM<>'Accounting period is closed' THEN RAISE; END IF; denied:=true;
   END;
   IF NOT denied THEN RAISE EXCEPTION 'Closed period accepted'; END IF;
   RAISE SQLSTATE 'ZX001';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL; END;
  -- Setup runs only after the new business membership/subscription exists.
  new_bid:=public.v6169b_add_business('Invoice setup rollback test','NZ');
  IF (SELECT count(*) FROM public.accounting_accounts WHERE business_id=new_bid AND system_account_key IN ('sales','accounts_receivable','gst_collected'))<>3 THEN RAISE EXCEPTION 'New business chart incomplete'; END IF;
  denied:=false;
  BEGIN PERFORM public.v6170c1_issue_invoice(inv); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Cross-business invoice accepted'; END IF;
  -- Manual chart setup fills both identifiers for a fresh chart.
  DELETE FROM public.accounting_accounts WHERE business_id=new_bid;
  PERFORM public.v6191_seed_default_chart(new_bid);
  IF (SELECT count(*) FROM public.accounting_accounts WHERE business_id=new_bid AND system_account_key IN ('sales','accounts_receivable','gst_collected') AND system_key=system_account_key)<>3 THEN RAISE EXCEPTION 'Setup button compatibility failed'; END IF;
  -- Existing signup trigger creates an immediately usable chart.
  PERFORM set_config('request.jwt.claim.sub','',true);
  PERFORM set_config('request.jwt.claims','{}',true);
  other_user:=gen_random_uuid();
  INSERT INTO auth.users(id,email,raw_user_meta_data,raw_app_meta_data)
    VALUES(other_user,'invoice-setup-'||other_user::text||'@example.invalid',
      '{"business_name":"Invoice signup rollback test","full_name":"Rollback test"}'::jsonb,'{}'::jsonb);
  SELECT business_id INTO new_bid FROM public.profiles WHERE id=other_user;
  IF new_bid IS NULL OR (SELECT count(*) FROM public.accounting_accounts WHERE business_id=new_bid AND system_account_key IN ('sales','accounts_receivable','gst_collected'))<>3 THEN RAISE EXCEPTION 'Signup chart incomplete'; END IF;
  -- All mutations and DDL above are rolled back, including the test business.
  RAISE SQLSTATE 'ZX002';
 EXCEPTION WHEN SQLSTATE 'ZX002' THEN NULL; END;
END $verify$;
SELECT 'PASS: additive repair, manual issuing, GST, recurring, both identifiers, idempotence, closed periods, new business, signup, setup button, business isolation, private helper; all changes rolled back' AS result;
