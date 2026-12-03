import { z } from "zod/v4";

function applyEnum(schema, definition) {
  const values = definition.enum ?? (Object.hasOwn(definition, "const") ? [definition.const] : null);
  if (!values) return schema;
  if (!Array.isArray(values) || values.length === 0) {
    throw new TypeError("MCP input schemas must use a non-empty enum.");
  }
  return schema.refine(value => values.some(candidate => Object.is(candidate, value)), "Value is not in the allowed set.");
}

export function jsonSchemaToZod(definition) {
  if (!definition || typeof definition !== "object" || Array.isArray(definition)) {
    throw new TypeError("A JSON Schema object is required.");
  }

  let result;
  switch (definition.type) {
    case "object": {
      const properties = definition.properties ?? {};
      const required = new Set(definition.required ?? []);
      const shape = {};
      for (const [key, child] of Object.entries(properties)) {
        const childSchema = jsonSchemaToZod(child);
        shape[key] = required.has(key) ? childSchema : childSchema.optional();
      }
      result = z.object(shape);
      result = definition.additionalProperties === false ? result.strict() : result.passthrough();
      if (definition.minProperties !== undefined || definition.maxProperties !== undefined) {
        result = result.refine(value => {
          const count = Object.keys(value).length;
          return (definition.minProperties === undefined || count >= definition.minProperties)
            && (definition.maxProperties === undefined || count <= definition.maxProperties);
        }, "Object property count is outside the allowed range.");
      }
      break;
    }
    case "array":
      result = z.array(definition.items ? jsonSchemaToZod(definition.items) : z.unknown());
      if (definition.minItems !== undefined) result = result.min(definition.minItems);
      if (definition.maxItems !== undefined) result = result.max(definition.maxItems);
      break;
    case "string":
      result = z.string();
      if (definition.minLength !== undefined) result = result.min(definition.minLength);
      if (definition.maxLength !== undefined) result = result.max(definition.maxLength);
      break;
    case "number":
      result = z.number();
      if (definition.minimum !== undefined) result = result.min(definition.minimum);
      if (definition.maximum !== undefined) result = result.max(definition.maximum);
      break;
    case "integer":
      result = z.number().int();
      if (definition.minimum !== undefined) result = result.min(definition.minimum);
      if (definition.maximum !== undefined) result = result.max(definition.maximum);
      break;
    case "boolean":
      result = z.boolean();
      break;
    case "null":
      result = z.null();
      break;
    case undefined:
      result = z.unknown();
      break;
    default:
      throw new TypeError(`Unsupported JSON Schema type for MCP: ${definition.type}`);
  }

  return applyEnum(result, definition);
}
