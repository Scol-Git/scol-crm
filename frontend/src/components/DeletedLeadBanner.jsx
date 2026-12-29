import { UserX } from 'lucide-react';
import { colors } from '../theme';

// Persistent notice for leads who deleted their own account. Deliberately not
// the generic error Alert: this is a status, not a failure, so it uses a soft
// red tint with a solid red edge instead of a full red block.
const DeletedLeadBanner = ({ title, children, style = {} }) => (
  <div
    role="status"
    style={{
      display: 'flex',
      alignItems: 'flex-start',
      gap: '12px',
      padding: '14px 16px',
      marginBottom: '16px',
      borderRadius: '8px',
      border: `1px solid ${colors.error}33`,
      borderLeft: `4px solid ${colors.error}`,
      backgroundColor: `${colors.error}0F`,
      fontSize: '14px',
      lineHeight: 1.45,
      ...style,
    }}
  >
    <div
      style={{
        width: '32px',
        height: '32px',
        borderRadius: '8px',
        backgroundColor: `${colors.error}1A`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <UserX size={18} color={colors.error} />
    </div>
    <div style={{ minWidth: 0 }}>
      <div style={{ fontWeight: 600, color: colors.error }}>{title}</div>
      {children && (
        <div style={{ color: colors.textSecondary, marginTop: '2px' }}>{children}</div>
      )}
    </div>
  </div>
);

export default DeletedLeadBanner;
