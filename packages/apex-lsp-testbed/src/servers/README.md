# Apex Language Server Implementations

Server implementations for running the Apex Language Server standalone (outside VS Code).

## Prerequisites

- Java 11+ (Jorje server)
- Node `^22.12.0 || >=24.0.0`

## Server Types

### jorje/ — Java-based Server (Jorje)

- Production-grade, full language support
- `javaServerLauncher.ts` — launch/configure the Java LS
- `runJavaServer.ts` — interactive demo

### nodeServer/ — Node.js Server (apex-ls)

- The CLI launches the bundled `packages/apex-ls/dist/server.node.js` (falling back to `packages/apex-ls/out/node/server.node.js`) over stdio
- `nodeServer/index.ts` only re-exports the web server harness

### webServer/ — Web Server Harness

- `webLanguageServerHarness.ts` — harness for the browser build of apex-ls
- `runWebServer.ts` — runs the harness standalone

### demo/ — Mock Server

- Simulated responses, no parsing
- For testing client infrastructure

## Usage

### Jorje

```bash
npm run start:jorje            # default
npm run start:jorje:verbose    # verbose logging
npm run start:jorje:debug      # Node inspector; JDWP on port 2739 without suspend
npm run start:jorje:debug:suspend  # suspend on startup for debugger attach
```

These scripts run the testbed CLI, which prints the server capabilities and exits.
The interactive commands (`1` document symbols, `2` hover info, `exit` shutdown)
are provided by `runJavaServer.ts` (`node out/servers/jorje/runJavaServer.js`).

### Node.js Server

```bash
npm run start:apex-ls
```

### Demo

```bash
npm run start:demo
npm run start:demo:verbose
```

## Jorje Configuration

| Option | Description | Default |
|---|---|---|
| `javaHome` | Java home directory | `JAVA_HOME` env var |
| `jarPath` | Path to `apex-jorje-lsp.jar` | Auto-detected |
| `javaMemory` | Memory (MB) | 4096 |
| `enableSemanticErrors` | Semantic error reporting | false |
| `enableCompletionStatistics` | Completion stats | false |
| `debugPort` | JDWP debug port | 2739 |
| `logLevel` | ERROR / WARN / INFO / DEBUG | ERROR |
| `suspendStartup` | Suspend on startup for debugging | false |

### Node.js Server

- The server module path is resolved from the repository root (see `createClientOptions` in `src/utils/serverUtils.ts`); it is not configurable through an environment variable

## Programmatic Usage (Jorje)

```javascript
import {
  createJavaServerOptions,
  launchJavaServer,
} from './jorje/javaServerLauncher';

const server = await launchJavaServer();

// With custom options
const server = await launchJavaServer({
  javaHome: '/path/to/java',
  javaMemory: 8192,
  enableSemanticErrors: true,
  logLevel: 'DEBUG',
});
```

## Debugging Jorje

1. Set `LANGUAGE_SERVER_LOG_LEVEL=DEBUG` (read by `runJavaServer.ts`; the CLI path uses the launcher's `logLevel` option instead)
2. Start with a debug script (`start:jorje:debug` or `start:jorje:debug:suspend`)
3. Attach Java debugger to port 2739

## License

BSD 3-Clause — see [LICENSE.txt](https://opensource.org/licenses/BSD-3-Clause).
