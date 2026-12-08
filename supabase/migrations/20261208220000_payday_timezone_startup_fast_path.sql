-- Avoid enumerating the timezone catalogue during every account-startup seed.
-- Pacific/Auckland is the existing, known-valid default. Preserve catalogue
-- validation for other newly selected zones and the enabled/date requirement.
create or replace function public.frindly_validate_payday_preferences()
returns trigger language plpgsql set search_path='' as $$
declare validate_zone boolean := true;
begin
 if tg_op='UPDATE' then
  validate_zone := new.payday_reminder_timezone is distinct from old.payday_reminder_timezone;
 end if;
 if validate_zone and new.payday_reminder_timezone is distinct from 'Pacific/Auckland' then
  if not exists(select 1 from pg_catalog.pg_timezone_names where name=new.payday_reminder_timezone) then
   raise exception 'Choose a valid reminder time zone';
  end if;
 end if;
 if new.payday_reminder_enabled and new.payday_reminder_next_date is null then
  raise exception 'Set the next payday before enabling reminder emails';
 end if;
 return new;
end $$;
