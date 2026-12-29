import { expect, expectTypeOf, test } from "bun:test";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import type { Infer, VNull } from "convex/values";
import { Option, Result, Schema } from "effect";
import { extractResourceProviderManifest, isSafeId, operationExecutionOf, ResourceProviderManifestSchema } from "jive-abstract-resource-provider";
import * as providerModule from "./index";
import { agentic, type AgenticComponentApi, type GenerationResult, type InferenceCapacity } from "./index";

const inference = agentic.resourceTypes["generative-inference"];
const account = { id: "account-1", reach: "account-1", parts: { subscription: "account-1" } };

test("one subscription can fund several model choices without putting a model in the resource id", () => {
  expect(inference.id.parseId(account.id)).toEqual(Option.some(account));
  expect(inference.id.fromParts(account.parts)).toEqual(Option.some(account));
  expect(isSafeId(account)).toBe(true);
  expect(inference.createdIn.readId({})).toEqual(Option.none());
  expect(inference.createdIn.write({}, account)).toEqual({});
  expect(inference.listedIn).toBe("everything");
  expect(inference.idAfterChanges(account, {})).toBe("unchanged");
});

test.each(["", "*", "..", ".hidden", "-leading", "account/model", "account/user", "a b", "a?b", "a#b", "a%2fb"])("rejects %p as a subscription id", (id) => {
  expect(inference.id.parseId(id)).toEqual(Option.none());
  expect(inference.id.fromParts({ subscription: id })).toEqual(Option.none());
});

test("publishes the exact resource key, module and grant requirements for discovery and execution", () => {
  const manifest = Result.getOrThrow(
    extractResourceProviderManifest({ entry: providerModule, packageName: "jive-resource-provider-agentic", maybeConfiguredKind: Option.none() }),
  );
  const published = Schema.encodeSync(ResourceProviderManifestSchema)(manifest);
  expect(Schema.decodeUnknownSync(ResourceProviderManifestSchema, { onExcessProperty: "error" })(published)).toEqual(manifest);
  expect(published).toMatchObject({
    kind: "agentic",
    exportName: "agentic",
    resourceTypes: [
      {
        name: "generative-inference",
        module: "inference",
        idParts: ["subscription"],
        permissions: ["read", "generate"],
        requires: { create: "read", get: "read", list: "read", update: "read", remove: "read" },
        operations: [
          { name: "capacity", execution: "query", requires: "generate", idArguments: [] },
          { name: "generate", requires: "generate", idArguments: [] },
        ],
      },
    ],
  });
  const { capacity, generate } = inference.operations;
  expect(operationExecutionOf(capacity)).toBe("query");
  expect(operationExecutionOf(generate)).toBe("action");
  expect(capacity.args.model.isOptional).toBe("optional");
  expect(generate.args.model.isOptional).toBe("required");
  expect(capacity.authorizeOn).toBe("resource");
  expect(generate.authorizeOn).toBe("resource");
});

type Inference = AgenticComponentApi["inference"];
type Refused = { status: "refused"; reason: string };
type Scope = "connection" | "caller" | "id";

test("capacity accepts the availability probe and a specific model and exposes only public subscription fields", () => {
  expectTypeOf<keyof AgenticComponentApi>().toEqualTypeOf<"connection" | "inference">();
  expectTypeOf<keyof FunctionArgs<Inference["capacity"]>>().toEqualTypeOf<Scope | "model">();
  expectTypeOf<FunctionReturnType<Inference["capacity"]>>().toEqualTypeOf<InferenceCapacity | Refused>();
  type Reading = NonNullable<InferenceCapacity>;
  type Window = NonNullable<Reading["windows"]>[number];
  expectTypeOf<keyof Reading>().toEqualTypeOf<"available" | "plan" | "windows">();
  expectTypeOf<keyof Window>().toEqualTypeOf<"window" | "remainingPercent" | "resetsAt">();
  expectTypeOf<Window["remainingPercent"]>().toEqualTypeOf<number | Infer<VNull>>();
  expectTypeOf<Infer<VNull>>().toExtend<InferenceCapacity>();
  expectTypeOf<Infer<VNull>>().toExtend<Reading["windows"]>();
});

test("generation requires a model and returns metered text, temporary unavailability or a refusal", () => {
  expectTypeOf<keyof FunctionArgs<Inference["generate"]>>().toEqualTypeOf<Scope | "model" | "system" | "prompt">();
  expectTypeOf<FunctionReturnType<Inference["generate"]>>().toEqualTypeOf<GenerationResult | Refused>();
  type Generated = Extract<GenerationResult, { status: "generated" }>;
  expectTypeOf<Generated["spend"]>().toEqualTypeOf<{
    model: string;
    inputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    outputTokens: number;
    costUsd: number;
  }>();
  type Charge = NonNullable<Generated["usage"]>[number];
  expectTypeOf<keyof Extract<Charge, { unit: "usd" }>>().toEqualTypeOf<"provider" | "model" | "unit" | "value">();
  expectTypeOf<keyof Extract<Charge, { unit: "percent" }>>().toEqualTypeOf<"provider" | "model" | "unit" | "value" | "subscription" | "window">();
  expectTypeOf<keyof Extract<GenerationResult, { status: "unavailable" }>>().toEqualTypeOf<"status" | "reason" | "retryAt">();
});
