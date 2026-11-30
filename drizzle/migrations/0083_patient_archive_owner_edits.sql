-- Patients may correct or withdraw the records they archived themselves.
-- Hospital-provided entries stay read-only for them: the policies below only
-- match provided_by = 'patient' and a verified portal link to that patient.

grant update, delete on public.patient_hospital_records to authenticated;

drop policy if exists "Patient archive records updatable" on public.patient_hospital_records;
create policy "Patient archive records updatable"
  on public.patient_hospital_records for update to authenticated
  using (
    provided_by = 'patient'
    and exists (
      select 1
      from public.patient_portal_access access
      where access.patient_id = patient_hospital_records.patient_id
        and access.user_id = auth.uid()
        and access.status in ('verified', 'active')
    )
  )
  with check (
    provided_by = 'patient'
    and exists (
      select 1
      from public.patient_portal_access access
      where access.patient_id = patient_hospital_records.patient_id
        and access.user_id = auth.uid()
        and access.status in ('verified', 'active')
    )
  );

drop policy if exists "Patient archive records deletable" on public.patient_hospital_records;
create policy "Patient archive records deletable"
  on public.patient_hospital_records for delete to authenticated
  using (
    provided_by = 'patient'
    and exists (
      select 1
      from public.patient_portal_access access
      where access.patient_id = patient_hospital_records.patient_id
        and access.user_id = auth.uid()
        and access.status in ('verified', 'active')
    )
  );

-- The attached PDF belongs to the record, not to whoever uploaded the file:
-- seeded patient records were uploaded by a records desk, and a patient still
-- needs to be able to clean them up. Deleting the file while the row exists is
-- what makes this policy evaluate; the client removes the file first.
drop policy if exists "Patient archive files removable" on storage.objects;
create policy "Patient archive files removable"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'patient-health-records'
    and exists (
      select 1
      from public.patient_hospital_records record
      where record.file_path = name
        and record.provided_by = 'patient'
        and exists (
          select 1
          from public.patient_portal_access access
          where access.patient_id = record.patient_id
            and access.user_id = auth.uid()
            and access.status in ('verified', 'active')
        )
    )
  );
