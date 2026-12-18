/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { ErrorCodes } from '../../../../src/generated/ErrorCodes';
import { CompilerService } from '../../../../src/parser/compilerService';
import { ApexSymbolManager } from '../../../../src/symbols/ApexSymbolManager';
import { DuplicateSymbolValidator } from '../../../../src/semantics/validation/validators/DuplicateSymbolValidator';
import { ForwardReferenceValidator } from '../../../../src/semantics/validation/validators/ForwardReferenceValidator';
import { StaticContextValidator } from '../../../../src/semantics/validation/validators/StaticContextValidator';
// eslint-disable-next-line max-len
import { VariableResolutionValidator } from '../../../../src/semantics/validation/validators/VariableResolutionValidator';
import { VariableShadowingValidator } from '../../../../src/semantics/validation/validators/VariableShadowingValidator';
import {
  createValidationOptions,
  loadFixture,
  runValidator,
} from './helpers/validation-test-helpers';
import { SymbolTable } from '../../../../src/types/symbol';
import { VisibilitySymbolListener } from '../../../../src/parser/listeners/VisibilitySymbolListener';

describe('GeocodingService layered diagnostics', () => {
  it('does not misclassify instance fields as static outer-class fields', async () => {
    const symbolManager = new ApexSymbolManager();
    const source = loadFixture('geocoding', 'GeocodingService.cls');
    const uri = 'file:///test/GeocodingService.cls';
    const compilerService = new CompilerService();
    await symbolManager.resolveStandardApexClass('Http');
    const symbolTable = new SymbolTable();
    const initialResult = compilerService.compile(
      source,
      uri,
      new VisibilitySymbolListener('public-api', symbolTable),
      { collectReferences: true, resolveReferences: true },
    );
    expect(initialResult.result).toBe(symbolTable);
    await Effect.runPromise(symbolManager.addSymbolTable(symbolTable, uri));

    const enrichedResult = compilerService.compileLayered(
      source,
      uri,
      ['protected', 'private', 'full'],
      symbolTable,
      { collectReferences: true, resolveReferences: true },
    );
    expect(enrichedResult.result).toBe(symbolTable);
    expect(enrichedResult.errors).not.toContainEqual(
      expect.objectContaining({
        message: expect.stringContaining('Duplicate variable'),
      }),
    );
    await Effect.runPromise(symbolManager.addSymbolTable(symbolTable, uri));
    const repeatedEnrichment = compilerService.compileLayered(
      source,
      uri,
      ['full'],
      symbolTable,
      { collectReferences: true, resolveReferences: true },
    );
    expect(repeatedEnrichment.result).toBe(symbolTable);
    expect(repeatedEnrichment.errors).not.toContainEqual(
      expect.objectContaining({
        message: expect.stringContaining('Duplicate variable'),
      }),
    );
    await Effect.runPromise(symbolManager.addSymbolTable(symbolTable, uri));
    const options = createValidationOptions(symbolManager, {
      allowArtifactLoading: false,
      sourceContent: source,
    });

    const beforeCrossFileResolution = await runValidator(
      ForwardReferenceValidator.validate(symbolTable, options),
      symbolManager,
    );
    expect(beforeCrossFileResolution.errors).not.toContainEqual(
      expect.objectContaining({ code: ErrorCodes.ILLEGAL_FORWARD_REFERENCE }),
    );

    await Effect.runPromise(
      symbolManager.resolveCrossFileReferencesForFile(
        symbolTable.getFileUri() ?? '',
      ),
    );

    const [forwardReferences, duplicates, shadowing, variables, staticContext] =
      await Promise.all([
        runValidator(
          ForwardReferenceValidator.validate(symbolTable, options),
          symbolManager,
        ),
        runValidator(
          DuplicateSymbolValidator.validate(symbolTable, options),
          symbolManager,
        ),
        runValidator(
          VariableShadowingValidator.validate(symbolTable, options),
          symbolManager,
        ),
        runValidator(
          VariableResolutionValidator.validate(symbolTable, options),
          symbolManager,
        ),
        runValidator(
          StaticContextValidator.validate(symbolTable, options),
          symbolManager,
        ),
      ]);

    expect(forwardReferences.errors).not.toContainEqual(
      expect.objectContaining({ code: ErrorCodes.ILLEGAL_FORWARD_REFERENCE }),
    );
    expect(duplicates.errors).not.toContainEqual(
      expect.objectContaining({ code: ErrorCodes.DUPLICATE_VARIABLE }),
    );
    expect(shadowing.warnings).not.toContainEqual(
      expect.objectContaining({ code: ErrorCodes.DUPLICATE_VARIABLE }),
    );
    expect(variables.warnings).not.toContainEqual(
      expect.objectContaining({
        code: ErrorCodes.FIELD_ACCESS_RECEIVER_UNRESOLVED,
      }),
    );
    expect(staticContext.errors).not.toContainEqual(
      expect.objectContaining({
        code: ErrorCodes.INVALID_NON_STATIC_VARIABLE_CONTEXT,
      }),
    );
  });
});
