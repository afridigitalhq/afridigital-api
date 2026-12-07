const AfriDebugPatternMatcher = {
  match(issue = "", cases = []) {
    const query = String(issue ?? "").trim().toLowerCase();
    if (!query || !Array.isArray(cases)) {
      return { matches: [], confidence: "NONE" };
    }

    const results = cases.filter(item => {
      if (!item || item.verified !== true) return false;
      const candidate = String(item.issue ?? "").trim().toLowerCase();
      return candidate.length > 0 && query.includes(candidate);
    });

    return {
      matches: results,
      confidence: results.length ? "LOW" : "NONE"
    };
  },

  health() {
    return { service: "AfriDebugPatternMatcher", status: "healthy" };
  }
};

export default AfriDebugPatternMatcher;
