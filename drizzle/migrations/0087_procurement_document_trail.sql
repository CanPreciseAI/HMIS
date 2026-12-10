-- Document trail for medicine procurement.
--
-- Every medicine order carries a purchase order the hospital sends when it
-- places the order, and a supplier invoice the vendor sends once the medicines
-- are on their way or collected. Older orders that predate the purchase-order
-- wiring are given their documents here.
alter table public.purchase_orders
  add column if not exists sent_at timestamptz default now();

alter table public.vendor_invoices
  add column if not exists sent_at timestamptz;

-- Existing purchase orders were sent when their order was placed.
update public.purchase_orders po
set sent_at = orders.sent_at
from public.medicine_vendor_orders orders
where orders.purchase_order_id = po.id
  and po.sent_at is null;

-- ---------------------------------------------------------------------------
-- Give every existing medicine order its purchase order and invoice
-- ---------------------------------------------------------------------------

do $$
declare
  v_order record;
  v_po_id uuid;
  v_po_item_id uuid;
  v_invoice_id uuid;
  v_po_number text;
  v_invoice_number text;
  v_status text;
  v_sent timestamptz;
begin
  for v_order in
    select *
    from public.medicine_vendor_orders
    where purchase_order_id is null
       or vendor_invoice_id is null
    order by sent_at
  loop
    if v_order.purchase_order_id is null then
      v_po_number := 'PO-' ||
        to_char(coalesce(v_order.sent_at, now()), 'YYYYMMDD') || '-' ||
        upper(substr(replace(v_order.id::text, '-', ''), 1, 6));

      while exists (
        select 1 from public.purchase_orders where po_number = v_po_number
      ) loop
        v_po_number := v_po_number || '-' ||
          upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4));
      end loop;

      v_status := case
        when v_order.status in ('collected', 'received') then 'received'
        else 'approved'
      end;

      insert into public.purchase_orders (
        tenant_id,
        facility_id,
        vendor_id,
        po_number,
        total_amount,
        status,
        medicine_order_id,
        sent_at
      ) values (
        v_order.tenant_id,
        v_order.facility_id,
        v_order.vendor_id,
        v_po_number,
        v_order.total_amount,
        v_status,
        v_order.id,
        coalesce(v_order.sent_at, now())
      ) returning id into v_po_id;

      insert into public.purchase_order_items (
        purchase_order_id,
        medicine_id,
        quantity,
        unit_price
      ) values (
        v_po_id,
        v_order.medicine_id,
        v_order.quantity,
        v_order.unit_price
      ) returning id into v_po_item_id;

      update public.medicine_vendor_orders
      set purchase_order_id = v_po_id
      where id = v_order.id;

      v_order.purchase_order_id := v_po_id;
    else
      select id into v_po_item_id
      from public.purchase_order_items
      where purchase_order_id = v_order.purchase_order_id
        and medicine_id = v_order.medicine_id
      limit 1;
    end if;

    if v_order.vendor_invoice_id is null then
      v_sent := coalesce(
        v_order.collected_at,
        v_order.dispatched_at,
        v_order.sent_at,
        now()
      );

      v_invoice_number := 'VINV-' ||
        to_char(v_sent, 'YYYYMMDD') || '-' ||
        upper(substr(replace(v_order.id::text, '-', ''), 1, 6));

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
        status,
        sent_at
      ) values (
        v_order.vendor_id,
        v_order.purchase_order_id,
        v_order.id,
        v_invoice_number,
        v_sent::date,
        (v_sent + interval '30 days')::date,
        v_order.total_amount,
        'received',
        v_sent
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
        v_order.unit_price,
        v_order.total_amount
      );

      update public.medicine_vendor_orders
      set vendor_invoice_id = v_invoice_id
      where id = v_order.id;
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Dispatching deducts the supplier's stock from the right table
-- ---------------------------------------------------------------------------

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
-- The supplier sends its invoice PDF after dispatch or collection
-- ---------------------------------------------------------------------------

create or replace function public.vendor_send_invoice(_order_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.medicine_vendor_orders%rowtype;
  v_price numeric;
  v_total numeric;
  v_invoice_id uuid;
  v_invoice_number text;
  v_po_item_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in to send this invoice';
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
    raise exception 'Only this supplier can send its invoice';
  end if;

  if v_order.status not in ('dispatched', 'collected', 'received') then
    raise exception 'Send the medicines first, then send the invoice';
  end if;

  if v_order.vendor_invoice_id is not null then
    update public.vendor_invoices
    set sent_at = coalesce(sent_at, now())
    where id = v_order.vendor_invoice_id;
    return v_order.vendor_invoice_id;
  end if;

  v_price := coalesce(v_order.unit_price, 0);
  v_total := v_order.quantity * v_price;

  v_invoice_number := 'VINV-' || to_char(now(), 'YYYYMMDD') || '-' ||
    upper(substr(replace(v_order.id::text, '-', ''), 1, 6));

  while exists (
    select 1 from public.vendor_invoices
    where vendor_id = v_order.vendor_id
      and invoice_number = v_invoice_number
  ) loop
    v_invoice_number := v_invoice_number || '-' ||
      upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4));
  end loop;

  select id into v_po_item_id
  from public.purchase_order_items
  where purchase_order_id = v_order.purchase_order_id
    and medicine_id = v_order.medicine_id
  limit 1;

  insert into public.vendor_invoices (
    vendor_id,
    purchase_order_id,
    medicine_order_id,
    invoice_number,
    invoice_date,
    due_date,
    gross_amount,
    status,
    sent_at
  ) values (
    v_order.vendor_id,
    v_order.purchase_order_id,
    v_order.id,
    v_invoice_number,
    current_date,
    current_date + 30,
    v_total,
    'received',
    now()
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
end;
$$;

revoke all on function public.vendor_send_invoice(uuid) from public, anon;
grant execute on function public.vendor_send_invoice(uuid) to authenticated;
grant execute on function public.vendor_send_invoice(uuid) to service_role;
