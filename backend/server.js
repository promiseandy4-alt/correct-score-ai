


const express = require("express");
const cors = require("cors");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

const API_URL = "https://sportapi.ai/api";

async function sportApiRequest(endpoint, res) {
  const apiKey = process.env.SPORTAPI_KEY;

  if (!apiKey) {
    return res.status(500).json({
      error: "SportAPI key has not been configured"
    });
  }

  try {
    const response = await fetch(
      API_URL + endpoint,
      {
        headers: {
          "X-Api-Key": apiKey
        }
      }
    );

    const data = await response.json();

    return res.status(response.status).json(data);

  } catch (error) {
    return res.status(502).json({
      error: "Unable to connect to SportAPI"
    });
  }
}

// Backend status
app.get("/", (req, res) => {
  res.json({
    message: "Correct Score AI backend is running",
    status: "online"
  });
});

// Worldwide fixtures
app.get("/api/fixtures", async (req, res) => {
  const date = req.query.date ||
    new Date().toISOString().slice(0, 10);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({
      error: "Date must use YYYY-MM-DD format"
    });
  }

  return sportApiRequest(
    "/fixtures/date/" + date,
    res
  );
});

// Team lookup using a slug, e.g. arsenal
app.get("/api/teams/slug/:slug", async (req, res) => {
  const slug = req.params.slug.trim().toLowerCase();

  if (!/^[a-z0-9-]+$/.test(slug)) {
    return res.status(400).json({
      error: "Invalid team slug"
    });
  }

  return sportApiRequest(
    "/teams/slug/" + encodeURIComponent(slug),
    res
  );
});

// Team profile and recent matches using team ID
app.get("/api/teams/:id", async (req, res) => {
  const id = req.params.id;

  if (!/^\d+$/.test(id)) {
    return res.status(400).json({
      error: "Team ID must be numeric"
    });
  }

  return sportApiRequest(
    "/teams/" + id,
    res
  );
});

// Head-to-head history
app.get("/api/h2h/:team1/:team2", async (req, res) => {
  const { team1, team2 } = req.params;

  if (!/^\d+$/.test(team1) || !/^\d+$/.test(team2)) {
    return res.status(400).json({
      error: "Both team IDs must be numeric"
    });
  }

  return sportApiRequest(
    "/fixtures/h2h/" + team1 + "/" + team2,
    res
  );
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
