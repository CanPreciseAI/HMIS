-- Laboratory reports are clinical documents for the doctor who ordered the
-- test. Other clinicians in the same hospital must not be able to read them,
-- even though they can read the surrounding orders. Laboratory technicians keep
-- read access for their work queue; tenant/platform admins retain oversight.

drop policy if exists "Tenant members can read lab_results" on public.lab_results;

create policy "Ordering doctors and laboratory staff read lab_results"
  on public.lab_results for select to authenticated
  using (
    public.is_platform_admin()
    or public.is_tenant_admin(tenant_id)
    or exists (
      select 1
      from public.lab_order_items item
      join public.lab_orders orders on orders.id = item.lab_order_id
      join public.employees employee on employee.id = orders.ordered_by
      where item.id = lab_results.lab_order_item_id
        and employee.user_id = auth.uid()
        and employee.employment_status = 'active'
    )
    or exists (
      select 1
      from public.employees employee
      where employee.user_id = auth.uid()
        and employee.tenant_id = lab_results.tenant_id
        and employee.employment_status = 'active'
        and public.is_lab_technician_employee(employee.id)
    )
  );
