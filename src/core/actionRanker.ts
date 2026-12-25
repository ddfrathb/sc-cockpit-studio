import type { Binding, CatalogAction, DeviceControl, DeviceTemplate } from '../types/cockpit';
import { UNBIND_CTRL } from './scXml';

export type RankedActionTier = 'essential' | 'recommended' | 'standard' | 'bound';

export interface RankedAction {
  action: CatalogAction;
  score: number;
  tier: RankedActionTier;
  reasons: string[];
  boundLocations: string[];
  isEssential: boolean;
  isBoundAnywhere: boolean;
}

export interface RankActionsOptions {
  catalog: CatalogAction[];
  bindings: Binding[];
  js: string;
  ctrl: string;
  tmpl?: DeviceTemplate;
  clusterControls?: DeviceControl[];
  query?: string;
  category?: string;
  onlyMissingEssentials?: boolean;
}

/**
 * Curated core Star Citizen 5.0 essential actions (`actionMap.action`) covering flight axes,
 * flight controls, weapons, countermeasures, targeting, master modes, quantum, landing,
 * power pips, sensors, and cockpit utility.
 */
export const ESSENTIAL_SC_ACTIONS: ReadonlySet<string> = new Set([
  // Primary 6-DoF flight axes
  'spaceship_movement.v_pitch',
  'spaceship_movement.v_yaw',
  'spaceship_movement.v_roll',
  'spaceship_movement.v_strafe_lateral',
  'spaceship_movement.v_strafe_vertical',
  'spaceship_movement.v_strafe_longitudinal',
  // Core flight controls
  'spaceship_movement.v_afterburner',
  'spaceship_movement.v_space_brake',
  'spaceship_movement.v_ifcs_vector_decoupling_toggle',
  'spaceship_movement.v_ifcs_throttle_swap_mode',
  'spaceship_movement.v_ifcs_speed_limiter_up',
  'spaceship_movement.v_ifcs_speed_limiter_down',
  'spaceship_movement.v_ifcs_speed_limiter_toggle',
  // Weapons & missiles
  'spaceship_weapons.v_weapon_preset_attack',
  'spaceship_weapons.v_weapon_preset_fire_guns0',
  'spaceship_weapons.v_weapon_preset_fire_guns1',
  'spaceship_missiles.v_weapon_toggle_launch_missile',
  // Defenses
  'spaceship_defensive.v_weapon_countermeasure_decoy_launch',
  'spaceship_defensive.v_weapon_countermeasure_noise_launch',
  // Targeting
  'spaceship_targeting_advanced.v_target_cycle_hostile_reset',
  'spaceship_targeting_advanced.v_target_cycle_hostile_fwd',
  'spaceship_targeting_advanced.v_target_cycle_hostile_back',
  'spaceship_targeting.v_target_pin_selected',
  // Master modes, quantum & landing
  'spaceship_movement.v_master_mode_cycle',
  'spaceship_quantum.v_toggle_qdrive_engagement',
  'seat_general.v_toggle_quantum_mode',
  'spaceship_movement.v_toggle_landing_system',
  'spaceship_movement.v_atc_request',
  // Power pips
  'spaceship_power.v_engineering_assignment_weapons_increase',
  'spaceship_power.v_engineering_assignment_engine_increase',
  'spaceship_power.v_engineering_assignment_shields_increase',
  'spaceship_power.v_engineering_assignment_reset',
  // Sensors & utility
  'lights_controller.v_lights',
  'seat_general.v_light_amplification_toggle',
  'spaceship_radar.v_invoke_ping',
  'seat_general.v_toggle_scan_mode',
  'spaceship_general.v_flightready',
  'seat_general.v_exit_seat',
]);

const ANALOG_CONTROLS = new Set([
  'x',
  'y',
  'z',
  'rotx',
  'roty',
  'rotz',
  'slider1',
  'slider2',
  'maxis_x',
  'maxis_y',
]);

const ANALOG_ACTION_NAMES = new Set([
  'v_pitch',
  'v_yaw',
  'v_roll',
  'v_strafe_lateral',
  'v_strafe_vertical',
  'v_strafe_longitudinal',
  'v_mining_throttle',
  'v_view_pitch',
  'v_view_yaw',
  'v_move',
  'turret_pitch',
  'turret_yaw',
  'turret_limiter_rel',
  'v_ifcs_speed_limiter_rel',
  'eva_strafe_lateral',
  'eva_strafe_vertical',
  'eva_strafe_longitudinal',
  'eva_view_pitch',
  'eva_view_yaw',
  'eva_roll',
  'pitch',
  'yaw',
]);

export function isAnalogControl(ctrl: string): boolean {
  const bare = (ctrl || '').includes('+') ? ctrl.slice(ctrl.indexOf('+') + 1) : ctrl;
  return ANALOG_CONTROLS.has(bare.trim().toLowerCase());
}

export function isAnalogAction(action: CatalogAction): boolean {
  const act = (action.action || '').trim().toLowerCase();
  if (ANALOG_ACTION_NAMES.has(act)) return true;
  if (act.endsWith('_abs') || act.endsWith('_rel')) return true;
  if (/\((?:abs|analog\s*rel)\)/i.test(action.name || '')) return true;
  return false;
}

export function isEssentialAction(action: CatalogAction): boolean {
  return ESSENTIAL_SC_ACTIONS.has(`${action.actionMap}.${action.action}`);
}

function buildActiveBoundIndex(bindings: Binding[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const b of bindings) {
    if (b.isDefault || b.unbind || b.ctrl === UNBIND_CTRL || b.ctrl.startsWith('ghub_')) continue;
    const key = `${b.actionMap}.${b.action}`;
    const loc = `${b.js}_${b.rawCtrl || b.ctrl}`;
    let list = map.get(key);
    if (!list) {
      list = [];
      map.set(key, list);
    }
    if (!list.includes(loc)) list.push(loc);
  }
  return map;
}

export function getMissingEssentialsCount(catalog: CatalogAction[], bindings: Binding[]): number {
  const boundIndex = buildActiveBoundIndex(bindings);
  let missing = 0;
  for (const action of catalog) {
    if (!isEssentialAction(action)) continue;
    const key = `${action.actionMap}.${action.action}`;
    if (!boundIndex.has(key)) missing++;
  }
  return missing;
}

/**
 * Ranks Star Citizen 5.0 catalog actions for a specific selected control (`js`, `ctrl`)
 * using input-type affinity (analog vs digital), unbound essential priority, sibling
 * cluster/hat affinity, device affinity, already-bound demotion, and search query relevance.
 */
export function rankActionsForControl(opts: RankActionsOptions): RankedAction[] {
  const {
    catalog,
    bindings,
    js,
    ctrl,
    clusterControls = [],
    query = '',
    category = 'All',
    onlyMissingEssentials = false,
  } = opts;

  const ctrlIsAnalog = isAnalogControl(ctrl);
  const boundIndex = buildActiveBoundIndex(bindings);
  const q = query.trim().toLowerCase();

  // Sibling cluster/hat affinity (excluding the currently selected ctrl itself)
  const clusterCtrlSet = new Set(
    clusterControls.map((c) => c.ctrl).filter((c) => c && c !== ctrl)
  );
  const clusterCategories = new Set<string>();
  const clusterActionMaps = new Set<string>();

  // Same-device affinity
  const deviceCategories = new Set<string>();
  const deviceModes = new Set<string>();

  for (const b of bindings) {
    if (b.isDefault || b.unbind || b.ctrl === UNBIND_CTRL || b.ctrl.startsWith('ghub_')) continue;
    if (b.js !== js) continue;
    if (b.category) deviceCategories.add(b.category);
    if (b.mode) deviceModes.add(b.mode);
    if (clusterCtrlSet.has(b.ctrl)) {
      if (b.category) clusterCategories.add(b.category);
      if (b.actionMap) clusterActionMaps.add(b.actionMap);
    }
  }

  const results: RankedAction[] = [];

  for (const action of catalog) {
    if (category && category !== 'All' && action.category !== category) continue;

    const actionKey = `${action.actionMap}.${action.action}`;
    const essential = ESSENTIAL_SC_ACTIONS.has(actionKey);
    const boundLocations = boundIndex.get(actionKey) || [];
    const isBoundAnywhere = boundLocations.length > 0;

    if (onlyMissingEssentials && (!essential || isBoundAnywhere)) continue;

    // Search filter + match boost
    let queryBoost = 0;
    if (q) {
      const nameL = action.name.toLowerCase();
      const actL = action.action.toLowerCase();
      const mapL = action.actionMap.toLowerCase();
      const catL = action.category.toLowerCase();
      const descL = (action.desc || '').toLowerCase();

      if (nameL === q || actL === q) {
        queryBoost = 80;
      } else if (nameL.startsWith(q) || actL.startsWith(q)) {
        queryBoost = 55;
      } else if (nameL.includes(q) || actL.includes(q)) {
        queryBoost = 30;
      } else if (catL.includes(q) || mapL.includes(q) || descL.includes(q)) {
        queryBoost = 15;
      } else {
        continue;
      }
    }

    let score = queryBoost;
    const reasons: string[] = [];

    // 1. Input-type match (+45 / -60)
    const actIsAnalog = isAnalogAction(action);
    if (ctrlIsAnalog === actIsAnalog) {
      score += 45;
      if (actIsAnalog) reasons.push('Axis');
    } else {
      score -= 60;
    }

    // 2. Unbound Essential (+55)
    if (essential && !isBoundAnywhere) {
      score += 55;
      reasons.push('Essential • Missing');
    }

    // 3. Cluster / Hat Affinity (+30)
    if (clusterCategories.has(action.category) || clusterActionMaps.has(action.actionMap)) {
      score += 30;
      reasons.push('Matches Cluster');
    }

    // 4. Device Affinity (+12)
    if (deviceCategories.has(action.category) || deviceModes.has(action.mode)) {
      score += 12;
      if (!reasons.includes('Matches Cluster')) reasons.push('Fits Device');
    }

    // 5. Already Bound Elsewhere (-25)
    if (isBoundAnywhere) {
      score -= 25;
    }

    let tier: RankedActionTier;
    if (isBoundAnywhere) {
      tier = 'bound';
    } else if (essential) {
      tier = 'essential';
    } else if (
      reasons.includes('Matches Cluster') ||
      (ctrlIsAnalog && actIsAnalog) ||
      score >= 65
    ) {
      tier = 'recommended';
    } else {
      tier = 'standard';
    }

    results.push({
      action,
      score,
      tier,
      reasons,
      boundLocations,
      isEssential: essential,
      isBoundAnywhere,
    });
  }

  results.sort((a, b) => b.score - a.score || a.action.name.localeCompare(b.action.name));
  return results;
}
