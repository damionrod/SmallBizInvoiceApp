CREATE OR REPLACE FUNCTION public.v6170c1_expense_lifecycle_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare controlled boolean := coalesce(current_setting('finlo.c1_controlled',true),'')='on';
begin
  if tg_op='INSERT' then
    new.lifecycle_version:=1;
    if new.payment_status='draft' then new.lifecycle_state:='draft'; new.recorded_at:=null; new.recorded_by:=null; new.financial_locked_at:=null;
    else new.lifecycle_state:='recorded'; new.recorded_at:=coalesce(new.created_at,now()); new.recorded_by:=auth.uid(); new.financial_locked_at:=now(); end if;
    new.voided_at:=null; new.voided_by:=null; new.void_reason:=null; return new;
  end if;
  if old.lifecycle_version is null then
    if not controlled and (new.lifecycle_version is distinct from old.lifecycle_version or new.lifecycle_state is distinct from old.lifecycle_state or new.financial_locked_at is distinct from old.financial_locked_at) then
      raise exception using errcode='P0001',message='This is a pre-C1 legacy expense. Its lifecycle cannot be manufactured from the browser.';
    end if; return new;
  end if;
  if old.lifecycle_state='draft' and new.payment_status<>'draft' and new.lifecycle_state='draft' then
    new.lifecycle_state:='recorded'; new.recorded_at:=now(); new.recorded_by:=auth.uid(); new.financial_locked_at:=now(); return new;
  end if;
  if not controlled and (new.lifecycle_version is distinct from old.lifecycle_version or new.lifecycle_state is distinct from old.lifecycle_state or new.recorded_at is distinct from old.recorded_at or new.recorded_by is distinct from old.recorded_by or new.financial_locked_at is distinct from old.financial_locked_at or new.voided_at is distinct from old.voided_at or new.voided_by is distinct from old.voided_by or new.void_reason is distinct from old.void_reason) then
    raise exception using errcode='P0001',message='Expense status changes are controlled by Frindly.';
  end if;
  if old.lifecycle_state in ('recorded','voided') and not public.frindly_expense_correction_is_authorized_v1(old,new) and (new.business_id is distinct from old.business_id or new.expense_number is distinct from old.expense_number or new.supplier_id is distinct from old.supplier_id or new.supplier_name is distinct from old.supplier_name or new.supplier_reference is distinct from old.supplier_reference or new.invoice_date is distinct from old.invoice_date or new.due_date is distinct from old.due_date or new.category_id is distinct from old.category_id or new.job_costing_id is distinct from old.job_costing_id or new.amount_type is distinct from old.amount_type or new.gst_treatment is distinct from old.gst_treatment or new.gst_rate is distinct from old.gst_rate or new.gst_override is distinct from old.gst_override or new.ex_gst is distinct from old.ex_gst or new.gst_amount is distinct from old.gst_amount or new.total_amount is distinct from old.total_amount or new.currency is distinct from old.currency or new.is_split is distinct from old.is_split or new.business_use_percent is distinct from old.business_use_percent or new.business_use_amount is distinct from old.business_use_amount or new.private_use_amount is distinct from old.private_use_amount or new.business_ex_gst is distinct from old.business_ex_gst or new.business_gst_amount is distinct from old.business_gst_amount or new.allocation_method is distinct from old.allocation_method or new.allocation_basis is distinct from old.allocation_basis) then
    raise exception using errcode='P0001',message='This expense is already part of your financial records. Use a correction, supplier credit or void instead of changing financial details.';
  end if;
  if old.lifecycle_state in ('recorded','voided') and to_jsonb(new) is distinct from to_jsonb(old) then
    insert into public.accounting_audit_log(business_id,entity_type,entity_id,action,details,created_by) values(old.business_id,'expense',old.id,'document_metadata_updated',jsonb_build_object('lifecycle_state',old.lifecycle_state),auth.uid());
  end if;
  return new;
end
$function$

