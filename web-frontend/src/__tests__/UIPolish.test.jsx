import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import CtaButton from '../components/CtaButton.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import Accordion from '../components/Accordion.jsx';

describe('UI Polish Components', () => {
  describe('CtaButton', () => {
    it('renders with rest state label on initial render', () => {
      render(<CtaButton label="Submit Report" hoverLabel="Send it!" onClick={() => {}} />);
      expect(screen.getByText('Submit Report')).toBeInTheDocument();
      expect(screen.queryByText('Send it!')).not.toBeInTheDocument();
    });

    it('swaps label on mouseenter and reverts on mouseleave', () => {
      render(<CtaButton label="Submit Report" hoverLabel="Send it!" onClick={() => {}} />);

      const button = screen.getByRole('button');

      // Initial state
      expect(screen.getByText('Submit Report')).toBeInTheDocument();

      // Hover state
      fireEvent.mouseEnter(button);
      expect(screen.getByText('Send it!')).toBeInTheDocument();
      expect(screen.queryByText('Submit Report')).not.toBeInTheDocument();

      // Check if cta-icon-fly class is added
      const icon = button.querySelector('svg');
      expect(icon).toHaveClass('cta-icon-fly');

      // Mouse leave state
      fireEvent.mouseLeave(button);
      expect(screen.getByText('Submit Report')).toBeInTheDocument();
      expect(screen.queryByText('Send it!')).not.toBeInTheDocument();

      // Check if cta-icon-fly class is removed
      expect(icon).not.toHaveClass('cta-icon-fly');
    });

    it('shows loading state', () => {
      render(
        <CtaButton label="Submit Report" hoverLabel="Send it!" onClick={() => {}} loading={true} />
      );

      expect(screen.getByText('Loading...')).toBeInTheDocument();
      expect(screen.getByRole('button')).toBeDisabled();
    });

    it('respects disabled prop', () => {
      render(
        <CtaButton label="Submit Report" hoverLabel="Send it!" onClick={() => {}} disabled={true} />
      );

      expect(screen.getByRole('button')).toBeDisabled();
    });
  });

  describe('StatusBadge', () => {
    it('renders correct color classes and a static dot for Submitted', () => {
      const { container } = render(<StatusBadge status="Submitted" />);

      expect(screen.getByText('Submitted')).toBeInTheDocument();

      // Design tokens: status colour comes from the dot, text label names it.
      // Static dots only; no continuous pulse animation.
      const dot = container.querySelector('.bg-status-Submitted-dot');
      expect(dot).toBeInTheDocument();
      expect(dot).not.toHaveClass('animate-pulse');
      const badge = container.querySelector('span.inline-flex');
      expect(badge).toHaveClass('bg-status-Submitted-bg', 'text-status-Submitted-text');
    });

    it('renders correct color classes and a static dot for Assigned', () => {
      const { container } = render(<StatusBadge status="Assigned" />);

      expect(screen.getByText('Assigned')).toBeInTheDocument();

      const dot = container.querySelector('.bg-status-Assigned-dot');
      expect(dot).toBeInTheDocument();
      expect(dot).not.toHaveClass('animate-pulse');
    });

    it('renders InProgress without pulse', () => {
      const { container } = render(<StatusBadge status="InProgress" />);

      expect(screen.getByText('In Progress')).toBeInTheDocument();

      // Check that dot does NOT pulse
      const dot = container.querySelector('.bg-status-InProgress-dot');
      expect(dot).toBeInTheDocument();
      expect(dot).not.toHaveClass('animate-pulse');
    });

    it('renders Resolved status correctly', () => {
      const { container } = render(<StatusBadge status="Resolved" />);

      expect(screen.getByText('Resolved')).toBeInTheDocument();

      const dot = container.querySelector('.bg-status-Resolved-dot');
      expect(dot).toBeInTheDocument();
      expect(dot).not.toHaveClass('animate-pulse');
    });

    it('renders Rejected status correctly', () => {
      const { container } = render(<StatusBadge status="Rejected" />);

      expect(screen.getByText('Rejected')).toBeInTheDocument();

      const dot = container.querySelector('.bg-status-Rejected-dot');
      expect(dot).toBeInTheDocument();
      expect(dot).not.toHaveClass('animate-pulse');
    });
  });

  describe('Accordion', () => {
    it('toggles the open attribute on click', () => {
      const { container } = render(
        <Accordion title="Test Accordion">
          <p>Test content</p>
        </Accordion>
      );

      const details = container.querySelector('details');
      const summary = screen.getByText('Test Accordion');

      // Initially closed
      expect(details).not.toHaveAttribute('open');

      // Click to open
      fireEvent.click(summary);
      expect(details).toHaveAttribute('open');

      // Click to close
      fireEvent.click(summary);
      expect(details).not.toHaveAttribute('open');
    });

    it('renders with defaultOpen prop', () => {
      const { container } = render(
        <Accordion title="Test Accordion" defaultOpen={true}>
          <p>Test content</p>
        </Accordion>
      );

      const details = container.querySelector('details');
      expect(details).toHaveAttribute('open');
    });

    it('renders children when open', () => {
      render(
        <Accordion title="Test Accordion" defaultOpen={true}>
          <p>Test content</p>
        </Accordion>
      );

      expect(screen.getByText('Test content')).toBeInTheDocument();
    });
  });
});
