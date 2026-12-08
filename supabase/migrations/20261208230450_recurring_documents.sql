-- Recurring schedules reuse the existing rule and document tables.
alter table public.recurring_rules add column if not exists end_date date, add column if not exists anchor_day integer, add column if not exists due_days integer not null default 3, add column if not exists creation_mode text not null default 'draft', add column if not exists time_zone text not null default 'Pacific/Auckland', add column if not exists managed_v2 boolean not null default false, add column if not exists last_error text, add column if not exists stopped boolean not null default false;
alter table public.recurring_expense_rules add column if not exists source_expense_id uuid references public.expenses(id), add column if not exists template jsonb not null default '{}'::jsonb, add column if not exists end_date date, add column if not exists anchor_day integer, add column if not exists due_days integer not null default 3, add column if not exists creation_mode text not null default 'draft', add column if not exists time_zone text not null default 'Pacific/Auckland', add column if not exists managed_v2 boolean not null default false, add column if not exists last_error text, add column if not exists stopped boolean not null default false;
create table public.recurring_document_occurrences(
 id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id),kind text not null check(kind in ('invoice','expense')),rule_id uuid not null,occurrence_date date not null,document_id uuid,document_number text,status text not null default 'pending' check(status in ('pending','draft','posted','sending','sent','failed')),creation_mode text not null,claim_token uuid,claimed_at timestamptz,provider_id text,last_error text,attempts integer not null default 0,created_at timestamptz not null default now(),unique(kind,rule_id,occurrence_date));
alter table public.recurring_document_occurrences enable row level security;
grant select on public.recurring_document_occurrences to authenticated;
grant all on public.recurring_document_occurrences to service_role;
create policy recurring_history_read on public.recurring_document_occurrences for select to authenticated using(business_id=public.current_business_id() and public.v6147_can_read_area(business_id,case when kind='expense' then 'expenses' else 'core' end));
create unique index recurring_invoice_source on public.recurring_rules(business_id,source_invoice_id);
create unique index recurring_expense_source on public.recurring_expense_rules(business_id,source_expense_id) where source_expense_id is not null;
create index recurring_due_invoices on public.recurring_rules(next_invoice_date) where active and managed_v2;
create index recurring_due_expenses on public.recurring_expense_rules(next_date) where active and managed_v2;
create function public.frindly_recurring_next(d date,f text,anchor integer) returns date language sql immutable set search_path='' as $$
 select case f when 'weekly' then d+7 when 'fortnightly' then d+14 when 'monthly' then (date_trunc('month',d)+interval '1 month')::date+least(anchor,extract(day from date_trunc('month',d)+interval '2 months - 1 day')::integer)-1 end
$$;
create function public.frindly_save_recurring(p_kind text,p_source uuid,p_options jsonb,p_rule uuid default null) returns uuid language plpgsql security definer set search_path=public as $$
declare b uuid:=public.current_business_id();r uuid;t jsonb;dt date;ed date;f text;mode text;dd integer;old_date date;src text;anchor integer;tz text;
begin
 if b is null or p_kind not in ('invoice','expense') or not public.v6147_can_write_area(b,case when p_kind='expense' then 'expenses' else 'core' end) then raise exception 'Recurring access denied';end if;
 if public.v6187_subscription_read_only(b) then raise exception 'Subscription is read-only';end if;
 if p_rule is not null then
  if p_kind='invoice' then select id,source_invoice_id,next_invoice_date into r,src,old_date from recurring_rules where id=p_rule and business_id=b for update;
  else select id,source_expense_id::text,next_date into r,src,old_date from recurring_expense_rules where id=p_rule and business_id=b for update;end if;
  if r is null then raise exception 'Schedule not found';end if;
 else src:=p_source::text;end if;
 perform pg_advisory_xact_lock(hashtextextended(b::text||':recurring-source:'||p_kind||':'||src,0));
 if p_kind='invoice' then select to_jsonb(i) into t from invoices i where id::text=src and business_id=b;
 else select to_jsonb(e)||jsonb_build_object('lines',coalesce((select jsonb_agg(to_jsonb(l)) from expense_lines l where l.expense_id=e.id and l.business_id=b),'[]'::jsonb)) into t from expenses e where id::text=src and business_id=b;end if;
 if t is null then raise exception 'Source document not found';end if;
 -- Editing a schedule changes its snapshot, never the original financial document.
 if p_rule is not null then
  if p_kind='invoice' then select template into t from recurring_rules where id=r;else select template into t from recurring_expense_rules where id=r;end if;
 end if;
 if p_options ? 'items' and p_kind='invoice' then t:=t||jsonb_build_object('items',p_options->'items');end if;
 if p_options ? 'customer_email' and p_kind='invoice' then t:=t||jsonb_build_object('customer_email',p_options->>'customer_email');end if;
 if p_options ? 'description' then t:=t||jsonb_build_object('description',p_options->>'description');end if;
 if p_options ? 'reference' then t:=t||jsonb_build_object('reference',p_options->>'reference');end if;
 if p_options ? 'expense_amount' and p_kind='expense' then
  if coalesce((t->>'is_split')::boolean,false) then raise exception 'Edit split amounts in the expense editor before creating a new schedule';end if;
  if (p_options->>'expense_amount')::numeric<=0 then raise exception 'Enter a positive recurring expense amount';end if;
  t:=t||jsonb_build_object('recurring_amount',(p_options->>'expense_amount')::numeric);
 end if;
 anchor:=coalesce((p_options->>'anchor_day')::integer,extract(day from (p_options->>'next_date')::date)::integer);
 if anchor<1 or anchor>31 then raise exception 'Invalid monthly anchor';end if;
 f:=p_options->>'frequency';dt:=(p_options->>'next_date')::date;ed:=nullif(p_options->>'end_date','')::date;mode:=p_options->>'creation_mode';dd:=(p_options->>'due_days')::integer;
 if f not in ('weekly','fortnightly','monthly') or f is null or dt is null or dd is null or dd<0 or dd>365 or (ed is not null and ed<dt) or mode is null or mode not in ('draft',case when p_kind='invoice' then 'send' else 'post' end) then raise exception 'Check frequency, dates, due terms and creation mode';end if;
 if p_kind='invoice' and (jsonb_typeof(t->'items')<>'array' or exists(select 1 from jsonb_array_elements(t->'items') x where coalesce((x->>'qty')::numeric,0)<=0 or coalesce((x->>'unit_price')::numeric,-1)<0)) then raise exception 'Check recurring invoice items';end if;
 if mode='send' and coalesce(t->>'customer_email','') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise exception 'A customer email is required for auto-send';end if;
 if r is null then
  if p_kind='invoice' then select id into r from recurring_rules where source_invoice_id=src and business_id=b order by updated_at desc limit 1 for update;
  else select id into r from recurring_expense_rules where source_expense_id=src::uuid and business_id=b order by updated_at desc limit 1 for update;end if;
 end if;
 select coalesce(nullif(settings->>'timeZone',''),nullif(settings->>'timezone',''),case when upper(settings->>'country')='AU' then 'Australia/Sydney' else 'Pacific/Auckland' end) into tz from businesses where id=b;
 perform now() at time zone tz;
 r:=coalesce(r,gen_random_uuid());
 if p_kind='invoice' then
  insert into recurring_rules(id,business_id,source_invoice_id,frequency,next_invoice_date,template,active,end_date,anchor_day,due_days,creation_mode,managed_v2,stopped,last_error,time_zone) values(r,b,src,f,dt,t,true,ed,anchor,dd,mode,true,false,null,tz)
  on conflict(id) do update set frequency=f,next_invoice_date=dt,template=t,active=true,end_date=ed,anchor_day=case when recurring_rules.next_invoice_date=dt and recurring_rules.frequency=f then recurring_rules.anchor_day else anchor end,due_days=dd,creation_mode=mode,time_zone=tz,managed_v2=true,stopped=false,last_error=null,updated_at=now();
 else
  insert into recurring_expense_rules(id,business_id,source_expense_id,supplier_id,category_id,description,amount_type,gst_treatment,amount,frequency,next_date,template,active,end_date,anchor_day,due_days,creation_mode,managed_v2,stopped,last_error,time_zone) values(r,b,src::uuid,(t->>'supplier_id')::uuid,(t->>'category_id')::uuid,t->>'description',coalesce(t->>'amount_type','inclusive'),coalesce(t->>'gst_treatment','gst'),coalesce((t->>'total_amount')::numeric,0),f,dt,t,true,ed,anchor,dd,mode,true,false,null,tz)
  on conflict(id) do update set frequency=f,next_date=dt,template=t,active=true,end_date=ed,anchor_day=case when recurring_expense_rules.next_date=dt and recurring_expense_rules.frequency=f then recurring_expense_rules.anchor_day else anchor end,due_days=dd,creation_mode=mode,time_zone=tz,managed_v2=true,stopped=false,last_error=null,updated_at=now();
 end if;
 return r;
end $$;
create function public.frindly_recurring_action(p_kind text,p_rule uuid,p_action text) returns void language plpgsql security definer set search_path=public as $$
declare b uuid:=current_business_id();begin
 if b is null or p_kind not in('invoice','expense') or not v6147_can_write_area(b,case when p_kind='expense' then 'expenses' else 'core' end) then raise exception 'Recurring access denied';end if;
 if p_action not in('pause','resume','stop','retry') then raise exception 'Unknown schedule action';end if;
 if p_kind='invoice' then update recurring_rules set active=p_action in('resume','retry'),stopped=p_action='stop',last_error=null,updated_at=now() where id=p_rule and business_id=b;
 else update recurring_expense_rules set active=p_action in('resume','retry'),stopped=p_action='stop',last_error=null,updated_at=now() where id=p_rule and business_id=b;end if;
 if not found then raise exception 'Schedule not found';end if;
end $$;
revoke all on function public.frindly_save_recurring(text,uuid,jsonb,uuid),public.frindly_recurring_action(text,uuid,text) from public,anon;
grant execute on function public.frindly_save_recurring(text,uuid,jsonb,uuid),public.frindly_recurring_action(text,uuid,text) to authenticated;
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
 SELECT id INTO v_ar FROM public.accounting_accounts
 WHERE business_id=bid AND system_account_key='accounts_receivable' AND archived=false LIMIT 1;
 SELECT id INTO v_sales FROM public.accounting_accounts
 WHERE business_id=bid AND system_account_key='sales' AND archived=false LIMIT 1;
 SELECT id INTO v_gst FROM public.accounting_accounts
 WHERE business_id=bid AND system_account_key='gst_collected' AND archived=false LIMIT 1;
 IF v_ar IS NULL OR v_sales IS NULL THEN RAISE EXCEPTION 'Invoice accounting accounts are not configured'; END IF;
 v_total:=round(r.total,2);
 v_tax:=round(coalesce(r.gst,0),2);
 v_net:=v_total-v_tax;
 IF v_tax<0 OR v_net<0 THEN RAISE EXCEPTION 'Invalid invoice tax amounts'; END IF;
 IF v_tax>0 AND v_gst IS NULL THEN SELECT id INTO v_gst FROM public.accounting_accounts WHERE business_id=bid AND system_account_key='gst_payable' AND archived=false LIMIT 1; END IF; IF v_tax>0 AND v_gst IS NULL THEN RAISE EXCEPTION 'GST accounting account is not configured'; END IF;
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
revoke all on function public.frindly_recurring_issue_invoice(uuid,uuid) from public,anon,authenticated;
grant execute on function public.frindly_recurring_issue_invoice(uuid,uuid) to service_role;
-- Insert only named document fields; never copy payments, audit state or attachments.
create function public.frindly_recurring_insert(p_table text,p_data jsonb) returns uuid language plpgsql security definer set search_path=public as $$
declare cols text;vals text;result uuid;allowed text[];
begin
 if p_table='invoices' then allowed:=array['id','business_id','invoice_number','invoice_date','due_date','customer_id','customer_name','customer_address','customer_email','customer_contact_name','customer_phone','customer_mobile','reference','customer_note','items','subtotal','discount_type','discount_value','discount_amount','extra_fee','gst','total','amount_paid','balance_due','recurring','recurring_frequency','company_snapshot','au_tax_classification'];
 elsif p_table='expenses' then allowed:=array['id','business_id','expense_number','supplier_id','supplier_name','invoice_date','due_date','description','category_id','job_costing_id','amount_type','gst_treatment','gst_rate','gst_override','ex_gst','gst_amount','total_amount','payment_status','currency','is_split','business_use_percent','business_use_amount','private_use_amount','business_ex_gst','business_gst_amount','allocation_method','allocation_basis','allocation_notes','au_tax_classification','au_tax_snapshot'];
 elsif p_table='expense_lines' then allowed:=array['business_id','expense_id','description','category_id','job_costing_id','amount_type','gst_treatment','gst_rate','au_tax_classification','ex_gst','gst_amount','total_amount','sort_order'];
 else raise exception 'Unsupported recurring document';end if;
 select string_agg(format('%I',a),','),string_agg(format('x.%I',a),',') into cols,vals from unnest(allowed) a where p_data ? a and exists(select 1 from information_schema.columns c where c.table_schema='public' and c.table_name=p_table and c.column_name=a);
 execute format('insert into public.%I(%s) select %s from jsonb_populate_record(null::public.%I,$1) x returning id',p_table,cols,vals,p_table) into result using p_data;
 return result;
end $$;
revoke all on function public.frindly_recurring_insert(text,jsonb) from public,anon,authenticated;
create function public.frindly_recurring_tax(b uuid,d date) returns jsonb language plpgsql security definer set search_path=public as $$
declare reg boolean;rate numeric;c text;begin
 select upper(coalesce(settings->>'country','NZ')) into c from businesses where id=b;
 select gst_registered into reg from gst_settings_history where business_id=b and upper(coalesce(jurisdiction,'NZ'))=c and effective_from<=d order by effective_from desc limit 1;
 if reg is null then select coalesce(gst_registered,c='NZ') into reg from financial_settings where business_id=b;end if;
 select numeric_value into rate from country_business_tax_rules where country_code=c and rule_type='gst' and rule_key='standard_rate_percent' and active and effective_from<=d and (effective_to is null or effective_to>=d) order by effective_from desc limit 1;
 if rate is null or reg is null then raise exception 'GST settings are unavailable for this occurrence';end if;
 return jsonb_build_object('country',c,'registered',reg,'rate',case when reg then rate else 0 end);
end $$;
revoke all on function public.frindly_recurring_tax(uuid,date) from public,anon,authenticated;
create function public.frindly_recurring_generate(p_kind text,p_rule uuid) returns jsonb language plpgsql security definer set search_path=public as $$
declare r jsonb;b uuid;d date;nxt date;oid uuid;doc uuid;number text;tpl jsonb;j jsonb;line jsonb;lines jsonb:='[]';tax jsonb;rate numeric;sub numeric;discount numeric;fee numeric;ex numeric;gst numeric;total numeric;pct numeric;amt numeric;count_n bigint;prefix text;tok uuid:=gen_random_uuid();mode text;occ recurring_document_occurrences;columns_text text;
begin
 if p_kind='invoice' then select to_jsonb(x) into r from recurring_rules x where id=p_rule and active and managed_v2 for update skip locked;
 elsif p_kind='expense' then select to_jsonb(x) into r from recurring_expense_rules x where id=p_rule and active and managed_v2 for update skip locked;else raise exception 'Invalid document kind';end if;
 if r is null then return null;end if;
 b:=(r->>'business_id')::uuid;d:=coalesce(r->>'next_invoice_date',r->>'next_date')::date;mode:=r->>'creation_mode';tpl:=r->'template';
 if mode not in('draft',case when p_kind='invoice' then 'send' else 'post' end) then raise exception 'Invalid recurring creation mode';end if;
 if d>(now() at time zone coalesce(r->>'time_zone','Pacific/Auckland'))::date then return null;end if;
 if (r->>'end_date') is not null and d>(r->>'end_date')::date then
  if p_kind='invoice' then update recurring_rules set active=false where id=p_rule;else update recurring_expense_rules set active=false where id=p_rule;end if;return null;
 end if;
 if exists(select 1 from businesses where id=b and status in('suspended','closed')) or v6187_subscription_read_only(b) then return null;end if;
 select * into occ from recurring_document_occurrences where kind=p_kind and rule_id=p_rule and occurrence_date=d for update;
 if occ.status='sending' and occ.claimed_at>now()-interval '15 minutes' then return null;end if;
 if occ.status in('sent','draft','posted') then return null;end if;
 if not found then
  insert into recurring_document_occurrences(business_id,kind,rule_id,occurrence_date,creation_mode) values(b,p_kind,p_rule,d,mode) returning * into occ;
 end if;oid:=occ.id;
 begin
  if occ.document_id is null then
   perform pg_advisory_xact_lock(hashtextextended(b::text||':recurring-number:'||p_kind,0));
   if p_kind='invoice' then
    if not exists(select 1 from invoices where id::text=r->>'source_invoice_id' and business_id=b) then raise exception 'Source invoice does not belong to this business';end if;
    if nullif(tpl->>'customer_id','') is not null and not exists(select 1 from customers where id=(tpl->>'customer_id')::uuid and business_id=b) then raise exception 'Customer does not belong to this business';end if;
   else
    if not exists(select 1 from expenses where id=(r->>'source_expense_id')::uuid and business_id=b) then raise exception 'Source expense does not belong to this business';end if;
   end if;
   tax:=frindly_recurring_tax(b,d);rate:=(tax->>'rate')::numeric;
   if p_kind='invoice' then
    select coalesce(nullif(regexp_replace(upper(settings->>'invoicePrefix'),'[^A-Z0-9]','','g'),''),'INV') into prefix from businesses where id=b;
    select coalesce(max((substring(invoice_number from length(prefix)+2))::bigint),0)+1 into count_n from invoices where business_id=b and invoice_number ~ ('^'||prefix||'-[0-9]{1,8}$');number:=prefix||'-'||lpad(count_n::text,4,'0');
    select coalesce(sum((x->>'qty')::numeric*(x->>'unit_price')::numeric),0) into sub from jsonb_array_elements(tpl->'items') x;
    if sub<=0 then raise exception 'Recurring invoice needs positive item amounts';end if;
    discount:=case when tpl->>'discount_type'='fixed' then least(sub,coalesce((tpl->>'discount_value')::numeric,0)) else sub*least(100,coalesce((tpl->>'discount_value')::numeric,0))/100 end;
    fee:=case when coalesce((tpl->'company_snapshot'->>'extraFeeEnabled')::boolean,false) then (sub-discount)*coalesce((tpl->'company_snapshot'->>'extraFeeRate')::numeric,0)/100 else 0 end;
    if tax->>'country'='AU' and tpl->>'au_tax_classification' is distinct from 'gst_taxable' then rate:=0;end if;
    gst:=round((sub-discount+fee)*rate/100,2);total:=round(sub-discount+fee+gst,2);
    j:=tpl||jsonb_build_object('id',gen_random_uuid(),'business_id',b,'invoice_number',number,'invoice_date',d,'due_date',d+(r->>'due_days')::integer,'subtotal',round(sub,2),'discount_amount',round(discount,2),'extra_fee',round(fee,2),'gst',gst,'total',total,'amount_paid',0,'balance_due',total,'recurring',false,'recurring_frequency',r->>'frequency');
    j:=jsonb_set(j,'{company_snapshot}',coalesce(tpl->'company_snapshot','{}')||jsonb_build_object('invoiceTax',jsonb_build_object('jurisdiction',tax->>'country','gstRegistered',tax->'registered','gstRate',rate)));
    doc:=frindly_recurring_insert('invoices',j);
    if mode='send' then perform frindly_recurring_issue_invoice(doc,b);end if;
   else
    insert into expense_number_counters(business_id,last_number) values(b,1) on conflict(business_id) do update set last_number=expense_number_counters.last_number+1 returning last_number into count_n;number:='EXP-'||lpad(count_n::text,4,'0');
    ex:=0;gst:=0;total:=0;
    if coalesce((tpl->>'is_split')::boolean,false) then
     for line in select value from jsonb_array_elements(tpl->'lines') loop
      amt:=(line->>'total_amount')::numeric;
      if line->>'gst_treatment' in('gst','standard_gst') then fee:=round(amt-amt/(1+rate/100),2);else fee:=0;end if;
      line:=line||jsonb_build_object('business_id',b,'gst_rate',case when fee>0 then rate else 0 end,'gst_amount',fee,'ex_gst',amt-fee,'total_amount',amt);
      ex:=ex+amt-fee;gst:=gst+fee;total:=total+amt;lines:=lines||jsonb_build_array(line);
     end loop;
    else
     amt:=coalesce((tpl->>'recurring_amount')::numeric,case when tpl->>'amount_type'='exclusive' then (tpl->>'ex_gst')::numeric else (tpl->>'total_amount')::numeric end);
     if tpl->>'gst_treatment' not in('gst','standard_gst') then rate:=0;end if;
     if coalesce((tpl->>'gst_override')::boolean,false) then
      if tpl->>'amount_type'='exclusive' then ex:=amt;gst:=round(amt*coalesce((tpl->>'gst_amount')::numeric,0)/nullif((tpl->>'ex_gst')::numeric,0),2);total:=ex+gst;
      else total:=amt;gst:=round(amt*coalesce((tpl->>'gst_amount')::numeric,0)/nullif((tpl->>'total_amount')::numeric,0),2);ex:=total-gst;end if;
     elsif tpl->>'amount_type'='exclusive' then ex:=amt;gst:=round(ex*rate/100,2);total:=ex+gst;else total:=amt;gst:=round(total-total/(1+rate/100),2);ex:=total-gst;end if;
    end if;
    if total<=0 or nullif(tpl->>'supplier_id','') is null then raise exception 'Recurring expense needs a supplier and positive amount';end if;
    pct:=case when tpl->>'allocation_method'='business_amount' then least(total,coalesce((tpl->>'business_use_amount')::numeric,total))/total else coalesce((tpl->>'business_use_percent')::numeric,100)/100 end;
    j:=tpl||jsonb_build_object('id',gen_random_uuid(),'business_id',b,'expense_number',number,'invoice_date',d,'due_date',d+(r->>'due_days')::integer,'payment_status','draft','ex_gst',ex,'gst_amount',gst,'total_amount',total,'gst_rate',rate,'gst_override',coalesce((tpl->>'gst_override')::boolean,false),'business_use_percent',round(pct*100,2),'business_ex_gst',round(ex*pct,2),'business_gst_amount',round(gst*pct,2),'business_use_amount',round(ex*pct,2)+round(gst*pct,2),'private_use_amount',total-round(ex*pct,2)-round(gst*pct,2));
    doc:=frindly_recurring_insert('expenses',j);
    for line in select value from jsonb_array_elements(lines) loop perform frindly_recurring_insert('expense_lines',line||jsonb_build_object('expense_id',doc));end loop;
    if mode='post' then update expenses set payment_status='unpaid',lifecycle_state='draft' where id=doc and business_id=b;perform frindly_post_recorded_expense_journal_v1(doc);end if;
   end if;
   update recurring_document_occurrences set document_id=doc,document_number=number where id=oid;
  else doc:=occ.document_id;number:=occ.document_number;end if;
  if mode='send' then
   update recurring_document_occurrences set status='sending',claim_token=tok,claimed_at=now(),attempts=attempts+1,last_error=null where id=oid;
   return jsonb_build_object('id',oid,'token',tok,'business_id',b,'document_id',doc,'document_number',number,'kind',p_kind);
  end if;
  update recurring_document_occurrences set status=case when mode='post' then 'posted' else 'draft' end,last_error=null where id=oid;
  nxt:=frindly_recurring_next(d,r->>'frequency',coalesce((r->>'anchor_day')::integer,extract(day from d)::integer));
  if p_kind='invoice' then update recurring_rules set next_invoice_date=nxt,active=(end_date is null or nxt<=end_date),last_error=null,updated_at=now() where id=p_rule;
  else update recurring_expense_rules set next_date=nxt,active=(end_date is null or nxt<=end_date),last_error=null,updated_at=now() where id=p_rule;end if;
  return jsonb_build_object('id',oid,'document_id',doc,'kind',p_kind,'status',case when mode='post' then 'posted' else 'draft' end);
 exception when others then
  update recurring_document_occurrences set status='failed',last_error=sqlerrm,attempts=attempts+1 where id=oid;
  if p_kind='invoice' then update recurring_rules set active=false,last_error=sqlerrm where id=p_rule;else update recurring_expense_rules set active=false,last_error=sqlerrm where id=p_rule;end if;
  return jsonb_build_object('id',oid,'status','failed');
 end;
end $$;
revoke all on function public.frindly_recurring_generate(text,uuid) from public,anon,authenticated;
grant execute on function public.frindly_recurring_generate(text,uuid) to service_role;
create function public.frindly_recurring_finish(p_id uuid,p_token uuid,p_provider text default null,p_error text default null) returns void language plpgsql security definer set search_path=public as $$
declare o recurring_document_occurrences;r recurring_rules;nxt date;begin
 select * into o from recurring_document_occurrences where id=p_id and claim_token=p_token and status='sending' for update;
 if not found then raise exception 'Occurrence claim expired';end if;
 select * into r from recurring_rules where id=o.rule_id and business_id=o.business_id for update;
 update recurring_document_occurrences set status=case when p_error is null then 'sent' else 'failed' end,provider_id=p_provider,last_error=p_error where id=o.id;
 if p_error is not null then update recurring_rules set active=false,last_error=p_error where id=r.id;return;end if;
 nxt:=frindly_recurring_next(o.occurrence_date,r.frequency,coalesce(r.anchor_day,extract(day from o.occurrence_date)::integer));
 update recurring_rules set next_invoice_date=nxt,active=active and (end_date is null or nxt<=end_date),last_error=null,updated_at=now() where id=r.id;
end $$;
revoke all on function public.frindly_recurring_finish(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.frindly_recurring_finish(uuid,uuid,text,text) to service_role;
-- Move existing invoice rules to the server, preserving draft-only behaviour.
update recurring_rules r set managed_v2=true,creation_mode='draft',anchor_day=extract(day from r.next_invoice_date),due_days=greatest(0,coalesce(i.due_date-i.invoice_date,3)),template=to_jsonb(i)||r.template from invoices i where i.id::text=r.source_invoice_id and i.business_id=r.business_id and not r.managed_v2;
create function public.frindly_recurring_due() returns table(kind text,rule_id uuid) language sql security definer set search_path=public as $$
 select 'invoice',r.id from recurring_rules r where r.active and r.managed_v2 and r.next_invoice_date<=(now() at time zone r.time_zone)::date
 union all select 'expense',r.id from recurring_expense_rules r where r.active and r.managed_v2 and r.next_date<=(now() at time zone r.time_zone)::date limit 30
$$;
revoke all on function public.frindly_recurring_due() from public,anon,authenticated;
grant execute on function public.frindly_recurring_due() to service_role;
create function public.frindly_recurring_email_ready(p_id uuid,p_token uuid) returns boolean language sql security definer set search_path=public as $$
 select exists(select 1 from recurring_document_occurrences o join recurring_rules r on r.id=o.rule_id and r.business_id=o.business_id where o.id=p_id and o.claim_token=p_token and o.status='sending' and r.active and r.creation_mode='send' and not v6187_subscription_read_only(r.business_id) and not exists(select 1 from businesses b where b.id=r.business_id and b.status in('suspended','closed')) and (r.end_date is null or o.occurrence_date<=r.end_date))
$$;
revoke all on function public.frindly_recurring_email_ready(uuid,uuid) from public,anon,authenticated;
grant execute on function public.frindly_recurring_email_ready(uuid,uuid) to service_role;
create function public.frindly_dispatch_recurring_documents() returns bigint language plpgsql security definer set search_path='' as $$
declare secret text;endpoint text;begin
 select decrypted_secret into secret from vault.decrypted_secrets where name='frindly_payday_reminder_worker_secret';
 select replace(decrypted_secret,'payday-reminder-worker','recurring-document-worker') into endpoint from vault.decrypted_secrets where name='frindly_payday_reminder_worker_url';
 if secret is null or endpoint is null then raise exception 'Recurring worker is not configured';end if;
 return net.http_post(url:=endpoint,headers:=jsonb_build_object('content-type','application/json','x-frindly-worker-secret',secret),body:='{}'::jsonb);
end $$;
revoke all on function public.frindly_dispatch_recurring_documents() from public,anon,authenticated;
alter table public.recurring_document_occurrences add column email_payload jsonb;
