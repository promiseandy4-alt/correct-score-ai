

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

  const date = req.query.date ||
    new Date().toISOString().slice(0, 10);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({
      error: "Date must use YYYY-MM-DD format"
    });
  }

  try {
    const response = await fetch(
      `https://sportapi.ai/api/fixtures/date/${date}`,
      {
        headers: {
          "X-Api-Key": apiKey
        }
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error: "SportAPI request failed",
        details: data
      });
    }

    res.json(data);

  } catch (error) {
    res.status(502).json({
      error: "Unable to connect to SportAPI"
    });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
