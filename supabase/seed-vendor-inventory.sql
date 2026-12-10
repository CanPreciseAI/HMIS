-- Stock the medicine supplier's own inventory so its portal shows the
-- medicines it holds. City Pharma is the supplier account used by the demo
-- vendor login. Re-running the file only refreshes the quantities.
insert into public.vendor_medicine_inventory
  (vendor_id, medicine_id, quantity_available, unit)
select vendor.id, stock.medicine_id, stock.quantity, stock.unit
from public.vendors vendor
cross join (
  values
    ('e7bdb704-8b09-4406-b69c-5016f067f120'::uuid, 900::numeric, 'tablets'),   -- Amlodipine 5 mg
    ('1aa6b306-1ad2-4fb8-85ac-64469656fa2b'::uuid, 640::numeric, 'capsules'),  -- Amoxicillin 500 mg
    ('8acdf0f4-e398-4e8b-96a4-6e1b4cfb8be4'::uuid, 420::numeric, 'tablets'),   -- Amoxicillin/clavulanate 625 mg
    ('a0678cbc-4614-4fed-925f-13d56f486453'::uuid, 180::numeric, 'tablets'),   -- Artemether/Lumefantrine 20/120 mg
    ('705d2521-4f07-4277-858b-e1d9af3c3c3a'::uuid, 1200::numeric, 'tablets'),  -- Ascorbic acid 500 mg
    ('63ea24bf-3f49-4eeb-8a99-a9472ca946bb'::uuid, 750::numeric, 'tablets'),   -- Atorvastatin 10 mg
    ('ac0d8546-17f0-40fc-b1d9-b7c92ea62f4e'::uuid, 260::numeric, 'tablets'),   -- Azithromycin 500 mg
    ('4916f792-5401-42c8-acba-555d4013dd9a'::uuid, 90::numeric, 'vials'),      -- Ceftriaxone 1 g
    ('0976d107-b1de-4ccb-a38a-41166522f241'::uuid, 800::numeric, 'tablets'),   -- Cetirizine 10 mg
    ('1917fdf1-fffc-4c25-8e91-12136ef4d33d'::uuid, 520::numeric, 'tablets'),   -- Ciprofloxacin 500 mg
    ('6070cdce-27c1-4d8e-8dd9-90646a5609f3'::uuid, 140::numeric, 'vials'),     -- Dexamethasone 4 mg
    ('7f681e2e-ab51-4bbb-ae22-f00a5af8c658'::uuid, 460::numeric, 'tablets'),   -- Diclofenac 50 mg
    ('b53b5761-c678-46fa-b56d-1ce947c3d604'::uuid, 380::numeric, 'capsules'),  -- Doxycycline 100 mg
    ('7203f2fc-5546-4ddc-945c-422bffb2cb8e'::uuid, 1000::numeric, 'tablets'),  -- Ferrous sulphate 200 mg
    ('c1a30060-47e5-40d4-80d1-f50b76f8dac0'::uuid, 1000::numeric, 'tablets'),  -- Folic acid 5 mg
    ('025e77c3-7d98-4694-b10e-faa26855ea8d'::uuid, 560::numeric, 'tablets'),   -- Furosemide 40 mg
    ('1f0a2859-884f-4d60-aaa1-f6d036ee24a9'::uuid, 75::numeric, 'vials'),      -- Hydrocortisone 100 mg
    ('7f53b232-3b7c-4827-a10c-e1dd4c87ae6f'::uuid, 700::numeric, 'tablets'),   -- Ibuprofen 400 mg
    ('fd6e672a-d099-4e23-9caf-3c8e3952cfc9'::uuid, 60::numeric, 'vials'),      -- Insulin (Mixtard 30/70)
    ('6acb5ea5-7353-4a64-88c8-a57c376a45a0'::uuid, 640::numeric, 'tablets'),   -- Losartan 50 mg
    ('b2476bd1-1548-4a4a-a5ba-26b394b3dcb6'::uuid, 900::numeric, 'tablets'),   -- Metformin 500 mg
    ('61e5432c-7ea5-4a08-861d-09b2a53df08b'::uuid, 430::numeric, 'tablets'),   -- Metronidazole 400 mg
    ('80e20be4-b45e-4a02-9d59-c96108406f9c'::uuid, 620::numeric, 'capsules'),  -- Omeprazole 20 mg
    ('7ba6acc3-51b1-4aab-9106-4412d32f8d89'::uuid, 340::numeric, 'tablets'),   -- Ondansetron 4 mg
    ('541e2198-d11d-4c04-8acb-a1817c0a48ed'::uuid, 240::numeric, 'sachets'),   -- Oral rehydration salts
    ('927e7f11-032f-4e97-8cfc-915d91cbdac1'::uuid, 590::numeric, 'tablets'),   -- Pantoprazole 40 mg
    ('35bcae6d-08c7-4245-8285-7831d32e2f00'::uuid, 1500::numeric, 'tablets'),  -- Paracetamol 500 mg
    ('c99f2a23-036b-4f61-8e8f-572da3f3bb81'::uuid, 480::numeric, 'tablets'),   -- Prednisolone 5 mg
    ('08c759f7-db38-4d71-b328-9eff4c9b733d'::uuid, 160::numeric, 'bottles'),   -- Ringer's lactate 500 mL
    ('1636b0de-9164-46cc-a22d-e3cc48c9b081'::uuid, 55::numeric, 'inhalers'),   -- Salbutamol 100 mcg
    ('baebf42b-5982-4164-b501-2ef9b0944c6d'::uuid, 200::numeric, 'bottles'),   -- Sodium chloride 0.9% 500 mL
    ('dcfc5c54-113d-4943-9073-fda2b9f33123'::uuid, 210::numeric, 'capsules')   -- Tramadol 50 mg
) as stock (medicine_id, quantity, unit)
where vendor.name = 'City Pharma'
on conflict (vendor_id, medicine_id) do update
  set quantity_available = excluded.quantity_available,
      unit = excluded.unit,
      notes = excluded.notes,
      updated_at = now();
