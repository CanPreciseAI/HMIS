import {
  formatDemographicsDate,
  type PatientDemographics,
} from "./patient-demographics";

function fieldRows(demographics: PatientDemographics) {
  const age = demographics.age;
  return [
    { label: "Patient name", value: demographics.name },
    { label: "Gender", value: demographics.gender },
    {
      label: "Date of birth (DD/MM/YYYY)",
      value: formatDemographicsDate(demographics.dateOfBirth),
    },
    { label: "Age", value: age === null ? null : `${age} years` },
    { label: "Address", value: demographics.address },
    { label: "Ethnicity", value: demographics.ethnicity },
    {
      label: "Hospital identification number",
      value: demographics.hospitalNumber,
    },
    {
      label: "Health identification number",
      value: demographics.healthNumber,
    },
  ];
}

export function PatientDemographicsBlock({
  demographics,
  showHeading = true,
}: {
  demographics: PatientDemographics;
  showHeading?: boolean;
}) {
  return (
    <section className="border-b border-border py-4">
      {showHeading ? (
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Patient demographics
        </p>
      ) : null}
      <dl className="mt-2 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {fieldRows(demographics).map((row) => (
          <div key={row.label} className="min-w-0">
            <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">
              {row.label}
            </dt>
            <dd className="mt-0.5 break-words font-medium text-foreground">
              {row.value?.trim() ? row.value : "Not recorded"}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
