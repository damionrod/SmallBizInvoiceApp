-- Run in a transaction after the migration; every generated document is rolled back.
begin;
set local statement_timeout='10s';
do $$
declare b uuid;inv invoices;e expenses;r uuid:=gen_random_uuid();x jsonb;y jsonb;n bigint;today date:=(now() at time zone 'Pacific/Auckland')::date;
begin
 select i.* into inv from invoices i join businesses z on z.id=i.business_id where i.total>0 and i.items<>'[]'::jsonb and z.status not in('suspended','closed') and not v6187_subscription_read_only(i.business_id) order by i.created_at desc limit 1;
 if inv.id is null then raise exception 'No invoice fixture';end if;b:=inv.business_id;
 insert into recurring_rules(id,business_id,source_invoice_id,frequency,next_invoice_date,template,active,managed_v2,anchor_day,end_date) values(r,b,inv.id::text,'monthly',today,to_jsonb(inv),true,true,extract(day from today),today);
 x:=frindly_recurring_generate('invoice',r);
 if x->>'status' is distinct from 'draft' then raise exception 'Invoice generation failed: %; %',x,(select last_error from recurring_rules where id=r);end if;
 if not exists(select 1 from invoices where id=(x->>'document_id')::uuid and lifecycle_state='draft' and amount_paid=0) then raise exception 'Invoice must remain unpaid draft';end if;
 y:=frindly_recurring_generate('invoice',r);
 if y is not null then raise exception 'Duplicate or end-date generation';end if;
 if (select count(*) from recurring_document_occurrences where rule_id=r)<>1 then raise exception 'Duplicate occurrence';end if;
 -- Auto-send issues the same protected invoice and retains it across email retries.
 delete from recurring_rules where id=r;
 r:=gen_random_uuid();
 insert into recurring_rules(id,business_id,source_invoice_id,frequency,next_invoice_date,template,active,managed_v2,anchor_day,creation_mode) values(r,b,inv.id::text,'monthly',today,to_jsonb(inv),true,true,extract(day from today),'send');
 x:=frindly_recurring_generate('invoice',r);
 if x->>'token' is null then raise exception 'Auto-send did not claim: %; %',x,(select last_error from recurring_rules where id=r);end if;
 if not exists(select 1 from invoices where id=(x->>'document_id')::uuid and lifecycle_state='issued') then raise exception 'Auto-send must issue invoice';end if;
 if frindly_recurring_generate('invoice',r) is not null then raise exception 'Overlapping worker claim';end if;
 perform frindly_recurring_finish((x->>'id')::uuid,(x->>'token')::uuid,null,'test email failure');
 update recurring_rules set active=true,last_error=null where id=r;
 y:=frindly_recurring_generate('invoice',r);
 if y->>'document_id' is distinct from x->>'document_id' then raise exception 'Email retry created a second invoice';end if;
 perform frindly_recurring_finish((y->>'id')::uuid,(y->>'token')::uuid,'test-provider-id',null);
 if exists(select 1 from recurring_rules where id=r and next_invoice_date<=today) then raise exception 'Successful send did not advance schedule';end if;
 delete from recurring_rules where id=r;
 select * into e from expenses where business_id=b and lifecycle_state='recorded' and total_amount>0 and supplier_id is not null and not is_split and not archived order by created_at desc limit 1;
 if e.id is null then raise exception 'No expense fixture';end if;r:=gen_random_uuid();
 insert into recurring_expense_rules(id,business_id,source_expense_id,supplier_id,category_id,frequency,next_date,template,active,managed_v2,anchor_day,creation_mode,end_date) values(r,b,e.id,e.supplier_id,e.category_id,'monthly',today,to_jsonb(e),true,true,extract(day from today),'post',today);
 x:=frindly_recurring_generate('expense',r);
 if x->>'status' is distinct from 'posted' then raise exception 'Expense generation failed: %; %',x,(select last_error from recurring_expense_rules where id=r);end if;
 if not exists(select 1 from expenses where id=(x->>'document_id')::uuid and lifecycle_state='recorded' and payment_status='unpaid' and supplier_reference is null) then raise exception 'Expense must be recorded unpaid without old supplier reference';end if;
 if exists(select 1 from expense_payments where expense_id=(x->>'document_id')::uuid) then raise exception 'Recurring posting must not create payments';end if;
 if not exists(select 1 from accounting_journals where source_type='expense' and source_id=(x->>'document_id')::uuid and status='posted') then raise exception 'Expense journal missing';end if;
 if frindly_recurring_next('2027-01-31','monthly',31)<>'2027-02-28'::date or frindly_recurring_next('2027-02-28','monthly',31)<>'2027-03-31'::date then raise exception 'Month anchor failed';end if;
 if has_function_privilege('authenticated','public.frindly_recurring_generate(text,uuid)','EXECUTE') or has_function_privilege('anon','public.frindly_save_recurring(text,uuid,jsonb,uuid)','EXECUTE') then raise exception 'Worker or write RPC exposed';end if;
 raise notice 'PASS: draft invoice, duplicate prevention, inclusive end date, unpaid expense posting, no payment/reference copying, existing journal engine and month-end anchor';
delete from recurring_rules where id=r;
end $$;
do $$
declare u uuid;b uuid;src uuid;foreign_src uuid;r uuid;opts jsonb;t jsonb;original jsonb;
begin
 select p.id,i.business_id,i.id,to_jsonb(i) into u,b,src,original from profiles p join business_memberships m on m.user_id=p.id and m.business_id=coalesce(p.active_business_id,p.business_id) and m.status='active' and m.role='owner' join invoices i on i.business_id=m.business_id where i.total>0 and not v6187_subscription_read_only(i.business_id) order by i.created_at desc limit 1;
 if src is null then raise exception 'No owner source fixture';end if;
 select id into foreign_src from invoices where business_id<>b limit 1;
 perform set_config('request.jwt.claim.sub',u::text,true);
 opts:=jsonb_build_object('frequency','monthly','next_date','2027-02-28','due_days',3,'creation_mode','draft','anchor_day',31);
 r:=frindly_save_recurring('invoice',src,opts,null);
 if not exists(select 1 from recurring_rules where id=r and business_id=b and anchor_day=31 and managed_v2) then raise exception 'Schedule save failed';end if;
 perform frindly_recurring_action('invoice',r,'pause');
 if exists(select 1 from recurring_rules where id=r and active) then raise exception 'Pause failed';end if;
 perform frindly_recurring_action('invoice',r,'resume');
 if not exists(select 1 from recurring_rules where id=r and active) then raise exception 'Resume failed';end if;
 perform frindly_save_recurring('invoice',src,opts||jsonb_build_object('customer_email','future@example.test'),r);
 if (select to_jsonb(i) from invoices i where id=src) is distinct from original then raise exception 'Schedule edit changed source document';end if;
 if foreign_src is not null then
  begin perform frindly_save_recurring('invoice',foreign_src,opts,null);raise exception 'Cross-business source was accepted';exception when raise_exception then if sqlerrm<>'Source document not found' then raise;end if;end;
 end if;
 begin perform frindly_save_recurring('invoice',src,opts||jsonb_build_object('end_date','2027-02-01'),r);raise exception 'Invalid end date accepted';exception when raise_exception then if sqlerrm<>'Check frequency, dates, due terms and creation mode' then raise;end if;end;
 perform set_config('request.jwt.claim.sub','',true);
end $$;
select 'PASS: draft, auto-issue, email retry identity, overlap exclusion, posting, end dates and worker access controls' as result;
rollback;
