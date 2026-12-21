
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listTools } from '../api/tools.ts';
import { AvailableTools } from './AvailableTools.tsx';

vi.mock('../api/tools.ts', () => ({
  listTools: vi.fn(),
}));

describe('AvailableTools', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not load tools before the section is expanded', () => {
    render(<AvailableTools />);

    expect(screen.getByText('Available tools')).toBeInTheDocument();
    expect(listTools).not.toHaveBeenCalled();
  });

  it('loads and displays tools when expanded', async () => {
    vi.mocked(listTools).mockResolvedValue([
      { name: 'calculator', description: 'Performs calculations.' },
      { name: 'weather', description: 'Gets current weather information.' },
    ]);

    const user = userEvent.setup();
    render(<AvailableTools />);

    await user.click(screen.getByText('Available tools'));

    expect(await screen.findByText('calculator')).toBeInTheDocument();
    expect(screen.getByText('Performs calculations.')).toBeInTheDocument();
    expect(screen.getByText('weather')).toBeInTheDocument();
    expect(screen.getByText('Gets current weather information.')).toBeInTheDocument();

    expect(listTools).toHaveBeenCalledOnce();
  });

  it('displays an error when loading tools fails', async () => {
    vi.mocked(listTools).mockRejectedValue(new Error('Request failed'));

    const user = userEvent.setup();
    render(<AvailableTools />);

    await user.click(screen.getByText('Available tools'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to load tools.',
    );
  });
});
