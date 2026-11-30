-- Records a patient carries from a hospital that treated them earlier: a
-- discharge summary, an old report or a prescription the patient uploaded.
--
-- Access follows the patient's CURRENT hospital, not the hospital that issued
-- the record: `can_access_patient_health` grants the patient, the staff of the
-- tenant on `patients.tenant_id` and platform administrators. When a patient
-- moves to another hospital the archive follows them, the new hospital can read
-- it, and staff of the previous hospital lose access.
--
-- The hospital name is stored as a snapshot so the patient, who is not a tenant
-- member, can always see which hospital the record came from.

create table if not exists public.patient_hospital_records (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete cascade,
  hospital_tenant_id uuid references public.tenants(id) on delete set null,
  hospital_name text not null,
  record_type text not null default 'other'
    check (
      record_type in (
        'discharge_summary',
        'diagnosis',
        'lab_report',
        'imaging',
        'prescription',
        'admission',
        'vaccination',
        'other'
      )
    ),
  title text not null,
  summary text,
  recorded_on date,
  provided_by text not null default 'hospital'
    check (provided_by in ('patient', 'hospital')),
  file_path text,
  file_name text,
  mime_type text,
  file_size bigint,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists patient_hospital_records_patient_idx
  on public.patient_hospital_records (patient_id, recorded_on desc);
create index if not exists patient_hospital_records_tenant_idx
  on public.patient_hospital_records (hospital_tenant_id);

drop trigger if exists set_updated_at on public.patient_hospital_records;
create trigger set_updated_at before update on public.patient_hospital_records
  for each row execute function public.set_updated_at();

alter table public.patient_hospital_records enable row level security;

drop policy if exists "Hospital records readable" on public.patient_hospital_records;
create policy "Hospital records readable"
  on public.patient_hospital_records for select to authenticated
  using (public.can_access_patient_health(patient_id));

drop policy if exists "Hospital records insertable" on public.patient_hospital_records;
create policy "Hospital records insertable"
  on public.patient_hospital_records for insert to authenticated
  with check (
    public.can_access_patient_health(patient_id)
    and (
      (
        provided_by = 'patient'
        and exists (
          select 1
          from public.patient_portal_access access
          where access.patient_id = patient_hospital_records.patient_id
            and access.user_id = auth.uid()
            and access.status in ('verified', 'active')
        )
      )
      or (
        provided_by = 'hospital'
        and public.is_tenant_member(
          (
            select patient.tenant_id
            from public.patients patient
            where patient.id = patient_hospital_records.patient_id
          )
        )
      )
    )
  );

revoke all on public.patient_hospital_records from public, anon;
grant select, insert on public.patient_hospital_records to authenticated;
grant all on public.patient_hospital_records to service_role;
