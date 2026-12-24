use serde::Serialize;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeAxes {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub z: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rotx: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub roty: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rotz: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub slider1: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub slider2: Option<f32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeGamepadDevice {
    pub index: usize,
    pub id: String,
    pub name: String,
    pub button_count: usize,
    pub axis_count: usize,
    pub pressed_buttons: Vec<u16>,
    pub axes: NativeAxes,
    pub pov_hats: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeInputSnapshot {
    pub backend: String,
    pub devices: Vec<NativeGamepadDevice>,
}

#[cfg(target_os = "windows")]
mod platform {
    use super::{NativeAxes, NativeGamepadDevice, NativeInputSnapshot};
    use std::collections::HashSet;
    use std::ffi::c_void;
    use std::mem::{offset_of, size_of};
    use std::sync::{mpsc, Arc, Mutex, OnceLock};
    use std::thread;
    use std::time::Duration;
    use windows::core::{Interface, GUID};
    use windows::Win32::Devices::HumanInterfaceDevice::{
        DirectInput8Create, IDirectInput8W, IDirectInputDevice8W, DIDATAFORMAT, DIDEVCAPS,
        DIDEVICEINSTANCEW, DIDEVICEOBJECTINSTANCEW, DIJOYSTATE2, DIOBJECTDATAFORMAT, DIPROPHEADER,
        DIPROPRANGE, LPDIENUMDEVICESCALLBACKW,
    };
    use windows::Win32::Foundation::{BOOL, HINSTANCE, TRUE};
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::GetDesktopWindow;

    const DIRECTINPUT_VERSION: u32 = 0x0800;
    const DI8DEVCLASS_GAMECTRL: u32 = 4;
    const DIEDFL_ATTACHEDONLY: u32 = 0x0000_0001;
    const DISCL_NONEXCLUSIVE: u32 = 0x0000_0002;
    const DISCL_BACKGROUND: u32 = 0x0000_0008;
    const DIDF_ABSAXIS: u32 = 0x0000_0001;
    const DIDFT_AXIS: u32 = 0x0000_0003;
    const DIDFT_BUTTON: u32 = 0x0000_000C;
    const DIDFT_POV: u32 = 0x0000_0010;
    const DIDFT_ANYINSTANCE: u32 = 0x00FF_FF00;
    const DIDFT_OPTIONAL: u32 = 0x8000_0000;
    const DIPH_DEVICE: u32 = 0;
    const DIPH_BYOFFSET: u32 = 1;
    const AXIS_RANGE: i32 = 10_000;

    // Standard DirectInput8 object type GUIDs (avoids external dinput8.lib symbol dependencies)
    static GUID_X_AXIS: GUID = GUID::from_u128(0xA36D02E0_C9F3_11CF_BFC7_444553540000);
    static GUID_Y_AXIS: GUID = GUID::from_u128(0xA36D02E1_C9F3_11CF_BFC7_444553540000);
    static GUID_Z_AXIS: GUID = GUID::from_u128(0xA36D02E2_C9F3_11CF_BFC7_444553540000);
    static GUID_RX_AXIS: GUID = GUID::from_u128(0xA36D02F4_C9F3_11CF_BFC7_444553540000);
    static GUID_RY_AXIS: GUID = GUID::from_u128(0xA36D02F5_C9F3_11CF_BFC7_444553540000);
    static GUID_RZ_AXIS: GUID = GUID::from_u128(0xA36D02E3_C9F3_11CF_BFC7_444553540000);
    static GUID_SLIDER: GUID = GUID::from_u128(0xA36D02E4_C9F3_11CF_BFC7_444553540000);
    static GUID_POV: GUID = GUID::from_u128(0xA36D02F2_C9F3_11CF_BFC7_444553540000);

    #[derive(Debug, Clone, Copy, Default)]
    struct AxisPresence {
        x: bool,
        y: bool,
        z: bool,
        rotx: bool,
        roty: bool,
        rotz: bool,
        slider1: bool,
        slider2: bool,
    }

    struct OpenDiDevice {
        index: usize,
        id: String,
        name: String,
        button_count: usize,
        axis_count: usize,
        axes_present: AxisPresence,
        device: IDirectInputDevice8W,
    }

    struct SharedState {
        snapshot: NativeInputSnapshot,
        latched_buttons: Vec<HashSet<u16>>,
        init_error: Option<String>,
    }

    struct DirectInputRuntime {
        shared: Arc<Mutex<SharedState>>,
        refresh_tx: Mutex<mpsc::Sender<mpsc::Sender<Result<usize, String>>>>,
    }

    static RUNTIME: OnceLock<DirectInputRuntime> = OnceLock::new();

    fn utf16_z_to_string(buf: &[u16]) -> String {
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        String::from_utf16_lossy(&buf[..len]).trim().to_string()
    }

    fn format_sc_guid(g: &GUID) -> String {
        format!(
            "{{{:08X}-{:04X}-{:04X}-{:02X}{:02X}-{:02X}{:02X}{:02X}{:02X}{:02X}{:02X}}}",
            g.data1,
            g.data2,
            g.data3,
            g.data4[0],
            g.data4[1],
            g.data4[2],
            g.data4[3],
            g.data4[4],
            g.data4[5],
            g.data4[6],
            g.data4[7]
        )
    }

    fn normalize_axis(raw: i32) -> f32 {
        (raw as f32 / AXIS_RANGE as f32).clamp(-1.0, 1.0)
    }

    fn decode_pov_hats(rgdw_pov: &[u32; 4]) -> Vec<String> {
        let mut hats = Vec::new();
        for (idx, &pov) in rgdw_pov.iter().enumerate() {
            if (pov & 0xFFFF) == 0xFFFF || pov >= 36_000 {
                continue;
            }
            let hat_num = idx + 1;
            if pov <= 4_500 || pov >= 31_500 {
                hats.push(format!("hat{hat_num}_up"));
            }
            if (4_500..=13_500).contains(&pov) {
                hats.push(format!("hat{hat_num}_right"));
            }
            if (13_500..=22_500).contains(&pov) {
                hats.push(format!("hat{hat_num}_down"));
            }
            if (22_500..=31_500).contains(&pov) {
                hats.push(format!("hat{hat_num}_left"));
            }
        }
        hats
    }

    fn build_joystate2_objects() -> Vec<DIOBJECTDATAFORMAT> {
        let mut objs = Vec::with_capacity(140);
        let axis_flags = DIDFT_AXIS | DIDFT_ANYINSTANCE | DIDFT_OPTIONAL;
        let pov_flags = DIDFT_POV | DIDFT_ANYINSTANCE | DIDFT_OPTIONAL;
        let btn_flags = DIDFT_BUTTON | DIDFT_ANYINSTANCE | DIDFT_OPTIONAL;

        let make_obj = |guid: Option<&'static GUID>, ofs: usize, dw_type: u32| -> DIOBJECTDATAFORMAT {
            let mut odf = DIOBJECTDATAFORMAT::default();
            odf.pguid = match guid {
                Some(g) => (g as *const GUID) as _,
                None => std::ptr::null::<GUID>() as _,
            };
            odf.dwOfs = ofs as u32;
            odf.dwType = dw_type;
            odf.dwFlags = 0;
            odf
        };

        // 8 standard DirectInput axes matching Star Citizen axis names
        objs.push(make_obj(Some(&GUID_X_AXIS), offset_of!(DIJOYSTATE2, lX), axis_flags));
        objs.push(make_obj(Some(&GUID_Y_AXIS), offset_of!(DIJOYSTATE2, lY), axis_flags));
        objs.push(make_obj(Some(&GUID_Z_AXIS), offset_of!(DIJOYSTATE2, lZ), axis_flags));
        objs.push(make_obj(Some(&GUID_RX_AXIS), offset_of!(DIJOYSTATE2, lRx), axis_flags));
        objs.push(make_obj(Some(&GUID_RY_AXIS), offset_of!(DIJOYSTATE2, lRy), axis_flags));
        objs.push(make_obj(Some(&GUID_RZ_AXIS), offset_of!(DIJOYSTATE2, lRz), axis_flags));
        objs.push(make_obj(
            Some(&GUID_SLIDER),
            offset_of!(DIJOYSTATE2, rglSlider),
            axis_flags,
        ));
        objs.push(make_obj(
            Some(&GUID_SLIDER),
            offset_of!(DIJOYSTATE2, rglSlider) + size_of::<i32>(),
            axis_flags,
        ));

        // 4 POV hats
        let pov_base = offset_of!(DIJOYSTATE2, rgdwPOV);
        for i in 0..4 {
            objs.push(make_obj(
                Some(&GUID_POV),
                pov_base + i * size_of::<u32>(),
                pov_flags,
            ));
        }

        // 128 buttons (rgbButtons[0..128])
        let btn_base = offset_of!(DIJOYSTATE2, rgbButtons);
        for i in 0..128 {
            objs.push(make_obj(None, btn_base + i, btn_flags));
        }

        objs
    }

    unsafe fn has_axis_at_offset(device: &IDirectInputDevice8W, ofs: usize) -> bool {
        let mut info = DIDEVICEOBJECTINSTANCEW::default();
        info.dwSize = size_of::<DIDEVICEOBJECTINSTANCEW>() as u32;
        device
            .GetObjectInfo(&mut info, ofs as u32, DIPH_BYOFFSET)
            .is_ok()
    }

    unsafe extern "system" fn enum_devices_callback(
        lpddi: *const DIDEVICEINSTANCEW,
        pv_ref: *mut c_void,
    ) -> BOOL {
        if !lpddi.is_null() && !pv_ref.is_null() {
            let list = &mut *(pv_ref as *mut Vec<DIDEVICEINSTANCEW>);
            list.push(*lpddi);
        }
        TRUE
    }

    unsafe fn create_direct_input() -> Result<IDirectInput8W, String> {
        let hmodule =
            GetModuleHandleW(None).map_err(|e| format!("GetModuleHandleW failed: {e}"))?;
        let mut raw_di: *mut c_void = std::ptr::null_mut();
        DirectInput8Create(
            HINSTANCE(hmodule.0),
            DIRECTINPUT_VERSION,
            &IDirectInput8W::IID,
            &mut raw_di,
            None,
        )
        .map_err(|e| format!("DirectInput8Create failed: {e}"))?;
        if raw_di.is_null() {
            return Err("DirectInput8Create returned a null interface pointer".to_string());
        }
        Ok(IDirectInput8W::from_raw(raw_di))
    }

    unsafe fn enumerate_open_devices(di: &IDirectInput8W) -> Result<Vec<OpenDiDevice>, String> {
        let mut instances: Vec<DIDEVICEINSTANCEW> = Vec::new();
        let cb: LPDIENUMDEVICESCALLBACKW = std::mem::transmute::<
            Option<unsafe extern "system" fn(*const DIDEVICEINSTANCEW, *mut c_void) -> BOOL>,
            LPDIENUMDEVICESCALLBACKW,
        >(Some(enum_devices_callback));

        di.EnumDevices(
            DI8DEVCLASS_GAMECTRL,
            cb,
            &mut instances as *mut Vec<DIDEVICEINSTANCEW> as *mut c_void,
            DIEDFL_ATTACHEDONLY,
        )
        .map_err(|e| format!("DirectInput EnumDevices failed: {e}"))?;

        let hwnd = GetDesktopWindow();
        let mut objs = build_joystate2_objects();
        let mut data_format = DIDATAFORMAT {
            dwSize: size_of::<DIDATAFORMAT>() as u32,
            dwObjSize: size_of::<DIOBJECTDATAFORMAT>() as u32,
            dwFlags: DIDF_ABSAXIS,
            dwDataSize: size_of::<DIJOYSTATE2>() as u32,
            dwNumObjs: objs.len() as u32,
            rgodf: objs.as_mut_ptr(),
        };

        let mut prop_range = DIPROPRANGE {
            diph: DIPROPHEADER {
                dwSize: size_of::<DIPROPRANGE>() as u32,
                dwHeaderSize: size_of::<DIPROPHEADER>() as u32,
                dwObj: 0,
                dwHow: DIPH_DEVICE,
            },
            lMin: -AXIS_RANGE,
            lMax: AXIS_RANGE,
        };
        // DirectInput MAKEDIPROP(4) == DIPROP_RANGE
        let diprop_range_guid = 4usize as *const GUID;

        let mut open_devices = Vec::new();
        for (idx, inst) in instances.iter().enumerate() {
            let mut dev_opt: Option<IDirectInputDevice8W> = None;
            if di
                .CreateDevice(&inst.guidInstance, &mut dev_opt, None)
                .is_err()
            {
                continue;
            }
            let Some(device) = dev_opt else {
                continue;
            };

            if device.SetDataFormat(&mut data_format).is_err() {
                continue;
            }
            let _ = device.SetCooperativeLevel(hwnd, DISCL_BACKGROUND | DISCL_NONEXCLUSIVE);
            let _ = device.SetProperty(diprop_range_guid, &mut prop_range.diph);

            let mut caps = DIDEVCAPS::default();
            caps.dwSize = size_of::<DIDEVCAPS>() as u32;
            let (button_count, axis_count) = if device.GetCapabilities(&mut caps).is_ok() {
                ((caps.dwButtons as usize).min(128), caps.dwAxes as usize)
            } else {
                (128, 8)
            };

            let axes_present = AxisPresence {
                x: has_axis_at_offset(&device, offset_of!(DIJOYSTATE2, lX)),
                y: has_axis_at_offset(&device, offset_of!(DIJOYSTATE2, lY)),
                z: has_axis_at_offset(&device, offset_of!(DIJOYSTATE2, lZ)),
                rotx: has_axis_at_offset(&device, offset_of!(DIJOYSTATE2, lRx)),
                roty: has_axis_at_offset(&device, offset_of!(DIJOYSTATE2, lRy)),
                rotz: has_axis_at_offset(&device, offset_of!(DIJOYSTATE2, lRz)),
                slider1: has_axis_at_offset(&device, offset_of!(DIJOYSTATE2, rglSlider)),
                slider2: has_axis_at_offset(
                    &device,
                    offset_of!(DIJOYSTATE2, rglSlider) + size_of::<i32>(),
                ),
            };

            let _ = device.Acquire();

            let name = utf16_z_to_string(&inst.tszProductName);
            let guid_str = format_sc_guid(&inst.guidProduct);
            let id = format!("{name}  {guid_str}");

            open_devices.push(OpenDiDevice {
                index: idx,
                id,
                name,
                button_count,
                axis_count,
                axes_present,
                device,
            });
        }

        Ok(open_devices)
    }

    unsafe fn poll_device_state(dev: &OpenDiDevice) -> NativeGamepadDevice {
        let mut state = DIJOYSTATE2::default();
        let mut ok = dev.device.Poll().is_ok()
            && dev
                .device
                .GetDeviceState(
                    size_of::<DIJOYSTATE2>() as u32,
                    &mut state as *mut DIJOYSTATE2 as *mut c_void,
                )
                .is_ok();

        if !ok && dev.device.Acquire().is_ok() {
            let _ = dev.device.Poll();
            ok = dev
                .device
                .GetDeviceState(
                    size_of::<DIJOYSTATE2>() as u32,
                    &mut state as *mut DIJOYSTATE2 as *mut c_void,
                )
                .is_ok();
        }

        let mut pressed_buttons = Vec::new();
        let mut axes = NativeAxes::default();
        let mut pov_hats = Vec::new();

        if ok {
            let max_btns = dev.button_count.clamp(1, 128);
            for (i, &val) in state.rgbButtons.iter().take(max_btns).enumerate() {
                if (val & 0x80) != 0 {
                    pressed_buttons.push((i + 1) as u16);
                }
            }

            if dev.axes_present.x {
                axes.x = Some(normalize_axis(state.lX));
            }
            if dev.axes_present.y {
                axes.y = Some(normalize_axis(state.lY));
            }
            if dev.axes_present.z {
                axes.z = Some(normalize_axis(state.lZ));
            }
            if dev.axes_present.rotx {
                axes.rotx = Some(normalize_axis(state.lRx));
            }
            if dev.axes_present.roty {
                axes.roty = Some(normalize_axis(state.lRy));
            }
            if dev.axes_present.rotz {
                axes.rotz = Some(normalize_axis(state.lRz));
            }
            if dev.axes_present.slider1 {
                axes.slider1 = Some(normalize_axis(state.rglSlider[0]));
            }
            if dev.axes_present.slider2 {
                axes.slider2 = Some(normalize_axis(state.rglSlider[1]));
            }

            pov_hats = decode_pov_hats(&state.rgdwPOV);
        }

        NativeGamepadDevice {
            index: dev.index,
            id: dev.id.clone(),
            name: dev.name.clone(),
            button_count: dev.button_count,
            axis_count: dev.axis_count,
            pressed_buttons,
            axes,
            pov_hats,
        }
    }

    fn get_or_start_runtime() -> &'static DirectInputRuntime {
        RUNTIME.get_or_init(|| {
            let shared = Arc::new(Mutex::new(SharedState {
                snapshot: NativeInputSnapshot {
                    backend: "directinput".to_string(),
                    devices: Vec::new(),
                },
                latched_buttons: Vec::new(),
                init_error: None,
            }));
            let (refresh_tx, refresh_rx) =
                mpsc::channel::<mpsc::Sender<Result<usize, String>>>();
            let (ready_tx, ready_rx) = mpsc::channel::<()>();

            let shared_bg = Arc::clone(&shared);
            thread::Builder::new()
                .name("sc-directinput-poller".to_string())
                .spawn(move || unsafe {
                    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);

                    let di = match create_direct_input() {
                        Ok(d) => d,
                        Err(err) => {
                            if let Ok(mut guard) = shared_bg.lock() {
                                guard.init_error = Some(err);
                            }
                            let _ = ready_tx.send(());
                            return;
                        }
                    };

                    let mut open_devices = match enumerate_open_devices(&di) {
                        Ok(devs) => devs,
                        Err(err) => {
                            if let Ok(mut guard) = shared_bg.lock() {
                                guard.init_error = Some(err);
                            }
                            Vec::new()
                        }
                    };

                    // Populate initial snapshot before signaling ready
                    {
                        let initial_devices: Vec<NativeGamepadDevice> =
                            open_devices.iter().map(|d| poll_device_state(d)).collect();
                        if let Ok(mut guard) = shared_bg.lock() {
                            guard.latched_buttons = vec![HashSet::new(); initial_devices.len()];
                            guard.snapshot.devices = initial_devices;
                        }
                    }
                    let _ = ready_tx.send(());

                    // 120Hz background polling loop (captures ~20ms Virpil rotary encoder clicks)
                    loop {
                        while let Ok(reply_tx) = refresh_rx.try_recv() {
                            match enumerate_open_devices(&di) {
                                Ok(devs) => {
                                    open_devices = devs;
                                    let count = open_devices.len();
                                    let polled: Vec<NativeGamepadDevice> =
                                        open_devices.iter().map(|d| poll_device_state(d)).collect();
                                    if let Ok(mut guard) = shared_bg.lock() {
                                        guard.init_error = None;
                                        guard.latched_buttons = vec![HashSet::new(); count];
                                        guard.snapshot.devices = polled;
                                    }
                                    let _ = reply_tx.send(Ok(count));
                                }
                                Err(err) => {
                                    let _ = reply_tx.send(Err(err));
                                }
                            }
                        }

                        if !open_devices.is_empty() {
                            let polled: Vec<NativeGamepadDevice> =
                                open_devices.iter().map(|d| poll_device_state(d)).collect();
                            if let Ok(mut guard) = shared_bg.lock() {
                                if guard.latched_buttons.len() != polled.len() {
                                    guard.latched_buttons = vec![HashSet::new(); polled.len()];
                                }
                                for (i, dev) in polled.iter().enumerate() {
                                    for &btn in &dev.pressed_buttons {
                                        guard.latched_buttons[i].insert(btn);
                                    }
                                }
                                guard.snapshot.devices = polled;
                            }
                        }

                        thread::sleep(Duration::from_millis(8));
                    }
                })
                .expect("failed to spawn DirectInput background polling thread");

            let _ = ready_rx.recv_timeout(Duration::from_secs(3));
            DirectInputRuntime {
                shared,
                refresh_tx: Mutex::new(refresh_tx),
            }
        })
    }

    pub fn poll_snapshot() -> Result<NativeInputSnapshot, String> {
        let rt = get_or_start_runtime();
        let mut guard = rt
            .shared
            .lock()
            .map_err(|_| "DirectInput state lock poisoned".to_string())?;

        if let Some(ref err) = guard.init_error {
            return Err(err.clone());
        }

        let mut snapshot = guard.snapshot.clone();
        for (i, dev) in snapshot.devices.iter_mut().enumerate() {
            if let Some(latched) = guard.latched_buttons.get_mut(i) {
                if !latched.is_empty() {
                    for btn in latched.drain() {
                        if !dev.pressed_buttons.contains(&btn) {
                            dev.pressed_buttons.push(btn);
                        }
                    }
                    dev.pressed_buttons.sort_unstable();
                }
            }
        }
        Ok(snapshot)
    }

    pub fn refresh_devices() -> Result<usize, String> {
        let rt = get_or_start_runtime();
        let (reply_tx, reply_rx) = mpsc::channel();
        {
            let tx = rt
                .refresh_tx
                .lock()
                .map_err(|_| "DirectInput refresh channel lock poisoned".to_string())?;
            tx.send(reply_tx)
                .map_err(|_| "DirectInput background thread is not running".to_string())?;
        }
        reply_rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|_| "Timed out waiting for DirectInput device refresh".to_string())?
    }
}

#[cfg(not(target_os = "windows"))]
mod platform {
    use super::NativeInputSnapshot;

    pub fn poll_snapshot() -> Result<NativeInputSnapshot, String> {
        Err("Native DirectInput is only available on Windows.".to_string())
    }

    pub fn refresh_devices() -> Result<usize, String> {
        Err("Native DirectInput is only available on Windows.".to_string())
    }
}

#[tauri::command]
pub fn poll_native_directinput() -> Result<NativeInputSnapshot, String> {
    platform::poll_snapshot()
}

#[tauri::command]
pub fn refresh_native_directinput() -> Result<usize, String> {
    platform::refresh_devices()
}
