import { describe, expect, it } from 'vitest';
import devicesJson from '../../data/devices.json';
import catalogJson from '../../data/catalog-sc-5.0.json';
import {
  UNBIND_CTRL,
  detectBindingConflicts,
  formatBindingInput,
  formatResortDevicesCommand,
  getConflictsForControl,
  parseRebindInput,
  parseScXml,
  patchScXml,
  swapJoystickInstances,
  validateScExport,
} from '../scXml';
import type { Binding, CatalogAction, DeviceTemplate, RigSlot } from '../../types/cockpit';

const DEVICES = devicesJson as unknown as Record<string, DeviceTemplate>;
const CATALOG = catalogJson as unknown as CatalogAction[];

const SAMPLE_SC_XML = `<ActionMaps version="1" optionsVersion="2" rebindVersion="2" profileName="default">
  <CustomisationUIHeader label="default" image="">
    <devices>
      <keyboard instance="1"/>
      <mouse instance="1"/>
      <joystick instance="1"/>
      <joystick instance="2"/>
    </devices>
  </CustomisationUIHeader>
  <deviceoptions name="LEFT VPC Stick WarBRD  {80D33344-0000-0000-0000-504944564944}">
    <option input="x" deadzone="0.03" saturation="0.59399998"/>
  </deviceoptions>
  <options type="joystick" instance="1" Product="LEFT VPC Stick WarBRD  {80D33344-0000-0000-0000-504944564944}">
    <flight_move_strafe_lateral exponent="1.15" invert="1"/>
  </options>
  <options type="joystick" instance="2" Product="RIGHT VPC Stick WarBRD  {40D43344-0000-0000-0000-504944564944}">
    <flight_move_pitch exponent="1.45"/>
  </options>
  <options type="headtrack" instance="1" Product="Tobii Eye Tracker 5">
    <headtrack_pitch sensitivity="1.25"/>
  </options>
  <actionmap name="spaceship_movement">
    <action name="v_ifcs_vector_decoupling_toggle">
      <rebind input="js1_button13"/>
    </action>
    <action name="v_atc_request">
      <rebind input="kb1_lalt+n"/>
    </action>
    <action name="v_master_mode_cycle_long">
      <rebind input="js2_button7" activationMode="hold"/>
    </action>
    <action name="v_toggle_landing_system">
      <rebind input="js1_button8" activationMode="double_tap" multiTap="2"/>
    </action>
    <action name="v_autoland">
      <rebind input="js1_ "/>
    </action>
  </actionmap>
  <actionmap name="seat_general">
    <action name="v_eject">
      <rebind input="kb1_ "/>
    </action>
  </actionmap>
  <actionmap name="spaceship_weapons">
    <action name="v_attack1_group1">
      <rebind input="js2_button3"/>
      <rebind input="gp1_rtrigger"/>
    </action>
  </actionmap>
  <actionmap name="player_input_optical_tracking">
    <action name="headtrack_recenter_device">
      <rebind input="gp1_dpad_up"/>
    </action>
  </actionmap>
</ActionMaps>`;

describe('Star Citizen 5.0 DOM-preserving XML engine', () => {
  it('parses hardware instances, multi-device rebinds, modifiers, activationMode, multiTap, and explicit unbinds', () => {
    const defaultKbm: Binding[] = [
      {
        js: 'kb1',
        ctrl: 'y',
        rawCtrl: 'y',
        actionMap: 'seat_general',
        action: 'v_eject',
        name: 'Eject',
        category: 'Utility',
        mode: 'All',
        isDefault: true,
      },
      {
        js: 'kb1',
        ctrl: 'u',
        rawCtrl: 'u',
        actionMap: 'spaceship_general',
        action: 'v_power_toggle',
        name: 'Power Toggle',
        category: 'Power',
        mode: 'All',
        isDefault: true,
      },
    ];

    const parsed = parseScXml(SAMPLE_SC_XML, DEVICES, CATALOG, defaultKbm, true);
    expect(parsed.profileName).toBe('default');
    expect(parsed.rigSlots.find((s) => s.js === 'js1')?.templateId).toBe('vpc_alpha_l');
    expect(parsed.rigSlots.find((s) => s.js === 'js2')?.templateId).toBe('vpc_alpha_r');

    const decoupled = parsed.bindings.find((b) => b.action === 'v_ifcs_vector_decoupling_toggle');
    expect(decoupled?.js).toBe('js1');
    expect(decoupled?.ctrl).toBe('button13');

    const atc = parsed.bindings.find((b) => b.action === 'v_atc_request');
    expect(atc?.js).toBe('kb1');
    expect(atc?.rawCtrl).toBe('lalt+n');

    // activationMode & multiTap parsed cleanly
    const mmHold = parsed.bindings.find((b) => b.action === 'v_master_mode_cycle_long');
    expect(mmHold?.activationMode).toBe('hold');
    expect(mmHold?.multiTap).toBeUndefined();

    const landingDbl = parsed.bindings.find((b) => b.action === 'v_toggle_landing_system');
    expect(landingDbl?.activationMode).toBe('double_tap');
    expect(landingDbl?.multiTap).toBe(2);

    // Explicit unbinds parsed cleanly
    const jsUnbind = parsed.bindings.find((b) => b.action === 'v_autoland');
    expect(jsUnbind?.unbind).toBe(true);
    expect(jsUnbind?.js).toBe('js1');
    expect(jsUnbind?.ctrl).toBe(UNBIND_CTRL);

    const kbUnbind = parsed.bindings.find((b) => b.action === 'v_eject' && b.unbind);
    expect(kbUnbind?.js).toBe('kb1');
    expect(kbUnbind?.unbind).toBe(true);
    // Explicitly unbound kb1 action should NOT be re-added as a default bind
    expect(parsed.bindings.some((b) => b.action === 'v_eject' && b.isDefault)).toBe(false);
    // Non-unbound default KB bind still merges cleanly
    expect(parsed.bindings.some((b) => b.action === 'v_power_toggle' && b.isDefault)).toBe(true);
  });

  it('auto-detects VKB Omni Throttle Left and Virpil CM3 Throttle from Product strings', () => {
    const xml = `<ActionMaps version="1" optionsVersion="2" rebindVersion="2" profileName="OmniTest">
      <options type="joystick" instance="1" Product=" VKBsim Gladiator EVO OT L    {0201231D-0000-0000-0000-504944564944}"/>
      <options type="joystick" instance="2" Product=" VKBsim Gladiator EVO  R    {0200231D-0000-0000-0000-504944564944}"/>
      <options type="joystick" instance="3" Product="VPC Throttle MT-50CM3  {81943344-0000-0000-0000-504944564944}"/>
    </ActionMaps>`;
    const parsed = parseScXml(xml, DEVICES, CATALOG, [], false);
    expect(parsed.rigSlots.find((s) => s.js === 'js1')?.templateId).toBe('vkb_evo_ot_l');
    expect(parsed.rigSlots.find((s) => s.js === 'js2')?.templateId).toBe('vkb_evo_sce_r');
    expect(parsed.rigSlots.find((s) => s.js === 'js3')?.templateId).toBe('vpc_cm3_throttle');
  });

  it('auto-detects Gunfighter SCG, HOTAS Warthog, and VKB T-Rudder and preserves imported Product strings when template product is empty', () => {
    const importedXml = `<ActionMaps>
  <ActionProfiles version="1" optionsVersion="2" rebindVersion="2" profileName="default">
    <CustomisationUIHeader label="default" image=""/>
    <options type="joystick" instance="1" Product="VKB-Sim Gunfighter Modern SCG L  {1111231D-0000-0000-0000-504944564944}"/>
    <options type="joystick" instance="2" Product="Joystick - HOTAS Warthog {0402044F-0000-0000-0000-504944564944}"/>
    <options type="joystick" instance="3" Product="VKB-Sim T-Rudder  {2222231D-0000-0000-0000-504944564944}"/>
    <actionmap name="spaceship_movement">
      <action name="v_afterburner"><rebind input="js1_button1"/></action>
      <action name="v_roll"><rebind input="js3_z"/></action>
    </actionmap>
  </ActionProfiles>
</ActionMaps>`;

    const parsed = parseScXml(importedXml, DEVICES, CATALOG, [], false);
    expect(parsed.rigSlots.find((s) => s.js === 'js1')?.templateId).toBe('vkb_gunfighter_scg_l');
    expect(parsed.rigSlots.find((s) => s.js === 'js2')?.templateId).toBe('tm_warthog_stick');
    expect(parsed.rigSlots.find((s) => s.js === 'js3')?.templateId).toBe('vkb_trudder_mk5');

    // Patching back MUST preserve the real imported Product strings verbatim for empty-product templates
    const patched = patchScXml(parsed.bindings, parsed.rigSlots, DEVICES, {
      target: 'active_game',
      profileName: 'default',
      includeKbmCustom: false,
      originalRawXml: importedXml,
    });
    expect(patched).toContain('Product="VKB-Sim Gunfighter Modern SCG L  {1111231D-0000-0000-0000-504944564944}"');
    expect(patched).toContain('Product="Joystick - HOTAS Warthog {0402044F-0000-0000-0000-504944564944}"');
    expect(patched).toContain('Product="VKB-Sim T-Rudder  {2222231D-0000-0000-0000-504944564944}"');
  });

  it('preserves <deviceoptions>, <options> curves, Tobii/headtracking, gamepad, activationMode, multiTap, and explicit unbinds on DOM patch', () => {
    const parsed = parseScXml(SAMPLE_SC_XML, DEVICES, CATALOG, [], true);

    const edited = parsed.bindings.map((b) =>
      b.action === 'v_ifcs_vector_decoupling_toggle'
        ? { ...b, ctrl: 'button7', rawCtrl: 'button7' }
        : b
    );
    edited.push({
      js: 'mouse1',
      ctrl: 'mouse4',
      rawCtrl: 'mouse4',
      actionMap: 'default',
      action: 'voip_pushtotalk',
      name: 'VOIP Push-to-Talk',
      category: 'Utility',
      mode: 'General',
      isDefault: false,
    });

    const patched = patchScXml(edited, parsed.rigSlots, DEVICES, {
      target: 'active_game',
      profileName: 'ShouldBeIgnoredBecauseActiveGame',
      includeKbmCustom: true,
      originalRawXml: SAMPLE_SC_XML,
    });

    // Active game file MUST enforce profileName="default"
    expect(patched).toContain('profileName="default"');
    // Deadzone, saturation, curve exponent, inversion, Tobii options, untouched optical tracking, and gp1_rtrigger MUST survive verbatim
    expect(patched).toContain('saturation="0.59399998"');
    expect(patched).toContain('deadzone="0.03"');
    expect(patched).toContain('exponent="1.15"');
    expect(patched).toContain('invert="1"');
    expect(patched).toContain('Product="Tobii Eye Tracker 5"');
    expect(patched).toContain('headtrack_pitch sensitivity="1.25"');
    expect(patched).toContain('actionmap name="player_input_optical_tracking"');
    expect(patched).toContain('input="gp1_dpad_up"');
    expect(patched).toContain('input="gp1_rtrigger"');

    // activationMode, multiTap, and explicit unbinds MUST survive verbatim
    expect(patched).toContain('input="js2_button7" activationMode="hold"');
    expect(patched).toContain('input="js1_button8" activationMode="double_tap" multiTap="2"');
    expect(patched).toContain('input="js1_ "');
    expect(patched).toContain('input="kb1_ "');

    // Updated & added binds MUST be present; old button13 MUST be removed
    expect(patched).toContain('input="js1_button7"');
    expect(patched).not.toContain('input="js1_button13"');
    expect(patched).toContain('input="kb1_lalt+n"');
    expect(patched).toContain('input="mouse4"');

    // Round-trip re-parse must preserve all attributes cleanly
    const reparsed = parseScXml(patched, DEVICES, CATALOG, [], true);
    expect(reparsed.bindings.find((b) => b.action === 'v_master_mode_cycle_long')?.activationMode).toBe('hold');
    expect(reparsed.bindings.find((b) => b.action === 'v_toggle_landing_system')?.activationMode).toBe('double_tap');
    expect(reparsed.bindings.find((b) => b.action === 'v_toggle_landing_system')?.multiTap).toBe(2);
    expect(reparsed.bindings.find((b) => b.action === 'v_autoland')?.unbind).toBe(true);
    expect(reparsed.bindings.find((b) => b.action === 'v_eject')?.unbind).toBe(true);
  });

  it('generates clean XML from scratch with activationMode, multiTap, and explicit unbinds', () => {
    const binds: Binding[] = [
      {
        js: 'js1',
        ctrl: 'button5',
        rawCtrl: 'button5',
        actionMap: 'spaceship_movement',
        action: 'v_space_brake',
        name: 'Space Brake',
        category: 'Flight',
        mode: 'Flight',
        activationMode: 'hold',
      },
      {
        js: 'js1',
        ctrl: 'button5',
        rawCtrl: 'button5',
        actionMap: 'spaceship_movement',
        action: 'v_afterburner',
        name: 'Boost',
        category: 'Flight',
        mode: 'Flight',
        activationMode: 'double_tap',
        multiTap: 2,
      },
      {
        js: 'kb1',
        ctrl: UNBIND_CTRL,
        rawCtrl: '',
        actionMap: 'seat_general',
        action: 'v_eject',
        name: 'Eject',
        category: 'Utility',
        mode: 'All',
        unbind: true,
      },
    ];
    const slots: RigSlot[] = [{ js: 'js1', templateId: 'vkb_evo_ot_l' }];

    const xml = patchScXml(binds, slots, DEVICES, {
      target: 'mapping_export',
      profileName: 'Omni_Fresh_Test',
      includeKbmCustom: true,
    });

    expect(xml).toContain('profileName="Omni_Fresh_Test"');
    expect(xml).toContain('<rebind input="js1_button5" activationMode="hold"/>');
    expect(xml).toContain('<rebind input="js1_button5" activationMode="double_tap" multiTap="2"/>');
    expect(xml).toContain('<rebind input="kb1_ "/>');
  });

  it('parses and formats explicit unbinds for jsN, kb1, and mouse1', () => {
    expect(parseRebindInput('js2_ ')).toEqual({
      js: 'js2',
      ctrl: UNBIND_CTRL,
      rawCtrl: '',
      modifierPrefix: '',
      isUnbind: true,
    });
    expect(parseRebindInput('kb1_ ')).toEqual({
      js: 'kb1',
      ctrl: UNBIND_CTRL,
      rawCtrl: '',
      modifierPrefix: '',
      isUnbind: true,
    });
    expect(parseRebindInput('gp1_ ')).toBeNull(); // unmanaged gamepad unbind left untouched

    expect(
      formatBindingInput({
        js: 'js1',
        ctrl: UNBIND_CTRL,
        actionMap: 'seat_general',
        action: 'v_eject',
        name: 'Eject',
        category: 'Utility',
        mode: 'All',
        unbind: true,
      })
    ).toBe('js1_ ');
  });

  it('swaps joystick instance numbers (js1 <-> js2) across rig, bindings, and raw XML curves + generates pp_resortdevices', () => {
    expect(formatResortDevicesCommand('js1', 'js2')).toBe('pp_resortdevices joystick 1 2');
    expect(formatResortDevicesCommand('2', '4')).toBe('pp_resortdevices joystick 2 4');

    const parsed = parseScXml(SAMPLE_SC_XML, DEVICES, CATALOG, [], true);
    const swapped = swapJoystickInstances(parsed.rigSlots, parsed.bindings, 'js1', 'js2', SAMPLE_SC_XML);

    expect(swapped.consoleCommand).toBe('pp_resortdevices joystick 1 2');
    // Left Alpha moved from js1 -> js2, Right Alpha moved from js2 -> js1
    expect(swapped.rigSlots.find((s) => s.templateId === 'vpc_alpha_l')?.js).toBe('js2');
    expect(swapped.rigSlots.find((s) => s.templateId === 'vpc_alpha_r')?.js).toBe('js1');

    // Bindings moved with their physical sticks
    expect(swapped.bindings.find((b) => b.action === 'v_ifcs_vector_decoupling_toggle')?.js).toBe('js2');
    expect(swapped.bindings.find((b) => b.action === 'v_attack1_group1')?.js).toBe('js1');
    // Keyboard bind untouched
    expect(swapped.bindings.find((b) => b.action === 'v_atc_request')?.js).toBe('kb1');

    // Underlying raw XML options & curves stayed attached to their physical stick
    expect(swapped.rawXml).toContain(
      'options type="joystick" instance="2" Product="LEFT VPC Stick WarBRD  {80D33344-0000-0000-0000-504944564944}"'
    );
    expect(swapped.rawXml).toContain(
      'options type="joystick" instance="1" Product="RIGHT VPC Stick WarBRD  {40D43344-0000-0000-0000-504944564944}"'
    );
    expect(swapped.rawXml).toContain('input="js2_button13"');
    expect(swapped.rawXml).toContain('input="js1_button3"');
    expect(swapped.rawXml).toContain('input="gp1_rtrigger"');
  });

  it('detects same-mode binding conflicts while respecting modes, modifiers, activationMode, multiTap, and unbinds', () => {
    const binds: Binding[] = [
      // Conflict 1 (ERROR): Same actionMap + same mode + same press input
      {
        js: 'js1',
        ctrl: 'button3',
        rawCtrl: 'button3',
        actionMap: 'spaceship_movement',
        action: 'v_afterburner',
        name: 'Boost',
        category: 'Flight',
        mode: 'Flight',
      },
      {
        js: 'js1',
        ctrl: 'button3',
        rawCtrl: 'button3',
        actionMap: 'spaceship_movement',
        action: 'v_space_brake',
        name: 'Space Brake',
        category: 'Flight',
        mode: 'Flight',
      },
      // NO conflict: same button3, but activationMode="hold"
      {
        js: 'js1',
        ctrl: 'button3',
        rawCtrl: 'button3',
        actionMap: 'spaceship_movement',
        action: 'v_master_mode_cycle_long',
        name: 'Master Mode Hold',
        category: 'Flight',
        mode: 'Flight',
        activationMode: 'hold',
      },
      // NO conflict: same button3, but double_tap multiTap=2
      {
        js: 'js1',
        ctrl: 'button3',
        rawCtrl: 'button3',
        actionMap: 'spaceship_movement',
        action: 'v_toggle_landing_system',
        name: 'Landing Gear',
        category: 'Flight',
        mode: 'Flight',
        activationMode: 'double_tap',
        multiTap: 2,
      },
      // NO conflict: same button3, but different mode (Mining)
      {
        js: 'js1',
        ctrl: 'button3',
        rawCtrl: 'button3',
        actionMap: 'spaceship_mining',
        action: 'v_toggle_mining_laser_fire',
        name: 'Fire Mining Laser',
        category: 'Mining',
        mode: 'Mining',
      },
      // NO conflict: same button3, but modifier prefix rctrl+button3
      {
        js: 'js1',
        ctrl: 'button3',
        rawCtrl: 'rctrl+button3',
        actionMap: 'spaceship_movement',
        action: 'v_vtol_toggle',
        name: '[RCTRL]+ VTOL Toggle',
        category: 'Flight',
        mode: 'Flight',
      },
      // NO conflict: EVA vs Ground Vehicle share 'Ground/EVA' label but are exclusive actionMaps
      {
        js: 'js1',
        ctrl: 'button1',
        rawCtrl: 'button1',
        actionMap: 'zero_gravity_eva',
        action: 'eva_boost',
        name: 'EVA Boost',
        category: 'Ground/EVA',
        mode: 'Ground/EVA',
      },
      {
        js: 'js1',
        ctrl: 'button1',
        rawCtrl: 'button1',
        actionMap: 'vehicle_driver',
        action: 'v_boost',
        name: 'Ground Boost',
        category: 'Ground/EVA',
        mode: 'Ground/EVA',
      },
      // Conflict 2 (WARNING): Cross-actionMap same mode (Combat) on js2_button5
      {
        js: 'js2',
        ctrl: 'button5',
        rawCtrl: 'button5',
        actionMap: 'spaceship_defensive',
        action: 'v_weapon_countermeasure_decoy_launch',
        name: 'Launch Decoy',
        category: 'Defenses',
        mode: 'Combat',
      },
      {
        js: 'js2',
        ctrl: 'button5',
        rawCtrl: 'button5',
        actionMap: 'spaceship_targeting',
        action: 'v_target_unlock',
        name: 'Unlock Target',
        category: 'Targeting',
        mode: 'Combat',
      },
      // NO conflict: explicit unbind
      {
        js: 'js2',
        ctrl: UNBIND_CTRL,
        rawCtrl: '',
        actionMap: 'spaceship_defensive',
        action: 'v_weapon_countermeasure_noise_launch',
        name: 'Launch Noise',
        category: 'Defenses',
        mode: 'Combat',
        unbind: true,
      },
    ];

    const conflicts = detectBindingConflicts(binds);
    expect(conflicts.length).toBe(2);

    const js1Conflicts = getConflictsForControl(conflicts, 'js1', 'button3');
    expect(js1Conflicts.length).toBe(1);
    expect(js1Conflicts[0].severity).toBe('warning');
    expect(js1Conflicts[0].bindings.map((b) => b.action).sort()).toEqual(['v_afterburner', 'v_space_brake']);

    const js2Conflicts = getConflictsForControl(conflicts, 'js2', 'button5');
    expect(js2Conflicts.length).toBe(1);
    expect(js2Conflicts[0].severity).toBe('warning');
    expect(js2Conflicts[0].mode).toBe('Combat');
  });

  it('round-trips real SC 5.0 Profiles/default/actionmaps.xml wrapped in <ActionMaps><ActionProfiles>', () => {
    const actionProfilesXml = `<ActionMaps>
  <ActionProfiles version="1" optionsVersion="2" rebindVersion="2" profileName="default">
    <CustomisationUIHeader label="default" image=""/>
    <deviceoptions name="LEFT VPC Stick WarBRD  {80D33344-0000-0000-0000-504944564944}">
      <option input="x" deadzone="0.04"/>
    </deviceoptions>
    <options type="joystick" instance="1" Product="LEFT VPC Stick WarBRD  {80D33344-0000-0000-0000-504944564944}">
      <flight_move_strafe_lateral exponent="1.2"/>
    </options>
    <actionmap name="spaceship_movement">
      <action name="v_afterburner">
        <rebind input="js1_button3"/>
      </action>
    </actionmap>
  </ActionProfiles>
</ActionMaps>`;

    const parsed = parseScXml(actionProfilesXml, DEVICES, CATALOG, [], true);
    expect(parsed.profileName).toBe('default');
    expect(parsed.rigSlots.find((s) => s.js === 'js1')?.templateId).toBe('vpc_alpha_l');
    expect(parsed.bindings.find((b) => b.action === 'v_afterburner')?.ctrl).toBe('button3');

    const edited = parsed.bindings.map((b) =>
      b.action === 'v_afterburner' ? { ...b, ctrl: 'button1', rawCtrl: 'button1' } : b
    );
    const patched = patchScXml(edited, parsed.rigSlots, DEVICES, {
      target: 'active_game',
      profileName: 'IgnoredName',
      includeKbmCustom: true,
      originalRawXml: actionProfilesXml,
    });

    // Must keep the <ActionMaps><ActionProfiles profileName="default"> wrapper intact without duplicating headers/actionmaps outside it
    expect(patched).toContain('<ActionMaps>');
    expect(patched).toContain('<ActionProfiles version="1" optionsVersion="2" rebindVersion="2" profileName="default">');
    expect(patched).toContain('deadzone="0.04"');
    expect(patched).toContain('exponent="1.2"');
    expect(patched).toContain('input="js1_button1"');
    expect(patched).not.toContain('input="js1_button3"');
    expect((patched.match(/<CustomisationUIHeader/g) || []).length).toBe(1);
    expect((patched.match(/<actionmap name="spaceship_movement"/g) || []).length).toBe(1);
  });

  it('ignores empty <options type="joystick"> placeholders and unbound vJoy devices in real SC 5.0 actionmaps.xml', () => {
    const realWorldXml = `<ActionMaps>
  <ActionProfiles version="1" optionsVersion="2" rebindVersion="2" profileName="default">
    <CustomisationUIHeader label="default" image=""/>
    <options type="joystick" instance="1" Product="vJoy Device  {BEAD1234-0000-0000-0000-504944564944}"/>
    <options type="joystick" instance="2" Product="LEFT VPC Stick WarBRD  {80D33344-0000-0000-0000-504944564944}"/>
    <options type="joystick" instance="3" Product="VPC ACE-Torq Rudder  {01983344-0000-0000-0000-504944564944}"/>
    <options type="joystick" instance="4" Product="VPC Panel #1  {02593344-0000-0000-0000-504944564944}"/>
    <options type="joystick" instance="5" Product="RIGHT VPC Stick WarBRD  {40D43344-0000-0000-0000-504944564944}"/>
    <options type="joystick" instance="6"/>
    <options type="joystick" instance="7"/>
    <options type="joystick" instance="8"/>
    <actionmap name="spaceship_movement">
      <action name="v_afterburner">
        <rebind input="js2_button3"/>
      </action>
      <action name="v_roll">
        <rebind input="js3_z"/>
      </action>
      <action name="v_pitch">
        <rebind input="js5_y"/>
      </action>
    </actionmap>
  </ActionProfiles>
</ActionMaps>`;

    const parsed = parseScXml(realWorldXml, DEVICES, CATALOG, [], true);
    expect(parsed.rigSlots.map((s) => s.js)).toEqual(['js2', 'js3', 'js4', 'js5', 'kb1', 'mouse1']);
    expect(parsed.rigSlots.find((s) => s.js === 'js2')?.templateId).toBe('vpc_alpha_l');
    expect(parsed.rigSlots.find((s) => s.js === 'js3')?.templateId).toBe('vpc_ace_torq');
    expect(parsed.rigSlots.find((s) => s.js === 'js4')?.templateId).toBe('vpc_panel_1');
    expect(parsed.rigSlots.find((s) => s.js === 'js5')?.templateId).toBe('vpc_alpha_r');
    // ZERO fake VKB sticks from vJoy or empty instance 6/7/8
    expect(parsed.rigSlots.some((s) => s.templateId.startsWith('vkb_'))).toBe(false);
  });

  it('merges ALL non-conflicting default KB/M binds so one mouse button carries Flight + FPS defaults', () => {
    const mk = (ctrl: string, actionMap: string, action: string, mode: string): Binding => ({
      js: 'mouse1', ctrl, rawCtrl: ctrl, actionMap, action, name: action, category: 'Weapons', mode, isDefault: true,
    });
    const defaults = [
      mk('mouse1', 'player', 'attack1', 'Ground/EVA'),
      mk('mouse1', 'spaceship_weapons', 'v_weapon_preset_attack', 'Combat'),
      mk('mouse2', 'player', 'zoom', 'Ground/EVA'),
      mk('mouse2', 'spaceship_weapons', 'v_weapon_preset_fire_guns1', 'Combat'),
    ];
    const xml = `<ActionMaps version="1" optionsVersion="2" rebindVersion="2" profileName="t">
      <actionmap name="spaceship_weapons"><action name="v_attack1_group1"><rebind input="mouse2"/></action></actionmap>
    </ActionMaps>`;
    const parsed = parseScXml(xml, DEVICES, CATALOG, defaults, true);
    const m1 = parsed.bindings.filter((b) => b.js === 'mouse1' && b.ctrl === 'mouse1' && b.isDefault);
    expect(m1.map((b) => b.actionMap).sort()).toEqual(['player', 'spaceship_weapons']);
    // User's own spaceship_weapons bind on mouse2 suppresses the conflicting same-actionmap default only
    const m2 = parsed.bindings.filter((b) => b.ctrl === 'mouse2' && b.isDefault);
    expect(m2.map((b) => b.actionMap)).toEqual(['player']);
  });

  it('exports and round-trips multiple distinct actions bound to the same physical input (same-mode and cross-mode)', () => {
    const multiBinds: Binding[] = [
      {
        js: 'js1',
        ctrl: 'button3',
        rawCtrl: 'button3',
        actionMap: 'spaceship_movement',
        action: 'v_afterburner',
        name: 'Boost / Afterburner',
        category: 'Flight',
        mode: 'Flight',
      },
      {
        js: 'js1',
        ctrl: 'button3',
        rawCtrl: 'button3',
        actionMap: 'spaceship_movement',
        action: 'v_ifcs_vector_decoupling_toggle',
        name: 'Decoupled Mode Toggle',
        category: 'Flight',
        mode: 'Flight',
      },
      {
        js: 'js1',
        ctrl: 'button3',
        rawCtrl: 'button3',
        actionMap: 'spaceship_mining',
        action: 'v_toggle_mining_laser_fire',
        name: 'Fire Mining Laser',
        category: 'Mining',
        mode: 'Mining',
      },
    ];
    const slots: RigSlot[] = [{ js: 'js1', templateId: 'vkb_evo_sce_l' }];

    const xml = patchScXml(multiBinds, slots, DEVICES, {
      target: 'mapping_export',
      profileName: 'MultiBind_Test',
      includeKbmCustom: false,
    });

    // All 3 distinct actions on js1_button3 must be exported verbatim
    expect((xml.match(/input="js1_button3"/g) || []).length).toBe(3);
    expect(xml).toContain('action name="v_afterburner"');
    expect(xml).toContain('action name="v_ifcs_vector_decoupling_toggle"');
    expect(xml).toContain('action name="v_toggle_mining_laser_fire"');

    // Round-trip through parseScXml preserves all 3 bindings
    const reparsed = parseScXml(xml, DEVICES, CATALOG, [], false);
    const onBtn3 = reparsed.bindings.filter((b) => b.js === 'js1' && b.ctrl === 'button3');
    expect(onBtn3.map((b) => b.action).sort()).toEqual([
      'v_afterburner',
      'v_ifcs_vector_decoupling_toggle',
      'v_toggle_mining_laser_fire',
    ]);

    // Same-mode overlap is a non-blocking warning; cross-mode Mining action is not flagged
    const conflicts = detectBindingConflicts(reparsed.bindings);
    expect(conflicts.length).toBe(1);
    expect(conflicts[0].severity).toBe('warning');
    expect(conflicts[0].bindings.map((b) => b.action).sort()).toEqual([
      'v_afterburner',
      'v_ifcs_vector_decoupling_toggle',
    ]);
  });

  it('validates active file safety, duplicates, and conflicts', () => {
    const issues = validateScExport(
      [
        { js: 'js1', ctrl: 'button1', actionMap: 'spaceship_movement', action: 'v_afterburner', name: 'Boost', category: 'Flight', mode: 'Flight' },
        { js: 'js1', ctrl: 'button1', actionMap: 'spaceship_movement', action: 'v_afterburner', name: 'Boost', category: 'Flight', mode: 'Flight' },
        { js: 'js1', ctrl: 'button2', actionMap: 'spaceship_movement', action: 'v_space_brake', name: 'Space Brake', category: 'Flight', mode: 'Flight' },
        { js: 'js1', ctrl: 'button2', actionMap: 'spaceship_movement', action: 'v_vtol_toggle', name: 'VTOL', category: 'Flight', mode: 'Flight' },
      ],
      [{ js: 'js1', templateId: 'vkb_evo_sce_l' }],
      { target: 'active_game', profileName: 'CustomName' }
    );
    expect(issues.some((i) => i.message.includes('profileName="default"'))).toBe(true);
    expect(issues.some((i) => i.message.includes('duplicate'))).toBe(true);
    expect(issues.some((i) => i.message.includes('overlap'))).toBe(true);
  });
});
