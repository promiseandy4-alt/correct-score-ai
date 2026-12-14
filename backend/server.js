
const express = require("express");
const cors = require("cors");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.json({
    message: "Correct Score AI backend is running",
    status: "online"
  });
});

app.get("/api/fixtures", async (req, res) => {
  const apiKey = process.env.SPORTAPI_KEY;

  if (!apiKey) {
    return res.status(500).json({
      error: "SportAPI key has not been configured"
    });
  }

  res.json({
    message: "Backend connected. SportAPI integration is the next step."
  });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
