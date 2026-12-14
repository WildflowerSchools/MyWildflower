// Enrollment moved (Matt, Dec 14 2026): students, re-enrollment and admissions are in Families; family tuition and
// next year's projected class are in Finance, Tuition; the enrollment forms set-up is in School settings. Old links
// (and their ?tab=) land in the new place. Each child's record stays at /school/:id/enrollment/:childId.
export default function EnrollmentMoved() {
  return null;
}

const WHERE = {
  reenrollments: (s) => `/school/${s}/families?tab=students`,
  admissions: (s) => `/school/${s}/families?tab=admissions`,
  projected: (s) => `/school/${s}/finance/tuition?view=projected`,
  tuition: (s) => `/school/${s}/finance/tuition?view=families`,
  setup: (s) => `/school/${s}/families?tab=settings`,
};

export async function getServerSideProps({ params, query }) {
  const s = encodeURIComponent(params.schoolId);
  const to = (WHERE[query.tab] || WHERE.reenrollments)(s);
  return { redirect: { destination: to, permanent: false } };
}
