import { useState } from "react";

const optionLabel = (opt) => {
  if (typeof opt === "string") return opt;
  if (opt && typeof opt === "object") return String(opt.label || opt.name || opt.value || "");
  return String(opt ?? "");
};

const optionValue = (opt) => {
  if (opt && typeof opt === "object") return String(opt.value || opt.label || opt.name || "");
  return optionLabel(opt);
};

const NO_PLACES = /no (suitable )?places/i;

// Clarification card: one combined question, a button per suggested option,
// a free-text answer and a cancel action.
const ClarificationCard = ({ clarification, disabled, onAnswer, onCancel }) => {
  const [answer, setAnswer] = useState("");
  const question = clarification.question || clarification.message || "Could you tell us a little more?";
  const options = (clarification.options || []).filter((o) => optionLabel(o));

  const submitFreeText = (e) => {
    e.preventDefault();
    const trimmed = answer.trim();
    if (!trimmed || disabled) return;
    onAnswer(trimmed);
  };

  return (
    <div role="group" aria-label="Clarification" className="bg-white text-[#2C3E50] rounded-3xl p-6 shadow-xl mt-4">
      <p className="text-[10px] uppercase font-black text-[#B2C5B2] mb-2 tracking-[0.2em]">One quick question</p>
      <h3 className="text-lg font-black mb-4">{question}</h3>

      {options.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-4">
          {options.map((opt, i) => (
            <button
              key={`${optionValue(opt)}-${i}`}
              type="button"
              disabled={disabled}
              onClick={() => onAnswer(optionValue(opt))}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-gray-100 text-[#2C3E50] hover:bg-[#B2C5B2] hover:text-white transition-all disabled:opacity-50"
            >
              {optionLabel(opt)}
            </button>
          ))}
        </div>
      )}

      <form onSubmit={submitFreeText} className="flex flex-col md:flex-row gap-2">
        <label htmlFor="clarification-answer" className="sr-only">Your answer</label>
        <input
          id="clarification-answer"
          type="text"
          value={answer}
          disabled={disabled}
          onChange={(e) => setAnswer(e.target.value)}
          placeholder="Or type your own answer"
          className="flex-1 bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 focus:outline-[#B2C5B2] font-bold disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={disabled || !answer.trim()}
          className="px-5 py-3 rounded-xl bg-[#2C3E50] text-white text-sm font-bold disabled:opacity-50"
        >
          Send answer
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="px-5 py-3 rounded-xl bg-gray-100 text-gray-500 text-sm font-bold hover:bg-gray-200"
        >
          Cancel
        </button>
      </form>
    </div>
  );
};

const RefinePanel = ({
  text,
  onTextChange,
  onSubmit,
  loading,
  error,
  notice,
  clarification,
  onAnswer,
  onCancelClarification
}) => {
  const canSubmit = !loading && text.trim().length > 0;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!canSubmit) return;
    onSubmit();
  };

  return (
    <section aria-label="Refine your plan" className="max-w-3xl mt-12">
      <form onSubmit={handleSubmit} className="bg-white/10 backdrop-blur-md rounded-3xl p-6 border border-white/10">
        <label htmlFor="refine-text" className="block text-lg font-bold mb-3">
          Want to change something?
        </label>
        <textarea
          id="refine-text"
          rows={3}
          value={text}
          disabled={loading}
          onChange={(e) => onTextChange(e.target.value)}
          placeholder="e.g. add shopping, skip the museum, make it cheaper"
          className="w-full bg-white text-[#2C3E50] rounded-2xl px-4 py-3 font-bold focus:outline-[#B2C5B2] disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!canSubmit}
          className={`mt-4 w-full py-4 rounded-2xl text-base font-black transition-all shadow-lg ${
            canSubmit ? "bg-[#B2C5B2] hover:bg-[#8DA38D] text-white" : "bg-gray-500 cursor-not-allowed text-white/70"
          }`}
        >
          {loading ? "Refining..." : "Refine"}
        </button>
      </form>

      {loading && (
        <div role="status" className="mt-4 flex items-center gap-3 text-white/70 text-sm">
          <div className="w-5 h-5 rounded-full border-2 border-[#B2C5B2]/30 border-t-[#B2C5B2] animate-spin"></div>
          Refining your plan...
        </div>
      )}

      {error && (
        <div role="alert" className="mt-4 p-4 bg-red-500/20 border border-red-500/50 rounded-2xl text-red-200 text-sm text-center">
          {error}
        </div>
      )}

      {notice && notice.type === "fallback" && (
        <div role="status" data-testid="fallback-notice" className="mt-4 p-4 bg-yellow-500/20 border border-yellow-500/50 rounded-2xl text-yellow-100 text-sm">
          {notice.message || "We could not apply that change, so here is an alternative plan."}
        </div>
      )}

      {notice && notice.type === "kept_unchanged" && (
        <div
          role="status"
          data-testid={NO_PLACES.test(notice.message || "") ? "no-places-message" : "kept-unchanged-notice"}
          className="mt-4 p-4 bg-white/10 border border-white/20 rounded-2xl text-white/90 text-sm"
        >
          {notice.message || "Your plan was kept unchanged."}
        </div>
      )}

      {notice && notice.type === "applied" && notice.message && (
        <div role="status" data-testid="applied-notice" className="mt-4 p-4 bg-green-500/20 border border-green-500/50 rounded-2xl text-green-100 text-sm">
          {notice.message}
        </div>
      )}

      {clarification && (
        <ClarificationCard
          clarification={clarification}
          disabled={loading}
          onAnswer={onAnswer}
          onCancel={onCancelClarification}
        />
      )}
    </section>
  );
};

export default RefinePanel;
