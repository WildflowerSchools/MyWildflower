// Gifts received moved to its own Fundraising page (Matt, Dec 14 2026); old links land there with their year and plan.
export default function OldFundraising() { return null; }

export async function getServerSideProps({ params, query }) {
  const q = new URLSearchParams();
  for (const k of ["year", "version"]) if (typeof query[k] === "string") q.set(k, query[k]);
  const rest = q.toString();
  return { redirect: { destination: `/school/${encodeURIComponent(params.schoolId)}/fundraising${rest ? `?${rest}` : ""}`, permanent: false } };
}
