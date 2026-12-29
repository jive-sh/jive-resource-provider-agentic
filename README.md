# jive-resource-provider-agentic

This package defines how a Jive workflow checks a model subscription’s remaining allowance and generates text.
Connectors implement the same two operations, so a workflow can use different subscriptions without handling sign-in
credentials or learning each service’s billing format.

For example, a workflow can declare one writer and choose a model for its drafting step.

```ts
const resources = {
  writer: { provider: "agentic", type: "generative-inference", permissions: ["generate"] },
} as const;

const modelGroups = {
  drafting: {
    kind: "agent",
    title: "Writers",
    choices: [{ resource: "writer", model: "claude-opus-5-5" }],
  },
} as const;
```

The organization binds `writer` to a subscription on an installed, authorized connector. Several model choices can
share that subscription and its limits. The binding identifies the subscription. The model group names the exact
model to use. For classification with Jev, use the [classifier provider](https://github.com/jive-sh/jive-resource-provider-classifier).

## Implement a connector

Import `agentic` from `jive-resource-provider-agentic` and use it in the connector’s `providers` list.
The [provider definition](src/index.ts) exports `AgenticComponentApi` for type checking. The
[connector framework](https://github.com/jive-sh/jive-abstract-connector) handles sign-in and checks grants.
This package contains no service login or model implementation.

Each `generative-inference` resource has a single subscription ID such as `account-1`. Use lowercase letters,
digits, dots, hyphens or underscores, starting with a letter or digit. The `read` permission allows discovery with
`get` and `list`. The external service owns the subscription, so refuse `create`, `update` and `remove`.

### Check a subscription

Implement `inference.capacity` as a read-only query. It requires `generate` on the bound subscription.
The organization supplies the connection, caller, subscription ID and model. Check that the exact model is
available on this subscription before returning its latest authorized reading. A query can read the connector’s
stored data. It cannot call the external service or open a login credential.

```json
{
  "available": false,
  "plan": "Max",
  "windows": [
    { "window": "Daily", "remainingPercent": 0, "resetsAt": 1900000000000 },
    { "window": "Weekly", "remainingPercent": 65 }
  ]
}
```

- Return `null` when the subscription or model cannot be verified. A denied grant produces a refusal. Neither
  response provides subscription details.
- Return `available: false` for a verified model that cannot work now. Keep any known limits in the response.
  The organization tracks active runs separately.
- Omit an unknown plan. Omit `windows` or return `null` when the allowance is unknown. An empty array means
  the service reports no windows. A remaining percentage of `0` means exhaustion. Use `null` for an unknown
  percentage and omit an unknown reset time. All timestamps are Unix milliseconds.
- For steps without a model group, the organization can omit the model to check availability alone. This probe
  grants no permission to choose a model for generation.

Use public labels only. The organization supplies the connector’s display name and groups readings by binding.
Keep account identifiers, email addresses, credentials, local paths and raw service responses out of readings.

### Generate text

Implement `inference.generate` as an action requiring `generate`. The workflow supplies `model`, `system` and
`prompt`. The organization supplies the bound connection, caller and subscription ID. The organization checks its
spending limit before assigning agent work. For a step with a model group, the live run grant limits each call
to the resource and model selected for that run. Refuse a mismatch or an expired grant. Never substitute another
model, subscription or billing source.

- On success return `status: "generated"`, `text` and `spend`. Record the model, uncached input tokens
  (`inputTokens`), `cacheReadTokens`, `cacheWriteTokens`, `outputTokens` and the list price in `costUsd`.
- Include `usage` only when the service attributes a charge to this call. Each entry gives `provider`, `model`,
  `unit` and `value`. For `"usd"`, report the billed amount. For `"percent"`, include a public `subscription`
  label and `window` and report percentage points consumed. Never infer a subscription charge from list price.
- For a temporary outage or rate limit return `status: "unavailable"`, a public `reason` and, when known,
  `retryAt` in Unix milliseconds. Keep the connector’s `"refused"` result for denied calls.

## Developing

```sh
bun install
bun run jive:cicd:build
bun run jive:cicd:audit
```

The build validates the provider and writes its manifest to `dist/base/package.json`. The
[audit](https://github.com/jive-sh/jive-abstract-resource-provider#what-the-audit-needs) checks the types, tests,
formatting and published contract.
