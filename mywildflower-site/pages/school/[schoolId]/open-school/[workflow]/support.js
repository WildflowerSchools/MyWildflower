// Support@ moved to /school/:schoolId/support (ask for help and follow your requests there).
export async function getServerSideProps({ params, locale }) {
  return {
    redirect: {
      destination: `${locale && locale !== "en" ? `/${locale}` : ""}/school/${params.schoolId}/support`,
      permanent: false,
    },
  };
}

export default function OldSupportPage() {
  return null;
}
