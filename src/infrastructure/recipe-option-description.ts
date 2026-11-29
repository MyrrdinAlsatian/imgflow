import * as v from "valibot";

const scalar = v.union([v.string(), v.number(), v.boolean(), v.null()]);

type Scalar = v.InferOutput<typeof scalar>;

type OptionRule = Readonly<{
  type: string;
  requirement?: unknown;
  pipe?: readonly OptionRule[];
}>;

/** The Valibot schema properties used by the recipe and override declarations. */
type OptionSchema = Readonly<{
  type: string;
  wrapped?: OptionSchema;
  default?: unknown;
  entries?: Readonly<Record<string, OptionSchema>>;
  options?: readonly (OptionSchema | Scalar)[];
  key?: string;
  item?: OptionSchema;
  literal?: unknown;
  pipe?: readonly OptionRule[];
}>;

type OptionDescription = Readonly<{
  type: string;
  required?: boolean;
  default?: Scalar;
  value?: Scalar;
  values?: readonly Scalar[];
  alternatives?: readonly OptionDescription[];
  discriminator?: string;
  properties?: Readonly<Record<string, OptionDescription>>;
  items?: OptionDescription;
  constraints?: Readonly<Record<string, number | boolean | string>>;
}>;

/** Visits constraints from an inner pipeline before those added by its wrapper. */
function* optionRules(schema: OptionRule): Generator<OptionRule> {
  for (const rule of schema.pipe ?? []) {
    yield* optionRules(rule);
    yield rule;
  }
}

/** Projects recipe input options without serializing validators, transforms or internal values. */
export function describeRecipeOption(schema: OptionSchema): OptionDescription {
  if (schema.wrapped) {
    const option = describeRecipeOption(schema.wrapped);

    return v.is(scalar, schema.default)
      ? { ...option, required: false, default: schema.default }
      : { ...option, required: false };
  }

  const constraints: Record<string, number | boolean | string> = {};

  for (const rule of optionRules(schema)) {
    if (rule.type === "integer" || rule.type === "safe_integer") constraints.integer = true;

    if (rule.type === "regex" && rule.requirement instanceof RegExp) {
      constraints.pattern = rule.requirement.source;
      constraints.patternFlags = rule.requirement.flags;
    }

    if (!v.is(v.number(), rule.requirement)) continue;

    switch (rule.type) {
      case "min_value":
        constraints.min = rule.requirement;
        break;
      case "max_value":
        constraints.max = rule.requirement;
        break;
      case "min_length":
        constraints.minLength = rule.requirement;
        break;
      case "max_length":
        constraints.maxLength = rule.requirement;
        break;
    }
  }

  const base = Object.keys(constraints).length ? { constraints } : {};

  if (schema.entries) {
    return {
      type: "object",
      properties: Object.fromEntries(
        Object.entries(schema.entries).map(([key, field]) => [key, describeRecipeOption(field)]),
      ),
    };
  }

  if (schema.item) return { type: "array", items: describeRecipeOption(schema.item), ...base };

  if (v.is(scalar, schema.literal)) return { type: "literal", value: schema.literal };

  if (schema.options) {
    if (schema.type === "picklist") {
      const values = schema.options.flatMap((option) =>
        v.is(scalar, option) ? [option] : [],
      );
      
      return { type: "enum", values };
    }

    const alternatives = schema.options.flatMap((option) =>
      v.is(scalar, option) ? [] : [describeRecipeOption(option)],
    );

    return schema.key
      ? { type: "union", discriminator: schema.key, alternatives }
      : { type: "union", alternatives };
  }

  return { type: schema.type, ...base };
}
