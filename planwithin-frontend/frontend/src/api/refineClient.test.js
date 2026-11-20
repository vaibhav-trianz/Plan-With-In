import axios from 'axios';
import { refinePlan, REFINE_BASE_URL, REFINE_PATH, REFINE_TIMEOUT_MS, RefineError } from './refineClient';

jest.mock('axios', () => ({
  __esModule: true,
  default: { post: jest.fn() }
}));

const request = {
  userInput: { lat: 1, lng: 2, totalTime: 180, bufferTime: 30, preferences: ['eating'], budget: { type: 'ANY' }, returnToHub: false },
  currentPlan: { steps: [{ name: 'Cafe' }] },
  requestText: 'add shopping'
};

const rejectWith = async (err) => {
  axios.post.mockRejectedValueOnce(err);
  try {
    await refinePlan(request);
  } catch (e) {
    return e;
  }
  throw new Error('expected refinePlan to reject');
};

beforeEach(() => axios.post.mockReset());

describe('refinePlan', () => {
  it('posts the request to the refine path with a 12s timeout and no Authorization header', async () => {
    axios.post.mockResolvedValueOnce({ data: { status: 'applied', plan: { steps: [] } } });
    await refinePlan({ ...request, placesByPreference: { eating: [] }, clarificationAnswer: 'yes' });

    const [url, body, config] = axios.post.mock.calls[0];
    expect(url).toBe(`${REFINE_BASE_URL}${REFINE_PATH}`);
    expect(REFINE_PATH).toBe('/api/plans/refine');
    expect(body).toEqual({ ...request, placesByPreference: { eating: [] }, clarificationAnswer: 'yes' });
    expect(config.timeout).toBe(12000);
    expect(REFINE_TIMEOUT_MS).toBe(12000);
    expect(Object.keys(config.headers).map((h) => h.toLowerCase())).not.toContain('authorization');
  });

  it('omits the optional fields when they are not given', async () => {
    axios.post.mockResolvedValueOnce({ data: { status: 'applied' } });
    await refinePlan(request);
    expect(Object.keys(axios.post.mock.calls[0][1]).sort()).toEqual(['currentPlan', 'requestText', 'userInput']);
  });

  it('returns a normalised applied result', async () => {
    axios.post.mockResolvedValueOnce({
      data: {
        status: 'applied',
        plan: { steps: [{ name: 'Mall' }] },
        planType: 'repaired',
        message: 'Added shopping',
        userInput: { lat: 1 },
        placesByPreference: { shopping: [{ name: 'Mall' }] }
      }
    });
    const res = await refinePlan(request);
    expect(res).toEqual({
      status: 'applied',
      plan: { steps: [{ name: 'Mall' }] },
      planType: 'repaired',
      message: 'Added shopping',
      userInput: { lat: 1 },
      suggestedOptions: [],
      clarifyingQuestion: '',
      placesByPreference: { shopping: [{ name: 'Mall' }] }
    });
  });

  it('returns the clarification question and options', async () => {
    axios.post.mockResolvedValueOnce({
      data: { status: 'needs_clarification', clarifyingQuestion: 'Which one?', suggestedOptions: ['Museum', 'Park'] }
    });
    const res = await refinePlan(request);
    expect(res.status).toBe('needs_clarification');
    expect(res.clarifyingQuestion).toBe('Which one?');
    expect(res.suggestedOptions).toEqual(['Museum', 'Park']);
    expect(res.plan).toBeNull();
  });

  it('returns a kept_unchanged result with the server message', async () => {
    axios.post.mockResolvedValueOnce({ data: { status: 'kept_unchanged', message: 'No places were found' } });
    const res = await refinePlan(request);
    expect(res.status).toBe('kept_unchanged');
    expect(res.message).toBe('No places were found');
  });

  it('returns a fallback result with its plan and plan type', async () => {
    axios.post.mockResolvedValueOnce({
      data: { status: 'fallback', plan: { steps: [] }, planType: 'fallback', message: 'Alternative' }
    });
    const res = await refinePlan(request);
    expect(res).toMatchObject({ status: 'fallback', planType: 'fallback', message: 'Alternative', plan: { steps: [] } });
  });

  it('treats an unknown status as kept_unchanged', async () => {
    axios.post.mockResolvedValueOnce({ data: { status: 'something_else' } });
    expect((await refinePlan(request)).status).toBe('kept_unchanged');
  });

  it('treats an empty body as kept_unchanged', async () => {
    axios.post.mockResolvedValueOnce({});
    expect((await refinePlan(request)).status).toBe('kept_unchanged');
  });

  it('maps a 400 response to invalid_request', async () => {
    const err = await rejectWith({ response: { status: 400 } });
    expect(err).toBeInstanceOf(RefineError);
    expect(err.type).toBe('invalid_request');
  });

  it('maps a 504 response to time_limit', async () => {
    const err = await rejectWith({ response: { status: 504 } });
    expect(err.type).toBe('time_limit');
  });

  it('maps a client-side abort to time_limit', async () => {
    const err = await rejectWith({ code: 'ECONNABORTED' });
    expect(err.type).toBe('time_limit');
  });

  it('maps a dropped connection to network', async () => {
    const err = await rejectWith({ code: 'ERR_NETWORK', message: 'Network Error' });
    expect(err.type).toBe('network');
  });

  it('maps an unexpected server error to network', async () => {
    const err = await rejectWith({ response: { status: 500 } });
    expect(err.type).toBe('network');
  });
});
