// Player numeric state + movement/swing model. Ported from the non-visual half
// of old/src/entities/player.js (the Three.js rig stays in the JS layer, driven
// by host_set_player/host_start_swing). JS backend only (same package as game).

///|
struct Player {
  side : @rules.Side
  stats : @shots.Stats
  mut pos_x : Double
  mut pos_z : Double
  mut was_x : Double // before the last step, for the picture
  mut was_z : Double
  mut vel_x : Double
  mut vel_z : Double
  mut swinging : Bool
  mut swing_t : Double
  mut swing_type : @shots.ShotType
  mut swing_fh : Bool
  mut contact_done : Bool
  mut serve_anim : Bool
  mut serve_anim_t : Double
  mut run_phase : Double
  // charge / Perfect-Hit state (human-driven; the CPU's charge comes with its swing request)
  mut charging : Bool
  mut charge : Double
  mut charge_type : @shots.ShotType
  mut swing_charge : Double // charge captured when the swing fired
  mut swing_no_perfect : Bool // safety hits forgo the Perfect-Hit bonus
  mut stiff_t : Double // post-impact movement stiffness timer
  mut whiff_cd : Double // cooldown after a whiffed release
  max_speed : Double
  reach : Double
  // pending CPU swing (set when the AI requests a swing)
  mut pending_type : @shots.ShotType
  mut pending_aim_x : Double
  mut pending_aim_depth : Double
  mut pending_charge : Double
  // the run a dive takes off from: the last one, and how long ago it stopped
  mut ran_x : Double
  mut ran_z : Double
  mut stood : Double
  mut dive : @shots.Dive? // from the take-off until the player is up again
  mut dive_t : Double
  mut dive_hit : Bool
  mut dive_type : @shots.ShotType
  mut dive_aim : Double
  mut slow_t : Double // getting going again after a dive
}

///|
fn create_player(
  side : @rules.Side,
  character : @shots.Character,
  speed_mul : Double,
) -> Player {
  let stats = character.stats
  {
    side,
    stats,
    pos_x: 0.0,
    pos_z: match side {
      @rules.P => 12.5
      @rules.C => -12.5
    },
    was_x: 0.0,
    was_z: 0.0,
    vel_x: 0.0,
    vel_z: 0.0,
    swinging: false,
    swing_t: 0.0,
    swing_type: Flat,
    swing_fh: true,
    contact_done: false,
    serve_anim: false,
    serve_anim_t: 0.0,
    run_phase: 0.0,
    charging: false,
    charge: 0.0,
    charge_type: Flat,
    swing_charge: 0.0,
    swing_no_perfect: false,
    stiff_t: 0.0,
    whiff_cd: 0.0,
    max_speed: @physics.run_speed(stats.spd) * speed_mul,
    reach: @physics.reach(stats.rea),
    pending_type: Flat,
    pending_aim_x: 0.0,
    pending_aim_depth: 0.0,
    pending_charge: 0.0,
    ran_x: 0.0,
    ran_z: 0.0,
    stood: 1.0,
    dive: None,
    dive_t: 0.0,
    dive_hit: false,
    dive_type: Slice,
    dive_aim: 0.0,
    slow_t: 0.0,
  }
}

///|
fn Player::start_swing(self : Player, ty : @shots.ShotType, fh : Bool) -> Bool {
  if self.swinging || self.diving() {
    return false
  }
  self.serve_anim = false // a lingering follow-through must not block a hit
  self.swinging = true
  self.swing_t = 0.0
  self.swing_type = ty
  self.swing_fh = fh
  self.contact_done = false
  true
}

///|
fn Player::diving(self : Player) -> Bool {
  match self.dive {
    Some(_) => true
    None => false
  }
}

///|
/// Seconds until the player is on the feet again; 0 = already.
fn Player::down_for(self : Player) -> Double {
  match self.dive {
    Some(d) => @vec.dmax(0.0, d.t + @tuning.t.dive_down - self.dive_t)
    None => 0.0
  }
}

///|
/// The momentum left of the last run.
fn Player::carried(self : Player) -> (Double, Double) {
  let share = @shots.momentum(1.0, self.stood)
  (self.ran_x * share, self.ran_z * share)
}

///|
fn Player::start_dive(
  self : Player,
  d : @shots.Dive,
  ty : @shots.ShotType,
  aim : Double,
) -> Unit {
  self.dive = Some(d)
  self.dive_t = 0.0
  self.dive_hit = false
  self.dive_type = ty
  self.dive_aim = aim
  self.swinging = false
  self.charging = false
  self.serve_anim = false
}

///|
/// One step of a dive: the flight, a short slide, lying, getting up.
fn Player::dive_step(self : Player, d : @shots.Dive, dt : Double) -> Unit {
  self.dive_t = self.dive_t + dt
  self.vel_x = 0.0 // for everybody who asks whether this player runs
  self.vel_z = 0.0
  self.stood = 1.0
  let after = self.dive_t - d.t
  let speed = d.len / d.t
  let v = if after <= 0.0 {
    speed
  } else if after < dive_slide {
    dive_slide_share * speed * (1.0 - after / dive_slide)
  } else {
    0.0
  }
  self.pos_x = @vec.clampd(
    self.pos_x + d.dx * v * dt,
    @physics.player_x_min,
    @physics.player_x_max,
  )
  let z = self.pos_z + d.dz * v * dt
  self.pos_z = match self.side {
    @rules.P => @vec.clampd(z, dive_net_gap, @physics.player_z_max)
    @rules.C => @vec.clampd(z, -@physics.player_z_max, -dive_net_gap)
  }
  if after >= @tuning.t.dive_down {
    self.dive = None
    self.slow_t = dive_slow_dur
    self.stiff_t = 0.0 // the time on the ground was more than that
    self.whiff_cd = 0.0
  }
}

///|
let dive_slide : Double = 0.25 // seconds of sliding after the contact ...

///|
let dive_slide_share : Double = 0.45 // ... beginning at this share of the speed of the flight

///|
let dive_net_gap : Double = 1.9 // the body never comes nearer to the net (m)

///|
let dive_slow_dur : Double = 0.4 // seconds at half speed once up again

///|
fn Player::start_serve_anim(self : Player) -> Unit {
  self.serve_anim = true
  self.serve_anim_t = 0.0
}

///|
fn Player::end_serve_anim(self : Player) -> Unit {
  self.serve_anim = false
}

///|
fn Player::place(self : Player, x : Double, z : Double) -> Unit {
  self.pos_x = x
  self.pos_z = z
  self.vel_x = 0.0
  self.vel_z = 0.0
  self.stood = 1.0
  self.dive = None
  self.slow_t = 0.0
}

// fixed-step movement; any non-zero move input snaps immediately to a constant
// speed in that direction, however long the vector is: top speed, or the share
// `pace` of it. Advances swing/serve timers + run phase.
///|
fn Player::update(
  self : Player,
  dt : Double,
  move_x : Double,
  move_z : Double,
  pace? : Double = 1.0,
) -> Unit {
  self.was_x = self.pos_x
  self.was_z = self.pos_z
  match self.dive {
    Some(d) => {
      self.dive_step(d, dt)
      return
    }
    None => ()
  }
  // post-impact stiffness nearly halts movement briefly after a hit
  let slow = if self.stiff_t > 0.0 {
    stiff_factor
  } else if self.swinging {
    0.45
  } else {
    1.0
  }
  let move_len = @vec.hypot2(move_x, move_z)
  if move_len > 1.0e-6 {
    let speed = self.max_speed * slow * pace * (if self.slow_t > 0.0 { 0.5 } else { 1.0 })
    self.vel_x = move_x / move_len * speed
    self.vel_z = move_z / move_len * speed
  } else {
    self.vel_x = 0.0
    self.vel_z = 0.0
  }
  if move_len > 1.0e-6 && slow == 1.0 {
    self.ran_x = self.vel_x
    self.ran_z = self.vel_z
    self.stood = 0.0
  } else {
    self.stood = self.stood + dt
  }
  if self.slow_t > 0.0 {
    self.slow_t = self.slow_t - dt
  }
  self.pos_x = self.pos_x + self.vel_x * dt
  self.pos_z = self.pos_z + self.vel_z * dt
  self.pos_x = @vec.clampd(self.pos_x, @physics.player_x_min, @physics.player_x_max)
  match self.side {
    @rules.P =>
      self.pos_z = @vec.clampd(self.pos_z, @physics.player_z_min, @physics.player_z_max)
    @rules.C =>
      self.pos_z = @vec.clampd(self.pos_z, -@physics.player_z_max, -@physics.player_z_min)
  }
  if self.swinging {
    self.swing_t = self.swing_t + dt
    if self.swing_t >= swing_dur {
      self.swinging = false
    }
  }
  if self.stiff_t > 0.0 {
    self.stiff_t = self.stiff_t - dt
  }
  if self.whiff_cd > 0.0 {
    self.whiff_cd = self.whiff_cd - dt
  }
  if self.serve_anim {
    self.serve_anim_t = self.serve_anim_t + dt
    if self.serve_anim_t > 1.4 {
      self.serve_anim = false
    }
  }
  let sp = @vec.hypot2(self.vel_x, self.vel_z)
  self.run_phase = self.run_phase + dt * (4.0 + sp * 2.2)
}
