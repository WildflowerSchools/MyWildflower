// Wisdom opens on its Documents tab (the old "Start here" page was retired; its "My resources" and
// "Bookmarks" cards are at the foot of Documents).
export async function getServerSideProps({ query }) {
  const q = new URLSearchParams(Object.entries(query || {}).filter(([, v]) => typeof v === "string")).toString();
  return { redirect: { destination: `/library/map${q ? `?${q}` : ""}`, permanent: false } };
}

export default function WisdomHome() {
  return null;
}
