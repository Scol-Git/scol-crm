import { useEffect, useMemo, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Card, Button, Select, Alert, DeletedLeadBanner } from '../../components';
import { useToast } from '../../context';
import { applicationService, leadService } from '../../services';
import { getIntakeOptions, pickInitialIntake } from '../../utils/intakes';
import { colors } from '../../theme';

// Last step of Add Application: choose an intake of `course` and create the
// application for the lead. Eligibility is deliberately not checked.
//
// `course` is courseDetails from GET /crm/courses/{id}. Its courseId is the
// real course id the create endpoint needs; the id in the URL is the intake's.
const ApplyPanel = ({ leadId, course, cardIntake }) => {
  const navigate = useNavigate();
  const toast = useToast();
  const [lead, setLead] = useState(null);
  const [leadError, setLeadError] = useState('');
  const options = useMemo(() => getIntakeOptions(course), [course]);
  const [intake, setIntake] = useState(() => pickInitialIntake(options, cardIntake));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!leadId) return undefined;
    let cancelled = false;
    leadService.getById(leadId)
      .then((data) => { if (!cancelled) setLead(data); })
      .catch((err) => {
        console.error('Failed to load lead:', err);
        if (!cancelled) setLeadError(err.message || 'Failed to load this lead.');
      });
    return () => { cancelled = true; };
  }, [leadId]);

  if (!leadId || leadError) {
    return (
      <Alert variant={leadError ? 'error' : 'info'} style={{ marginBottom: '24px' }}>
        {leadError || 'Select a lead before adding an application.'}
        {' '}
        <Link to="/add-application" style={{ textDecoration: 'underline' }}>Select a lead</Link>
      </Alert>
    );
  }

  if (lead?.isReadOnly) {
    return (
      <DeletedLeadBanner title="This lead deleted their account">
        Applications can no longer be added for them.
      </DeletedLeadBanner>
    );
  }

  const leadName = lead?.fullName || lead?.email || lead?.phone || 'this lead';
  const universityId = course.university?.uniId || course.university?.id || course.universityId;

  const handleCreate = async () => {
    const selected = options.find((o) => o.value === intake);
    if (!selected) return;
    if (!universityId || !course.courseId) {
      setError('This course is missing details needed to create an application.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await applicationService.createWithoutEligibilityCheck(leadId, {
        universityId,
        courseId: course.courseId,
        intake: { intakeMonth: selected.month, intakeYear: selected.year },
      });
      toast.success(`Application added for ${leadName}: ${course.courseName}, ${selected.label}.`);
      navigate('/applications');
    } catch (err) {
      console.error('Failed to create application:', err);
      setError(err.message || 'Failed to create the application.');
      setSaving(false);
    }
  };

  return (
    <Card title={lead ? `Apply for ${leadName}` : 'Loading lead...'} style={{ marginBottom: '24px' }}>
      <Alert variant="error" onDismiss={() => setError('')}>{error}</Alert>
      {options.length === 0 ? (
        <p style={{ margin: 0, color: colors.textSecondary }}>
          This course has no upcoming intakes, so an application can&apos;t be created.
        </p>
      ) : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'flex-end' }}>
          <Select
            label="Intake"
            value={intake}
            onChange={(e) => setIntake(e.target.value)}
            options={options.map((o) => ({ value: o.value, label: o.label }))}
            placeholder="Select an intake"
            containerStyle={{ marginBottom: 0, minWidth: '220px' }}
          />
          <Button onClick={handleCreate} disabled={saving || !lead || !intake}>
            {saving ? 'Creating...' : 'Create Application'}
          </Button>
        </div>
      )}
    </Card>
  );
};

export default ApplyPanel;
