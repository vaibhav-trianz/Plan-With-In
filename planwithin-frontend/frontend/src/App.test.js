import { render, screen } from '@testing-library/react';
import App from './App';

jest.mock('axios', () => ({
  __esModule: true,
  default: { post: jest.fn(), get: jest.fn() }
}));

test('renders the landing page of the app', () => {
  render(<App />);
  expect(screen.getByText(/We’ve got a plan/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /login \/ join/i })).toBeInTheDocument();
});
