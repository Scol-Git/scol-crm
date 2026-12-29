// Pure helpers for the lead-scoped course picker in the New Application
// modals (Applications page and Lead Details). No imports, so the node test
// runner can load this file directly.

export const ELIGIBLE_ONLY = 'ELIGIBLE_ONLY';
// Every course, eligible or not (Add Application page).
export const ALL_COURSES = 'ALL';

// Request body for POST /crm/search. When leadId is set, the backend
// computes eligibility for that lead (not the signed-in user) and listType
// filters on it. Without leadId, the request is unchanged from before.
export const buildCourseSearchBody = ({
  searchText, filters, ranges, flags, cursor, limit, publishStatus, importBatchId, uniId,
  leadId, listType,
} = {}, defaultLimit = 15) => ({
  pagination: { limit: limit ?? defaultLimit, ...(cursor ? { cursor } : {}) },
  ...(searchText?.trim() ? { searchText: searchText.trim() } : {}),
  ...(leadId ? { leadId, listType: listType ?? ELIGIBLE_ONLY } : {}),
  ...(filters ? { filters } : {}),
  ...(ranges ? { ranges } : {}),
  ...(flags ? { flags } : {}),
  ...(publishStatus ? { publishStatus } : {}),
  ...(importBatchId ? { importBatchId } : {}),
  ...(uniId ? { uniId } : {}),
});

// What to show when an eligible-course search returns nothing, or null when
// there are results. An incomplete academic profile is checked first, because
// the backend then returns no courses whatever the search text was.
export const getCourseEmptyState = ({ count, query, academicFormStatus }) => {
  if (count > 0) return null;
  if (academicFormStatus && academicFormStatus !== 'COMPLETED') {
    return {
      kind: 'incomplete',
      title: "Eligibility can't be checked because this lead's academic profile is incomplete.",
      hint: 'Add their academic and English test results, then try again.',
    };
  }
  const trimmed = query?.trim();
  if (trimmed) {
    return {
      kind: 'no-match',
      title: `No eligible courses match "${trimmed}".`,
      hint: "Try a different course or university name, or clear the search to see all of this lead's eligible courses.",
    };
  }
  return {
    kind: 'none',
    title: 'No eligible courses found for this lead.',
    hint: "Check that the lead's academic and English test results are complete, or try a different search.",
  };
};
