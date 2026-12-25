import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Conditionally join classNames and merge Tailwind classes.
 * Combines clsx (for conditional classes) and tailwind-merge (to dedupe conflicting utilities).
 */
export function cn(...classes) {
  return twMerge(clsx(...classes));
}
