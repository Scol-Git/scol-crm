# Plan: show only eligible courses in "New Application"

**Branch:** `bugfix/major-bugs`
**Page:** `/applications` → **New Application** modal
**Status:** Frontend done (`useEligibleCourses`, `EligibleCourseList`, both modals). Needs the backend `leadId` change in `scol-backend` deployed to work live.

## Problem

When a counsellor creates an application, the **Course** step lists every course that matches the search text. It does not check whether the selected lead qualifies for those courses. To find one the lead can apply for, the counsellor has to try courses one by one.

There is a second problem: when a search returns no courses, the picker shows nothing at all. There is no message to say that nothing was found.

## Findings

Checked against the backend Swagger (`/swagger-json`) on 2026-12-06:

| What | Current state |
|---|---|
| `POST /crm/search` (`CrmCourseSearchRequestDto`) | Accepts `listType: ELIGIBLE_ONLY \| INELIGIBLE_ONLY` (default `ELIGIBLE_ONLY`), but has **no `leadId`** field. |
| Who eligibility is computed for | Always **the logged-in user**. `CourseResultDto.isEligible` says it is "Null when eligibility is not computed (e.g. anonymous or incomplete academic profile)". In the CRM, the logged-in user is the counsellor, so the result means nothing for the lead. |
| `GET /crm/courses/{id}` (`CourseDetailsDto`) | Has `isEligible` and `alreadyApplied`, but these are also for "the authenticated lead", not a chosen lead. |
| Lead data | `GET /crm/leads/{leadId}/profile` returns the lead's academic results (with GPA scale) and English test results. |
| Frontend | [Applications.jsx:150-166](frontend/src/pages/Applications/Applications.jsx#L150-L166) calls `courseService.search({ searchText })` with no lead context. [Applications.jsx:1073](frontend/src/pages/Applications/Applications.jsx#L1073) only renders a list when there are results, so an empty search shows nothing. |

**Conclusion:** the backend already has the eligibility rules, because the student-facing app uses them. They just can't be run *for a given lead* from the CRM. The right fix is to expose that rule through the CRM search, not to rewrite it in the browser.

## Recommended solution

### 1. Backend: lead-scoped CRM search

Add an optional `leadId` to `CrmCourseSearchRequestDto`:

```jsonc
POST /crm/search
{
  "searchText": "MBA",
  "leadId": "<uuid>",          // NEW, optional
  "listType": "ELIGIBLE_ONLY", // already exists; applies to leadId when given
  "pagination": { "limit": 15 }
}
```

- When `leadId` is given, compute eligibility for **that lead**, using the same rules as the student app, and apply `listType`.
- Return `isEligible` per course, computed for that lead. Ideally also return `alreadyApplied`, so courses the lead has already applied to can be hidden or flagged.
- Return the lead's `academicFormStatus` in the response. This lets the UI tell the two empty cases apart: "no eligible courses" versus "eligibility can't be checked because the profile is incomplete".
- When `leadId` is left out, nothing changes, so existing callers (the Courses page, bulk import) are not affected.
- Access: ADMIN, plus COUNSELLOR for leads assigned to them, following the existing lead-access rules.
- Optional but recommended: `POST /crm/leads/{leadId}/applications` should reject an ineligible course with a clear `400`/`422` message. That keeps the server as the final check.

### 2. Frontend (after the backend change ships)

1. **`courseService.search`**: pass through `leadId` and `listType`.
2. **Course step in `Applications.jsx`**:
   - Send `leadId: selectedLead.id` and `listType: 'ELIGIBLE_ONLY'`.
   - Load eligible courses **as soon as a lead is selected**, before any search text is typed. The counsellor can then browse instead of guessing. Keep the existing text search, and add "Load more" using the cursor, the same way the lead list does.
   - Clear the course results whenever the lead changes.
3. **Empty states.** Proposed wording:
   - No eligible courses: **"No eligible courses found for this lead."** Below it, in smaller text: *"Check that the lead's academic and English test results are complete, or try a different search."*
   - Profile incomplete (`academicFormStatus !== 'COMPLETED'`): **"Eligibility can't be checked because this lead's academic profile is incomplete."** Add a link to the lead's details page.
   - No match for the search text: **"No eligible courses match "{query}"."**
4. **Same fix on the lead page.** [LeadDetails.jsx](frontend/src/pages/Leads/LeadDetails.jsx) also has a "New Application" entry point, so apply the same behaviour there. The lead is already known on that page.
5. **Tests.** Add cases to `frontend/test` for: the search request includes `leadId` and `ELIGIBLE_ONLY`; each empty-state message appears; the course list resets when the lead changes.

## Alternative considered: frontend-only filtering

Load the lead's profile, call `GET /crm/courses/{id}` for every search result to read `academicRequirements`, and compare them in the browser.

Not recommended:
- It makes one extra request per course, so the list would be slow and pagination would be hard.
- It duplicates the backend's degree hierarchy, GPA scale and English rules, so the CRM and the student app could disagree.
- The eligibility logic would then live in two places.

Use this only as a temporary measure if the backend change will take a long time.

## Open questions for the backend team

1. Should an `alreadyApplied` course be hidden or shown as disabled?
2. Should COUNSELLOR be limited to their own leads when passing `leadId`?
3. Should an admin be able to override eligibility and create an application anyway? If so, the UI needs an explicit "Show all courses" toggle.

## Rollout

1. Backend adds `leadId` to `/crm/search` and deploys to dev.
2. Frontend change on this branch, then test with one lead who has a complete profile and one who does not.
3. Update `API-INVENTORY.md` with the new field.
