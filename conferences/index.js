// The conference profiles, by id; the first is the default.
import usenix27 from "./usenix27.js";
import dimva27 from "./dimva27.js";

const CONFERENCES = Object.freeze({ usenix27, dimva27 });
export default CONFERENCES;

// The rules to check a paper against: the conference's submission rules, or
// with cameraReady its rules for final papers (the profile's `camera` fields
// override the submission ones).
export function profileFor(id, cameraReady = false) {
  const profile = CONFERENCES[id];
  return cameraReady
    ? Object.freeze({ ...profile, ...profile.camera, cameraReady: true })
    : profile;
}
