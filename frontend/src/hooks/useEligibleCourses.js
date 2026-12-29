import { useCallback, useEffect, useRef, useState } from 'react';
import { courseService } from '../services';

const EMPTY_PAGE = { cursor: null, hasNext: false };

// Courses for a given lead: only the ones they are eligible for by default
// (New Application modals), or every course with listType ALL_COURSES (Add
// Application page).
//
// Loads as soon as it is enabled with a leadId (blank query = browse every
// eligible course), re-searches on query change after a short debounce, and
// pages with the response cursor. Results are cleared whenever the lead
// changes, and a response for an older lead/query is ignored.
//
// `criteria` is an optional buildCourseQuery() result (advanced filters). Keep
// its reference stable between renders: a new object triggers a new search.
export default function useEligibleCourses({ leadId, query, enabled, listType, criteria }) {
  const [courses, setCourses] = useState([]);
  const [pageInfo, setPageInfo] = useState(EMPTY_PAGE);
  const [academicFormStatus, setAcademicFormStatus] = useState(null);
  const [searching, setSearching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [loadMoreError, setLoadMoreError] = useState('');
  // Set once a search for the current lead/query has finished, so the
  // empty state isn't shown before the first response arrives.
  const [loaded, setLoaded] = useState(false);
  const requestRef = useRef(0);

  const active = !!(enabled && leadId);
  const trimmed = (query ?? '').trim();

  // Clear immediately when the lead changes or the picker closes.
  useEffect(() => {
    requestRef.current += 1;
    setCourses([]);
    setPageInfo(EMPTY_PAGE);
    setAcademicFormStatus(null);
    setError('');
    setLoadMoreError('');
    setLoaded(false);
    setSearching(false);
    setLoadingMore(false);
  }, [leadId, active]);

  useEffect(() => {
    if (!active) return undefined;
    const requestId = ++requestRef.current;
    setLoaded(false);
    const timer = setTimeout(async () => {
      setSearching(true);
      setError('');
      setLoadMoreError('');
      try {
        const res = await courseService.search({ ...criteria, searchText: trimmed, leadId, listType });
        if (requestId !== requestRef.current) return;
        setCourses(res.courses);
        setPageInfo({ cursor: res.pagination?.cursor ?? null, hasNext: !!res.pagination?.hasNext });
        setAcademicFormStatus(res.academicFormStatus);
      } catch (err) {
        if (requestId !== requestRef.current) return;
        console.error('Failed to search eligible courses:', err);
        setCourses([]);
        setPageInfo(EMPTY_PAGE);
        setError(err?.message || 'Could not load courses. Please try again.');
      } finally {
        if (requestId === requestRef.current) {
          setSearching(false);
          setLoaded(true);
        }
      }
    }, trimmed ? 350 : 0);
    return () => clearTimeout(timer);
  }, [active, leadId, trimmed, listType, criteria]);

  const loadMore = useCallback(async () => {
    // Not while a new search is pending: this cursor belongs to the old one.
    if (!active || !loaded || !pageInfo.hasNext || !pageInfo.cursor || loadingMore) return;
    const requestId = requestRef.current;
    setLoadingMore(true);
    setLoadMoreError('');
    try {
      const res = await courseService.search({
        ...criteria, searchText: trimmed, leadId, listType, cursor: pageInfo.cursor,
      });
      if (requestId !== requestRef.current) return;
      setCourses((prev) => [...prev, ...res.courses]);
      setPageInfo({ cursor: res.pagination?.cursor ?? null, hasNext: !!res.pagination?.hasNext });
    } catch (err) {
      if (requestId !== requestRef.current) return;
      console.error('Failed to load more courses:', err);
      setLoadMoreError(err?.message || 'Could not load more courses. Please try again.');
    } finally {
      setLoadingMore(false);
    }
  }, [active, loaded, leadId, trimmed, listType, criteria, pageInfo, loadingMore]);

  return {
    courses, hasNext: pageInfo.hasNext, academicFormStatus, searching, loadingMore, loaded, error, loadMoreError, loadMore,
  };
}
