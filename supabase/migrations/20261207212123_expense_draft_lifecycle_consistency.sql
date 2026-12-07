-- Run after the existing lifecycle trigger; preserve authorization and posting logic.
create or replace function public.frindly_expense_draft_consistency_guard_v1()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.lifecycle_version is not null and new.payment_status = 'draft'
     and new.lifecycle_state is distinct from 'draft' then
    raise exception using errcode = '23514',
      message = 'A recorded expense cannot be saved as a draft. Use the recorded expense payment or correction workflow.';
  end if;
  return new;
end;
$$;
revoke all on function public.frindly_expense_draft_consistency_guard_v1() from public, anon, authenticated;
create trigger zz_frindly_expense_draft_consistency_guard_v1
before insert or update on public.expenses
for each row execute function public.frindly_expense_draft_consistency_guard_v1();
