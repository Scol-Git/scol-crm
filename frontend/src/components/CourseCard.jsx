import { GraduationCap, MapPin, Clock, Wallet, Award } from 'lucide-react';
import { colors } from '../theme';
import Card from './Card';
import Badge from './Badge';
import DraftBadge from './DraftBadge';

const money = (amount, currency) => {
  if (amount == null) return null;
  const n = Number(amount);
  if (Number.isNaN(n)) return String(amount);
  return `${currency ? `${currency} ` : ''}${n.toLocaleString()}`;
};

// Course search result, shared by the Courses and Add Application pages.
//
// `alreadyApplied` and `notEligible` are only for lead-scoped lists. An
// already-applied card can't be opened; `notEligible` is just a label.
const CourseCard = ({ course, onOpen, onOpenUniversity, alreadyApplied = false, notEligible = false }) => {
  const open = () => { if (!alreadyApplied) onOpen(); };

  return (
    <Card
      padding="0"
      style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
    >
      <div
        role="button"
        tabIndex={alreadyApplied ? -1 : 0}
        aria-disabled={alreadyApplied || undefined}
        title={alreadyApplied ? 'This lead has already applied to this course intake' : undefined}
        onClick={open}
        onKeyDown={(e) => { if (e.key === 'Enter') open(); }}
        style={{
          cursor: alreadyApplied ? 'not-allowed' : 'pointer',
          opacity: alreadyApplied ? 0.6 : 1,
          display: 'flex', flexDirection: 'column', flex: 1,
        }}
      >
        {/* Cover */}
        <div style={{ height: '150px', backgroundColor: colors.appBg, position: 'relative', overflow: 'hidden' }}>
          {course.imgUrl ? (
            <img
              src={course.imgUrl}
              alt=""
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: colors.textMuted }}>
              <GraduationCap size={36} />
            </div>
          )}
          {!course.isPublished && (
            <DraftBadge style={{ position: 'absolute', top: '10px', left: '10px' }} />
          )}
          {course.intake?.name && (
            <span style={{
              position: 'absolute', top: '10px', right: '10px',
              backgroundColor: 'rgba(0,0,0,0.65)', color: '#fff',
              padding: '4px 10px', borderRadius: '9999px', fontSize: '11px', fontWeight: '600',
            }}>
              {course.intake.name}
            </span>
          )}
        </div>

        <div style={{ padding: '16px', flex: 1, display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h3 style={{ margin: 0, fontSize: '16px', color: colors.textPrimary, lineHeight: 1.35 }}>
            {course.name}
          </h3>
          {course.programmeName && (
            <div style={{ fontSize: '13px', color: colors.textSecondary, marginTop: '-4px' }}>
              {course.programmeName}
            </div>
          )}

          {/* University - clickable, stops propagation */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {course.university.logoUrl && (
              <img
                src={course.university.logoUrl}
                alt=""
                style={{ width: '22px', height: '22px', objectFit: 'contain', flexShrink: 0 }}
                onError={(e) => { e.currentTarget.style.display = 'none'; }}
              />
            )}
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onOpenUniversity(); }}
              onKeyDown={(e) => e.stopPropagation()}
              style={{
                border: 'none',
                background: 'transparent',
                padding: 0,
                color: colors.brandPrimary,
                fontWeight: '600',
                fontSize: '13px',
                fontFamily: 'inherit',
                cursor: 'pointer',
                textAlign: 'left',
                textDecoration: 'underline',
              }}
            >
              {course.university.name || 'Unknown university'}
            </button>
          </div>

          {(course.university.city || course.university.country) && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: colors.textSecondary }}>
              <MapPin size={13} />
              {[course.university.city, course.university.country].filter(Boolean).join(', ')}
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', fontSize: '12px', color: colors.textSecondary, marginTop: 'auto', paddingTop: '6px' }}>
            {money(course.tuitionFee, course.currency) && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <Wallet size={13} /> {money(course.tuitionFee, course.currency)}
              </span>
            )}
            {course.durationMonths != null && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <Clock size={13} /> {course.durationMonths} mo
              </span>
            )}
          </div>

          {(course.hasScholarship || alreadyApplied || notEligible) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {course.hasScholarship && (
                <Badge variant="success" size="small">
                  <Award size={11} style={{ marginRight: '4px' }} /> Scholarship
                </Badge>
              )}
              {alreadyApplied && <Badge variant="info" size="small">Already applied</Badge>}
              {notEligible && <Badge variant="warning" size="small">Not eligible</Badge>}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
};

export default CourseCard;
