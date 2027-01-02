// Body proportions. Standing height, limb lengths and joint positions are
// derived from the same per-character gameplay numbers as before (reach radius
// and serve contact height), so the model keeps the size the logic plays with.
import { clamp } from './vec.js';

// Mirrors ideal_contact_h / ideal_contact_r in logic/physics/constants.mbt.
export const IDEAL_CONTACT_H = 0.85;
export const IDEAL_CONTACT_R = 0.65;

// A real racket: 0.687 m long, 100 sq in of strings, sweet spot 0.445 m beyond
// the middle of the grip, a little above the middle of the head.
export const RACKET = {
  butt: -0.075, // butt cap, measured along the shaft from the middle of the grip
  gripEnd: 0.13, // 0.2 m of handle
  sweet: 0.445,
  headY: 0.432, // middle of the head
  headHalfLen: 0.169, // of the string bed
  headHalfWidth: 0.1215,
};

// Angle between the handle and the line wrist -> middle of the grip.
export const GRIP_ANGLE = 0.87;

export function deriveBodyMetrics(reach, serveContactHeight) {
  const standingHeight = clamp(serveContactHeight - reach * 0.52, 1.72, 1.9);
  const hipHeight = standingHeight * 0.52; // an athlete's legs are long for the height
  const shoulderHeight = standingHeight * 0.81;
  const footHeight = standingHeight * 0.035;
  const upperArmLen = clamp(reach * 0.16, 0.30, 0.38);
  const forearmLen = clamp(reach * 0.165, 0.27, 0.37); // elbow -> middle of the grip
  const handLen = standingHeight * 0.0466; // wrist -> middle of the grip
  const shoulderHalfWidth = clamp(Math.min(IDEAL_CONTACT_R * 0.36, reach * 0.115), 0.21, 0.27);
  const thighLen = hipHeight * 0.47;
  return {
    k: standingHeight / 1.8235, // scale of everything authored in metres
    standingHeight,
    hipHeight,
    shoulderHeight,
    footHeight,
    headRadius: standingHeight * 0.067,
    headCenterY: shoulderHeight + standingHeight * 0.11,
    shoulderHalfWidth, // outer edge of the deltoid's core
    shoulderJointY: shoulderHeight - standingHeight * 0.0154, // pivot, under the acromion
    shoulderJointX: shoulderHalfWidth - standingHeight * 0.0187,
    pelvisHalfWidth: shoulderHalfWidth * 0.45,
    upperArmLen,
    forearmLen,
    handLen,
    wristLen: forearmLen - handLen, // elbow -> wrist
    thighLen,
    shinLen: Math.max(0.34, hipHeight - thighLen - footHeight * 0.8),
    hipJointY: hipHeight - footHeight * 0.35,
    ankleHeight: standingHeight * 0.043,
    ballOfFoot: standingHeight * 0.075, // ankle -> ball of the foot, forward
    sweetSpotX: IDEAL_CONTACT_R,
    sweetSpotY: IDEAL_CONTACT_H,
    eyeLineY: shoulderHeight + standingHeight * 0.11,
    auraHeight: standingHeight * 1.18,
  };
}
