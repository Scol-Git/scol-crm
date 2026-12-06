import React from 'react';
import { Link } from 'react-router-dom';
import { colors } from '../theme';
import Button from './Button';
import Alert from './Alert';
import { getCourseEmptyState } from '../utils/eligibleCourses';

const noteStyle = { fontSize: '13px', color: colors.textSecondary, marginTop: '-8px', marginBottom: '12px' };

// Result list for the lead-scoped course picker (see useEligibleCourses).
// `profileHref`, when given, links the incomplete-profile message to the
// lead's details page; leave it out when already on that page.
const EligibleCourseList = ({
  courses, hasNext, academicFormStatus, searching, loadingMore, loaded, error, loadMore,
  query, onSelect, profileHref,
}) => {
  if (error) return <Alert variant="error">{error}</Alert>;
  if (searching && courses.length === 0) return <div style={noteStyle}>Loading eligible courses...</div>;

  const empty = loaded && !searching ? getCourseEmptyState({ count: courses.length, query, academicFormStatus }) : null;
  if (empty) {
    return (
      <div
        role="status"
        style={{
          padding: '12px 14px', marginBottom: '16px', borderRadius: '8px',
          border: `1px solid ${colors.borderLight}`, backgroundColor: colors.appBg,
        }}
      >
        <div style={{ fontSize: '14px', fontWeight: 500, color: colors.textPrimary }}>{empty.title}</div>
        <div style={{ fontSize: '12px', color: colors.textSecondary, marginTop: '4px' }}>
          {empty.hint}
          {empty.kind === 'incomplete' && profileHref && (
            <>
              {' '}
              <Link to={profileHref} style={{ color: colors.brandPrimary }}>Open lead profile</Link>
            </>
          )}
        </div>
      </div>
    );
  }

  if (courses.length === 0) return null;

  return (
    <>
      {searching && <div style={noteStyle}>Searching...</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px', maxHeight: '260px', overflowY: 'auto' }}>
        {courses.map((course) => (
          <button
            key={course.id}
            type="button"
            disabled={course.alreadyApplied}
            title={course.alreadyApplied ? 'This lead has already applied to this course intake' : undefined}
            onClick={() => onSelect(course)}
            style={{
              display: 'flex', flexDirection: 'column', alignItems: 'flex-start',
              width: '100%', padding: '10px 14px', backgroundColor: colors.appBg,
              border: `1px solid ${colors.borderLight}`, borderRadius: '8px',
              cursor: course.alreadyApplied ? 'not-allowed' : 'pointer',
              opacity: course.alreadyApplied ? 0.6 : 1,
              textAlign: 'left', fontFamily: 'inherit',
            }}
          >
            <span style={{ fontWeight: '500', color: colors.textPrimary, fontSize: '14px' }}>
              {course.name}
              {course.alreadyApplied && (
                <span style={{ marginLeft: '8px', fontSize: '11px', fontWeight: 500, color: colors.textSecondary }}>
                  Already applied
                </span>
              )}
            </span>
            <span style={{ fontSize: '12px', color: colors.textSecondary }}>
              {course.university?.name || 'Unknown university'}
              {course.intake?.name ? ` · ${course.intake.name}${course.intake.year ? ` ${course.intake.year}` : ''}` : ''}
            </span>
          </button>
        ))}
      </div>
      {hasNext && (
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '16px' }}>
          <Button variant="ghost" size="small" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? 'Loading...' : 'Load more courses'}
          </Button>
        </div>
      )}
    </>
  );
};

export default EligibleCourseList;
