// A provider's card in Wisdom: a coach, consultant, trainer or vendor schools can turn to. Everything shown comes from
// Field Guide's providers: change it there and the card changes.
import { Stack, Box, Chip, Alert } from "@mui/material";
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

/** "Last checked 2022": the facts are from an older card and nobody has confirmed them since. */
export function CheckedNote({ provider }) {
  if (!provider.lastCheckedYear) return null;
  return (
    <Alert severity="warning" sx={{ py: 0 }}>
      Last checked {provider.lastCheckedYear}. Rates, availability and contact details may have changed: confirm them with the provider before you
      agree to anything.
    </Alert>
  );
}

export function ProviderSummary({ provider }) {
  const services = provider.services.filter((s) => s.current);
  return (
    <Link href={`/library/provider/${provider.id}`} sx={{ textDecoration: "none" }}>
      <Box sx={{ p: 2, borderRadius: 2, border: 1, borderColor: "divider", bgcolor: "background.paper", "&:hover": { bgcolor: "action.hover" } }}>
        <Stack spacing={0.5}>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Typography variant="bodyRegular" bold>
              {provider.name}
            </Typography>
            {provider.pronouns?.length ? <Typography variant="bodySmall" lightened>({provider.pronouns.join(", ")})</Typography> : null}
            {provider.networkPartner ? <Chip size="small" color="primary" label="Network partner" /> : null}
            {provider.lastCheckedYear ? <Chip size="small" variant="outlined" label={`Last checked ${provider.lastCheckedYear}`} /> : null}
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
        </Stack>
      </Box>
    </Link>
  );
}

export default function ProviderCard({ provider }) {
  const current = provider.services.filter((s) => s.current);
  const past = provider.services.filter((s) => !s.current);
  return (
    <Card>
      <Stack spacing={2}>
        <Stack spacing={0.5}>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Typography variant="h4" bold>
              {provider.name}
            </Typography>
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
        <CheckedNote provider={provider} />
        <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
          {current.map((s) => (
            <Chip key={s.id} size="small" color="primary" variant="outlined" label={s.detail ? `${s.label}: ${s.detail}` : s.label} />
          ))}
        </Stack>
        <Field label="About">{provider.about}</Field>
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
          {[provider.infoAsOf ? `Information as of ${provider.infoAsOf}` : null, provider.lastCheckedOn ? `checked with the provider ${provider.lastCheckedOn}` : null]
            .filter(Boolean)
            .join(", ")}
          {provider.infoAsOf || provider.lastCheckedOn ? ". " : ""}
          Listing a provider is not an endorsement: check references and agree terms in writing before you hire.
        </Typography>
      </Stack>
    </Card>
  );
}
