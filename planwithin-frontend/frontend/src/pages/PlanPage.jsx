import { useEffect, useMemo, useState } from "react";
import { backendUrl, SAVE_PATH } from "../api/backendPaths";
import { useNavigate, useLocation } from "react-router-dom";
import { motion } from "framer-motion";
import axios from "axios";
import StepCard from "./StepCard"; 
import Swal from "sweetalert2";
import RefinePanel from "../components/RefinePanel";
import { refinePlan } from "../api/refineClient";
import { normalizePlan } from "../utils/planShape";

const PlanPage = () => {
  const navigate = useNavigate();
  const { state } = useLocation();
  // planData keeps the raw backend plan beside the trip settings; the displayed plan is derived from it.
  const [planData, setPlanData] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [requestText, setRequestText] = useState("");
  const [isRefining, setIsRefining] = useState(false);
  const [refineError, setRefineError] = useState("");
  const [notice, setNotice] = useState(null);
  const [clarification, setClarification] = useState(null);

  const persistPlan = (next) => {
    sessionStorage.setItem("planData", JSON.stringify({
      activePlan: next.rawPlan,
      rawPlan: next.rawPlan,
      planType: next.planType,
      userInput: next.userInput,
      placesByPreference: next.placesByPreference
    }));
  };

  const activePlan = useMemo(() => (planData ? normalizePlan(planData.rawPlan) : null), [planData]);

  const showToast = (message, icon = "success") => {
    const Toast = Swal.mixin({
      toast: true,
      position: "top-end",
      showConfirmButton: false,
      timer: 3000,
      timerProgressBar: true,
      background: "#2C3E50",
      color: "#ffffff",
    });
    Toast.fire({ icon, title: message });
  };

  const showAlert = (title, text, icon = "error") => {
    Swal.fire({
      title, text, icon,
      background: "#2C3E50", color: "#ffffff",
      confirmButtonColor: "#B2C5B2", borderRadius: "24px"
    });
  };

  const formatTime = (mins) => {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0) return `${m} min`;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  };

useEffect(() => {
  // sessionStorage is always written together with (or after) router state, so it is the freshest source;
  // router state alone is used when nothing is stored yet.
  let stored = {};
  try {
    stored = JSON.parse(sessionStorage.getItem("planData") || "{}") || {};
  } catch (e) {
    stored = {};
  }
  // Prefer the stored plan (it holds the latest refinement); fall back to router state.
  const source = stored.rawPlan || stored.activePlan ? stored : (state || {});
  const raw = source.rawPlan || source.activePlan;

  if (!raw) {
    navigate("/home", { replace: true });
    return;
  }

  const next = {
    rawPlan: raw,
    userInput: source.userInput || state?.userInput,
    placesByPreference: source.placesByPreference || state?.placesByPreference,
    planType: source.planType || state?.planType || "optimal"
  };

  setPlanData(next);
  persistPlan(next);
}, [state, navigate]);

  const clearClarification = () => setClarification(null);

  const applyRefineResult = (result, requestedText) => {
    const { status } = result;

    if (status === "needs_clarification") {
      // The plan stays unchanged until the answer is sent.
      setNotice(null);
      setClarification({
        question: result.clarifyingQuestion,
        message: result.message,
        options: result.suggestedOptions,
        requestText: requestedText
      });
      return;
    }

    setClarification(null);

    if ((status === "applied" || status === "fallback") && result.plan) {
      const next = {
        rawPlan: result.plan,
        userInput: result.userInput || planData.userInput,
        placesByPreference: result.placesByPreference || planData.placesByPreference,
        planType: status === "fallback" ? "fallback" : (result.planType || planData.planType)
      };
      setPlanData(next);
      persistPlan(next);
      setRequestText("");
      setNotice({ type: status, message: result.message });
      return;
    }

    // kept_unchanged, or applied/fallback without a plan: keep what is on screen.
    setNotice({ type: "kept_unchanged", message: result.message });
  };

  const runRefine = async (text, clarificationAnswer) => {
    if (isRefining || !planData || !text.trim()) return;
    setIsRefining(true);
    setRefineError("");
    setNotice(null);
    try {
      const result = await refinePlan({
        userInput: planData.userInput || {},
        currentPlan: planData.rawPlan,
        requestText: text.trim(),
        placesByPreference: planData.placesByPreference,
        clarificationAnswer
      });
      applyRefineResult(result, text.trim());
    } catch (err) {
      // Plan and typed text are kept so the user can retry.
      setRefineError(err?.message || "Refinement failed. Please try again.");
    } finally {
      setIsRefining(false);
    }
  };

  const handleRefineSubmit = () => {
    setClarification(null);
    return runRefine(requestText);
  };

  const handleClarificationAnswer = (answer) => runRefine(clarification?.requestText || requestText, answer);

  const handleSaveItinerary = async () => {
    if (!activePlan) return;
    const userData = JSON.parse(localStorage.getItem("user"));
    if (!userData || !userData.userId) {
      showToast("Login to save journeys", "info");
      navigate("/auth");
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        userId: userData.userId,
        totalTimeUsed: activePlan.totalTimeUsed,
        totalCost: activePlan.totalCost,
        steps: activePlan.steps,
        address: state?.addressName || "Exploration Trip"
      };
      const response = await axios.post(backendUrl(SAVE_PATH), payload);
      if (response.data.status === "SUCCESS") {
        showToast("Trip saved to history!");
        navigate("/history");
      }
    } catch (error) {
      showAlert("Save Failed", "Ensure the server is running.");
    } finally {
      setIsSaving(false);
    }
  };

  if (!planData) return null;
  const { planType } = planData;

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="min-h-screen bg-[#2C3E50] px-6 md:px-24 py-14 text-white font-sans">
      <div className="mb-14 flex items-center justify-between">
        <div className="flex items-center gap-4 cursor-pointer" onClick={() => navigate("/home")}>
          <div className="w-10 h-10 rounded-xl bg-[#B2C5B2] flex items-center justify-center text-[#2C3E50] font-black shadow-lg shadow-[#B2C5B2]/20">P</div>
          <span className="text-2xl font-black tracking-tighter">PlanWithIn</span>
        </div>
        <button onClick={() => navigate("/home")} className="text-xs font-black opacity-30 hover:opacity-100 uppercase tracking-widest transition-all">
          ← Reset
        </button>
      </div>

      <div className="max-w-3xl mb-12">
        <h1 className="text-5xl md:text-7xl font-black tracking-tighter leading-tight">
          {planType === "fallback" ? "Alternative Found." : "Day Mapped."}
        </h1>
      </div>

      <div className="bg-white/5 backdrop-blur-md rounded-[2rem] p-8 mb-14 max-w-3xl border border-white/10 shadow-2xl flex justify-between items-center text-center">
        <div className="flex-1">
          <p className="text-[10px] uppercase font-black text-[#B2C5B2] mb-1 tracking-[0.2em]">Time</p>
          <p className="text-2xl font-black">{formatTime(activePlan.totalTimeUsed)}</p>
        </div>
        <div className="flex-1 border-x border-white/10">
          <p className="text-[10px] uppercase font-black text-[#B2C5B2] mb-1 tracking-[0.2em]">Budget</p>
          <p className="text-2xl font-black">₹{activePlan.totalCost}</p>
        </div>
        <div className="flex-1">
          <p className="text-[10px] uppercase font-black text-[#B2C5B2] mb-1 tracking-[0.2em]">Steps</p>
          <p className="text-2xl font-black">{activePlan.steps.length}</p>
        </div>
      </div>

      <div className="max-w-3xl space-y-6">
        {activePlan.steps.map((step, i) => (
          <StepCard key={i} index={i} step={step} />
        ))}
      </div>

      <RefinePanel
        text={requestText}
        onTextChange={setRequestText}
        onSubmit={handleRefineSubmit}
        loading={isRefining}
        error={refineError}
        notice={notice}
        clarification={clarification}
        onAnswer={handleClarificationAnswer}
        onCancelClarification={clearClarification}
      />

      <div className="mt-20 flex flex-col md:flex-row gap-4 max-w-3xl pb-20">
        <button onClick={() => navigate("/home")} className="flex-1 py-5 rounded-2xl bg-white/5 border border-white/5 font-bold hover:bg-white/10 transition-all">
          Modify
        </button>
        <button onClick={handleSaveItinerary} disabled={isSaving} className={`flex-1 py-5 rounded-2xl font-black shadow-xl transition-all ${isSaving ? "opacity-50" : "bg-[#B2C5B2] text-[#2C3E50] hover:scale-105"}`}>
          {isSaving ? "Archiving..." : "Save Itinerary"}
        </button>
      </div>
    </motion.div>
  );
};

export default PlanPage;
