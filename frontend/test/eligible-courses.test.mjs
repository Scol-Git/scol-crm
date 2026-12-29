// New Application course picker: only courses the selected lead is eligible for.
// Run: node --test test/eligible-courses.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCourseSearchBody, getCourseEmptyState, ELIGIBLE_ONLY } from '../src/utils/eligibleCourses.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// --- request body ----------------------------------------------------------

test('search body includes leadId and ELIGIBLE_ONLY when a lead is given', () => {
  const body = buildCourseSearchBody({ searchText: ' MBA ', leadId: 'lead-1' });
  assert.equal(body.leadId, 'lead-1');
  assert.equal(body.listType, ELIGIBLE_ONLY);
  assert.equal(body.searchText, 'MBA');
  assert.deepEqual(body.pagination, { limit: 15 });
});

test('blank search text with a lead still searches (browse all eligible)', () => {
  const body = buildCourseSearchBody({ searchText: '   ', leadId: 'lead-1' });
  assert.equal(body.leadId, 'lead-1');
  assert.equal('searchText' in body, false);
});

test('cursor is passed through for "Load more"', () => {
  const body = buildCourseSearchBody({ leadId: 'lead-1', cursor: 'abc' });
  assert.deepEqual(body.pagination, { limit: 15, cursor: 'abc' });
});

test('without a lead the body is unchanged (no leadId, no listType)', () => {
  const body = buildCourseSearchBody({ searchText: 'MBA', publishStatus: 'ALL' });
  assert.equal('leadId' in body, false);
  assert.equal('listType' in body, false);
  assert.equal(body.publishStatus, 'ALL');
});

// --- empty states ----------------------------------------------------------

test('no empty state when there are results', () => {
  assert.equal(getCourseEmptyState({ count: 3, query: '', academicFormStatus: 'COMPLETED' }), null);
});

test('incomplete profile message wins over search text', () => {
  for (const status of ['INCOMPLETE', 'PARTIALLY_COMPLETED']) {
    const s = getCourseEmptyState({ count: 0, query: 'MBA', academicFormStatus: status });
    assert.equal(s.kind, 'incomplete');
    assert.equal(s.title, "Eligibility can't be checked because this lead's academic profile is incomplete.");
  }
});

test('no-match message names the search text', () => {
  const s = getCourseEmptyState({ count: 0, query: '  MBA ', academicFormStatus: 'COMPLETED' });
  assert.equal(s.kind, 'no-match');
  assert.equal(s.title, 'No eligible courses match "MBA".');
});

test('no eligible courses at all', () => {
  const s = getCourseEmptyState({ count: 0, query: '', academicFormStatus: 'COMPLETED' });
  assert.equal(s.kind, 'none');
  assert.equal(s.title, 'No eligible courses found for this lead.');
  assert.match(s.hint, /academic and English test results/);
});

// --- wiring ----------------------------------------------------------------

test('courseService.search sends the shared body and returns academicFormStatus', () => {
  const src = read('src/services/courseService.js');
  assert.match(src, /buildCourseSearchBody\(opts, PAGE_LIMIT\)/);
  assert.match(src, /academicFormStatus: data\?\.academicFormStatus/);
  assert.match(src, /alreadyApplied: !!raw\.alreadyApplied/);
});

test('both New Application modals use the lead-scoped picker', () => {
  const apps = read('src/pages/Applications/Applications.jsx');
  assert.match(apps, /useEligibleCourses\(\{\s*leadId: selectedLead\?\.id/);
  assert.match(apps, /<EligibleCourseList/);
  const lead = read('src/pages/Leads/LeadDetails.jsx');
  assert.match(lead, /useEligibleCourses\(\{\s*leadId: id/);
  assert.match(lead, /<EligibleCourseList/);
  // The old unscoped search must be gone from both.
  for (const src of [apps, lead]) assert.doesNotMatch(src, /courseService\.search\(\{ searchText: courseQuery \}\)/);
});

test('course list resets when the lead changes', () => {
  const hook = read('src/hooks/useEligibleCourses.js');
  // The reset effect clears results and depends on leadId.
  assert.match(hook, /setCourses\(\[\]\);[\s\S]*?\}, \[leadId, active\]\);/);
  // Late responses for a previous lead are ignored.
  assert.match(hook, /if \(requestId !== requestRef\.current\) return;/);
  // Changing the lead on the Applications page also drops the picked course.
  const apps = read('src/pages/Applications/Applications.jsx');
  assert.match(apps, /setSelectedLead\(null\); setLeadQuery\(''\);\s*setSelectedCourse\(null\)/);
});

test('already-applied courses cannot be picked', () => {
  const list = read('src/components/EligibleCourseList.jsx');
  assert.match(list, /disabled=\{course\.alreadyApplied\}/);
});
