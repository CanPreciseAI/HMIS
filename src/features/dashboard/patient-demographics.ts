/**
 * The patient details every clinical and billing document carries. The block
 * is shared by invoices, prescriptions and laboratory reports so a patient's
 * paperwork always shows the same identifiers in the same order.
 */
export type PatientDemographics = {
  name: string;
  gender: string | null;
  dateOfBirth: string | null;
  age: number | null;
  address: string | null;
  ethnicity: string | null;
  hospitalNumber: string | null;
  healthNumber: string | null;
};

export function patientAge(dateOfBirth: string | null): number | null {
  if (!dateOfBirth) return null;
  const born = new Date(dateOfBirth);
  if (Number.isNaN(born.getTime())) return null;
  const now = new Date();
  let years = now.getFullYear() - born.getFullYear();
  const beforeBirthday =
    now.getMonth() < born.getMonth() ||
    (now.getMonth() === born.getMonth() && now.getDate() < born.getDate());
  if (beforeBirthday) years -= 1;
  return years < 0 ? null : years;
}

/** Dates on documents are written DD/MM/YYYY. */
export function formatDemographicsDate(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${day}/${month}/${date.getFullYear()}`;
}

export function buildPatientDemographics(patient: {
  name: string;
  gender?: string | null;
  dateOfBirth?: string | null;
  address?: string | null;
  ethnicity?: string | null;
  hospitalNumber?: string | null;
  healthNumber?: string | null;
}): PatientDemographics {
  return {
    name: patient.name,
    gender: patient.gender ?? null,
    dateOfBirth: patient.dateOfBirth ?? null,
    age: patientAge(patient.dateOfBirth ?? null),
    address: patient.address ?? null,
    ethnicity: patient.ethnicity ?? null,
    hospitalNumber: patient.hospitalNumber ?? null,
    healthNumber: patient.healthNumber ?? null,
  };
}
