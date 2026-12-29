import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { SlidersHorizontal, GraduationCap, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  Card, CourseCard, Button, SearchInput, Alert, AdvancedSearchModal, DeletedLeadBanner,
} from '../../components';
import { ADVANCED_SEARCH_DEFAULTS } from '../../components/AdvancedSearchModal';
import useEligibleCourses from '../../hooks/useEligibleCourses';
import { useQueryParams } from '../../hooks/useQueryParams';
import { leadService, buildCourseQuery } from '../../services';
import { ALL_COURSES } from '../../utils/eligibleCourses';
import { colors } from '../../theme';

// Add an application for a lead to any published course, eligible or not:
//   /add-application                    pick a lead
//   /add-application?leadId=<id>&q=...  pick a course
//   /add-application/courses/<id>?...   pick an intake and create (CourseDetails)
// The lead and search text live in the URL, so refresh and Back keep them.

const muted = { fontSize: '14px', color: colors.textSecondary };

const LEADS_PER_PAGE = 10;

const LeadPicker = ({ onSelect }) => {
  // The lead API pages by cursor and returns no total, so Previous works by
  // remembering the cursor of every page opened so far; the last one is the
  // current page. Kept with the search text, so a new search is page 1.
  const [view, setView] = useState({ query: '', cursors: [null] });
  const { query, cursors } = view;
  const page = cursors.length;
  const [leads, setLeads] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // A blank search lists the most recent leads.
  useEffect(() => {
    let cancelled = false;
    const cursor = cursors[cursors.length - 1];
    const searchText = query.trim();
    setLoading(true);
    setError('');
    const timer = setTimeout(async () => {
      try {
        const { leads: data, pagination } = await leadService.getAll({
          limit: LEADS_PER_PAGE,
          ...(searchText ? { searchText } : {}),
          ...(cursor ? { cursor } : {}),
        });
        if (cancelled) return;
        setLeads(data);
        setNextCursor(pagination?.hasNext ? (pagination.cursor ?? null) : null);
      } catch (err) {
        if (cancelled) return;
        console.error('Failed to load leads:', err);
        setError(err.message || 'Failed to load leads.');
        setLeads([]);
        setNextCursor(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, searchText && !cursor ? 350 : 0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query, cursors]);

  const goNext = () => setView((v) => ({ ...v, cursors: [...v.cursors, nextCursor] }));
  const goPrevious = () => setView((v) => ({ ...v, cursors: v.cursors.slice(0, -1) }));

  return (
    <Card title="Select a lead" subtitle="Then choose any course to add an application for them.">
      <SearchInput
        value={query}
        onChange={(e) => setView({ query: e.target.value, cursors: [null] })}
        placeholder="Search by name, email, or phone, or browse recent leads..."
        style={{ marginBottom: '16px' }}
      />
      <Alert variant="error" onDismiss={() => setError('')}>{error}</Alert>
      {loading && <div style={muted}>Loading leads...</div>}
      {!loading && !error && leads.length === 0 && (
        <div style={muted}>
          No leads found. Search can miss some leads, so try a shorter search or clear it to browse.
        </div>
      )}
      {!loading && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {leads.map((lead) => (
            <button
              key={lead.id}
              type="button"
              onClick={() => onSelect(lead)}
              style={{
                display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '2px',
                width: '100%', padding: '12px 16px', backgroundColor: colors.appBg,
                border: `1px solid ${colors.borderLight}`, borderRadius: '8px',
                cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit',
              }}
            >
              <span style={{ fontWeight: '500', color: colors.textPrimary, fontSize: '14px' }}>
                {lead.fullName || 'Unknown'}
              </span>
              <span style={{ fontSize: '12px', color: colors.textSecondary }}>
                {[lead.email, lead.phone].filter(Boolean).join(' · ') || '-'}
              </span>
            </button>
          ))}
        </div>
      )}
      {(page > 1 || nextCursor) && (
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '10px',
          marginTop: '16px', fontSize: '13px', color: colors.textSecondary,
        }}>
          <Button variant="secondary" size="small" icon={ChevronLeft} onClick={goPrevious} disabled={loading || page === 1}>
            Previous
          </Button>
          <span>Page {page}</span>
          <Button variant="secondary" size="small" onClick={goNext} disabled={loading || !nextCursor}>
            Next <ChevronRight size={14} />
          </Button>
        </div>
      )}
    </Card>
  );
};

const CoursePicker = ({ leadId, initialQuery, onQueryChange }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const here = `${location.pathname}${location.search}`;
  // Typed text is kept here and copied to the URL: router updates are not
  // synchronous, so an input bound to the URL could drop fast keystrokes.
  const [query, setQuery] = useState(initialQuery);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [advanced, setAdvanced] = useState(null);
  const [advancedForm, setAdvancedForm] = useState(ADVANCED_SEARCH_DEFAULTS);
  const criteria = useMemo(() => (advanced ? buildCourseQuery(advanced) : undefined), [advanced]);

  const {
    courses, hasNext, searching, loadingMore, loaded, error, loadMoreError, loadMore,
  } = useEligibleCourses({ leadId, query, enabled: true, listType: ALL_COURSES, criteria });

  const changeQuery = (value) => { setQuery(value); onQueryChange(value); };
  const clearAdvanced = () => { setAdvanced(null); setAdvancedForm(ADVANCED_SEARCH_DEFAULTS); };

  // Load the next page when the end of the grid scrolls into view. Stops after
  // a failure, leaving the button to retry.
  const sentinelRef = useRef(null);
  const canAutoLoad = hasNext && loaded && !searching && !loadingMore && !loadMoreError;
  useEffect(() => {
    const el = sentinelRef.current;
    if (!canAutoLoad || !el) return undefined;
    const observer = new IntersectionObserver(
      (entries) => { if (entries[0].isIntersecting) loadMore(); },
      { rootMargin: '200px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [canAutoLoad, loadMore]);

  const busy = searching || !loaded;

  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center', marginBottom: '20px' }}>
        <SearchInput
          value={query}
          onChange={(e) => { changeQuery(e.target.value); setAdvanced(null); }}
          placeholder="Search by course, university, or country..."
          style={{ flex: '1 1 260px' }}
        />
        <Button variant={advanced ? 'primary' : 'secondary'} icon={SlidersHorizontal} onClick={() => setShowAdvanced(true)}>
          Advanced Search
        </Button>
        {advanced && <Button variant="ghost" onClick={clearAdvanced}>Clear filters</Button>}
      </div>

      <Alert variant="error">{error}</Alert>

      <div style={{ ...muted, marginBottom: '16px' }}>
        {busy ? 'Loading courses...' : `${courses.length} course${courses.length === 1 ? '' : 's'}${hasNext ? ' so far' : ''}`}
      </div>

      {!busy && !error && courses.length === 0 && (
        <Card>
          <div style={{ textAlign: 'center', padding: '40px', color: colors.textSecondary }}>
            <GraduationCap size={44} style={{ opacity: 0.4, marginBottom: '10px' }} />
            <p>No courses matched your search.</p>
          </div>
        </Card>
      )}

      {courses.length > 0 && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 340px), 1fr))',
          gap: '20px',
          opacity: busy ? 0.5 : 1,
        }}>
          {courses.map((course) => (
            <CourseCard
              key={course.id}
              course={course}
              alreadyApplied={course.alreadyApplied}
              notEligible={course.isEligible === false}
              onOpen={() => navigate(
                `/add-application/courses/${course.id}?leadId=${encodeURIComponent(leadId)}`,
                { state: { course, from: here } },
              )}
              onOpenUniversity={() => {
                if (!course.university.id) return;
                navigate(`/universities/${course.university.id}`, { state: { university: course.university, from: here } });
              }}
            />
          ))}
        </div>
      )}

      <Alert variant="error" style={{ marginTop: '16px' }}>{loadMoreError}</Alert>
      {hasNext && (
        <div ref={sentinelRef} style={{ display: 'flex', justifyContent: 'center', marginTop: '24px' }}>
          <Button variant="secondary" onClick={loadMore} disabled={loadingMore || busy}>
            {loadingMore ? 'Loading...' : 'Load more'}
          </Button>
        </div>
      )}

      <AdvancedSearchModal
        isOpen={showAdvanced}
        onClose={() => setShowAdvanced(false)}
        initialValues={advancedForm}
        onReset={clearAdvanced}
        onSearch={({ _formState, ...payload }) => {
          setAdvancedForm(_formState);
          changeQuery('');
          setAdvanced(payload);
        }}
      />
    </>
  );
};

const AddApplication = () => {
  const [params, updateParams] = useQueryParams();
  const leadId = params.get('leadId') ?? '';
  const [lead, setLead] = useState(null);
  const [error, setError] = useState('');
  // The list row is enough right after picking; a URL visit needs a fetch.
  const current = lead?.id === leadId ? lead : null;
  const needsFetch = !!leadId && !current;

  useEffect(() => {
    setError('');
    if (!needsFetch) return undefined;
    let cancelled = false;
    leadService.getById(leadId)
      .then((data) => { if (!cancelled) setLead({ ...data, id: leadId }); })
      .catch((err) => {
        console.error('Failed to load lead:', err);
        if (!cancelled) setError(err.message || 'Failed to load this lead.');
      });
    return () => { cancelled = true; };
  }, [leadId, needsFetch]);

  if (!leadId) {
    return <LeadPicker onSelect={(picked) => { setLead(picked); updateParams({ leadId: picked.id, q: '' }); }} />;
  }

  const changeLead = () => updateParams({ leadId: '', q: '' });

  if (error) {
    return (
      <>
        <Alert variant="error">{error}</Alert>
        <Button onClick={changeLead}>Select another lead</Button>
      </>
    );
  }
  if (!current) return <div style={{ ...muted, textAlign: 'center', padding: '60px' }}>Loading lead...</div>;

  return (
    <div>
      <Card padding="16px 20px" style={{ marginBottom: '20px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontSize: '12px', color: colors.textSecondary }}>Adding an application for</div>
            <div style={{ fontWeight: '600', color: colors.textPrimary }}>{current.fullName || 'Unknown'}</div>
            <div style={{ fontSize: '12px', color: colors.textSecondary }}>
              {[current.email, current.phone].filter(Boolean).join(' · ')}
            </div>
          </div>
          <Button variant="secondary" size="small" onClick={changeLead}>Change lead</Button>
        </div>
      </Card>
      {current.isReadOnly ? (
        <DeletedLeadBanner title="This lead deleted their account">
          Applications can no longer be added for them.
        </DeletedLeadBanner>
      ) : (
        <CoursePicker
          key={leadId}
          leadId={leadId}
          initialQuery={params.get('q') ?? ''}
          onQueryChange={(q) => updateParams({ q }, { replace: true })}
        />
      )}
    </div>
  );
};

export default AddApplication;
