// Runtime-tunable parameter registry for the autotune pipeline
// (autotune_design/02-parameter-registry.md). Leaf package: physics/shots/ai
// read it; it imports nothing. Ten fields carry autotuned values (marked
// `// autotuned (was X)` below) from the 200-trial study, trial 29; every
// other default equals the original source literal. See
// autotune_design/06-apply-back-and-verification.md.
//
// cpu_p flags that side P is AI-driven (CPU-vs-CPU mode); it is set by
// setCpuMode, never by set_param, and reset_params does not touch it.

///|
pub(all) struct Tuning {
  // ball physics
  mut aero_cd : Double
  mut aero_cl_max : Double
  mut aero_spin_decay_tau : Double
  mut bounce_v_ref : Double
  mut bounce_slope : Double
  mut bounce_min_frac : Double
  mut spin_bounce_vertical : Double
  // stat -> physics mappings
  mut flat_speed_base : Double
  mut flat_speed_slope : Double
  mut topspin_rpm_base : Double
  mut topspin_rpm_slope : Double
  mut slice_rpm_base : Double
  mut slice_rpm_slope : Double
  mut err_mul_hi : Double // error multiplier at ctl=0
  mut err_mul_slope : Double // reduction at ctl=100 (value there = hi - slope)
  mut run_speed_scale : Double
  mut run_accel_scale : Double
  mut reach_scale : Double
  mut ball_speed_scale : Double // uniform launch-speed multiplier, all shot types
  // stroke model
  mut stroke_err_x : Double
  mut stroke_err_z : Double
  mut stroke_err_spin : Double
  mut stroke_err_speed : Double
  mut err_quality_gain : Double
  mut mishit_q_max : Double
  mut mishit_prob : Double
  mut q_speed_floor : Double
  mut shallow_speed_mid : Double
  mut shallow_speed_net : Double
  mut jam_threshold : Double
  mut jam_scale : Double
  mut aim_deep_margin : Double
  mut aim_safe_depth : Double
  mut aim_short_depth : Double
  mut aim_side_safe_margin : Double
  mut aim_corner_margin : Double
  mut aim_corner_deep_margin : Double
  mut aim_corner_short_depth : Double
  mut aim_human_side_margin : Double
  mut aim_human_safe_depth : Double
  mut aim_human_corner_deep_margin : Double
  mut aim_human_deep_margin : Double
  mut volley_speed_mul : Double
  mut volley_backspin_rpm : Double
  mut volley_net_margin : Double
  mut walls : Double
  mut dives : Double
  mut dive_longest : Double
  mut dive_quality : Double
  mut dive_down : Double
  mut lob_height : Double
  mut lob_height_charge : Double
  mut lob_height_poor : Double
  mut lob_depth_charge : Double
  mut lob_depth_poor : Double
  mut slice_reach_extra : Double
  mut slice_forgive : Double
  mut smash_reach_extra : Double
  mut volley_low_h : Double
  mut volley_low_loss : Double
  mut aim_short_speed_drop : Double
  mut serve_deep_inset : Double
  mut serve_safe_inset : Double
  mut serve_short_inset : Double
  // serve model
  mut serve_err_x : Double
  mut serve_err_z : Double
  mut serve_err_speed : Double
  mut serve_speed_min : Double
  mut serve_speed_max : Double
  mut serve_stat_base : Double
  mut serve_stat_slope : Double
  mut serve_slice_back : Double
  mut serve_slice_margin : Double
  mut serve_slice_side : Double
  mut serve_slice_roll : Double
  mut serve_sweet_lo : Double
  mut serve_sweet_hi : Double // full-accuracy band = [lo, hi]; hi < 1.0
  // AI skill scales (uniform across difficulty presets)
  mut ai_pos_err_scale : Double
  mut ai_jitter_scale : Double
  mut ai_react_scale : Double
  mut ai_choice_noise_scale : Double
  mut ai_tactical_scale : Double
  // per-shot-type shot_def (speed multiplier + launch-angle band, degrees)
  mut flat_speed_mul : Double
  mut flat_forgive : Double // share of an off-centre flat drive's quality loss waived
  mut topspin_speed_mul : Double
  mut slice_speed_mul : Double
  mut flat_theta_max : Double
  mut topspin_theta_min : Double
  mut topspin_theta_max : Double
  // solver net-clearance margins (drive = flat, control = spin shots)
  mut net_margin_drive : Double
  mut net_margin_control : Double
  // mode flag (not a tunable)
  mut cpu_p : Bool
  // Per-side shot policy for CPU-vs-CPU balance studies (not tunables; set via
  // set_match_policy, left alone by reset_params). force_type: 0=none / 1=flat /
  // 2=topspin / 3=slice. first_server: 0=P / 1=C.
  mut force_type_p : Int
  mut force_type_c : Int
  mut return_slice : Bool
  mut first_server : Int
}

///|
fn defaults() -> Tuning {
  {
    aero_cd: 0.31089216457460167, // autotuned deep-bounce study @0.85 (was 0.45310567212718433)
    aero_cl_max: 0.3571037650734606, // autotuned deep-bounce study @0.85 (was 0.33451858546304547)
    aero_spin_decay_tau: 7.443152373112438, // autotuned deep-bounce study @0.85 (was 7.366882600513013)
    bounce_v_ref: 7.663922610666696, // autotuned topspin study (was 8.592068172949306)
    bounce_slope: 0.014631407032846796, // autotuned topspin study (was 0.015001942533694603)
    bounce_min_frac: 0.6476881754507375, // autotuned topspin study (was 0.6168453650051086)
    spin_bounce_vertical: 0.006281862645094116, // -10% topspin kick (was 0.006979847383437907)
    flat_speed_base: 18.0,
    flat_speed_slope: 7.0,
    topspin_rpm_base: 1863.0891274701878, // autotuned deep-bounce study @0.85 (was 2480.2718697744863)
    topspin_rpm_slope: 2100.686854336542, // autotuned deep-bounce study @0.85 (was 2173.084200705)
    slice_rpm_base: 1500.0,
    slice_rpm_slope: 1800.0,
    err_mul_hi: 2.1918957106234385, // autotuned (was 1.6)
    err_mul_slope: 1.1997643420980673, // autotuned (was 1.2)
    run_speed_scale: 0.85898525813906175, // 0.9x movement (was autotuned 0.9544280645989575)
    run_accel_scale: 1.0,
    reach_scale: 1.0,
    ball_speed_scale: 0.85, // 0.85x ball speed, all shot types
    stroke_err_x: 0.584114629431531, // autotuned (was 0.30)
    stroke_err_z: 1.181082565719928, // autotuned (was 0.55)
    stroke_err_spin: 0.06,
    stroke_err_speed: 0.03,
    err_quality_gain: 3.4954172043571705, // autotuned (was 2.2)
    mishit_q_max: 0.3,
    mishit_prob: 0.26072720125734405, // autotuned (was 0.35)
    q_speed_floor: 0.65,
    shallow_speed_mid: 1.20, // stroke speed mul at the service line
    shallow_speed_net: 1.70, // stroke speed mul at the net (put-away pace)
    jam_threshold: 26.0,
    jam_scale: 14.0,
    // discrete 9-target aiming (design_docs/ball-control-and-aiming.md)
    aim_deep_margin: 0.90, // up-row depth = half_len - margin
    aim_safe_depth: 9.20, // none/left/right row depth
    aim_short_depth: 3.20, // down-row depth
    aim_side_safe_margin: 0.80, // side cells x = half_width - margin
    aim_corner_margin: 0.75, // corner cells x = half_width - margin (looser)
    aim_corner_deep_margin: 2.05, // up-corner depth = half_len - margin (less deep)
    aim_corner_short_depth: 4.60, // down-corner depth (deeper than the straight short row)
    // the human aims further inside the lines than the CPU does
    aim_human_side_margin: 1.6, // side and corner cells x = half_width - margin
    aim_human_safe_depth: 8.6, // none/left/right row depth
    aim_human_corner_deep_margin: 2.7, // up-corner depth = half_len - margin
    aim_human_deep_margin: 1.9, // up-row depth = half_len - margin
    volley_speed_mul: 0.9, // punch volley pace, share of a flat drive
    volley_backspin_rpm: 2000.0, // punch volley backspin at clean contact (slice: x1.4)
    volley_net_margin: 0.12, // punch volley clearance over the net (m)
    walls: 1.0, // 0 = no walls, no ball flying on after a fault, no skipping (for comparisons)
    dives: 3.0, // who may dive: 0 nobody (as before), 1 the human, 2 the CPU, 3 both
    dive_longest: 3.6, // the furthest the body flies to the ball (m)
    dive_quality: 0.35, // of the shot at best
    dive_down: 1.2, // on the ground after the contact (s)
    lob_height: 5.0, // m a clean lob of the human goes up without a charge
    lob_height_charge: 3.0, // m a full charge adds to it
    lob_height_poor: 3.2, // m it goes up when it is badly met
    lob_depth_charge: 1.4, // m a full charge lands it deeper
    lob_depth_poor: 5.5, // m from the net where a badly met one lands
    slice_reach_extra: 0.35, // added to the human's reach for a slice (m)
    slice_forgive: 0.5, // share of the human's quality loss a slice waives
    smash_reach_extra: 0.6, // added to the human's reach, sideways and up, for a smash (m)
    volley_low_h: 0.75, // a ball off a volley met below this height (m) is awkward
    volley_low_loss: 0.5, // share of quality lost on it 0.5 m further down (half with assist)
    aim_short_speed_drop: 0.28, // max flat-drive speed cut at the shortest depth
    serve_deep_inset: 0.35, // up-row inset from the service line
    serve_safe_inset: 1.20, // none-row inset
    serve_short_inset: 2.30, // down-row inset
    serve_err_x: 0.30,
    serve_err_z: 0.35,
    serve_err_speed: 0.025,
    serve_speed_min: 27.0, // 0.9x serve pace (was 30.0)
    serve_speed_max: 48.6, // 0.9x serve pace (was 54.0)
    serve_stat_base: 0.82,
    serve_stat_slope: 0.36,
    serve_slice_back: 800.0, // rpm of backspin on a slice serve: keeps it low
    serve_slice_margin: 0.15, // m of extra room over the net for a slice serve
    serve_slice_side: 3500.0, // rpm about the vertical axis: bends the flight
    serve_slice_roll: 2200.0, // rpm about the line of flight: bends the bounce
    serve_sweet_lo: 0.70,
    serve_sweet_hi: 0.88,
    ai_pos_err_scale: 1.1599322463928479, // autotuned (was 1.0)
    ai_jitter_scale: 1.0,
    ai_react_scale: 1.5176944481154784, // autotuned (was 1.0)
    ai_choice_noise_scale: 1.0,
    ai_tactical_scale: 1.0,
    flat_speed_mul: 1.45, // flat groundstroke pace; picked against topspin (tasks/todo.md)
    flat_forgive: 0.65,
    topspin_speed_mul: 0.9706625367679675, // autotuned deep-bounce study @0.85 (was 0.802574641649022)
    slice_speed_mul: 0.8708850727690064, // autotuned deep-bounce study @0.85 (was 0.8456295860318103)
    flat_theta_max: 15.322430782113093, // autotuned deep-bounce study @0.85 (was 17.797177880906574)
    topspin_theta_min: 10.879682944439548, // autotuned deep-bounce study @0.85 (was 12.844926980930687)
    topspin_theta_max: 27.82677728073671, // autotuned deep-bounce study @0.85 (was 27.794344855666537)
    net_margin_drive: 0.05089422918478888, // autotuned topspin study (was 0.16760682648027334)
    net_margin_control: 0.19700713906237843, // autotuned topspin study (was 0.27530100490744747)
    cpu_p: false,
    force_type_p: 0,
    force_type_c: 0,
    return_slice: false,
    first_server: 0,
  }
}

///|
pub let t : Tuning = defaults()

///|
pub fn cpu_p_active() -> Bool {
  t.cpu_p
}

///|
pub fn set_cpu_p(on : Bool) -> Unit {
  t.cpu_p = on
}

///|
// Per-side shot policy for CPU-vs-CPU balance studies. Like cpu_p, this is mode
// state (not a tunable) and reset_params leaves it alone. force_type: 0=none /
// 1=flat / 2=topspin / 3=slice; first_server: 0=P / 1=C.
pub fn set_match_policy(
  force_p : Int,
  force_c : Int,
  return_slice : Bool,
  first_server : Int,
) -> Unit {
  t.force_type_p = force_p
  t.force_type_c = force_c
  t.return_slice = return_slice
  t.first_server = first_server
}

///|
// Restore all tunables to defaults. Deliberately leaves cpu_p alone —
// mode and tunables are orthogonal.
pub fn reset_params() -> Unit {
  let d = defaults()
  t.aero_cd = d.aero_cd
  t.aero_cl_max = d.aero_cl_max
  t.aero_spin_decay_tau = d.aero_spin_decay_tau
  t.bounce_v_ref = d.bounce_v_ref
  t.bounce_slope = d.bounce_slope
  t.bounce_min_frac = d.bounce_min_frac
  t.spin_bounce_vertical = d.spin_bounce_vertical
  t.flat_speed_base = d.flat_speed_base
  t.flat_speed_slope = d.flat_speed_slope
  t.topspin_rpm_base = d.topspin_rpm_base
  t.topspin_rpm_slope = d.topspin_rpm_slope
  t.slice_rpm_base = d.slice_rpm_base
  t.slice_rpm_slope = d.slice_rpm_slope
  t.err_mul_hi = d.err_mul_hi
  t.err_mul_slope = d.err_mul_slope
  t.run_speed_scale = d.run_speed_scale
  t.run_accel_scale = d.run_accel_scale
  t.reach_scale = d.reach_scale
  t.ball_speed_scale = d.ball_speed_scale
  t.stroke_err_x = d.stroke_err_x
  t.stroke_err_z = d.stroke_err_z
  t.stroke_err_spin = d.stroke_err_spin
  t.stroke_err_speed = d.stroke_err_speed
  t.err_quality_gain = d.err_quality_gain
  t.mishit_q_max = d.mishit_q_max
  t.mishit_prob = d.mishit_prob
  t.q_speed_floor = d.q_speed_floor
  t.shallow_speed_mid = d.shallow_speed_mid
  t.shallow_speed_net = d.shallow_speed_net
  t.jam_threshold = d.jam_threshold
  t.jam_scale = d.jam_scale
  t.aim_deep_margin = d.aim_deep_margin
  t.aim_safe_depth = d.aim_safe_depth
  t.aim_short_depth = d.aim_short_depth
  t.aim_side_safe_margin = d.aim_side_safe_margin
  t.aim_corner_margin = d.aim_corner_margin
  t.aim_corner_deep_margin = d.aim_corner_deep_margin
  t.aim_corner_short_depth = d.aim_corner_short_depth
  t.aim_human_side_margin = d.aim_human_side_margin
  t.aim_human_safe_depth = d.aim_human_safe_depth
  t.aim_human_corner_deep_margin = d.aim_human_corner_deep_margin
  t.aim_human_deep_margin = d.aim_human_deep_margin
  t.volley_speed_mul = d.volley_speed_mul
  t.volley_backspin_rpm = d.volley_backspin_rpm
  t.volley_net_margin = d.volley_net_margin
  t.walls = d.walls
  t.dives = d.dives
  t.dive_longest = d.dive_longest
  t.dive_quality = d.dive_quality
  t.dive_down = d.dive_down
  t.lob_height = d.lob_height
  t.lob_height_charge = d.lob_height_charge
  t.lob_height_poor = d.lob_height_poor
  t.lob_depth_charge = d.lob_depth_charge
  t.lob_depth_poor = d.lob_depth_poor
  t.slice_reach_extra = d.slice_reach_extra
  t.slice_forgive = d.slice_forgive
  t.smash_reach_extra = d.smash_reach_extra
  t.volley_low_h = d.volley_low_h
  t.volley_low_loss = d.volley_low_loss
  t.aim_short_speed_drop = d.aim_short_speed_drop
  t.serve_deep_inset = d.serve_deep_inset
  t.serve_safe_inset = d.serve_safe_inset
  t.serve_short_inset = d.serve_short_inset
  t.serve_err_x = d.serve_err_x
  t.serve_err_z = d.serve_err_z
  t.serve_err_speed = d.serve_err_speed
  t.serve_speed_min = d.serve_speed_min
  t.serve_speed_max = d.serve_speed_max
  t.serve_stat_base = d.serve_stat_base
  t.serve_stat_slope = d.serve_stat_slope
  t.serve_slice_back = d.serve_slice_back
  t.serve_slice_margin = d.serve_slice_margin
  t.serve_slice_side = d.serve_slice_side
  t.serve_slice_roll = d.serve_slice_roll
  t.serve_sweet_lo = d.serve_sweet_lo
  t.serve_sweet_hi = d.serve_sweet_hi
  t.ai_pos_err_scale = d.ai_pos_err_scale
  t.ai_jitter_scale = d.ai_jitter_scale
  t.ai_react_scale = d.ai_react_scale
  t.ai_choice_noise_scale = d.ai_choice_noise_scale
  t.ai_tactical_scale = d.ai_tactical_scale
  t.flat_speed_mul = d.flat_speed_mul
  t.flat_forgive = d.flat_forgive
  t.topspin_speed_mul = d.topspin_speed_mul
  t.slice_speed_mul = d.slice_speed_mul
  t.flat_theta_max = d.flat_theta_max
  t.topspin_theta_min = d.topspin_theta_min
  t.topspin_theta_max = d.topspin_theta_max
  t.net_margin_drive = d.net_margin_drive
  t.net_margin_control = d.net_margin_control
}

///|
// Set one tunable by registry name. Returns false for unknown names.
pub fn set_param(name : String, v : Double) -> Bool {
  match name {
    "aero_cd" => t.aero_cd = v
    "aero_cl_max" => t.aero_cl_max = v
    "aero_spin_decay_tau" => t.aero_spin_decay_tau = v
    "bounce_v_ref" => t.bounce_v_ref = v
    "bounce_slope" => t.bounce_slope = v
    "bounce_min_frac" => t.bounce_min_frac = v
    "spin_bounce_vertical" => t.spin_bounce_vertical = v
    "flat_speed_base" => t.flat_speed_base = v
    "flat_speed_slope" => t.flat_speed_slope = v
    "topspin_rpm_base" => t.topspin_rpm_base = v
    "topspin_rpm_slope" => t.topspin_rpm_slope = v
    "slice_rpm_base" => t.slice_rpm_base = v
    "slice_rpm_slope" => t.slice_rpm_slope = v
    "err_mul_hi" => t.err_mul_hi = v
    "err_mul_slope" => t.err_mul_slope = v
    "run_speed_scale" => t.run_speed_scale = v
    "run_accel_scale" => t.run_accel_scale = v
    "reach_scale" => t.reach_scale = v
    "ball_speed_scale" => t.ball_speed_scale = v
    "stroke_err_x" => t.stroke_err_x = v
    "stroke_err_z" => t.stroke_err_z = v
    "stroke_err_spin" => t.stroke_err_spin = v
    "stroke_err_speed" => t.stroke_err_speed = v
    "err_quality_gain" => t.err_quality_gain = v
    "mishit_q_max" => t.mishit_q_max = v
    "mishit_prob" => t.mishit_prob = v
    "q_speed_floor" => t.q_speed_floor = v
    "shallow_speed_mid" => t.shallow_speed_mid = v
    "shallow_speed_net" => t.shallow_speed_net = v
    "jam_threshold" => t.jam_threshold = v
    "jam_scale" => t.jam_scale = v
    "aim_deep_margin" => t.aim_deep_margin = v
    "aim_safe_depth" => t.aim_safe_depth = v
    "aim_short_depth" => t.aim_short_depth = v
    "aim_side_safe_margin" => t.aim_side_safe_margin = v
    "aim_corner_margin" => t.aim_corner_margin = v
    "aim_corner_deep_margin" => t.aim_corner_deep_margin = v
    "aim_corner_short_depth" => t.aim_corner_short_depth = v
    "aim_human_side_margin" => t.aim_human_side_margin = v
    "aim_human_safe_depth" => t.aim_human_safe_depth = v
    "aim_human_corner_deep_margin" => t.aim_human_corner_deep_margin = v
    "aim_human_deep_margin" => t.aim_human_deep_margin = v
    "volley_speed_mul" => t.volley_speed_mul = v
    "volley_backspin_rpm" => t.volley_backspin_rpm = v
    "volley_net_margin" => t.volley_net_margin = v
    "walls" => t.walls = v
    "dives" => t.dives = v
    "dive_longest" => t.dive_longest = v
    "dive_quality" => t.dive_quality = v
    "dive_down" => t.dive_down = v
    "lob_height" => t.lob_height = v
    "lob_height_charge" => t.lob_height_charge = v
    "lob_height_poor" => t.lob_height_poor = v
    "lob_depth_charge" => t.lob_depth_charge = v
    "lob_depth_poor" => t.lob_depth_poor = v
    "slice_reach_extra" => t.slice_reach_extra = v
    "slice_forgive" => t.slice_forgive = v
    "smash_reach_extra" => t.smash_reach_extra = v
    "volley_low_h" => t.volley_low_h = v
    "volley_low_loss" => t.volley_low_loss = v
    "aim_short_speed_drop" => t.aim_short_speed_drop = v
    "serve_deep_inset" => t.serve_deep_inset = v
    "serve_safe_inset" => t.serve_safe_inset = v
    "serve_short_inset" => t.serve_short_inset = v
    "serve_err_x" => t.serve_err_x = v
    "serve_err_z" => t.serve_err_z = v
    "serve_err_speed" => t.serve_err_speed = v
    "serve_speed_min" => t.serve_speed_min = v
    "serve_speed_max" => t.serve_speed_max = v
    "serve_stat_base" => t.serve_stat_base = v
    "serve_stat_slope" => t.serve_stat_slope = v
    "serve_slice_back" => t.serve_slice_back = v
    "serve_slice_margin" => t.serve_slice_margin = v
    "serve_slice_side" => t.serve_slice_side = v
    "serve_slice_roll" => t.serve_slice_roll = v
    "serve_sweet_lo" => t.serve_sweet_lo = v
    "serve_sweet_hi" => t.serve_sweet_hi = v
    "ai_pos_err_scale" => t.ai_pos_err_scale = v
    "ai_jitter_scale" => t.ai_jitter_scale = v
    "ai_react_scale" => t.ai_react_scale = v
    "ai_choice_noise_scale" => t.ai_choice_noise_scale = v
    "ai_tactical_scale" => t.ai_tactical_scale = v
    "flat_speed_mul" => t.flat_speed_mul = v
    "flat_forgive" => t.flat_forgive = v
    "topspin_speed_mul" => t.topspin_speed_mul = v
    "slice_speed_mul" => t.slice_speed_mul = v
    "flat_theta_max" => t.flat_theta_max = v
    "topspin_theta_min" => t.topspin_theta_min = v
    "topspin_theta_max" => t.topspin_theta_max = v
    "net_margin_drive" => t.net_margin_drive = v
    "net_margin_control" => t.net_margin_control = v
    _ => return false
  }
  true
}

///|
// Read one tunable by registry name; NaN for unknown names.
pub fn get_param(name : String) -> Double {
  match name {
    "aero_cd" => t.aero_cd
    "aero_cl_max" => t.aero_cl_max
    "aero_spin_decay_tau" => t.aero_spin_decay_tau
    "bounce_v_ref" => t.bounce_v_ref
    "bounce_slope" => t.bounce_slope
    "bounce_min_frac" => t.bounce_min_frac
    "spin_bounce_vertical" => t.spin_bounce_vertical
    "flat_speed_base" => t.flat_speed_base
    "flat_speed_slope" => t.flat_speed_slope
    "topspin_rpm_base" => t.topspin_rpm_base
    "topspin_rpm_slope" => t.topspin_rpm_slope
    "slice_rpm_base" => t.slice_rpm_base
    "slice_rpm_slope" => t.slice_rpm_slope
    "err_mul_hi" => t.err_mul_hi
    "err_mul_slope" => t.err_mul_slope
    "run_speed_scale" => t.run_speed_scale
    "run_accel_scale" => t.run_accel_scale
    "reach_scale" => t.reach_scale
    "ball_speed_scale" => t.ball_speed_scale
    "stroke_err_x" => t.stroke_err_x
    "stroke_err_z" => t.stroke_err_z
    "stroke_err_spin" => t.stroke_err_spin
    "stroke_err_speed" => t.stroke_err_speed
    "err_quality_gain" => t.err_quality_gain
    "mishit_q_max" => t.mishit_q_max
    "mishit_prob" => t.mishit_prob
    "q_speed_floor" => t.q_speed_floor
    "shallow_speed_mid" => t.shallow_speed_mid
    "shallow_speed_net" => t.shallow_speed_net
    "jam_threshold" => t.jam_threshold
    "jam_scale" => t.jam_scale
    "aim_deep_margin" => t.aim_deep_margin
    "aim_safe_depth" => t.aim_safe_depth
    "aim_short_depth" => t.aim_short_depth
    "aim_side_safe_margin" => t.aim_side_safe_margin
    "aim_corner_margin" => t.aim_corner_margin
    "aim_corner_deep_margin" => t.aim_corner_deep_margin
    "aim_corner_short_depth" => t.aim_corner_short_depth
    "aim_human_side_margin" => t.aim_human_side_margin
    "aim_human_safe_depth" => t.aim_human_safe_depth
    "aim_human_corner_deep_margin" => t.aim_human_corner_deep_margin
    "aim_human_deep_margin" => t.aim_human_deep_margin
    "volley_speed_mul" => t.volley_speed_mul
    "volley_backspin_rpm" => t.volley_backspin_rpm
    "volley_net_margin" => t.volley_net_margin
    "walls" => t.walls
    "dives" => t.dives
    "dive_longest" => t.dive_longest
    "dive_quality" => t.dive_quality
    "dive_down" => t.dive_down
    "lob_height" => t.lob_height
    "lob_height_charge" => t.lob_height_charge
    "lob_height_poor" => t.lob_height_poor
    "lob_depth_charge" => t.lob_depth_charge
    "lob_depth_poor" => t.lob_depth_poor
    "slice_reach_extra" => t.slice_reach_extra
    "slice_forgive" => t.slice_forgive
    "smash_reach_extra" => t.smash_reach_extra
    "volley_low_h" => t.volley_low_h
    "volley_low_loss" => t.volley_low_loss
    "aim_short_speed_drop" => t.aim_short_speed_drop
    "serve_deep_inset" => t.serve_deep_inset
    "serve_safe_inset" => t.serve_safe_inset
    "serve_short_inset" => t.serve_short_inset
    "serve_err_x" => t.serve_err_x
    "serve_err_z" => t.serve_err_z
    "serve_err_speed" => t.serve_err_speed
    "serve_speed_min" => t.serve_speed_min
    "serve_speed_max" => t.serve_speed_max
    "serve_stat_base" => t.serve_stat_base
    "serve_stat_slope" => t.serve_stat_slope
    "serve_slice_back" => t.serve_slice_back
    "serve_slice_margin" => t.serve_slice_margin
    "serve_slice_side" => t.serve_slice_side
    "serve_slice_roll" => t.serve_slice_roll
    "serve_sweet_lo" => t.serve_sweet_lo
    "serve_sweet_hi" => t.serve_sweet_hi
    "ai_pos_err_scale" => t.ai_pos_err_scale
    "ai_jitter_scale" => t.ai_jitter_scale
    "ai_react_scale" => t.ai_react_scale
    "ai_choice_noise_scale" => t.ai_choice_noise_scale
    "ai_tactical_scale" => t.ai_tactical_scale
    "flat_speed_mul" => t.flat_speed_mul
    "flat_forgive" => t.flat_forgive
    "topspin_speed_mul" => t.topspin_speed_mul
    "slice_speed_mul" => t.slice_speed_mul
    "flat_theta_max" => t.flat_theta_max
    "topspin_theta_min" => t.topspin_theta_min
    "topspin_theta_max" => t.topspin_theta_max
    "net_margin_drive" => t.net_margin_drive
    "net_margin_control" => t.net_margin_control
    _ => @double.not_a_number
  }
}
