import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  HelpCircle,
  Loader2,
  XCircle,
} from 'lucide-react';
import React from 'react';

export type SemanticTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

interface StatusLabelProps {
  tone: SemanticTone;
  label: string;
  spinning?: boolean;
}

const TONE_CLASSES: Record<SemanticTone, string> = {
  success: 'text-[#15803D]',
  warning: 'text-[#B45309]',
  danger: 'text-[#B91C1C]',
  info: 'text-[#047857]',
  neutral: 'text-[#475569]',
};

/**
 * Accessible non-color-only semantic status indicator.
 */
export const StatusLabel: React.FC<StatusLabelProps> = ({ tone, label, spinning }) => {
  const Icon = spinning
    ? Loader2
    : tone === 'success'
      ? CheckCircle2
      : tone === 'warning'
        ? AlertTriangle
        : tone === 'danger'
          ? XCircle
          : tone === 'info'
            ? Clock
            : HelpCircle;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${TONE_CLASSES[tone]}`}>
      <Icon className={`w-3.5 h-3.5 shrink-0 ${spinning ? 'animate-spin' : ''}`} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
};

export function severityToTone(severity: string): SemanticTone {
  switch (severity) {
    case 'Severe':
    case 'Critical':
    case 'Failed':
    case 'Validation Error':
    case 'rejected':
      return 'danger';
    case 'Moderate':
    case 'High':
    case 'Warning':
    case 'Completed with Warnings':
    case 'Validation Warning':
    case 'approximate':
    case 'draft':
      return 'warning';
    case 'No visible damage':
    case 'Low':
    case 'Completed':
    case 'Validated':
    case 'projected':
    case 'approved':
    case 'verified':
    case 'Available':
      return 'success';
    case 'Running':
    case 'Ready for Analysis':
    case 'manual':
      return 'info';
    default:
      return 'neutral';
  }
}

export const AlertNotice: React.FC<{
  tone: 'warning' | 'danger' | 'info';
  title: string;
  children: React.ReactNode;
}> = ({ tone, title, children }) => {
  const Icon = tone === 'danger' ? XCircle : tone === 'warning' ? AlertTriangle : AlertCircle;
  const styles =
    tone === 'danger'
      ? 'border-[#FCA5A5] bg-[#FEF2F2] text-[#7F1D1D]'
      : tone === 'warning'
        ? 'border-[#FCD34D] bg-[#FFFBEB] text-[#78350F]'
        : 'border-[#A7F3D0] bg-[#ECFDF5] text-[#064E3B]';

  const iconColor =
    tone === 'danger'
      ? 'text-[#DC2626]'
      : tone === 'warning'
        ? 'text-[#D97706]'
        : 'text-[#15803D]';

  return (
    <div role="note" className={`border rounded-lg p-3.5 flex items-start gap-2.5 ${styles}`}>
      <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} aria-hidden="true" />
      <div className="text-xs leading-relaxed">
        <p className="font-semibold mb-0.5">{title}</p>
        <div>{children}</div>
      </div>
    </div>
  );
};
