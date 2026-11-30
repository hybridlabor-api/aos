---
name: deep-research
description: "Run autonomous research tasks that plan, search, read, and synthesize information into comprehensive reports."
category: library
risk: safe
source: "https://github.com/sanjay3290/ai-skills/tree/main/skills/deep-research, https://github.com/google-gemini/demolab/tree/main/skills/deep-research"
date_added: "2026-02-27"
---

# Gemini Deep Research Skill

Run autonomous research tasks that plan, search, read, and synthesize information into comprehensive reports.

## Plan first

The report starts from the `research` template — question, evidence table, recommendation:

```bash
aos-plan-canvas new research <plan-dir>                     # scaffold the plan folder
aos-plan-canvas open <plan-dir> --mode bdb-plan-builder  # render and open in the browser
aos-plan-canvas await <plan-dir>/plan.mdx                # keep listening until the verdict
```

The approved plan is the artifact: this template has no components, so there is no agenttrail map. The full loop: the `plan-canvas` skill — a plain CLI, identical on every harness.

## When to Use This Skill

Use this skill when:
- Performing market analysis
- Conducting competitive landscaping
- Creating literature reviews
- Doing technical research
- Performing due diligence
- Need detailed, cited research reports

## Research method

1. **Scope first.** Ask only when the question is genuinely ambiguous. A single fact gets a direct answer or at most two sources. A broad topic is split into 3 to 5 non-overlapping sub-questions (2 to 3 on slow or high-effort models).
2. **Parallel tracks, bounded.** Give each research subagent one sub-question, a distinct angle or time frame, and a budget of 8 to 12 search or tool steps. Use a browser tool, if the harness has one, only for pages that need full rendering or a login. Without subagents, run the tracks one after another yourself.
3. **Primary sources.** Check each claim against the original source (filing, paper, official docs, dataset), not against search snippets. Keep exact quotes or raw output for every key number. A subagent that hits its budget returns verified findings and the open gaps instead of looping.
4. **No stragglers.** Read results as they arrive. If one track stalls while the others finish, stop it and continue with what you have. Run one follow-up pass only for gaps that matter. Start a separate verification subagent only for high-stakes or number-heavy reports.
5. **Report.** Cite inline, open with a two-sentence summary, and add an Unresolved section wherever sources conflict or data is missing.

## Requirements

- Python 3.8+
- httpx: `pip install -r requirements.txt`
- GEMINI_API_KEY environment variable

## Setup

1. Get a Gemini API key from [Google AI Studio](https://aistudio.google.com/)
2. Set the environment variable:
   ```bash
   export GEMINI_API_KEY=your-api-key-here
   ```
   Or create a `.env` file in the skill directory.

## Usage

### Start a research task
```bash
python3 scripts/research.py --query "Research the history of Kubernetes"
```

### With structured output format
```bash
python3 scripts/research.py --query "Compare Python web frameworks" \
  --format "1. Executive Summary\n2. Comparison Table\n3. Recommendations"
```

### Stream progress in real-time
```bash
python3 scripts/research.py --query "Analyze EV battery market" --stream
```

### Start without waiting
```bash
python3 scripts/research.py --query "Research topic" --no-wait
```

### Check status of running research
```bash
python3 scripts/research.py --status <interaction_id>
```

### Wait for completion
```bash
python3 scripts/research.py --wait <interaction_id>
```

### Continue from previous research
```bash
python3 scripts/research.py --query "Elaborate on point 2" --continue <interaction_id>
```

### List recent research
```bash
python3 scripts/research.py --list
```

## Output Formats

- **Default**: Human-readable markdown report
- **JSON** (`--json`): Structured data for programmatic use
- **Raw** (`--raw`): Unprocessed API response

## Cost & Time

| Metric | Value |
|--------|-------|
| Time | 2-10 minutes per task |
| Cost | $2-5 per task (varies by complexity) |
| Token usage | ~250k-900k input, ~60k-80k output |

## Best Use Cases

- Market analysis and competitive landscaping
- Technical literature reviews
- Due diligence research
- Historical research and timelines
- Comparative analysis (frameworks, products, technologies)

## Workflow

1. User requests research → Run `--query "..."`
2. Inform user of estimated time (2-10 minutes)
3. Monitor with `--stream` or poll with `--status`
4. Return formatted results
5. Use `--continue` for follow-up questions

## Exit Codes

- **0**: Success
- **1**: Error (API error, config issue, timeout)
- **130**: Cancelled by user (Ctrl+C)

## Limitations
- Use this skill only when the task clearly matches the scope described above.
- Do not treat the output as a substitute for environment-specific validation, testing, or expert review.
- Stop and ask for clarification if required inputs, permissions, safety boundaries, or success criteria are missing.
