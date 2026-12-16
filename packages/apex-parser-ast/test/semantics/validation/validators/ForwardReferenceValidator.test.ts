/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { ForwardReferenceValidator } from '../../../../src/semantics/validation/validators/ForwardReferenceValidator';
import { ValidationTier } from '../../../../src/semantics/validation/ValidationTier';
import { ApexSymbolManager } from '../../../../src/symbols/ApexSymbolManager';
import { CompilerService } from '../../../../src/parser/compilerService';
import { ErrorCodes } from '../../../../src/generated/ErrorCodes';
import {
  compileFixture,
  getMessage,
  runValidator,
  createValidationOptions,
} from './helpers/validation-test-helpers';
import { ReferenceContext } from '../../../../src/types/symbolReference';
import { SymbolKind } from '../../../../src/types/symbol';

describe('ForwardReferenceValidator', () => {
  let symbolManager: ApexSymbolManager;
  let compilerService: CompilerService;

  beforeEach(() => {
    symbolManager = new ApexSymbolManager();
    compilerService = new CompilerService();
  });

  afterEach(() => {
    symbolManager.clear();
  });

  const VALIDATOR_CATEGORY = 'forward-reference';

  // Helper to compile a fixture file for this validator
  const compileFixtureForValidator = async (
    filename: string,
    fileUri?: string,
  ) =>
    compileFixture(
      VALIDATOR_CATEGORY,
      filename,
      fileUri,
      symbolManager,
      compilerService,
    );

  it('should have correct metadata', () => {
    expect(ForwardReferenceValidator.id).toBe('forward-reference');
    expect(ForwardReferenceValidator.name).toBe('Forward Reference Validator');
    expect(ForwardReferenceValidator.tier).toBe(ValidationTier.IMMEDIATE);
    expect(ForwardReferenceValidator.priority).toBe(1);
  });

  it('should pass validation when variable is declared before use', async () => {
    const symbolTable = await compileFixtureForValidator(
      'DeclaredBeforeUse.cls',
    );

    const result = await runValidator(
      ForwardReferenceValidator.validate(
        symbolTable,
        createValidationOptions(symbolManager, {
          tier: ValidationTier.IMMEDIATE,
          allowArtifactLoading: false,
        }),
      ),
      symbolManager,
    );

    expect(result.isValid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('should fail validation for forward reference', async () => {
    const symbolTable = await compileFixtureForValidator(
      'ForwardReference.cls',
    );

    const result = await runValidator(
      ForwardReferenceValidator.validate(
        symbolTable,
        createValidationOptions(symbolManager, {
          tier: ValidationTier.IMMEDIATE,
          allowArtifactLoading: false,
        }),
      ),
      symbolManager,
    );

    expect(result.isValid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    const error = result.errors[0];
    expect(error.code).toBe(ErrorCodes.ILLEGAL_FORWARD_REFERENCE);
    const errorMessage = getMessage(error);
    expect(errorMessage).toContain('Illegal forward reference');
  });

  it('does not treat a declaration type token as a forward variable use', async () => {
    const symbolTable = await compileFixtureForValidator(
      'DeclaredBeforeUse.cls',
    );
    const declarationType = symbolTable
      .getAllReferences()
      .find(
        (reference) => reference.context === ReferenceContext.TYPE_DECLARATION,
      );
    const variable = symbolTable
      .getAllSymbols()
      .find((symbol) => symbol.kind === SymbolKind.Variable);

    expect(declarationType).toBeDefined();
    expect(variable).toBeDefined();

    // Simulate a later resolver incorrectly binding a type token to a
    // case-insensitively matching local. The parser-owned context remains
    // authoritative: a type declaration cannot be a lexical variable use.
    declarationType!.resolvedSymbolId = variable!.id;

    const result = await runValidator(
      ForwardReferenceValidator.validate(
        symbolTable,
        createValidationOptions(symbolManager, {
          tier: ValidationTier.IMMEDIATE,
          allowArtifactLoading: false,
        }),
      ),
      symbolManager,
    );

    expect(result.errors).not.toContainEqual(
      expect.objectContaining({ code: ErrorCodes.ILLEGAL_FORWARD_REFERENCE }),
    );
  });
});
