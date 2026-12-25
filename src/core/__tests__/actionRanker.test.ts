import { describe, expect, it } from 'vitest';
import catalogJson from '../../data/catalog-sc-5.0.json';
import {
  ESSENTIAL_SC_ACTIONS,
  getMissingEssentialsCount,
  isAnalogAction,
  isAnalogControl,
  rankActionsForControl,
} from '../actionRanker';
import type { Binding, CatalogAction, DeviceControl } from '../../types/cockpit';

const CATALOG = catalogJson as unknown as CatalogAction[];

describe('Smart Action Priority Ranking Engine (actionRanker)', () => {
  it('validates all ESSENTIAL_SC_ACTIONS exist in catalog-sc-5.0.json and classifies analog controls/actions', () => {
    const catalogKeys = new Set(CATALOG.map((c) => `${c.actionMap}.${c.action}`));
    expect(ESSENTIAL_SC_ACTIONS.size).toBeGreaterThanOrEqual(30);
    for (const key of ESSENTIAL_SC_ACTIONS) {
      expect(catalogKeys.has(key), `Essential action missing from catalog: ${key}`).toBe(true);
    }

    expect(isAnalogControl('x')).toBe(true);
    expect(isAnalogControl('rotz')).toBe(true);
    expect(isAnalogControl('slider1')).toBe(true);
    expect(isAnalogControl('maxis_x')).toBe(true);
    expect(isAnalogControl('button1')).toBe(false);
    expect(isAnalogControl('hat1_up')).toBe(false);

    const pitch = CATALOG.find((c) => c.action === 'v_pitch')!;
    const boost = CATALOG.find((c) => c.action === 'v_afterburner')!;
    const miningAbs = CATALOG.find((c) => c.action === 'v_mining_throttle')!;
    expect(isAnalogAction(pitch)).toBe(true);
    expect(isAnalogAction(miningAbs)).toBe(true);
    expect(isAnalogAction(boost)).toBe(false);
  });

  it('strongly boosts analog axis actions on analog controls and digital actions on buttons', () => {
    const onAxis = rankActionsForControl({
      catalog: CATALOG,
      bindings: [],
      js: 'js1',
      ctrl: 'y',
    });
    // Top results for an analog axis must be analog axis actions (e.g. Pitch/Yaw/Roll/Strafe)
    expect(onAxis.slice(0, 6).every((r) => isAnalogAction(r.action))).toBe(true);
    expect(onAxis[0].reasons).toContain('Axis');

    const onButton = rankActionsForControl({
      catalog: CATALOG,
      bindings: [],
      js: 'js1',
      ctrl: 'button3',
    });
    // Top results for a digital button must be digital essential actions, NOT analog axes
    expect(onButton.slice(0, 10).every((r) => !isAnalogAction(r.action))).toBe(true);
    expect(onButton[0].tier).toBe('essential');
    expect(onButton[0].reasons).toContain('Essential • Missing');
  });

  it('boosts sibling cluster/hat affinity so remaining Power or Targeting actions rise to the top', () => {
    const clusterControls: DeviceControl[] = [
      { ctrl: 'button11', label: 'Up' },
      { ctrl: 'button12', label: 'Right' },
      { ctrl: 'button13', label: 'Down' },
      { ctrl: 'button14', label: 'Left' },
      { ctrl: 'button15', label: 'Press' },
    ];
    const bindings: Binding[] = [
      {
        js: 'js1',
        ctrl: 'button14',
        rawCtrl: 'button14',
        actionMap: 'spaceship_power',
        action: 'v_engineering_assignment_weapons_increase',
        name: 'Weapons Power +',
        category: 'Power',
        mode: 'All',
      },
      {
        js: 'js1',
        ctrl: 'button13',
        rawCtrl: 'button13',
        actionMap: 'spaceship_power',
        action: 'v_engineering_assignment_engine_increase',
        name: 'Engines Power +',
        category: 'Power',
        mode: 'All',
      },
    ];

    const ranked = rankActionsForControl({
      catalog: CATALOG,
      bindings,
      js: 'js1',
      ctrl: 'button12',
      clusterControls,
    });

    // Unbound essential Power actions matching the cluster (Shields Power +, Reset Power Pips) should rank at the very top!
    const top3Actions = ranked.slice(0, 3).map((r) => r.action.action);
    expect(top3Actions).toContain('v_engineering_assignment_shields_increase');
    expect(top3Actions).toContain('v_engineering_assignment_reset');
    const shields = ranked.find((r) => r.action.action === 'v_engineering_assignment_shields_increase')!;
    expect(shields.reasons).toContain('Matches Cluster');
    expect(shields.reasons).toContain('Essential • Missing');
  });

  it('demotes already-bound actions, tracks boundLocations, and filters onlyMissingEssentials accurately', () => {
    const bindings: Binding[] = [
      {
        js: 'js2',
        ctrl: 'button3',
        rawCtrl: 'button3',
        actionMap: 'spaceship_movement',
        action: 'v_afterburner',
        name: 'Boost / Afterburner',
        category: 'Flight',
        mode: 'Flight',
      },
      // Default KB/M binds should NOT count as user-bound essentials
      {
        js: 'kb1',
        ctrl: 'lshift',
        rawCtrl: 'lshift',
        actionMap: 'spaceship_movement',
        action: 'v_space_brake',
        name: 'Space Brake',
        category: 'Flight',
        mode: 'Flight',
        isDefault: true,
      },
    ];

    const missingCount = getMissingEssentialsCount(CATALOG, bindings);
    expect(missingCount).toBe(ESSENTIAL_SC_ACTIONS.size - 1);

    const ranked = rankActionsForControl({
      catalog: CATALOG,
      bindings,
      js: 'js1',
      ctrl: 'button1',
    });

    const boost = ranked.find((r) => r.action.action === 'v_afterburner')!;
    const brake = ranked.find((r) => r.action.action === 'v_space_brake')!;
    expect(boost.isBoundAnywhere).toBe(true);
    expect(boost.tier).toBe('bound');
    expect(boost.boundLocations).toEqual(['js2_button3']);
    expect(brake.isBoundAnywhere).toBe(false);
    expect(brake.tier).toBe('essential');
    expect(brake.score).toBeGreaterThan(boost.score);

    const missingOnly = rankActionsForControl({
      catalog: CATALOG,
      bindings,
      js: 'js1',
      ctrl: 'button1',
      onlyMissingEssentials: true,
    });
    expect(missingOnly.length).toBe(missingCount);
    expect(missingOnly.every((r) => r.isEssential && !r.isBoundAnywhere)).toBe(true);
    expect(missingOnly.some((r) => r.action.action === 'v_afterburner')).toBe(false);
  });

  it('filters and boosts exact/prefix search query matches', () => {
    const ranked = rankActionsForControl({
      catalog: CATALOG,
      bindings: [],
      js: 'js1',
      ctrl: 'button5',
      query: 'decoy',
    });
    expect(ranked.length).toBeGreaterThan(0);
    expect(ranked.every((r) => JSON.stringify(r.action).toLowerCase().includes('decoy'))).toBe(true);
    expect(ranked[0].action.action).toBe('v_weapon_countermeasure_decoy_launch');
  });
});
