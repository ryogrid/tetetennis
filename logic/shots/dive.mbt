// The dive: a last resort for a ball that a swing on the run will not reach
// (design_docs/dives-and-matchday.md, section 3). Pure rules; the game layer
// decides who may dive and moves the body.

///|
/// Ball and body: how near the body (its place on the court) has to come to a ball
/// that is met at full stretch (m).
pub let dive_arm : Double = 1.9

///|
let dive_soonest : Double = 0.133 // the contact is this far ahead at least (s) ...

///|
let dive_latest : Double = 0.40 // ... and at most

///|
let dive_horizon : Double = 1.2 // how far ahead the ball is followed (s)

///|
let long_horizon : Double = 2.5 // the same for a runner, who gets to a slow ball late (s)

///|
let dive_low : Double = 0.1 // height of the ball at the contact (m)

///|
let dive_high : Double = 1.5

///|
let dive_net : Double = 1.0 // the ball is met this far from the net at least (m)

///|
let dive_body_net : Double = 1.9 // and the body stays this far away from it

///|
let dive_push : Double = 3.0 // half the acceleration of the last push off the ground from a standstill (m/s2) ...

///|
let dive_push_run : Double = 1.4 // ... and what each m/s of the run adds to it

///|
let dive_turn : Double = -0.342 // cos of the widest angle between the net and the way of the dive

///|
let dive_fade : Double = 0.4 // seconds of standing until the momentum of a run is gone

///|
/// One dive: the way of the body and the contact at its end.
pub(all) struct Dive {
  t : Double // seconds from the take-off to the contact
  dx : Double // way of the dive (unit vector)
  dz : Double
  len : Double // how far the body flies until the contact (m)
  x : Double // where the ball is met
  y : Double
  z : Double
  q : Double // quality of the shot
}

///|
/// What is left of the speed of a run `standing` seconds after it was stopped.
pub fn momentum(speed : Double, standing : Double) -> Double {
  speed * @vec.clampd(1.0 - standing / dive_fade, 0.0, 1.0)
}

///|
/// Quality of the save: best with the contact 0.20-0.32 s ahead, a little less at the
/// ends of the window.
fn dive_quality(t : Double) -> Double {
  let off = @vec.dmax(0.20 - t, t - 0.32) // 0 or less inside
  let best = @tuning.t.dive_quality
  best - 0.08 * @vec.clampd(off / 0.08, 0.0, 1.0)
}

///|
/// How far (x, z) is from the way from the origin to (to_x, to_z).
fn way_off(x : Double, z : Double, to_x : Double, to_z : Double) -> Double {
  let long = to_x * to_x + to_z * to_z
  let share = if long > 1.0e-9 {
    @vec.clampd((x * to_x + z * to_z) / long, 0.0, 1.0)
  } else {
    0.0
  }
  @vec.hypot2(x - to_x * share, z - to_z * share)
}

///|
/// The dive that a player at (px, pz) can make now for a ball that a swing will not
/// meet, or None: the swing does it, or nothing does.
/// `run_*`: the momentum the player has; `drift_*`: how fast the player can move on
/// instead, for `drift_for` seconds, `brake` of them lost to the start of the swing; `reach`: of that swing, sideways;
/// `swing_from`: when it could first meet the ball (s); `z_sign`: +1 for side P.
/// A ball that comes within that reach at any later time does not need a dive either:
/// the player was only too early.
pub fn plan_dive(
  ball : @physics.Ball,
  surface : @physics.Surface,
  bounced : Bool,
  z_sign : Double,
  px : Double,
  pz : Double,
  run_x : Double,
  run_z : Double,
  drift_x : Double,
  drift_z : Double,
  reach : Double,
  swing_from : Double,
  drift_for : Double,
  brake : Double,
) -> Dive? {
  let sim = @physics.copy_ball(ball)
  let ev : Array[@physics.Event] = []
  let mut bounces = if bounced { 1 } else { 0 }
  let mut best : Dive? = None
  let dt = @physics.dt
  let steps = (dive_horizon / dt).to_int()
  for i = 1; i <= steps; i = i + 1 {
    ev.clear()
    let was_x = sim.px
    let was_z = sim.pz
    @physics.step_ball(sim, dt, surface, ev)
    @physics.hit_walls(sim, was_x, was_z, ev)
    let mut over = false
    for e in ev {
      match e {
        Bounce(bx, _, bz, _) => {
          bounces = bounces + 1
          if bounces >= 2 {
            over = true
          } else if @vec.dabs(bx) > @physics.court_half_width + @physics.line_grace ||
            @vec.dabs(bz) > @physics.court_half_len + @physics.line_grace {
            return None // nobody throws himself at a ball that is going out
          }
        }
        Net(_) => ()
        _ => over = true // a wall: the point is decided there
      }
    }
    if over {
      break
    }
    let t = i.to_double() * dt
    let mine = sim.pz * z_sign // distance from the net on this player's side
    if t >= swing_from && mine > -0.2 {
      // (nobody has to run past the ball: any place on the way there will do)
      let on = @vec.dmax(0.0, @vec.dmin(t, drift_for) - brake)
      let d = way_off(sim.px - px, sim.pz - pz, drift_x * on, drift_z * on)
      if d <= reach && sim.py <= 1.15 + reach {
        return None
      }
    }
    if t < dive_soonest ||
      t > dive_latest ||
      mine < dive_net ||
      sim.py < dive_low ||
      sim.py > dive_high {
      continue
    }
    let gx = sim.px - px
    let gz = sim.pz - pz
    let far = @vec.hypot2(gx, gz)
    let len = far - dive_arm
    if len <= 0.0 {
      continue
    }
    let dx = gx / far
    let dz = gz / far
    if -dz * z_sign < dive_turn {
      continue
    }
    let v = @vec.dmax(0.0, run_x * dx + run_z * dz)
    if len > dive_length(v, t) {
      continue
    }
    // the body may have to stop short of the place it would need
    let lx = @vec.clampd(px + dx * len, @physics.player_x_min, @physics.player_x_max)
    let lz = z_sign *
      @vec.clampd((pz + dz * len) * z_sign, dive_body_net, @physics.player_z_max)
    if @vec.hypot2(sim.px - lx, sim.pz - lz) > dive_arm + 0.05 {
      continue
    }
    let better = match best {
      Some(b) => len < b.len
      None => true
    }
    if better {
      best = Some({ t, dx, dz, len, x: sim.px, y: sim.py, z: sim.pz, q: dive_quality(t) })
    }
  }
  best
}

///|
/// How far a dive carries the body in `t` seconds from a run at `v`.
fn dive_length(v : Double, t : Double) -> Double {
  @vec.dmin(@tuning.t.dive_longest, v * t + (dive_push + dive_push_run * v) * t * t)
}

///|
/// Where to run now to save the ball with a dive no later than `within` seconds from
/// now, for a player who runs at `speed`: a direction, and the last moment (s from now)
/// at which a dive could still meet the ball. None: a dive does not get it with `spare`
/// metres to spare,
/// or it is not needed, since the ball comes within `reach` of a player who moves at
/// `free` whichever way he likes, for `most` seconds and `late` seconds from now on.
pub fn dive_ahead(
  ball : @physics.Ball,
  surface : @physics.Surface,
  bounced : Bool,
  z_sign : Double,
  px : Double,
  pz : Double,
  speed : Double,
  reach : Double,
  free : Double,
  late : Double,
  most : Double,
  within : Double,
  spare : Double,
) -> (Double, Double, Double)? {
  let sim = @physics.copy_ball(ball)
  let ev : Array[@physics.Event] = []
  let mut bounces = if bounced { 1 } else { 0 }
  let mut best : (Double, Double)? = None
  let mut shortest = 1.0e9
  let mut last = 0.0
  let dt = @physics.dt
  let steps = (long_horizon / dt).to_int()
  for i = 1; i <= steps; i = i + 1 {
    ev.clear()
    let was_x = sim.px
    let was_z = sim.pz
    @physics.step_ball(sim, dt, surface, ev)
    @physics.hit_walls(sim, was_x, was_z, ev)
    let mut over = false
    for e in ev {
      match e {
        Bounce(bx, _, bz, _) => {
          bounces = bounces + 1
          if bounces >= 2 {
            over = true
          } else if @vec.dabs(bx) > @physics.court_half_width + @physics.line_grace ||
            @vec.dabs(bz) > @physics.court_half_len + @physics.line_grace {
            return None
          }
        }
        Net(_) => ()
        _ => over = true
      }
    }
    if over {
      break
    }
    let t = i.to_double() * dt
    let mine = sim.pz * z_sign
    let gx = sim.px - px
    let gz = sim.pz - pz
    let far = @vec.hypot2(gx, gz)
    if mine > -0.2 &&
      far <= reach + free * @vec.clampd(t - late, 0.0, most) &&
      sim.py <= 1.15 + reach {
      return None
    }
    if t < dive_soonest ||
      t > within ||
      mine < dive_net ||
      sim.py < dive_low ||
      sim.py > dive_high ||
      far < 1.0e-6 ||
      -gz / far * z_sign < dive_turn {
      continue
    }
    // run until the last moment, then take off
    let len = far - dive_arm - speed * @vec.dmax(0.0, t - dive_latest)
    if len + spare <= dive_length(speed, @vec.dmin(t, dive_latest)) {
      last = t
      if len < shortest {
        shortest = len
        best = Some((gx / far, gz / far))
      }
    }
  }
  match best {
    Some((x, z)) => Some((x, z, last))
    None => None
  }
}
