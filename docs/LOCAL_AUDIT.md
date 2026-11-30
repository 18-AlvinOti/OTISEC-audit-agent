# Local audits (Claude first, DeepSeek fallback)

`npm run audit:local` runs the same audit as www.otisec.live — same prompt, static features,
Web3 Audit Corpus attack-vector profile and precedent links — on your own machine.

1. **Claude** through the Claude Code CLI, logged into your own Claude subscription. It uses your
   plan's usage; no API key is needed.
2. **DeepSeek** (`DEEPSEEK_API_KEY` from the environment or `.env`) if Claude Code is missing,
   not logged in, out of usage, or fails.

There is no 300-second Vercel limit locally (default per-provider timeout: 30 minutes).

> Personal use only. Your subscription powers audits *you* run. The website must keep using an
> API provider. Don't connect a subscription login to the hosted site.

## One-time setup

```sh
# Install Claude Code (see https://docs.claude.com/en/docs/claude-code/setup), then log in:
claude          # run /login and pick your Claude account, then exit
```

If `ANTHROPIC_API_KEY` is set in your shell, the runner removes it for the Claude process,
so usage goes to your subscription instead of an API account.

## Usage

```sh
npm run audit:local -- ./path/to/repo
npm run audit:local -- src/Vault.sol src/Oracle.sol --readme docs/spec.md
npm run audit:local -- ./repo --model opus            # pick the Claude model
npm run audit:local -- ./repo --provider deepseek     # skip Claude
npm run audit:local -- --help
```

Folders go through the same scope filter as the website: tests, mocks, scripts and vendored libs
are dropped. Files you name directly are always included. A folder's `README*` is added as
protocol docs automatically.

Reports are written to `audit-reports/` (git-ignored) as `<name>-<timestamp>.md` and `.json`.
