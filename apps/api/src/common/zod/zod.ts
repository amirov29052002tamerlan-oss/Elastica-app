import { applyDecorators, type PipeTransform } from '@nestjs/common';
import { ApiBody, ApiParam, ApiQuery, ApiResponse } from '@nestjs/swagger';
import { z } from 'zod';

/** Validates and parses a body or query with a zod schema (errors become VALIDATION_FAILED). */
export class ZodPipe<S extends z.ZodType> implements PipeTransform<unknown, z.output<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.output<S> {
    return this.schema.parse(value);
  }
}

export const zp = <S extends z.ZodType>(schema: S) => new ZodPipe(schema);

type JsonSchema = Record<string, unknown>;

/** Named schemas (zod `.meta({ id })`) collected for `components.schemas` of the document. */
const components: Record<string, JsonSchema> = {};
export const openApiComponents = () => components;

export function openApiSchema(schema: z.ZodType, io: 'input' | 'output' = 'output'): JsonSchema {
  const json = z.toJSONSchema(schema, {
    target: 'openapi-3.0',
    io,
    unrepresentable: 'any',
  }) as JsonSchema;
  delete json.$schema;
  const defs = (json.definitions ?? {}) as Record<string, JsonSchema>;
  delete json.definitions;
  for (const [id, def] of Object.entries(defs))
    components[id] = toComponentRefs(stripPatterns(def));
  return toComponentRefs(stripPatterns(json));
}

function toComponentRefs(node: JsonSchema): JsonSchema {
  return JSON.parse(
    JSON.stringify(node).replaceAll('"#/definitions/', '"#/components/schemas/'),
  ) as JsonSchema;
}

// Long regexes from z.iso.* add noise to the OpenAPI document; `format` already says it.
function stripPatterns(node: unknown): JsonSchema {
  if (Array.isArray(node)) return node.map(stripPatterns) as unknown as JsonSchema;
  if (node && typeof node === 'object') {
    const out: JsonSchema = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === 'pattern' && (node as JsonSchema).format) continue;
      out[k] = stripPatterns(v);
    }
    return out;
  }
  return node as JsonSchema;
}

export const ApiZodBody = (schema: z.ZodType) =>
  ApiBody({ schema: openApiSchema(schema, 'input') as never });

export function ApiZodQuery(schema: z.ZodObject) {
  const json = openApiSchema(schema, 'input') as {
    properties?: Record<string, JsonSchema>;
    required?: string[];
  };
  return applyDecorators(
    ...Object.entries(json.properties ?? {}).map(([name, s]) =>
      ApiQuery({ name, required: json.required?.includes(name) ?? false, schema: s as never }),
    ),
  );
}

export const ApiZodResponse = (schema: z.ZodType, status = 200, description = 'OK') =>
  ApiResponse({ status, description, schema: openApiSchema(schema) as never });

/** Documents the `:id` path parameter (a UUID) of a route. */
export const ApiIdParam = () =>
  ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } });
