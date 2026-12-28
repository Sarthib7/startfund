# Contributing

Startfund is open source under the Apache 2.0 license. Contributions are welcome.

All participants must follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## Development setup

Use Node.js 24 or later. From a fresh checkout:

```sh
git clone https://github.com/Sarthib7/startfund.git
cd startfund
npm ci
RADAR_DB_LOCAL=1 REGISTRATION_MODE=open npm run dev
```

Open [localhost:3100](http://localhost:3100). The local database uses SQLite under `.radar/`.

## Checks before a pull request

Run all three checks:

```sh
npm test
npx tsc --noEmit
npm run build
```

Run one test file with:

```sh
npx tsx --import ./scripts/test-env.mjs --test tests/<file>.test.ts
```

Do not change a test or check only to make it pass. Add a behavior test when a fix or feature changes observable behavior.

## Pull requests

- Branch from `main`.
- Keep one feature or fix in each pull request. Do not bundle unrelated changes.
- Keep pull requests small and focused.
- Include the commands you ran and their results in the pull request.
- Do not commit secrets, tokens, customer data, or private keys.
- Do not add a workaround that bypasses a site block, robots.txt refusal, or rate limit.
- Keep changes inside the issue scope.

## Documentation

Use short sentences and one idea per sentence. Date any measurement. Update `ARCHITECTURE.md` when a change affects components, call paths, storage, errors, or trust boundaries.

## Security

Follow [SECURITY.md](SECURITY.md) for vulnerability reports.
