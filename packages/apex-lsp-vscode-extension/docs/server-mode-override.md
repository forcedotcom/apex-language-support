# Server Mode Override

The Apex Language Server supports multiple ways to configure the server mode. This allows you to control which features are enabled and the server's behavior.

## Configuration Methods

You can configure the server mode using any of the following methods:

### 1. Environment Variable

Set the `APEX_LS_MODE` environment variable to one of the following values:

- `production` - Forces production mode
- `development` - Forces development mode

### 2. User or Workspace Settings

Add the following to your user settings, `.vscode/settings.json`, or workspace settings:

```json
{
  "apex.environment.serverMode": "development"
}
```

### 3. Extension Mode

The server will automatically detect the VS Code extension mode (Development/Test → 'development', Production → 'production')

## Priority Order

The server determines its mode using the following priority order:

1. **APEX_LS_MODE environment variable** (highest priority)
2. **Explicit user or workspace settings** (`apex.environment.serverMode`; the contributed default is not treated as an explicit value)
3. **Extension mode** (Development/Test → 'development', Production → 'production')

## Examples

### Using Environment Variable

Force production mode:

```bash
export APEX_LS_MODE=production
```

Force development mode:

```bash
export APEX_LS_MODE=development
```

### Using Workspace Settings

Add to `.vscode/settings.json`:

```json
{
  "apex.environment.serverMode": "development",
  "apex.logLevel": "debug"
}
```

This is the recommended approach for:

- Project-specific configuration
- Shared team settings (via committed `.vscode/settings.json`)
- Enabling development features without changing VS Code launch configuration

## Use Cases

- **Testing**: Force production mode during development to test production behavior
- **Debugging**: Force development mode in production environments for enhanced logging
- **Team Development**: Share development mode configuration via workspace settings
- **Feature Testing**: Enable development-only features (hover, completion, etc.) without rebuilding the extension
- **CI/CD**: Set specific modes in automated environments
- **Troubleshooting**: Override mode to isolate issues

## Implementation Details

The server mode is determined on the **extension side** (`determineServerMode` in `src/utils/serverUtils.ts`) using the priority order above when the language server starts. The determined mode is then passed to the language server via initialization options (`initializationOptions.apex.environment.serverMode`) and is kept for the lifetime of that server; restart the language server after changing the mode.

On desktop, the extension also sets `APEX_LS_MODE` to the resolved mode in the server child process environment. The server uses the initialization options to select its mode during the initialize request; on later configuration changes it ignores `apex.environment.serverMode` whenever a valid `APEX_LS_MODE` is set in its environment.

The server logs which mode is being used during the initialize request for transparency.

**Extension Mode Mapping:**

- `vscode.ExtensionMode.Development` → `'development'`
- `vscode.ExtensionMode.Test` → `'development'` (maps to development mode)
- `vscode.ExtensionMode.Production` → `'production'`

## Notes

- Invalid values for `APEX_LS_MODE` are ignored, and the server falls back to the next priority level
- The environment variable takes precedence over all other mode determination methods
- This override is useful for testing and debugging scenarios where you need to control the server's behavior independently of the extension's mode
