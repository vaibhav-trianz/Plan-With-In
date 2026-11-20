import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import HomePage from './HomePage';

const PlanStub = () => {
  const { state } = useLocation();
  return <div>PLAN PAGE {JSON.stringify(state.userInput)}</div>;
};

const generated = {
  bestPlan: { steps: [{ name: 'Green Cafe', averageTime: 60, averageSpend: 100 }] },
  placesByPreference: { eating: [{ name: 'Green Cafe' }] }
};

const renderHome = () =>
  render(
    <MemoryRouter initialEntries={['/home']}>
      <Routes>
        <Route path="/home" element={<HomePage />} />
        <Route path="/plan" element={<PlanStub />} />
      </Routes>
    </MemoryRouter>
  );

const mockFetch = (data) => {
  global.fetch = jest.fn((url) => {
    if (String(url).includes('nominatim')) {
      return Promise.resolve({ json: () => Promise.resolve({ display_name: 'Amaravati, Andhra Pradesh, India' }) });
    }
    return Promise.resolve({ json: () => Promise.resolve(data) });
  });
};

const generateCalls = () => global.fetch.mock.calls.filter(([url]) => String(url).endsWith('/api/plans/generate'));

beforeEach(() => {
  sessionStorage.clear();
  global.navigator.geolocation = {
    getCurrentPosition: (ok) => ok({ coords: { latitude: 16.5, longitude: 80.5 } })
  };
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('HomePage generate', () => {
  it('shows the six preferences, total time, budget and the return-to-hub switch', async () => {
    mockFetch(generated);
    renderHome();
    for (const pref of ['eating', 'shopping', 'peace', 'games', 'reading', 'sightseeing']) {
      expect(screen.getByRole('button', { name: pref })).toBeInTheDocument();
    }
    expect(screen.getByText('Total Time')).toBeInTheDocument();
    expect(screen.getByText('Budget Strategy')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /return to hub/i })).toHaveAttribute('aria-checked', 'false');
    await screen.findByRole('button', { name: 'Generate My Plan' });
  });

  it('sends returnToHub=false by default and keeps the rest of the body', async () => {
    mockFetch(generated);
    renderHome();
    fireEvent.click(await screen.findByRole('button', { name: 'Generate My Plan' }));
    await screen.findByText(/PLAN PAGE/);

    const [url, init] = generateCalls()[0];
    expect(url).toMatch(/\/api\/plans\/generate$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({
      lat: 16.5,
      lng: 80.5,
      totalTime: 180,
      bufferTime: 30,
      preferences: [],
      budget: { type: 'ANY' },
      returnToHub: false
    });
  });

  it('toggling the switch sends returnToHub=true and stores the original userInput and places', async () => {
    mockFetch(generated);
    renderHome();
    fireEvent.click(screen.getByRole('button', { name: 'eating' }));
    fireEvent.click(screen.getByRole('switch', { name: /return to hub/i }));
    expect(screen.getByRole('switch', { name: /return to hub/i })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(await screen.findByRole('button', { name: 'Generate My Plan' }));
    await screen.findByText(/PLAN PAGE/);

    const body = JSON.parse(generateCalls()[0][1].body);
    expect(body.returnToHub).toBe(true);
    expect(body.preferences).toEqual(['eating']);

    const stored = JSON.parse(sessionStorage.getItem('planData'));
    expect(stored.activePlan).toEqual(generated.bestPlan);
    expect(stored.planType).toBe('optimal');
    expect(stored.placesByPreference).toEqual(generated.placesByPreference);
    expect(stored.userInput).toEqual({
      lat: 16.5,
      lng: 80.5,
      totalTime: 180,
      bufferTime: 30,
      preferences: ['eating'],
      budget: { type: 'ANY' },
      returnToHub: true
    });
  });

  it('omits placesByPreference from storage when the server does not return it', async () => {
    mockFetch({ steps: [{ name: 'Green Cafe' }] });
    renderHome();
    fireEvent.click(await screen.findByRole('button', { name: 'Generate My Plan' }));
    await screen.findByText(/PLAN PAGE/);
    const stored = JSON.parse(sessionStorage.getItem('planData'));
    expect(stored).not.toHaveProperty('placesByPreference');
    expect(stored.activePlan).toEqual({ steps: [{ name: 'Green Cafe' }] });
  });

  it('sends the budget amount for an UNDER budget', async () => {
    mockFetch(generated);
    renderHome();
    fireEvent.click(screen.getByRole('button', { name: 'UNDER' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Generate My Plan' }));
    await screen.findByText(/PLAN PAGE/);
    expect(JSON.parse(generateCalls()[0][1].body).budget).toEqual({ type: 'UNDER', amount: 500 });
  });

  it('shows an error and stores nothing when the server returns a failure', async () => {
    mockFetch({ status: 'FAILED', error: 'Nothing nearby' });
    renderHome();
    fireEvent.click(await screen.findByRole('button', { name: 'Generate My Plan' }));
    await waitFor(() => expect(screen.getByText('Nothing nearby')).toBeInTheDocument());
    expect(sessionStorage.getItem('planData')).toBeNull();
  });
});
