import { waitFor } from '@testing-library/react';

import { useAppStore } from '~/stores/appStore';
import { mockIsP3Supported } from '~/test-mocks';
import { fireEvent, render, screen } from '~/test-utils';

import DisplayMenu from '~/containers/Palette/DisplayMenu';

const mockTrackEvent = vi.fn();

vi.mock('~/utils/analytics', () => ({
  trackEvent: (...arguments_: unknown[]) => mockTrackEvent(...arguments_),
  trackPage: vi.fn(),
}));

// eslint-disable-next-line testing-library/no-node-access
const getBadge = (container: HTMLElement) => container.querySelector('[data-invisible]');

describe('DisplayMenu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsP3Supported.mockReturnValue(true);
    useAppStore.setState({ gamut: 'p3', view: 'list', showPreview: true });
  });

  describe('Render', () => {
    it('renders the trigger', () => {
      const { container } = render(<DisplayMenu />);

      expect(container).toMatchSnapshot();
    });

    it('renders the popover', async () => {
      render(<DisplayMenu />);

      fireEvent.click(screen.getByRole('button'));

      await waitFor(() => {
        expect(screen.getByText('View')).toBeInTheDocument();
      });

      expect(screen.getByTestId('DisplayMenu')).toMatchSnapshot();
    });

    it.each(['grid', 'preview'] as const)('renders the trigger with the %s view', view => {
      useAppStore.setState({ view });

      const { container } = render(<DisplayMenu />);

      expect(container).toMatchSnapshot();
    });
  });

  describe('Behavior', () => {
    it.each([
      { gamut: 'srgb', invisible: 'false', supported: true },
      { gamut: 'p3', invisible: 'true', supported: true },
      { gamut: 'srgb', invisible: 'true', supported: false },
      { gamut: 'p3', invisible: 'true', supported: false },
    ] as const)(
      'sets the badge data-invisible to $invisible with gamut $gamut and P3 supported $supported',
      ({ gamut, invisible, supported }) => {
        mockIsP3Supported.mockReturnValue(supported);
        useAppStore.setState({ gamut });

        const { container } = render(<DisplayMenu />);

        expect(getBadge(container)).toHaveAttribute('data-invisible', invisible);
      },
    );

    it('toggles the badge when switching the gamut', () => {
      const { container } = render(<DisplayMenu />);

      fireEvent.click(screen.getByRole('button', { name: 'Display Options' }));
      fireEvent.click(screen.getByRole('radio', { name: 'SRGB' }));
      expect(getBadge(container)).toHaveAttribute('data-invisible', 'false');

      // The badge is hidden from screen readers, so the name carries the state.
      fireEvent.click(screen.getByRole('button', { name: 'Display Options, SRGB active' }));
      fireEvent.click(screen.getByRole('radio', { name: 'P3' }));
      expect(getBadge(container)).toHaveAttribute('data-invisible', 'true');
    });

    it('send event when opening the menu', async () => {
      render(<DisplayMenu />);

      fireEvent.click(screen.getByRole('button', { name: 'Display Options' }));

      expect(screen.getByTestId('DisplayMenu')).toBeInTheDocument();

      expect(mockTrackEvent).toHaveBeenCalledExactlyOnceWith('app:display_menu');

      // Close the popover
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

      expect(screen.queryByTestId('DisplayMenu')).not.toBeInTheDocument();

      expect(mockTrackEvent).toHaveBeenCalledOnce();
    });
  });
});
