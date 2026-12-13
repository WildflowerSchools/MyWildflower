// The old Resources page listed the links attached to checklist and journey steps. The Library now holds them, with a
// Stage filter that starts at the school's stage, and each step shows its Library items, so this address opens the
// Library.
export default function Resources() { return null; }

export async function getServerSideProps() {
  return { redirect: { destination: "/library", permanent: false } };
}
