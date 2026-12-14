// Using Wisdom: a short guide to the parts of Wisdom, for teacher leaders and staff. Replaces the how-to posts
// that described the old Connected library.
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Stack, Box } from "@mui/material";
import { Card, Typography, Link } from "@ui";
import LibraryPage from "@components/library/LibraryPage";

const SECTIONS = [
  {
    id: "find",
    title: "Find what you need",
    body: [
      <>
        <Link href="/library/map">Documents</Link> lays out Wisdom by the jobs a school does (enrolling families, money,
        the board, your space and so on). Open a job to see its parts, and each part to see the guides, templates and
        examples for it. Choose your stage and region at the top to see what fits your school first.
      </>,
      <>
        The search box finds documents by what they say, not only their titles. When a search names a state rule, such
        as licensing ratios, Wisdom also shows the state card for it, kept up to date from Wildflower&apos;s state
        research.
      </>,
    ],
  },
  {
    id: "ask",
    title: "Ask a question",
    body: [
      <>
        On <Link href="/library/ask">Questions</Link>, ask in your own words. The answer is drawn from Wisdom&apos;s
        documents and links to the ones it used. Under it you get more documents on the topic and the people in the
        network who know it best. When Wisdom has nothing on your question, it says so, and staff see the question so
        they can fill the gap.
      </>,
    ],
  },
  {
    id: "experts",
    title: "Find people who know",
    body: [
      <>
        <Link href="/library/experts">Experts</Link> shows who in the network knows each topic: people who wrote
        documents on it, answered questions about it, look after resources on it, or said they have done it. Add your
        own topics there so others can find you.
      </>,
    ],
  },
  {
    id: "series",
    title: "Series and courses",
    body: [
      <>
        A series is a set of documents meant to be read in order. Each part shows where it sits and links to the parts
        before and after. A course is a series of series: its page lists every module with its lessons, and the last
        lesson of a module leads on to the next module.
      </>,
    ],
  },
  {
    id: "live",
    title: "Live documents and snapshots",
    body: [
      <>Under each document&apos;s title, Wisdom says what kind of copy it is.</>,
      <>
        <b>Live from Google Docs</b> (or Sheets or Slides) means Wisdom reads the Google file. Edits made there show up
        in Wisdom, usually within a day, and Wisdom keeps the earlier versions. The file&apos;s owner edits it in
        Google.
      </>,
      <>
        <b>Snapshot, kept in Wisdom</b> means the text was copied into Wisdom on the date shown and is edited here.
        Changes to the original do not flow in; staff see a notice when the original has changed so they can bring over
        what matters. <b>Written in Wisdom</b> means it was written here to begin with.
      </>,
      <>
        A <b>file</b> (a PDF, Word or PowerPoint file) is a copy as it was when it was added. To change it, share the
        new version.
      </>,
    ],
  },
  {
    id: "share",
    title: "Share your own materials",
    body: [
      <>
        On <Link href="/library/share">Share your materials</Link>, share a Google Doc, Sheet or Slides link, or upload
        a file. A Google link is best: Foundation staff look it over, may copy it into the Wisdom Drive so it stays
        available, and place it on the map. You can see how your shared materials are doing under My resources.
      </>,
      <>
        <Link href="/library/materials">Get feedback on a draft</Link> reviews a draft you are working on (a family
        handbook, a tuition policy, a board document) against Wildflower&apos;s guidance for that kind of document.
      </>,
    ],
  },
  {
    id: "keep",
    title: "Bookmarks, ratings and flags",
    body: [
      <>
        Bookmark a document from its page to find it again under Bookmarks at the foot of Documents. Rate a document to
        tell others whether it helped, and flag it when something in it is wrong or out of date: the steward who looks
        after it sees the flag.
      </>,
    ],
  },
  {
    id: "claude",
    title: "Using Wisdom from Claude",
    body: [
      <>
        With the MyWildflower connector added to Claude, you can ask Claude a question and it answers from Wisdom, with
        links to the documents it used, and can review a draft against Wildflower&apos;s guidance. Claude only states
        Wildflower policies that Wisdom gives it.
      </>,
    ],
  },
];

export default function WisdomHelp() {
  return (
    <LibraryPage
      heading="Using Wisdom"
      intro="What each part of Wisdom is for, and how to get the most out of it."
      search={false}
      crumbs={[{ label: "Using Wisdom" }]}
    >
      <Card>
        <Stack component="nav" aria-label="On this page" direction="row" spacing={2} flexWrap="wrap" useFlexGap>
          {SECTIONS.map((s) => (
            <Link key={s.id} href={`#${s.id}`}>
              <Typography variant="bodySmall">{s.title}</Typography>
            </Link>
          ))}
        </Stack>
      </Card>
      {SECTIONS.map((s) => (
        <Card key={s.id}>
          <Box id={s.id} sx={{ scrollMarginTop: 80 }}>
            <Stack spacing={1}>
              <Typography variant="h5" bold>
                {s.title}
              </Typography>
              {s.body.map((p, i) => (
                <Typography key={i} variant="bodyRegular">
                  {p}
                </Typography>
              ))}
            </Stack>
          </Box>
        </Card>
      ))}
    </LibraryPage>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
