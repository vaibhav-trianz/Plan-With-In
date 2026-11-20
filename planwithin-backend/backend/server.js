require("dotenv").config();
const connectDB = require("./src/config/db");
const app = require("./src/app");

if (process.env.MONGO_URI) {
  connectDB();
} else {
  console.warn("MONGO_URI is not set: auth and plan history routes are unavailable.");
}

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
