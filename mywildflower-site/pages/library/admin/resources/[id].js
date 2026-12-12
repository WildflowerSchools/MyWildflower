// Staff: edit a Library-held resource (one added here, shared by a teacher leader, or imported from
// Connected). Curation (Essential, Staff pick, pins, hide) is on the Curation page.
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import StaffPage from "@components/library/StaffPage";
import { useLibraryAccess } from "@components/library/LibraryPage";
import ResourceEditor from "@components/library/ResourceEditor";
import { staffApi } from "@lib/libraryStaff";

const api = {
  get: (p) => staffApi.get(`/native${p}`),
  post: (p, b) => staffApi.post(`/native${p}`, b),
  patch: (p, b) => staffApi.patch(`/native${p}`, b),
};

const EditResource = () => {
  const { ready } = useLibraryAccess();
  const router = useRouter();
  const { id } = router.query;
  return (
    <StaffPage section="curation" crumbs={[{ label: "Curation", href: "/library/admin/curation" }, { label: "Edit resource" }]}>
      <ResourceEditor
        id={id}
        ready={ready}
        api={api}
        remove={{
          label: "Remove",
          confirm: "Remove this resource from the Library? The Google file is not touched.",
          run: () => staffApi.del(`/native/${id}`),
          after: () => router.push("/library/admin/curation"),
        }}
      />
    </StaffPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default EditResource;
