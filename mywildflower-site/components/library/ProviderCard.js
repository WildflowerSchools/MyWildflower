// A provider's card in Wisdom: a coach, consultant, trainer or vendor schools can turn to. Everything shown comes from
// Field Guide's providers: change it there and the card changes.
import { Stack, Box, Chip } from "@mui/material";
import { Card, Typography, Link } from "@ui";

const outside = { target: "_blank", rel: "noopener noreferrer" };

function Field({ label, children }) {
  if (!children) return null;
  return (
    <Box>
      <Typography variant="bodySmall" bold>
        {label}
      </Typography>
      <Typography variant="bodySmall" style={{ whiteSpace: "pre-line" }}>
        {children}
      </Typography>
    </Box>
  );
}

/** A Field Guide date (YYYY-MM-DD) as M/D/YYYY. */
export function usDate(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day || "");
  return m ? `${Number(m[2])}/${Number(m[3])}/${m[1]}` : day || null;
}

/** The day the card's facts were last confirmed (checked with the provider, else the source's date). */
export function checkedDay(provider) {
  return provider.lastCheckedOn || provider.infoAsOf || null;
}

const same = (a, b) => (a || "").trim().replace(/\.$/, "").toLowerCase() === (b || "").trim().replace(/\.$/, "").toLowerCase();

export function ProviderSummary({ provider }) {
  const services = provider.services.filter((s) => s.current);
  return (
    <Link href={`/library/provider/${provider.id}`} sx={{ textDecoration: "none", display: "block", height: "100%" }}>
      <Box sx={{ height: "100%", boxSizing: "border-box", p: 2, borderRadius: 2, border: 1, borderColor: "divider", bgcolor: "background.paper", "&:hover": { bgcolor: "action.hover" } }}>
        <Stack spacing={0.5}>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Typography variant="bodyRegular" bold>
              {provider.name}
            </Typography>
            {provider.pronouns?.length ? <Typography variant="bodySmall" lightened>({provider.pronouns.join(", ")})</Typography> : null}
            {provider.networkPartner ? <Chip size="small" color="primary" label="Network partner" /> : null}
          </Stack>
          <Typography variant="bodySmall">{provider.headline}</Typography>
          <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
            {services.map((s) => (
              <Chip key={s.id} size="small" variant="outlined" label={s.detail ? `${s.label}: ${s.detail}` : s.label} />
            ))}
          </Stack>
          {provider.basedIn || provider.servesStates?.length ? (
            <Typography variant="bodySmall" lightened>
              {[provider.basedIn, provider.servesStates?.length ? `Works in ${provider.servesStates.join(", ")}` : null, provider.delivery].filter(Boolean).join(" · ")}
            </Typography>
          ) : null}
          {checkedDay(provider) ? (
            <Typography variant="bodySmall" lightened>
              Checked <b>{usDate(checkedDay(provider))}</b>
            </Typography>
          ) : null}
        </Stack>
      </Box>
    </Link>
  );
}

export default function ProviderCard({ provider, showName = true }) {
  const current = provider.services.filter((s) => s.current);
  const past = provider.services.filter((s) => !s.current);
  return (
    <Card>
      <Stack spacing={2}>
        <Stack spacing={0.5}>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            {showName ? (
              <Typography variant="h4" bold>
                {provider.name}
              </Typography>
            ) : null}
            {provider.pronouns?.length ? <Typography variant="bodySmall" lightened>({provider.pronouns.join(", ")})</Typography> : null}
            {provider.networkPartner ? <Chip size="small" color="primary" label="Network partner" /> : null}
          </Stack>
          {provider.kind === "organization" && provider.personName ? (
            <Typography variant="bodySmall" lightened>
              Contact: {provider.personName}
            </Typography>
          ) : null}
          <Typography variant="bodyRegular">{provider.headline}</Typography>
        </Stack>
        <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
          {current.map((s) => (
            <Chip key={s.id} size="small" color="primary" variant="outlined" label={s.detail ? `${s.label}: ${s.detail}` : s.label} />
          ))}
        </Stack>
        <Field label="About">{same(provider.about, provider.headline) ? null : provider.about}</Field>
        <Field label="In their own words">{provider.livedExperience}</Field>
        <Field label="How to work with them">{provider.howToEngage}</Field>
        <Field label="Rates">{provider.rates}</Field>
        <Field label="For Wildflower schools">{provider.wildflowerDiscount}</Field>
        <Field label="Where">
          {[provider.basedIn, provider.servesStates?.length ? `Works in ${provider.servesStates.join(", ")}` : null].filter(Boolean).join(". ") || null}
        </Field>
        <Field label="How they work">{provider.delivery}</Field>
        <Field label="Languages">{provider.languages?.length ? provider.languages.join(", ") : null}</Field>
        {provider.website || provider.contactEmail || provider.contactPhone || provider.links?.length ? (
          <Box>
            <Typography variant="bodySmall" bold>
              Contact
            </Typography>
            <Stack spacing={0.25}>
              {provider.website ? (
                <Link href={provider.website} {...outside}>
                  <Typography variant="bodySmall">{provider.website.replace(/^https?:\/\//, "")}</Typography>
                </Link>
              ) : null}
              {provider.contactEmail ? (
                <Link href={`mailto:${provider.contactEmail}`}>
                  <Typography variant="bodySmall">{provider.contactEmail}</Typography>
                </Link>
              ) : null}
              {provider.contactPhone ? <Typography variant="bodySmall">{provider.contactPhone}</Typography> : null}
              {(provider.links || []).map((l) => (
                <Link key={l.url} href={l.url} {...outside}>
                  <Typography variant="bodySmall">{l.label}</Typography>
                </Link>
              ))}
            </Stack>
          </Box>
        ) : null}
        {past.length ? (
          <Field label="Used to offer">{past.map((s) => `${s.label}${s.endedOn ? ` (until ${s.endedOn})` : ""}`).join(", ")}</Field>
        ) : null}
        <Typography variant="bodySmall" lightened>
          {provider.infoAsOf ? (
            <>
              Information as of <b>{usDate(provider.infoAsOf)}</b>
              {provider.lastCheckedOn ? ", " : ". "}
            </>
          ) : null}
          {provider.lastCheckedOn ? (
            <>
              {provider.infoAsOf ? "checked" : "Checked"} with the provider <b>{usDate(provider.lastCheckedOn)}</b>.{" "}
            </>
          ) : null}
          Listing a provider is not an endorsement: check references and agree terms in writing before you hire.
        </Typography>
      </Stack>
    </Card>
  );
}
