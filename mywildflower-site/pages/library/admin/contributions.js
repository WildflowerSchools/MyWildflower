// Moved: this queue is now a section of the staff Review page.
export async function getServerSideProps() {
  return { redirect: { destination: "/library/admin/review#shared", permanent: false } };
}

export default function Moved() {
  return null;
}
