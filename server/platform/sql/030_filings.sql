-- Filing hand-offs (Dec 14 2026): incorporation, the EIN, the federal tax exemption, state registrations, the child
-- care license and public funding. For each, MyWildflower gathers what the form will ask, links to the government
-- page, and records what came back (date, number, certificate). Field Guide is the record of those results (school
-- facts in the group "filings"); these rows are the school's working copy and its answers to the form's questions.
-- Safe to re-run.
--
-- Who may do what: the school's own people (wf_my_school_keys) work their school's filings; the support team
-- (wf_is_support_team: staff, program staff, administrators) keeps the list of state government pages.

CREATE TABLE IF NOT EXISTS school_filings (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  school_key    text        NOT NULL CHECK (length(school_key) BETWEEN 1 AND 100),
  -- the hand-off, from server/platform/filings/catalog.ts (incorporation, ein, exemption, charity, ...)
  handoff       text        NOT NULL CHECK (handoff ~ '^[a-z][a-z0-9_]{1,40}$'),
  status        text        NOT NULL DEFAULT 'preparing'
                CHECK (status IN ('preparing', 'filed', 'approved', 'denied', 'not_needed')),
  -- which way the school files, when there is a choice (for the tax exemption: group, 1023ez, 1023)
  route         text        CHECK (length(route) <= 100),
  state_code    text        CHECK (state_code ~ '^[A-Z]{2}$'),
  agency        text        CHECK (length(agency) <= 200),
  filed_on      date,
  number        text        CHECK (length(number) <= 100),
  approved_on   date,
  expires_on    date,
  -- the certificate, determination letter or license: an https address (often the school's documents)
  link          text        CHECK (link IS NULL OR (length(link) <= 1000 AND link ~ '^https://[^\s]{3,}$')),
  note          text        CHECK (length(note) <= 2000),
  -- the answers the form asks for, as the school confirmed or typed them: { questionId: value }
  answers       jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(answers) = 'object' AND pg_column_size(answers) < 40000),
  -- when Field Guide last took this filing's record (null: not yet, or the school isn't linked)
  fg_saved_at   timestamptz,
  updated_by    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_key, handoff)
);

-- The school's state, when Field Guide doesn't say (a school not linked yet). One row per school.
CREATE TABLE IF NOT EXISTS school_filing_settings (
  school_key    text        PRIMARY KEY CHECK (length(school_key) BETWEEN 1 AND 100),
  state_code    text        CHECK (state_code ~ '^[A-Z]{2}$'),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- Each state's government page for a hand-off (the support team keeps these at Admin > Filing links).
-- state_code 'US' is a federal page shown in every state.
CREATE TABLE IF NOT EXISTS filing_links (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  state_code    text        NOT NULL CHECK (state_code ~ '^[A-Z]{2}$'),
  handoff       text        NOT NULL CHECK (handoff ~ '^[a-z][a-z0-9_]{1,40}$'),
  label         text        NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 200),
  url           text        NOT NULL CHECK (length(url) <= 1000 AND url ~ '^https://[^\s]{3,}$'),
  note          text        CHECK (length(note) <= 1000),
  position      integer     NOT NULL DEFAULT 100,
  checked_on    date,
  updated_by    text,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (state_code, handoff, url)
);
CREATE INDEX IF NOT EXISTS filing_links_lookup ON filing_links(handoff, state_code, position);

ALTER TABLE school_filings ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_filing_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE filing_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sf_school ON school_filings;
DROP POLICY IF EXISTS sfs_school ON school_filing_settings;
DROP POLICY IF EXISTS fl_read ON filing_links;
DROP POLICY IF EXISTS fl_team ON filing_links;
CREATE POLICY sf_school ON school_filings FOR ALL TO wf_app
  USING (school_key IN (SELECT wf_my_school_keys())) WITH CHECK (school_key IN (SELECT wf_my_school_keys()));
CREATE POLICY sfs_school ON school_filing_settings FOR ALL TO wf_app
  USING (school_key IN (SELECT wf_my_school_keys())) WITH CHECK (school_key IN (SELECT wf_my_school_keys()));
CREATE POLICY fl_read ON filing_links FOR SELECT TO wf_app USING (true);
CREATE POLICY fl_team ON filing_links FOR ALL TO wf_app USING (wf_is_support_team()) WITH CHECK (wf_is_support_team());
GRANT SELECT, INSERT, UPDATE ON school_filings, school_filing_settings TO wf_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON filing_links TO wf_app;

-- Starting links, checked Dec 14 2026. Federal pages, then the states with the most Wildflower schools. The team
-- adds the rest at Admin > Filing links; a state without a link shows a plain search and a Support@ link instead.
INSERT INTO filing_links (state_code, handoff, label, url, position, checked_on) VALUES
  ('US', 'ein', 'Apply for an EIN online (IRS)', 'https://www.irs.gov/businesses/small-businesses-self-employed/apply-for-an-employer-identification-number-ein-online', 10, '2026-12-14'),
  ('US', 'ein', 'Form SS-4 instructions (what each question means)', 'https://www.irs.gov/instructions/iss4', 20, '2026-12-14'),
  ('US', 'exemption', 'How to apply for 501(c)(3) status (IRS)', 'https://www.irs.gov/charities-non-profits/how-to-apply-for-501c3-status', 10, '2026-12-14'),
  ('US', 'exemption', 'Form 1023-EZ: who can use it, and the form on Pay.gov', 'https://www.irs.gov/forms-pubs/about-form-1023-ez', 20, '2026-12-14'),
  ('US', 'exemption', 'Form 1023 (the full application)', 'https://www.irs.gov/forms-pubs/about-form-1023', 30, '2026-12-14'),
  ('US', 'cacfp', 'Find your state''s Child and Adult Care Food Program office (USDA)', 'https://www.fns.usda.gov/cacfp/program-contacts', 10, '2026-12-14'),
  ('MA', 'incorporation', 'Domestic nonprofit corporations: Articles of Organization (Secretary of the Commonwealth)', 'https://www.sec.state.ma.us/divisions/corporations/filing-by-subject/corporations/corporations-domestic-non-profit.htm', 10, '2026-12-14'),
  ('MA', 'charity', 'Public charity registration: forms and online portal (Attorney General)', 'https://www.mass.gov/info-details/non-profit-organizationspublic-charities-forms', 10, '2026-12-14'),
  ('MN', 'incorporation', 'Nonprofit corporation forms: Articles of Incorporation (Secretary of State)', 'https://www.sos.mn.gov/business-liens/business-forms-fees/minnesota-non-profit-corporation-forms/', 10, '2026-12-14'),
  ('MN', 'charity', 'Charitable organization registration (Attorney General)', 'https://www.ag.state.mn.us/charity/InfoCharitableorgandTrusts.asp', 10, '2026-12-14'),
  ('CO', 'incorporation', 'Articles of Incorporation for a Nonprofit Corporation (Secretary of State)', 'https://coloradosos.gov/pubs/business/helpFiles/ARTINC_NPC_HELP.html', 10, '2026-12-14'),
  ('CO', 'charity', 'Registering as a charitable organization (Secretary of State)', 'https://coloradosos.gov/pubs/charities/instructions/charity/registration.html', 10, '2026-12-14'),
  ('NY', 'incorporation', 'Certificate of Incorporation for a not-for-profit corporation (Department of State)', 'https://dos.ny.gov/certificate-incorporation-domestic-not-profit-corporations-0', 10, '2026-12-14'),
  ('NY', 'charity', 'Charities registration (Attorney General''s Charities Bureau)', 'https://ag.ny.gov/resources/organizations/charities-nonprofits-fundraisers/charities-registration', 10, '2026-12-14'),
  ('OH', 'incorporation', 'Business filing forms: nonprofit Articles of Incorporation (Secretary of State)', 'https://www.ohiosos.gov/business/business-filing-forms', 10, '2026-12-14'),
  ('PA', 'incorporation', 'Pennsylvania nonprofit corporations (Department of State)', 'https://www.pa.gov/agencies/dos/programs/business/types-of-filings-and-registrations/pennsylvania-nonprofit-corporations', 10, '2026-12-14'),
  ('PA', 'charity', 'Register a charity (Bureau of Corporations and Charitable Organizations)', 'https://www.pa.gov/services/dos/register-a-charity.html', 10, '2026-12-14'),
  ('PR', 'incorporation', 'Registro de Corporaciones y Entidades (Departamento de Estado)', 'https://rcp.estado.pr.gov/en', 10, '2026-12-14'),
  ('CA', 'charity', 'Initial registration with the Registry of Charities (Attorney General)', 'https://oag.ca.gov/charities/initial-reg', 10, '2026-12-14')
ON CONFLICT (state_code, handoff, url) DO NOTHING;
