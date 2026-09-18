import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import App from './App';

describe('App', () => {
  it('renders counter starting at 0', () => {
    render(<App />);
    expect(
      screen.getByRole('button', { name: /count is 0/i })
    ).toBeInTheDocument();
  });

  it('increments counter on click', () => {
    render(<App />);
    const button = screen.getByRole('button', { name: /count is 0/i });
    fireEvent.click(button);
    expect(
      screen.getByRole('button', { name: /count is 1/i })
    ).toBeInTheDocument();
  });
});
