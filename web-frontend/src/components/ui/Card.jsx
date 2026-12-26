import React from 'react';
import { cn } from '../../utils/cn.js';

/**
 * Solid surface container with the card radius and a quiet border.
 */
export default function Card({ as: Tag = 'section', className = '', children, ...props }) {
  return (
    <Tag className={cn('rounded-card border border-line bg-surface p-5', className)} {...props}>
      {children}
    </Tag>
  );
}
