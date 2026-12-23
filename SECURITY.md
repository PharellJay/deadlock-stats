# Security

## Reporting a vulnerability

Please do not open a public issue. Use [Report a vulnerability](https://github.com/deadlock-stats/deadlock-stats/security/advisories/new) instead: only the maintainers see it. Say which version you use, what an attacker could do and how to reproduce it.

Leave out your deadlock-api.com key, and other players' names and account IDs. Steam's `localconfig.vdf` contains login tickets, so never attach it.

## Supported versions

Only the latest [release](https://github.com/deadlock-stats/deadlock-stats/releases) gets fixes. The app offers it under Settings, Updates.

## What matters most

- installing or updating to something that is not a signed release from this repository
- writing or deleting files beyond what [CONTRIBUTING.md](CONTRIBUTING.md#what-the-app-touches) lists
- leaking the API key, or sending data about the player to anyone but deadlock-api.com
- running code through data the app reads: API answers, `console.log`, Steam and game files

Problems in deadlock-api.com or in Deadlock itself belong to their own teams.
