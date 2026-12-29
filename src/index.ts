import { v, type Infer } from "convex/values";
import { Option } from "effect";
import {
  defineResourceProvider,
  defineResourceType,
  OPERATION_DEFAULTS,
  segmentedId,
  type ComponentName,
  type ProviderComponentApi,
} from "jive-abstract-resource-provider";

// Several models can share the same subscription and its allowance.
const subscriptionId = segmentedId({
  parts: [{ name: "subscription", allowed: /^[a-z0-9][a-z0-9._-]*$/ }],
  ignoresCase: false,
  reach: "subscription",
});

const allowance = v.object({
  window: v.string(),
  remainingPercent: v.union(v.number(), v.null()),
  resetsAt: v.optional(v.number()),
});

const capacity = v.union(
  v.null(),
  v.object({
    available: v.boolean(),
    plan: v.optional(v.string()),
    windows: v.optional(v.union(v.array(allowance), v.null())),
  }),
);

// A call's list price and the charge the provider attributes to it are different measurements.
const charge = { provider: v.string(), model: v.string(), value: v.number() };
const usage = v.union(
  v.object({ ...charge, unit: v.literal("usd") }),
  v.object({ ...charge, unit: v.literal("percent"), subscription: v.string(), window: v.string() }),
);
const spend = v.object({
  model: v.string(),
  inputTokens: v.number(),
  cacheReadTokens: v.number(),
  cacheWriteTokens: v.number(),
  outputTokens: v.number(),
  costUsd: v.number(),
});
const generation = v.union(
  v.object({ status: v.literal("generated"), text: v.string(), spend, usage: v.optional(v.array(usage)) }),
  v.object({ status: v.literal("unavailable"), reason: v.string(), retryAt: v.optional(v.number()) }),
);

export type InferenceCapacity = Infer<typeof capacity>;
export type GenerationResult = Infer<typeof generation>;

/** The connected system owns the subscription. Workflows can use only the models it authorizes. */
export const agentic = defineResourceProvider({
  kind: "agentic",
  resourceTypes: {
    "generative-inference": defineResourceType({
      module: "inference",
      label: "Model subscriptions",
      description: "Subscriptions that workflows can use to generate text",
      spec: v.object({}),
      resource: v.object({ id: v.string() }),
      changes: v.object({}),
      parent: v.object({}),
      id: subscriptionId,
      createdIn: { id: subscriptionId, readId: () => Option.none(), write: (spec) => spec },
      listedIn: "everything",
      idAfterChanges: () => "unchanged",
      permissions: ["read", "generate"],
      requires: { get: "read", list: "read", create: "read", update: "read", remove: "read" },
      operations: {
        capacity: {
          ...OPERATION_DEFAULTS,
          execution: "query",
          requires: "generate",
          // The organization's availability probe for steps without a model group sends only the bound id.
          args: { model: v.optional(v.string()) },
          returns: capacity,
        },
        generate: {
          ...OPERATION_DEFAULTS,
          requires: "generate",
          args: { model: v.string(), system: v.string(), prompt: v.string() },
          returns: generation,
        },
      },
    }),
  },
});

export type AgenticComponentApi<Name extends ComponentName = ComponentName> = ProviderComponentApi<typeof agentic, Name>;
