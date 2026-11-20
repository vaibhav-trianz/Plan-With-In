import { render, screen, fireEvent } from '@testing-library/react';
import RefinePanel from './RefinePanel';

const setup = (props = {}) => {
  const handlers = {
    onTextChange: jest.fn(),
    onSubmit: jest.fn(),
    onAnswer: jest.fn(),
    onCancelClarification: jest.fn()
  };
  render(
    <RefinePanel text="add shopping" loading={false} error="" notice={null} clarification={null} {...handlers} {...props} />
  );
  return handlers;
};

describe('RefinePanel', () => {
  it('submits the text when Refine is clicked', () => {
    const h = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Refine' }));
    expect(h.onSubmit).toHaveBeenCalledTimes(1);
  });

  it('reports typing through onTextChange', () => {
    const h = setup();
    fireEvent.change(screen.getByLabelText(/want to change something/i), { target: { value: 'skip lunch' } });
    expect(h.onTextChange).toHaveBeenCalledWith('skip lunch');
  });

  it('blocks submit when the text is empty', () => {
    const h = setup({ text: '   ' });
    const button = screen.getByRole('button', { name: 'Refine' });
    expect(button).toBeDisabled();
    fireEvent.submit(button.closest('form'));
    expect(h.onSubmit).not.toHaveBeenCalled();
  });

  it('disables input and shows a loading state while in flight', () => {
    const h = setup({ loading: true });
    expect(screen.getByLabelText(/want to change something/i)).toBeDisabled();
    expect(screen.getByRole('button', { name: /refining/i })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(/refining your plan/i);
    fireEvent.submit(screen.getByLabelText(/want to change something/i).closest('form'));
    expect(h.onSubmit).not.toHaveBeenCalled();
  });

  it('shows an error banner', () => {
    setup({ error: 'Could not reach the server.' });
    expect(screen.getByRole('alert')).toHaveTextContent('Could not reach the server.');
  });

  it('shows the fallback notice with the server message', () => {
    setup({ notice: { type: 'fallback', message: 'Here is an alternative' } });
    expect(screen.getByTestId('fallback-notice')).toHaveTextContent('Here is an alternative');
  });

  it('shows the kept-unchanged notice', () => {
    setup({ notice: { type: 'kept_unchanged', message: 'Nothing to change' } });
    expect(screen.getByTestId('kept-unchanged-notice')).toHaveTextContent('Nothing to change');
  });

  it('shows the no-places-found message', () => {
    setup({ notice: { type: 'kept_unchanged', message: 'No places were found nearby' } });
    expect(screen.getByTestId('no-places-message')).toHaveTextContent(/no places were found/i);
  });

  it('shows the applied notice only when it carries a message', () => {
    const { unmount } = render(
      <RefinePanel text="" notice={{ type: 'applied', message: 'Added shopping' }} onTextChange={jest.fn()} onSubmit={jest.fn()} />
    );
    expect(screen.getByTestId('applied-notice')).toHaveTextContent('Added shopping');
    unmount();
    render(<RefinePanel text="" notice={{ type: 'applied', message: '' }} onTextChange={jest.fn()} onSubmit={jest.fn()} />);
    expect(screen.queryByTestId('applied-notice')).not.toBeInTheDocument();
  });

  describe('clarification card', () => {
    const clarification = { question: 'Museum or park?', message: 'ignored', options: ['Museum', 'Park'], requestText: 'x' };

    it('shows one question, a button per option and a free-text field', () => {
      setup({ clarification });
      expect(screen.getByText('Museum or park?')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Museum' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Park' })).toBeInTheDocument();
      expect(screen.getByLabelText(/your answer/i)).toBeInTheDocument();
    });

    it('sends an option as the answer', () => {
      const h = setup({ clarification });
      fireEvent.click(screen.getByRole('button', { name: 'Park' }));
      expect(h.onAnswer).toHaveBeenCalledWith('Park');
    });

    it('sends a typed answer', () => {
      const h = setup({ clarification });
      fireEvent.change(screen.getByLabelText(/your answer/i), { target: { value: '  a quiet cafe ' } });
      fireEvent.click(screen.getByRole('button', { name: 'Send answer' }));
      expect(h.onAnswer).toHaveBeenCalledWith('a quiet cafe');
    });

    it('does not send an empty free-text answer', () => {
      const h = setup({ clarification });
      expect(screen.getByRole('button', { name: 'Send answer' })).toBeDisabled();
      fireEvent.submit(screen.getByLabelText(/your answer/i).closest('form'));
      expect(h.onAnswer).not.toHaveBeenCalled();
    });

    it('falls back to the message when the question is empty', () => {
      setup({ clarification: { question: '', message: 'Please be more specific', options: [] } });
      expect(screen.getByText('Please be more specific')).toBeInTheDocument();
    });

    it('shows only the free-text field when there are no options', () => {
      setup({ clarification: { question: 'What do you mean?', options: [] } });
      expect(screen.getByLabelText(/your answer/i)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Museum' })).not.toBeInTheDocument();
    });

    it('accepts object options', () => {
      const h = setup({ clarification: { question: 'Pick', options: [{ label: 'Cheap', value: 'cheaper' }] } });
      fireEvent.click(screen.getByRole('button', { name: 'Cheap' }));
      expect(h.onAnswer).toHaveBeenCalledWith('cheaper');
    });

    it('cancels without answering', () => {
      const h = setup({ clarification });
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(h.onCancelClarification).toHaveBeenCalledTimes(1);
      expect(h.onAnswer).not.toHaveBeenCalled();
    });

    it('disables the options while a request is in flight', () => {
      setup({ clarification, loading: true });
      expect(screen.getByRole('button', { name: 'Museum' })).toBeDisabled();
    });
  });
});
