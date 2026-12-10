/* SPDX-License-Identifier: Apache-2.0 */
// Os testes do add-on Elétrica BR (app/addons/eletrica-br/test/test.mjs) no npm test.
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
await import(pathToFileURL(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../app/addons/eletrica-br/test/test.mjs')).href);
