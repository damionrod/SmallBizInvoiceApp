-- Reminder preferences are independent of timesheets, payroll runs and payments.
alter table public.payroll_settings add column payday_reminder_enabled boolean not null default false,
 add column payday_reminder_next_date date,
 add column payday_reminder_timezone text not null default 'Pacific/Auckland';
create function public.frindly_next_reminder_payday(anchor date,frequency text,on_date date) returns date
language plpgsql immutable set search_path='' as $$
declare step int; months int; candidate date; first_day date;
begin
 if anchor is null or on_date is null then return null;end if;
 if anchor>=on_date then return anchor;end if;
 step:=case frequency when 'weekly' then 7 when 'fortnightly' then 14 when 'four-weekly' then 28 end;
 if step is not null then return anchor+(((on_date-anchor+step-1)/step)*step);end if;
 if frequency<>'monthly' then return null;end if;
 months:=(extract(year from on_date)::int-extract(year from anchor)::int)*12+extract(month from on_date)::int-extract(month from anchor)::int;
 first_day:=(date_trunc('month',anchor)+make_interval(months=>months))::date;
 candidate:=first_day+least(extract(day from anchor)::int,extract(day from (first_day+interval '1 month - 1 day'))::int)-1;
 if candidate<on_date then
  first_day:=(first_day+interval '1 month')::date;
  candidate:=first_day+least(extract(day from anchor)::int,extract(day from (first_day+interval '1 month - 1 day'))::int)-1;
 end if;
 return candidate;
end $$;
revoke all on function public.frindly_next_reminder_payday(date,text,date) from public,anon;
grant execute on function public.frindly_next_reminder_payday(date,text,date) to authenticated,service_role;
create function public.frindly_validate_payday_preferences() returns trigger language plpgsql set search_path='' as $$
begin
 if new.payday_reminder_enabled then
  if new.payday_reminder_next_date is null then raise exception 'Set the next payday before enabling reminder emails';end if;
  if not exists(select 1 from pg_catalog.pg_timezone_names where name=new.payday_reminder_timezone) then raise exception 'Choose a valid reminder time zone';end if;
 end if;
 return new;
end $$;
revoke all on function public.frindly_validate_payday_preferences() from public,anon,authenticated;
create trigger frindly_validate_payday_preferences before insert or update on public.payroll_settings for each row execute function public.frindly_validate_payday_preferences();
create table public.payday_reminder_jobs(
 id uuid primary key default gen_random_uuid(),business_id uuid not null references public.businesses(id),pay_date date not null,
 recipient text not null,business_name text not null,time_zone text not null,
 status text not null default 'pending' check(status in ('pending','sending','sent','failed','cancelled')),
 attempts int not null default 0,claim_token uuid,claimed_at timestamptz,provider_message_id text,last_error text,sent_at timestamptz,
 created_at timestamptz not null default now(),unique(business_id,pay_date)
);
alter table public.payday_reminder_jobs enable row level security;
revoke all on public.payday_reminder_jobs from public,anon,authenticated;
grant all on public.payday_reminder_jobs to service_role;
create function public.frindly_claim_payday_reminders(p_now timestamptz default now(),p_limit int default 50)
returns setof public.payday_reminder_jobs language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('frindly-payday-reminders',0));
 insert into public.payday_reminder_jobs(business_id,pay_date,recipient,business_name,time_zone)
 select b.id,(p_now at time zone s.payday_reminder_timezone)::date+1,btrim(b.settings->>'email'),b.name,s.payday_reminder_timezone
 from public.payroll_settings s join public.businesses b on b.id=s.business_id
 where s.payday_reminder_enabled and b.status='active'
 and b.settings->>'email' ~ '^[^[:space:]@<>]+@[^[:space:]@<>]+\.[^[:space:]@<>]+$'
 and (p_now at time zone s.payday_reminder_timezone)::time>=time '09:00'
 and public.frindly_next_reminder_payday(s.payday_reminder_next_date,s.default_pay_frequency,(p_now at time zone s.payday_reminder_timezone)::date)=(p_now at time zone s.payday_reminder_timezone)::date+1
 on conflict(business_id,pay_date) do nothing;
 return query update public.payday_reminder_jobs j set status='sending',attempts=j.attempts+1,claim_token=gen_random_uuid(),claimed_at=p_now,last_error=null
 where j.id in(select x.id from public.payday_reminder_jobs x join public.payroll_settings s on s.business_id=x.business_id
 join public.businesses b on b.id=x.business_id
 where s.payday_reminder_enabled and b.status='active' and btrim(b.settings->>'email')=x.recipient
 and x.pay_date=(p_now at time zone s.payday_reminder_timezone)::date+1
 and (p_now at time zone s.payday_reminder_timezone)::time>=time '09:00'
 and public.frindly_next_reminder_payday(s.payday_reminder_next_date,s.default_pay_frequency,(p_now at time zone s.payday_reminder_timezone)::date)=x.pay_date
 and x.status in ('pending','failed','sending') and x.attempts<5 and (x.claimed_at is null or x.claimed_at<p_now-interval '15 minutes')
 order by x.created_at limit greatest(1,least(p_limit,50)) for update of x skip locked)
 returning j.*;
end $$;
create function public.frindly_payday_job_is_due(p_id uuid,p_token uuid,p_now timestamptz default now()) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.payday_reminder_jobs j join public.payroll_settings s on s.business_id=j.business_id join public.businesses b on b.id=j.business_id
 where j.id=p_id and j.claim_token=p_token and j.status='sending' and s.payday_reminder_enabled and b.status='active'
 and btrim(b.settings->>'email')=j.recipient and j.time_zone=s.payday_reminder_timezone
 and j.pay_date=(p_now at time zone s.payday_reminder_timezone)::date+1
 and public.frindly_next_reminder_payday(s.payday_reminder_next_date,s.default_pay_frequency,(p_now at time zone s.payday_reminder_timezone)::date)=j.pay_date)
$$;
create function public.frindly_finish_payday_reminder(p_id uuid,p_token uuid,p_provider_id text default null,p_error text default null) returns void
language sql security definer set search_path='' as $$
 update public.payday_reminder_jobs set status=case when p_provider_id is not null then 'sent' when p_error='cancelled' then 'cancelled' else 'failed' end,
 provider_message_id=p_provider_id,last_error=left(p_error,300),sent_at=case when p_provider_id is not null then now() end
 where id=p_id and claim_token=p_token and status='sending'
$$;
create function public.frindly_payday_worker_authorized(p_secret text) returns boolean language sql stable security definer set search_path='' as $$
 select length(p_secret)=64 and exists(select 1 from vault.decrypted_secrets where name='frindly_payday_reminder_worker_secret' and decrypted_secret=p_secret)
$$;
create function public.frindly_dispatch_payday_reminders() returns bigint language plpgsql security definer set search_path='' as $$
declare secret text;endpoint text;
begin
 select decrypted_secret into secret from vault.decrypted_secrets where name='frindly_payday_reminder_worker_secret';
 select decrypted_secret into endpoint from vault.decrypted_secrets where name='frindly_payday_reminder_worker_url';
 if secret is null or endpoint is null then raise exception 'Payday reminder worker is not configured';end if;
 return net.http_post(url:=endpoint,headers:=jsonb_build_object('content-type','application/json','x-frindly-worker-secret',secret),body:='{}'::jsonb);
end $$;
revoke all on function public.frindly_claim_payday_reminders(timestamptz,int),public.frindly_payday_job_is_due(uuid,uuid,timestamptz),public.frindly_finish_payday_reminder(uuid,uuid,text,text),public.frindly_payday_worker_authorized(text),public.frindly_dispatch_payday_reminders() from public,anon,authenticated;
grant execute on function public.frindly_claim_payday_reminders(timestamptz,int),public.frindly_payday_job_is_due(uuid,uuid,timestamptz),public.frindly_finish_payday_reminder(uuid,uuid,text,text),public.frindly_payday_worker_authorized(text),public.frindly_dispatch_payday_reminders() to service_role;
