# Agent routing SOP

At session start, after `/clear`, compaction, or a handoff, reload `AGENTS.md`, this policy, and the current task handoff before choosing a route. The tracked files are the recoverable policy; private chat history is not required.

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
- The Windows `cdx-18` and `cdx-74` launchers intentionally isolate logins and **do not override each account's model configuration**. A repo policy change does not change a running session or a private `config.toml`; model selection is explicit in the session/CLI. No automatic cross-account switching.
- Use `/fast` where actually supported. Do not claim a speed/mode change without evidence.
- The task owner assigns work, reconciles results, verifies the integrated change and reports evidence. Preserve one writer per file and one production operator across Cloudflare, production Neon, deployments and activation gates. Native delegation does not extend production, financial, messaging, data-access or spending authorization.
- Apply the current policy immediately when the founder changes it. Record relevant delegation, model capability limits and the single production owner in subsequent handoffs.

Sources: [GPT-6.2 Astra and Sol](https://openai.com/index/introducing-gpt-6-2-astra-sol/) and [GPT-6.1 Terra](https://openai.com/index/introducing-gpt-6-1-terra/). Model choices are a working policy to revisit after real workflow evaluations, not claims of benchmark-proven superiority for Apex.
