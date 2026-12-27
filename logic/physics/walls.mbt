// The walls around the court (design_docs/rally-feel.md, section 4). Only the
// ball in play and the dead ball after a point meet them: predictions, the shot
// solver and the CPU call step_ball alone.

///|
/// Walls behind the baselines: distance from the net and height (m).
pub let wall_z : Double = 18.7

///|
pub let wall_h_back : Double = 3.0

///|
/// Walls beside the court: distance from the centre line and height (m).
pub let wall_x : Double = 10.1

///|
pub let wall_h_side : Double = 1.24

///|
let wall_ey : Double = 0.60 // restitution at bounce_v_ref: a padded board

///|
let wall_mu : Double = 0.50

///|
/// Has the ball left the space between the walls?
pub fn beyond_walls(b : Ball) -> Bool {
  @vec.dabs(b.pz) > wall_z - ball_r || @vec.dabs(b.px) > wall_x - ball_r
}

///|
/// A ball that cleared a wall is caught where the seats rise behind it.
pub fn caught_in_stands(b : Ball) -> Bool {
  let over_z = @vec.dabs(b.pz) - wall_z
  let over_x = @vec.dabs(b.px) - wall_x
  let seats_z = wall_h_back + 0.54 * over_z
  let seats_x = wall_h_side + 0.54 * over_x
  (over_z > 0.0 && b.py < seats_z + 0.6) || (over_x > 0.0 && b.py < seats_x + 0.6)
}

///|
/// Call after step_ball with the position before that step. A ball reaching a
/// wall rebounds (Wall event); one passing over it raises Cleared once.
pub fn hit_walls(
  b : Ball,
  prev_x : Double,
  prev_z : Double,
  events : Array[Event],
) -> Unit {
  let lim_z = wall_z - ball_r
  let lim_x = wall_x - ball_r
  if @vec.dabs(prev_z) > lim_z || @vec.dabs(prev_x) > lim_x {
    return // already in the stands
  }
  if @vec.dabs(b.pz) > lim_z {
    if b.py < wall_h_back {
      let s = @vec.dsign(b.pz)
      let vn = @vec.dabs(b.vz)
      b.pz = s * lim_z
      rebound(b, 0.0, -s)
      events.push(Wall(b.px, b.py, s * wall_z, vn))
    } else {
      events.push(Cleared)
      return
    }
  }
  if @vec.dabs(b.px) > lim_x {
    if b.py < wall_h_side {
      let s = @vec.dsign(b.px)
      let vn = @vec.dabs(b.vx)
      b.px = s * lim_x
      rebound(b, -s, 0.0)
      events.push(Wall(s * wall_x, b.py, b.pz, vn))
    } else {
      events.push(Cleared)
    }
  }
}

///|
/// apply_bounce for a vertical surface with the horizontal unit normal (nx, nz)
/// pointing back to the court: restitution plus Coulomb friction (grip or slide).
fn rebound(b : Ball, nx : Double, nz : Double) -> Unit {
  let vn = b.vx * nx + b.vz * nz // < 0
  let e = effective_ey(wall_ey, @vec.dabs(vn))
  let jn = (1.0 + e) * @vec.dabs(vn)
  // slip of the contact point: tangential velocity - R (w x n)
  let slip_x = b.vx - vn * nx - ball_r * (b.sy * nz)
  let slip_y = b.vy - ball_r * (b.sz * nx - b.sx * nz)
  let slip_z = b.vz - vn * nz - ball_r * -(b.sy * nx)
  let slip = @vec.hypot3(slip_x, slip_y, slip_z)
  b.vx = b.vx + jn * nx
  b.vz = b.vz + jn * nz
  if slip < 1.0e-9 {
    return
  }
  // friction impulse per unit mass, opposing the slip
  let j = @vec.dmin(alpha * slip, wall_mu * jn) / slip
  let jx = -j * slip_x
  let jy = -j * slip_y
  let jz = -j * slip_z
  b.vx = b.vx + jx
  b.vy = b.vy + jy
  b.vz = b.vz + jz
  // dw = (-R n) x J / I, I = (2/3) m R^2
  let k = -3.0 / (2.0 * ball_r)
  b.sx = b.sx + k * -(nz * jy)
  b.sy = b.sy + k * (nz * jx - nx * jz)
  b.sz = b.sz + k * (nx * jy)
}
