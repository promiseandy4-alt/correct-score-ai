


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
  const results = Array.isArray(data.results) ? data.results : [];

  const teamName =
    data.team?.name ||
    data.team?.team_name ||
    data.team_name ||
    slug;

  const teamId =
    data.team?.id ||
    data.team?.team_id ||
    data.team_id;

  const normalize = (value) =>
    String(value || "").trim().toLowerCase();

  const targetName = normalize(teamName);

  const matches = results
    .filter((match) => {
      const status = String(match.status || "").toUpperCase();

      // Exclude penalty-shootout results.
      if (status !== "FT" && status !== "AET") return false;
      if (
  !match.date ||
  !Number.isFinite(Date.parse(match.date))
) return false;
      if (
  match.home_score === null ||
  match.home_score === undefined ||
  match.away_score === null ||
  match.away_score === undefined ||
  match.home_score === "" ||
  match.away_score === ""
) return false;

const homeScore = Number(match.home_score);
const awayScore = Number(match.away_score);

if (
  !Number.isInteger(homeScore) ||
  !Number.isInteger(awayScore) ||
  homeScore < 0 ||
  awayScore < 0
) return false;

      const homeName = normalize(
        match.home_team || match.home_team_name
      );

      const awayName = normalize(
        match.away_team || match.away_team_name
      );

      const isHome =
        (teamId && Number(match.home_id) === Number(teamId)) ||
        homeName === targetName;

      const isAway =
        (teamId && Number(match.away_id) === Number(teamId)) ||
        awayName === targetName;

      if (!isHome && !isAway) return false;

      return true;
    })
    .map((match) => {
      const homeName = normalize(
        match.home_team || match.home_team_name
      );

      const isHome =
        (teamId && Number(match.home_id) === Number(teamId)) ||
        homeName === targetName;

      return {
        date: match.date,
        isHome,
        scored: isHome
          ? Number(match.home_score)
          : Number(match.away_score),
        conceded: isHome
          ? Number(match.away_score)
          : Number(match.home_score)
      };
    });

  function calculateAverage(list) {
    if (!list.length) {
      return { scored: 0, conceded: 0, count: 0 };
    }

    const now = Date.now();
    let totalWeight = 0;
    let scoredTotal = 0;
    let concededTotal = 0;

    for (const match of list) {
      const matchDate = Date.parse(match.date);
      const ageDays = Number.isFinite(matchDate)
        ? Math.max(0, (now - matchDate) / 86400000)
        : 0;

      // Newer matches receive more weight.
      const weight = Math.pow(0.5, ageDays / 45);

      totalWeight += weight;
      scoredTotal += match.scored * weight;
      concededTotal += match.conceded * weight;
    }

    return {
      scored: scoredTotal / totalWeight,
      conceded: concededTotal / totalWeight,
      count: list.length
    };
  }

  function blendVenue(venueStats, overallStats) {
    if (!venueStats.count) return overallStats;

    if (venueStats.count >= 3) return venueStats;

    const venueWeight =
      venueStats.count / (venueStats.count + 3);

    return {
      scored:
        venueStats.scored * venueWeight +
        overallStats.scored * (1 - venueWeight),

      conceded:
        venueStats.conceded * venueWeight +
        overallStats.conceded * (1 - venueWeight),

      count: venueStats.count
    };
  }

  const overall = calculateAverage(matches);

  const homeMatches = matches.filter((match) => match.isHome);
  const awayMatches = matches.filter((match) => !match.isHome);

  const home = blendVenue(
    calculateAverage(homeMatches),
    overall
  );

  const away = blendVenue(
    calculateAverage(awayMatches),
    overall
  );

  return {
    name: teamName,
    matches,
    home,
    away,
    overall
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
    if (
  homeStats.matches.length < 3 ||
  awayStats.matches.length < 3
) {
  return res.status(422).json({
    error: "Not enough completed matches to make a reliable prediction. At least 3 matches are required for each team."
  });
}
// H2H is not currently used in score calculations.
const h2hMatchesUsed = 0;

// Calculate expected goals using recent, venue-specific form.
// The getTeamStats function already applies recency weighting.

let homeExpected = (
  homeStats.home.scored +
  awayStats.away.conceded
) / 2;

let awayExpected = (
  awayStats.away.scored +
  homeStats.home.conceded
) / 2;

// Keep expected goals within reasonable limits.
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
    let totalProbability = 0;
    
    for (let h = 0; h <= 7; h++) {
      for (let a = 0; a <= 7; a++) {
        const probability =
          poissonProbability(h, homeExpected) *
          poissonProbability(a, awayExpected);

        scores.push({
          score: h + "-" + a,
          probability: probability * 100
        });
        
        totalProbability += probability;
        
        if (h > a) homeWin += probability;
        else if (h === a) draw += probability;
        else awayWin += probability;
      }
    }
if (totalProbability > 0) {
  homeWin /= totalProbability;
  draw /= totalProbability;
  awayWin /= totalProbability;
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
  home: homeStats.matches.length,
  away: awayStats.matches.length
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
