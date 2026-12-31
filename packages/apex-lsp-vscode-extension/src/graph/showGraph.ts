/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */
import * as vscode from 'vscode';
import { getGraphWebviewContent } from '../webviews/graphView';
import { getClient } from '../language-server';
import { formattedError } from '@salesforce/apex-lsp-shared';
import type {
  GraphDataParams,
  GraphDataShape,
} from '@salesforce/apex-lsp-shared';
import { requestGraphData } from '../extensionServerOperations';

/**
 * Interface for graph node data
 */
interface GraphNode {
  id: string;
  label: string;
  type: 'class' | 'method' | 'property' | 'namespace' | 'block';
  namespace?: string;
  filePath?: string;
  line?: number;
  description?: string;
}

/**
 * Interface for graph edge data
 */
interface GraphEdge {
  id: string;
  source: string;
  target: string;
  type: 'inherits' | 'implements' | 'calls' | 'references' | 'contains';
  label?: string;
}

/**
 * Interface for complete graph data
 */
interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

// Wire values defined by apex-parser-ast ReferenceType and carried by GraphEdgeShape.
const protocolReferenceType = {
  methodCall: 1,
  inheritance: 4,
  interfaceImplementation: 5,
  constructorCall: 6,
  staticAccess: 7,
  instanceAccess: 8,
  importReference: 9,
  namespaceReference: 10,
} as const;

const mapSymbolKind = (kind: string): GraphNode['type'] => {
  switch (kind) {
    case 'block':
      return 'block';
    case 'method':
    case 'constructor':
      return 'method';
    case 'property':
    case 'field':
    case 'variable':
    case 'parameter':
      return 'property';
    default:
      return 'class';
  }
};

const mapReferenceType = (
  type: GraphDataShape['edges'][number]['type'],
): GraphEdge['type'] => {
  switch (type) {
    case protocolReferenceType.methodCall:
    case protocolReferenceType.constructorCall:
    case protocolReferenceType.staticAccess:
    case protocolReferenceType.instanceAccess:
      return 'calls';
    case protocolReferenceType.inheritance:
      return 'inherits';
    case protocolReferenceType.interfaceImplementation:
      return 'implements';
    case protocolReferenceType.importReference:
    case protocolReferenceType.namespaceReference:
      return 'contains';
    default:
      return 'references';
  }
};

export const convertProtocolGraphData = (
  responseData: GraphDataShape,
): GraphData => ({
  nodes: (responseData.nodes ?? []).map((node) => ({
    id: node.id,
    label: node.name,
    type: mapSymbolKind(node.kind),
    namespace: node.namespace ?? undefined,
    filePath: node.fileUri,
    line: node.location.symbolRange.startLine,
  })),
  edges: (responseData.edges ?? []).map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    type: mapReferenceType(edge.type),
  })),
});

export const graphNodeNavigationUri = (filePath: string): vscode.Uri =>
  /^[A-Za-z][A-Za-z\d+.-]*:/.test(filePath) && !/^[A-Za-z]:[\\/]/.test(filePath)
    ? vscode.Uri.parse(filePath)
    : vscode.Uri.file(filePath);

export const getGraphRequestParams = (
  useFile: boolean,
  fileUri: string | undefined,
): GraphDataParams =>
  useFile && fileUri
    ? {
        type: 'file',
        fileUri,
        includeMetadata: true,
        includeDiagnostics: false,
      }
    : {
        type: 'all',
        includeMetadata: true,
        includeDiagnostics: false,
      };

/**
 * Save graph data to workspace .graph folder with timestamped filename
 * @param graphData The graph data to save
 */
async function saveGraphDataToWorkspace(graphData: GraphData): Promise<void> {
  try {
    // Get workspace folder
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (!workspaceFolder) {
      console.warn('No workspace folder found, skipping graph data save');
      return;
    }

    // Create .graph directory path
    const graphDir = vscode.Uri.joinPath(workspaceFolder.uri, '.graph');

    // Ensure .graph directory exists
    try {
      await vscode.workspace.fs.createDirectory(graphDir);
    } catch (_error) {
      // Check if directory already exists
      try {
        const stat = await vscode.workspace.fs.stat(graphDir);
        if (stat.type !== vscode.FileType.Directory) {
          console.error('.graph exists but is not a directory');
          return;
        }
        // Directory exists, which is fine
      } catch (statError) {
        // Directory doesn't exist and creation failed
        console.error(
          'Failed to create .graph directory:',
          formattedError(statError),
        );
        return;
      }
    }

    // Generate timestamped filename (YYYY-MM-DD_HH-MM-SS.json)
    const now = new Date();
    const timestamp = now
      .toISOString()
      .replace(/T/, '_')
      .replace(/:/g, '-')
      .replace(/\..+/, '');
    const filename = `graph_${timestamp}.json`;
    const filePath = vscode.Uri.joinPath(graphDir, filename);

    // Convert graph data to JSON string
    const jsonData = JSON.stringify(graphData, null, 2);
    const encoder = new TextEncoder();
    const fileData = encoder.encode(jsonData);

    // Write file
    await vscode.workspace.fs.writeFile(filePath, fileData);
    console.log(`Graph data saved to: ${filePath.fsPath}`);
  } catch (error) {
    console.error('Failed to save graph data to workspace:', error);
    // Don't show error to user, just log it
  }
}

export async function showGraph(context: vscode.ExtensionContext) {
  console.log('showGraph function called');

  // Get the language client instance
  const client = getClient();
  console.log('Client obtained:', !!client);

  if (!client) {
    vscode.window.showErrorMessage(
      'Language server is not available. Please restart the extension.',
    );
    return;
  }

  // Scope graph data to the active Apex file when available.
  const activeEditor = vscode.window.activeTextEditor;
  const fileUri = activeEditor?.document.uri.toString();
  const isApexFile = activeEditor?.document.languageId === 'apex';

  let scopeChoice: 'file' | 'all';
  if (fileUri && isApexFile) {
    const picked = await vscode.window.showQuickPick(
      [
        {
          label: 'Current File',
          description: activeEditor?.document.fileName ?? '',
          value: 'file' as const,
        },
        {
          label: 'All Types',
          description: 'Show the entire type graph',
          value: 'all' as const,
        },
      ],
      { placeHolder: 'Graph scope', title: 'Symbol Graph' },
    );
    if (!picked) {
      return;
    }
    scopeChoice = picked.value;
  } else {
    scopeChoice = 'all';
  }

  const useFile = scopeChoice === 'file' && !!fileUri && isApexFile;

  // Get graph data from language server (custom request)
  let graphData: GraphData;

  try {
    // A graph request must remain bounded to graph data. Diagnostics perform
    // separate semantic analysis and can dwarf a large file's graph payload.
    const requestParams = getGraphRequestParams(useFile, fileUri);
    const response = await requestGraphData(client, requestParams);
    console.log('Successfully loaded graph data from language server');

    // Extract the actual graph data from the response
    const responseData = response.data;
    graphData = convertProtocolGraphData(responseData);

    // Save graph data to workspace .graph folder.
    await saveGraphDataToWorkspace(graphData);
  } catch (error) {
    const message = formattedError(error);
    console.error('Failed to get graph data from language server:', message);
    await vscode.window.showErrorMessage(
      `Failed to load symbol graph: ${message}`,
    );
    return;
  }

  // Create the panel
  const panel = vscode.window.createWebviewPanel(
    'symbolGraph',
    'Symbol Graph Explorer',
    vscode.ViewColumn.Beside,
    {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview'),
        vscode.Uri.joinPath(context.extensionUri, 'webview'),
        vscode.Uri.joinPath(context.extensionUri, 'media'),
      ],
    },
  );

  panel.webview.html = getGraphWebviewContent(
    panel.webview,
    context.extensionUri,
    graphData,
  );

  // Listen to messages from the webview
  panel.webview.onDidReceiveMessage(async (msg) => {
    if (msg.type === 'nodeClick' && msg.node?.id) {
      console.log('Node clicked:', msg.node);

      // Try to open the file if it has a filePath
      if (msg.node.filePath) {
        try {
          const uri = graphNodeNavigationUri(msg.node.filePath);
          const document = await vscode.workspace.openTextDocument(uri);
          const editor = await vscode.window.showTextDocument(document);

          // If the node has a line number, go to that line
          if (msg.node.line) {
            const position = new vscode.Position(msg.node.line - 1, 0);
            editor.selection = new vscode.Selection(position, position);
            editor.revealRange(new vscode.Range(position, position));
          }
        } catch (error) {
          console.error('Failed to open file:', error);
          vscode.window.showWarningMessage(
            `Could not open file: ${msg.node.filePath}`,
          );
        }
      } else {
        // For nodes without file paths, show information
        vscode.window.showInformationMessage(
          `Clicked on ${msg.node.label} (${msg.node.type})`,
        );
      }
    }
  });
}

/**
 * Register webview panel serializer for symbol graph
 * This handles webview restoration when VSCode restarts
 */
export function registerGraphSerializer(
  context: vscode.ExtensionContext,
): void {
  vscode.window.registerWebviewPanelSerializer('symbolGraph', {
    async deserializeWebviewPanel(
      webviewPanel: vscode.WebviewPanel,
      _state: any,
    ) {
      // Close the restored panel since graph data is dynamic and requires a live connection
      // User can reopen it via command if needed
      webviewPanel.dispose();
    },
  });
}
