---
name: worker-wire-safety
description: Review and implement messages crossing Web Workers, Node worker_threads, MessagePorts, or Effect worker RPC boundaries. Use when changing worker requests, responses, DTOs, parser/compiler results, or cross-worker transport.
---

# Worker Wire Safety

## Rule

Cross worker boundaries with intentional plain-data DTOs only.

## Review

- Identify every request/result boundary changed.
- Define DTO fields; keep runtime behavior local.
- Reject functions, callbacks, services, loggers, connections, caches, ports, streams, fibers, parser contexts, and class-instance state.
- Do not keep discovered infrastructure on semantic/model instances. Resolve it where used.
- Do not rely on `JSON.stringify`, `toJSON`, property enumerability, or prototype loss to sanitize a payload.
- Use explicit `toWire`/`fromWire` conversion when a class needs rehydration after transport.
- Schema-validate wire contracts where schemas exist.
- Treat `worker-rpc-wire-contract` warnings as schema-migration work; do not add opaque payload fields.
- List transferables explicitly; do not send live wrappers around them.

## Tests

- `structuredClone` an actual outgoing request/result, not only a hand-built subset.
- Exercise populated optional fields, nested symbols, and references.
- Install a function-bearing logger before producing the payload.
- Assert transport succeeds and the receiver can decode/rehydrate it.
- Run the relevant browser-worker test when the boundary supports Web Workers.

## Red Flags

```ts
class SymbolReference {
  private logger = getLogger();
}

postMessage(domainInstance);

JSON.stringify(payload); // assumed transport validation
```

## Preferred Shape

```ts
const wire = toWire(model); // data only
structuredClone(wire);
const model = fromWire(wire);
```
