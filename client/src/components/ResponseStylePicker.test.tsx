import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ResponseStylePicker } from './ResponseStylePicker.tsx';

describe('ResponseStylePicker', () => {
  it('shows the current style and offers every style', () => {
    render(<ResponseStylePicker style="concise" disabled={false} saving={false} onChange={vi.fn()} />);

    expect(screen.getByRole('combobox', { name: 'Response style' })).toHaveDisplayValue('Concise');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Default',
      'Concise',
      'Detailed',
      'Friendly',
    ]);
  });

  it('reports the picked style', async () => {
    const onChange = vi.fn();
    render(<ResponseStylePicker style="default" disabled={false} saving={false} onChange={onChange} />);

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Response style' }), 'Friendly');

    expect(onChange).toHaveBeenCalledExactlyOnceWith('friendly');
  });

  it('cannot be changed while disabled', async () => {
    const onChange = vi.fn();
    render(<ResponseStylePicker style="default" disabled saving={false} onChange={onChange} />);

    const picker = screen.getByRole('combobox', { name: 'Response style' });
    expect(picker).toBeDisabled();
    await userEvent.selectOptions(picker, 'Friendly');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('is disabled with a status while saving, then gives the keyboard focus back', async () => {
    const { rerender } = render(<ResponseStylePicker style="default" disabled={false} saving={false} onChange={vi.fn()} />);
    const picker = screen.getByRole('combobox', { name: 'Response style' });
    await userEvent.tab();
    expect(picker).toHaveFocus();
    picker.blur(); // Browsers drop focus when the picker is disabled; jsdom does not.
    expect(document.body).toHaveFocus();

    rerender(<ResponseStylePicker style="friendly" disabled={false} saving onChange={vi.fn()} />);
    expect(picker).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Saving style…');

    rerender(<ResponseStylePicker style="friendly" disabled={false} saving={false} onChange={vi.fn()} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(picker).toHaveFocus();
  });
});
