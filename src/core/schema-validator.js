const SUPPORTED_TYPES = new Set(["object", "array", "string", "number", "integer", "boolean", "null"]);
const SUPPORTED_KEYWORDS = new Set([
  "type", "properties", "required", "additionalProperties", "items",
  "enum", "const", "description", "minimum", "maximum", "minLength", "maxLength",
  "minItems", "maxItems", "minProperties", "maxProperties"
]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isSupportedType(type) {
  if (typeof type === "string") return SUPPORTED_TYPES.has(type);
  return Array.isArray(type)
    && type.length > 0
    && type.every(item => typeof item === "string" && SUPPORTED_TYPES.has(item))
    && new Set(type).size === type.length;
}

function assertSchema(schema, path = "$schema") {
  if (!isPlainObject(schema)) throw new TypeError(`Schema at ${path} must be an object.`);
  for (const keyword of Object.keys(schema)) {
    if (!SUPPORTED_KEYWORDS.has(keyword)) {
      throw new TypeError(`Unsupported schema keyword "${keyword}" at ${path}.`);
    }
  }

  if (schema.description !== undefined && typeof schema.description !== "string") {
    throw new TypeError(`Schema description at ${path} must be a string.`);
  }
  if (schema.type !== undefined && !isSupportedType(schema.type)) {
    throw new TypeError(`Unsupported schema type at ${path}.`);
  }
  for (const key of ["minimum", "maximum", "minLength", "maxLength", "minItems", "maxItems", "minProperties", "maxProperties"]) {
    if (schema[key] !== undefined && (!Number.isInteger(schema[key]) && !["minimum", "maximum"].includes(key))) {
      throw new TypeError(`Schema keyword "${key}" at ${path} must be an integer.`);
    }
    if (schema[key] !== undefined && (typeof schema[key] !== "number" || !Number.isFinite(schema[key]))) {
      throw new TypeError(`Schema keyword "${key}" at ${path} must be a finite number.`);
    }
    if (["minLength", "maxLength", "minItems", "maxItems", "minProperties", "maxProperties"].includes(key) && schema[key] < 0) {
      throw new TypeError(`Schema keyword "${key}" at ${path} cannot be negative.`);
    }
  }
  if (schema.minimum !== undefined && schema.maximum !== undefined && schema.minimum > schema.maximum) {
    throw new TypeError(`Schema minimum exceeds maximum at ${path}.`);
  }
  for (const [minKey, maxKey] of [["minLength", "maxLength"], ["minItems", "maxItems"], ["minProperties", "maxProperties"]]) {
    if (schema[minKey] !== undefined && schema[maxKey] !== undefined && schema[minKey] > schema[maxKey]) {
      throw new TypeError(`Schema ${minKey} exceeds ${maxKey} at ${path}.`);
    }
  }
  if (schema.enum !== undefined && (!Array.isArray(schema.enum) || schema.enum.length === 0)) {
    throw new TypeError(`Schema enum at ${path} must be a non-empty array.`);
  }
  if (schema.required !== undefined && (!Array.isArray(schema.required) || schema.required.some(key => typeof key !== "string") || new Set(schema.required).size !== schema.required.length)) {
    throw new TypeError(`Schema required at ${path} must contain unique property names.`);
  }
  if (schema.additionalProperties !== undefined
    && typeof schema.additionalProperties !== "boolean"
    && !isPlainObject(schema.additionalProperties)) {
    throw new TypeError(`Schema additionalProperties at ${path} must be a boolean or schema object.`);
  }
  if (schema.properties !== undefined && !isPlainObject(schema.properties)) {
    throw new TypeError(`Schema properties at ${path} must be an object.`);
  }
  if (schema.items !== undefined && !isPlainObject(schema.items)) {
    throw new TypeError(`Schema items at ${path} must be an object.`);
  }
  for (const [key, child] of Object.entries(schema.properties ?? {})) {
    assertSchema(child, `${path}.properties.${key}`);
  }
  if (schema.items !== undefined) assertSchema(schema.items, `${path}.items`);
  if (isPlainObject(schema.additionalProperties)) {
    assertSchema(schema.additionalProperties, `${path}.additionalProperties`);
  }
}

function matchesType(value, type) {
  if (Array.isArray(type)) return type.some(candidate => matchesType(value, candidate));
  switch (type) {
    case "object": return isPlainObject(value);
    case "array": return Array.isArray(value);
    case "string": return typeof value === "string";
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "integer": return Number.isSafeInteger(value);
    case "boolean": return typeof value === "boolean";
    case "null": return value === null;
    default: return true;
  }
}

function validateAt(value, schema, path, errors) {
  if (schema.type !== undefined && !matchesType(value, schema.type)) {
    const expected = Array.isArray(schema.type) ? schema.type.join(" or ") : schema.type;
    errors.push(`${path} must be ${expected}`);
    return;
  }
  if (schema.const !== undefined && !isDeepEqual(value, schema.const)) errors.push(`${path} must equal the declared constant`);
  if (schema.enum && !schema.enum.some(candidate => isDeepEqual(value, candidate))) errors.push(`${path} must match one of the allowed values`);

  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${path} is shorter than minLength`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${path} is longer than maxLength`);
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path} is below minimum`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path} is above maximum`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path} has fewer than minItems`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path} has more than maxItems`);
    if (schema.items) value.forEach((item, index) => validateAt(item, schema.items, `${path}[${index}]`, errors));
  }
  if (isPlainObject(value)) {
    const properties = schema.properties ?? {};
    if (schema.minProperties !== undefined && Object.keys(value).length < schema.minProperties) errors.push(`${path} has fewer than minProperties`);
    if (schema.maxProperties !== undefined && Object.keys(value).length > schema.maxProperties) errors.push(`${path} has more than maxProperties`);
    for (const key of schema.required ?? []) {
      if (!Object.hasOwn(value, key)) errors.push(`${path}.${key} is required`);
    }
    for (const [key, childValue] of Object.entries(value)) {
      if (Object.hasOwn(properties, key)) {
        validateAt(childValue, properties[key], `${path}.${key}`, errors);
      } else if (schema.additionalProperties === false) {
        errors.push(`${path}.${key} is not allowed`);
      } else if (isPlainObject(schema.additionalProperties)) {
        validateAt(childValue, schema.additionalProperties, `${path}.${key}`, errors);
      }
    }
  }
}

function isDeepEqual(left, right) {
  if (Object.is(left, right)) return true;
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  return leftKeys.length === rightKeys.length
    && leftKeys.every(key => Object.hasOwn(right, key) && isDeepEqual(left[key], right[key]));
}

export function assertValidSchema(schema, path) {
  if (schema === undefined) return;
  assertSchema(schema, path);
}

export function validateValue(value, schema, label = "value") {
  if (schema === undefined) return;
  const errors = [];
  validateAt(value, schema, label, errors);
  if (errors.length) {
    const error = new TypeError(`Invalid ${label}: ${errors.join("; ")}.`);
    error.code = "SCHEMA_VALIDATION_FAILED";
    error.details = errors;
    throw error;
  }
}
