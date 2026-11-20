import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import axios from 'axios';
import PlanPage from './PlanPage';
import { REFINE_BASE_URL, REFINE_PATH } from '../api/refineClient';

jest.mock('axios', () => ({
  __esModule: true,
  default: { post: jest.fn() }
}));

jest.mock('sweetalert2', () => ({
  __esModule: true,
  default: { mixin: () => ({ fire: jest.fn() }), fire: jest.fn() }
}));

const rawPlan = {
  steps: [
    { name: 'Green Cafe', category: 'eating', city: 'Amaravati', averageTime: 60, averageSpend: 200 },
    { name: 'Travel to Mall', travelTimeFromStart: 20, travelCost: 30 }
  ]
};
const userInput = { lat: 1, lng: 2, totalTime: 180, bufferTime: 30, preferences: ['eating'], budget: { type: 'ANY' }, returnToHub: false };
const placesByPreference = { eating: [{ name: 'Green Cafe' }] };

const refinedRaw = {
  steps: [
    { name: 'Green Cafe', category: 'eating', city: 'Amaravati', averageTime: 60, averageSpend: 200 },
    { name: 'City Mall', category: 'shopping', city: 'Amaravati', averageTime: 90, averageSpend: 500 },
    { name: 'Museum', category: 'sightseeing', city: 'Amaravati', averageTime: 30, averageSpend: 50 }
  ]
};

const storedPlan = () => JSON.parse(sessionStorage.getItem('planData'));

const renderPlan = (state) =>
  render(
    <MemoryRouter initialEntries={[{ pathname: '/plan', state }]}>
      <Routes>
        <Route path="/plan" element={<PlanPage />} />
        <Route path="/auth" element={<div>AUTH PAGE</div>} />
        <Route path="/home" element={<div>HOME PAGE</div>} />
      </Routes>
    </MemoryRouter>
  );

const seed = () => {
  sessionStorage.setItem('planData', JSON.stringify({ activePlan: rawPlan, planType: 'optimal', userInput, placesByPreference }));
};

const typeAndRefine = (text = 'add shopping') => {
  fireEvent.change(screen.getByLabelText(/want to change something/i), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Refine' }));
};

beforeEach(() => {
  axios.post.mockReset();
  sessionStorage.clear();
  localStorage.clear();
  seed();
});

describe('PlanPage refinement', () => {
  it('shows the plan and a refine panel to a signed-out visitor, with no redirect', async () => {
    renderPlan(undefined);
    expect(await screen.findByText('Green Cafe')).toBeInTheDocument();
    expect(screen.getByText('Day Mapped.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refine' })).toBeInTheDocument();
    expect(screen.queryByText('AUTH PAGE')).not.toBeInTheDocument();
  });

  it('redirects home when there is no plan at all', async () => {
    sessionStorage.clear();
    renderPlan(undefined);
    expect(await screen.findByText('HOME PAGE')).toBeInTheDocument();
  });

  it('uses router state when nothing is stored', async () => {
    sessionStorage.clear();
    renderPlan({ activePlan: rawPlan, planType: 'optimal', userInput });
    expect(await screen.findByText('Green Cafe')).toBeInTheDocument();
    expect(storedPlan().rawPlan).toEqual(rawPlan);
    expect(storedPlan().userInput).toEqual(userInput);
  });

  it('survives corrupted stored data', async () => {
    sessionStorage.setItem('planData', '{not json');
    renderPlan({ activePlan: rawPlan, planType: 'optimal' });
    expect(await screen.findByText('Green Cafe')).toBeInTheDocument();
  });

  it('sends the raw plan, original userInput and cached places with no token', async () => {
    axios.post.mockResolvedValueOnce({ data: { status: 'kept_unchanged', message: 'Nothing changed' } });
    renderPlan(undefined);
    await screen.findByText('Green Cafe');
    typeAndRefine();

    await waitFor(() => expect(axios.post).toHaveBeenCalledTimes(1));
    const [url, body, config] = axios.post.mock.calls[0];
    expect(url).toBe(`${REFINE_BASE_URL}${REFINE_PATH}`);
    expect(body).toEqual({ userInput, currentPlan: rawPlan, requestText: 'add shopping', placesByPreference });
    expect(Object.keys(config.headers).map((h) => h.toLowerCase())).not.toContain('authorization');
    expect(await screen.findByTestId('kept-unchanged-notice')).toHaveTextContent('Nothing changed');
  });

  it('applied: replaces the plan, updates the tiles and stores the refined plan', async () => {
    const newInput = { ...userInput, preferences: ['eating', 'shopping'] };
    const newPlaces = { shopping: [{ name: 'City Mall' }] };
    axios.post.mockResolvedValueOnce({
      data: { status: 'applied', plan: refinedRaw, planType: 'repaired', message: 'Added shopping', userInput: newInput, placesByPreference: newPlaces }
    });
    renderPlan(undefined);
    await screen.findByText('Green Cafe');
    expect(screen.getByText('₹230')).toBeInTheDocument();

    typeAndRefine();

    expect(await screen.findByText('City Mall')).toBeInTheDocument();
    expect(screen.getByText('₹750')).toBeInTheDocument();
    expect(screen.getByText('Steps').nextSibling).toHaveTextContent('3');
    expect(screen.getByText('3h')).toBeInTheDocument();
    expect(screen.getByTestId('applied-notice')).toHaveTextContent('Added shopping');
    expect(screen.getByLabelText(/want to change something/i)).toHaveValue('');

    const stored = storedPlan();
    expect(stored.rawPlan).toEqual(refinedRaw);
    expect(stored.activePlan).toEqual(refinedRaw);
    expect(stored.userInput).toEqual(newInput);
    expect(stored.placesByPreference).toEqual(newPlaces);
    expect(stored.planType).toBe('repaired');
  });

  it('reloading after a refinement still shows the refined plan', async () => {
    axios.post.mockResolvedValueOnce({ data: { status: 'applied', plan: refinedRaw, planType: 'regenerated' } });
    const first = renderPlan({ activePlan: rawPlan, planType: 'optimal', userInput });
    await screen.findByText('Green Cafe');
    typeAndRefine();
    await screen.findByText('City Mall');
    first.unmount();

    // A reload still carries the original router state but the stored plan is the refined one.
    renderPlan({ activePlan: rawPlan, planType: 'optimal', userInput });
    expect(await screen.findByText('City Mall')).toBeInTheDocument();
  });

  it('fallback: shows the alternative heading and the server message', async () => {
    axios.post.mockResolvedValueOnce({
      data: { status: 'fallback', plan: refinedRaw, planType: 'fallback', message: 'Could not fit that, here is another option' }
    });
    renderPlan(undefined);
    await screen.findByText('Green Cafe');
    typeAndRefine();

    expect(await screen.findByText('Alternative Found.')).toBeInTheDocument();
    expect(screen.getByTestId('fallback-notice')).toHaveTextContent('Could not fit that, here is another option');
    expect(screen.getByText('City Mall')).toBeInTheDocument();
    expect(storedPlan().planType).toBe('fallback');
  });

  it('kept_unchanged: keeps the plan and shows the no-places message', async () => {
    axios.post.mockResolvedValueOnce({ data: { status: 'kept_unchanged', message: 'No places were found for that' } });
    renderPlan(undefined);
    await screen.findByText('Green Cafe');
    typeAndRefine();

    expect(await screen.findByTestId('no-places-message')).toHaveTextContent('No places were found for that');
    expect(screen.queryByText('City Mall')).not.toBeInTheDocument();
    expect(storedPlan().rawPlan).toEqual(rawPlan);
  });

  it('applied without a plan keeps the current plan', async () => {
    axios.post.mockResolvedValueOnce({ data: { status: 'applied', message: 'Done' } });
    renderPlan(undefined);
    await screen.findByText('Green Cafe');
    typeAndRefine();
    expect(await screen.findByTestId('kept-unchanged-notice')).toBeInTheDocument();
    expect(storedPlan().rawPlan).toEqual(rawPlan);
  });

  it('clarification round trip: plan unchanged until the answer is sent, then the same request is re-sent with the answer', async () => {
    axios.post
      .mockResolvedValueOnce({
        data: { status: 'needs_clarification', clarifyingQuestion: 'Museum or park?', suggestedOptions: ['Museum', 'Park'] }
      })
      .mockResolvedValueOnce({ data: { status: 'applied', plan: refinedRaw, planType: 'repaired' } });
    renderPlan(undefined);
    await screen.findByText('Green Cafe');
    typeAndRefine('something nice');

    expect(await screen.findByText('Museum or park?')).toBeInTheDocument();
    expect(screen.queryByText('City Mall')).not.toBeInTheDocument();
    expect(storedPlan().rawPlan).toEqual(rawPlan);

    fireEvent.click(screen.getByRole('button', { name: 'Museum' }));

    await waitFor(() => expect(axios.post).toHaveBeenCalledTimes(2));
    const secondBody = axios.post.mock.calls[1][1];
    expect(secondBody.requestText).toBe('something nice');
    expect(secondBody.clarificationAnswer).toBe('Museum');
    expect(secondBody.currentPlan).toEqual(rawPlan);
    expect(await screen.findByText('City Mall')).toBeInTheDocument();
    expect(screen.queryByText('Museum or park?')).not.toBeInTheDocument();
  });

  it('cancelling the clarification card leaves the plan unchanged', async () => {
    axios.post.mockResolvedValueOnce({
      data: { status: 'needs_clarification', clarifyingQuestion: 'Which?', suggestedOptions: [] }
    });
    renderPlan(undefined);
    await screen.findByText('Green Cafe');
    typeAndRefine();
    await screen.findByText('Which?');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Which?')).not.toBeInTheDocument();
    expect(screen.getByText('Green Cafe')).toBeInTheDocument();
    expect(axios.post).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['400', { response: { status: 400 } }, /could not understand/i],
    ['504', { response: { status: 504 } }, /took too long/i],
    ['abort', { code: 'ECONNABORTED' }, /took too long/i],
    ['network', { code: 'ERR_NETWORK' }, /could not reach the server/i]
  ])('%s error: shows a banner, keeps the plan and keeps the typed text', async (_name, err, banner) => {
    axios.post.mockRejectedValueOnce(err);
    renderPlan(undefined);
    await screen.findByText('Green Cafe');
    typeAndRefine('add shopping');

    expect(await screen.findByRole('alert')).toHaveTextContent(banner);
    expect(screen.getByText('Green Cafe')).toBeInTheDocument();
    expect(screen.getByLabelText(/want to change something/i)).toHaveValue('add shopping');
    expect(storedPlan().rawPlan).toEqual(rawPlan);
  });

  it('blocks submit for empty text and while a request is in flight', async () => {
    let resolve;
    axios.post.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    renderPlan(undefined);
    await screen.findByText('Green Cafe');

    expect(screen.getByRole('button', { name: 'Refine' })).toBeDisabled();

    typeAndRefine();
    expect(await screen.findByRole('button', { name: /refining/i })).toBeDisabled();
    fireEvent.submit(screen.getByLabelText(/want to change something/i).closest('form'));
    expect(axios.post).toHaveBeenCalledTimes(1);

    resolve({ data: { status: 'kept_unchanged', message: 'ok' } });
    expect(await screen.findByTestId('kept-unchanged-notice')).toBeInTheDocument();
  });
});

describe('PlanPage save', () => {
  it('sends a signed-out visitor to /auth only when saving', async () => {
    renderPlan(undefined);
    await screen.findByText('Green Cafe');
    fireEvent.click(screen.getByRole('button', { name: 'Save Itinerary' }));
    expect(await screen.findByText('AUTH PAGE')).toBeInTheDocument();
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('saves the refined plan for a signed-in user', async () => {
    localStorage.setItem('user', JSON.stringify({ userId: 'u1' }));
    axios.post
      .mockResolvedValueOnce({ data: { status: 'applied', plan: refinedRaw, planType: 'repaired' } })
      .mockResolvedValueOnce({ data: { status: 'SUCCESS' } });
    renderPlan(undefined);
    await screen.findByText('Green Cafe');
    typeAndRefine();
    await screen.findByText('City Mall');

    fireEvent.click(screen.getByRole('button', { name: 'Save Itinerary' }));
    await waitFor(() => expect(axios.post).toHaveBeenCalledTimes(2));
    const [url, payload] = axios.post.mock.calls[1];
    expect(url).toMatch(/\/api\/plans\/save$/);
    expect(payload.userId).toBe('u1');
    expect(payload.steps).toHaveLength(3);
    expect(payload.totalCost).toBe(750);
  });

  it('shows an alert when saving fails', async () => {
    localStorage.setItem('user', JSON.stringify({ userId: 'u1' }));
    axios.post.mockRejectedValueOnce(new Error('down'));
    renderPlan(undefined);
    await screen.findByText('Green Cafe');
    fireEvent.click(screen.getByRole('button', { name: 'Save Itinerary' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save Itinerary' })).toBeEnabled());
  });
});
