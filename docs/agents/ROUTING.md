# Agent routing SOP

Start with the repository rules and the current brief for the work. Use the history for a specific missing decision or result. On handoff or compaction, carry the exact candidate, verified outcomes, open dependencies and next action. Reopen only missing evidence or changed instructions.

Use the tools, models and reasoning levels available in the active authenticated runtime. Recheck what it supports when the task changes or work moves to another runtime.

## Model and reasoning choices

- **GPT-6 Luna / Low or Medium:** economical default for exploration, routine implementation, straightforward tests, cleanup, and narrowly bounded tasks. Use Low when sufficient.
- **GPT-6.1 Terra / Medium** (`gpt-6.1-terra`): selective middle tier for screenshot/visual QA, real-browser and computer-use work, responsive interface inspection, document and invoice/PDF layout review, and narrowly scoped code/writing work that needs more than Luna but not Sol. Do **not** automatically use Terra for bulk routine tests, large codebases, or hard security/debugging tasks.
- **GPT-6.2 Sol / Medium** (`gpt-6.2-sol`): default strong model for substantial engineering, implementation across multiple files, integrations, nontrivial refactoring, and technical decisions.
- **GPT-6.2 Sol / High:** difficult debugging, security, concurrency, data integrity, complex integrations and high-stakes release analysis. De-escalate to Luna or Terra for bounded follow-up work after the hard part.
- **GPT-6 Astra, GPT-6.2 Astra, and Fable:** remain prohibited for this repository until the founder explicitly changes the restriction, including fallback and subagent use. This update does **not** authorize them.

Choose a model and reasoning level per task based on complexity, observed performance and usage efficiency. Use the least costly appropriate choice supported by the active runtime. When a listed choice is unavailable, use another permitted supported choice or report the capability gap. Subscription-authenticated usage and direct API billing are separate. Do not start a paid API workflow or incur additional spend to obtain a model, reasoning level, service tier or delegate without authorization.

## Execution and authorization

- Native sub-agents and review agents within the active authenticated profile are authorized by default whenever they materially improve quality, speed, or usage efficiency. Use delegation for distinct work such as independently reviewing security logic, implementing a separate component, or running isolated verification. Keep fan-out proportional, assign nonoverlapping write scopes, and avoid repeating another agent's work without a clear verification purpose.
- Launching another account, profile, or separate vendor session requires separate founder authorization. The inventory of `cc-umer`, `cc-muaz`, `cdx-18`, and `cdx-74` identifies available profiles. Each keeps its own login and history.
- Select the model and effort using the controls the active CLI or native delegation tool actually exposes. Check available models, effort levels and account access before applying overrides. Keep the current permitted selection when switching is unsupported, and verify any applied model, effort or speed mode before reporting it. Do not silently fall back to GPT-6.1 Sol when GPT-6.2 Sol is unavailable.
- The Windows `cdx-18` and `cdx-74` launchers preserve account isolation and forward options. Both local profiles start new routine threads on Luna Low at Standard. Use `-p build` for Sol Medium, `-p deep` for Sol High, and `-p visual` for Terra Medium. Use the model and effort picker in a running thread when the scope changes. Confirm the resolved route in the client. If the picker is unavailable, continue on the permitted route or start a scoped thread in the same profile with a compact handoff.
- Keep Standard for routine execution. Treat a supported Fast or Ultrafast selection as an explicit speed and allowance decision under the existing spending rules. Check the active tier after resuming a thread.
- The active agent with authorization for the release owns integration, deployment, verification and reporting. Before changing production, record the operator, scope and candidate in the shared brief and PR, check for concurrent releases and confirm the current remote state. Keep one production operator across Cloudflare, production Neon and activation gates. If the operator changes, explicitly transfer the lane and carry forward the current deployment, evidence and in-flight operations. A profile or account change alone neither transfers authorization nor requires the previous profile to return. The authorized agent uses available credentials within their scope and escalates actual permission gaps. Native delegation does not extend production, financial, messaging, data-access or spending authorization.
- Apply the current policy immediately when the founder changes it. Record relevant delegation, model capability limits and the single production owner in subsequent handoffs.

## Context and verification

- Use `rg`, tracked source and direct reads for known files and bounded changes. Use available symbol tools when cross-file navigation would materially cut reads. Return the specific excerpts or aggregate results needed to decide. Keep raw logs, screenshots and transcripts out of routine context.
- Use one CI or deployment watcher per release. Follow the same live handle while doing independent work. Recheck when it changes state or when the evidence would change the next action.
- Run focused tests during iteration. Reuse exact-candidate CI and prior acceptance when they cover the same behavior and environment. Rerun for a changed candidate, additional coverage, a different environment, or independent verification with a stated purpose. Keep required release gates and production readback.
- For design acceptance, compare the executable approved export and candidate at the same viewport width and height, input data, interaction state and motion preference. Record the reviewed surfaces and states, material deviations and the source components and assets reused. Functional CI, asset parity and spot screenshots are separate evidence and do not establish design acceptance. Reproduce gated states in an isolated fixture and identify them as such.
- The foundation matrix runs for PRs and pushes to `main`. Open a draft PR or use the manual workflow when branch CI is needed ahead of review.
- Delegate independent review, specialized work or separable implementation when it pays for its own context. Supply a tight brief and evidence target. A delegate and the owner can cite the same test result when reviewing the same candidate. Run a second check where it proves something distinct.

Sources: [GPT-6.2 Astra and Sol](https://openai.com/index/introducing-gpt-6-2-astra-sol/) and [GPT-6.1 Terra](https://openai.com/index/introducing-gpt-6-1-terra/). Model choices are a working policy to revisit after real workflow evaluations, not claims of benchmark-proven superiority for Apex.
