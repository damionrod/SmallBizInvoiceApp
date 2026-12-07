-- Validate time zones even while disabled so an invalid saved zone cannot interrupt the scheduler.
create or replace function public.frindly_validate_payday_preferences() returns trigger language plpgsql set search_path='' as $$
begin
 if not exists(select 1 from pg_catalog.pg_timezone_names where name=new.payday_reminder_timezone) then raise exception 'Choose a valid reminder time zone';end if;
 if new.payday_reminder_enabled and new.payday_reminder_next_date is null then raise exception 'Set the next payday before enabling reminder emails';end if;
 return new;
end $$;
