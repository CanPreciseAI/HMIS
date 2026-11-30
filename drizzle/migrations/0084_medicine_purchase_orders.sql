-- Medicine procurement: every medicine request sent to a supplier becomes a
-- purchase order, the supplier raises the invoice when it dispatches the
-- medicines, and the hospital administrator can pay that invoice.
--
-- The generic procurement tables already exist (purchase_orders,
-- vendor_invoices, vendor_payments) but were wired to inventory items only.
-- These changes link them to medicine orders and let a purchase-order line
-- carry a medicine instead of an inventory item.

alter table public.purchase_orders
  add column if not exists medicine_order_id uuid
    references public.medicine_vendor_orders(id) on delete set null;

create unique index if not exists purchase_orders_medicine_order_idx
  on public.purchase_orders (medicine_order_id)
  where medicine_order_id is not null;

alter table public.purchase_order_items
  alter column item_id drop not null,
  add column if not exists medicine_id uuid
    references public.medicine_catalog(id) on delete restrict;

alter table public.purchase_order_items
  drop constraint if exists purchase_order_items_item_or_medicine_check;
alter table public.purchase_order_items
  add constraint purchase_order_items_item_or_medicine_check
  check (item_id is not null or medicine_id is not null);

create index if not exists purchase_order_items_medicine_id_idx
  on public.purchase_order_items (medicine_id);

alter table public.vendor_invoices
  add column if not exists medicine_order_id uuid
    references public.medicine_vendor_orders(id) on delete set null;

create unique index if not exists vendor_invoices_medicine_order_idx
  on public.vendor_invoices (medicine_order_id)
  where medicine_order_id is not null;

alter table public.vendor_invoice_items
  alter column po_item_id drop not null,
  alter column goods_receipt_item_id drop not null,
  add column if not exists medicine_id uuid
    references public.medicine_catalog(id) on delete restrict;

-- Vendor order keeps the commercial side of the medicine purchase.
alter table public.medicine_vendor_orders
  add column if not exists unit_price numeric(19,4) not null default 0
    check (unit_price >= 0),
  add column if not exists total_amount numeric(19,4) not null default 0
    check (total_amount >= 0),
  add column if not exists purchase_order_id uuid
    references public.purchase_orders(id) on delete set null,
  add column if not exists vendor_invoice_id uuid
    references public.vendor_invoices(id) on delete set null;

create index if not exists medicine_vendor_orders_purchase_order_idx
  on public.medicine_vendor_orders (purchase_order_id);
create index if not exists medicine_vendor_orders_vendor_invoice_idx
  on public.medicine_vendor_orders (vendor_invoice_id);

-- Vendors may read the lines of the purchase orders placed with them.
drop policy if exists "Vendors read their purchase order items"
  on public.purchase_order_items;
create policy "Vendors read their purchase order items"
  on public.purchase_order_items for select to authenticated
  using (
    exists (
      select 1
      from public.purchase_orders purchase_order
      join public.vendors vendor on vendor.id = purchase_order.vendor_id
      where purchase_order.id = purchase_order_items.purchase_order_id
        and vendor.user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- Sending a medicine request to a supplier now raises its purchase order
-- ---------------------------------------------------------------------------

drop function if exists public.send_medicine_request_to_vendor(uuid, uuid);

create or replace function public.send_medicine_request_to_vendor(
  _request_id uuid,
  _vendor_id uuid,
  _unit_price numeric default 0
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  req public.medicine_requests%rowtype;
  supplier public.vendors%rowtype;
  order_id uuid;
  po_id uuid;
  po_number text;
  price numeric := greatest(coalesce(_unit_price, 0), 0);
  total numeric;
begin
  select * into req
  from public.medicine_requests
  where id = _request_id
  for update;

  if not found then
    raise exception 'Medicine request not found';
  end if;

  if not (public.is_platform_admin() or public.is_tenant_admin(req.tenant_id)) then
    raise exception 'Only hospital administrators can approve medicine requests';
  end if;

  if req.status not in ('pending', 'approved') then
    raise exception 'Only pending or approved requests can be sent to a vendor';
  end if;

  if exists (
    select 1 from public.medicine_vendor_orders where request_id = req.id
  ) then
    raise exception 'This request has already been sent to a vendor';
  end if;

  select * into supplier
  from public.vendors
  where id = _vendor_id and tenant_id = req.tenant_id;

  if not found then
    raise exception 'Vendor not found for this hospital';
  end if;
  if supplier.status <> 'active' then
    raise exception 'This vendor is inactive';
  end if;

  total := req.quantity * price;

  insert into public.medicine_vendor_orders (
    tenant_id,
    facility_id,
    request_id,
    vendor_id,
    medicine_id,
    quantity,
    status,
    sent_by,
    unit_price,
    total_amount
  ) values (
    req.tenant_id,
    req.facility_id,
    req.id,
    supplier.id,
    req.medicine_id,
    req.quantity,
    'sent',
    auth.uid(),
    price,
    total
  ) returning id into order_id;

  po_number := 'PO-' || to_char(now(), 'YYYYMMDD') || '-' ||
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  insert into public.purchase_orders (
    tenant_id,
    facility_id,
    vendor_id,
    po_number,
    total_amount,
    status,
    medicine_order_id
  ) values (
    req.tenant_id,
    req.facility_id,
    supplier.id,
    po_number,
    total,
    'approved',
    order_id
  ) returning id into po_id;

  insert into public.purchase_order_items (
    purchase_order_id,
    medicine_id,
    quantity,
    unit_price
  ) values (
    po_id,
    req.medicine_id,
    req.quantity,
    price
  );

  update public.medicine_vendor_orders
  set purchase_order_id = po_id
  where id = order_id;

  update public.medicine_requests
  set status = 'approved',
      reviewed_by = coalesce(reviewed_by, auth.uid()),
      reviewed_at = coalesce(reviewed_at, now()),
      updated_at = now()
  where id = req.id;

  return order_id;
end;
$$;

revoke all on function public.send_medicine_request_to_vendor(uuid, uuid, numeric) from public;
grant execute on function public.send_medicine_request_to_vendor(uuid, uuid, numeric) to authenticated;
grant execute on function public.send_medicine_request_to_vendor(uuid, uuid, numeric) to service_role;

-- ---------------------------------------------------------------------------
-- Dispatching supplies the price and raises the supplier's invoice
-- ---------------------------------------------------------------------------

drop function if exists public.vendor_dispatch_medicine_order(uuid, text);

create or replace function public.vendor_dispatch_medicine_order(
  _order_id uuid,
  _note text default null,
  _unit_price numeric default null,
  _invoice_number text default null
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.medicine_vendor_orders%rowtype;
  v_stock numeric;
  v_price numeric;
  v_total numeric;
  v_invoice_id uuid;
  v_invoice_number text;
  v_po_item_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in to update this order';
  end if;

  select * into v_order
  from public.medicine_vendor_orders
  where id = _order_id
  for update;

  if not found then
    raise exception 'Medicine order not found';
  end if;

  if not exists (
    select 1 from public.vendors vendor
    where vendor.id = v_order.vendor_id and vendor.user_id = auth.uid()
  ) then
    raise exception 'Only this supplier can dispatch its orders';
  end if;

  if v_order.status <> 'sent' then
    raise exception 'Only orders awaiting dispatch can be marked dispatched';
  end if;

  v_price := coalesce(_unit_price, v_order.unit_price, 0);
  if v_price <= 0 then
    raise exception 'Enter the unit price for this medicine before dispatching';
  end if;
  v_total := v_order.quantity * v_price;

  select quantity_available into v_stock
  from public.vendor_medicine_inventory
  where vendor_id = v_order.vendor_id
    and medicine_id = v_order.medicine_id
  for update;

  if found then
    if v_stock < v_order.quantity then
      raise exception 'Only % units of this medicine are recorded in your inventory', v_stock;
    end if;
    update public.vendor_medicine_inventory
    set quantity_available = quantity_available - v_order.quantity
    where vendor_id = v_order.vendor_id
      and medicine_id = v_order.medicine_id;
  end if;

  -- Keep the purchase order in step with the price the supplier charges.
  if v_order.purchase_order_id is not null then
    update public.purchase_order_items
    set unit_price = v_price
    where purchase_order_id = v_order.purchase_order_id
      and medicine_id = v_order.medicine_id
    returning id into v_po_item_id;

    update public.purchase_orders
    set total_amount = v_total,
        status = 'approved'
    where id = v_order.purchase_order_id;
  end if;

  update public.medicine_vendor_orders
  set status = 'dispatched',
      dispatched_at = now(),
      dispatch_note = nullif(trim(_note), ''),
      unit_price = v_price,
      total_amount = v_total
  where id = v_order.id;

  if v_order.purchase_order_id is not null and v_order.vendor_invoice_id is null then
    v_invoice_number := coalesce(
      nullif(trim(_invoice_number), ''),
      'VINV-' || to_char(now(), 'YYYYMMDD') || '-' ||
        upper(substr(replace(v_order.id::text, '-', ''), 1, 6))
    );

    while exists (
      select 1 from public.vendor_invoices
      where vendor_id = v_order.vendor_id
        and invoice_number = v_invoice_number
    ) loop
      v_invoice_number := v_invoice_number || '-' ||
        upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4));
    end loop;

    insert into public.vendor_invoices (
      vendor_id,
      purchase_order_id,
      medicine_order_id,
      invoice_number,
      invoice_date,
      due_date,
      gross_amount,
      status
    ) values (
      v_order.vendor_id,
      v_order.purchase_order_id,
      v_order.id,
      v_invoice_number,
      current_date,
      current_date + 30,
      v_total,
      'received'
    ) returning id into v_invoice_id;

    insert into public.vendor_invoice_items (
      vendor_invoice_id,
      po_item_id,
      medicine_id,
      quantity,
      unit_price,
      line_total
    ) values (
      v_invoice_id,
      v_po_item_id,
      v_order.medicine_id,
      v_order.quantity,
      v_price,
      v_total
    );

    update public.medicine_vendor_orders
    set vendor_invoice_id = v_invoice_id
    where id = v_order.id;

    return v_invoice_id;
  end if;

  return v_order.vendor_invoice_id;
end;
$$;

revoke all on function public.vendor_dispatch_medicine_order(uuid, text, numeric, text) from public, anon;
grant execute on function public.vendor_dispatch_medicine_order(uuid, text, numeric, text) to authenticated;
grant execute on function public.vendor_dispatch_medicine_order(uuid, text, numeric, text) to service_role;

-- ---------------------------------------------------------------------------
-- Collection closes the purchase order
-- ---------------------------------------------------------------------------

create or replace function public.collect_medicine_vendor_order(
  _order_id uuid,
  _batch_number text default null,
  _expiry_date date default null,
  _location_id uuid default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.medicine_vendor_orders%rowtype;
  v_item_id uuid;
  v_factor numeric := 1;
  v_location_id uuid;
  v_batch_id uuid;
  v_batch_number text;
  v_quantity numeric;
begin
  if auth.uid() is null then
    raise exception 'Sign in to update this order';
  end if;

  select * into v_order
  from public.medicine_vendor_orders
  where id = _order_id
  for update;

  if not found then
    raise exception 'Medicine order not found';
  end if;

  if not (public.is_platform_admin() or public.is_tenant_admin(v_order.tenant_id)) then
    raise exception 'Only this hospital administrator can record the collection';
  end if;

  if v_order.status in ('collected', 'received') then
    return;
  end if;

  if v_order.status <> 'dispatched' then
    raise exception 'Only dispatched orders can be recorded as collected';
  end if;

  select mapping.item_id, mapping.conversion_factor
  into v_item_id, v_factor
  from public.medicine_inventory_map mapping
  join public.inventory_items item
    on item.id = mapping.item_id
    and item.tenant_id = v_order.tenant_id
    and item.status = 'active'
  where mapping.medicine_id = v_order.medicine_id
    and mapping.status = 'active'
  order by mapping.created_at
  limit 1;

  if v_item_id is null then
    raise exception 'Link this medicine to a hospital inventory item before collecting the order';
  end if;

  if _expiry_date is null then
    raise exception 'Enter the expiry date for the received batch';
  end if;
  if _expiry_date < current_date then
    raise exception 'The expiry date must be today or later';
  end if;

  v_quantity := v_order.quantity * coalesce(nullif(v_factor, 0), 1);

  if _location_id is not null then
    select location.id into v_location_id
    from public.inventory_locations location
    where location.id = _location_id
      and location.tenant_id = v_order.tenant_id
      and location.facility_id = v_order.facility_id
      and location.status = 'active';
    if v_location_id is null then
      raise exception 'Choose an active stock location for this hospital';
    end if;
  else
    select location.id into v_location_id
    from public.inventory_locations location
    where location.tenant_id = v_order.tenant_id
      and location.facility_id = v_order.facility_id
      and location.status = 'active'
    order by location.created_at
    limit 1;

    if v_location_id is null then
      insert into public.inventory_locations
        (tenant_id, facility_id, name, location_type, status)
      values
        (v_order.tenant_id, v_order.facility_id, 'Pharmacy', 'pharmacy', 'active')
      returning id into v_location_id;
    end if;
  end if;

  v_batch_number := coalesce(
    nullif(trim(_batch_number), ''),
    'VND-' || substr(replace(v_order.id::text, '-', ''), 1, 10)
  );

  select batch.id into v_batch_id
  from public.stock_batches batch
  where batch.tenant_id = v_order.tenant_id
    and batch.facility_id = v_order.facility_id
    and batch.item_id = v_item_id
    and batch.batch_number = v_batch_number
  for update;

  if v_batch_id is null then
    insert into public.stock_batches
      (tenant_id, facility_id, item_id, batch_number, expiry_date, received_quantity)
    values
      (v_order.tenant_id, v_order.facility_id, v_item_id, v_batch_number, _expiry_date, v_quantity)
    returning id into v_batch_id;
  else
    update public.stock_batches
    set received_quantity = received_quantity + v_quantity,
        expiry_date = _expiry_date
    where id = v_batch_id;
  end if;

  insert into public.inventory_balances
    (item_id, location_id, batch_id, quantity_on_hand, quantity_reserved)
  values
    (v_item_id, v_location_id, v_batch_id, v_quantity, 0)
  on conflict (item_id, location_id, batch_id)
  do update set quantity_on_hand = public.inventory_balances.quantity_on_hand + excluded.quantity_on_hand;

  insert into public.stock_movements
    (item_id, batch_id, location_id, movement_type, quantity, reference_type, reference_id)
  values
    (v_item_id, v_batch_id, v_location_id, 'receipt', v_quantity,
     'medicine_vendor_order', v_order.id);

  update public.medicine_vendor_orders
  set status = 'collected',
      collected_at = now(),
      collected_by = auth.uid()
  where id = v_order.id;

  if v_order.purchase_order_id is not null then
    -- A settled order stays closed; receiving stock must not reopen it.
    update public.purchase_orders
    set status = 'received'
    where id = v_order.purchase_order_id
      and status <> 'closed';
  end if;

  update public.medicine_requests
  set status = 'fulfilled',
      reviewed_by = coalesce(reviewed_by, auth.uid()),
      reviewed_at = coalesce(reviewed_at, now()),
      updated_at = now()
  where id = v_order.request_id
    and status <> 'fulfilled';
end;
$$;

revoke all on function public.collect_medicine_vendor_order(uuid, text, date, uuid) from public, anon;
grant execute on function public.collect_medicine_vendor_order(uuid, text, date, uuid) to authenticated;
grant execute on function public.collect_medicine_vendor_order(uuid, text, date, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Paying a supplier invoice
-- ---------------------------------------------------------------------------

create or replace function public.pay_vendor_invoice(
  _invoice_id uuid,
  _method text default 'bank_transfer',
  _payment_reference text default null
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invoice public.vendor_invoices%rowtype;
  v_paid numeric;
  v_amount numeric;
  v_reference text;
  v_payment_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in to pay this invoice';
  end if;

  select * into v_invoice
  from public.vendor_invoices
  where id = _invoice_id
  for update;

  if not found then
    raise exception 'Vendor invoice not found';
  end if;

  if not (
    public.is_platform_admin()
    or public.is_tenant_admin(
      (select tenant_id from public.vendors where id = v_invoice.vendor_id)
    )
  ) then
    raise exception 'Only this hospital administrator can pay the invoice';
  end if;

  if v_invoice.status not in ('received', 'matched', 'approved') then
    raise exception 'This invoice is not open for payment';
  end if;

  select coalesce(sum(allocation.allocated_amount), 0)
  into v_paid
  from public.vendor_payment_allocations allocation
  where allocation.vendor_invoice_id = v_invoice.id;

  v_amount := v_invoice.gross_amount - v_paid;
  if v_amount <= 0 then
    update public.vendor_invoices set status = 'paid' where id = v_invoice.id;
    return null;
  end if;

  v_reference := coalesce(
    nullif(trim(_payment_reference), ''),
    'PAY-' || to_char(now(), 'YYYYMMDD') || '-' ||
      upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))
  );

  while exists (
    select 1 from public.vendor_payments
    where vendor_id = v_invoice.vendor_id
      and payment_reference = v_reference
  ) loop
    v_reference := v_reference || '-' ||
      upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4));
  end loop;

  insert into public.vendor_payments (
    vendor_id,
    payment_reference,
    amount,
    method,
    status,
    paid_at
  ) values (
    v_invoice.vendor_id,
    v_reference,
    v_amount,
    coalesce(nullif(trim(_method), ''), 'bank_transfer'),
    'paid',
    now()
  ) returning id into v_payment_id;

  insert into public.vendor_payment_allocations (
    vendor_payment_id,
    vendor_invoice_id,
    allocated_amount
  ) values (
    v_payment_id,
    v_invoice.id,
    v_amount
  );

  update public.vendor_invoices
  set status = 'paid'
  where id = v_invoice.id;

  -- The purchase order is settled once its invoice is paid.
  update public.purchase_orders
  set status = 'closed'
  where id = v_invoice.purchase_order_id
    and status in ('approved', 'partially_received', 'received');

  return v_payment_id;
end;
$$;

revoke all on function public.pay_vendor_invoice(uuid, text, text) from public, anon;
grant execute on function public.pay_vendor_invoice(uuid, text, text) to authenticated;
grant execute on function public.pay_vendor_invoice(uuid, text, text) to service_role;
