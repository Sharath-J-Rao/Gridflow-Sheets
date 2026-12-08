import React from 'react';
import { Flag } from 'lucide-react';
import { TaskPriority } from '../types';
import { PRIORITY_CONFIG } from '../utils/constants';

interface PriorityFlagProps {
  priority: TaskPriority;
  showLabel?: boolean;
}

export const PriorityFlag: React.FC<PriorityFlagProps> = ({ priority, showLabel = false }) => {
  const cfg = PRIORITY_CONFIG[priority] || PRIORITY_CONFIG.none;
  return (
    <span
      className="priority-badge"
      style={{ color: cfg.color }}
      title={`Priority: ${cfg.label}`}
    >
      <Flag size={13} fill={priority === 'none' ? 'none' : cfg.color} strokeWidth={2} />
      {showLabel && <span className="priority-label">{cfg.label}</span>}
    </span>
  );
};
