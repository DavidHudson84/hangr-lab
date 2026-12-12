# CLAUDE.md: Hangr Lab

Owner David Hudson, not a coder. Australian spelling. Plan and business detail live in the AIOS workspace
(`plans/2026-12-09-hangr-fabric-lab.md`, seed rows in `outputs/hangr-lab/`), never in this public repo: no client names,
emails or prices here.

- `index.html` + `app.js` + `colour.js` + `lab.css`; `style.css` is a copy of Hangr Ops' styles. No build step.
  A push to `main` is a live deploy; bump the `?v=` on the script and css tags.
- Backend is the Hangr Ops Supabase project, so a person has one Hangr login (password + authenticator code,
  re-asked every 7 days via `app.mfa_ok()`). All lab data is in `lab_*` tables; nothing touches Ops tables.
  Migrations in `supabase/migrations/`, applied through the Supabase MCP as `lab_000N_...`.
- Roles live in `lab_members` (not Ops `memberships`): `admin` (tests, reviews, approves, manages clients and people),
  `tester` (tests and reviews), `client` (tied to one `lab_clients` row; sees only their own batches, fabrics, approved
  reports and photos). Platform admins are admin everywhere. Helpers `lab_staff_org_ids()`, `lab_admin_org_ids()`,
  `lab_client_ids()` are always used as `= any((select ...)::uuid[])`, never per row.
- Flow: `lab_batches` > `lab_samples` (one per fabric; `report_no` from `lab_counters`) > `lab_tests` (one per
  solvent/process, versioned) > `lab_photos` (private bucket `lab`, path `<org>/<sample>/<uuid>.jpg`).
- Status moves only through `lab_set_status(test, status)`: draft > tested > reviewed > approved, stamping who and when.
  Approved tests are locked by trigger; `lab_new_version(test, reason)` copies to a new draft that supersedes the old one
  on approval. Shrinkage % is computed by trigger from three before/after marks each way.
- Colour check (`colour.js`): mean colour in boxes on one side-by-side photo, white-balanced on the grey card,
  CIEDE2000 (checked against Sharma's published test pairs), ISO 105-A05-style grade. Indicative; the tester sets the rating.
- Edge Functions: `lab-users` (list, invite, resend, remove) and `lab-ai` (vision second opinion; needs the secret
  `ANTHROPIC_API_KEY`, optional `LAB_AI_MODEL`). Sources in `supabase/functions/`.
- Every report carries the disclaimer from `lab_settings`: a professional cleaning trial, not a NATA-accredited test.
- Claim tests (lab_0003, 11 Dec 2026): Hangr Consultant businesses send a disputed garment from a claim through
  `consultant.lab_claim_send` (owner/admin/manager only), which makes a `lab_batches` row with `kind = 'claim'`,
  `claim_id`, `claim_detail` and `consultant_business`, and a `lab_clients` row linked by `consultant_business`.
  Consultant logins get no `lab_members` row; they read their results only through `consultant.lab_claim_status`.
  Claim tests carry `likely_cause` (manufacturer, cleaning, customer, unclear) and `cause_reason`, both required to
  approve. First approval adds the fee from `lab_settings.claim_fee_ex_gst` (default $95 ex GST) to `lab_charges`
  as owed; Clients shows the list. Nothing is invoiced from here (waits for Hangr's own company and Xero).
- Common answers (lab_0005, 11 Dec 2026): a "Common answers" drop-down under the fabric fields (description, colour,
  composition, care label, watch for), machine, laboratory, ballast, each rating's comment, visual notes and the claim
  Reasons (which follow the likely cause picked). A pick writes into the box; free typing stays. Hangr's lists are `QP`
  at the bottom of `app.js` and change only when David approves wording (AIOS `plans/2026-12-11-common-answer-dropdowns.md`).
  The lab's own answers are `lab_settings.quick_picks` (`{ list: [text] }`), added and removed by admins from the drop-down;
  machine and laboratory also offer what this lab typed on earlier tests. The Consultant has the same lists for its forms.
- Test method (lab_0006, 12 Dec 2026): `lab_tests.method` is set by the save trigger `app.lab_test_write` from the solvent
  (W = Professional Wet Clean, else Professional Dry Clean), never typed. The printed report and the claim report sent to
  the Consultant both use it, so don't add a method field to the form.

**Training guides** (11 Dec 2026, drafts until David reads them): `lab-tester`, `lab-admin`, `lab-brand` in Ops Training and TrainingDay; sources in AIOS `outputs/hangr-guides/<slug>/`. When a Lab screen changes, update the guide that shows it and re-publish (`scripts.hangr_ops.training_publish`).
