const AfriDebugSolutionRecommender = {
  recommend(results = []) {
    const eligible = Array.isArray(results)
      ? results.filter(item => item && item.verified === true)
      : [];

    if (!eligible.length) {
      return {
        found: false,
        confidence: "NONE",
        recommendation: null
      };
    }

    const best = eligible[0];
    return {
      found: true,
      confidence:
        best.similarity >= 0.90 ? "HIGH" :
        best.similarity >= 0.60 ? "MEDIUM" :
        "LOW",
      recommendation: {
        id: best.id,
        issue: best.issue,
        resolution: best.resolution,
        similarity: best.similarity,
        verified: true
      }
    };
  },

  health() {
    return {
      service: "AfriDebugSolutionRecommender",
      status: "healthy"
    };
  }
};

export default AfriDebugSolutionRecommender;
