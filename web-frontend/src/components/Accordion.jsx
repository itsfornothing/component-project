import React, { useState } from 'react';
import { ChevronDownIcon } from '@heroicons/react/24/outline';

/**
 * Accordion component wrapping <details>/<summary>.
 * The content wrapper animates its max-height over 200 ms. The `open`
 * attribute remains on the native <details> element so it can be toggled by
 * click or keyboard and inspected by assistive tech and tests.
 *
 * @param {string} title - Summary/header text
 * @param {React.ReactNode} children - Content to show when expanded
 * @param {boolean} defaultOpen - Whether the accordion is open by default
 * @param {string} className - Additional CSS classes for the container
 */
export default function Accordion({ title, children, defaultOpen = false, className = '' }) {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  function handleToggle(e) {
    e.preventDefault();
    setIsOpen((open) => !open);
  }

  return (
    <details className={`group ${className}`} open={isOpen}>
      <summary
        onClick={handleToggle}
        aria-expanded={isOpen}
        className="flex items-center justify-between cursor-pointer list-none py-3 px-4 rounded-lg hover:bg-gray-50 transition-colors duration-150"
      >
        <span className="font-medium text-ink-primary">{title}</span>
        <ChevronDownIcon className="w-5 h-5 text-ink-secondary transition-transform duration-200 group-open:rotate-180" />
      </summary>
      <div
        className={`accordion-content overflow-hidden transition-[max-height] duration-200 ease-in-out ${
          isOpen ? 'max-h-[1000px]' : 'max-h-0'
        }`}
      >
        <div className="pt-2 pb-4 px-4">{children}</div>
      </div>
    </details>
  );
}
