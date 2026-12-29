// Add Application page: any published course for a lead, eligible or not.
// Run: node --test test/add-application.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCourseSearchBody, ALL_COURSES, ELIGIBLE_ONLY } from '../src/utils/eligibleCourses.js';
import { parseIntakeString, getIntakeOptions, pickInitialIntake } from '../src/utils/intakes.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('search can ask for all courses, with filters', () => {
  const filters = { countryIds: ['uk'] };
  const body = buildCourseSearchBody({ leadId: 'lead-1', listType: ALL_COURSES, filters });
  assert.equal(body.listType, 'ALL');
  assert.deepEqual(body.filters, filters);
});

test('an undefined listType (the popups) still means eligible only', () => {
  assert.equal(buildCourseSearchBody({ leadId: 'lead-1', listType: undefined }).listType, ELIGIBLE_ONLY);
});

test('intake labels are parsed', () => {
  assert.deepEqual(parseIntakeString('September 2027'), { month: 9, year: 2027, label: 'Sep 2027', value: '9-2027' });
  assert.equal(parseIntakeString('JAN 2026').value, '1-2026');
  assert.equal(parseIntakeString('sometime'), null);
});

test('intake options come from course details; null means none', () => {
  assert.equal(getIntakeOptions({ intakeDates: { intakes: ['April 2027', 'bad'] } }).length, 1);
  assert.deepEqual(getIntakeOptions({ intakeDates: { intakes: null } }), []);
});

test('the clicked card decides the preselected intake', () => {
  const options = getIntakeOptions({ intakeDates: { intakes: ['January 2027', 'September 2027'] } });
  assert.equal(pickInitialIntake(options, { name: 'SEP 2027', year: 2027 }), '9-2027');
  assert.equal(pickInitialIntake(options, { name: 'Sep', year: 2027 }), '9-2027');
  assert.equal(pickInitialIntake(options, { name: 'May', year: 2027 }), '');
  assert.equal(pickInitialIntake(options, undefined), '');
  assert.equal(pickInitialIntake(options.slice(0, 1), undefined), '1-2027');
});

test('only the new page uses the endpoint without the eligibility check', () => {
  assert.match(read('src/services/applicationService.js'), /applications\/without-eligibility-check`/);
  assert.match(read('src/pages/Courses/ApplyPanel.jsx'), /createWithoutEligibilityCheck\(leadId/);
  for (const page of ['src/pages/Applications/Applications.jsx', 'src/pages/Leads/LeadDetails.jsx']) {
    assert.doesNotMatch(read(page), /createWithoutEligibilityCheck|ALL_COURSES/);
  }
});

test('nav item sits right below Applications and routes exist', () => {
  assert.match(read('src/layout/Sidebar.jsx'), /label: 'Applications'[^\n]*\n[^\n]*label: 'Add Application'/);
  const app = read('src/App.jsx');
  assert.match(app, /path="add-application" element=\{<AddApplication \/>\}/);
  assert.match(app, /path="add-application\/courses\/:id" element=\{<CourseDetails applyMode \/>\}/);
});

test('admin editing is off in apply mode', () => {
  assert.match(read('src/pages/Courses/CourseDetails.jsx'), /const isAdmin = auth\.isAdmin && !applyMode;/);
});
