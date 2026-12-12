// Edit one of the reader's own resources (they wrote it, shared it, or steward it), with the same editor
// staff use. Retire takes it off the map; it can be put back from My resources.
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import ResourceEditor from "@components/library/ResourceEditor";
import { libraryApi, ownerApi } from "@lib/library";

const search = (q) => libraryApi.search(q).then((r) => r.results);

const EditMine = () => {
  const { ready } = useLibraryAccess();
  const router = useRouter();
  const { id } = router.query;
  return (
    <LibraryPage heading="Edit your resource" search={false} crumbs={[{ label: "My resources", href: "/library/mine" }, { label: "Edit" }]}>
      <ResourceEditor
        id={id}
        ready={ready}
        api={ownerApi}
        owner
        search={search}
        remove={{
          label: "Retire",
          confirm: "Take this resource off the map? You can put it back from My resources.",
          run: () => libraryApi.mine(id, "retire", { retired: true }),
          after: () => router.push("/library/mine"),
        }}
      />
    </LibraryPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default EditMine;
