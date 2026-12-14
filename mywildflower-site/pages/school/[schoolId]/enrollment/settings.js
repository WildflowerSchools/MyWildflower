// Enrollment settings moved to School settings (/school/:id/settings), with the choice of admissions system.
export default function EnrollmentSettingsMoved() {
  return null;
}

export async function getServerSideProps({ params }) {
  return { redirect: { destination: `/school/${encodeURIComponent(params.schoolId)}/families?tab=settings`, permanent: false } };
}
