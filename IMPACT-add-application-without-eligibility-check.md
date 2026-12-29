# Impact: Add Application without eligibility check

**Branch (scol-crm and scol-backend):** `feature/add-application-without-eligibility-check`

The new CRM page lets an admin or consultant add an application for a lead to any published course, including one the lead is not eligible for. This document covers what that changes for existing features and the database.

Based on reading the code of `scol-backend`, `scol-crm`, `scol-web-app` and `scol-mobile-app` on their currently checked-out branches. No code was run and the live database was not inspected.

**Summary: low risk.** No table, column or migration changes, and existing endpoints keep their behaviour. The main visible side effect is in the student web and mobile apps (item 1 below).

## Database

**Schema: no change. Existing rows: not modified, except the lead flag below.**

Each application created writes the same records as today:

| Table | What happens |
|---|---|
| `Applications` | 1 new row; stage Review, status In Progress, serial number such as `APP-2027-SEP-UK-0001` |
| `ApplicationRequiredDocuments` | New rows, from the required documents of the course's country |
| `ApplicationActivities` | 1 "application created" row with the staff user's id |
| `LeadCrmInfos` | `hasAnyApplication` set to `true` if it wasn't already |

Not changed: lead status (Eligible / Not Eligible), academic results, English results, courses, intakes.

**What is new in the data:** applications can now exist for leads who don't meet the course requirements. Any report or export that assumes "has an application = was eligible" will no longer be right.

## Existing features

| Area | Impact | Detail |
|---|---|---|
| Student apply (web and mobile) | None | Uses its own path and stays eligibility-checked |
| Student search and home | None | Student requests still accept only the two current list types |
| **Student course page** | **Visible effect** | See item 1 |
| Student application list | Visible effect | Staff-created applications appear there, as they do today |
| CRM New Application popups (Applications, Lead page) | None expected | Keep the strict endpoint and eligible-only list. They share the hook being extended, so they need a regression test |
| CRM Courses page and course details | None expected | Card markup is moved and details gain an apply mode, so both need a regression test |
| CRM application list, details, stages, documents, notes | None | They work from the application record and don't check eligibility |
| CRM dashboard | Numbers change | Application rate and the intake chart include these applications. The eligible lead rate doesn't change |
| Search cache | None | List type is part of the cache key, so results don't mix |
| Bulk import, universities, login | None | Not touched |

## Risks and how to handle them

1. **Students see "Not Eligible" on a course they have an application for.** Both the web and mobile apps check eligibility before "already applied" when choosing the button text. The button is correctly disabled, but the wording is confusing. *Fix:* check "already applied" first in both apps. This is a small separate change.
2. **No way to tell these applications apart later.** *Fix, included in this feature:* save `eligibilityCheckSkipped: true` in the existing `metaData` JSON column of the "application created" activity. No migration needed. It records which endpoint was used, not that the lead was ineligible.
3. **Any consultant can do this for any lead.** The assigned-consultant check is already commented out in the backend, so this matches today's behaviour but now covers ineligible courses too.
4. **Duplicates are blocked only in code.** I found no unique rule on lead + intake in the entity or migrations, so two simultaneous requests could create a duplicate. This risk exists today. The new page disables the button while saving; a unique index would be a separate change, after checking for existing duplicates.
5. **Deploy order.** Backend must go first; otherwise the new page gets errors. Existing pages are unaffected either way.

## Rollback

Remove the nav item and routes (frontend), then the endpoint (backend). There is no migration to undo. Applications already created stay valid and keep working; they can be found through the `metaData` flag.

