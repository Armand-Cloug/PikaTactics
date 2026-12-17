/**
 * Validation du référentiel (CI et avant import) : `npm run data:validate`.
 */
import { MAPS, validateMapDefinition } from './index';

let failures = 0;
const ids = new Set<string>();
for (const map of MAPS) {
  const result = validateMapDefinition(map);
  if (ids.has(map.id)) {
    failures += 1;
    console.error(`✗ ${map.id} : identifiant de carte dupliqué`);
  }
  ids.add(map.id);
  if (result.ok) {
    console.warn(
      `✓ ${map.id} (${map.kind}) — ${map.zones.length} zones, ${map.callouts.length} callouts`,
    );
  } else {
    failures += 1;
    console.error(`✗ ${map.id}\n  ${result.errors.join('\n  ')}`);
  }
}
process.exitCode = failures === 0 ? 0 : 1;
