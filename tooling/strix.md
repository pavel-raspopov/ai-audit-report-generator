# Strix — autonomous AI pentesting (OPT-IN)

Source: https://github.com/usestrix/strix (Apache-2.0) · https://docs.strix.ai

Vendored skills (9): `penetration-testing-with-strix`, `web-app-penetration-testing`, `api-security-testing`, `find-security-vulnerabilities-in-code`, `fix-security-vulnerabilities-with-strix`, `owasp-top-10-testing`, `application-security-testing`, `ci-security-scanning-with-strix`, `managed-pentesting-with-strix`.

## ⚠️ Authorized use only

Strix actually exploits targets. Run **only** against systems you own or have explicit written permission to test.

## Install

```sh
curl -sSL https://strix.ai/install | bash    # or: pipx install strix-agent
export STRIX_LLM="openrouter/z-ai/glm-5.3"   # or anthropic/..., openai/...
export LLM_API_KEY="your-api-key"
docker info                                   # Docker must be running
strix --target ./app-directory
```

Results land in `strix_runs/<run-name>`; view with `strix view`.

## When the agent may use it

- The user explicitly asks for a pentest, security audit, exploit validation, or CI security scanning.
- The skill workflow loads first (e.g. `penetration-testing-with-strix`) and governs scope, credentials, and reporting.

## Do NOT

- Run on third-party systems without authorization.
- Run as part of ordinary feature work or "just to check".
- Treat findings as green-light to modify code without user-confirmed remediation (see `fix-security-vulnerabilities-with-strix` skill).
