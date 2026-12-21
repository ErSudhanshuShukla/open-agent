# Security policy

## Supported versions

QuietChat is under active development. Security fixes target the current default branch (`main`). Older revisions and forks are not guaranteed to receive security updates.

## Reporting a vulnerability

Please do not report security vulnerabilities in public GitHub issues, pull requests, or public Discord channels.

1. Open the repository's [Security advisories](https://github.com/ankurdotio/open-agent/security/advisories) page. If private vulnerability reporting is enabled, use **Report a vulnerability**.
2. If that option is unavailable, contact the repository maintainer [@ankurdotio](https://github.com/ankurdotio) privately through the project's Discord community or a private contact method listed on the maintainer's GitHub profile. Ask for a secure reporting channel before sharing sensitive technical details.

A useful report includes:

- A summary of the vulnerability and affected component.
- The affected version or commit, if known.
- Steps to reproduce in a local or authorized test environment.
- The potential impact, with sanitized supporting evidence.
- A proposed mitigation, if available.

Never include live API keys, JWT secrets, session tokens, passwords, or real users' private chat data. Do not test against other people's accounts or deployed systems without authorization.

Maintainers will assess reports and coordinate remediation and disclosure as appropriate. Please allow a reasonable opportunity to investigate and address the issue before publishing details.

For ordinary bugs and feature suggestions, use the repository's [issue templates](https://github.com/ankurdotio/open-agent/issues/new/choose) and follow [CONTRIBUTING.md](CONTRIBUTING.md).
