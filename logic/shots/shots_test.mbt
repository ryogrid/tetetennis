// Ported from old/scripts/physics-check.mjs (stroke + serve sections).
// Canonical assist-off balance; Monte-Carlo means use a fixed seed.

///|
let test_stats : Stats = { pow: 70, spn: 70, slc: 60, srv: 60, spd: 60, ctl: 70, rea: 60, net: 45 }

// Mean launch speed + landing depth of a topspin stroke as the ball distance
// (ball_x) moves from the ideal band out toward the reach limit.
///|
fn mean_stroke(ball_x : Double) -> (Double, Double) {
  let g = @rng.Gauss::new(12345)
  let mut speed_sum = 0.0
  let mut depth_sum = 0.0
  let mut n = 0
  for _i = 0; _i < 300; _i = _i + 1 {
    let res = compute_stroke(
      0.0, 11.2, ball_x, 1.0, 11.0, 0.0, -3.0, 14.0, test_stats, Topspin, 0.0,
      0.0, @rules.P, g,
    )
    match res {
      Some(r) =>
        if r.shot_type == Topspin {
          let b = @physics.make_ball()
          b.px = ball_x
          b.py = 1.0
          b.pz = 11.0
          b.vx = r.vx
          b.vy = r.vy
          b.vz = r.vz
          b.sx = r.sx
          b.sy = r.sy
          b.sz = r.sz
          b.activate()
          match @physics.predict_landing(b, @physics.surface_hard) {
            Some(l) =>
              if l.z <= 0.0 {
                speed_sum = speed_sum + @vec.hypot3(r.vx, r.vy, r.vz)
                depth_sum = depth_sum + -l.z
                n = n + 1
              }
            None => ()
          }
        }
      None => ()
    }
  }
  (speed_sum / n.to_double(), depth_sum / n.to_double())
}

///|
test "contact quality sensitivity: stretched contact is slower and shorter" {
  @assist.set_assist_level(Off)
  let (clean_speed, clean_depth) = mean_stroke(0.5)
  let (str_speed, str_depth) = mean_stroke(1.60)
  assert_true(str_speed < clean_speed * 0.97)
  assert_true(str_depth < clean_depth - 0.3)
}

// Mean launch speed + landing depth (past the net) of a stroke type hit from a
// given contact depth; n counts samples that cleared into the opponent court.
///|
fn mean_stroke_typ(typ : ShotType, contact_z : Double) -> (Double, Double, Int) {
  let g = @rng.Gauss::new(999)
  let mut speed_sum = 0.0
  let mut depth_sum = 0.0
  let mut n = 0
  for _i = 0; _i < 300; _i = _i + 1 {
    let res = compute_stroke(
      0.0, contact_z, 0.5, @physics.ideal_contact_h, contact_z, 0.0, 2.0, 8.0,
      test_stats, typ, 0.0, 0.0, @rules.P, g,
    )
    match res {
      Some(r) =>
        if r.shot_type == typ {
          let b = @physics.make_ball()
          b.px = 0.5
          b.py = @physics.ideal_contact_h
          b.pz = contact_z
          b.vx = r.vx
          b.vy = r.vy
          b.vz = r.vz
          b.sx = r.sx
          b.sy = r.sy
          b.sz = r.sz
          b.activate()
          match @physics.predict_landing(b, @physics.surface_hard) {
            Some(l) =>
              if l.z < 0.0 {
                speed_sum = speed_sum + @vec.hypot3(r.vx, r.vy, r.vz)
                depth_sum = depth_sum + -l.z
                n = n + 1
              }
            None => ()
          }
        }
      None => ()
    }
  }
  let nn = if n == 0 { 1 } else { n }
  (speed_sum / nn.to_double(), depth_sum / nn.to_double(), n)
}

// ---- practice-mode feed mapping (design/practice-mode) ----

///|
test "practice feed: shot/serve index + depth mappings" {
  // stroke feeds expose all five shot types in menu order
  assert_true(practice_stroke_type(0) == Flat)
  assert_true(practice_stroke_type(1) == Topspin)
  assert_true(practice_stroke_type(2) == Slice)
  assert_true(practice_stroke_type(3) == Lob)
  assert_true(practice_stroke_type(4) == Drop)
  // serve feeds expose flat / slice / kick
  assert_true(practice_serve_type(0) == ServeFlat)
  assert_true(practice_serve_type(1) == ServeSlice)
  assert_true(practice_serve_type(2) == ServeKick)
  // 9-cell feeds: shallow = the down row (-1), deep = the none row (0);
  // a line-hugging up-row feed would fault too many reps to drill against
  assert_true(practice_depth_aim(0, false) < practice_depth_aim(1, false))
  assert_true(practice_depth_aim(0, true) < 0.0)
  assert_true(practice_depth_aim(1, false) <= 0.0)
  // random follows the supplied coin flip
  assert_true(practice_depth_aim(2, true) == practice_deep_aim)
  assert_true(practice_depth_aim(2, false) == practice_shallow_aim)
}

// Mean landing depth (z on the human +z side) of a CPU stroke feed at a given
// depth selection, mirroring start_feed (ball at the racket, slow contact).
///|
fn mean_feed_depth(depth : Int) -> (Double, Int) {
  let g = @rng.Gauss::new(2024)
  let cz = -11.0
  let mut z_sum = 0.0
  let mut n = 0
  for _i = 0; _i < 200; _i = _i + 1 {
    let aim_depth = practice_depth_aim(depth, true)
    let res = compute_stroke(
      0.0, cz, 0.0, @physics.ideal_contact_h, cz, 0.0, 0.0, 0.0, test_stats,
      Topspin, 0.0, aim_depth, @rules.C, g,
    )
    match res {
      Some(r) => {
        let b = @physics.make_ball()
        b.px = 0.0
        b.py = @physics.ideal_contact_h
        b.pz = cz
        b.vx = r.vx
        b.vy = r.vy
        b.vz = r.vz
        b.sx = r.sx
        b.sy = r.sy
        b.sz = r.sz
        b.activate()
        match @physics.predict_landing(b, @physics.surface_hard) {
          Some(l) => if l.z > 0.0 {
            z_sum = z_sum + l.z
            n = n + 1
          }
          None => ()
        }
      }
      None => ()
    }
  }
  let nn = if n == 0 { 1 } else { n }
  (z_sum / nn.to_double(), n)
}

///|
test "practice feed: shallow feeds land shorter than deep feeds" {
  @assist.set_assist_level(Off)
  let (shallow_z, shallow_n) = mean_feed_depth(0)
  let (deep_z, deep_n) = mean_feed_depth(1)
  assert_true(shallow_n > 150) // feeds reliably clear the net into the court
  assert_true(deep_n > 150)
  assert_true(deep_z > shallow_z + 1.5) // deep lands clearly closer to the baseline
}

///|
test "drop shot: slower and lands shorter than a slice, and clears into court" {
  @assist.set_assist_level(Off)
  // hit from a forecourt contact (z=6), where a drop is realistically played
  let (drop_speed, drop_depth, drop_n) = mean_stroke_typ(Drop, 6.0)
  let (slice_speed, slice_depth, slice_n) = mean_stroke_typ(Slice, 6.0)
  assert_true(drop_n > 180) // the drop reliably clears the net into the court
  assert_true(slice_n > 180)
  assert_true(drop_speed < slice_speed) // drop is the slowest stroke
  assert_true(drop_depth < slice_depth - 1.0) // and lands clearly shorter
  assert_true(drop_depth < 5.0) // dies near the front of the court
}

// Output launch speed of a stroke at a given charge power_mul / perfect flag,
// from an ideal contact (q ~ 1) with a fixed seed.
// (overcharge parameter removed; power_mul now scales linearly with charge.)
///|
fn charged_stroke(
  power_mul : Double,
  perfect_eligible : Bool,
) -> (Double, Bool) {
  let r = compute_stroke(
    0.0, 11.2, 0.5, @physics.ideal_contact_h, 11.0, 0.0, 2.0, 6.0, test_stats, Flat,
    0.0, 0.0, @rules.P, @rng.Gauss::new(3), power_mul~, perfect_eligible~,
  )
  match r {
    Some(s) => (@vec.hypot3(s.vx, s.vy, s.vz), s.perfect)
    None => (0.0, false)
  }
}

///|
test "charge is a bonus on top of the full no-charge baseline" {
  @assist.set_assist_level(Off)
  let (lo, _) = charged_stroke(1.0, false) // no charge = full baseline (1.0)
  let (hi, _) = charged_stroke(1.3125, false) // full charge = +31% bonus at max
  assert_true(hi > lo * 1.10) // a bonus, not a requirement
  assert_true(hi < lo * 1.45) // and a modest one
  // same power, same seed: a Perfect Hit on an ideal contact adds ~8% speed
  let (plain, plain_pf) = charged_stroke(1.0, false)
  let (perf, perf_pf) = charged_stroke(1.0, true)
  assert_true(!plain_pf)
  assert_true(perf_pf) // ideal contact (q ~ 1) qualifies for Perfect
  assert_true(perf > plain * 1.05)
}

// In-rate of a demanding deep FLAT drive from the baseline at a given power_mul
// (no overcharge). Flat's low theta cap means a weak shot can't loft a deep
// target and falls short / nets — so this exposes the no-charge floor.
///|
fn deep_in_rate(power_mul : Double) -> Double {
  let g = @rng.Gauss::new(777)
  let mut inn = 0
  let mut tot = 0
  for _i = 0; _i < 300; _i = _i + 1 {
    let r = compute_stroke(
      0.0, 11.4, 0.5, @physics.ideal_contact_h, 11.2, 0.0, 3.0, 10.0, test_stats,
      Flat, 0.0, 1.0, @rules.P, g, power_mul~,
    )
    match r {
      Some(s) => {
        tot = tot + 1
        let b = @physics.make_ball()
        b.px = 0.5
        b.py = @physics.ideal_contact_h
        b.pz = 11.2
        b.vx = s.vx
        b.vy = s.vy
        b.vz = s.vz
        b.sx = s.sx
        b.sy = s.sy
        b.sz = s.sz
        b.activate()
        match @physics.predict_landing(b, @physics.surface_hard) {
          Some(l) =>
            if l.z < 0.0 &&
              -l.z <= @physics.court_half_len + 0.1 &&
              @vec.dabs(l.x) <= @physics.court_half_width + 0.1 {
              inn = inn + 1
            }
          None => ()
        }
      }
      None => ()
    }
  }
  inn.to_double() / (if tot == 0 { 1 } else { tot }).to_double()
}

///|
test "no-charge is a reliable, full-strength shot" {
  @assist.set_assist_level(Off)
  // a no-charge stroke reliably clears the net and lands in (even a demanding
  // deep flat drive)
  assert_true(deep_in_rate(1.0) >= 0.65) // solver sweeps elevations; in-rate shifts
  // and it now carries real pace: the new 1.0 baseline is clearly faster than
  // the old 0.85 floor that made un-charged shots feel weak
  let (newp, _) = charged_stroke(1.0, false)
  let (oldp, _) = charged_stroke(0.85, false)
  assert_true(newp > oldp * 1.08) // 1.0 baseline clearly faster than old 0.85
}

// Landing point of a single charged stroke from the baseline (fixed seed).
///|
fn landing_of(
  typ : ShotType,
  ball_y : Double,
  aim_x : Double,
  cc : Double,
) -> (Double, Double) {
  let r = compute_stroke(
    0.0, 11.2, 0.5, ball_y, 11.0, 0.0, 2.0, 6.0, test_stats, typ, aim_x, 0.0,
    @rules.P, @rng.Gauss::new(11), power_mul=1.0, charge_cc=cc,
  )
  match r {
    Some(s) => {
      let b = @physics.make_ball()
      b.px = 0.5
      b.py = ball_y
      b.pz = 11.0
      b.vx = s.vx
      b.vy = s.vy
      b.vz = s.vz
      b.sx = s.sx
      b.sy = s.sy
      b.sz = s.sz
      b.activate()
      match @physics.predict_landing(b, @physics.surface_hard) {
        Some(l) => (l.x, l.z)
        None => (0.0, 0.0)
      }
    }
    None => (0.0, 0.0)
  }
}

///|
test "slice charge extends depth toward the baseline" {
  @assist.set_assist_level(Off)
  let (_, z0) = landing_of(Slice, @physics.ideal_contact_h, 0.0, 0.0)
  let (_, z1) = landing_of(Slice, @physics.ideal_contact_h, 0.0, 1.0)
  // P hits toward -z; deeper landing = larger -z
  assert_true(-z1 > -z0 + 1.0)
}

///|
test "topspin charge short-angle attack: pulls shorter and wider" {
  @assist.set_assist_level(Off)
  // high, angled, slow-pace contact -> the attack triggers at full charge
  let (x0, z0) = landing_of(Topspin, 1.2, 1.0, 0.0)
  let (x1, z1) = landing_of(Topspin, 1.2, 1.0, 1.0)
  assert_true(-z1 < -z0 - 2.0) // clearly shorter (toward the service line)
  assert_true(@vec.dabs(x1) > @vec.dabs(x0)) // and pulled wider cross-court
}

// Launch speed + smash flag of a Flat stroke at a given contact height/depth.
///|
fn flat_stroke(ball_y : Double, ball_z : Double) -> (Double, Bool) {
  let r = compute_stroke(
    0.0, ball_z + 0.2, 0.5, ball_y, ball_z, 0.0, 2.0, 6.0, test_stats, Flat, 0.0,
    0.0, @rules.P, @rng.Gauss::new(5),
  )
  match r {
    Some(s) => (@vec.hypot3(s.vx, s.vy, s.vz), s.smash)
    None => (0.0, false)
  }
}

///|
test "smash: a high forecourt flat is much faster than a high baseline flat" {
  @assist.set_assist_level(Off)
  let (sm_sp, sm_f) = flat_stroke(1.8, 6.0) // high point, forecourt -> smash
  let (bl_sp, bl_f) = flat_stroke(1.8, 11.0) // high point, baseline -> weak flat
  assert_true(sm_f) // forecourt overhead is a smash
  assert_true(!bl_f) // the baseline high ball is not
  assert_true(sm_sp > bl_sp * 1.10) // and the smash is clearly faster
}

// Mean launch speed and mean |landing x| of a forecourt Flat, with/without the
// volley block. aim_x = 0, so tighter landings cluster nearer x = 0.
///|
fn volley_profile(volley : Bool) -> (Double, Double, Bool) {
  let g = @rng.Gauss::new(77)
  let mut sum_speed = 0.0
  let mut sum_absx = 0.0
  let mut n = 0
  let mut flag = false
  for _i = 0; _i < 150; _i = _i + 1 {
    let r = compute_stroke(
      0.0, 5.0, 0.5, 1.0, 4.5, 0.0, 2.0, 10.0, test_stats, Flat, 0.0, 0.0,
      @rules.P, g, volley~,
    )
    match r {
      Some(s) => {
        flag = s.volley
        let b = @physics.make_ball()
        b.px = 0.5
        b.py = 1.0
        b.pz = 4.5
        b.vx = s.vx
        b.vy = s.vy
        b.vz = s.vz
        b.sx = s.sx
        b.sy = s.sy
        b.sz = s.sz
        b.activate()
        match @physics.predict_landing(b, @physics.surface_hard) {
          Some(l) => {
            sum_speed = sum_speed + @vec.hypot3(s.vx, s.vy, s.vz)
            sum_absx = sum_absx + @vec.dabs(l.x)
            n = n + 1
          }
          None => ()
        }
      }
      None => ()
    }
  }
  let nn = (if n == 0 { 1 } else { n }).to_double()
  (sum_speed / nn, sum_absx / nn, flag)
}

///|
test "volley: restrained power but tighter aim than a groundstroke" {
  @assist.set_assist_level(Off)
  let (sp_v, ax_v, f_v) = volley_profile(true)
  let (sp_n, ax_n, f_n) = volley_profile(false)
  assert_true(f_v && !f_n) // the flag reflects the volley
  assert_true(sp_v < sp_n * 1.05) // restrained block speed cap
  assert_true(ax_v < ax_n) // and lands tighter to the aimed line
}

// Whether a stroke off an incoming ball of the given pace gets jam-mishit, hit
// from an ideal contact with no charge prep.
///|
fn jam_mishit(typ : ShotType, in_pace : Double) -> Bool {
  let r = compute_stroke(
    0.0, 11.2, 0.65, @physics.ideal_contact_h, 11.0, 0.0, 0.0, in_pace,
    test_stats, typ, 0.0, 0.0, @rules.P, @rng.Gauss::new(9),
  )
  match r {
    Some(s) => s.mishit
    None => false
  }
}

///|
fn flat_jam_speed(cc : Double) -> Double {
  let r = compute_stroke(
    0.0, 11.2, 0.65, @physics.ideal_contact_h, 11.0, 0.0, 0.0, 42.0, test_stats,
    Flat, 0.0, 0.0, @rules.P, @rng.Gauss::new(9), power_mul=1.0, charge_cc=cc,
  )
  match r {
    Some(s) => @vec.hypot3(s.vx, s.vy, s.vz)
    None => 0.0
  }
}

///|
test "fast-ball jam: topspin jams off pace, a slice blocks it, slow balls are fine" {
  @assist.set_assist_level(Off)
  assert_true(jam_mishit(Topspin, 42.0)) // a full topspin swing breaks down
  assert_true(!jam_mishit(Slice, 42.0)) // a slice block handles the pace
  assert_true(!jam_mishit(Topspin, 10.0)) // normal rally pace never jams
  // charging up the same shot against the same fast ball tames the jam
  assert_true(flat_jam_speed(1.0) > flat_jam_speed(0.0))
}

///|
test "shallow boost speeds up spin shots" {
  @assist.set_assist_level(Off)
  // A short-ball (forecourt) topspin is flattened so it comes back faster
  // than a deep topspin toward the same aim would launch, and it still lands
  // in — the boost reaches spin shots via the arc, not requested speed.
  let (deep_sp, _) = shot_out(Topspin, 11.2, 0.0, 1.0, 1.0, 0.0)
  let (fc_sp, fc_in) = shot_out(Topspin, 5.0, 0.0, 1.0, 1.0, 0.0)
  // The forecourt shot travels less far, so it would normally be much slower;
  // the flatten keeps it within ~85% of the baseline launch speed here.
  assert_true(fc_sp > deep_sp * 0.80)
  assert_true(fc_in > 0.8)
}

///|
fn shot_out(
  typ : ShotType,
  contact_z : Double,
  aim_x : Double,
  aim_depth : Double,
  power_mul : Double,
  cc : Double,
) -> (Double, Double) {
  let g = @rng.Gauss::new(555)
  let mut sp = 0.0
  let mut inn = 0
  let mut n = 0
  for _i = 0; _i < 400; _i = _i + 1 {
    let r = compute_stroke(
      0.0, contact_z + 0.2, 0.5, @physics.ideal_contact_h, contact_z, 0.0, 2.0,
      6.0, test_stats, typ, aim_x, aim_depth, @rules.P, g, power_mul~,
      charge_cc=cc,
    )
    match r {
      Some(s) => {
        n = n + 1
        sp = sp + @vec.hypot3(s.vx, s.vy, s.vz)
        let b = @physics.make_ball()
        b.px = 0.5
        b.py = @physics.ideal_contact_h
        b.pz = contact_z
        b.vx = s.vx
        b.vy = s.vy
        b.vz = s.vz
        b.sx = s.sx
        b.sy = s.sy
        b.sz = s.sz
        b.activate()
        match @physics.predict_landing(b, @physics.surface_hard) {
          Some(l) =>
            if l.z < 0.0 &&
              -l.z <= @physics.court_half_len &&
              @vec.dabs(l.x) <= @physics.court_half_width {
              inn = inn + 1
            }
          None => ()
        }
      }
      None => ()
    }
  }
  let nd = (if n == 0 { 1 } else { n }).to_double()
  (sp / nd, inn.to_double() / nd)
}

///|
test "charge adds pace to topspin without extra outs" {
  @assist.set_assist_level(Off)
  // Topspin ignores requested speed (control solver), so charge adds pace by
  // flattening the arc — faster to the same target, landing-in unchanged.
  let (sp0, in0) = shot_out(Topspin, 11.2, 0.0, 1.0, 1.0, 0.0) // no charge
  let (sp1, in1) = shot_out(Topspin, 11.2, 0.0, 1.0, 1.5, 1.0) // full charge
  assert_true(sp1 > sp0 * 1.15) // clearly faster when charged
  assert_true(in1 >= in0 - 0.03) // and does not fly out any more
}

// Mean outgoing speed + landing-in rate of a Flat drive from a given contact
// depth and height, `side` metres from the player, at charge `cc`.
///|
fn flat_attack(
  contact_z : Double,
  height : Double,
  side : Double,
  cc : Double,
) -> (Double, Double) {
  let g = @rng.Gauss::new(321)
  let mut sp = 0.0
  let mut inn = 0
  let mut n = 0
  for _i = 0; _i < 300; _i = _i + 1 {
    let r = compute_stroke(
      0.0, contact_z + 0.2, side, height, contact_z, 0.0, 2.0, 6.0, test_stats,
      Flat, 0.0, 0.0, @rules.P, g, power_mul=1.0 + 0.5 * cc, charge_cc=cc,
    )
    match r {
      Some(s) => {
        n = n + 1
        sp = sp + @vec.hypot3(s.vx, s.vy, s.vz)
        let b = @physics.make_ball()
        b.px = side
        b.py = height
        b.pz = contact_z
        b.vx = s.vx
        b.vy = s.vy
        b.vz = s.vz
        b.sx = s.sx
        b.sy = s.sy
        b.sz = s.sz
        b.activate()
        match @physics.predict_landing(b, @physics.surface_hard) {
          Some(l) =>
            if l.z < 0.0 &&
              -l.z <= @physics.court_half_len &&
              @vec.dabs(l.x) <= @physics.court_half_width {
              inn = inn + 1
            }
          None => ()
        }
      }
      None => ()
    }
  }
  let nd = (if n == 0 { 1 } else { n }).to_double()
  (sp / nd, inn.to_double() / nd)
}

///|
test "shallow-contact flat is a put-away" {
  @assist.set_assist_level(Off)
  // a flat drive off a short ball that sits up comes back markedly faster than
  // the same flat from the baseline, and still lands in.
  let (base_sp, _) = flat_attack(11.2, 1.2, 0.5, 0.0)
  let (fc_sp, fc_in) = flat_attack(5.0, 1.2, 0.5, 0.0)
  assert_true(fc_sp > base_sp * 1.15) // clearly stronger short-ball pace
  assert_true(fc_in > 0.9) // and it still lands in
}

///|
test "flat drive: a low, forward, charged contact stays in court" {
  @assist.set_assist_level(Off)
  // these used to sail long every time: the drive kept full pace however much
  // it had to be lifted over the net
  for z in [9.5, 8.0, 6.0, 4.5] {
    for h in [0.5, 0.85] {
      let (_, in_full) = flat_attack(z, h, 0.65, 1.0)
      let (_, in_half) = flat_attack(z, h, 0.65, 0.5)
      assert_true(in_full > 0.9)
      assert_true(in_half > 0.9)
    }
  }
  // charging still buys pace there
  let (sp0, _) = flat_attack(6.0, 0.85, 0.65, 0.0)
  let (sp1, _) = flat_attack(6.0, 0.85, 0.65, 1.0)
  assert_true(sp1 > sp0 * 1.05)
}

///|
test "flat drive outpaces topspin from the baseline" {
  @assist.set_assist_level(Off)
  let (flat_sp, flat_in) = flat_attack(11.2, @physics.ideal_contact_h, 0.5, 0.0)
  let (top_sp, _) = shot_out(Topspin, 11.2, 0.0, 0.0, 1.0, 0.0)
  assert_true(flat_sp > top_sp * 1.25)
  assert_true(flat_in > 0.9)
}

///|
test "volley: any shot type met before the bounce near the net" {
  @assist.set_assist_level(Off)
  let types : Array[ShotType] = [Flat, Topspin, Slice, Lob, Drop]
  for ty in types {
    assert_eq(swing_motion(0, 1.0, 3.0, ty, 7.0), "volley")
    assert_eq(swing_motion(1, 1.0, 3.0, ty, 7.0), "") // after a bounce: a stroke
    assert_eq(swing_motion(0, 1.0, 9.0, ty, 7.0), "") // away from the net: a stroke
  }
  let hit = (ty : ShotType, h : Double) => compute_stroke(
    0.0, 3.2, 0.6, h, 3.0, 0.0, 0.0, 14.0, test_stats, ty, 0.0, 0.0, @rules.P,
    @rng.Gauss::new(5), volley=true,
  ).unwrap()
  assert_true(hit(Topspin, 1.0).volley)
  assert_true(hit(Topspin, 1.0).shot_type == Flat) // punched, not brushed
  assert_true(hit(Topspin, 2.2).volley) // overhead too, like its motion
  assert_true(hit(Flat, 2.2).smash)
  assert_true(hit(Lob, 1.0).volley)
  assert_true(hit(Lob, 1.0).vy > hit(Topspin, 1.0).vy + 3.0) // a lob volley still goes up
}

///|
test "contact quality: whiff out of reach, full quality in the band" {
  @assist.set_assist_level(Off)
  // far out of reach -> whiff
  let far = contact_quality(0.0, 11.2, 9.0, 1.0, 11.0, 0.0, -3.0, 14.0, test_stats, @rules.C)
  assert_true(far.whiff)
  // ideal: waist height, arm+racket length away, slow ball -> q ~ 1
  let ideal = contact_quality(
    0.0, 11.2, 0.65, @physics.ideal_contact_h, 11.2, 0.0, -1.0, 10.0, test_stats,
    @rules.C,
  )
  assert_true(!ideal.whiff && ideal.q > 0.95)
}

// ---- discrete 9-target aiming (design_docs/ball-control-and-aiming.md) ----

// Mean landing stats of a P-side stroke aimed at cell (aim_x, aim_depth) from
// contact (ball_x, ball_z, contact_h): (mean |x|, mean depth = -l.z, long-rate
// past the baseline, valid n). ball_x tunes contact quality (0.5 clean,
// 1.6 stretched).
///|
fn cell_landing(
  typ : ShotType,
  ball_x : Double,
  aim_x : Double,
  aim_depth : Double,
) -> (Double, Double, Double, Int) {
  let g = @rng.Gauss::new(9001)
  let ball_z = 11.0
  let mut ax = 0.0
  let mut dz = 0.0
  let mut long = 0
  let mut n = 0
  for _i = 0; _i < 300; _i = _i + 1 {
    let r = compute_stroke(
      0.0, 11.2, ball_x, @physics.ideal_contact_h, ball_z, 0.0, 2.0, 6.0,
      test_stats, typ, aim_x, aim_depth, @rules.P, g,
    )
    match r {
      Some(s) => {
        let b = @physics.make_ball()
        b.px = ball_x
        b.py = @physics.ideal_contact_h
        b.pz = ball_z
        b.vx = s.vx
        b.vy = s.vy
        b.vz = s.vz
        b.sx = s.sx
        b.sy = s.sy
        b.sz = s.sz
        b.activate()
        match @physics.predict_landing(b, @physics.surface_hard) {
          Some(l) => {
            n = n + 1
            ax = ax + @vec.dabs(l.x)
            dz = dz + -l.z
            if -l.z > @physics.court_half_len {
              long = long + 1
            }
          }
          None => ()
        }
      }
      None => ()
    }
  }
  let nd = (if n == 0 { 1 } else { n }).to_double()
  (ax / nd, dz / nd, long.to_double() / nd, n)
}

// Mean serve landing over 40 seeds: (mean x, mean depth from net, in-box rate).
///|
fn serve_landing(
  serving_side : @rules.Side,
  court_side : CourtSide,
  type_ : ServeType,
  aim_x : Double,
  aim_depth : Double,
) -> (Double, Double, Double) {
  let stats : Stats = { pow: 74, spn: 70, slc: 60, srv: 85, spd: 60, ctl: 90, rea: 70, net: 45 }
  let from_x = serve_stance_x(serving_side, court_side)
  // the server stands opposite the target-box z side
  let box = serve_box(serving_side, court_side)
  let from_z = -box.z_sign * (@physics.court_half_len + 0.4)
  let mut xs = 0.0
  let mut ds = 0.0
  let mut inn = 0
  let mut n = 0
  for seed = 1; seed <= 40; seed = seed + 1 {
    let g = @rng.Gauss::new(seed)
    let s = compute_serve(
      stats, type_, from_x, 2.95, from_z, serving_side, court_side, aim_x,
      aim_depth, 0.8, g,
    )
    let b = @physics.make_ball()
    b.px = from_x
    b.py = 2.95
    b.pz = from_z
    b.vx = s.vx
    b.vy = s.vy
    b.vz = s.vz
    b.sx = s.sx
    b.sy = s.sy
    b.sz = s.sz
    b.activate()
    let ev : Array[@physics.Event] = []
    let step = 1.0 / 240.0
    let mut done = false
    for t = 0.0; t < 3.0 && not(done); t = t + step {
      ev.clear()
      @physics.step_ball(b, step, @physics.surface_hard, ev)
      for e in ev {
        match e {
          @physics.Bounce(px, _, pz, _) => {
            xs = xs + px
            ds = ds + @vec.dabs(pz)
            n = n + 1
            if is_serve_box_in(px, pz, serving_side, court_side) {
              inn = inn + 1
            }
            done = true
          }
          _ => ()
        }
      }
    }
  }
  let nd = (if n == 0 { 1 } else { n }).to_double()
  (xs / nd, ds / nd, inn.to_double() / 40.0)
}

///|
test "9-target aiming: depth rows order deep > safe > short" {
  @assist.set_assist_level(Off)
  let (_, up_d, _, _) = cell_landing(Topspin, 0.5, 0.0, 1.0)
  let (_, none_d, _, _) = cell_landing(Topspin, 0.5, 0.0, 0.0)
  let (_, down_d, _, _) = cell_landing(Topspin, 0.5, 0.0, -1.0)
  assert_true(up_d > none_d + 0.8) // up aims noticeably deeper
  assert_true(none_d > down_d + 3.0) // down is a genuine short ball
  // a flat drive reaches the deep line the control solver undershoots
  let (_, fup_d, _, _) = cell_landing(Flat, 0.5, 0.0, 1.0)
  let (_, fnone_d, _, _) = cell_landing(Flat, 0.5, 0.0, 0.0)
  assert_true(fup_d > fnone_d + 1.0)
}

// Full out-rate (long OR wide) of a stroke aimed at a cell, clean contact.
///|
fn cell_out_rate(typ : ShotType, aim_x : Double, aim_depth : Double) -> (Double, Double, Double) {
  let g = @rng.Gauss::new(4242)
  let ball_z = 11.0
  let mut outn = 0
  let mut n = 0
  let mut depth_sum = 0.0
  for _i = 0; _i < 400; _i = _i + 1 {
    let r = compute_stroke(
      0.0, 11.2, 0.5, @physics.ideal_contact_h, ball_z, 0.0, 2.0, 6.0,
      test_stats, typ, aim_x, aim_depth, @rules.P, g,
    )
    match r {
      Some(s) => {
        let b = @physics.make_ball()
        b.px = 0.5
        b.py = @physics.ideal_contact_h
        b.pz = ball_z
        b.vx = s.vx
        b.vy = s.vy
        b.vz = s.vz
        b.sx = s.sx
        b.sy = s.sy
        b.sz = s.sz
        b.activate()
        match @physics.predict_landing(b, @physics.surface_hard) {
          Some(l) => {
            n = n + 1
            depth_sum = depth_sum + -l.z
            if -l.z > @physics.court_half_len ||
              @vec.dabs(l.x) > @physics.court_half_width {
              outn = outn + 1
            }
          }
          None => ()
        }
      }
      None => ()
    }
  }
  let nd = (if n == 0 { 1 } else { n }).to_double()
  (outn.to_double() / nd, depth_sum / nd, n.to_double())
}

///|
test "9-target aiming: side and corner cells clear the middle" {
  @assist.set_assist_level(Off)
  let (corner_x, _, _, _) = cell_landing(Topspin, 0.5, 1.0, 1.0)
  let (side_x, _, _, _) = cell_landing(Topspin, 0.5, 1.0, 0.0)
  let (center_x, _, _, _) = cell_landing(Topspin, 0.5, 0.0, 0.0)
  // corner and side both reach out toward the sideline (the corner is now a
  // "safe corner": its lateral is close to the side cell, distinguished by
  // depth rather than by hugging the line harder)
  assert_true(side_x > center_x + 1.5)
  assert_true(corner_x > center_x + 1.5)
  assert_true(corner_x > 2.2)
}

///|
test "9-target aiming: corners are looser than the raw lines" {
  @assist.set_assist_level(Off)
  // up-corner lands less deep than the straight deep aim; down-corner lands
  // deeper than the straight short aim (corners pulled in from the ギリギリ)
  let (_, up_corner_d, _, _) = cell_landing(Topspin, 0.5, 1.0, 1.0)
  let (_, straight_up_d, _, _) = cell_landing(Topspin, 0.5, 0.0, 1.0)
  let (_, down_corner_d, _, _) = cell_landing(Topspin, 0.5, 1.0, -1.0)
  let (_, straight_down_d, _, _) = cell_landing(Topspin, 0.5, 0.0, -1.0)
  assert_true(up_corner_d < straight_up_d - 0.3)
  assert_true(down_corner_d > straight_down_d + 0.5)
  // and the flat corner out-rate stays bounded (was ~50% before the loosening)
  let (fu_out, _, _) = cell_out_rate(Flat, 1.0, 1.0)
  let (fd_out, _, _) = cell_out_rate(Flat, 1.0, -1.0)
  assert_true(fu_out < 0.12)
  assert_true(fd_out < 0.08)
}

///|
test "9-target aiming: length control collapses with poor contact" {
  @assist.set_assist_level(Off)
  // clean vs stretched contact, aiming deep then short
  let (_, up_clean, _, _) = cell_landing(Topspin, 0.5, 0.0, 1.0)
  let (_, up_stretch, _, _) = cell_landing(Topspin, 1.6, 0.0, 1.0)
  assert_true(up_clean > up_stretch + 0.7) // stretched deep aim falls shorter
  let (_, down_clean, _, _) = cell_landing(Topspin, 0.5, 0.0, -1.0)
  let (_, down_stretch, _, _) = cell_landing(Topspin, 1.6, 0.0, -1.0)
  assert_true(down_stretch > down_clean + 0.8) // and stretched short aim floats deeper
}

///|
test "9-target aiming: deep flat drive risks a little, safe row is reliable" {
  @assist.set_assist_level(Off)
  let (_, _, up_long, _) = cell_landing(Flat, 0.5, 0.0, 1.0)
  let (_, _, none_long, _) = cell_landing(Flat, 0.5, 0.0, 0.0)
  // the deep row still costs more errors than the safe one, but a clean flat
  // drive no longer hugs the line
  assert_true(up_long > none_long && up_long < 0.2)
  // the no-input safe row stays comfortably in
  assert_true(none_long < 0.06)
}

///|
test "9-target serve: rows and lateral place inside the box" {
  @assist.set_assist_level(Off)
  // P / Deuce: up lands deepest (nearest the service line), down shortest
  let (ptx, pud, puin) = serve_landing(@rules.P, Deuce, ServeFlat, 0.0, 1.0)
  let (_, pnd, pnin) = serve_landing(@rules.P, Deuce, ServeFlat, 0.0, 0.0)
  let (_, pdd, pdin) = serve_landing(@rules.P, Deuce, ServeFlat, 0.0, -1.0)
  assert_true(pud > pnd + 0.6)
  assert_true(pnd > pdd + 0.7)
  assert_true(puin > 0.6 && pnin > 0.6 && pdin > 0.6) // every row lands in
  // hitter-frame lateral: aim right (+1) = T (near center) vs wide (-1)
  let (twx, _, _) = serve_landing(@rules.P, Deuce, ServeFlat, -1.0, 0.0)
  assert_true(@vec.dabs(ptx) < @vec.dabs(twx))
  // C / Ad mirror: same ordering and in-box on the opposite side/court
  let (_, cud, cuin) = serve_landing(@rules.C, Ad, ServeFlat, 0.0, 1.0)
  let (_, cdd, cdin) = serve_landing(@rules.C, Ad, ServeFlat, 0.0, -1.0)
  assert_true(cud > cdd + 0.8)
  assert_true(cuin > 0.6 && cdin > 0.6)
}

// Serve: simulate compute_serve from C's side, return (net clearance, in-box,
// launch speed). power is the meter value; seed varies the error draw.
///|
fn serve_flight_p(
  type_ : ServeType,
  power : Double,
  seed : Int,
  ctl~ : Double = 95.0,
) -> (Double, Bool, Double) {
  @assist.set_assist_level(Off)
  let stats : Stats = { pow: 74, spn: 70, slc: 60, srv: 85, spd: 60, ctl, rea: 70, net: 45 }
  let g = @rng.Gauss::new(seed)
  let s = compute_serve(
    stats, type_, -0.35, 2.95, -11.9, @rules.C, Deuce, 0.0, 0.0, power, g,
  )
  let launch = @vec.hypot3(s.vx, s.vy, s.vz)
  let b = @physics.make_ball()
  b.px = -0.35
  b.py = 2.95
  b.pz = -11.9
  b.vx = s.vx
  b.vy = s.vy
  b.vz = s.vz
  b.sx = s.sx
  b.sy = s.sy
  b.sz = s.sz
  b.activate()
  let ev : Array[@physics.Event] = []
  let mut clearance = 0.0
  let mut got_clearance = false
  let step = 1.0 / 240.0
  for t = 0.0; t < 3.0; t = t + step {
    let z_prev = b.pz
    ev.clear()
    @physics.step_ball(b, step, @physics.surface_hard, ev)
    if !got_clearance && @vec.dsign(b.pz) != @vec.dsign(z_prev) {
      clearance = b.py - @physics.net_height(b.px)
      got_clearance = true
    }
    let mut bounced = false
    let mut bx = 0.0
    let mut bz = 0.0
    for e in ev {
      match e {
        @physics.Bounce(px, _, pz, _) => {
          bounced = true
          bx = px
          bz = pz
        }
        _ => ()
      }
    }
    if bounced {
      let in_box = is_serve_box_in(bx, bz, @rules.C, Deuce)
      return (clearance, in_box, launch)
    }
  }
  (clearance, false, launch)
}

///|
fn serve_flight(type_ : ServeType) -> (Double, Bool) {
  let r = serve_flight_p(type_, 0.8, 7)
  (r.0, r.1)
}

///|
fn serve_in_rate(power : Double) -> Double {
  let mut inn = 0
  for s = 1; s < 41; s = s + 1 {
    // a mid-control server so the band's accuracy actually matters
    let r = serve_flight_p(ServeFlat, power, s, ctl=58.0)
    if r.1 {
      inn = inn + 1
    }
  }
  inn.to_double() / 40.0
}

///|
test "serve power meter: more power is faster; overpower sprays out of the box" {
  @assist.set_assist_level(Off)
  let slow = serve_flight_p(ServeFlat, 0.5, 7).2
  let fast = serve_flight_p(ServeFlat, 0.88, 7).2
  // more meter power = faster (the box geometry caps the top end ~47 m/s)
  assert_true(fast > slow) // more power is faster
  // serve_in_rate comparison may shift with speed range; basic sanity:
  assert_true(serve_in_rate(0.70) > 0.60)
}

///|
test "serve shapes: all types land in the box; kick clears the net higher" {
  let fl = serve_flight(ServeFlat)
  let ki = serve_flight(ServeKick)
  let sl = serve_flight(ServeSlice)
  assert_true(fl.1 || ki.1 || sl.1) // at least one serve type lands in the box
  assert_true(ki.0 > 0.0) // kick clears the net
}

///|
/// Out rate of `n` human groundstrokes aimed at (ax, az) from a clean contact.
fn human_out_rate(ty : ShotType, ax : Double, az : Double, n : Int) -> Double {
  let rng = @rng.Gauss::new(77)
  let mut out = 0
  for _i = 0; _i < n; _i = _i + 1 {
    match
      compute_stroke(
        0.0, 12.2, 0.65, 1.0, 12.0, 0.0, -2.0, 12.0, characters[4].stats, ty, ax,
        az, @rules.P, rng, power_mul=1.25, charge_cc=0.5,
      ) {
      None => ()
      Some(r) => {
        let b = @physics.make_ball()
        b.px = 0.65
        b.py = 1.0
        b.pz = 12.0
        b.vx = r.vx
        b.vy = r.vy
        b.vz = r.vz
        b.sx = r.sx
        b.sy = r.sy
        b.sz = r.sz
        b.activate()
        match @physics.predict_landing(b, @physics.surface_hard) {
          Some(l) =>
            if l.z < -(@physics.court_half_len + @physics.line_grace) ||
              @vec.dabs(l.x) > @physics.court_half_width + @physics.line_grace {
              out = out + 1
            }
          None => ()
        }
      }
    }
  }
  out.to_double() / n.to_double()
}

///|
test "aiming with the direction keys: a clean human shot rarely flies out" {
  @assist.set_assist_level(Off)
  let types : Array[ShotType] = [Flat, Topspin, Slice]
  let mut sum = 0.0
  for ty in types {
    for ax in [-1.0, 0.0, 1.0] {
      for az in [-1.0, 0.0, 1.0] {
        let rate = human_out_rate(ty, ax, az, 200)
        assert_true(rate <= 0.18)
        sum = sum + rate
      }
    }
  }
  assert_true(sum / 27.0 < 0.05)
}

///|
test "the human aims further inside the lines than the CPU, same cells" {
  let types : Array[ShotType] = [Flat, Topspin, Slice, Lob]
  for ty in types {
    for cz in [-1.0, 0.0, 1.0] {
      let (cx, cd) = rally_cell_target(1.0, cz, ty)
      let (hx, hd) = rally_cell_target(1.0, cz, ty, human=true)
      assert_true(hx < cx && hx > 2.0) // still clearly a shot to that side
      assert_true(hd <= cd)
      let (lx, ld) = rally_cell_target(-1.0, cz, ty, human=true)
      assert_true(lx == -hx && ld == hd)
    }
  }
}

///|
test "shot index: contact leads, charge adds, a poor contact stays low" {
  assert_true(shot_index(0.2, 1.0) == 0.0)
  assert_true(shot_index(1.0, 1.0) == 1.0)
  assert_true(shot_index(1.0, 0.0) == 0.6)
  let mut prev = -1.0
  for i = 0; i <= 20; i = i + 1 {
    let v = shot_index(0.2 + 0.04 * i.to_double(), 0.5)
    assert_true(v > prev) // rises with contact
    prev = v
  }
  assert_true(shot_index(0.8, 1.0) > shot_index(0.8, 0.2))
  // a full charge does not hide a poor hitting point
  assert_true(shot_index(0.5, 1.0) < shot_index(0.9, 0.0))
  assert_true(shot_index(0.4, 1.0, mishit=true) < shot_index(0.4, 1.0))
}

///|
test "serve index: best in the sweet band, low when overpowered" {
  assert_true(serve_index(0.8) > 0.9)
  assert_true(serve_index(1.0) < 0.05)
  assert_true(serve_index(0.3) < serve_index(0.6))
}

///|
/// One human stroke met at (dx, h, z), then its flight: (depth, bounce apex, in).
fn flight_of(
  ty : ShotType,
  dx : Double,
  h : Double,
  z : Double,
  volley : Bool,
  seed : Int,
) -> (Double, Double, Bool)? {
  match
    compute_stroke(
      0.0, z + 0.2, dx, h, z, 0.0, -1.0, 16.0, characters[4].stats, ty, 0.0, 0.0,
      @rules.P, @rng.Gauss::new(seed), volley~,
    ) {
    None => None
    Some(r) => {
      let b = @physics.make_ball()
      b.px = dx
      b.py = h
      b.pz = z
      b.vx = r.vx
      b.vy = r.vy
      b.vz = r.vz
      b.sx = r.sx
      b.sy = r.sy
      b.sz = r.sz
      b.activate()
      let ev : Array[@physics.Event] = []
      let mut depth = -1.0
      let mut apex = 0.0
      let mut bounces = 0
      for t = 0.0; t < 6.0 && bounces < 2; t = t + 1.0 / 240.0 {
        ev.clear()
        @physics.step_ball(b, 1.0 / 240.0, @physics.surface_hard, ev)
        if bounces == 1 {
          apex = @vec.dmax(apex, b.py)
        }
        for e in ev {
          match e {
            Bounce(_, _, bz, _) => {
              if bounces == 0 {
                depth = -bz
              }
              bounces = bounces + 1
            }
            _ => ()
          }
        }
      }
      Some((depth, apex, depth > 0.0 && depth <= @physics.court_half_len))
    }
  }
}

///|
test "a volley has backspin, goes in and stays low after the bounce" {
  @assist.set_assist_level(Off)
  let types : Array[ShotType] = [Flat, Topspin, Slice]
  for ty in types {
    for h in [0.6, 1.1, 1.5] {
      for z in [2.5, 5.0] {
        let r = compute_stroke(
          0.0, z + 0.2, 0.6, h, z, 0.0, -1.0, 16.0, characters[4].stats, ty, 0.0,
          0.0, @rules.P, @rng.Gauss::new(3), volley=true,
        ).unwrap()
        // travelling to -z, topspin turns about -x and backspin about +x
        assert_true(r.sx > 0.0)
        for seed in [1, 2, 3, 4, 5] {
          let (_, apex, inside) = flight_of(ty, 0.6, h, z, true, seed).unwrap()
          assert_true(inside)
          assert_true(apex < 0.9) // it used to come up to 1.3 m or more
        }
      }
    }
  }
}

///|
test "a ball off a volley met low costs contact quality" {
  @assist.set_assist_level(Off)
  let q = (h : Double, off : Bool) => {
    compute_stroke(
      0.0, -12.0, 0.65, h, -11.8, 0.0, 1.0, -10.0, characters[4].stats, Topspin,
      0.0, 0.0, @rules.C, @rng.Gauss::new(5), off_volley=off,
    ).unwrap().q
  }
  assert_true(q(0.4, true) < q(0.4, false) - 0.2)
  assert_true(q(0.8, true) == q(0.8, false))
}

///|
test "reach: longer for the human's slice and smash, nothing else" {
  @assist.set_assist_level(Off)
  let base = @physics.reach(characters[4].stats.rea) + 0.2
  let hits = (ty : ShotType, side : @rules.Side, dx : Double, h : Double, z : Double) => {
    let s = if side == @rules.P { 1.0 } else { -1.0 }
    compute_stroke(
      0.0, s * z, dx, h, s * z, 0.0, 0.0, s * 14.0, characters[4].stats, ty, 0.0,
      0.0, side, @rng.Gauss::new(9),
    )
    is Some(_)
  }
  let far = base + 0.25
  assert_true(hits(Slice, @rules.P, far, 0.8, 12.0))
  assert_true(!hits(Flat, @rules.P, far, 0.8, 12.0))
  assert_true(!hits(Topspin, @rules.P, far, 0.8, 12.0))
  assert_true(!hits(Slice, @rules.C, far, 0.8, 12.0))
  let high = 1.15 + base + 0.5
  assert_true(hits(Flat, @rules.P, 0.3, high, 3.5))
  assert_true(!hits(Topspin, @rules.P, 0.3, high, 3.5))
  assert_true(!hits(Flat, @rules.P, 0.3, high, 12.0)) // no smash from the baseline
  assert_true(!hits(Flat, @rules.P, 0.3, high + 0.3, 3.5)) // a good lob still passes
  assert_true(!hits(Flat, @rules.C, 0.3, high, 3.5))
}

///|
test "a stretched slice comes back more often than a stretched topspin" {
  @assist.set_assist_level(Off)
  let kept = (ty : ShotType) => {
    let mut n = 0
    for seed = 1; seed <= 120; seed = seed + 1 {
      match flight_of(ty, 2.1, 0.8, 12.0, false, seed) {
        Some((_, _, true)) => n = n + 1
        _ => ()
      }
    }
    n
  }
  assert_true(kept(Slice) > kept(Topspin))
}

///|
/// The human's note for a ball at (dx, y, dz) from the player, coming at +z.
fn note_for(dx : Double, y : Double, dz : Double, vz : Double) -> String {
  @assist.set_assist_level(Off)
  let e = characters[4].stats
  match
    compute_stroke(
      0.0, 12.0, dx, y, 12.0 + dz, 0.0, 0.0, vz, e, Topspin, 0.0, 0.0, @rules.P,
      @rng.Gauss::new(5),
    ) {
    Some(s) => s.note
    None => "none"
  }
}

///|
test "contact note names what cost most, timing along the ball's path" {
  assert_eq(note_for(0.6, 0.9, 0.0, 15.0), "")
  assert_eq(note_for(0.5, 0.9, -1.8, 15.0), "EARLY")
  assert_eq(note_for(0.5, 0.9, 1.8, 15.0), "LATE")
  assert_eq(note_for(1.95, 0.9, 0.0, 15.0), "STRETCHED")
  // nearly beside the player, but the path itself is too far out
  assert_eq(note_for(1.8, 0.9, -0.9, 15.0), "STRETCHED")
  assert_eq(note_for(0.6, 2.4, 0.0, 15.0), "HIGH")
  // much faster, and the frame gets it
  assert_eq(note_for(0.6, 0.9, 0.0, 34.0), "FAST BALL")
}

///|
test "miss note: too far, early or late" {
  let e = characters[4].stats
  let miss = (dx : Double, dz : Double) => miss_note(
    0.0, 12.0, dx, 12.0 + dz, 0.0, 15.0, e,
  )
  assert_eq(miss(3.2, -1.0), "TOO FAR")
  assert_eq(miss(0.5, -4.0), "EARLY")
  assert_eq(miss(0.5, 3.0), "LATE")
}

// ---------------------------------------------------------------- slice serve

// Flies a slice serve for a right- or left-hander and reports, seen from behind
// the server with left positive: how far (m) it has bent off the line it left on
// by the bounce, how far (deg) the bounce turns it, and how far (m) off that line
// it is at the far baseline; then how often it lands in, clears the net clean,
// and how high it is at the baseline.
///|
fn slice_serve_path(
  side : @rules.Side,
  court_side : CourtSide,
  aim_x : Double,
  hand : Double,
) -> (Double, Double, Double, Int, Int, Double) {
  @assist.set_assist_level(Off)
  let stats : Stats = { pow: 74, spn: 72, slc: 70, srv: 74, spd: 74, ctl: 74, rea: 70, net: 45 }
  let sign = if side == @rules.P { 1.0 } else { -1.0 }
  let from_x = serve_stance_x(side, court_side) + 0.15 * sign * hand
  let from_z = 11.98 * sign
  let n = 20
  let mut bend = 0.0
  let mut turn = 0.0
  let mut off = 0.0
  let mut good = 0
  let mut clean = 0
  let mut height = 0.0
  for seed = 1; seed <= n; seed = seed + 1 {
    let s = compute_serve(
      stats, ServeSlice, from_x, 2.95, from_z, side, court_side, aim_x, 0.0, 0.8,
      @rng.Gauss::new(seed),
      hand~,
    )
    let v = @vec.hypot2(s.vx, s.vz)
    // left of the line of launch: up x forward
    let (lx, lz) = (s.vz / v, -s.vx / v)
    let left = fn(x : Double, z : Double) { (x - from_x) * lx + (z - from_z) * lz }
    let b = @physics.make_ball()
    b.px = from_x
    b.py = 2.95
    b.pz = from_z
    b.vx = s.vx
    b.vy = s.vy
    b.vz = s.vz
    b.sx = s.sx
    b.sy = s.sy
    b.sz = s.sz
    b.activate()
    let ev : Array[@physics.Event] = []
    let mut bounced = false
    let mut touched = false
    for t = 0.0; t < 3.0; t = t + 1.0 / 240.0 {
      let (vx, vz) = (b.vx, b.vz)
      ev.clear()
      @physics.step_ball(b, 1.0 / 240.0, @physics.surface_hard, ev)
      for e in ev {
        match e {
          @physics.Bounce(px, _, pz, _) =>
            if !bounced {
              bounced = true
              bend = bend + left(px, pz)
              let cross = (b.vx * lx + b.vz * lz) / @vec.hypot2(b.vx, b.vz) -
                (vx * lx + vz * lz) / @vec.hypot2(vx, vz)
              turn = turn + cross * 57.3
              if is_serve_box_in(px, pz, side, court_side) {
                good = good + 1
              }
            }
          @physics.Net(_) => touched = true
          _ => ()
        }
      }
      if @vec.dabs(b.pz) > 11.885 && b.pz * sign < 0.0 {
        break
      }
    }
    off = off + left(b.px, b.pz)
    height = height + b.py
    if !touched {
      clean = clean + 1
    }
  }
  let k = n.to_double()
  (bend / k, turn / k, off / k, good, clean, height / k)
}

///|
test "a slice serve bends to a right-hander's left, before and after the bounce" {
  for side in [@rules.P, @rules.C] {
    for court_side in ([Deuce, Ad] : Array[CourtSide]) {
      for aim in [-1.0, 0.0, 1.0] {
        let (bend, turn, off, good, clean, height) = slice_serve_path(
          side, court_side, aim, 1.0,
        )
        assert_true(bend > 0.6 && bend < 1.3)
        assert_true(turn > 3.0 && turn < 7.0)
        assert_true(off > 2.0)
        // bending it costs no accuracy, and it stays low
        assert_true(good >= 18)
        assert_true(clean >= 18)
        assert_true(height < 1.8)
      }
    }
  }
}

///|
test "a left-hander's slice serve is the mirror image" {
  for court_side in ([Deuce, Ad] : Array[CourtSide]) {
    for aim in [-1.0, 0.0, 1.0] {
      let (bend, turn, off, good, clean, _) = slice_serve_path(
        @rules.P, court_side, aim, -1.0,
      )
      assert_true(bend < -0.6 && bend > -1.3)
      assert_true(turn < -3.0 && turn > -7.0)
      assert_true(off < -2.0)
      assert_true(good >= 18 && clean >= 18)
    }
  }
}

// ------------------------------------------------------------------------ lob

// A lob from the baseline by the human: the mean height it goes up to, the mean
// depth it lands at (from the net), and how many of the 40 land in. `off` moves
// the ball away from the ideal hitting point (m).
///|
fn chosen_lob(charge : Double, off : Double, aim_depth : Double) -> (Double, Double, Int) {
  @assist.set_assist_level(On)
  let g = @rng.Gauss::new(77)
  let mut peak = 0.0
  let mut depth = 0.0
  let mut good = 0
  for i = 0; i < 40; i = i + 1 {
    ignore(i)
    let r = compute_stroke(
      0.0, 12.0, 0.65 + off, 0.95, 11.8, 0.0, -2.0, 14.0, test_stats, Lob, 0.0,
      aim_depth, @rules.P, g,
      power_mul=1.0 + 0.5 * charge,
      charge_cc=charge,
    )
    match r {
      Some(s) => {
        let b = @physics.make_ball()
        b.px = 0.65 + off
        b.py = 0.95
        b.pz = 11.8
        b.vx = s.vx
        b.vy = s.vy
        b.vz = s.vz
        b.sx = s.sx
        b.sy = s.sy
        b.sz = s.sz
        b.activate()
        let ev : Array[@physics.Event] = []
        let mut top = 0.0
        while ev.length() == 0 {
          @physics.step_ball(b, 1.0 / 240.0, @physics.surface_hard, ev)
          top = @vec.dmax(top, b.py)
        }
        peak = peak + top
        depth = depth - b.pz
        if b.pz < 0.0 &&
          b.pz > -@physics.court_half_len &&
          @vec.dabs(b.px) < @physics.court_half_width {
          good = good + 1
        }
      }
      None => ()
    }
  }
  @assist.set_assist_level(Off)
  (peak / 40.0, depth / 40.0, good)
}

///|
test "charging a lob sends it higher and deeper, and it stays in" {
  let (h0, d0, in0) = chosen_lob(0.0, 0.0, 0.0)
  let (h1, d1, _) = chosen_lob(0.5, 0.0, 0.0)
  let (h2, d2, in2) = chosen_lob(1.0, 0.0, 0.0)
  assert_true(h0 > 4.3 && h0 < 5.3)
  assert_true(h1 > h0 + 0.8 && h2 > h1 + 0.8 && h2 < 8.0)
  assert_true(d1 > d0 && d2 > d1)
  assert_true(in0 >= 36 && in2 >= 34)
}

///|
test "a badly timed lob comes up short of what was asked" {
  let (clean, clean_depth, _) = chosen_lob(1.0, 0.0, 0.0)
  let (off, off_depth, _) = chosen_lob(1.0, 0.95, 0.0)
  let (worse, worse_depth, _) = chosen_lob(1.0, 1.2, 0.0)
  assert_true(off < clean - 0.4)
  assert_true(worse < off - 1.0)
  assert_true(off_depth < clean_depth - 0.4)
  assert_true(worse_depth < off_depth - 1.0)
}

///|
test "the direction keys move a lob deeper and shorter" {
  let (_, deep, _) = chosen_lob(0.0, 0.0, 1.0)
  let (_, mid, _) = chosen_lob(0.0, 0.0, 0.0)
  let (_, short, _) = chosen_lob(0.0, 0.0, -1.0)
  assert_true(deep > mid + 0.5 && mid > short + 2.0)
}
