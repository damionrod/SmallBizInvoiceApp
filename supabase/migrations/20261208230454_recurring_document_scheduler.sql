-- Recurring snapshots survive deletion of an editable source draft.
alter table public.recurring_expense_rules drop constraint recurring_expense_rules_source_expense_id_fkey;
alter table public.recurring_expense_rules add constraint recurring_expense_rules_source_expense_id_fkey foreign key(source_expense_id) references public.expenses(id) on delete set null;
create or replace function public.frindly_save_recurring(p_kind text,p_source uuid,p_options jsonb,p_rule uuid default null) returns uuid language plpgsql security definer set search_path=public as $$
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
 -- Editing a schedule changes its snapshot, never the original financial document.
 if p_rule is not null then
  if p_kind='invoice' then select template into t from recurring_rules where id=r;else select template into t from recurring_expense_rules where id=r;end if;
 end if;
 if t is null then raise exception 'Source document not found';end if;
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
create or replace function public.frindly_recurring_generate(p_kind text,p_rule uuid) returns jsonb language plpgsql security definer set search_path=public as $$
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
    if tpl->>'business_id' is distinct from b::text or exists(select 1 from invoices where id::text=r->>'source_invoice_id' and business_id<>b) then raise exception 'Source invoice does not belong to this business';end if;
    if nullif(tpl->>'customer_id','') is not null and not exists(select 1 from customers where id=(tpl->>'customer_id')::uuid and business_id=b) then raise exception 'Customer does not belong to this business';end if;
   else
    if tpl->>'business_id' is distinct from b::text or exists(select 1 from expenses where id=(r->>'source_expense_id')::uuid and business_id<>b) then raise exception 'Source expense does not belong to this business';end if;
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
-- The dispatcher is secret-authenticated and performs no browser startup work.
select cron.schedule('frindly-recurring-documents','*/15 * * * *',$$select public.frindly_dispatch_recurring_documents();$$);
