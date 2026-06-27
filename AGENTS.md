## Agent skills

### Issue tracker

Issues are tracked as local markdown files under `.scratch/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Uses the default five-label vocabulary (needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout. See `docs/agents/domain.md`.

### Performance & Interaction Rules
1. **Prioritize Smooth Experience**: A smooth, lag-free user experience is the absolute highest priority. No frame-by-frame network operations, heavy synchronous loops, or console interceptions are allowed.
2. **Safe Logging Only**: Do not fetch or write logs over the network inside the render loop or results handlers. Keep debug logs strictly local (`console.log`) or throttled to minor occurrences (e.g. only on gesture transition state changes).
3. **No Global Console Interceptors**: Never hook `console.error` or `console.warn` as they can create infinite recursion loops and tank performance.

