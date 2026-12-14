/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import * as fs from 'fs';
import * as path from 'path';

describe('semantic token scopes', () => {
  const scopes = {
    namespace: ['entity.name.tag.namespace.apex'],
    class: ['entity.name.type.class.apex'],
    interface: ['entity.name.type.interface.apex'],
    enum: ['entity.name.type.enum.apex'],
    enumMember: ['entity.name.variable.enum-member.apex'],
    type: ['storage.type.apex'],
    parameter: ['entity.name.variable.parameter.apex'],
    variable: ['entity.name.variable.local.apex'],
    property: ['variable.other.object.property.apex'],
    method: ['entity.name.function.apex'],
    decorator: ['storage.type.annotation.apex'],
    keyword: ['constant.language.null.apex'],
    string: ['string.quoted.single.apex'],
    number: ['constant.numeric.decimal.apex'],
  };

  it('maps Apex semantic tokens to Apex grammar scopes', () => {
    const packageJson = JSON.parse(
      fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'),
    );

    expect(packageJson.contributes.semanticTokenScopes).toEqual([
      {
        language: 'apex',
        scopes,
      },
      {
        language: 'apex-anon',
        scopes,
      },
    ]);
  });

  it('maps only scopes provided by the Apex grammar', () => {
    const grammar = fs.readFileSync(
      path.join(__dirname, '../grammars/apex.tmLanguage'),
      'utf8',
    );

    for (const scope of Object.values(scopes).flat()) {
      expect(grammar).toContain(`<string>${scope}</string>`);
    }
  });
});
