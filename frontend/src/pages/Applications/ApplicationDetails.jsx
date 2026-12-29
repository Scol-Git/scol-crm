import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle,
  AlertCircle,
  MessageSquare,
  Download,
  Upload,
  Pencil,
  Trash2,
} from 'lucide-react';
import { Card, Button, Badge, Modal, Select, Alert, DeletedLeadBanner } from '../../components';
import { applicationService, leadService } from '../../services';
import {
  APPLICATION_STATUS,
  applicationStatusVariant,
  APPLICATION_STAGE,
  applicationStageVariant,
  documentStatusVariant,
  getStageAllowedStatuses,
} from '../../services/mappers';
import { colors } from '../../theme';

// CrmApplicationActivityItemDto (verified live): the timestamp is `occurredAt`
// and the person is `actor.displayName`.
const normalizeActivity = (raw = {}) => ({
  id: raw.activityId ?? `${raw.occurredAt}-${raw.title}`,
  type: raw.activityType ?? null,
  title: raw.title ?? raw.activityType ?? 'Activity',
  description: raw.description ?? raw.remarks ?? '',
  actor: raw.actor?.displayName ?? null,
  date: raw.occurredAt ?? null,
});

// application detail's documentCheckLists returns [{ stageCode, stageName,
// order, documentChecklistItems: [{ documentType: { documentTypeId,
// documentTypeCode, documentTypeName }, isRequired, isMultipleAllowed,
// overallStatus, allowedMimeTypes, maxFileSizeBytes, uploadedDocuments:
// [{ applicationDocumentId, fileName, overallStatus, fileSizeBytes, createdAt, remarks }] }] }] -- verified live.
const normalizeDocumentRequirement = (raw = {}, stageCode, stageName) => {
  const dt = raw.documentType ?? {};
  const documentTypeId = dt.documentTypeId ?? null;
  const uploadedDocuments = (raw.uploadedDocuments ?? []).map((d) => ({
    id: d.applicationDocumentId,
    fileName: d.fileName,
    status: d.overallStatus,
    fileSizeBytes: d.fileSizeBytes ?? null,
    createdAt: d.createdAt ?? null,
    remarks: d.remarks ?? null,
  }));

  let label = dt.documentTypeName ?? 'Document';
  if (label.trim().toLowerCase() === 'other documents' && stageName) {
    label = `Other Documents (${stageName})`;
  }

  return {
    documentTypeId,
    key: documentTypeId,
    stageCode,
    stageName,
    label,
    code: dt.documentTypeCode ?? null,
    required: !!raw.isRequired,
    isMultipleAllowed: !!raw.isMultipleAllowed,
    status: raw.overallStatus ?? 'PENDING',
    allowedMimeTypes: raw.allowedMimeTypes ?? null,
    maxFileSizeBytes: raw.maxFileSizeBytes ?? null,
    uploadedDocuments,
  };
};

// The list/create payloads key the note by `noteId`, not `id`. Reading `id`
// left every note with an undefined id, which made `editingNote?.id === note.id`
// true for all of them (undefined === undefined) - so every note rendered
// permanently in edit mode and Edit/Resolve/Delete were unreachable.
// The backend rejects these status changes without remarks (verified live):
//   ON_HOLD                        -> "Remarks are required for this application status"
//   COMPLETED/REJECTED/CANCELLED   -> "Remarks are required when moving to a
//                                      terminal application status"
// A stage change needs remarks whenever it moves backwards.
const STATUSES_REQUIRING_REMARKS = ['ON_HOLD', 'COMPLETED', 'REJECTED', 'CANCELLED'];

const normalizeNote = (raw) => ({
  id: raw.noteId ?? raw.id ?? null,
  description: raw.description,
  isResolved: !!raw.isResolved,
  createdAt: raw.createdAt ?? null,
});

// stage-progress returns { totalStages, completedStages, currentStage,
// progressBarItems: [{ stageCode, stageName, order, state }] } where state is
// COMPLETED | CURRENT | UPCOMING -- verified live.
const normalizeStageProgress = (raw) => {
  const list = Array.isArray(raw) ? raw : raw?.progressBarItems ?? raw?.stages ?? raw?.items ?? [];
  if (!Array.isArray(list) || list.length === 0) return [];
  return list
    .map((s2) => {
      const value = s2.stageCode ?? s2.stage ?? s2.value ?? s2.code;
      if (!value) return null;
      const state = String(s2.state ?? '').toUpperCase();
      return {
        value,
        label: s2.stageName ?? APPLICATION_STAGE.label(value),
        order: s2.order ?? 0,
        completed: state ? state === 'COMPLETED' : !!(s2.completed ?? s2.isCompleted),
        current: state ? state === 'CURRENT' : !!(s2.current ?? s2.isCurrent),
      };
    })
    .filter(Boolean)
    .sort((x, y) => x.order - y.order);
};

const ApplicationDetails = () => {
  const { id: applicationId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const searchParams = new URLSearchParams(location.search);
  const initialLeadId = searchParams.get('leadId') || location.state?.leadId || null;

  const [leadId, setLeadId] = useState(initialLeadId);
  const [application, setApplication] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [activities, setActivities] = useState([]);
  const [notes, setNotes] = useState([]);
  const [stageProgress, setStageProgress] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);

  const [showStatusModal, setShowStatusModal] = useState(false);
  const [statusModalError, setStatusModalError] = useState('');
  const [newStatus, setNewStatus] = useState('');
  const [showStageModal, setShowStageModal] = useState(false);
  const [stageModalError, setStageModalError] = useState('');
  const [newStage, setNewStage] = useState('');
  const [remarks, setRemarks] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [savingAction, setSavingAction] = useState(false);
  const [docBusyKey, setDocBusyKey] = useState(null);
  const [editingNote, setEditingNote] = useState(null);
  const [editingNoteText, setEditingNoteText] = useState('');
  const [rejectModalDoc, setRejectModalDoc] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  // The owning lead deleted their account: the application is read-only
  // (writes return 409 LEAD_NOT_EDITABLE). Downloads stay available.
  const [leadDeletedAt, setLeadDeletedAt] = useState(null);
  const [readOnly, setReadOnly] = useState(false);

  const modalStatusOptions = useMemo(() => {
    if (!application?.stage) return APPLICATION_STATUS.options;
    const allowed = getStageAllowedStatuses(application.stage);
    return APPLICATION_STATUS.options.filter((opt) => allowed.includes(opt.value));
  }, [application?.stage]);

  useEffect(() => {
    loadApplication();

    const handleResize = () => {
      setIsMobile(window.innerWidth < 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [applicationId]);

  const loadApplication = async () => {
    setLoading(true);
    setError('');
    try {
      // The API is nested under /crm/leads/{leadId}/applications/{applicationId} -
      // leadId normally arrives via URL query param (?leadId=) or navigation state.
      // On a direct URL visit without leadId, page through the list to find the owning lead.
      let resolvedLeadId = searchParams.get('leadId') || location.state?.leadId || leadId || null;
      if (!resolvedLeadId) {
        resolvedLeadId = await applicationService.findLeadId(applicationId);
      }
      if (!resolvedLeadId) {
        setApplication(null);
        setError('Could not find the lead this application belongs to.');
        return;
      }
      setLeadId(resolvedLeadId);

      const [appData, activityList, noteList, progress, leadProfile] = await Promise.all([
        applicationService.getById(resolvedLeadId, applicationId),
        applicationService.getActivities(resolvedLeadId, applicationId).catch(() => []),
        applicationService.getNotes(resolvedLeadId, applicationId).catch(() => []),
        applicationService.getStageProgress(resolvedLeadId, applicationId).catch(() => null),
        // The application detail DTO carries no leadInfo, so the Applicant field
        // was always "-". Pull the name from the lead profile instead.
        leadService.getProfile(resolvedLeadId).catch(() => null),
      ]);

      setReadOnly(!!leadProfile?.isReadOnly);
      setLeadDeletedAt(leadProfile?.deletedAt ?? null);
      const personal = leadProfile?.personal ?? null;
      setApplication(personal
        ? {
          ...appData,
          lead: {
            ...(appData.lead ?? {}),
            fullName: appData.lead?.fullName ?? personal.fullName ?? null,
            email: appData.lead?.email ?? personal.email ?? null,
            phone: appData.lead?.phone ?? personal.phoneNumber ?? null,
          },
        }
        : appData);
      setDocuments((appData.documentCheckLists ?? []).flatMap((stage) =>
        (stage.documentChecklistItems ?? []).map((item) =>
          normalizeDocumentRequirement(item, stage.stageCode, stage.stageName))));
      setActivities((Array.isArray(activityList) ? activityList : []).map(normalizeActivity));
      setNotes((Array.isArray(noteList) ? noteList : []).map(normalizeNote));
      setStageProgress(normalizeStageProgress(progress));
    } catch (err) {
      console.error('Failed to load application:', err);
      setError(err.message || 'Failed to load this application.');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateStatus = async () => {
    if (!newStatus || !leadId) return;
    setSavingAction(true);
    setStatusModalError('');
    try {
      await applicationService.changeStatus(leadId, applicationId, { toStatus: newStatus, remarks: remarks.trim() || undefined });
      setShowStatusModal(false);
      setNewStatus('');
      setRemarks('');
      setStatusModalError('');
      loadApplication();
    } catch (err) {
      console.error('Failed to update status:', err);
      setStatusModalError(err.message || 'Failed to update status. Please try again.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleUpdateStage = async () => {
    if (!newStage || !leadId) return;
    setSavingAction(true);
    setStageModalError('');
    try {
      await applicationService.changeStage(leadId, applicationId, { toStage: newStage, remarks: remarks.trim() || undefined });
      setShowStageModal(false);
      setNewStage('');
      setRemarks('');
      setStageModalError('');
      loadApplication();
    } catch (err) {
      console.error('Failed to update stage:', err);
      setStageModalError(err.message || 'Failed to update stage. Please try again.');
    } finally {
      setSavingAction(false);
    }
  };

  // --- Documents -----------------------------------------------------------

  const docRowKey = (doc, uploadedDoc) => `${doc.key}-${uploadedDoc.id}`;

  const handleDocumentStatus = async (doc, uploadedDoc, toStatus) => {
    if (!leadId || !uploadedDoc) return;

    if (toStatus === 'REJECTED') {
      setRejectModalDoc({ doc, uploadedDoc });
      setRejectReason('');
      return;
    }

    setDocBusyKey(docRowKey(doc, uploadedDoc));
    setActionError('');
    try {
      await applicationService.changeDocumentStatus(leadId, applicationId, uploadedDoc.id, {
        toStatus,
        remarks: undefined,
      });
      await loadApplication();
    } catch (err) {
      console.error('Failed to change document status:', err);
      setActionError(err.message || 'Failed to update the document status.');
    } finally {
      setDocBusyKey(null);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectModalDoc || !leadId) return;
    const { doc, uploadedDoc } = rejectModalDoc;
    setDocBusyKey(docRowKey(doc, uploadedDoc));
    setActionError('');
    try {
      await applicationService.changeDocumentStatus(leadId, applicationId, uploadedDoc.id, {
        toStatus: 'REJECTED',
        remarks: rejectReason.trim() || undefined,
      });
      setRejectModalDoc(null);
      setRejectReason('');
      await loadApplication();
    } catch (err) {
      console.error('Failed to reject document:', err);
      setActionError(err.message || 'Failed to update the document status.');
    } finally {
      setDocBusyKey(null);
    }
  };

  const handleDownload = async (doc, uploadedDoc) => {
    if (!leadId || !uploadedDoc) return;
    setDocBusyKey(docRowKey(doc, uploadedDoc));
    setActionError('');
    try {
      const res = await applicationService.getDocumentDownload(leadId, applicationId, uploadedDoc.id);
      const url = typeof res === 'string' ? res : res?.downloadUrl ?? res?.url ?? res?.signedUrl;
      if (!url) throw new Error('The server did not return a download link.');
      window.open(url, '_blank', 'noopener');
    } catch (err) {
      console.error('Failed to download document:', err);
      setActionError(err.message || 'Failed to download the document.');
    } finally {
      setDocBusyKey(null);
    }
  };

  // Uploads one requirement's files sequentially - avoids racing multiple PUTs
  // against the same presigned-URL flow and keeps failures attributable per file.
  const handleUpload = async (doc, files) => {
    if (!leadId || !files?.length || !doc.documentTypeId) return;
    setDocBusyKey(doc.key);
    setActionError('');
    const failed = [];
    for (const file of files) {
      if (doc.maxFileSizeBytes && file.size > doc.maxFileSizeBytes) {
        failed.push(`${file.name} (exceeds ${Math.round(doc.maxFileSizeBytes / (1024 * 1024))} MB limit)`);
        continue;
      }
      try {
        await applicationService.uploadDocument(leadId, applicationId, doc.documentTypeId, file);
      } catch (err) {
        console.error('Failed to upload document:', err);
        const serverReason = err.response?.data?.message || err.message;
        failed.push(`${file.name} (${serverReason})`);
      }
    }
    if (failed.length) setActionError(`Failed to upload: ${failed.join(', ')}`);
    await loadApplication();
    setDocBusyKey(null);
  };

  // --- Notes ---------------------------------------------------------------

  const handleSaveNoteEdit = async () => {
    if (!leadId || !editingNote || !editingNoteText.trim()) return;
    setSavingAction(true);
    setActionError('');
    try {
      await applicationService.updateNote(leadId, applicationId, editingNote.id, {
        description: editingNoteText.trim(),
      });
      setEditingNote(null);
      setEditingNoteText('');
      await loadApplication();
    } catch (err) {
      console.error('Failed to update note:', err);
      setActionError(err.message || 'Failed to update the note.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleToggleNoteResolved = async (note) => {
    if (!leadId) return;
    setActionError('');
    try {
      await applicationService.updateNote(leadId, applicationId, note.id, { isResolved: !note.isResolved });
      await loadApplication();
    } catch (err) {
      console.error('Failed to update note:', err);
      setActionError(err.message || 'Failed to update the note.');
    }
  };

  const handleDeleteNote = async (note) => {
    if (!leadId) return;
    if (!window.confirm('Delete this note? This cannot be undone.')) return;
    setActionError('');
    try {
      await applicationService.deleteNote(leadId, applicationId, note.id);
      await loadApplication();
    } catch (err) {
      console.error('Failed to delete note:', err);
      setActionError(err.message || 'Failed to delete the note.');
    }
  };

  const handleAddNote = async () => {
    if (!noteContent.trim() || !leadId) return;
    setSavingAction(true);
    setActionError('');
    try {
      await applicationService.addNote(leadId, applicationId, { description: noteContent.trim() });
      setNoteContent('');
      loadApplication();
    } catch (err) {
      console.error('Failed to add note:', err);
      setActionError(err.message || 'Failed to add note. Please try again.');
    } finally {
      setSavingAction(false);
    }
  };

  // The backend rejects these without remarks, so require them up front rather
  // than letting the user discover it via a 400.
  const statusNeedsRemarks = STATUSES_REQUIRING_REMARKS.includes(newStatus);

  // A stage move needs remarks when it goes backwards. stage-progress gives the
  // authoritative order; without it we cannot tell, so we don't force it.
  const stageOrder = (code) => stageProgress.find((s) => s.value === code)?.order ?? null;
  const currentStageOrder = stageOrder(application?.stage);
  const targetStageOrder = stageOrder(newStage);
  const stageNeedsRemarks =
    currentStageOrder != null && targetStageOrder != null && targetStageOrder < currentStageOrder;

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '400px' }}>
        <div style={{ color: colors.textSecondary }}>Loading application details...</div>
      </div>
    );
  }

  if (!application) {
    return (
      <div style={{ maxWidth: '520px', margin: '40px auto', textAlign: 'center' }}>
        <h2 style={{ color: colors.textPrimary }}>Application not found</h2>
        {error && <Alert variant="error" style={{ textAlign: 'left', marginTop: '16px' }}>{error}</Alert>}
        <Button onClick={() => navigate('/applications')} style={{ marginTop: '16px' }}>
          Back to Applications
        </Button>
      </div>
    );
  }

  // Prefer this application's real progress from /stage-progress; fall back to
  // the generic stage list only when the endpoint gives us nothing.
  const usingLiveProgress = stageProgress.length > 0;
  const stageSteps = usingLiveProgress ? stageProgress : APPLICATION_STAGE.options;
  const currentStepIndex = usingLiveProgress
    ? (() => {
        const explicit = stageSteps.findIndex((s) => s.current);
        if (explicit >= 0) return explicit;
        const byStage = stageSteps.findIndex((s) => s.value === application.stage);
        if (byStage >= 0) return byStage;
        const lastCompleted = stageSteps.map((s) => !!s.completed).lastIndexOf(true);
        return lastCompleted;
      })()
    : stageSteps.findIndex((s) => s.value === application.stage);
  const isStepCompleted = (step, index) =>
    usingLiveProgress && step.completed !== undefined ? step.completed : index <= currentStepIndex;
  const isRejectedOrCancelled = ['REJECTED', 'CANCELLED'].includes(application.status);

  return (
    <div>
      {/* Back Button */}
      <button
        onClick={() => navigate('/applications')}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          backgroundColor: 'transparent',
          border: 'none',
          color: colors.textSecondary,
          cursor: 'pointer',
          marginBottom: '24px',
          fontSize: '14px',
          fontFamily: 'inherit',
          padding: 0,
        }}
      >
        <ArrowLeft size={18} />
        Back to Applications
      </button>

      <Alert variant="error" onDismiss={() => setError('')}>{error}</Alert>
      <Alert variant="error" onDismiss={() => setActionError('')}>{actionError}</Alert>
      {readOnly && (
        <DeletedLeadBanner
          title={`Applicant account deleted${leadDeletedAt
            ? ` on ${new Date(leadDeletedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`
            : ''}`}
        >
          This application is read-only. You can still view it and download its documents.
        </DeletedLeadBanner>
      )}

      {/* Header */}
      <Card style={{ marginBottom: '24px' }} padding={isMobile ? '20px' : '32px'}>
        <div style={{
          display: 'flex',
          flexDirection: isMobile ? 'column' : 'row',
          justifyContent: 'space-between',
          alignItems: isMobile ? 'stretch' : 'flex-start',
          gap: isMobile ? '16px' : '0',
        }}>
          <div>
            <div style={{
              display: 'flex',
              flexDirection: isMobile ? 'column' : 'row',
              alignItems: isMobile ? 'flex-start' : 'center',
              gap: '12px',
              marginBottom: '8px'
            }}>
              <h1 style={{ margin: 0, fontSize: isMobile ? '20px' : '24px', color: colors.textPrimary }}>
                {application.course?.courseName || 'Application'}
              </h1>
              <Badge variant={applicationStatusVariant(application.status)} size="large">
                {APPLICATION_STATUS.label(application.status)}
              </Badge>
              {application.stage && (
                <Badge variant={applicationStageVariant(application.stage)} size="large">
                  {APPLICATION_STAGE.label(application.stage)}
                </Badge>
              )}
            </div>
            <p style={{ margin: 0, color: colors.textSecondary, fontSize: isMobile ? '14px' : '16px' }}>
              {application.university?.uniName}
            </p>
            <div style={{
              marginTop: '16px',
              display: 'flex',
              flexDirection: isMobile ? 'column' : 'row',
              gap: isMobile ? '12px' : '24px'
            }}>
              <div>
                <span style={{ fontSize: '12px', color: colors.textSecondary }}>Applicant</span>
                <div style={{ fontWeight: '500', color: colors.textPrimary }}>
                  {application.lead?.fullName || '-'}
                </div>
              </div>
              <div>
                <span style={{ fontSize: '12px', color: colors.textSecondary }}>Applied Date</span>
                <div style={{ fontWeight: '500', color: colors.textPrimary }}>
                  {application.appliedDate ? new Date(application.appliedDate).toLocaleDateString() : '-'}
                </div>
              </div>
              <div>
                <span style={{ fontSize: '12px', color: colors.textSecondary }}>Last Updated</span>
                <div style={{ fontWeight: '500', color: colors.textPrimary }}>
                  {application.lastUpdated ? new Date(application.lastUpdated).toLocaleDateString() : '-'}
                </div>
              </div>
            </div>
          </div>
          {!readOnly && <div style={{
            display: 'flex',
            flexDirection: isMobile ? 'column' : 'row',
            gap: '12px'
          }}>
            <Button
              variant="secondary"
              onClick={() => { setNewStage(application.stage || ''); setShowStageModal(true); }}
              style={{ width: isMobile ? '100%' : 'auto' }}
            >
              Update Stage
            </Button>
            <Button
              onClick={() => { setNewStatus(application.status || ''); setShowStatusModal(true); }}
              style={{ width: isMobile ? '100%' : 'auto' }}
            >
              Update Status
            </Button>
          </div>}
        </div>
      </Card>

      {/* Stage Progress */}
      {!isRejectedOrCancelled && currentStepIndex >= 0 && (
        <Card title="Application Progress" style={{ marginBottom: '24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 0', overflowX: 'auto' }}>
            {stageSteps.map((step, index) => {
              const isCompleted = isStepCompleted(step, index);
              const isCurrent = index === currentStepIndex;

              return (
                <React.Fragment key={step.value}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1, position: 'relative', minWidth: '64px' }}>
                    <div
                      style={{
                        width: isMobile ? '28px' : '36px',
                        height: isMobile ? '28px' : '36px',
                        borderRadius: '50%',
                        backgroundColor: isCurrent ? colors.brandPrimary : (isCompleted ? colors.success : colors.appBg),
                        border: isCurrent
                          ? `2px solid ${colors.brandPrimary}`
                          : `2px solid ${isCompleted ? colors.success : colors.borderLight}`,
                        boxShadow: isCurrent ? '0 0 0 4px #e0e7ff' : 'none',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: (isCurrent || isCompleted) ? '#fff' : colors.textSecondary,
                        transition: 'all 0.3s ease',
                        zIndex: 2,
                        fontSize: '11px',
                        fontWeight: '600',
                      }}
                    >
                      {index + 1}
                    </div>
                    <span
                      style={{
                        marginTop: '8px',
                        fontSize: isMobile ? '10px' : '11px',
                        fontWeight: isCurrent ? '700' : (isCompleted ? '500' : '400'),
                        color: isCurrent ? colors.brandPrimary : (isCompleted ? colors.textPrimary : colors.textSecondary),
                        textAlign: 'center',
                        maxWidth: '80px',
                      }}
                    >
                      {step.label}
                    </span>
                    {isCurrent && (
                      <span
                        style={{
                          fontSize: '10px',
                          color: colors.brandPrimary,
                          fontWeight: '600',
                          backgroundColor: '#eef2ff',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          marginTop: '2px',
                        }}
                      >
                        Current
                      </span>
                    )}
                  </div>
                  {index < stageSteps.length - 1 && (
                    <div
                      style={{
                        flex: 1,
                        minWidth: '16px',
                        height: '2px',
                        backgroundColor: index < currentStepIndex ? colors.success : colors.borderLight,
                        marginBottom: isMobile ? '20px' : '24px',
                        zIndex: 1,
                      }}
                    />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </Card>
      )}

      {/* Main Content Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '2fr 1fr', gap: isMobile ? '16px' : '24px' }}>
        {/* Left Column */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Documents */}
          <Card title="Documents">
            {documents.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {documents.map((doc) => {
                  const requirementBusy = docBusyKey === doc.key;
                  // Once a single-file requirement has its one file, hide the
                  // upload control - a new file has to replace it via Delete
                  // first. Multi-file requirements can always add more.
                  const canUploadMore = doc.isMultipleAllowed || doc.uploadedDocuments.length === 0;

                  return (
                    <div
                      key={doc.key}
                      style={{
                        padding: '12px 16px',
                        backgroundColor: colors.appBg,
                        borderRadius: '8px',
                        opacity: requirementBusy ? 0.6 : 1,
                      }}
                    >
                      <div style={{
                        display: 'flex',
                        flexDirection: isMobile ? 'column' : 'row',
                        alignItems: isMobile ? 'stretch' : 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                      }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', minWidth: 0 }}>
                          <span style={{ color: colors.textPrimary }}>{doc.label}</span>
                          {doc.required && <Badge variant="warning" size="small">Required</Badge>}
                          {doc.isMultipleAllowed && <Badge size="small">Multiple allowed</Badge>}
                          <Badge variant={documentStatusVariant(doc.status)}>
                            {doc.status?.replace(/_/g, ' ') || 'Pending'}
                          </Badge>
                        </div>

                        {!readOnly && doc.documentTypeId && canUploadMore && (
                          <label
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              fontSize: '13px',
                              color: colors.textSecondary,
                              cursor: requirementBusy ? 'default' : 'pointer',
                              padding: '4px 8px',
                              flexShrink: 0,
                            }}
                          >
                            <Upload size={14} />
                            {doc.uploadedDocuments.length > 0 ? 'Add file' : 'Upload'}
                            <input
                              type="file"
                              multiple={doc.isMultipleAllowed}
                              accept={doc.allowedMimeTypes ?? undefined}
                              disabled={requirementBusy}
                              style={{ display: 'none' }}
                              onChange={(e) => {
                                const files = Array.from(e.target.files ?? []);
                                e.target.value = '';
                                if (files.length) handleUpload(doc, files);
                              }}
                            />
                          </label>
                        )}
                      </div>

                      {doc.uploadedDocuments.length > 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px' }}>
                          {doc.uploadedDocuments.map((uploadedDoc) => {
                            const fileBusy = docBusyKey === docRowKey(doc, uploadedDoc);
                            return (
                              <div
                                key={uploadedDoc.id}
                                style={{
                                  display: 'flex',
                                  flexDirection: isMobile ? 'column' : 'row',
                                  alignItems: isMobile ? 'stretch' : 'center',
                                  justifyContent: 'space-between',
                                  gap: '10px',
                                  padding: '8px 12px',
                                  backgroundColor: colors.contentSurface,
                                  borderRadius: '6px',
                                  opacity: fileBusy ? 0.6 : 1,
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                                  {uploadedDoc.status === 'VERIFIED' ? (
                                    <CheckCircle size={16} color={colors.success} style={{ flexShrink: 0 }} />
                                  ) : (
                                    <AlertCircle
                                      size={16}
                                      color={uploadedDoc.status === 'REJECTED' ? colors.error : colors.textMuted}
                                      style={{ flexShrink: 0 }}
                                    />
                                  )}
                                  <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                                    <span style={{ fontSize: '13px', color: colors.textPrimary, wordBreak: 'break-word', fontWeight: '500' }}>
                                      {uploadedDoc.fileName || 'Untitled file'}
                                    </span>
                                    <div style={{ display: 'flex', gap: '8px', fontSize: '11px', color: colors.textSecondary, marginTop: '2px', flexWrap: 'wrap' }}>
                                      {uploadedDoc.fileSizeBytes ? <span>{Math.round(uploadedDoc.fileSizeBytes / 1024)} KB</span> : null}
                                      {uploadedDoc.createdAt ? <span>Uploaded {new Date(uploadedDoc.createdAt).toLocaleDateString()}</span> : null}
                                    </div>
                                    {uploadedDoc.remarks && uploadedDoc.status === 'REJECTED' && (
                                      <div style={{ fontSize: '12px', color: colors.error, marginTop: '4px', fontStyle: 'italic' }}>
                                        Reason: {uploadedDoc.remarks}
                                      </div>
                                    )}
                                  </div>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', flexShrink: 0 }}>
                                  <Badge variant={documentStatusVariant(uploadedDoc.status)} size="small">
                                    {uploadedDoc.status?.replace(/_/g, ' ') || 'Pending'}
                                  </Badge>
                                  <Button variant="ghost" size="small" icon={Download} disabled={fileBusy} onClick={() => handleDownload(doc, uploadedDoc)}>
                                    Download
                                  </Button>
                                  {!readOnly && uploadedDoc.status !== 'VERIFIED' && (
                                    <Button variant="ghost" size="small" disabled={fileBusy} onClick={() => handleDocumentStatus(doc, uploadedDoc, 'VERIFIED')}>
                                      Verify
                                    </Button>
                                  )}
                                  {!readOnly && uploadedDoc.status !== 'REJECTED' && (
                                    <Button variant="ghost" size="small" disabled={fileBusy} onClick={() => handleDocumentStatus(doc, uploadedDoc, 'REJECTED')}>
                                      Reject
                                    </Button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p style={{ margin: '10px 0 0', fontSize: '12px', color: colors.textSecondary }}>No file uploaded yet.</p>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p style={{ color: colors.textSecondary, textAlign: 'center', padding: '20px' }}>
                No document requirements found for this application.
              </p>
            )}
          </Card>

          {/* Notes */}
          <Card title="Notes & Comments">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '16px' }}>
              {notes.length > 0 ? (
                notes.map((note, index) => (
                  <div key={note.id ?? index} style={{ padding: '16px', backgroundColor: colors.appBg, borderRadius: '8px' }}>
                    {/* Guard on a truthy id so a missing one can never match. */}
                    {editingNote && note.id && editingNote.id === note.id ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <textarea
                          value={editingNoteText}
                          onChange={(e) => setEditingNoteText(e.target.value)}
                          maxLength={1000}
                          style={{
                            width: '100%',
                            minHeight: '80px',
                            padding: '10px 12px',
                            borderRadius: '8px',
                            border: `1px solid ${colors.borderLight}`,
                            fontSize: '14px',
                            fontFamily: 'inherit',
                            resize: 'vertical',
                            boxSizing: 'border-box',
                          }}
                        />
                        <div style={{ display: 'flex', gap: '8px', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '12px', color: colors.textSecondary }}>{editingNoteText.length}/1000</span>
                          <div style={{ display: 'flex', gap: '8px' }}>
                            <Button
                              variant="ghost"
                              size="small"
                              onClick={() => { setEditingNote(null); setEditingNoteText(''); }}
                            >
                              Cancel
                            </Button>
                            <Button
                              size="small"
                              onClick={handleSaveNoteEdit}
                              disabled={savingAction || !editingNoteText.trim()}
                            >
                              {savingAction ? 'Saving...' : 'Save'}
                            </Button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                          <p style={{ margin: 0, color: colors.textPrimary, lineHeight: 1.6 }}>{note.description}</p>
                          {note.isResolved && <Badge variant="success" size="small">Resolved</Badge>}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginTop: '8px', flexWrap: 'wrap' }}>
                          {note.createdAt ? (
                            <span style={{ fontSize: '11px', color: colors.textMuted }}>
                              {new Date(note.createdAt).toLocaleString()}
                            </span>
                          ) : <span />}
                          {!readOnly && <div style={{ display: 'flex', gap: '4px' }}>
                            <Button variant="ghost" size="small" onClick={() => handleToggleNoteResolved(note)}>
                              {note.isResolved ? 'Reopen' : 'Resolve'}
                            </Button>
                            <Button
                              variant="ghost"
                              size="small"
                              icon={Pencil}
                              onClick={() => { setEditingNote(note); setEditingNoteText(note.description || ''); }}
                            >
                              Edit
                            </Button>
                            <Button variant="ghost" size="small" icon={Trash2} onClick={() => handleDeleteNote(note)}>
                              Delete
                            </Button>
                          </div>}
                        </div>
                      </>
                    )}
                  </div>
                ))
              ) : (
                <p style={{ margin: 0, color: colors.textSecondary }}>No notes yet.</p>
              )}
            </div>
            {!readOnly && <div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <textarea
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  maxLength={1000}
                  placeholder="Add a note..."
                  style={{
                    flex: 1,
                    minHeight: '44px',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: `1px solid ${colors.borderLight}`,
                    fontSize: '14px',
                    fontFamily: 'inherit',
                    resize: 'vertical'
                  }}
                />
                <Button icon={MessageSquare} onClick={handleAddNote} disabled={savingAction || !noteContent.trim()}>
                  Add
                </Button>
              </div>
              <div style={{ textAlign: 'right', fontSize: '12px', color: colors.textSecondary, marginTop: '4px' }}>
                {noteContent.length}/1000
              </div>
            </div>}
          </Card>
        </div>

        {/* Right Column */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Timeline */}
          <Card title="Recent Activity">
            {activities.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {activities.slice(0, 10).map((event, index) => (
                  <div
                    key={event.id}
                    style={{
                      display: 'flex',
                      gap: '12px',
                      paddingBottom: index < activities.length - 1 ? '16px' : 0,
                      borderLeft: index < activities.length - 1 ? `2px solid ${colors.borderLight}` : 'none',
                      marginLeft: '8px',
                      paddingLeft: '20px',
                      position: 'relative',
                    }}
                  >
                    <div
                      style={{
                        position: 'absolute',
                        left: '-6px',
                        top: '0',
                        width: '12px',
                        height: '12px',
                        borderRadius: '50%',
                        backgroundColor: colors.brandPrimary,
                        border: `2px solid ${colors.contentSurface}`,
                      }}
                    />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: '500', color: colors.textPrimary, fontSize: '14px' }}>
                        {event.title}
                      </div>
                      {event.description && (
                        <div style={{ fontSize: '12px', color: colors.textSecondary, marginTop: '2px' }}>
                          {event.description}
                        </div>
                      )}
                      {event.date && (
                        <div style={{ fontSize: '11px', color: colors.textMuted, marginTop: '4px' }}>
                          {new Date(event.date).toLocaleString()}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p style={{ color: colors.textSecondary, textAlign: 'center', padding: '20px' }}>
                No activity recorded yet.
              </p>
            )}
          </Card>

          {/* Quick Actions */}
          <Card title="Quick Actions">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <Button
                variant="secondary"
                style={{ justifyContent: 'flex-start' }}
                onClick={() => navigate(`/leads/${leadId}`)}
              >
                View Lead Profile
              </Button>
            </div>
          </Card>
        </div>
      </div>

      {/* Update Status Modal */}
      <Modal
        isOpen={showStatusModal}
        onClose={() => { setShowStatusModal(false); setRemarks(''); setStatusModalError(''); }}
        title="Update Application Status"
        size="small"
        footer={
          <>
            <Button variant="ghost" onClick={() => { setShowStatusModal(false); setRemarks(''); setStatusModalError(''); }}>
              Cancel
            </Button>
            <Button
              onClick={handleUpdateStatus}
              disabled={savingAction || !newStatus || (statusNeedsRemarks && !remarks.trim())}
            >
              {savingAction ? 'Saving...' : 'Update Status'}
            </Button>
          </>
        }
      >
        <div style={{ padding: '16px 0', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {statusModalError && (
            <Alert variant="error" onDismiss={() => setStatusModalError('')}>
              {statusModalError}
            </Alert>
          )}
          <Select
            label="New Status"
            value={newStatus}
            onChange={(e) => { setNewStatus(e.target.value); setRemarks(''); setStatusModalError(''); }}
            options={modalStatusOptions}
            containerStyle={{ marginBottom: 0 }}
          />
          <div>
            <label style={{ display: 'block', marginBottom: '8px', fontSize: '14px', color: colors.textPrimary, fontWeight: '500' }}>
              {statusNeedsRemarks ? 'Remarks (required)' : 'Remarks (optional)'}
            </label>
            {statusNeedsRemarks && (
              <p style={{ margin: '-4px 0 8px', fontSize: '12px', color: colors.textSecondary }}>
                Moving to {APPLICATION_STATUS.label(newStatus)} requires a reason.
              </p>
            )}
            <textarea
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              style={{
                width: '100%',
                minHeight: '90px',
                padding: '12px',
                borderRadius: '8px',
                border: `1px solid ${colors.borderLight}`,
                fontSize: '14px',
                fontFamily: 'inherit',
                resize: 'vertical'
              }}
            />
          </div>
        </div>
      </Modal>

      {/* Update Stage Modal */}
      <Modal
        isOpen={showStageModal}
        onClose={() => { setShowStageModal(false); setRemarks(''); setStageModalError(''); }}
        title="Update Application Stage"
        size="small"
        footer={
          <>
            <Button variant="ghost" onClick={() => { setShowStageModal(false); setRemarks(''); setStageModalError(''); }}>
              Cancel
            </Button>
            <Button
              onClick={handleUpdateStage}
              disabled={savingAction || !newStage || (stageNeedsRemarks && !remarks.trim())}
            >
              {savingAction ? 'Saving...' : 'Update Stage'}
            </Button>
          </>
        }
      >
        <div style={{ padding: '16px 0', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {stageModalError && (
            <Alert variant="error" onDismiss={() => setStageModalError('')}>
              {stageModalError}
            </Alert>
          )}
          <Select
            label="New Stage"
            value={newStage}
            onChange={(e) => { setNewStage(e.target.value); setRemarks(''); setStageModalError(''); }}
            options={APPLICATION_STAGE.options}
            containerStyle={{ marginBottom: 0 }}
          />
          <div>
            <label style={{ display: 'block', marginBottom: '8px', fontSize: '14px', color: colors.textPrimary, fontWeight: '500' }}>
              {stageNeedsRemarks ? 'Remarks (required)' : 'Remarks (optional)'}
            </label>
            {stageNeedsRemarks && (
              <p style={{ margin: '-4px 0 8px', fontSize: '12px', color: colors.textSecondary }}>
                Moving back to an earlier stage requires a reason.
              </p>
            )}
            <textarea
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              style={{
                width: '100%',
                minHeight: '90px',
                padding: '12px',
                borderRadius: '8px',
                border: `1px solid ${colors.borderLight}`,
                fontSize: '14px',
                fontFamily: 'inherit',
                resize: 'vertical'
              }}
            />
          </div>
        </div>
      </Modal>

      {/* Reject Document Modal */}
      <Modal
        isOpen={!!rejectModalDoc}
        onClose={() => { setRejectModalDoc(null); setRejectReason(''); }}
        title="Reject Document"
        size="small"
        footer={
          <>
            <Button variant="ghost" onClick={() => { setRejectModalDoc(null); setRejectReason(''); }}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={handleConfirmReject}
              disabled={docBusyKey !== null || !rejectReason.trim()}
            >
              {docBusyKey !== null ? 'Rejecting...' : 'Confirm Rejection'}
            </Button>
          </>
        }
      >
        <div style={{ padding: '16px 0', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <p style={{ margin: 0, fontSize: '14px', color: colors.textPrimary }}>
            Please provide a reason for rejecting <strong>{rejectModalDoc?.uploadedDoc?.fileName || 'this document'}</strong>:
          </p>
          <textarea
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            maxLength={500}
            placeholder="e.g. Document is expired, blurry, or missing pages..."
            style={{
              width: '100%',
              minHeight: '90px',
              padding: '12px',
              borderRadius: '8px',
              border: `1px solid ${colors.borderLight}`,
              fontSize: '14px',
              fontFamily: 'inherit',
              resize: 'vertical',
              boxSizing: 'border-box',
            }}
          />
          <div style={{ textAlign: 'right', fontSize: '12px', color: colors.textSecondary }}>
            {rejectReason.length}/500
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default ApplicationDetails;
