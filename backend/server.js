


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

// Automatic correct-score prediction engine

function poissonProbability(goals, expectedGoals) {
  let factorial = 1;

  for (let i = 2; i <= goals; i++) {
    factorial *= i;
  }

  return (
    Math.exp(-expectedGoals) *
    Math.pow(expectedGoals, goals) /
    factorial
  );
}


function getTeamStats(data, slug) {
  const results = Array.isArray(data.results)
    ? data.results
    : [];

  const teamName = (
    data.team?.name ||
    data.team?.team_name ||
    slug
  ).toLowerCase();

  const teamId = String(
    data.team?.id ||
    data.team?.team_id ||
    ""
  );

  let scored = 0;
  let conceded = 0;
  let matches = 0;

  let homeScored = 0;
  let homeConceded = 0;
  let homeMatches = 0;

  let awayScored = 0;
  let awayConceded = 0;
  let awayMatches = 0;

  for (const match of results) {
    const homeScore = Number(match.home_score);
    const awayScore = Number(match.away_score);

    if (
      !Number.isFinite(homeScore) ||
      !Number.isFinite(awayScore)
    ) continue;

    const homeId = String(match.home_id || "");
    const awayId = String(match.away_id || "");

    const homeName = String(
      match.home_team || ""
    ).toLowerCase();

    const awayName = String(
      match.away_team || ""
    ).toLowerCase();

    const isHome =
      (teamId && homeId === teamId) ||
      homeName.includes(teamName);

    const isAway =
      (teamId && awayId === teamId) ||
      awayName.includes(teamName);

    if (isHome && !isAway) {
      scored += homeScore;
      conceded += awayScore;
      matches++;

      homeScored += homeScore;
      homeConceded += awayScore;
      homeMatches++;

    } else if (isAway && !isHome) {
      scored += awayScore;
      conceded += homeScore;
      matches++;

      awayScored += awayScore;
      awayConceded += homeScore;
      awayMatches++;
    }
  }

  if (!matches) {
    throw new Error(
      "Could not identify recent results for " + slug
    );
  }

  return {
    matches,
    scored: scored / matches,
    conceded: conceded / matches,

    home: {
      matches: homeMatches,
      scored: homeMatches
        ? homeScored / homeMatches
        : scored / matches,
      conceded: homeMatches
        ? homeConceded / homeMatches
        : conceded / matches
    },

    away: {
      matches: awayMatches,
      scored: awayMatches
        ? awayScored / awayMatches
        : scored / matches,
      conceded: awayMatches
        ? awayConceded / awayMatches
        : conceded / matches
    }
  };
}


app.get("/api/predict", async (req, res) => {
  const home = String(req.query.home || "")
    .trim().toLowerCase();

  const away = String(req.query.away || "")
    .trim().toLowerCase();

  if (
    !/^[a-z0-9-]+$/.test(home) ||
    !/^[a-z0-9-]+$/.test(away) ||
    home === away
  ) {
    return res.status(400).json({
      error: "Enter two different valid team slugs."
    });
  }

  const apiKey = process.env.SPORTAPI_KEY;

  if (!apiKey) {
    return res.status(500).json({
      error: "SportAPI key is not configured."
    });
  }

  try {
    const headers = {
      "X-Api-Key": apiKey
    };

    const [homeResponse, awayResponse] =
      await Promise.all([
        fetch(
          API_URL + "/teams/slug/" +
          encodeURIComponent(home),
          { headers }
        ),
        fetch(
          API_URL + "/teams/slug/" +
          encodeURIComponent(away),
          { headers }
        )
      ]);

    if (!homeResponse.ok || !awayResponse.ok) {
      return res.status(502).json({
        error: "Could not retrieve both teams."
      });
    }

    const [homeData, awayData] =
      await Promise.all([
        homeResponse.json(),
        awayResponse.json()
      ]);

    if (
      homeData.success === false ||
      awayData.success === false
    ) {
      return res.status(404).json({
        error: "One or both teams were not found."
      });
    }

    const homeStats = getTeamStats(homeData, home);
    const awayStats = getTeamStats(awayData, away);
const homeTeamId = homeData.team?.id;
const awayTeamId = awayData.team?.id;

if (!homeTeamId || !awayTeamId) {
  throw new Error("Could not identify both team IDs.");
}
    const h2hResponse = await fetch(
  API_URL + "/fixtures/h2h/" +
  homeTeamId + "/" + awayTeamId,
  { headers }
);

const h2hData = await h2hResponse.json();

if (!h2hResponse.ok || h2hData.success === false) {
  throw new Error("Could not retrieve head-to-head history.");
}

const h2hMatches = Array.isArray(h2hData.data)
  ? h2hData.data.filter(match =>
      ["FT", "AET", "PEN", "PENS"].includes(
        String(match.status).toUpperCase()
      ) &&
      Number.isFinite(Number(match.home_score)) &&
      Number.isFinite(Number(match.away_score))
    )
  : [];

let h2hHomeGoals = 0;
let h2hAwayGoals = 0;
let h2hMatchesUsed = 0;
for (const match of h2hMatches) {
  if (
    String(match.home_id) === String(homeTeamId) &&
    String(match.away_id) === String(awayTeamId)
  ) {
    h2hHomeGoals += Number(match.home_score);
    h2hAwayGoals += Number(match.away_score);
    h2hMatchesUsed++;
    
  } else if (
    String(match.home_id) === String(awayTeamId) &&
    String(match.away_id) === String(homeTeamId)
  ) {
    h2hHomeGoals += Number(match.away_score);
    h2hAwayGoals += Number(match.home_score);
    h2hMatchesUsed++;
  }
}
  
let homeExpected = (
  homeStats.home.scored +
  awayStats.away.conceded
) / 2 * 1.10;

let awayExpected = (
  awayStats.away.scored +
  homeStats.home.conceded
) / 2 * 0.90;

// Use H2H only when at least 3 completed meetings exist
if (h2hMatchesUsed >= 3) {
  const h2hHomeAverage =
    h2hHomeGoals / h2hMatchesUsed;

  const h2hAwayAverage =
    h2hAwayGoals / h2hMatchesUsed;

  homeExpected =
    homeExpected * 0.80 +
    h2hHomeAverage * 0.20;

  awayExpected =
    awayExpected * 0.80 +
    h2hAwayAverage * 0.20;
}

// Keep expected goals within reasonable limits
homeExpected = Math.max(
  0.2,
  Math.min(4.5, homeExpected)
);

awayExpected = Math.max(
  0.2,
  Math.min(4.5, awayExpected)
);


    let scores = [];
    let homeWin = 0;
    let draw = 0;
    let awayWin = 0;

    for (let h = 0; h <= 7; h++) {
      for (let a = 0; a <= 7; a++) {
        const probability =
          poissonProbability(h, homeExpected) *
          poissonProbability(a, awayExpected);

        scores.push({
          score: h + "-" + a,
          probability: probability * 100
        });

        if (h > a) homeWin += probability;
        else if (h === a) draw += probability;
        else awayWin += probability;
      }
    }

    scores.sort(
      (a, b) => b.probability - a.probability
    );

    return res.json({
      success: true,
      model: "Experimental Poisson model",
      home_team: home,
      away_team: away,
      expected_goals: {
        home: Number(homeExpected.toFixed(2)),
        away: Number(awayExpected.toFixed(2))
      },
      recent_matches_used: {
  home: homeStats.matches,
  away: awayStats.matches
},
h2h_matches_used: h2hMatchesUsed,
      top_scores: scores.slice(0, 5).map(item => ({
        score: item.score,
        probability: Number(item.probability.toFixed(2))
      })),
      outcomes: {
        home_win: Number((homeWin * 100).toFixed(2)),
        draw: Number((draw * 100).toFixed(2)),
        away_win: Number((awayWin * 100).toFixed(2))
      },
      note: "Probabilities are estimates, not guaranteed results."
    });

  } catch (error) {
    return res.status(500).json({
      error: error.message ||
        "Prediction could not be calculated."
    });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
