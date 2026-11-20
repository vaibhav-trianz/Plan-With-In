const express = require("express");
const cors = require("cors");
const authRoutes = require("./routes/authRoutes");
const planRoutes = require("./routes/planRoutes");
const { createRefineRouter } = require("./refine/refineRoutes");

const app = express();
app.use(cors());
app.use(express.json());

// Routes
app.use("/api/auth", authRoutes); 
app.use("/api/plans", planRoutes);
app.use("/api/refine", createRefineRouter());

app.get("/", (req, res) => {
  res.send("PlanWithIn API running");
});

// Liveness: no database or external service is touched
app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

module.exports = app;
