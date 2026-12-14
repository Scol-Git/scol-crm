import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Plus, Edit2, Eye } from 'lucide-react';
import { Card, Table, Button, Badge, SearchInput, Modal, Input, Select, Alert, SegmentedControl, DeletedLeadBanner } from '../../components';
import { leadService, buildLeadQuery, LEAD_LIFECYCLE } from '../../services';
import { LEAD_STATUS, leadStatusVariant, REGISTER_SOURCE, GENDER_OPTIONS } from '../../services/mappers';
import { colors } from '../../theme';

const normalizePhone = (phone) => {
  if (!phone) return '';
  let cleaned = String(phone).replace(/[\s\-()]/g, '');
  if (cleaned.startsWith('+880')) {
    cleaned = '0' + cleaned.slice(4);
  } else if (cleaned.startsWith('880')) {
    cleaned = '0' + cleaned.slice(3);
  }
  return cleaned;
};

const LeadList = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [leads, setLeads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pageInfo, setPageInfo] = useState({ cursor: null, hasNext: false });
  const [error, setError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [selectedLead, setSelectedLead] = useState(null);
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  const [countries, setCountries] = useState([]);
  const [consultants, setConsultants] = useState([]);
  const [formData, setFormData] = useState({
    fullName: '',
    phone: '',
    email: '',
    dateOfBirth: '',
    address: '',
    city: '',
    gender: '',
    targetCountryId: '',
    consultantId: '',
    registerSource: 'Offline',
    leadStatus: 'NewLead',
    hasPassedEnglishTest: 'false',
  });
  // Snapshot of the edit form as first shown, so save can diff against it.
  const [editBaseline, setEditBaseline] = useState(null);
  // Portal password the backend generates for a new lead - shown once.
  const [newLeadCredentials, setNewLeadCredentials] = useState(null);
  const [filters, setFilters] = useState({
    dateFrom: '',
    dateTo: '',
    status: '',
    country: '',
    englishTest: '',
  });
  const [dateError, setDateError] = useState('');
  const [errors, setErrors] = useState({});
  // ACTIVE = live leads (default). DELETED = leads who deleted their own
  // account; those are read-only.
  // The dashboard's "Deleted Accounts" card opens this page on the Deleted view.
  const [lifecycleState, setLifecycleState] = useState(
    location.state?.lifecycleState === LEAD_LIFECYCLE.DELETED ? LEAD_LIFECYCLE.DELETED : LEAD_LIFECYCLE.ACTIVE,
  );
  const isDeletedView = lifecycleState === LEAD_LIFECYCLE.DELETED;

  useEffect(() => {
    loadDropdownData();

    const handleResize = () => {
      setIsMobile(window.innerWidth < 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Search + filters are applied server-side. Debounced so typing doesn't fire
  // a request per keystroke; any change resets back to the first page.
  useEffect(() => {
    const timer = setTimeout(() => loadLeads(), 350);
    return () => clearTimeout(timer);
  }, [searchQuery, filters.status, filters.country, filters.englishTest, filters.dateFrom, filters.dateTo, lifecycleState]);

  const currentQuery = () => buildLeadQuery({
    lifecycleState,
    searchText: searchQuery,
    status: filters.status,
    countryId: filters.country,
    englishTest: filters.englishTest,
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo,
  });

  const loadLeads = async () => {
    if (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo) {
      setDateError('From Date cannot be later than To Date.');
      return;
    }
    setDateError('');
    setLoading(true);
    setError('');
    try {
      const { leads: data, pagination } = await leadService.getAll(currentQuery());
      setLeads(data);
      setPageInfo({ cursor: pagination?.cursor ?? null, hasNext: !!pagination?.hasNext });
    } catch (err) {
      console.error('Failed to load leads:', err);
      setError(err.message || 'Failed to load leads.');
      setLeads([]);
      setPageInfo({ cursor: null, hasNext: false });
    } finally {
      setLoading(false);
    }
  };

  const loadMore = async () => {
    if (!pageInfo.hasNext || !pageInfo.cursor) return;
    setLoadingMore(true);
    setError('');
    try {
      const { leads: data, pagination } = await leadService.getAll({ ...currentQuery(), cursor: pageInfo.cursor });
      setLeads((prev) => [...prev, ...data]);
      setPageInfo({ cursor: pagination?.cursor ?? null, hasNext: !!pagination?.hasNext });
    } catch (err) {
      console.error('Failed to load more leads:', err);
      setError(err.message || 'Failed to load more leads.');
    } finally {
      setLoadingMore(false);
    }
  };

  const loadDropdownData = async () => {
    try {
      const { countries: countryList, consultants: consultantList } = await leadService.getDropdownData();
      setCountries(countryList);
      setConsultants(consultantList);
    } catch (err) {
      console.error('Failed to load lead dropdown data:', err);
      setError(err.message || 'Failed to load country/consultant options.');
    }
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: '' }));
    }
  };

  const validateForm = () => {
    const newErrors = {};
    if (!formData.fullName.trim()) {
      newErrors.fullName = 'Full name is required';
    }
    const cleanedPhone = normalizePhone(formData.phone);
    if (!cleanedPhone) {
      newErrors.phone = 'Phone number is required';
    } else if (!/^01[3-9]\d{8}$/.test(cleanedPhone)) {
      newErrors.phone = 'Phone must be a valid 11-digit Bangladeshi number (e.g. 01837917991)';
    }
    if (formData.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) {
      newErrors.email = 'Invalid email address';
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleAddLead = async () => {
    if (!validateForm()) return;

    setSaving(true);
    setSaveError('');
    try {
      const cleanedPhone = normalizePhone(formData.phone);
      const normalizedEmail = formData.email ? formData.email.trim().toLowerCase() : undefined;
      const created = await leadService.create({
        ...formData,
        phone: cleanedPhone,
        ...(normalizedEmail ? { email: normalizedEmail } : {}),
        hasPassedEnglishTest: formData.hasPassedEnglishTest === 'true',
      });
      setShowAddModal(false);
      resetForm();
      // The backend generates the lead's portal password and returns it only
      // on this response - it cannot be looked up later, so show it once.
      if (created?.password) setNewLeadCredentials(created);
      loadLeads();
    } catch (err) {
      console.error('Failed to create lead:', err);
      const rawMsg = err.response?.data?.message || err.message;
      let friendlyMsg = Array.isArray(rawMsg) ? rawMsg.join('. ') : String(rawMsg || '');
      if (/duplicate|already exists|unique/i.test(friendlyMsg)) {
        friendlyMsg = 'A lead with this email or phone number already exists.';
      }
      setSaveError(friendlyMsg || 'Failed to create lead. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleEditLead = async () => {
    if (!validateForm()) return;

    // Send only edited fields - see leadService.update for why sending the
    // whole form silently overwrote status/source with placeholder defaults.
    const changes = {};
    Object.keys(formData).forEach((key) => {
      if (editBaseline && formData[key] === editBaseline[key]) return;
      changes[key] = key === 'hasPassedEnglishTest'
        ? formData[key] === 'true'
        : formData[key];
    });

    if (Object.keys(changes).length === 0) {
      setShowEditModal(false);
      resetForm();
      return;
    }

    setSaving(true);
    setSaveError('');
    try {
      await leadService.update(selectedLead.id, changes);
      setShowEditModal(false);
      resetForm();
      loadLeads();
    } catch (err) {
      console.error('Failed to update lead:', err);
      setSaveError(err.message || 'Failed to update lead. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (lead) => {
    setSelectedLead(lead);
    // Prefill only from the row we actually have. The list DTO carries no
    // address/city/gender, so those stay blank - and because save diffs against
    // this snapshot, leaving them blank will not overwrite the stored values.
    const next = {
      fullName: lead.fullName || '',
      phone: lead.phone || '',
      email: lead.email || '',
      dateOfBirth: lead.dateOfBirth ? String(lead.dateOfBirth).split('T')[0] : '',
      address: lead.address || '',
      city: lead.city || '',
      gender: lead.gender || '',
      targetCountryId: lead.targetCountryId || '',
      consultantId: lead.consultantId || '',
      registerSource: lead.registerSource || '',
      leadStatus: lead.status || '',
      hasPassedEnglishTest: lead.hasPassedEnglishTest ? 'true' : 'false',
      enrollmentStatus: lead.enrollmentStatus || '',
    };
    setFormData(next);
    setEditBaseline(next);
    setShowEditModal(true);
  };

  const resetForm = () => {
    setSaveError('');
    setFormData({
      fullName: '',
      phone: '',
      email: '',
      dateOfBirth: '',
      address: '',
      city: '',
      gender: '',
      targetCountryId: '',
      consultantId: '',
      registerSource: 'Offline',
      leadStatus: 'NewLead',
      hasPassedEnglishTest: 'false',
    });
    setErrors({});
    setSelectedLead(null);
  };

  const columns = isMobile ? [
    {
      title: 'Lead',
      dataIndex: 'fullName',
      render: (value, row) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '8px',
              backgroundColor: colors.brandPrimary,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fff',
              fontWeight: '600',
              fontSize: '14px',
              flexShrink: 0,
            }}
          >
            {value?.charAt(0) || '?'}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '500', color: colors.textPrimary }}>
              {value}
              {row.isReadOnly && <Badge size="small">Deleted</Badge>}
            </div>
            <div style={{ fontSize: '12px', color: colors.textSecondary }}>{row.phone || '-'}</div>
          </div>
        </div>
      ),
    },
    {
      title: 'Status',
      dataIndex: 'status',
      render: (value) => <Badge variant={leadStatusVariant(value)}>{LEAD_STATUS.label(value)}</Badge>,
    },
    {
      title: '',
      dataIndex: 'id',
      render: (_, row) => (
        <button
          onClick={(e) => {
            e.stopPropagation();
            navigate(`/leads/${row.id}`, { state: { lead: row } });
          }}
          style={{
            padding: '6px',
            border: 'none',
            backgroundColor: 'transparent',
            cursor: 'pointer',
            borderRadius: '4px',
            color: colors.textSecondary,
          }}
          title="View Profile"
        >
          <Eye size={16} />
        </button>
      ),
    },
  ] : [
    {
      title: 'Name',
      dataIndex: 'fullName',
      render: (value, row) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '8px',
              backgroundColor: colors.brandPrimary,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fff',
              fontWeight: '600',
              fontSize: '14px',
            }}
          >
            {value?.charAt(0) || '?'}
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontWeight: '500', color: colors.textPrimary }}>{value}</span>
              {row.isReadOnly && <Badge size="small">Deleted</Badge>}
            </div>
            {row.isReadOnly && row.deletedAt && (
              <div style={{ fontSize: '12px', color: colors.textSecondary }}>
                Deleted on {new Date(row.deletedAt).toLocaleDateString()}
              </div>
            )}
          </div>
        </div>
      ),
    },
    {
      title: 'Email',
      dataIndex: 'email',
      render: (value) => value || '-',
    },
    {
      title: 'Phone',
      dataIndex: 'phone',
      render: (value) => value || '-',
    },
    {
      title: 'Status',
      dataIndex: 'status',
      render: (value) => <Badge variant={leadStatusVariant(value)}>{LEAD_STATUS.label(value)}</Badge>,
    },
    {
      title: 'Target Country',
      dataIndex: 'targetCountryId',
      render: (value, row) => row.targetCountry || countries.find((c) => c.id === value)?.name || '-',
    },
    {
      title: 'Consultant',
      dataIndex: 'consultantId',
      render: (value, row) => row.consultantName || consultants.find((c) => c.id === value)?.name || '-',
    },
    {
      title: 'English Test',
      dataIndex: 'hasPassedEnglishTest',
      render: (value) => (
        <Badge variant={value ? 'success' : 'error'}>
          {value ? 'Passed' : 'No'}
        </Badge>
      ),
    },
    {
      title: 'Actions',
      dataIndex: 'id',
      render: (_, row) => (
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            onClick={(e) => {
              e.stopPropagation();
              navigate(`/leads/${row.id}`, { state: { lead: row } });
            }}
            style={{
              padding: '6px',
              border: 'none',
              backgroundColor: 'transparent',
              cursor: 'pointer',
              borderRadius: '4px',
              color: colors.textSecondary,
            }}
            title="View Profile"
          >
            <Eye size={16} />
          </button>
          {!row.isReadOnly && <button
            onClick={(e) => {
              e.stopPropagation();
              openEditModal(row);
            }}
            style={{
              padding: '6px',
              border: 'none',
              backgroundColor: 'transparent',
              cursor: 'pointer',
              borderRadius: '4px',
              color: colors.textSecondary,
            }}
            title="Edit"
          >
            <Edit2 size={16} />
          </button>}
        </div>
      ),
    },
  ];

  const genderOptions = GENDER_OPTIONS;
  const statusOptions = LEAD_STATUS.options;
  const registerSourceOptions = REGISTER_SOURCE.options;

  const booleanOptions = [
    { value: 'true', label: 'Yes' },
    { value: 'false', label: 'No' },
  ];

  return (
    <div>
      {/* Header Actions */}
      <div
        style={{
          display: 'flex',
          flexDirection: isMobile ? 'column' : 'row',
          justifyContent: 'space-between',
          alignItems: isMobile ? 'stretch' : 'center',
          gap: isMobile ? '12px' : '16px',
          marginBottom: '24px',
        }}
      >
        <SearchInput
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search by name, email, or phone..."
          style={{ width: isMobile ? '100%' : '350px' }}
        />
        <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
          <SegmentedControl
            ariaLabel="Lead lifecycle"
            value={lifecycleState}
            onChange={setLifecycleState}
            options={[
              { value: LEAD_LIFECYCLE.ACTIVE, label: 'Active' },
              { value: LEAD_LIFECYCLE.DELETED, label: 'Deleted' },
            ]}
          />
          {!isDeletedView && (
            <Button icon={Plus} onClick={() => setShowAddModal(true)} style={{ width: isMobile ? '100%' : 'auto' }}>
              Add Lead
            </Button>
          )}
        </div>
      </div>

      {isDeletedView && (
        <DeletedLeadBanner title="Deleted accounts">
          These leads deleted their own account. You can still view their profile and
          history, but nothing can be changed.
        </DeletedLeadBanner>
      )}

      {/* Filter Bar */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fit, minmax(150px, 1fr))',
        gap: '12px',
        marginBottom: '24px',
        backgroundColor: colors.appBg,
        padding: '16px',
        borderRadius: '12px',
        border: `1px solid ${colors.borderLight}`
      }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', gridColumn: isMobile ? '1 / -1' : 'span 2' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: colors.textSecondary }}>
            <span style={{ fontSize: '13px', fontWeight: '500' }}>Date Range:</span>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <Input
              type="date"
              placeholder="From Date"
              value={filters.dateFrom}
              onChange={(e) => {
                setFilters(prev => ({ ...prev, dateFrom: e.target.value }));
                setDateError('');
              }}
              containerStyle={{ flex: 1, marginBottom: 0 }}
            />
            <Input
              type="date"
              placeholder="To Date"
              value={filters.dateTo}
              onChange={(e) => {
                setFilters(prev => ({ ...prev, dateTo: e.target.value }));
                setDateError('');
              }}
              containerStyle={{ flex: 1, marginBottom: 0 }}
            />
          </div>
          {dateError && (
            <span style={{ fontSize: '12px', color: colors.error, marginTop: '2px' }}>
              {dateError}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <span style={{ fontSize: '13px', fontWeight: '500', color: colors.textSecondary }}>Status</span>
          <Select
            value={filters.status}
            onChange={(e) => setFilters(prev => ({ ...prev, status: e.target.value }))}
            options={[{ value: '', label: 'All Statuses' }, ...statusOptions]}
            containerStyle={{ marginBottom: 0 }}
          />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <span style={{ fontSize: '13px', fontWeight: '500', color: colors.textSecondary }}>Target Country</span>
          <Select
            value={filters.country}
            onChange={(e) => setFilters(prev => ({ ...prev, country: e.target.value }))}
            options={[
              { value: '', label: 'All Countries' },
              ...countries.map((c) => ({ value: c.id, label: c.name })),
            ]}
            containerStyle={{ marginBottom: 0 }}
          />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <span style={{ fontSize: '13px', fontWeight: '500', color: colors.textSecondary }}>English Test</span>
          <Select
            value={filters.englishTest}
            onChange={(e) => setFilters(prev => ({ ...prev, englishTest: e.target.value }))}
            options={[{ value: '', label: 'English Test: Any' }, ...booleanOptions]}
            containerStyle={{ marginBottom: 0 }}
          />
        </div>
      </div>

      {/* Load / filter errors */}
      <Alert variant="error" onDismiss={() => setError('')}>{error}</Alert>

      {/* Leads Table */}
      <Card padding="0">
        <div style={{ overflowX: 'auto' }}>
          <Table
            columns={columns}
            data={leads}
            loading={loading}
            onRowClick={(lead) => navigate(`/leads/${lead.id}`, { state: { lead } })}
            emptyMessage="No leads found"
          />
        </div>
      </Card>

      {/* Cursor pagination - the list endpoint caps each page at 50 rows */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '12px',
        marginTop: '16px',
        flexDirection: isMobile ? 'column' : 'row',
      }}>
        <span style={{ fontSize: '13px', color: colors.textSecondary }}>
          Showing {leads.length} lead{leads.length === 1 ? '' : 's'}{pageInfo.hasNext ? ' so far' : ''}
        </span>
        {pageInfo.hasNext && (
          <Button variant="ghost" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? 'Loading...' : 'Load more'}
          </Button>
        )}
      </div>

      {/* Add Lead Modal */}
      <Modal
        isOpen={showAddModal}
        onClose={() => {
          setShowAddModal(false);
          resetForm();
        }}
        title="Add New Lead"
        size="medium"
        footer={
          <>
            <Button variant="ghost" onClick={() => {
              setShowAddModal(false);
              resetForm();
            }}>
              Cancel
            </Button>
            <Button onClick={handleAddLead} disabled={saving}>
              {saving ? 'Saving...' : 'Save Lead'}
            </Button>
          </>
        }
      >
        <Alert variant="error" onDismiss={() => setSaveError('')}>{saveError}</Alert>
        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '16px' }}>
          <div style={{ gridColumn: '1 / -1' }}>
            <Input
              label="Full Name"
              name="fullName"
              value={formData.fullName}
              onChange={handleInputChange}
              required
              error={errors.fullName}
              placeholder="Enter full name"
            />
          </div>
          <Input
            label="Phone"
            name="phone"
            value={formData.phone}
            onChange={handleInputChange}
            required
            error={errors.phone}
            placeholder="Enter phone number"
          />
          <Input
            label="Email"
            name="email"
            type="email"
            value={formData.email}
            onChange={handleInputChange}
            placeholder="Enter email address"
          />
          <Input
            label="Date of Birth"
            name="dateOfBirth"
            type="date"
            value={formData.dateOfBirth}
            onChange={handleInputChange}
          />
          <Input
            label="Address"
            name="address"
            value={formData.address}
            onChange={handleInputChange}
            placeholder="Enter address"
          />
          <Input
            label="City"
            name="city"
            value={formData.city}
            onChange={handleInputChange}
            placeholder="Enter city"
          />
          <Select
            label="Gender"
            name="gender"
            value={formData.gender}
            onChange={handleInputChange}
            options={genderOptions}
            placeholder="Select gender"
          />
          <Select
            label="Target Country"
            name="targetCountryId"
            value={formData.targetCountryId}
            onChange={handleInputChange}
            options={countries.map((c) => ({ value: c.id, label: c.name }))}
            placeholder="Select target country"
          />
          <Select
            label="Consultant"
            name="consultantId"
            value={formData.consultantId}
            onChange={handleInputChange}
            options={consultants.map((c) => ({ value: c.id, label: c.name }))}
            placeholder="Select consultant"
          />
          <Select
            label="Register Source"
            name="registerSource"
            value={formData.registerSource}
            onChange={handleInputChange}
            options={registerSourceOptions}
          />
          <Select
            label="Lead Status"
            name="leadStatus"
            value={formData.leadStatus}
            onChange={handleInputChange}
            options={statusOptions}
          />
          <Select
            label="English Test Passed"
            name="hasPassedEnglishTest"
            value={formData.hasPassedEnglishTest}
            onChange={handleInputChange}
            options={booleanOptions}
          />
        </div>
      </Modal>

      {/* Edit Lead Modal */}
      <Modal
        isOpen={showEditModal}
        onClose={() => {
          setShowEditModal(false);
          resetForm();
        }}
        title="Edit Lead"
        size="medium"
        footer={
          <>
            <Button variant="ghost" onClick={() => {
              setShowEditModal(false);
              resetForm();
            }}>
              Cancel
            </Button>
            <Button onClick={handleEditLead} disabled={saving}>
              {saving ? 'Updating...' : 'Update Lead'}
            </Button>
          </>
        }
      >
        <Alert variant="error" onDismiss={() => setSaveError('')}>{saveError}</Alert>
        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '16px' }}>
          <div style={{ gridColumn: '1 / -1' }}>
            <Input
              label="Full Name"
              name="fullName"
              value={formData.fullName}
              onChange={handleInputChange}
              required
              error={errors.fullName}
              placeholder="Enter full name"
            />
          </div>
          <Input
            label="Phone"
            name="phone"
            value={formData.phone}
            onChange={handleInputChange}
            required
            error={errors.phone}
            placeholder="Enter phone number"
          />
          <Input
            label="Email"
            name="email"
            type="email"
            value={formData.email}
            onChange={handleInputChange}
            placeholder="Enter email address"
          />
          <Input
            label="Date of Birth"
            name="dateOfBirth"
            type="date"
            value={formData.dateOfBirth}
            onChange={handleInputChange}
          />
          <Input
            label="Address"
            name="address"
            value={formData.address}
            onChange={handleInputChange}
            placeholder="Enter address"
          />
          <Input
            label="City"
            name="city"
            value={formData.city}
            onChange={handleInputChange}
            placeholder="Enter city"
          />
          <Select
            label="Gender"
            name="gender"
            value={formData.gender}
            onChange={handleInputChange}
            options={genderOptions}
            placeholder="Select gender"
          />
          <Select
            label="Status"
            name="leadStatus"
            value={formData.leadStatus}
            onChange={handleInputChange}
            options={statusOptions}
            placeholder="Select status"
          />
          <Select
            label="Target Country"
            name="targetCountryId"
            value={formData.targetCountryId}
            onChange={handleInputChange}
            options={countries.map((c) => ({ value: c.id, label: c.name }))}
            placeholder="Select target country"
          />
          <Select
            label="Consultant"
            name="consultantId"
            value={formData.consultantId}
            onChange={handleInputChange}
            options={consultants.map((c) => ({ value: c.id, label: c.name }))}
            placeholder="Select consultant"
          />
          <Select
            label="Register Source"
            name="registerSource"
            value={formData.registerSource}
            onChange={handleInputChange}
            options={registerSourceOptions}
          />
          <Select
            label="English Test Passed"
            name="hasPassedEnglishTest"
            value={formData.hasPassedEnglishTest}
            onChange={handleInputChange}
            options={booleanOptions}
          />
        </div>
      </Modal>

      {/* Portal credentials for a just-created lead. The backend returns the
          generated password once, on the create response only. */}
      <Modal
        isOpen={!!newLeadCredentials}
        onClose={() => setNewLeadCredentials(null)}
        title="Lead created"
        size="small"
        footer={<Button onClick={() => setNewLeadCredentials(null)}>Done</Button>}
      >
        <Alert variant="warning">
          These are the lead&apos;s portal sign-in details. The password is shown only now and
          cannot be retrieved later - copy it before closing.
        </Alert>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '8px' }}>
          {[
            { label: 'Phone', value: newLeadCredentials?.phone },
            { label: 'Password', value: newLeadCredentials?.password },
          ].map((row) => (
            <div key={row.label}>
              <div style={{ fontSize: '12px', color: colors.textSecondary, marginBottom: '4px' }}>
                {row.label}
              </div>
              <div style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px',
                padding: '10px 12px', backgroundColor: colors.appBg,
                border: `1px solid ${colors.borderLight}`, borderRadius: '8px',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '14px',
                color: colors.textPrimary, wordBreak: 'break-all',
              }}>
                <span>{row.value || '-'}</span>
                {row.value && (
                  <Button
                    variant="ghost"
                    size="small"
                    onClick={() => navigator.clipboard?.writeText(row.value)}
                  >
                    Copy
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </Modal>
    </div >
  );
};

export default LeadList;
