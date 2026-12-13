// The planning exercises moved to the school profile (Matt, Dec 13 2026); old links land there.
export default function Exercises() { return null; }

export async function getServerSideProps({ params }) {
  return { redirect: { destination: `/school/${encodeURIComponent(params.schoolId)}/profile`, permanent: false } };
}
