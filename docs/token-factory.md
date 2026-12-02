# Token Factory integration plan

The rubric gives 40% to measurable model advantage and Token Factory use. The deck claims both. This plan makes the claim true with the smallest change. It is written for the product owner, not for the pitch deck.

Source: the six criteria and weights pasted by the owner on 2 December 2026. Product and user value 25%, problem and company potential 20%, measurable model advantage 20%, technical execution and Token Factory use 20%, demo clarity 10%, responsible design 5%.

## What to build

1. A Token Factory client with chat and embeddings.
2. A draft path that uses Llama 3.3 70B on Token Factory.
3. An embedding re-rank that uses Qwen3-Embedding-8B on Token Factory.
4. A benchmark script and a results table.

## Environment

```sh
NEBIUS_API_KEY=...
NEBIUS_BASE_URL=https://api.tokenfactory.nebius.com/v1/
NEBIUS_CHAT_MODEL=meta-llama/Llama-3.3-70B-Instruct
NEBIUS_EMBED_MODEL=Qwen/Qwen3-Embedding-8B
```

The generic base URL routes requests. If the endpoint page shows a region, use the regional URL instead, for example `https://api.tokenfactory.eu-north1.nebius.com/v1/`. The Qwen3-Embedding-8B public endpoint currently shows `eu-north1`.

Do not hardcode the key. Keep the template fallback when the key is missing.

## Code map

| File | Change |
| --- | --- |
| `lib/token-factory.ts` | New. Chat and embeddings over `fetch`, no new dependency. |
| `app/api/draft/route.ts` | In `generate()`, try Token Factory before the eve client. Return `mode: "token-factory"`. |
| `lib/store.ts` | After `completedRadar` builds the matches, call the embedding re-rank on the top 30. |
| `.env.example` | Add the four variables. |
| `scripts/bench-tokenfactory.mjs` | New. Runs the benchmark and writes a results file. |

The scan route and the server page both call `completedRadar`, so one re-rank inside `completedRadar` covers both.

## Minimal client

```ts
const base = process.env.NEBIUS_BASE_URL ?? "https://api.tokenfactory.nebius.com/v1/";

export const tokenFactoryReady = () => Boolean(process.env.NEBIUS_API_KEY);

export async function chat(system: string, user: string): Promise<string> {
  const response = await fetch(`${base}chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${process.env.NEBIUS_API_KEY}`
    },
    body: JSON.stringify({
      model: process.env.NEBIUS_CHAT_MODEL ?? "meta-llama/Llama-3.3-70B-Instruct",
      messages: [
        { role: "system", content: system },
        { role: "user", content: user }
      ],
      temperature: 0.2,
      max_tokens: 600
    }),
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error(`token factory ${response.status}`);
  const json = await response.json();
  return json.choices[0].message.content as string;
}

export async function embed(input: string[]): Promise<number[][]> {
  const response = await fetch(`${base}embeddings`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${process.env.NEBIUS_API_KEY}`
    },
    body: JSON.stringify({
      model: process.env.NEBIUS_EMBED_MODEL ?? "Qwen/Qwen3-Embedding-8B",
      input
    }),
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error(`token factory ${response.status}`);
  const json = await response.json();
  return json.data.map((row: { embedding: number[] }) => row.embedding);
}
```

Use the existing usage caps and the existing 25-second timeout pattern. Keep the template fallback.

## Re-rank

1. Take the top 30 keyword matches.
2. Embed the profile text once and the 30 listing texts in one call.
3. Score with cosine similarity.
4. Blend: `0.6 * embedding + 0.4 * normalized keyword score`.
5. Return the same shape, with `rerank: "qwen3"` on the radar.

Do not remove the keyword filter. Use embeddings to re-rank a filtered set, not to search the full catalog. That keeps cost low and deadlines exact.

## Benchmark

- 12 profiles. Use the demo profile, 6 real founder profiles, and 5 synthetic ones across sectors.
- 20 listings per profile from the live catalog.
- Label the top 5 by hand: sector, region, kind, deadline.
- Compare keyword-only against keyword plus embedding re-rank.
- Report precision@5, p50 latency, and cost per scan.
- Run each variant 3 times.
- Write `docs/token-factory-results.md`.

Cost assumptions: 15k input and 1k output tokens per scan. Llama 3.3 70B at USD 0.13 per M input and USD 0.40 per M output. Qwen3-Embedding-8B at USD 0.01 per M tokens.

## Acceptance

- `POST /api/draft` returns `mode: "token-factory"` when the key is set.
- `GET /api/radar` returns `rerank: "qwen3"`.
- The benchmark table exists.
- The demo shows a Token Factory draft, not only a template draft.
- The deck's slide 5 numbers match the measured result. If the measurement is worse than the projection, change the slide, not the measurement.

## Fallback if there is no key by 15:30

Do not claim live use.

- Slide 6: change the box `Token Factory` to `Open models · planned`.
- Slide 5: change the headline to `The index carries the accuracy. The model writes.` Keep the cost table but label it `projected`.
- The demo stays on the current path.
- Say "the model layer is next" if a judge asks.

This costs points on two criteria. It is still better than a claim that cannot be shown.

## Time boxes

- 45 minutes: chat path, draft mode, key set, one live draft.
- 90 minutes: embeddings, re-rank, benchmark, results table.
- 10 minutes: update slides 5 and 6 with measured numbers.
