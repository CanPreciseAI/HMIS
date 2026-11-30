-- Patients must be able to open the same invoice document reception prints.
-- The portal could read `invoices` and `payments`, but invoice line items and
-- payment allocations had no portal policy, so the bill appeared empty.

drop policy if exists "Portal users read linked invoice items"
  on public.invoice_items;
create policy "Portal users read linked invoice items"
  on public.invoice_items for select to authenticated
  using (
    exists (
      select 1
      from public.invoices invoice
      join public.patient_portal_access access
        on access.patient_id = invoice.patient_id
      where invoice.id = invoice_items.invoice_id
        and invoice.status in ('issued', 'partially_paid', 'paid')
        and access.user_id = auth.uid()
        and access.status in ('verified', 'active')
    )
  );

drop policy if exists "Portal users read own payment allocations"
  on public.payment_allocations;
create policy "Portal users read own payment allocations"
  on public.payment_allocations for select to authenticated
  using (
    exists (
      select 1
      from public.payments payment
      join public.patient_portal_access access
        on access.patient_id = payment.patient_id
      where payment.id = payment_allocations.payment_id
        and access.user_id = auth.uid()
        and access.status in ('verified', 'active')
    )
  );

-- The printed invoice is headed with the hospital name. Portal users are not
-- tenant members, so expose just that name through a narrow function.
create or replace function public.patient_hospital_name()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select tenant.name
  from public.patient_portal_access access
  join public.patients patient on patient.id = access.patient_id
  join public.tenants tenant on tenant.id = patient.tenant_id
  where access.user_id = auth.uid()
    and access.status in ('verified', 'active')
  order by access.created_at desc
  limit 1;
$$;

revoke all on function public.patient_hospital_name() from public, anon;
grant execute on function public.patient_hospital_name() to authenticated;
grant execute on function public.patient_hospital_name() to service_role;
