/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

// This file exports the public API for the @salesforce/apex-lsp-parser-ast package

// Export base listener
export * from './parser/listeners/BaseApexParserListener';

// Export symbol collector listener
export * from './parser/listeners/ApexSymbolCollectorListener';

// Export full symbol collector listener (wrapper using layered listeners)
export * from './parser/listeners/FullSymbolCollectorListener';

// Export reference collection and resolution components
export * from './parser/listeners/ApexReferenceCollectorListener';
export * from './parser/references/ApexReferenceResolver';

// Export layered symbol listeners
export * from './parser/listeners/VisibilitySymbolListener';
// Note: ListenerApplicationManager is only used in tests, not exported from public API
// Export ListenerFactory for creating service-appropriate listeners
export * from './parser/listeners/ListenerFactory';

// Export error listener
export * from './parser/listeners/ApexErrorListener';

// Export folding range listener
export * from './parser/listeners/ApexFoldingRangeListener';
export * from './parser/listeners/ApexBreakpointListener';

// Export comment collection and association
export * from './parser/listeners/ApexCommentCollectorListener';
export * from './utils/CommentAssociator';

// Export type definitions
export * from './types/typeInfo';
export * from './types/symbol';
export * from './types/symbolReference';
export * from './types/referenceVertex';
export * from './types/source';
export * from './types/unitType';
export * from './types/classInfo';
export * from './types/ISymbolManager';
export * from './types/SymbolCollectionLevel';
export * from './types/graph';

// Export canonical sObject name classification
export * from './sobjects/SObjectRegistry';
export * from './sobjects/SObjectSymbolTableComposer';

// Export namespace resolution types and components
export * from './namespace/NamespaceUtils';
export * from './utils/BuiltInTypeTables';
export * from './namespace/ResolutionRules';

// Export compiler service
export * from './parser/compilerService';
// Export resource utilities
export * from './utils/ResourceUtils';
export * from './utils/resourceLoader';
export * from './utils/embeddedStandardLibrary';

// Export platform-specific utilities
export * from './utils/PlatformUtils';

// Export utils
export * from './utils/AnnotationUtils';
export * from './utils/symbolNarrowing';
export * from './utils/FQNUtils';
export * from './utils/ApexKeywords';
export * from './utils/effectUtils';
export * from './utils/UnifiedCache';
export * from './utils/expressionRangeFinder';
export * from './utils/methodCallAtRange';
export * from './utils/expressionTypeInference';
export * from './utils/codeActionParse';

// Export cross-file symbol management
export * from './symbols/ApexSymbolManager';
export * from './symbols/ApexSymbolProcessingManager';

// Export Effect data services for symbol management
export {
  SymbolIndexStore,
  symbolIndexStoreShim,
  type SymbolIndexStoreShape,
} from './symbols/services/symbolIndexStore';
export {
  ReferenceStore,
  referenceStoreShim,
  type ReferenceStoreShape,
} from './symbols/services/referenceStore';
export {
  CacheStore,
  cacheStoreShim,
  type CacheStoreShape,
} from './symbols/services/cacheStore';
export {
  FileStateStore,
  fileStateStoreShim,
  type FileStateStoreShape,
  type FileMetadata,
} from './symbols/services/fileStateStore';
export {
  ConcurrencyGuards,
  concurrencyGuardsShim,
  type ConcurrencyGuardsShape,
} from './symbols/services/concurrencyGuards';
export {
  IEffectSymbolManager,
  iEffectSymbolManagerFromLegacy,
  type IEffectSymbolManagerShape,
} from './symbols/services/symbolManagerFacade';
export { SymbolIndexStoreLive } from './symbols/services/symbolIndexStoreLive';

// Export standalone symbol management functions
export {
  getSymbol as getSymbolOp,
  findByName as findByNameOp,
  findByFQN as findByFQNOp,
  findSymbolsByFQN as findSymbolsByFQNOp,
  findInFile as findInFileOp,
  findFilesForSymbol as findFilesForSymbolOp,
  getAllSymbolsForCompletion as getAllSymbolsForCompletionOp,
  getSymbolTableForFile as getSymbolTableForFileOp,
  findFQNForStandardClass as findFQNForStandardClassOp,
  isStandardLibraryType as isStandardLibraryTypeOp,
  getBlockCommentsForSymbol as getBlockCommentsForSymbolOp,
} from './symbols/ops/symbolLookup';
export {
  getContainingType as getContainingTypeOp,
  getAncestorChain as getAncestorChainOp,
  constructFQN as constructFQNOp,
} from './symbols/ops/typeHierarchy';
export {
  findReferencesTo as findReferencesToOp,
  findReferencesFrom as findReferencesFromOp,
  findRelatedSymbols as findRelatedSymbolsOp,
  getReferencesAtPosition as getReferencesAtPositionOp,
  getAllReferencesInFile as getAllReferencesInFileOp,
} from './symbols/ops/referenceOps';
export {
  resolveDependentUris,
  type SerializedSymbolTableEntry,
  type ResolveDependentUrisResult,
} from './symbols/ops/resolveDependentUris';
export {
  escapeForRegExp,
  textMentionsSymbol,
} from './symbols/ops/textMentionsSymbol';
export { lexMentionsIdentifier } from './symbols/ops/lexMentionsIdentifier';
export {
  findOccurrencesInFile,
  type OccurrenceMatch,
} from './symbols/ops/findOccurrencesInFile';
export {
  findLocalOccurrences,
  type LocalOccurrences,
} from './symbols/ops/findLocalOccurrences';
export {
  findFieldOccurrences,
  type FieldOccurrenceResult,
} from './symbols/ops/findFieldOccurrences';
export {
  findMethodOccurrences,
  type MethodOccurrenceResult,
  type MethodOccurrenceCandidateNote,
  type MethodRenameTarget,
  type FindMethodOccurrencesOptions,
} from './symbols/ops/findMethodOccurrences';
export {
  areMethodSignaturesIdentical,
  doesSignatureMatch,
  haveEquivalentParameterTypes,
  compareOverrideParameterTypes,
} from './semantics/validation/utils/methodSignatureUtils';
export {
  validateRenameName,
  type ValidateRenameNameResult,
} from './symbols/ops/validateRenameName';
export {
  analyzeDependencies as analyzeDependenciesOp,
  detectCircularDependencies as detectCircularDependenciesOp,
  getGraphData as getGraphDataOp,
  getGraphDataForFile as getGraphDataForFileOp,
  getGraphDataByType as getGraphDataByTypeOp,
} from './symbols/ops/graphAnalysis';
export {
  find as findOp,
  findScalarKeywordType as findScalarKeywordTypeOp,
  findSObjectType as findSObjectTypeOp,
  findExternalType as findExternalTypeOp,
  findInDefaultNamespaceOrder as findInDefaultNamespaceOrderOp,
  findInImplicitFileNamespaceSlot as findInImplicitFileNamespaceSlotOp,
  findInExplicitNamespace as findInExplicitNamespaceOp,
  isBuiltInNamespace as isBuiltInNamespaceOp,
  isSObjectContainerNamespace as isSObjectContainerNamespaceOp,
} from './symbols/ops/symbolProvider';
export {
  removeFile as removeFileOp,
  clear as clearOp,
  optimizeMemory as optimizeMemoryOp,
  setCommentAssociations as setCommentAssociationsOp,
} from './symbols/ops/symbolMutation';
export {
  resolveSymbol as resolveSymbolOp,
  createResolutionContext as createResolutionContextOp,
  createResolutionContextWithRequestType as createResolutionContextWithRequestTypeOp,
  getDetailLevelForFile as getDetailLevelForFileOp,
} from './symbols/ops/symbolResolution';
export {
  isStandardApexClass as isStandardApexClassOp,
  resolveStandardApexClass as resolveStandardApexClassOp,
} from './symbols/ops/stdlibLoading';
export {
  isPositionWithinLocation,
  isPositionInIdentifierRange,
} from './symbols/ops/positionUtils';

// Export resolution framework types
export * from './symbols/resolution/types';

// Export reference graph and types
export * from './symbols/ApexSymbolRefManager';

// Export background processing components
export * from './symbols/ApexSymbolIndexingService';
export * from './symbols/ApexSymbolProcessingManager';

// Export GlobalTypeRegistry Effect service
export * from './services/GlobalTypeRegistryService';

// Export ResourceLoaderService Effect service
export * from './symbols/services/ResourceLoaderService';

// Export i18n support
export * from './i18n/messageInstance';
export * from './generated/ErrorCodes';

// Export semantic validators
export * from './semantics/modifiers/index';
export * from './semantics/annotations/index';
// Export validation tier types (selective to avoid conflicts)
export {
  ValidationTier,
  ARTIFACT_LOADING_LIMITS,
} from './semantics/validation/ValidationTier';
export type {
  ArtifactLoadingOptions,
  ValidationOptions,
} from './semantics/validation/ValidationTier';
export type {
  ValidationResult,
  ValidationErrorInfo,
  ValidationWarningInfo,
  ValidationScope,
} from './semantics/validation/ValidationResult';
export { IdentifierValidator } from './semantics/validation/IdentifierValidator';
export {
  ValidatorRegistry,
  ValidatorRegistryLive,
  registerValidator,
  getValidatorsByTier,
  runValidatorsForTier,
  ValidationError,
} from './semantics/validation/ValidatorRegistry';
export {
  initializeValidators,
  getValidatorCounts,
} from './semantics/validation/ValidatorInitialization';
export type {
  Validator,
  ValidatorRegistration,
  ValidatorRegistryService,
} from './semantics/validation/ValidatorRegistry';
// Artifact Loading Helper
export {
  ArtifactLoadingHelper,
  ArtifactLoadingHelperLive,
  ISymbolManager as ISymbolManagerTag,
} from './semantics/validation/ArtifactLoadingHelper';
export type {
  ArtifactLoadingHelperService,
  LoadResult,
} from './semantics/validation/ArtifactLoadingHelper';
// Effect Logger Layer for bridging Effect logging to LSP logger
export {
  EffectLspLoggerLive,
  EffectTestLoggerLive,
} from './utils/EffectLspLoggerLayer';
// Validator implementations
export { ParameterLimitValidator } from './semantics/validation/validators/ParameterLimitValidator';
export { EnumLimitValidator } from './semantics/validation/validators/EnumLimitValidator';
export { TopLevelTypeFilenameValidator } from './semantics/validation/validators/TopLevelTypeFilenameValidator';
export { EnumConstantNamingValidator } from './semantics/validation/validators/EnumConstantNamingValidator';
export { DuplicateMethodValidator } from './semantics/validation/validators/DuplicateMethodValidator';
export { ConstructorNamingValidator } from './semantics/validation/validators/ConstructorNamingValidator';
export { TypeSelfReferenceValidator } from './semantics/validation/validators/TypeSelfReferenceValidator';
export { AbstractMethodBodyValidator } from './semantics/validation/validators/AbstractMethodBodyValidator';
export { VariableShadowingValidator } from './semantics/validation/validators/VariableShadowingValidator';
export { ForwardReferenceValidator } from './semantics/validation/validators/ForwardReferenceValidator';
export { FinalAssignmentValidator } from './semantics/validation/validators/FinalAssignmentValidator';
// eslint-disable-next-line max-len
export { MethodSignatureEquivalenceValidator } from './semantics/validation/validators/MethodSignatureEquivalenceValidator';
export { InterfaceHierarchyValidator } from './semantics/validation/validators/InterfaceHierarchyValidator';

// Export protocol handler utilities
export * from './types/ProtocolHandler';

// Export queue components
export * from './queue/priority-scheduler-utils';
// Export queue types (includes Priority and AllPriorities re-exported from shared)
export * from './types/queue';

// Export registry components
export * from './registry';

// Export scheduler initialization service
export * from './scheduler/SchedulerInitializationService';

// Export protobuf cache components
export * from './cache';
