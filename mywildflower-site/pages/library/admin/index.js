// Staff home: straight to the shared-materials queue.
export async function getServerSideProps() {
  return { redirect: { destination: "/library/admin/overview", permanent: false } };
}
export default function StaffHome() {
  return null;
}
