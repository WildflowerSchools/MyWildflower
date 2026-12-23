// Staff review, one page: newly shared materials first (waiting for a decision), then items flagged as dated,
// then the review list of every published resource, the longest unreviewed first.
import { Stack, Divider } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Typography } from "@ui";
import StaffPage from "@components/library/StaffPage";
import SharedPanel from "@components/library/review/SharedPanel";
import DatedPanel from "@components/library/review/DatedPanel";
import ReviewListPanel from "@components/library/review/ReviewListPanel";

function Section({ id, title, blurb, children }) {
  return (
    <Stack spacing={1.5} id={id} sx={{ scrollMarginTop: 80 }}>
      <Stack spacing={0.5}>
        <Typography variant="h4" bold>
          {title}
        </Typography>
        <Typography variant="bodySmall" lightened>
          {blurb}
        </Typography>
      </Stack>
      {children}
    </Stack>
  );
}

const Review = () => (
  <StaffPage section="review" title="Review" blurb="Everything waiting on staff, newest needs first: materials people shared, items flagged as dated, then every published resource, the longest unreviewed first.">
    <Section id="shared" title="Newly shared" blurb="Materials teacher leaders shared from Share your materials. Publish one on the map, or decline it with a note. Documents a board shared with the network are here too: they are already up.">
      <SharedPanel />
    </Section>
    <Divider />
    <Section
      id="dated"
      title="Flagged as dated"
      blurb="Items the classifier flagged as dated after a re-index. Nothing is hidden until a person decides. Keep leaves it as is. Label as dated keeps it searchable with a year label and drops it from Start here and Most used. Hide removes it from readers' views (staff still see it)."
    >
      <DatedPanel />
    </Section>
    <Divider />
    <Section
      id="list"
      title="Review list"
      blurb="Every published resource, the longest unreviewed first. Open one, fix what needs fixing, then mark it reviewed. Where the author has left Wildflower, choose a steward: the page then reads “Originally created by …; stewarded by …”. A reader's flag stays on a resource until it is marked reviewed."
    >
      <ReviewListPanel />
    </Section>
  </StaffPage>
);

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Review;
