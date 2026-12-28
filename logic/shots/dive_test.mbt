// The rules of the dive (design_docs/dives-and-matchday.md, section 3).

///|
/// A ball that bounced and passes the baseline (z = 11.9) about `wide` m from the
/// middle in 0.35 s.
fn passing(wide : Double) -> @physics.Ball {
  let b = @physics.make_ball()
  b.px = wide
  b.py = 0.5
  b.pz = 7.0
  b.vx = 0.0
  b.vy = 2.0
  b.vz = 15.0
  b
}

///|
fn dive_for(b : @physics.Ball, run_x : Double, on_x : Double) -> Dive? {
  plan_dive(
    b, @physics.surface_hard, true, 1.0, 0.0, 12.0, run_x, 0.0, on_x, 0.0, 2.3, 0.0,
    1.2, 0.1,
  )
}

///|
test "a full run turns into a dive for a ball that running on would not reach" {
  match dive_for(passing(4.6), 5.5, 5.5) {
    Some(d) => {
      assert_true(d.t >= 0.16 && d.t <= 0.4)
      assert_true(d.len > 0.0 && d.len <= @tuning.t.dive_longest)
      assert_true(d.dx > 0.9) // towards the ball
      // the ball is at arm's length from where the body ends
      let gap = @vec.hypot2(d.x - d.dx * d.len, d.z - 12.0 - d.dz * d.len)
      assert_true((gap - dive_arm).abs() < 0.05)
      assert_true(d.q > 0.0 && d.q <= @tuning.t.dive_quality)
    }
    None => fail("no dive")
  }
}

///|
test "no dive from a standstill, against the run, or for a ball that is too far" {
  assert_true(dive_for(passing(4.6), 0.0, 0.0) is None)
  assert_true(dive_for(passing(4.6), -5.5, -5.5) is None)
  assert_true(dive_for(passing(7.5), 5.5, 5.5) is None)
}

///|
test "no dive for a ball that a swing gets, also one that is run past" {
  assert_true(dive_for(passing(3.0), 5.5, 5.5) is None)
  assert_true(dive_for(passing(1.0), 5.5, 5.5) is None)
  assert_true(dive_for(passing(1.0), 0.0, 0.0) is None)
}

///|
test "no dive for a ball that is going out" {
  let b = passing(4.6)
  let first = plan_dive(
    b, @physics.surface_hard, false, 1.0, 0.0, 12.0, 5.5, 0.0, 5.5, 0.0, 2.3, 0.0, 1.2,
    0.1,
  )
  assert_true(first is None)
}

///|
test "the momentum of a run is gone after a moment of standing" {
  assert_eq(momentum(5.0, 0.0), 5.0)
  assert_true(momentum(5.0, 0.2) > 2.0 && momentum(5.0, 0.2) < 3.0)
  assert_eq(momentum(5.0, 0.5), 0.0)
}

///|
/// `free`: m/s of the runner whom the ring is about, 0 = the feet are planted.
fn way_for(b : @physics.Ball, bounced : Bool, free : Double) -> (Double, Double, Double)? {
  dive_ahead(
    b, @physics.surface_hard, bounced, 1.0, 0.0, 12.0, 8.0, 2.3, free, 0.1, 10.0, 1.2,
    0.1,
  )
}

///|
test "no ring for a ball that a run gets to, whichever way the player runs now" {
  assert_true(way_for(passing(4.0), true, 8.0) is None)
  assert_true(way_for(passing(-4.0), true, 8.0) is None)
  assert_true(way_for(passing(4.0), true, 0.0) is Some(_))
}

///|
test "a ring for a ball that is a little too far for a run, none for a hopeless one" {
  match way_for(passing(5.3), true, 8.0) {
    Some((x, _, last)) => {
      assert_true(x > 0.8)
      assert_true(last >= 0.25)
    }
    None => fail("no ring")
  }
  assert_true(way_for(passing(9.0), true, 8.0) is None)
}

///|
test "a slow ball that is still there after more than a second needs no dive" {
  let b = @physics.make_ball()
  b.px = 3.0
  b.py = 2.0
  b.pz = 1.0
  b.vx = 0.0
  b.vy = 5.0
  b.vz = 2.5
  assert_true(way_for(b, false, 8.0) is None)
}
